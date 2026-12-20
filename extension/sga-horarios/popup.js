"use strict";

const elements = {
  start: document.querySelector("#start"),
  resume: document.querySelector("#resume"),
  restart: document.querySelector("#restart"),
  stop: document.querySelector("#stop"),
  download: document.querySelector("#download"),
  syncApp: document.querySelector("#sync-app"),
  importKey: document.querySelector("#import-key"),
  saveKey: document.querySelector("#save-key"),
  clearKey: document.querySelector("#clear-key"),
  keyStatus: document.querySelector("#key-status"),
  projectStatus: document.querySelector("#project-status"),
  statusDot: document.querySelector("#status-dot"),
  statusLabel: document.querySelector("#status-label"),
  statusDetail: document.querySelector("#status-detail"),
  progressTrack: document.querySelector("#progress-track"),
  progressBar: document.querySelector("#progress-bar"),
  progressLabel: document.querySelector("#progress-label"),
  error: document.querySelector("#error"),
};

let actionError = "";

function completedCount(scan) {
  return Object.keys(scan?.results || {}).length + Object.keys(scan?.failures || {}).length;
}

function failedCount(scan) {
  return Object.keys(scan?.failures || {}).length;
}

function render(scan) {
  const status = scan?.status || "idle";
  const total = Object.keys(scan?.catalog || {}).length;
  const completed = completedCount(scan);
  const failed = failedCount(scan);
  const pending = Math.max(total - completed, 0);
  const canResume = (status === "paused" || status === "stopped") && total > 0 && pending > 0;
  const percent = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;

  elements.statusDot.className = `status-dot ${status}`;
  elements.progressBar.style.width = `${percent}%`;
  elements.progressTrack.setAttribute("aria-valuemax", String(total));
  elements.progressTrack.setAttribute("aria-valuenow", String(Math.min(completed, total)));
  elements.progressLabel.textContent = `${completed} de ${total} materias${failed > 0 ? ` · ${failed} con error` : ""}`;

  elements.start.hidden = status === "scanning" || canResume;
  elements.resume.hidden = !canResume;
  elements.restart.hidden = !canResume;
  elements.stop.hidden = status !== "scanning";
  elements.download.disabled = status !== "complete";
  elements.syncApp.disabled = status !== "complete";

  const message = [scan?.error, actionError].filter(Boolean).join(" ");
  elements.error.hidden = !message;
  elements.error.textContent = message;

  if (status === "scanning") {
    elements.statusLabel.textContent = "Actualizando horarios";
    elements.statusDetail.textContent = scan.currentCourseId
      ? `Leyendo ${scan.currentCourseId}. No cierres la pestaña del SGA.`
      : "Preparando el listado de materias disponibles…";
  } else if (status === "complete") {
    const published = scan.appSync?.status === "published";
    const failedNote = failed > 0 ? ` ${failed} no se pudieron leer.` : "";
    elements.statusLabel.textContent = published ? "Web actualizada" : "Snapshot listo";
    elements.statusDetail.textContent = published
      ? `${total} materias procesadas y publicadas para todos.${failedNote}`
      : `${total} materias procesadas. Podés volver a publicarlas en la web.${failedNote}`;
  } else if (status === "paused") {
    elements.statusLabel.textContent = "Recorrido pausado";
    elements.statusDetail.textContent = canResume
      ? "Volvé al listado de matriculación y pulsá Reanudar para seguir donde quedó."
      : "Revisá el mensaje, volvé al listado de matriculación y comenzá nuevamente.";
  } else if (status === "stopped") {
    elements.statusLabel.textContent = "Actualización detenida";
    elements.statusDetail.textContent = canResume
      ? "No se seleccionó ninguna comisión. Podés reanudar el recorrido cuando quieras."
      : "No se realizaron acciones de matriculación.";
  } else {
    elements.statusLabel.textContent = "Lista para comenzar";
    elements.statusDetail.textContent = "Abrí la pantalla de matriculación del SGA.";
  }
}

function renderAppSync(scan) {
  const state = scan?.appSync;
  elements.projectStatus.className = `project-status ${state?.status || ""}`;
  if (state?.status === "published") {
    elements.projectStatus.textContent = `${state.courses} materias guardadas persistentemente en la web.`;
    elements.syncApp.textContent = "Volver a publicar en la web";
  } else if (state?.status === "error") {
    elements.projectStatus.textContent = state.error || "No se pudo abrir la app. Probá nuevamente.";
    elements.syncApp.textContent = "Reintentar publicación";
  } else {
    elements.projectStatus.textContent = "Al terminar se guardarán los horarios en la web para todos.";
    elements.syncApp.textContent = "Publicar en la web";
  }
}

function renderAll(scan) {
  render(scan);
  renderAppSync(scan);
}

async function renderKeyStatus() {
  const stored = await chrome.storage.local.get("sgaImportKey");
  const configured = Boolean(stored.sgaImportKey);
  elements.keyStatus.textContent = configured ? "Clave guardada en esta extensión." : "Todavía no configurada.";
  elements.importKey.placeholder = configured ? "Clave guardada" : "Pegala una sola vez";
  elements.clearKey.hidden = !configured;
}

async function refresh() {
  let response = null;
  try {
    response = await chrome.runtime.sendMessage({ type: "GET_SCAN" });
  } catch {
    actionError ||= "No se pudo consultar el estado de la extensión.";
  }
  const scan = response?.scan || null;
  renderAll(scan);
  await renderKeyStatus();
}

async function startScan() {
  actionError = "";
  let response = null;
  try {
    response = await chrome.runtime.sendMessage({ type: "START_SCAN" });
  } catch {
    actionError = "No se pudo iniciar la actualización.";
  }
  if (response && !response.ok) actionError = response.error || "No se pudo iniciar la actualización.";
  await refresh();
}

async function saveKey() {
  const value = elements.importKey.value.trim();
  if (!value) {
    elements.keyStatus.textContent = "Pegá una clave antes de guardar.";
    return;
  }
  await chrome.storage.local.set({ sgaImportKey: value });
  elements.importKey.value = "";
  await renderKeyStatus();
}

elements.start.addEventListener("click", () => { void startScan(); });
elements.restart.addEventListener("click", () => { void startScan(); });

elements.resume.addEventListener("click", async () => {
  actionError = "";
  let response = null;
  try {
    response = await chrome.runtime.sendMessage({ type: "RESUME_SCAN" });
  } catch {
    actionError = "No se pudo reanudar el recorrido.";
  }
  if (response && !response.ok) actionError = response.error || "No se pudo reanudar el recorrido.";
  await refresh();
});

elements.stop.addEventListener("click", async () => {
  actionError = "";
  elements.stop.disabled = true;
  try {
    await chrome.runtime.sendMessage({ type: "STOP_SCAN" });
  } catch {
    actionError = "No se pudo detener el recorrido.";
  }
  elements.stop.disabled = false;
  await refresh();
});

elements.saveKey.addEventListener("click", () => { void saveKey(); });
elements.importKey.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    void saveKey();
  }
});

elements.clearKey.addEventListener("click", async () => {
  await chrome.storage.local.remove("sgaImportKey");
  await renderKeyStatus();
});

elements.syncApp.addEventListener("click", async () => {
  actionError = "";
  elements.syncApp.disabled = true;
  elements.syncApp.textContent = "Publicando…";
  let response = null;
  try {
    response = await chrome.runtime.sendMessage({ type: "SYNC_TO_APP" });
  } catch {
    actionError = "No se pudo publicar el snapshot en la web.";
  }
  if (response && !response.ok) actionError = response.error || "No se pudo publicar el snapshot en la web.";
  await refresh();
});

elements.download.addEventListener("click", async () => {
  let response = null;
  try {
    response = await chrome.runtime.sendMessage({ type: "GET_SNAPSHOT" });
  } catch {
    actionError = "No se pudo generar la copia JSON.";
    await refresh();
    return;
  }
  if (!response?.snapshot) return;
  const snapshot = response.snapshot;
  const period = snapshot.academicPeriod ? `${snapshot.academicPeriod.year}-${snapshot.academicPeriod.period}` : "actual";
  const blob = new Blob([`${JSON.stringify(snapshot, null, 2)}\n`], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `horarios-sga-${period}.json`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
});

chrome.storage.onChanged.addListener((changes) => {
  if (!changes.sgaScheduleScan) return;
  const next = changes.sgaScheduleScan.newValue;
  if (next?.status === "scanning") actionError = "";
  renderAll(next);
});

void refresh();
