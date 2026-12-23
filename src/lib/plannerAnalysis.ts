import { checkPlannerEligibility } from "@/lib/plannerUtils";
import type { PlannerSlot } from "@/lib/plannerUtils";
import type { MateriaPlan, ProgresoMaterias } from "@/types/plan";

export interface PlanCourseCheck {
  ready: boolean;
  missingPrerequisites: string[];
  missingCredits: number;
  slotId: string;
}

/**
 * Evalúa todas las materias de un plan cuatrimestre a cuatrimestre.
 * Las materias del mismo cuatrimestre no se habilitan entre sí.
 */
export function evaluatePlan(
  materias: MateriaPlan[],
  progreso: ProgresoMaterias,
  plan: Record<string, string[]>,
  orderedSlotIds: string[],
): Record<string, PlanCourseCheck> {
  const byId = new Map(materias.map((course) => [course.id, course]));
  const projected: ProgresoMaterias = { ...progreso };
  const result: Record<string, PlanCourseCheck> = {};
  const credits = (current: ProgresoMaterias) =>
    materias.reduce((total, course) => total + (current[course.id] === "aprobada" ? course.creditos : 0), 0);

  for (const slotId of orderedSlotIds) {
    const creditsBeforeTerm = credits(projected);
    const completable: string[] = [];
    for (const courseId of plan[slotId] ?? []) {
      const course = byId.get(courseId);
      if (!course) continue;
      const check = checkPlannerEligibility(course, projected, creditsBeforeTerm);
      result[courseId] = { ...check, slotId };
      if (check.ready) completable.push(courseId);
    }
    for (const courseId of completable) projected[courseId] = "aprobada";
  }
  return result;
}

export interface PlanMoveImpact {
  courseId: string;
  fromSlotId: string | null;
  targetSlotId: string;
  targetCredits: number;
  creditsExceeded: boolean;
  before: PlanCourseCheck | null;
  after: PlanCourseCheck | null;
  /** Materias que ya cumplían requisitos y dejan de cumplirlos con esta mudanza. */
  newlyBlocked: Array<{ courseId: string; missingPrerequisites: string[]; missingCredits: number }>;
  /** Materias que pasan a cumplir requisitos con esta mudanza. */
  unlocked: string[];
  hasIssues: boolean;
}

export interface MoveImpactInput {
  materias: MateriaPlan[];
  progreso: ProgresoMaterias;
  plan: Record<string, string[]>;
  orderedSlotIds: string[];
  courseId: string;
  targetSlotId: string;
  maxCredits: number;
}

/** Simula mover (o agregar) una materia a otro cuatrimestre y devuelve el impacto en requisitos y créditos. */
export function previewCourseMove(input: MoveImpactInput): PlanMoveImpact {
  const { materias, progreso, plan, orderedSlotIds, courseId, targetSlotId, maxCredits } = input;
  const fromSlotId =
    orderedSlotIds.find((slotId) => (plan[slotId] ?? []).includes(courseId)) ?? null;
  const targetWithoutCourse = (plan[targetSlotId] ?? []).filter((id) => id !== courseId);
  const targetCredits = targetWithoutCourse.reduce(
    (total, id) => total + (materias.find((course) => course.id === id)?.creditos ?? 0),
    0,
  ) + (materias.find((course) => course.id === courseId)?.creditos ?? 0);
  const creditsExceeded = targetCredits > maxCredits;

  const ordered = orderedSlotIds.includes(targetSlotId)
    ? orderedSlotIds
    : [...orderedSlotIds, targetSlotId].sort();
  const nextPlan: Record<string, string[]> = { ...plan };
  if (fromSlotId && fromSlotId !== targetSlotId) {
    nextPlan[fromSlotId] = (plan[fromSlotId] ?? []).filter((id) => id !== courseId);
  }
  if (fromSlotId !== targetSlotId) {
    nextPlan[targetSlotId] = [...targetWithoutCourse, courseId];
  }

  const beforeChecks = evaluatePlan(materias, progreso, plan, ordered);
  const afterChecks = evaluatePlan(materias, progreso, nextPlan, ordered);
  const newlyBlocked: PlanMoveImpact["newlyBlocked"] = [];
  const unlocked: string[] = [];
  for (const [id, after] of Object.entries(afterChecks)) {
    if (id === courseId) continue;
    const before = beforeChecks[id];
    if (!before) continue;
    if (before.ready && !after.ready) {
      newlyBlocked.push({
        courseId: id,
        missingPrerequisites: after.missingPrerequisites,
        missingCredits: after.missingCredits,
      });
    } else if (!before.ready && after.ready) {
      unlocked.push(id);
    }
  }
  const before = beforeChecks[courseId] ?? null;
  const after = afterChecks[courseId] ?? null;
  const moved = fromSlotId !== targetSlotId;
  return {
    courseId,
    fromSlotId,
    targetSlotId,
    targetCredits,
    creditsExceeded,
    before,
    after,
    newlyBlocked,
    unlocked,
    hasIssues: moved && (creditsExceeded || !after?.ready || newlyBlocked.length > 0),
  };
}

export interface PlanScenarioSide {
  subjects: number;
  credits: number;
  terms: number;
  maxTermCredits: number;
  issues: number;
  termCredits: Record<string, number>;
}

export interface PlanScenarioSlotRow {
  slotId: string;
  shortLabel: string;
  label: string;
  leftCredits: number;
  rightCredits: number;
  leftCourses: string[];
  rightCourses: string[];
}

export interface PlanCourseChange {
  courseId: string;
  kind: "added" | "removed" | "moved";
  fromSlotId?: string;
  toSlotId?: string;
}

export interface PlanScenarioComparison {
  left: PlanScenarioSide;
  right: PlanScenarioSide;
  slots: PlanScenarioSlotRow[];
  changes: PlanCourseChange[];
  same: boolean;
}

function slotFromId(id: string): PlannerSlot {
  const [year, period] = id.split("-").map(Number) as [number, 1 | 2];
  return { id, year, period, label: `${period}° cuatrimestre de ${year}`, shortLabel: `${year} · ${period}°` };
}

function summarizeSide(
  materias: MateriaPlan[],
  progreso: ProgresoMaterias,
  plan: Record<string, string[]>,
  orderedSlotIds: string[],
): PlanScenarioSide {
  const courseMap = new Map(materias.map((course) => [course.id, course]));
  const checks = evaluatePlan(materias, progreso, plan, orderedSlotIds);
  const termCredits: Record<string, number> = {};
  let subjects = 0;
  let credits = 0;
  let terms = 0;
  let maxTermCredits = 0;
  let issues = 0;
  for (const slotId of orderedSlotIds) {
    const ids = (plan[slotId] ?? []).filter((id) => courseMap.has(id));
    if (ids.length === 0) continue;
    terms += 1;
    const slotCredits = ids.reduce((total, id) => total + (courseMap.get(id)?.creditos ?? 0), 0);
    termCredits[slotId] = slotCredits;
    maxTermCredits = Math.max(maxTermCredits, slotCredits);
    subjects += ids.length;
    credits += slotCredits;
    issues += ids.filter((id) => !checks[id]?.ready).length;
  }
  return { subjects, credits, terms, maxTermCredits, issues, termCredits };
}

export interface ComparePlanScenariosInput {
  materias: MateriaPlan[];
  progreso: ProgresoMaterias;
  slots: PlannerSlot[];
  leftPlan: Record<string, string[]>;
  rightPlan: Record<string, string[]>;
}

/** Compara dos planificaciones: totales, carga por cuatrimestre y materias agregadas, quitadas o movidas. */
export function comparePlanScenarios(input: ComparePlanScenariosInput): PlanScenarioComparison {
  const { materias, progreso, slots, leftPlan, rightPlan } = input;
  const byId = new Map(slots.map((slot) => [slot.id, slot]));
  const slotIds = [...new Set([
    ...slots.map((slot) => slot.id),
    ...Object.keys(leftPlan),
    ...Object.keys(rightPlan),
  ])].filter((id) => /^(?:19|20|21)\d{2}-[12]$/.test(id)).sort();
  const ordered = slotIds.map((id) => byId.get(id) ?? slotFromId(id));
  const courseMap = new Map(materias.map((course) => [course.id, course]));

  const leftSide = summarizeSide(materias, progreso, leftPlan, slotIds);
  const rightSide = summarizeSide(materias, progreso, rightPlan, slotIds);

  const leftByCourse = new Map<string, string>();
  const rightByCourse = new Map<string, string>();
  for (const slotId of slotIds) {
    for (const id of leftPlan[slotId] ?? []) if (!leftByCourse.has(id)) leftByCourse.set(id, slotId);
    for (const id of rightPlan[slotId] ?? []) if (!rightByCourse.has(id)) rightByCourse.set(id, slotId);
  }

  const changes: PlanCourseChange[] = [];
  const courseIds = new Set([...leftByCourse.keys(), ...rightByCourse.keys()]);
  for (const courseId of courseIds) {
    if (!courseMap.has(courseId)) continue;
    const from = leftByCourse.get(courseId);
    const to = rightByCourse.get(courseId);
    if (!from && to) changes.push({ courseId, kind: "added", toSlotId: to });
    else if (from && !to) changes.push({ courseId, kind: "removed", fromSlotId: from });
    else if (from && to && from !== to) changes.push({ courseId, kind: "moved", fromSlotId: from, toSlotId: to });
  }
  changes.sort((left, right) => left.courseId.localeCompare(right.courseId));

  const slotRows: PlanScenarioSlotRow[] = ordered.map((slot) => ({
    slotId: slot.id,
    shortLabel: slot.shortLabel,
    label: slot.label,
    leftCredits: leftSide.termCredits[slot.id] ?? 0,
    rightCredits: rightSide.termCredits[slot.id] ?? 0,
    leftCourses: leftPlan[slot.id] ?? [],
    rightCourses: rightPlan[slot.id] ?? [],
  }));

  return {
    left: leftSide,
    right: rightSide,
    slots: slotRows,
    changes,
    same: changes.length === 0,
  };
}
