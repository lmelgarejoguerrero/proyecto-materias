import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

async function loadSource(path) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
}

const schedule = await loadSource("../src/lib/scheduleUtils.ts");
const sga = await loadSource("../src/lib/sgaScheduleUtils.ts");
const planner = await loadSource("../src/lib/plannerUtils.ts");
const meeting = (from = "09:00:00", to = "11:00:00", extra = {}) => ({ day: "MONDAY", time_from: from, time_to: to, classroom: "101", building: "SDF", ...extra });
const event = (id, from, to, extra = {}) => ({ ...meeting(from, to), id, courseId: id, courseName: id, commissionId: "A", commissionName: "A", isReference: false, sourceYear: 2026, sourcePeriod: 2, ...extra });
const snapshot = (courses) => ({ schemaVersion: 1, source: "sga-itba", academicPeriod: { year: 2026, period: 2, label: "2° 2026" }, capturedAt: null, courses });
const importedCourse = (id, room = "Nueva") => ({ courseId: id, courseName: id, credits: 3, availability: "available", commissions: [{ name: "A", applicants: null, availableSeats: 2, meetings: [meeting(undefined, undefined, { classroom: room })] }] });
const baseSubject = (id, room) => ({ subject_id: id, name: id, credits: 3, course_start: "2026-08-01", course_end: "2026-12-01", commissions: [{ name: "A", schedule: [meeting(undefined, undefined, { classroom: room })] }] });

test("detects fixed-time virtual conflicts but ignores explicit asynchronous work", () => {
  const left = event("A", "09:00", "11:00");
  const online = event("B", "10:00", "12:00", { building: "Online", classroom: "Zoom" });
  assert.equal(schedule.detectScheduleConflicts([left, online]).length, 1);
  const asynchronous = { ...online, classroom: "Virtual asincrónica ()" };
  assert.deepEqual(schedule.detectScheduleConflicts([left, asynchronous]), []);
});

test("adjacent meetings and different days do not conflict; invalid ranges are skipped", () => {
  const left = event("A", "09:00", "11:00");
  assert.deepEqual(schedule.detectScheduleConflicts([
    left, event("B", "11:00", "12:00"), event("C", "09:00", "11:00", { day: "TUESDAY" }),
    event("D", "bad", "15:00"), event("E", "14:00", "10:00"),
  ]), []);
  assert.equal(schedule.isValidScheduleMeeting(meeting("12:70", "13:00")), false);
  assert.equal(schedule.isValidScheduleMeeting(meeting("12:00:80", "13:00")), false);
  assert.equal(schedule.isValidScheduleMeeting(meeting("12:00", "13:00", { day: "FUNDAY" })), false);
});

test("overlap layout reuses columns for chained events, including meetings of one course", () => {
  const layout = schedule.layoutScheduleEvents([
    event("A", "09:00", "11:00"), event("B", "10:00", "12:00"), event("C", "11:00", "13:00"),
    event("D", "14:00", "15:00"),
  ]);
  assert.equal(layout.get("A").count, 2);
  assert.equal(layout.get("C").index, layout.get("A").index);
  assert.equal(layout.get("D").count, 1);
});

test("SGA overrides every duplicate without modifying the original response", () => {
  const base = { carrera: { "2026": { "2": [baseSubject("A", "Old 1"), baseSubject("A", "Old 2")] } } };
  const original = structuredClone(base);
  const merged = sga.mergeSgaScheduleSnapshot(base, snapshot([importedCourse("A")]));
  assert.deepEqual(base, original);
  assert.equal(schedule.normalizeScheduleData(merged)[0].commissions[0].meetings[0].classroom, "Nueva");
  assert.equal(schedule.normalizeScheduleData(merged)[0].commissions[0].source, "sga");
});

test("a newer partial SGA snapshot keeps courses imported by an older snapshot", () => {
  const initial = sga.mergeSgaScheduleSnapshot({}, snapshot([importedCourse("A")]));
  const updated = sga.mergeSgaScheduleSnapshot(initial, snapshot([importedCourse("B")]));
  assert.deepEqual(schedule.normalizeScheduleData(updated).map((item) => item.courseId).sort(), ["A", "B"]);
  assert.equal(schedule.normalizeScheduleData(initial).length, 1);
});

test("SGA overrides its commissions and keeps CEITBA ones missing from the snapshot", () => {
  const base = {
    carrera: {
      "2026": {
        "2": [{
          ...baseSubject("A", "Old"),
          commissions: [
            { name: "A", schedule: [meeting(undefined, undefined, { classroom: "Old" })] },
            { name: "B", available_seats: 5, schedule: [meeting("11:00:00", "13:00:00", { classroom: "Ceitba B" })] },
          ],
        }],
      },
    },
  };
  const merged = sga.mergeSgaScheduleSnapshot(base, snapshot([importedCourse("A")]));
  const commissions = schedule.normalizeScheduleData(merged)[0].commissions;
  assert.deepEqual(
    commissions.map((commission) => [commission.name, commission.source, commission.meetings[0].classroom]),
    [["A", "sga", "Nueva"], ["B", "ceitba", "Ceitba B"]],
  );
  assert.equal(commissions[1].availableSeats, 5);
});

test("an SGA course without usable commissions keeps the CEITBA offering", () => {
  const base = { carrera: { "2026": { "2": [baseSubject("A", "Ceitba A")] } } };
  const empty = snapshot([{ ...importedCourse("A"), commissions: [] }]);
  const merged = sga.mergeSgaScheduleSnapshot(base, empty);
  const [commission] = schedule.normalizeScheduleData(merged)[0].commissions;
  assert.equal(commission.source, "ceitba");
  assert.equal(commission.meetings[0].classroom, "Ceitba A");
});

test("commission labels show the schedule source before seats and meetings", () => {
  const normalized = schedule.normalizeScheduleData({ carrera: { "2026": { "2": [baseSubject("A", "101")] } } });
  assert.equal(
    schedule.formatCommission(normalized[0].commissions[0]),
    "CEITBA · Comisión A · Lun 09:00–11:00 101 (SDF)",
  );
  const sgaNormalized = schedule.normalizeScheduleData(
    sga.mergeSgaScheduleSnapshot({}, snapshot([importedCourse("A")])),
  );
  assert.equal(
    schedule.formatCommission(sgaNormalized[0].commissions[0]),
    "SGA · Comisión A · 2 cupos · Lun 09:00–11:00 Nueva (SDF)",
  );
});

test("campuses far apart require travel time between classes", () => {
  const sdf = event("A", "09:00", "11:00", { building: "SDF" });
  const sdt = event("B", "11:00", "13:00", { building: "SDT" });
  const far = schedule.detectScheduleConflicts([sdf, sdt]);
  assert.equal(far.length, 1);
  assert.equal(far[0].kind, "commute");
  assert.equal(far[0].gapMinutes, 0);
  assert.equal(far[0].requiredGapMinutes, 30);
  assert.equal(schedule.campusTravelMinutes("SDF", "SDR"), 30);
  assert.equal(schedule.campusTravelMinutes("SDT", "SDR"), 10);
  assert.equal(schedule.campusTravelMinutes("SDF", "SDF"), 0);
  assert.equal(schedule.campusTravelMinutes("Online", "SDF"), 0);
  assert.equal(schedule.detectScheduleConflicts([sdf, event("B", "11:29", "13:00", { building: "SDT" })]).length, 1);
  assert.deepEqual(schedule.detectScheduleConflicts([sdf, event("B", "11:30", "13:00", { building: "SDT" })]), []);
  // SDT and SDR are three blocks apart: 10 minutes are enough.
  const near = schedule.detectScheduleConflicts([
    event("A", "09:00", "11:00", { building: "SDT" }),
    event("B", "11:00", "13:00", { building: "SDR" }),
  ]);
  assert.equal(near.length, 1);
  assert.equal(near[0].requiredGapMinutes, 10);
  assert.deepEqual(schedule.detectScheduleConflicts([
    event("A", "09:00", "11:00", { building: "SDT" }),
    event("B", "11:10", "13:00", { building: "SDR" }),
  ]), []);
  const overlap = schedule.detectScheduleConflicts([sdf, event("B", "10:00", "12:00", { building: "SDR" })]);
  assert.equal(overlap.length, 1);
  assert.equal(overlap[0].kind, "overlap");
  assert.equal(overlap[0].from, "10:00");
  assert.equal(overlap[0].to, "11:00");
});

test("time blocks validate ranges and overlap classes on the same day", () => {
  const block = { id: "b1", day: "MONDAY", from: "10:00", to: "12:00", label: "Trabajo" };
  assert.equal(planner.isValidPlannerBlock(block), true);
  assert.equal(planner.isValidPlannerBlock({ ...block, to: "09:00" }), false);
  assert.equal(planner.isValidPlannerBlock({ ...block, day: "FUNDAY" }), false);
  assert.equal(planner.isValidPlannerBlock({ ...block, from: "9:00" }), false);
  const overlaps = schedule.detectBlockOverlaps(
    [event("A", "09:00", "11:00"), event("B", "12:00", "13:00"), event("C", "10:30", "11:30", { day: "TUESDAY" })],
    [block],
  );
  assert.deepEqual(
    overlaps.map((item) => [item.eventId, item.blockId, item.from, item.to, item.blockLabel]),
    [["A", "b1", "10:00", "11:00", "Trabajo"]],
  );
});

test("snapshot validation rejects malformed schedule values and negative credits", () => {
  assert.ok(sga.parseSgaScheduleSnapshot(JSON.stringify(snapshot([importedCourse("A")]))));
  for (const invalid of [null, {}, snapshot([{ ...importedCourse("A"), credits: -3 }]), snapshot([{ ...importedCourse("A"), commissions: [{ name: "A", meetings: [meeting("25:00", "26:00")] }] }])]) {
    assert.equal(sga.parseSgaScheduleSnapshot(JSON.stringify(invalid)), null);
  }
});

test("reference schedules come from the closest published offering, even another year", () => {
  const offering = (year, period, count = 1) => ({
    courseId: "A", courseName: "A", year, period, courseStart: "", courseEnd: "",
    commissions: Array.from({ length: count }, (_, index) => ({ id: `c${index}` })),
  });
  const list = [offering(2025, 2), offering(2026, 2), offering(2025, 1, 0)];
  assert.equal(schedule.findReferenceOffering(list, "A", 2027, 1).year, 2026);
  assert.equal(schedule.findReferenceOffering(list, "A", 2027, 1).period, 2);
  assert.equal(schedule.findReferenceOffering(list, "A", 2025, 1).year, 2025);
  assert.equal(schedule.findReferenceOffering([offering(2026, 1), offering(2026, 2)], "A", 2026, 1).period, 2);
  assert.equal(schedule.findReferenceOffering([offering(2026, 2)], "A", 2026, 2), undefined);
  assert.equal(schedule.findReferenceOffering([], "A", 2027, 1), undefined);
});

test("normalization skips malformed publications without losing valid offerings", () => {
  const result = schedule.normalizeScheduleData({ bad: null, career: { year: { subjects: [null, baseSubject("A", "101"), { ...baseSubject("B", "101"), course_start: "invalid" }] } } });
  assert.deepEqual(result.map((item) => item.courseId), ["A"]);
});

const course = (id, prerequisites = [], extra = {}) => ({ id, nombre: id, creditos: 6, cuatrimestre: 1, creditosRequeridos: 0, correlativas: prerequisites, tipoCorrelativa: "cursada", grupo: "obligatoria", ...extra });

test("future planning unlocks prerequisites only after previous terms", () => {
  const courses = [course("A"), course("B", ["A"]), course("C", ["B"])];
  const plan = { first: ["A"], second: ["B"] };
  const slots = ["first", "second", "third"];
  assert.equal(planner.projectPlannerEligibility(courses, {}, plan, slots, "first").B.ready, false);
  assert.equal(planner.projectPlannerEligibility(courses, {}, plan, slots, "second").B.projected, true);
  assert.equal(planner.projectPlannerEligibility(courses, {}, plan, slots, "third").C.projected, true);
});

test("concurrent courses and invalid prerequisites cannot unlock future courses", () => {
  const courses = [course("A"), course("B", ["A"]), course("C", ["B"])];
  const result = planner.projectPlannerEligibility(courses, {}, { first: ["A", "B"] }, ["first", "second"], "second");
  assert.equal(result.C.ready, false);
  assert.deepEqual(result.C.missingPrerequisites, ["B"]);
});

test("final prerequisites require approval and projected credits are not double counted", () => {
  const courses = [course("A"), course("B", ["A"], { tipoCorrelativa: "final" }), course("C", [], { creditosRequeridos: 12 })];
  const actual = planner.projectPlannerEligibility(courses, { A: "regular" }, {}, ["first"], "first");
  assert.equal(actual.B.ready, false);
  const projected = planner.projectPlannerEligibility(courses, { A: "aprobada" }, { first: ["A"] }, ["first", "second"], "second");
  assert.equal(projected.C.missingCredits, 6);
});

test("restoring a plan retains past and distant future terms, active selection and commissions", () => {
  const stored = planner.parsePlannerStorage(JSON.stringify({
    version: 3, slotActivoId: "2025-2", planificador: { "2025-2": ["A"], "2031-1": ["B"] },
    comisiones: { "2025-2": { A: "commission-2025" }, "2031-1": { B: "commission-2031" } },
  }));
  assert.ok(stored);
  const current = ["2026-2", "2027-1", "2027-2", "2028-1", "2028-2", "2029-1"].map((id) => ({ id }));
  const slots = planner.restorePlannerSlots(current, stored);
  assert.deepEqual(slots.map((slot) => slot.id), ["2025-2", "2026-2", "2027-1", "2027-2", "2028-1", "2028-2", "2029-1", "2031-1"]);
  assert.equal(stored.active, "2025-2");
  assert.deepEqual(stored.plan["2025-2"], ["A"]);
  assert.equal(stored.plan["2026-2"], undefined);
  assert.equal(stored.commissions["2025-2"].A, "commission-2025");
});

test("restoring a plan keeps time blocks and rejects invalid ones", () => {
  const stored = planner.parsePlannerStorage(JSON.stringify({
    version: 3,
    planificador: { "2026-2": ["A"] },
    comisiones: {},
    bloqueos: {
      "2026-2": [{ id: "b1", day: "MONDAY", from: "09:00", to: "17:00", label: "Trabajo" }],
      "2027-1": [{ id: "b2", day: "FRIDAY", from: "08:00", to: "10:00", label: "  Inglés  " }],
    },
  }));
  assert.ok(stored);
  assert.equal(stored.blocks["2026-2"].length, 1);
  assert.equal(stored.blocks["2027-1"][0].label, "Inglés");
  const slots = planner.restorePlannerSlots([{ id: "2026-2" }], stored);
  assert.deepEqual(slots.map((slot) => slot.id), ["2026-2", "2027-1"]);
  const invalid = [
    { "2026-2": [{ id: "b1", day: "MONDAY", from: "18:00", to: "09:00", label: "" }] },
    { "2026-2": [{ id: "b1", day: "FUNDAY", from: "09:00", to: "10:00", label: "" }] },
    { "2026-2": [{ id: "b1", day: "MONDAY", from: "09:00", to: "10:00", label: "" }, { id: "b1", day: "TUESDAY", from: "09:00", to: "10:00", label: "" }] },
    { "bad-slot": [] },
  ];
  for (const bloqueos of invalid) {
    assert.equal(planner.parsePlannerStorage(JSON.stringify({ planificador: {}, bloqueos })), null);
  }
});

test("restoring a plan keeps pinned subjects and commissions and rejects malformed ones", () => {
  const stored = planner.parsePlannerStorage(JSON.stringify({
    version: 3,
    slotActivoId: "2026-2",
    planificador: { "2026-2": ["B", "C"] },
    comisiones: { "2026-2": { B: "commission-1" } },
    materiasFijas: ["B", "C", "B"],
    comisionesFijas: ["B", "B"],
  }));
  assert.ok(stored);
  assert.deepEqual(stored.pinnedCourses, ["B", "C"]);
  assert.deepEqual(stored.pinnedCommissions, ["B"]);
  const legacy = planner.parsePlannerStorage('{"2026-2":["B"],"materiasFijas":["B"],"comisionesFijas":["B"]}');
  assert.deepEqual(legacy.plan, { "2026-2": ["B"] });
  assert.deepEqual(legacy.pinnedCourses, ["B"]);
  assert.deepEqual(legacy.pinnedCommissions, ["B"]);
  const invalid = [
    { materiasFijas: "B" },
    { materiasFijas: ["B", 42] },
    { materiasFijas: [""] },
    { comisionesFijas: { B: true } },
    { comisionesFijas: ["x".repeat(41)] },
  ];
  for (const pins of invalid) {
    const raw = JSON.stringify({ planificador: { "2026-2": ["B"] }, ...pins });
    assert.equal(planner.parsePlannerStorage(raw), null);
  }
});

test("invalid stored plans remain distinguishable from an empty plan", () => {
  assert.deepEqual(planner.parsePlannerStorage(null), { plan: {}, commissions: {}, blocks: {} });
  for (const raw of ["", "broken json", "null", "[]", '{"planificador":null}', '{"planificador":{"2026-3":["A"]}}', '{"planificador":{"2026-2":"A"}}']) {
    assert.equal(planner.parsePlannerStorage(raw), null);
  }
  assert.deepEqual(planner.parsePlannerStorage('{"2025-1":["A"]}').plan, { "2025-1": ["A"] });
});

test("saved active or commission-only terms also remain available in chronological order", () => {
  const slots = planner.restorePlannerSlots([{ id: "2026-2" }], {
    active: "2024-1", plan: {}, commissions: { "2025-1": {} }, blocks: {},
  });
  assert.deepEqual(slots.map((slot) => slot.id), ["2024-1", "2025-1", "2026-2"]);
  assert.equal(slots[0].label, "1° cuatrimestre de 2024");
});

test("el cuatrimestre a planificar avanza cuando terminan las clases", () => {
  const term = (year, month, day) => planner.getCurrentPlannerTerm(new Date(year, month - 1, day));
  assert.deepEqual(term(2026, 1, 1), { id: "2026-1", year: 2026, period: 1 });
  assert.deepEqual(term(2026, 6, 30), { id: "2026-1", year: 2026, period: 1 });
  assert.deepEqual(term(2026, 7, 1), { id: "2026-2", year: 2026, period: 2 });
  assert.deepEqual(term(2026, 11, 30), { id: "2026-2", year: 2026, period: 2 });
  assert.deepEqual(term(2026, 12, 1), { id: "2027-1", year: 2027, period: 1 });
  assert.deepEqual(term(2026, 12, 28), { id: "2027-1", year: 2027, period: 1 });
});
