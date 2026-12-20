"use strict";

const SCAN_KEY = "sgaScheduleScan";
const IMPORT_KEY_STORAGE_KEY = "sgaImportKey";
const SGA_URL_PREFIX = "https://sga.itba.edu.ar/app2/";
const APP_URL_PATTERN = "https://proyecto-materias.vercel.app/*";
const APP_URL = "https://proyecto-materias.vercel.app/#planificar";
const IMPORT_URL = "https://proyecto-materias.vercel.app/api/horarios/sga";
const EXPANSION_POLL_MS = 800;
const EXPANSION_MAX_POLLS = 10;
const STATE_MESSAGES = new Set(["START_SCAN", "STOP_SCAN", "RESUME_SCAN", "SYNC_TO_APP", "PAGE_STATE"]);

// La clave de publicación sólo debe ser accesible desde el popup y el service worker,
// nunca desde los content scripts inyectados en el SGA.
if (chrome.storage?.local?.setAccessLevel) {
  chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" }).catch(() => {});
}

let expansionWatcher = null;
let stateQueue = Promise.resolve();

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function now() {
  return new Date().toISOString();
}

function enqueueState(task) {
  const run = stateQueue.then(task, task);
  stateQueue = run.then(() => undefined, () => undefined);
  return run;
}

function clearExpansionWatcher() {
  if (expansionWatcher?.timer) clearTimeout(expansionWatcher.timer);
  expansionWatcher = null;
}

async function getScan() {
  const stored = await chrome.storage.local.get(SCAN_KEY);
  return stored[SCAN_KEY] || null;
}

async function saveScan(scan) {
  await chrome.storage.local.set({ [SCAN_KEY]: scan });
  return scan;
}

async function pauseScan(scan, error) {
  clearExpansionWatcher();
  await saveScan({ ...scan, status: "paused", error, updatedAt: now() });
}

async function injectContentScripts(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ["parser.js", "content.js"] });
}

function actionError(response, fallback) {
  const error = new Error(response?.error || fallback);
  error.code = response?.code || "ACTION_FAILED";
  return error;
}

async function sendToScanTab(scan, message) {
  const send = async () => {
    const response = await chrome.tabs.sendMessage(scan.tabId, message);
    if (response?.ok === false) throw actionError(response, "El SGA no respondió la acción.");
    return response;
  };
  try {
    return await send();
  } catch (error) {
    if (error?.code) throw error;
    const messageText = errorMessage(error);
    const missingReceiver = messageText.includes("Receiving end does not exist") ||
      messageText.includes("Could not establish connection");
    if (!missingReceiver) throw error;
    await injectContentScripts(scan.tabId);
    return await send();
  }
}

function mergeCatalog(current, courses) {
  const merged = { ...(current || {}) };
  for (const course of courses || []) merged[course.courseId] = { ...merged[course.courseId], ...course, availability: "available" };
  return merged;
}

function mergeRequested(current, courses) {
  const merged = { ...(current || {}) };
  for (const course of courses || []) merged[course.courseId] = course;
  return merged;
}

function snapshotFromScan(scan) {
  const available = Object.values(scan.catalog || {}).map((course) => ({
    ...course,
    commissions: scan.results?.[course.courseId]?.commissions || [],
    error: scan.failures?.[course.courseId] || null,
  }));
  const requested = Object.values(scan.requestedCourses || {}).filter(
    (course) => !available.some((availableCourse) => availableCourse.courseId === course.courseId),
  );
  return {
    schemaVersion: 1,
    source: "sga-itba",
    academicPeriod: scan.academicPeriod || null,
    capturedAt: scan.completedAt || new Date().toISOString(),
    courses: [...available, ...requested].sort((left, right) => left.courseId.localeCompare(right.courseId, "es", { numeric: true })),
  };
}

async function openAppTab() {
  try {
    const tabs = await chrome.tabs.query({ url: APP_URL_PATTERN });
    const existing = (tabs || []).find((tab) => typeof tab?.id === "number");
    if (existing) {
      if (existing.url === APP_URL) {
        await chrome.tabs.reload(existing.id);
        await chrome.tabs.update(existing.id, { active: true });
      } else {
        await chrome.tabs.update(existing.id, { url: APP_URL, active: true });
      }
      if (typeof existing.windowId === "number" && chrome.windows?.update) {
        await chrome.windows.update(existing.windowId, { focused: true }).catch(() => {});
      }
      return;
    }
  } catch {
    // Si no se puede reutilizar la pestaña existente, se abre una nueva.
  }
  await chrome.tabs.create({ url: APP_URL, active: true });
}

async function publishSnapshotToApp(snapshot) {
  if (!snapshot.academicPeriod) {
    throw new Error("No se pudo detectar el período académico en la página del SGA.");
  }
  const stored = await chrome.storage.local.get(IMPORT_KEY_STORAGE_KEY);
  const importKey = stored[IMPORT_KEY_STORAGE_KEY];
  if (!importKey) throw new Error("Configurá una vez la clave privada de publicación.");

  let response;
  try {
    response = await fetch(IMPORT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${importKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(snapshot),
    });
  } catch {
    throw new Error("No se pudo conectar con la web. Revisá la conexión e intentá de nuevo.");
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "La web no pudo guardar los horarios.");

  await openAppTab();
  return {
    status: "published",
    publishedAt: now(),
    courses: snapshot.courses.length,
  };
}

function expansionAdvanced(scan, payload) {
  if (!payload?.pageToken || !scan.expansionToken) return false;
  if (payload.pageToken !== scan.expansionToken) return true;
  const baseCount = scan.expansionBaseCount ?? 0;
  const currentCount = payload.availableCourses?.length ?? 0;
  return !payload.canExpandOrientations || currentCount > baseCount;
}

async function forceFinishExpansion(scan) {
  clearExpansionWatcher();
  const ready = await saveScan({ ...scan, phase: "reading-list", expansionToken: null, updatedAt: now() });
  try {
    await sendToScanTab(ready, { type: "REQUEST_PAGE_STATE" });
  } catch (error) {
    await pauseScan(ready, errorMessage(error));
  }
}

async function pollExpansion(tabId, token, tries) {
  const latest = await getScan();
  if (!latest || latest.status !== "scanning" || latest.phase !== "expanding-list" ||
    latest.tabId !== tabId || (latest.expansionToken || null) !== (token || null)) {
    if (expansionWatcher?.tabId === tabId) clearExpansionWatcher();
    return;
  }
  if (tries >= EXPANSION_MAX_POLLS) {
    await forceFinishExpansion(latest);
    return;
  }
  try {
    await sendToScanTab(latest, { type: "REQUEST_PAGE_STATE" });
  } catch {
    // Una navegación en curso puede cortar el mensaje; se reintenta en el próximo sondeo.
  }
  const after = await getScan();
  if (!after || after.status !== "scanning" || after.phase !== "expanding-list" ||
    (after.expansionToken || null) !== (token || null)) return;
  if (expansionWatcher?.tabId !== tabId) return;
  expansionWatcher = {
    tabId,
    token,
    tries: tries + 1,
    timer: setTimeout(() => { void enqueueState(() => pollExpansion(tabId, token, tries + 1)); }, EXPANSION_POLL_MS),
  };
}

async function continueFromList(scan, payload) {
  if (scan.phase === "opening-detail" && scan.currentCourseId) return;

  const updated = {
    ...scan,
    academicPeriod: payload.academicPeriod || scan.academicPeriod,
    catalog: mergeCatalog(scan.catalog, payload.availableCourses),
    requestedCourses: mergeRequested(scan.requestedCourses, payload.requestedCourses),
    currentCourseId: null,
    phase: "reading-list",
    updatedAt: now(),
  };

  if (!updated.expansionAttempted && payload.canExpandOrientations) {
    clearExpansionWatcher();
    const expanding = await saveScan({
      ...updated,
      expansionAttempted: true,
      expansionBaseCount: Object.keys(updated.catalog || {}).length,
      expansionToken: payload.pageToken || null,
      phase: "expanding-list",
      updatedAt: now(),
    });
    try {
      await sendToScanTab(expanding, { type: "EXPAND_ORIENTATIONS" });
    } catch (error) {
      await pauseScan(expanding, errorMessage(error));
      return;
    }
    const latest = await getScan();
    if (!latest || latest.status !== "scanning" || latest.phase !== "expanding-list" ||
      (latest.expansionToken || null) !== (expanding.expansionToken || null)) return;
    expansionWatcher = {
      tabId: expanding.tabId,
      token: expanding.expansionToken || null,
      tries: 0,
      timer: setTimeout(
        () => { void enqueueState(() => pollExpansion(expanding.tabId, expanding.expansionToken || null, 1)); },
        EXPANSION_POLL_MS,
      ),
    };
    return;
  }

  const nextCourse = Object.keys(updated.catalog).find(
    (courseId) => !updated.results?.[courseId] && !updated.failures?.[courseId],
  );
  if (!nextCourse) {
    const resultCount = Object.keys(updated.results || {}).length;
    const catalogCount = Object.keys(updated.catalog || {}).length;
    const requestedCount = Object.keys(updated.requestedCourses || {}).length;
    if (resultCount === 0 && catalogCount > 0) {
      await pauseScan(updated, "No se pudo leer ninguna materia. Puede que el SGA haya cambiado o que la sesión haya expirado.");
      return;
    }
    if (resultCount === 0 && catalogCount === 0 && requestedCount === 0) {
      await pauseScan(updated, "No se encontraron materias disponibles en esta pantalla del SGA.");
      return;
    }

    const completedAt = now();
    let completed = { ...updated, status: "complete", completedAt, updatedAt: completedAt };
    await saveScan(completed);
    try {
      const appSync = await publishSnapshotToApp(snapshotFromScan(completed));
      completed = { ...completed, appSync };
    } catch (error) {
      completed = {
        ...completed,
        appSync: {
          status: "error",
          error: errorMessage(error),
        },
      };
    }
    await saveScan(completed);
    return;
  }

  const opening = await saveScan({
    ...updated,
    currentCourseId: nextCourse,
    phase: "opening-detail",
    updatedAt: now(),
  });
  try {
    await sendToScanTab(opening, { type: "OPEN_COURSE", courseId: nextCourse });
  } catch (error) {
    if (error?.code === "COURSE_NOT_FOUND") {
      const failed = await saveScan({
        ...opening,
        currentCourseId: null,
        phase: "reading-list",
        failures: { ...(opening.failures || {}), [nextCourse]: errorMessage(error) },
        updatedAt: now(),
      });
      await continueFromList(failed, payload);
      return;
    }
    await pauseScan(opening, errorMessage(error));
  }
}

async function continueFromDetail(scan, payload) {
  const course = payload.course;
  if (!course?.courseId) {
    await pauseScan(scan, "La pantalla de comisión no contiene un código de materia reconocible.");
    return;
  }
  const updated = await saveScan({
    ...scan,
    academicPeriod: payload.academicPeriod || scan.academicPeriod,
    results: { ...scan.results, [course.courseId]: course },
    currentCourseId: course.courseId,
    phase: "returning-list",
    updatedAt: now(),
  });
  try {
    await sendToScanTab(updated, { type: "RETURN_TO_LIST" });
  } catch (error) {
    await pauseScan(updated, errorMessage(error));
  }
}

async function handlePageState(message, sender) {
  const scan = await getScan();
  const payload = message.payload || {};
  if (!scan || sender?.tab?.id !== scan.tabId) return;

  if (scan.status === "stopped" && scan.stopNeedsReturn && payload.kind === "detail") {
    const updated = await saveScan({ ...scan, stopNeedsReturn: false, updatedAt: now() });
    try {
      await sendToScanTab(updated, { type: "SAFE_RETURN" });
    } catch {
      // La pestaña pudo cerrarse o navegar; no hay nada más que hacer.
    }
    return;
  }
  if (scan.status !== "scanning") return;

  if (payload.kind === "list") {
    let current = scan;
    if (current.phase === "expanding-list") {
      if (!expansionAdvanced(current, payload)) return;
      clearExpansionWatcher();
      current = await saveScan({ ...current, phase: "reading-list", expansionToken: null, updatedAt: now() });
    }
    await continueFromList(current, payload);
    return;
  }

  if (scan.phase === "expanding-list") {
    clearExpansionWatcher();
    scan = await saveScan({ ...scan, phase: "reading-list", expansionToken: null, updatedAt: now() });
  }
  if (payload.kind === "detail") await continueFromDetail(scan, payload);
  else await pauseScan(scan, "La extensión llegó a una pantalla del SGA que no reconoce.");
}

async function handleStateMessage(message, sender) {
  if (message.type === "START_SCAN") {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url?.startsWith(SGA_URL_PREFIX)) {
      return { ok: false, error: "Abrí primero la pantalla de matriculación del SGA." };
    }
    clearExpansionWatcher();
    const timestamp = now();
    const scan = await saveScan({
      status: "scanning",
      tabId: tab.id,
      startedAt: timestamp,
      updatedAt: timestamp,
      completedAt: null,
      academicPeriod: null,
      expansionAttempted: false,
      expansionBaseCount: 0,
      expansionToken: null,
      stopNeedsReturn: false,
      catalog: {},
      requestedCourses: {},
      results: {},
      failures: {},
      currentCourseId: null,
      phase: "reading-list",
      error: null,
    });
    try {
      await sendToScanTab(scan, { type: "REQUEST_PAGE_STATE" });
    } catch (error) {
      await pauseScan(scan, errorMessage(error));
      return { ok: false, error: errorMessage(error) };
    }
    return { ok: true };
  }

  if (message.type === "STOP_SCAN") {
    const scan = await getScan();
    if (!scan || scan.status !== "scanning") return { ok: true };
    clearExpansionWatcher();
    const stopped = await saveScan({
      ...scan,
      status: "stopped",
      stopNeedsReturn: Boolean(scan.currentCourseId),
      updatedAt: now(),
    });
    if (scan.currentCourseId) {
      try {
        await sendToScanTab(stopped, { type: "SAFE_RETURN" });
      } catch {
        // Si la pestaña está navegando, el próximo estado de detalle reintenta el regreso.
      }
    }
    return { ok: true };
  }

  if (message.type === "RESUME_SCAN") {
    const scan = await getScan();
    if (!scan || (scan.status !== "paused" && scan.status !== "stopped")) {
      return { ok: false, error: "No hay un recorrido en pausa para reanudar." };
    }
    let tab = null;
    try {
      tab = await chrome.tabs.get(scan.tabId);
    } catch {
      tab = null;
    }
    if (!tab || !String(tab.url || "").startsWith(SGA_URL_PREFIX)) {
      return { ok: false, error: "La pestaña del SGA ya no está disponible. Abrí la matriculación e iniciá un recorrido nuevo." };
    }
    clearExpansionWatcher();
    const resumed = await saveScan({
      ...scan,
      status: "scanning",
      phase: "reading-list",
      currentCourseId: null,
      expansionToken: null,
      stopNeedsReturn: false,
      error: null,
      updatedAt: now(),
    });
    try {
      await sendToScanTab(resumed, { type: "REQUEST_PAGE_STATE" });
    } catch (error) {
      await pauseScan(resumed, errorMessage(error));
      return { ok: false, error: errorMessage(error) };
    }
    return { ok: true };
  }

  if (message.type === "SYNC_TO_APP") {
    const scan = await getScan();
    if (!scan || scan.status !== "complete") {
      return { ok: false, error: "Primero completá la actualización desde el SGA." };
    }
    try {
      const appSync = await publishSnapshotToApp(snapshotFromScan(scan));
      await saveScan({ ...scan, appSync, updatedAt: now() });
      return { ok: true, appSync };
    } catch (error) {
      const appSync = { status: "error", error: errorMessage(error) };
      await saveScan({ ...scan, appSync, updatedAt: now() });
      return { ok: false, error: appSync.error };
    }
  }

  if (message.type === "PAGE_STATE") {
    await handlePageState(message, sender);
    return { ok: true };
  }

  return { ok: false, error: "Mensaje desconocido." };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    if (STATE_MESSAGES.has(message.type)) {
      try {
        sendResponse(await enqueueState(() => handleStateMessage(message, sender)));
      } catch (error) {
        sendResponse({ ok: false, error: errorMessage(error) });
      }
      return;
    }
    if (message.type === "GET_SCAN") {
      sendResponse({ ok: true, scan: await getScan() });
      return;
    }
    if (message.type === "GET_SNAPSHOT") {
      const scan = await getScan();
      sendResponse({ ok: Boolean(scan), snapshot: scan ? snapshotFromScan(scan) : null });
      return;
    }
    sendResponse({ ok: false, error: "Mensaje desconocido." });
  })().catch((error) => sendResponse({ ok: false, error: errorMessage(error) }));
  return true;
});
