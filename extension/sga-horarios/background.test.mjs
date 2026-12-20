import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const BACKGROUND_SOURCE = readFileSync(new URL("./background.js", import.meta.url), "utf8");
const PERIOD = { year: 2026, period: 2, label: "Segundo Cuat. 2026" };

function course(courseId, courseName, credits = 3) {
  return {
    courseId,
    courseName,
    credits,
    availability: "available",
    commissions: [{
      name: "A",
      applicants: 20,
      availableSeats: 4,
      rawSchedule: "Lunes 09:00 - 11:00 - Aula ITBA: 101 #----> Sede Distrito Financiero",
      meetings: [{ day: "MONDAY", time_from: "09:00:00", time_to: "11:00:00", classroom: "101", building: "SDF" }],
    }],
  };
}

const REQUESTED = [{
  courseId: "11.85",
  courseName: "Finanzas",
  credits: 3,
  availability: "requested",
  commissions: [{
    name: "Única",
    applicants: null,
    availableSeats: null,
    rawSchedule: "Lunes 19:00 - 22:00 - Aula externa: Virtual sincrónica",
    meetings: [{ day: "MONDAY", time_from: "19:00:00", time_to: "22:00:00", classroom: "Virtual sincrónica", building: "Online" }],
  }],
}];

async function settle(rounds = 80) {
  for (let index = 0; index < rounds; index += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

function createSimulator(options = {}) {
  const courses = options.courses || [course("71.22", "Sistemas de Inteligencia Artificial"), course("72.74", "Visualización de Información")];
  const expandedCourses = options.expandedCourses || [];
  const requested = options.requested || [];
  const state = {
    tab: { id: 7, url: "https://sga.itba.edu.ar/app2/matriculacion", windowId: 3 },
    appTabs: options.appTabs || [],
    document: { kind: "list", token: "doc-1" },
    expanded: false,
    period: options.period === undefined ? PERIOD : options.period,
    expandVia: options.expandVia || "navigate",
    expandBroken: Boolean(options.expandBroken),
    missingPlus: new Set(options.missingPlus || []),
    unknownOnOpen: new Set(options.unknownOnOpen || []),
    holdOpen: new Set(options.holdOpen || []),
    publishFails: Boolean(options.publishFails),
    storage: {},
    requests: [],
    fetchCalls: [],
    tabsCreated: [],
    tabsUpdated: [],
    tabsReloaded: [],
    windowsUpdated: [],
    timers: new Map(),
    nextTimerId: 1,
    tokenCounter: 0,
    listener: null,
  };
  if (options.apiKey !== null) state.storage.sgaImportKey = options.apiKey || "clave-secreta";

  const allCourses = () => [...courses, ...expandedCourses];
  const listedCourses = () => (state.expanded ? allCourses() : courses);

  function nextToken(prefix) {
    state.tokenCounter += 1;
    return `${prefix}-${state.tokenCounter}`;
  }

  function payloadForDocument() {
    const document = state.document;
    if (document.kind === "list") {
      return {
        kind: "list",
        academicPeriod: state.period,
        availableCourses: listedCourses().map(({ courseId, courseName, credits }) => ({ courseId, courseName, credits })),
        requestedCourses: requested,
        canExpandOrientations: expandedCourses.length > 0 && !state.expanded,
        pageToken: document.token,
      };
    }
    if (document.kind === "detail") {
      return { kind: "detail", course: allCourses().find((item) => item.courseId === document.courseId), academicPeriod: state.period, pageToken: document.token };
    }
    return { kind: "unknown", academicPeriod: state.period, pageToken: document.token };
  }

  function deliverReport() {
    const payload = payloadForDocument();
    const sender = { tab: { id: state.tab.id } };
    queueMicrotask(() => {
      state.listener({ type: "PAGE_STATE", payload }, sender, () => {});
    });
  }

  const chrome = {
    storage: {
      local: {
        async get(key) {
          if (typeof key === "string") return key in state.storage ? { [key]: structuredClone(state.storage[key]) } : {};
          return {};
        },
        async set(values) {
          for (const [key, value] of Object.entries(values)) state.storage[key] = structuredClone(value);
        },
        async setAccessLevel() {},
      },
    },
    runtime: {
      onMessage: {
        addListener(listener) {
          state.listener = listener;
        },
      },
    },
    tabs: {
      async query(filter) {
        if (filter.active) return [{ ...state.tab }];
        if (filter.url) return state.appTabs.map((tab) => ({ ...tab }));
        return [];
      },
      async get(tabId) {
        if (tabId === state.tab.id) return { ...state.tab };
        throw new Error("La pestaña no existe.");
      },
      async update(tabId, properties) {
        state.tabsUpdated.push({ tabId, ...properties });
        const target = state.appTabs.find((tab) => tab.id === tabId);
        if (target) Object.assign(target, properties);
        return { id: tabId, ...properties };
      },
      async create(properties) {
        state.tabsCreated.push(properties);
        return { id: 99, ...properties };
      },
      async reload(tabId) {
        state.tabsReloaded.push(tabId);
        return {};
      },
      async sendMessage(tabId, message) {
        state.requests.push({ tabId, ...message });
        if (tabId !== state.tab.id) throw new Error("Receiving end does not exist");
        if (message.type === "REQUEST_PAGE_STATE") {
          queueMicrotask(() => deliverReport());
          return { ok: true, pageToken: state.document.token };
        }
        if (message.type === "EXPAND_ORIENTATIONS") {
          if (!state.expandBroken) {
            state.expanded = true;
            if (state.expandVia === "navigate") {
              state.document = { kind: "list", token: nextToken("doc-expanded") };
              deliverReport();
            }
          }
          return { ok: true, pageToken: state.document.token };
        }
        if (message.type === "OPEN_COURSE") {
          if (state.missingPlus.has(message.courseId)) {
            return { ok: false, code: "COURSE_NOT_FOUND", error: `No se encontró el botón + de ${message.courseId}.` };
          }
          if (state.unknownOnOpen.has(message.courseId)) {
            state.unknownOnOpen.delete(message.courseId);
            state.document = { kind: "unknown", token: nextToken("doc-unknown") };
            deliverReport();
            return { ok: true };
          }
          state.document = { kind: "detail", token: nextToken("doc-detail"), courseId: message.courseId };
          if (state.holdOpen.has(message.courseId)) state.holdOpen.delete(message.courseId);
          else deliverReport();
          return { ok: true };
        }
        if (message.type === "RETURN_TO_LIST") {
          state.document = { kind: "list", token: nextToken("doc-list") };
          deliverReport();
          return { ok: true };
        }
        if (message.type === "SAFE_RETURN") {
          if (state.document.kind === "detail") {
            state.document = { kind: "list", token: nextToken("doc-safe") };
            deliverReport();
          }
          return { ok: true, cancelled: true };
        }
        return { ok: false, error: `Mensaje inesperado: ${message.type}` };
      },
    },
    scripting: {
      async executeScript() {
        return [];
      },
    },
    windows: {
      async update(windowId, properties) {
        state.windowsUpdated.push({ windowId, ...properties });
        return {};
      },
    },
  };

  async function fetchMock(url, fetchOptions) {
    const body = JSON.parse(fetchOptions.body);
    state.fetchCalls.push({ url, fetchOptions, body });
    if (state.publishFails) throw new TypeError("Failed to fetch");
    return {
      ok: true,
      async json() {
        return { ok: true, courses: body.courses.length };
      },
    };
  }

  function fakeSetTimeout(callback) {
    const id = state.nextTimerId;
    state.nextTimerId += 1;
    state.timers.set(id, callback);
    return id;
  }

  function fakeClearTimeout(id) {
    state.timers.delete(id);
  }

  const context = vm.createContext({
    chrome,
    fetch: fetchMock,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    console,
  });
  vm.runInContext(BACKGROUND_SOURCE, context, { filename: "background.js" });

  function dispatch(message, sender = {}) {
    return new Promise((resolve, reject) => {
      const keepAlive = state.listener(message, sender, resolve);
      if (keepAlive !== true) reject(new Error("El listener debe devolver true."));
    });
  }

  async function runPendingTimers() {
    const pending = [...state.timers.values()];
    state.timers.clear();
    for (const callback of pending) callback();
  }

  async function scan() {
    return (await dispatch({ type: "GET_SCAN" })).scan;
  }

  return { state, dispatch, runPendingTimers, scan, settle };
}

function openedCourses(simulator) {
  return simulator.state.requests.filter((request) => request.type === "OPEN_COURSE").map((request) => request.courseId);
}

test("recorre todas las materias, expande orientaciones por navegación y publica el snapshot", async () => {
  const simulator = createSimulator({ expandedCourses: [course("75.40", "Algoritmos y Programación III")], requested: REQUESTED });
  const started = await simulator.dispatch({ type: "START_SCAN" });
  assert.equal(started.ok, true);
  await simulator.settle();

  const scan = await simulator.scan();
  assert.equal(scan.status, "complete");
  assert.equal(scan.error, null);
  assert.equal(scan.expansionAttempted, true);
  assert.deepEqual(Object.keys(scan.catalog).sort(), ["71.22", "72.74", "75.40"]);
  assert.deepEqual(Object.keys(scan.results).sort(), ["71.22", "72.74", "75.40"]);
  assert.deepEqual(openedCourses(simulator), ["71.22", "72.74", "75.40"]);

  assert.equal(simulator.state.fetchCalls.length, 1);
  const publication = simulator.state.fetchCalls[0];
  assert.equal(publication.url, "https://proyecto-materias.vercel.app/api/horarios/sga");
  assert.equal(publication.fetchOptions.headers.Authorization, "Bearer clave-secreta");
  assert.equal(publication.body.schemaVersion, 1);
  assert.equal(publication.body.source, "sga-itba");
  assert.deepEqual(publication.body.academicPeriod, PERIOD);
  assert.deepEqual(publication.body.courses.map((item) => item.courseId), ["11.85", "71.22", "72.74", "75.40"]);
  const imported = publication.body.courses.find((item) => item.courseId === "75.40");
  assert.equal(imported.availability, "available");
  assert.equal(imported.commissions[0].meetings[0].classroom, "101");
  assert.equal(imported.error, null);
  const requested = publication.body.courses.find((item) => item.courseId === "11.85");
  assert.equal(requested.availability, "requested");
  assert.equal(scan.appSync?.status, "published");
  assert.equal(simulator.state.tabsCreated.length, 1);
  assert.equal(simulator.state.tabsCreated[0].url, "https://proyecto-materias.vercel.app/#planificar");
});

test("reutiliza una pestaña existente de la web al publicar", async () => {
  const simulator = createSimulator({ appTabs: [{ id: 55, url: "https://proyecto-materias.vercel.app/", windowId: 9 }] });
  await simulator.dispatch({ type: "START_SCAN" });
  await simulator.settle();
  const scan = await simulator.scan();
  assert.equal(scan.status, "complete");
  assert.equal(simulator.state.tabsCreated.length, 0);
  assert.deepEqual(simulator.state.tabsUpdated, [{ tabId: 55, url: "https://proyecto-materias.vercel.app/#planificar", active: true }]);
  assert.deepEqual(simulator.state.tabsReloaded, []);
  assert.deepEqual(simulator.state.windowsUpdated, [{ windowId: 9, focused: true }]);
});

test("recarga la pestaña de la web si ya está en el planificador", async () => {
  const simulator = createSimulator({ appTabs: [{ id: 55, url: "https://proyecto-materias.vercel.app/#planificar", windowId: 9 }] });
  await simulator.dispatch({ type: "START_SCAN" });
  await simulator.settle();
  assert.equal((await simulator.scan()).status, "complete");
  assert.deepEqual(simulator.state.tabsReloaded, [55]);
  assert.deepEqual(simulator.state.tabsUpdated, [{ tabId: 55, active: true }]);
  assert.equal(simulator.state.tabsCreated.length, 0);
});

test("una materia sin botón + queda registrada como error y el recorrido continúa", async () => {
  const simulator = createSimulator({
    courses: [course("71.22", "Sistemas de Inteligencia Artificial"), course("72.74", "Visualización de Información"), course("75.40", "Algoritmos y Programación III")],
    missingPlus: ["72.74"],
  });
  await simulator.dispatch({ type: "START_SCAN" });
  await simulator.settle();

  const scan = await simulator.scan();
  assert.equal(scan.status, "complete");
  assert.deepEqual(Object.keys(scan.results).sort(), ["71.22", "75.40"]);
  assert.deepEqual(Object.keys(scan.failures), ["72.74"]);
  assert.deepEqual(openedCourses(simulator), ["71.22", "72.74", "75.40"]);
  const published = simulator.state.fetchCalls[0].body.courses.find((item) => item.courseId === "72.74");
  assert.deepEqual(published.commissions, []);
  assert.match(published.error, /No se encontró el botón \+ de 72\.74/);
});

test("si no se puede abrir ninguna materia se pausa sin publicar", async () => {
  const simulator = createSimulator({
    courses: [course("71.22", "Sistemas de Inteligencia Artificial"), course("72.74", "Visualización de Información")],
    missingPlus: ["71.22", "72.74"],
  });
  await simulator.dispatch({ type: "START_SCAN" });
  await simulator.settle();

  const scan = await simulator.scan();
  assert.equal(scan.status, "paused");
  assert.match(scan.error, /No se pudo leer ninguna materia/);
  assert.deepEqual(Object.keys(scan.failures).sort(), ["71.22", "72.74"]);
  assert.equal(simulator.state.fetchCalls.length, 0);
});

test("la expansión en el mismo documento se detecta por sondeo y no por una espera fija", async () => {
  const simulator = createSimulator({
    expandedCourses: [course("75.40", "Algoritmos y Programación III")],
    expandVia: "ajax",
  });
  await simulator.dispatch({ type: "START_SCAN" });
  await simulator.settle();

  let scan = await simulator.scan();
  assert.equal(scan.status, "scanning");
  assert.equal(scan.phase, "expanding-list");
  assert.deepEqual(openedCourses(simulator), []);

  await simulator.runPendingTimers();
  await simulator.settle();

  scan = await simulator.scan();
  assert.equal(scan.status, "complete");
  assert.deepEqual(openedCourses(simulator), ["71.22", "72.74", "75.40"]);
  assert.equal(simulator.state.fetchCalls.length, 1);
});

test("una expansión que nunca termina se agota a los sondeos máximos y sigue con lo que hay", async () => {
  const simulator = createSimulator({
    expandedCourses: [course("75.40", "Algoritmos y Programación III")],
    expandVia: "ajax",
    expandBroken: true,
  });
  await simulator.dispatch({ type: "START_SCAN" });
  await simulator.settle();
  for (let attempt = 0; attempt < 10; attempt += 1) {
    await simulator.runPendingTimers();
    await simulator.settle();
  }
  const scan = await simulator.scan();
  assert.equal(scan.status, "complete");
  assert.deepEqual(openedCourses(simulator), ["71.22", "72.74"]);
});

test("una pantalla desconocida pausa el recorrido y Reanudar continúa sin releer lo ya hecho", async () => {
  const simulator = createSimulator({
    courses: [course("71.22", "Sistemas de Inteligencia Artificial"), course("72.74", "Visualización de Información"), course("75.40", "Algoritmos y Programación III")],
    unknownOnOpen: ["72.74"],
  });
  await simulator.dispatch({ type: "START_SCAN" });
  await simulator.settle();

  let scan = await simulator.scan();
  assert.equal(scan.status, "paused");
  assert.match(scan.error, /no reconoce/);
  assert.deepEqual(Object.keys(scan.results), ["71.22"]);
  assert.deepEqual(openedCourses(simulator), ["71.22", "72.74"]);
  assert.equal(simulator.state.fetchCalls.length, 0);

  // El usuario vuelve manualmente al listado de matriculación y pulsa Reanudar.
  simulator.state.document = { kind: "list", token: "doc-reanudado" };
  const resumed = await simulator.dispatch({ type: "RESUME_SCAN" });
  assert.equal(resumed.ok, true);
  await simulator.settle();

  scan = await simulator.scan();
  assert.equal(scan.status, "complete");
  assert.equal(scan.error, null);
  assert.deepEqual(Object.keys(scan.results).sort(), ["71.22", "72.74", "75.40"]);
  assert.deepEqual(openedCourses(simulator), ["71.22", "72.74", "72.74", "75.40"]);
  assert.equal(simulator.state.fetchCalls.length, 1);
});

test("Detener conserva el avance y Reanudar retoma la materia pendiente", async () => {
  const simulator = createSimulator({
    courses: [course("71.22", "Sistemas de Inteligencia Artificial"), course("72.74", "Visualización de Información")],
    holdOpen: ["71.22"],
  });
  await simulator.dispatch({ type: "START_SCAN" });
  await simulator.settle();

  let scan = await simulator.scan();
  assert.equal(scan.status, "scanning");
  assert.equal(scan.phase, "opening-detail");
  assert.equal(scan.currentCourseId, "71.22");
  assert.deepEqual(Object.keys(scan.results), []);

  const stopped = await simulator.dispatch({ type: "STOP_SCAN" });
  assert.equal(stopped.ok, true);
  await simulator.settle();
  scan = await simulator.scan();
  assert.equal(scan.status, "stopped");
  assert.equal(simulator.state.fetchCalls.length, 0);

  const resumed = await simulator.dispatch({ type: "RESUME_SCAN" });
  assert.equal(resumed.ok, true);
  await simulator.settle();
  scan = await simulator.scan();
  assert.equal(scan.status, "complete");
  assert.deepEqual(Object.keys(scan.results).sort(), ["71.22", "72.74"]);
  assert.equal(simulator.state.fetchCalls.length, 1);
});

test("si la publicación falla el snapshot queda completo y se puede reintentar", async () => {
  const simulator = createSimulator({ publishFails: true });
  await simulator.dispatch({ type: "START_SCAN" });
  await simulator.settle();

  let scan = await simulator.scan();
  assert.equal(scan.status, "complete");
  assert.equal(scan.appSync?.status, "error");
  assert.match(scan.appSync.error, /No se pudo conectar con la web/);

  simulator.state.publishFails = false;
  const retried = await simulator.dispatch({ type: "SYNC_TO_APP" });
  assert.equal(retried.ok, true);
  scan = await simulator.scan();
  assert.equal(scan.appSync?.status, "published");
  assert.equal(simulator.state.fetchCalls.length, 2);
});

test("no publica si falta la clave e informa el error", async () => {
  const simulator = createSimulator({ apiKey: null });
  await simulator.dispatch({ type: "START_SCAN" });
  await simulator.settle();
  const scan = await simulator.scan();
  assert.equal(scan.status, "complete");
  assert.equal(scan.appSync?.status, "error");
  assert.match(scan.appSync.error, /clave privada de publicación/);
  assert.equal(simulator.state.fetchCalls.length, 0);
});

test("no publica si no pudo detectar el período académico", async () => {
  const simulator = createSimulator({ period: null });
  await simulator.dispatch({ type: "START_SCAN" });
  await simulator.settle();
  const scan = await simulator.scan();
  assert.equal(scan.status, "complete");
  assert.equal(scan.appSync?.status, "error");
  assert.match(scan.appSync.error, /período académico/);
  assert.equal(simulator.state.fetchCalls.length, 0);
});
