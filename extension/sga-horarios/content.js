(() => {
  "use strict";

  if (globalThis.__sgaScheduleExporterLoaded) return;
  globalThis.__sgaScheduleExporterLoaded = true;
  const parser = globalThis.SgaParser;
  if (!parser) return;

  const pageToken = (() => {
    try {
      if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    } catch {
      // Sin crypto.randomUUID se usa un identificador de documento suficiente para esta pestaña.
    }
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  })();

  let pendingActionTimer = null;

  function cancelScheduledAction() {
    if (pendingActionTimer !== null) {
      window.clearTimeout(pendingActionTimer);
      pendingActionTimer = null;
    }
  }

  function scheduleAction(callback, delay = 900) {
    cancelScheduledAction();
    pendingActionTimer = window.setTimeout(() => {
      pendingActionTimer = null;
      callback();
    }, delay);
  }

  function findElementByText(selector, text) {
    const expected = parser.comparable(text);
    return [...document.querySelectorAll(selector)].find((element) =>
      parser.comparable(element.innerText || element.textContent || element.value).includes(expected),
    );
  }

  function findCourseRow(courseId) {
    for (const table of document.querySelectorAll("table")) {
      for (const row of table.querySelectorAll("tr")) {
        const firstCell = row.querySelector("td");
        const parsed = parser.parseCourseLabel(firstCell?.innerText || firstCell?.textContent);
        if (parsed?.courseId === courseId) return row;
      }
    }
    return null;
  }

  function findEnrollmentControl(row) {
    if (!row) return null;
    const cells = [...row.querySelectorAll("td")];
    const targetCell = cells.at(-1) || row;
    const image = targetCell.querySelector("img");
    return image?.closest("a, button, [onclick]") ||
      targetCell.querySelector("a[href], button, input[type='image'], input[type='submit'], [onclick]");
  }

  function reportPage() {
    chrome.runtime.sendMessage({
      type: "PAGE_STATE",
      payload: { ...parser.classifyPage(document), pageToken },
    }).catch(() => {
      // La extensión pudo recargarse o la pestaña estar cerrándose.
    });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === "REQUEST_PAGE_STATE") {
      sendResponse({ ok: true, pageToken });
      reportPage();
      return;
    }
    if (message.type === "EXPAND_ORIENTATIONS") {
      const control = findElementByText("a, button", "Mostrar los cursos de todas las orientaciones");
      if (!control) {
        sendResponse({ ok: false, code: "EXPAND_CONTROL_NOT_FOUND", error: "No se encontró el enlace para mostrar todas las orientaciones." });
        return;
      }
      cancelScheduledAction();
      sendResponse({ ok: true, pageToken });
      control.click();
      return;
    }
    if (message.type === "OPEN_COURSE") {
      const control = findEnrollmentControl(findCourseRow(message.courseId));
      if (!control) {
        sendResponse({ ok: false, code: "COURSE_NOT_FOUND", error: `No se encontró el botón + de ${message.courseId}.` });
        return;
      }
      scheduleAction(() => control.click());
      sendResponse({ ok: true, pageToken });
      return;
    }
    if (message.type === "RETURN_TO_LIST") {
      const cancel = findElementByText("button, input[type='submit'], input[type='button'], a", "Cancelar");
      if (!cancel) {
        sendResponse({ ok: false, code: "CANCEL_NOT_FOUND", error: "No se encontró el botón Cancelar. El recorrido se pausó por seguridad." });
        return;
      }
      scheduleAction(() => cancel.click());
      sendResponse({ ok: true, pageToken });
      return;
    }
    if (message.type === "SAFE_RETURN") {
      cancelScheduledAction();
      const cancel = findElementByText("button, input[type='submit'], input[type='button'], a", "Cancelar");
      if (cancel) scheduleAction(() => cancel.click(), 200);
      sendResponse({ ok: true, pageToken, cancelled: Boolean(cancel) });
    }
  });

  reportPage();
})();
