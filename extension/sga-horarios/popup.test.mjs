import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const POPUP_JS = readFileSync(new URL("./popup.js", import.meta.url), "utf8");
const POPUP_HTML = readFileSync(new URL("./popup.html", import.meta.url), "utf8");
const IDS = [...POPUP_HTML.matchAll(/id="([^"]+)"/g)].map((match) => match[1]);

function makeElement() {
  const listeners = {};
  return {
    hidden: false,
    disabled: false,
    textContent: "",
    value: "",
    placeholder: "",
    className: "",
    style: {},
    attrs: {},
    addEventListener(type, listener) {
      (listeners[type] ||= []).push(listener);
    },
    setAttribute(name, value) {
      this.attrs[name] = value;
    },
    async fire(type, event = {}) {
      for (const listener of listeners[type] || []) {
        await listener({ preventDefault() {}, ...event });
      }
    },
  };
}

function baseScan(overrides = {}) {
  return {
    status: "scanning",
    tabId: 7,
    catalog: { "71.22": { courseId: "71.22", courseName: "Sistemas de Inteligencia Artificial", credits: 3 } },
    requestedCourses: {},
    results: {},
    failures: {},
    currentCourseId: null,
    error: null,
    ...overrides,
  };
}

async function createPopup({ scan = null, key = null } = {}) {
  const elements = Object.fromEntries(IDS.map((id) => [id, makeElement()]));
  const state = { scan, key, sent: [], handlers: {}, storageListeners: [] };
  const chrome = {
    storage: {
      local: {
        async get() {
          return state.key ? { sgaImportKey: state.key } : {};
        },
        async set(values) {
          if ("sgaImportKey" in values) state.key = values.sgaImportKey;
        },
        async remove(name) {
          if (name === "sgaImportKey") state.key = null;
        },
      },
      onChanged: {
        addListener(listener) {
          state.storageListeners.push(listener);
        },
      },
    },
    runtime: {
      async sendMessage(message) {
        state.sent.push(message);
        const handler = state.handlers[message.type];
        if (handler) return handler(message);
        if (message.type === "GET_SCAN") return { ok: true, scan: state.scan };
        return { ok: true };
      },
    },
  };
  const document = {
    querySelector(selector) {
      return selector.startsWith("#") ? elements[selector.slice(1)] || null : null;
    },
    createElement() {
      return makeElement();
    },
  };
  const window = {
    setTimeout(callback) {
      callback();
      return 1;
    },
  };
  const context = vm.createContext({
    chrome,
    document,
    window,
    console,
    Blob: class {},
    URL: { createObjectURL: () => "blob:test", revokeObjectURL() {} },
  });
  vm.runInContext(POPUP_JS, context, { filename: "popup.js" });

  async function settle() {
    for (let round = 0; round < 10; round += 1) await new Promise((resolve) => setImmediate(resolve));
  }
  async function click(id) {
    await elements[id].fire("click");
    await settle();
  }
  async function storageChange(newValue) {
    for (const listener of state.storageListeners) listener({ sgaScheduleScan: { newValue } });
    await settle();
  }

  return { elements, state, settle, click, storageChange };
}

test("el popup refleja en vivo el avance y la publicación al cambiar el almacenamiento", async () => {
  const popup = await createPopup({ scan: baseScan({ currentCourseId: "71.22" }) });
  await popup.settle();

  let { elements } = popup;
  assert.equal(elements["status-label"].textContent, "Actualizando horarios");
  assert.equal(elements["status-detail"].textContent, "Leyendo 71.22. No cierres la pestaña del SGA.");
  assert.equal(elements.start.hidden, true);
  assert.equal(elements.stop.hidden, false);
  assert.equal(elements["progress-track"].attrs["aria-valuemax"], "1");
  assert.equal(elements["progress-track"].attrs["aria-valuenow"], "0");

  await popup.storageChange(baseScan({
    status: "complete",
    results: { "71.22": { courseId: "71.22" } },
    appSync: { status: "published", courses: 1 },
  }));

  ({ elements } = popup);
  assert.equal(elements["status-label"].textContent, "Web actualizada");
  assert.match(elements["status-detail"].textContent, /publicadas para todos/);
  assert.equal(elements["project-status"].textContent, "1 materias guardadas persistentemente en la web.");
  assert.equal(elements["sync-app"].textContent, "Volver a publicar en la web");
  assert.equal(elements["sync-app"].disabled, false);
  assert.equal(elements.download.disabled, false);
  assert.equal(elements["progress-bar"].style.width, "100%");
  assert.equal(elements.error.hidden, true);
});

test("el error al iniciar desde una pestaña incorrecta queda visible tras el refresco", async () => {
  const popup = await createPopup();
  await popup.settle();
  popup.state.handlers.START_SCAN = async () => ({ ok: false, error: "Abrí primero la pantalla de matriculación del SGA." });

  await popup.click("start");
  assert.deepEqual(popup.state.sent.map((message) => message.type), ["GET_SCAN", "START_SCAN", "GET_SCAN"]);
  assert.equal(popup.elements.error.hidden, false);
  assert.equal(popup.elements.error.textContent, "Abrí primero la pantalla de matriculación del SGA.");
});

test("una pausa con avance ofrece Reanudar y conserva el mensaje de error", async () => {
  const popup = await createPopup({
    scan: baseScan({
      status: "paused",
      catalog: { "71.22": { courseId: "71.22" }, "72.74": { courseId: "72.74" } },
      results: { "71.22": { courseId: "71.22" } },
      error: "La extensión llegó a una pantalla del SGA que no reconoce.",
    }),
  });
  await popup.settle();

  const { elements } = popup;
  assert.equal(elements["status-label"].textContent, "Recorrido pausado");
  assert.equal(elements.resume.hidden, false);
  assert.equal(elements.restart.hidden, false);
  assert.equal(elements.start.hidden, true);
  assert.equal(elements.stop.hidden, true);
  assert.equal(elements["progress-label"].textContent, "1 de 2 materias");
  assert.equal(elements.error.hidden, false);
  assert.match(elements.error.textContent, /no reconoce/);

  popup.state.handlers.RESUME_SCAN = async () => {
    popup.state.scan = { ...popup.state.scan, status: "scanning", error: null };
    return { ok: true };
  };
  await popup.click("resume");
  assert.equal(popup.state.sent.at(-2).type, "RESUME_SCAN");
  assert.equal(elements.resume.hidden, true);
  assert.equal(elements.stop.hidden, false);
  assert.equal(elements["status-label"].textContent, "Actualizando horarios");
  assert.equal(elements.error.hidden, true);
});

test("guarda la clave con Enter, permite borrarla y muestra el error de publicación", async () => {
  const popup = await createPopup();
  await popup.settle();
  const { elements } = popup;
  assert.equal(elements["clear-key"].hidden, true);

  elements["import-key"].value = "  clave-secreta  ";
  await elements["import-key"].fire("keydown", { key: "Enter" });
  await popup.settle();
  assert.equal(popup.state.key, "clave-secreta");
  assert.equal(elements["import-key"].value, "");
  assert.equal(elements["clear-key"].hidden, false);
  assert.equal(elements["key-status"].textContent, "Clave guardada en esta extensión.");
  assert.equal(elements["import-key"].placeholder, "Clave guardada");

  await popup.click("clear-key");
  assert.equal(popup.state.key, null);
  assert.equal(elements["clear-key"].hidden, true);
  assert.equal(elements["key-status"].textContent, "Todavía no configurada.");

  await popup.storageChange(baseScan({ status: "complete", results: { "71.22": {} } }));
  popup.state.handlers.SYNC_TO_APP = async () => ({ ok: false, error: "Clave de actualización inválida." });
  await popup.click("sync-app");
  assert.equal(elements.error.hidden, false);
  assert.equal(elements.error.textContent, "Clave de actualización inválida.");
});

test("una materia con error se informa en el progreso", async () => {
  const popup = await createPopup({
    scan: baseScan({
      status: "complete",
      catalog: { "71.22": { courseId: "71.22" }, "72.74": { courseId: "72.74" } },
      results: { "71.22": { courseId: "71.22" } },
      failures: { "72.74": "No se encontró el botón + de 72.74." },
      appSync: { status: "published", courses: 2 },
    }),
  });
  await popup.settle();
  const { elements } = popup;
  assert.equal(elements["progress-label"].textContent, "2 de 2 materias · 1 con error");
  assert.match(elements["status-detail"].textContent, /1 no se pudieron leer/);
});
