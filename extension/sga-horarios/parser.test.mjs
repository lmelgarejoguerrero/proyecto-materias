import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

await import("./parser.js");
const {
  parseAcademicPeriod,
  parseCourseDetail,
  parseCourseLabel,
  parseMeetings,
  parseRequestedCourses,
} = globalThis.SgaParser;

assert.deepEqual(parseCourseLabel("71.22 - Sistemas de Inteligencia Artificial (3 Créditos)"), {
  courseId: "71.22",
  courseName: "Sistemas de Inteligencia Artificial",
  credits: 3,
});
assert.deepEqual(parseCourseLabel("72.74 - Visualización de Información"), {
  courseId: "72.74",
  courseName: "Visualización de Información",
  credits: null,
});

const meetings = parseMeetings("Martes (16:00 - 19:00) - Aula ITBA: 401F #----> Sede Distrito Financiero Aula externa: Presencial | Viernes (13:00 - 16:00) - Aula ITBA: 701F #----> Sede Distrito Financiero Aula externa: Presencial |");
assert.equal(meetings.length, 2);
assert.equal(meetings[0].building, "SDF");
assert.equal(meetings[1].day, "FRIDAY");
assert.equal(meetings[1].classroom, "701F");

const padded = parseMeetings("Lunes (9:00 - 10:30) - Aula ITBA: 101 #----> Sede Distrito Financiero Aula externa: Presencial |");
assert.equal(padded.length, 1);
assert.equal(padded[0].time_from, "09:00:00");
assert.equal(padded[0].time_to, "10:30:00");
assert.equal(padded[0].classroom, "101");

const virtual = parseMeetings("Viernes 16:00 - 19:00 - Aula externa: Virtual sincrónica ()");
assert.deepEqual(
  { day: virtual[0].day, time_from: virtual[0].time_from, time_to: virtual[0].time_to, classroom: virtual[0].classroom, building: virtual[0].building },
  { day: "FRIDAY", time_from: "16:00:00", time_to: "19:00:00", classroom: "Virtual sincrónica", building: "Online" },
);

function textNode(text) {
  return { innerText: text, textContent: text, querySelectorAll: () => [] };
}

function fakeTable(headers, rows) {
  const headerRow = { querySelectorAll: (selector) => (selector === "th, td" ? headers.map(textNode) : []) };
  const dataRows = rows.map((cells) => ({ querySelectorAll: (selector) => (selector === "td" ? cells.map(textNode) : []) }));
  return {
    querySelector: (selector) => (selector === "tr" ? headerRow : null),
    querySelectorAll: (selector) => (selector === "tr" ? [headerRow, ...dataRows] : []),
  };
}

function fakeRoot({ headings = [], tables = [] } = {}) {
  return {
    body: { innerText: "" },
    querySelectorAll: (selector) => {
      if (selector.includes("h1")) return headings.map(textNode);
      if (selector === "table") return tables;
      return [];
    },
  };
}

const detail = parseCourseDetail(fakeRoot({
  headings: ["Materia: 71.22 - Sistemas de Inteligencia Artificial (3 Créditos)"],
  tables: [fakeTable(["Selección", "Comisión", "Solicitantes", "Cupo disponible", "Horarios"], [
    ["", "A", "48", "0", "Martes (16:00 - 19:00) - Aula ITBA: 401F #----> Sede Distrito Financiero Aula externa: Presencial |"],
    ["", "B", "12", "5", "Lunes (9:00 - 11:00) - Aula externa: Virtual sincrónica ()"],
  ])],
}));
assert.equal(detail.courseId, "71.22");
assert.equal(detail.courseName, "Sistemas de Inteligencia Artificial");
assert.equal(detail.credits, 3);
assert.equal(detail.commissions.length, 2);
assert.equal(detail.commissions[0].applicants, 48);
assert.equal(detail.commissions[0].availableSeats, 0);
assert.equal(detail.commissions[1].meetings[0].classroom, "Virtual sincrónica");
assert.equal(detail.commissions[1].meetings[0].time_from, "09:00:00");

const requested = parseRequestedCourses(fakeRoot({
  tables: [fakeTable(["Materia", "Comisión", "Horarios", "Dar de baja"], [
    ["11.85 - Finanzas (3 Créditos)", "", "Lunes 19:00 - 22:00 - Aula externa: Virtual sincrónica ()", "Dar de baja"],
  ])],
}));
assert.equal(requested.length, 1);
assert.equal(requested[0].availability, "requested");
assert.equal(requested[0].commissions[0].name, "Sin comisión");
assert.equal(requested[0].commissions[0].meetings[0].classroom, "Virtual sincrónica");

assert.deepEqual(
  parseAcademicPeriod({ body: { innerText: "Matriculación 2° Cuat. 2026" } }),
  { year: 2026, period: 2, label: "2° Cuat. 2026" },
);
assert.equal(parseAcademicPeriod({ body: { innerText: "Matriculación Segundo Cuatrimestre 2026" } })?.period, 2);

const snapshotUrl = new URL("../../horarios-sga-2026-2.json", import.meta.url);
if (existsSync(snapshotUrl)) {
  const snapshot = JSON.parse(readFileSync(snapshotUrl, "utf8"));
  let checked = 0;
  for (const course of snapshot.courses) {
    for (const commission of course.commissions) {
      const parsed = parseMeetings(commission.rawSchedule);
      assert.equal(parsed.length, commission.meetings.length, `${course.courseId} ${commission.name}`);
      commission.meetings.forEach((stored, index) => {
        const pick = (meeting) => ({
          day: meeting.day,
          time_from: meeting.time_from,
          time_to: meeting.time_to,
          building: meeting.building,
        });
        assert.deepEqual(pick(parsed[index]), pick(stored));
        assert.equal(parsed[index].classroom, stored.classroom.replace(/\s*\(\)$/, ""));
      });
      checked += 1;
    }
  }
  assert.ok(checked >= 60, "El snapshot de ejemplo debe cubrir suficientes comisiones.");
}

console.log("SGA parser: pruebas superadas");
