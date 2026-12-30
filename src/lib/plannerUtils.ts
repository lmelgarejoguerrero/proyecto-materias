import type { MateriaPlan, ProgresoMaterias } from "@/types/plan";
import type { ScheduleBlock } from "@/types/schedule";

export interface PlannerSlot {
  id: string;
  label: string;
  shortLabel: string;
  year: number;
  period: 1 | 2;
}

export interface PlannerStorage {
  active?: string;
  plan: Record<string, string[]>;
  commissions: Record<string, Record<string, string>>;
  blocks: Record<string, ScheduleBlock[]>;
  /** Cuatrimestres donde se pausó el ajuste automático de comisiones. */
  manualSlots?: string[];
  /** Materias que el plan sugerido debe mantener en su cuatrimestre actual. */
  pinnedCourses?: string[];
  /** Materias cuya comisión elegida el ajuste automático no puede cambiar. */
  pinnedCommissions?: string[];
}

export const PLANNER_DAYS = [
  "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY",
] as const;

const PLANNER_CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function clockMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

export function isValidPlannerBlock(value: unknown): value is ScheduleBlock {
  if (!isRecord(value)) return false;
  const { id, day, from, to, label } = value;
  if (typeof id !== "string" || !id.trim() || id.length > 100) return false;
  if (typeof day !== "string" || !PLANNER_DAYS.includes(day as (typeof PLANNER_DAYS)[number])) return false;
  if (typeof from !== "string" || typeof to !== "string" || !PLANNER_CLOCK.test(from) || !PLANNER_CLOCK.test(to)) return false;
  if (clockMinutes(from) >= clockMinutes(to)) return false;
  return typeof label === "string" && label.length <= 60;
}

export function isPlannerSlotId(id: string): boolean {
  return /^(?:19|20|21)\d{2}-[12]$/.test(id);
}

export interface PlannerTerm {
  id: string;
  year: number;
  period: 1 | 2;
}

/**
 * Cuatrimestre que corresponde planificar según la fecha.
 * Las clases terminan el 30/6 y el 30/11; desde el día siguiente se planifica
 * el cuatrimestre siguiente (por eso en diciembre ya se arranca en el año próximo).
 */
export function getCurrentPlannerTerm(today: Date = new Date()): PlannerTerm {
  const year = today.getFullYear();
  const month = today.getMonth() + 1;
  if (month <= 6) return { id: `${year}-1`, year, period: 1 };
  if (month <= 11) return { id: `${year}-2`, year, period: 2 };
  return { id: `${year + 1}-1`, year: year + 1, period: 1 };
}

export function parsePlannerStorage(raw: string | null): PlannerStorage | null {
  if (raw === null) return { plan: {}, commissions: {}, blocks: {} };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const source = "planificador" in parsed ? parsed.planificador : parsed;
    if (!isRecord(source)) return null;
    const plan: Record<string, string[]> = {};
    for (const [slotId, ids] of Object.entries(source)) {
      if (["version", "slotActivoId", "comisiones", "bloqueos", "sinAuto", "materiasFijas", "comisionesFijas"].includes(slotId)) continue;
      if (!isPlannerSlotId(slotId) || !Array.isArray(ids) || !ids.every((id) => typeof id === "string")) return null;
      plan[slotId] = [...new Set(ids)];
    }
    const commissions: PlannerStorage["commissions"] = {};
    if (parsed.comisiones !== undefined) {
      if (!isRecord(parsed.comisiones)) return null;
      for (const [slotId, selections] of Object.entries(parsed.comisiones)) {
        if (!isPlannerSlotId(slotId) || !isRecord(selections)) return null;
        const rows: Record<string, string> = {};
        for (const [courseId, commissionId] of Object.entries(selections)) {
          if (typeof commissionId !== "string") return null;
          rows[courseId] = commissionId;
        }
        commissions[slotId] = rows;
      }
    }
    const blocks: PlannerStorage["blocks"] = {};
    if (parsed.bloqueos !== undefined) {
      if (!isRecord(parsed.bloqueos)) return null;
      for (const [slotId, list] of Object.entries(parsed.bloqueos)) {
        if (!isPlannerSlotId(slotId) || !Array.isArray(list) || list.length > 100) return null;
        const seen = new Set<string>();
        const rows: ScheduleBlock[] = [];
        for (const item of list) {
          if (!isValidPlannerBlock(item) || seen.has(item.id)) return null;
          seen.add(item.id);
          rows.push({
            id: item.id,
            day: item.day,
            from: item.from,
            to: item.to,
            label: item.label.trim().slice(0, 40),
          });
        }
        blocks[slotId] = rows;
      }
    }
    let manualSlots: string[] | undefined;
    if (parsed.sinAuto !== undefined) {
      if (!Array.isArray(parsed.sinAuto) || !parsed.sinAuto.every((id) => typeof id === "string" && isPlannerSlotId(id))) {
        return null;
      }
      manualSlots = [...new Set(parsed.sinAuto as string[])];
    }
    const readCourseIds = (value: unknown): string[] | undefined | null => {
      if (value === undefined) return undefined;
      if (!Array.isArray(value) || !value.every((id) => typeof id === "string" && id.length > 0 && id.length <= 40)) {
        return null;
      }
      return [...new Set(value as string[])];
    };
    const pinnedCourses = readCourseIds(parsed.materiasFijas);
    if (pinnedCourses === null) return null;
    const pinnedCommissions = readCourseIds(parsed.comisionesFijas);
    if (pinnedCommissions === null) return null;
    return {
      active: typeof parsed.slotActivoId === "string" && isPlannerSlotId(parsed.slotActivoId) ? parsed.slotActivoId : undefined,
      plan,
      commissions,
      blocks,
      ...(manualSlots !== undefined ? { manualSlots } : {}),
      ...(pinnedCourses !== undefined ? { pinnedCourses } : {}),
      ...(pinnedCommissions !== undefined ? { pinnedCommissions } : {}),
    };
  } catch {
    return null;
  }
}

export function restorePlannerSlots(current: PlannerSlot[], stored: PlannerStorage): PlannerSlot[] {
  const ids = new Set([
    ...current.map((slot) => slot.id),
    ...Object.keys(stored.plan),
    ...Object.keys(stored.commissions),
    ...Object.keys(stored.blocks ?? {}),
    ...(stored.manualSlots ?? []),
    ...(stored.active ? [stored.active] : []),
  ]);
  return [...ids].filter(isPlannerSlotId).sort().map((id) => {
    const [year, period] = id.split("-").map(Number) as [number, 1 | 2];
    return { id, year, period, label: `${period}° cuatrimestre de ${year}`, shortLabel: `${year} · ${period}°` };
  });
}

export interface PlannerEligibility {
  ready: boolean;
  projected: boolean;
  missingPrerequisites: string[];
  missingCredits: number;
}

export function checkPlannerEligibility(
  course: MateriaPlan,
  progress: ProgresoMaterias,
  approvedCredits: number,
): PlannerEligibility {
  const missingPrerequisites = course.correlativas.filter((id) =>
    progress[id] !== "aprobada" && !(course.tipoCorrelativa === "cursada" && progress[id] === "regular"),
  );
  const missingCredits = Math.max(0, course.creditosRequeridos - approvedCredits);
  return {
    ready: missingPrerequisites.length === 0 && missingCredits === 0,
    projected: false,
    missingPrerequisites,
    missingCredits,
  };
}

export function projectPlannerEligibility(
  courses: MateriaPlan[],
  progress: ProgresoMaterias,
  plan: Record<string, string[]>,
  orderedSlotIds: string[],
  activeSlotId: string,
): Record<string, PlannerEligibility> {
  const projectedProgress = { ...progress };
  const byId = new Map(courses.map((course) => [course.id, course]));
  const credits = (current: ProgresoMaterias) => courses.reduce((total, course) =>
    total + (current[course.id] === "aprobada" ? course.creditos : 0), 0);
  const actualCredits = credits(progress);
  const activeIndex = orderedSlotIds.indexOf(activeSlotId);

  for (const slotId of orderedSlotIds.slice(0, Math.max(0, activeIndex))) {
    const previousCredits = credits(projectedProgress);
    // Evaluate the whole term before updating progress: concurrent courses cannot
    // satisfy each other's prerequisites or minimum approved-credit requirements.
    const completable = (plan[slotId] ?? []).filter((id) => {
      const course = byId.get(id);
      return course && checkPlannerEligibility(course, projectedProgress, previousCredits).ready;
    });
    for (const id of completable) projectedProgress[id] = "aprobada";
  }

  const projectedCredits = credits(projectedProgress);
  return Object.fromEntries(courses.map((course) => {
    const result = checkPlannerEligibility(course, projectedProgress, projectedCredits);
    return [course.id, {
      ...result,
      projected: result.ready && !checkPlannerEligibility(course, progress, actualCredits).ready,
    }];
  }));
}
