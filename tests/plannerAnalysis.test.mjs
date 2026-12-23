import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./load-typescript.mjs";

const analysis = loadTypeScript("src/lib/plannerAnalysis.ts");

const slots = (...ids) => ids.map((id) => {
  const [year, period] = id.split("-").map(Number);
  return { id, year, period, label: `${period}° cuatrimestre de ${year}`, shortLabel: `${year} · ${period}°` };
});

const SLOTS = slots("2026-2", "2027-1", "2027-2", "2028-1");
const SLOT_IDS = SLOTS.map((slot) => slot.id);

const course = (id, extra = {}) => ({
  id,
  nombre: id,
  creditos: 6,
  cuatrimestre: 1,
  creditosRequeridos: 0,
  correlativas: [],
  tipoCorrelativa: "cursada",
  grupo: "obligatoria",
  estadoOferta: "activa",
  ...extra,
});

test("evaluatePlan proyecta requisitos cuatrimestre a cuatrimestre sin habilitar materias del mismo cuatrimestre", () => {
  const courses = [course("A"), course("B", { correlativas: ["A"] }), course("C", { correlativas: ["B"] })];
  const plan = { "2026-2": ["A", "B"], "2027-1": ["C"] };
  const checks = analysis.evaluatePlan(courses, {}, plan, SLOT_IDS);
  assert.equal(checks.A.ready, true);
  assert.equal(checks.B.ready, false);
  assert.deepEqual(checks.B.missingPrerequisites, ["A"]);
  assert.equal(checks.C.ready, false);
  assert.deepEqual(checks.C.missingPrerequisites, ["B"]);
  const later = analysis.evaluatePlan(courses, {}, { "2026-2": ["A"], "2027-1": ["B"], "2027-2": ["C"] }, SLOT_IDS);
  assert.equal(later.B.ready, true);
  assert.equal(later.C.ready, true);
});

test("previewCourseMove avisa cuando adelantar una materia deja sin requisitos a otra", () => {
  const courses = [course("A"), course("B", { correlativas: ["A"] })];
  const plan = { "2026-2": ["A"], "2027-1": ["B"] };
  const impact = analysis.previewCourseMove({
    materias: courses,
    progreso: {},
    plan,
    orderedSlotIds: SLOT_IDS,
    courseId: "A",
    targetSlotId: "2027-2",
    maxCredits: 30,
  });
  assert.equal(impact.fromSlotId, "2026-2");
  assert.equal(impact.hasIssues, true);
  assert.equal(impact.targetCredits, 6);
  assert.deepEqual(impact.newlyBlocked, [
    { courseId: "B", missingPrerequisites: ["A"], missingCredits: 0 },
  ]);
  assert.equal(impact.newlyBlocked.length, 1);
});

test("previewCourseMove detecta cuando la materia movida no cumple sus propios requisitos", () => {
  const courses = [course("A"), course("B", { correlativas: ["A"] })];
  const plan = { "2026-2": ["A"], "2027-1": ["B"] };
  const impact = analysis.previewCourseMove({
    materias: courses,
    progreso: {},
    plan,
    orderedSlotIds: SLOT_IDS,
    courseId: "B",
    targetSlotId: "2026-2",
    maxCredits: 30,
  });
  assert.equal(impact.hasIssues, true);
  assert.equal(impact.after.ready, false);
  assert.deepEqual(impact.after.missingPrerequisites, ["A"]);
  assert.equal(impact.newlyBlocked.length, 0);
});

test("previewCourseMove informa materias que se desbloquean al adelantar una correlativa", () => {
  const courses = [course("A"), course("B", { correlativas: ["A"] })];
  const plan = { "2027-1": ["B"], "2027-2": ["A"] };
  const impact = analysis.previewCourseMove({
    materias: courses,
    progreso: {},
    plan,
    orderedSlotIds: SLOT_IDS,
    courseId: "A",
    targetSlotId: "2026-2",
    maxCredits: 30,
  });
  assert.equal(impact.hasIssues, false);
  assert.deepEqual(impact.unlocked, ["B"]);
});

test("previewCourseMove bloquea mover una materia si supera el máximo de créditos", () => {
  const courses = [course("A", { creditos: 18 }), course("B", { creditos: 18 })];
  const plan = { "2026-2": ["B"], "2027-1": ["A"] };
  const impact = analysis.previewCourseMove({
    materias: courses,
    progreso: {},
    plan,
    orderedSlotIds: SLOT_IDS,
    courseId: "A",
    targetSlotId: "2026-2",
    maxCredits: 30,
  });
  assert.equal(impact.creditsExceeded, true);
  assert.equal(impact.targetCredits, 36);
  assert.equal(impact.hasIssues, true);
});

test("previewCourseMove sirve para agregar una materia nueva sin requisitos", () => {
  const courses = [course("A"), course("B", { correlativas: ["A"] })];
  const plan = { "2026-2": ["A"] };
  const ready = analysis.previewCourseMove({
    materias: courses,
    progreso: {},
    plan,
    orderedSlotIds: SLOT_IDS,
    courseId: "B",
    targetSlotId: "2027-1",
    maxCredits: 30,
  });
  assert.equal(ready.fromSlotId, null);
  assert.equal(ready.hasIssues, false);
  assert.equal(ready.after.ready, true);
  const blocked = analysis.previewCourseMove({
    materias: courses,
    progreso: {},
    plan,
    orderedSlotIds: SLOT_IDS,
    courseId: "B",
    targetSlotId: "2026-2",
    maxCredits: 30,
  });
  assert.equal(blocked.hasIssues, true);
  assert.equal(blocked.after.ready, false);
});

test("comparePlanScenarios resume totales y diferencias entre dos planificaciones", () => {
  const courses = [course("A"), course("B"), course("C", { correlativas: ["B"] })];
  const leftPlan = { "2026-2": ["A", "B"], "2027-1": ["C"] };
  const rightPlan = { "2026-2": ["A"], "2027-1": ["B", "C"] };
  const comparison = analysis.comparePlanScenarios({
    materias: courses,
    progreso: {},
    slots: SLOTS,
    leftPlan,
    rightPlan,
  });
  assert.equal(comparison.same, false);
  assert.equal(comparison.left.subjects, 3);
  assert.equal(comparison.left.credits, 18);
  assert.equal(comparison.left.terms, 2);
  assert.equal(comparison.left.maxTermCredits, 12);
  assert.equal(comparison.left.issues, 0);
  assert.equal(comparison.right.issues, 1); // C queda en el mismo cuatrimestre que su correlativa B.
  assert.deepEqual(comparison.changes, [{ courseId: "B", kind: "moved", fromSlotId: "2026-2", toSlotId: "2027-1" }]);
  const row = comparison.slots.find((slot) => slot.slotId === "2026-2");
  assert.equal(row.leftCredits, 12);
  assert.equal(row.rightCredits, 6);

  const equal = analysis.comparePlanScenarios({
    materias: courses,
    progreso: {},
    slots: SLOTS,
    leftPlan,
    rightPlan: leftPlan,
  });
  assert.equal(equal.same, true);
  assert.deepEqual(equal.changes, []);
});

test("comparePlanScenarios distingue materias agregadas, quitadas y movidas", () => {
  const courses = [course("A"), course("B"), course("C")];
  const comparison = analysis.comparePlanScenarios({
    materias: courses,
    progreso: {},
    slots: SLOTS,
    leftPlan: { "2026-2": ["A", "B"] },
    rightPlan: { "2026-2": ["A"], "2027-1": ["B", "C"] },
  });
  assert.deepEqual(comparison.changes, [
    { courseId: "B", kind: "moved", fromSlotId: "2026-2", toSlotId: "2027-1" },
    { courseId: "C", kind: "added", toSlotId: "2027-1" },
  ]);
  const removed = analysis.comparePlanScenarios({
    materias: courses,
    progreso: {},
    slots: SLOTS,
    leftPlan: { "2026-2": ["A", "B"] },
    rightPlan: { "2026-2": ["A"] },
  });
  assert.deepEqual(removed.changes, [{ courseId: "B", kind: "removed", fromSlotId: "2026-2" }]);
  assert.equal(removed.right.subjects, 1);
  assert.equal(removed.right.credits, 6);
});
