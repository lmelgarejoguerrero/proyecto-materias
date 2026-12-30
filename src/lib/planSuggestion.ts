import {
  MINOR_LABELS,
  OBJETIVO_GESTION,
  OBJETIVO_LIBRES,
  OBJETIVO_MINOR,
  OBJETIVO_PROYECTO_FINAL,
  OBJETIVO_TECNOLOGIA,
} from "@/data/minorsMetadata";
import { hasConflictFreeSchedule } from "@/lib/commissionScheduler";
import type { SchedulerRow } from "@/lib/commissionScheduler";
import { checkPlannerEligibility, getCurrentPlannerTerm, isPlannerSlotId } from "@/lib/plannerUtils";
import type { PlannerSlot } from "@/lib/plannerUtils";
import { findOffering, findReferenceOffering } from "@/lib/scheduleUtils";
import type { EstadoMateria, MateriaPlan, MinorTag, ProgresoMaterias } from "@/types/plan";
import type { ScheduleOffering } from "@/types/schedule";

const DEFAULT_IDEAL_CREDITS = 24;
const DEFAULT_MAX_CREDITS = 30;
const DEFAULT_MAX_TERMS = 16;
const ELECTIVE_GROUPS = new Set<MateriaPlan["grupo"]>([
  "electiva-gestion",
  "electiva-sistemas-tecnologia",
  "electiva-proyecto-final",
]);

type Bucket = "minor" | "libres" | "gestion" | "tecnologia" | "proyecto";
type Coverage = Record<Bucket, number>;

export interface ArmarPlanSugeridoInput {
  materias: MateriaPlan[];
  progreso: ProgresoMaterias;
  slots: PlannerSlot[];
  startSlotId?: string;
  minor: MinorTag | null;
  offerings?: ScheduleOffering[];
  idealCredits?: number;
  maxCredits?: number;
  maxTerms?: number;
  /** courseId → slotId de materias fijadas que deben quedarse en ese cuatrimestre. */
  pinned?: Record<string, string>;
}

export interface PlanSugeridoUnscheduled {
  courseId: string;
  reason: string;
}

export interface PlanSugeridoResult {
  plan: Record<string, string[]>;
  slotIds: string[];
  scheduledIds: string[];
  scheduledCount: number;
  scheduledCredits: number;
  termCount: number;
  unscheduled: PlanSugeridoUnscheduled[];
  warnings: string[];
  minor: MinorTag | null;
  publishedTerms: string[];
}

export interface PlanSugeridoAlternativa extends PlanSugeridoResult {
  key: string;
  title: string;
  description: string;
}

type RequiredOrder = "cuatrimestre" | "dependientes" | "creditos";
type ElectiveOrder = "utilidad" | "creditos-desc" | "creditos-asc" | "inversa";

interface PlanStrategy {
  key: string;
  title: string;
  description: string;
  requiredOrder: RequiredOrder;
  electiveOrder: ElectiveOrder;
  electivesFirst: boolean;
}

const PLAN_STRATEGIES: PlanStrategy[] = [
  {
    key: "equilibrado",
    title: "Equilibrado",
    description: "Reparte las materias por cuatrimestre, prioriza las correlativas más tempranas y elige electivas que cubren tus objetivos.",
    requiredOrder: "cuatrimestre",
    electiveOrder: "utilidad",
    electivesFirst: false,
  },
  {
    key: "correlativas",
    title: "Correlativas primero",
    description: "Adelanta las materias que desbloquean más correlativas para destrabar antes el resto del plan.",
    requiredOrder: "dependientes",
    electiveOrder: "utilidad",
    electivesFirst: false,
  },
  {
    key: "electivas-temprano",
    title: "Electivas temprano",
    description: "Ubica las electivas en los primeros cuatrimestres disponibles y deja las obligatorias para después.",
    requiredOrder: "cuatrimestre",
    electiveOrder: "utilidad",
    electivesFirst: true,
  },
  {
    key: "correlativas-electivas-temprano",
    title: "Correlativas y electivas temprano",
    description: "Combina el impulso de correlativas con electivas en los primeros cuatrimestres.",
    requiredOrder: "dependientes",
    electiveOrder: "utilidad",
    electivesFirst: true,
  },
  {
    key: "menos-materias",
    title: "Menos materias",
    description: "Prioriza electivas de más créditos para cubrir los objetivos con menos materias.",
    requiredOrder: "cuatrimestre",
    electiveOrder: "creditos-desc",
    electivesFirst: false,
  },
  {
    key: "mas-materias",
    title: "Más materias",
    description: "Prioriza electivas de menos créditos para repartir los objetivos en más materias.",
    requiredOrder: "cuatrimestre",
    electiveOrder: "creditos-asc",
    electivesFirst: false,
  },
  {
    key: "otras-electivas",
    title: "Otras electivas",
    description: "Elige un conjunto alternativo de electivas equivalentes para los mismos objetivos.",
    requiredOrder: "cuatrimestre",
    electiveOrder: "inversa",
    electivesFirst: false,
  },
  {
    key: "otras-electivas-correlativas",
    title: "Otras electivas y correlativas",
    description: "Combina el orden por correlativas con un conjunto alternativo de electivas.",
    requiredOrder: "dependientes",
    electiveOrder: "inversa",
    electivesFirst: false,
  },
  {
    key: "electivas-grandes-temprano",
    title: "Electivas grandes temprano",
    description: "Adelanta electivas de más créditos para avanzar los objetivos con menos materias.",
    requiredOrder: "cuatrimestre",
    electiveOrder: "creditos-desc",
    electivesFirst: true,
  },
  {
    key: "materias-grandes",
    title: "Obligatorias de más créditos",
    description: "Prioriza las obligatorias de más créditos en cada cuatrimestre.",
    requiredOrder: "creditos",
    electiveOrder: "utilidad",
    electivesFirst: false,
  },
  {
    key: "correlativas-menos-materias",
    title: "Correlativas y menos materias",
    description: "Combina el impulso de correlativas con electivas de más créditos.",
    requiredOrder: "dependientes",
    electiveOrder: "creditos-desc",
    electivesFirst: false,
  },
  {
    key: "materias-grandes-otras-electivas",
    title: "Obligatorias grandes y otras electivas",
    description: "Prioriza obligatorias de más créditos y un conjunto alternativo de electivas.",
    requiredOrder: "creditos",
    electiveOrder: "inversa",
    electivesFirst: false,
  },
  {
    key: "correlativas-electivas-grandes-temprano",
    title: "Correlativas y electivas grandes temprano",
    description: "Adelanta correlativas y electivas de más créditos desde el inicio.",
    requiredOrder: "dependientes",
    electiveOrder: "creditos-desc",
    electivesFirst: true,
  },
  {
    key: "materias-grandes-electivas-temprano",
    title: "Obligatorias grandes con electivas temprano",
    description: "Combina obligatorias de más créditos con electivas en los primeros cuatrimestres.",
    requiredOrder: "creditos",
    electiveOrder: "utilidad",
    electivesFirst: true,
  },
];

interface Candidate {
  course: MateriaPlan;
  required: boolean;
  gain: number;
  waste: number;
  minorTagged: boolean;
  /** Créditos que aporta al minor elegido mientras todavía le faltan créditos. */
  minorPriority: number;
}

function statusOf(progreso: ProgresoMaterias, courseId: string): EstadoMateria {
  return progreso[courseId] ?? "pendiente";
}

function slotFromId(id: string): PlannerSlot {
  const [year, period] = id.split("-").map(Number) as [number, 1 | 2];
  return {
    id,
    year,
    period,
    label: `${period}° cuatrimestre de ${year}`,
    shortLabel: `${year} · ${period}°`,
  };
}

function nextSlot(slot: PlannerSlot): PlannerSlot {
  if (slot.period === 1) {
    return {
      id: `${slot.year}-2`,
      year: slot.year,
      period: 2,
      label: `2° cuatrimestre de ${slot.year}`,
      shortLabel: `${slot.year} · 2°`,
    };
  }
  return {
    id: `${slot.year + 1}-1`,
    year: slot.year + 1,
    period: 1,
    label: `1° cuatrimestre de ${slot.year + 1}`,
    shortLabel: `${slot.year + 1} · 1°`,
  };
}

function currentSlot(): PlannerSlot {
  return slotFromId(getCurrentPlannerTerm().id);
}

function buildTermSlots(existing: PlannerSlot[], startSlotId: string | undefined, maxTerms: number): PlannerSlot[] {
  const byId = new Map(existing.map((slot) => [slot.id, slot]));
  const ordered = [...existing].sort((left, right) => left.id.localeCompare(right.id));
  const startId = startSlotId && /^(?:19|20|21)\d{2}-[12]$/.test(startSlotId)
    ? startSlotId
    : ordered[0]?.id;
  const start = startId ? byId.get(startId) ?? slotFromId(startId) : currentSlot();
  const terms: PlannerSlot[] = [];
  let current = start;
  for (let index = 0; index < Math.max(1, maxTerms); index += 1) {
    terms.push(current);
    current = nextSlot(current);
  }
  return terms;
}

function publishedAvailability(offerings: ScheduleOffering[]): Map<string, Set<string>> {
  const byTerm = new Map<string, Set<string>>();
  for (const offering of offerings) {
    // Una entrada sin comisiones (por ejemplo, fechas provisorias de CEITBA) no confirma oferta publicada.
    if (!offering || !offering.courseId || offering.commissions.length === 0) continue;
    const key = `${offering.year}-${offering.period}`;
    const set = byTerm.get(key) ?? new Set<string>();
    set.add(offering.courseId);
    byTerm.set(key, set);
  }
  return byTerm;
}

function offeringForSlot(
  offerings: ScheduleOffering[],
  courseId: string,
  slot: PlannerSlot,
): ScheduleOffering | undefined {
  const exact = findOffering(offerings, courseId, slot.year, slot.period);
  if (exact?.commissions.length) return exact;
  const reference = findReferenceOffering(offerings, courseId, slot.year, slot.period);
  return reference ?? exact;
}

function academicYear(course: MateriaPlan): number {
  return Math.max(1, Math.ceil(course.cuatrimestre / 2));
}

/**
 * Un año de la carrera no se adelanta mientras queden obligatorias de años
 * anteriores sin aprobar al inicio del cuatrimestre (por ejemplo, una materia
 * de 4° no se sugiere hasta terminar las obligatorias de 3°).
 */
function isEarlierRequiredYearComplete(
  course: MateriaPlan,
  requiredCourses: MateriaPlan[],
  progressAtTermStart: ProgresoMaterias,
): boolean {
  if (course.grupo !== "obligatoria") return true;
  const targetYear = academicYear(course);
  if (targetYear < 4) return true;
  return !requiredCourses.some((other) =>
    other.grupo === "obligatoria" &&
    academicYear(other) < targetYear &&
    other.estadoOferta !== "inactiva" &&
    progressAtTermStart[other.id] !== "aprobada" &&
    progressAtTermStart[other.id] !== "regular"
  );
}

function courseBuckets(course: MateriaPlan, minor: MinorTag | null): Bucket[] {
  if (course.grupo === "electiva-proyecto-final") return ["proyecto"];
  if (course.grupo === "electiva-gestion" || course.grupo === "electiva-sistemas-tecnologia") {
    const buckets: Bucket[] = [];
    if (minor) {
      buckets.push((course.minorTags ?? []).includes(minor) ? "minor" : "libres");
    }
    buckets.push(course.grupo === "electiva-gestion" ? "gestion" : "tecnologia");
    return buckets;
  }
  return [];
}

function targetsFor(minor: MinorTag | null): Coverage {
  return {
    minor: minor ? OBJETIVO_MINOR : 0,
    libres: minor ? OBJETIVO_LIBRES : 0,
    gestion: OBJETIVO_GESTION,
    tecnologia: OBJETIVO_TECNOLOGIA,
    proyecto: OBJETIVO_PROYECTO_FINAL,
  };
}

function activeBuckets(minor: MinorTag | null): Bucket[] {
  return minor
    ? ["minor", "libres", "gestion", "tecnologia", "proyecto"]
    : ["gestion", "tecnologia", "proyecto"];
}

function calculateCoverage(
  courseMap: Map<string, MateriaPlan>,
  coveredIds: Iterable<string>,
  minor: MinorTag | null,
): Coverage {
  const coverage: Coverage = { minor: 0, libres: 0, gestion: 0, tecnologia: 0, proyecto: 0 };
  for (const id of coveredIds) {
    const course = courseMap.get(id);
    if (!course) continue;
    for (const bucket of courseBuckets(course, minor)) {
      coverage[bucket] += course.creditos;
    }
  }
  return coverage;
}

function activeDeficits(coverage: Coverage, targets: Coverage, minor: MinorTag | null): Partial<Record<Bucket, number>> {
  const deficits: Partial<Record<Bucket, number>> = {};
  for (const bucket of activeBuckets(minor)) {
    const missing = Math.max(0, targets[bucket] - coverage[bucket]);
    if (missing > 0) deficits[bucket] = missing;
  }
  return deficits;
}

function usefulness(course: MateriaPlan, coverage: Coverage, targets: Coverage, minor: MinorTag | null) {
  let gain = 0;
  let waste = 0;
  let minorPriority = 0;
  for (const bucket of courseBuckets(course, minor)) {
    const current = coverage[bucket];
    const target = targets[bucket];
    const missing = Math.max(0, target - current);
    gain += Math.min(course.creditos, missing);
    if (bucket === "minor") minorPriority = Math.min(course.creditos, missing);
    const before = Math.max(0, current - target);
    const after = Math.max(0, current + course.creditos - target);
    waste += after - before;
  }
  return { gain, waste, minorPriority };
}

function hasDeficit(deficits: Partial<Record<Bucket, number>>): boolean {
  return Object.values(deficits).some((value) => (value ?? 0) > 0);
}

function isOfferedInTerm(
  course: MateriaPlan,
  slot: PlannerSlot,
  availabilityByTerm: Map<string, Set<string>>,
): boolean {
  const published = availabilityByTerm.get(slot.id);
  if (!published) return true;
  return published.has(course.id);
}

function compareCandidates(
  dependentCount: Map<string, number>,
  left: Candidate,
  right: Candidate,
  strategy: PlanStrategy,
): number {
  if (left.required !== right.required) {
    if (strategy.electivesFirst) return left.required ? 1 : -1;
    return left.required ? -1 : 1;
  }
  if (left.required) {
    if (strategy.requiredOrder === "dependientes") {
      const leftDependents = dependentCount.get(left.course.id) ?? 0;
      const rightDependents = dependentCount.get(right.course.id) ?? 0;
      if (leftDependents !== rightDependents) return rightDependents - leftDependents;
      if (left.course.cuatrimestre !== right.course.cuatrimestre) {
        return left.course.cuatrimestre - right.course.cuatrimestre;
      }
    } else if (strategy.requiredOrder === "creditos") {
      if (left.course.creditos !== right.course.creditos) return right.course.creditos - left.course.creditos;
      if (left.course.cuatrimestre !== right.course.cuatrimestre) {
        return left.course.cuatrimestre - right.course.cuatrimestre;
      }
    } else if (left.course.cuatrimestre !== right.course.cuatrimestre) {
      return left.course.cuatrimestre - right.course.cuatrimestre;
    }
    const leftDependents = dependentCount.get(left.course.id) ?? 0;
    const rightDependents = dependentCount.get(right.course.id) ?? 0;
    if (leftDependents !== rightDependents) return rightDependents - leftDependents;
    if (left.course.creditos !== right.course.creditos) return right.course.creditos - left.course.creditos;
    return left.course.id.localeCompare(right.course.id);
  }
  if (left.minorPriority !== right.minorPriority) return right.minorPriority - left.minorPriority;
  if (left.waste !== right.waste) return left.waste - right.waste;
  if (left.minorTagged !== right.minorTagged) return left.minorTagged ? -1 : 1;
  if (strategy.electiveOrder === "creditos-desc" || strategy.electiveOrder === "creditos-asc") {
    if (left.course.creditos !== right.course.creditos) {
      return strategy.electiveOrder === "creditos-desc"
        ? right.course.creditos - left.course.creditos
        : left.course.creditos - right.course.creditos;
    }
  }
  if (left.gain !== right.gain) return right.gain - left.gain;
  if (left.course.cuatrimestre !== right.course.cuatrimestre) {
    return left.course.cuatrimestre - right.course.cuatrimestre;
  }
  if (left.course.correlativas.length !== right.course.correlativas.length) {
    return left.course.correlativas.length - right.course.correlativas.length;
  }
  if (strategy.electiveOrder === "inversa") return right.course.id.localeCompare(left.course.id);
  return left.course.id.localeCompare(right.course.id);
}

function deficitWarning(bucket: Bucket, missing: number, minor: MinorTag | null): string {
  if (bucket === "minor" && minor) return `Faltan ${missing} cr de materias del minor ${MINOR_LABELS[minor]}.`;
  if (bucket === "libres") return `Faltan ${missing} cr de electivas libres.`;
  if (bucket === "gestion") return `Faltan ${missing} cr de electivas de Gestión.`;
  if (bucket === "tecnologia") return `Faltan ${missing} cr de electivas de Tecnología.`;
  return `Faltan ${missing} cr de Proyecto final.`;
}

/**
 * Arma un plan cuatrimestre a cuatrimestre para las materias que faltan cursar.
 * - Usa la elegibilidad proyectada: una correlativa del mismo cuatrimestre no habilita a otra.
 * - Si hay oferta publicada para un cuatrimestre, sólo ubica materias de esa oferta.
 * - Nunca supera `maxCredits` por cuatrimestre ni `idealCredits` al elegir materias nuevas.
 * - Excluye oferta inactiva, materias ya aprobadas/regulares y electivas que no aportan a los objetivos.
 * - Cuando hay comisiones conocidas (publicadas o de referencia), no arma cuatrimestres
 *   con cruces de horario o traslados imposibles entre sedes.
 * - No adelanta materias obligatorias de 4° año mientras queden obligatorias de años
 *   anteriores sin aprobar o regular al inicio del cuatrimestre.
 */
function buildSuggestedPlan(
  input: ArmarPlanSugeridoInput,
  strategy: PlanStrategy,
): PlanSugeridoResult {
  const {
    materias,
    progreso,
    slots,
    startSlotId,
    minor,
    offerings = [],
    maxTerms = DEFAULT_MAX_TERMS,
  } = input;
  const maxCredits = Math.max(0, input.maxCredits ?? DEFAULT_MAX_CREDITS);
  const idealCredits = Math.min(maxCredits, Math.max(0, input.idealCredits ?? DEFAULT_IDEAL_CREDITS));
  const courseMap = new Map(materias.map((course) => [course.id, course]));
  const pinnedBySlot = new Map<string, string[]>();
  const pinnedCourseIds = new Set<string>();
  for (const [courseId, slotId] of Object.entries(input.pinned ?? {})) {
    if (!courseMap.has(courseId) || !isPlannerSlotId(slotId)) continue;
    const status = statusOf(progreso, courseId);
    if (status === "aprobada" || status === "regular") continue;
    pinnedCourseIds.add(courseId);
    const list = pinnedBySlot.get(slotId) ?? [];
    list.push(courseId);
    pinnedBySlot.set(slotId, list);
  }
  for (const list of pinnedBySlot.values()) list.sort((left, right) => left.localeCompare(right));
  const pinnedTermIds = [...pinnedBySlot.keys()].sort();
  const lastPinnedTermId = pinnedTermIds.at(-1);
  const firstPinnedTermId = pinnedTermIds[0];
  const validStart = startSlotId && isPlannerSlotId(startSlotId) ? startSlotId : undefined;
  const earliestStart = firstPinnedTermId && validStart
    ? (firstPinnedTermId < validStart ? firstPinnedTermId : validStart)
    : firstPinnedTermId ?? validStart;
  const baseTerms = Math.max(1, maxTerms);
  const termSlots = buildTermSlots(slots, earliestStart, baseTerms);
  // Si hay materias fijadas antes del cuatrimestre de inicio, generamos además
  // todos los cuatrimestres desde el inicio para no acortar el horizonte.
  if (validStart) {
    let startIndex = termSlots.findIndex((slot) => slot.id === validStart);
    while (startIndex === -1 && termSlots.length < 400) {
      termSlots.push(nextSlot(termSlots[termSlots.length - 1]));
      startIndex = termSlots.findIndex((slot) => slot.id === validStart);
    }
    if (startIndex >= 0) {
      while (termSlots.length - startIndex < baseTerms) {
        termSlots.push(nextSlot(termSlots[termSlots.length - 1]));
      }
    }
  }
  while (lastPinnedTermId && termSlots[termSlots.length - 1].id < lastPinnedTermId) {
    termSlots.push(nextSlot(termSlots[termSlots.length - 1]));
  }
  const lastPinnedTermIndex = lastPinnedTermId
    ? termSlots.findIndex((slot) => slot.id === lastPinnedTermId)
    : -1;
  const availabilityByTerm = publishedAvailability(offerings);
  const targets = targetsFor(minor);

  const requiredCourses = materias
    .filter((course) => {
      const status = statusOf(progreso, course.id);
      return status !== "aprobada" && status !== "regular" &&
        (course.grupo === "obligatoria" || course.grupo === "skills-complementarias");
    })
    .sort((left, right) => left.cuatrimestre - right.cuatrimestre || left.id.localeCompare(right.id));
  const requiredIds = new Set(requiredCourses.map((course) => course.id));
  const electiveCourses = materias
    .filter((course) => {
      const status = statusOf(progreso, course.id);
      return status !== "aprobada" && status !== "regular" && ELECTIVE_GROUPS.has(course.grupo);
    })
    .sort((left, right) => left.cuatrimestre - right.cuatrimestre || left.id.localeCompare(right.id));

  const dependentCount = new Map<string, number>();
  for (const course of requiredCourses) {
    for (const prerequisiteId of course.correlativas) {
      if (requiredIds.has(prerequisiteId)) {
        dependentCount.set(prerequisiteId, (dependentCount.get(prerequisiteId) ?? 0) + 1);
      }
    }
  }

  const projectedProgress: ProgresoMaterias = { ...progreso };
  const scheduledIds = new Set<string>();
  const coverageIds = new Set<string>();
  for (const course of materias) {
    const status = statusOf(progreso, course.id);
    if (status === "aprobada" || status === "regular") coverageIds.add(course.id);
  }

  const approvedCredits = () =>
    materias.reduce(
      (total, course) => total + (projectedProgress[course.id] === "aprobada" ? course.creditos : 0),
      0,
    );

  const plan: Record<string, string[]> = {};
  const pinnedSkipped = new Map<string, string>();
  const pinnedWarnings: string[] = [];

  for (let termIndex = 0; termIndex < termSlots.length; termIndex += 1) {
    const slot = termSlots[termIndex];
    const termIds: string[] = [];
    let termCredits = 0;
    const progressAtTermStart: ProgresoMaterias = { ...projectedProgress };
    const termScheduleRows = new Map<string, SchedulerRow>();
    const scheduleRowFor = (courseId: string): SchedulerRow => {
      const cached = termScheduleRows.get(courseId);
      if (cached) return cached;
      const row: SchedulerRow = {
        courseId,
        courseName: courseMap.get(courseId)?.nombre ?? courseId,
        offering: offeringForSlot(offerings, courseId, slot),
      };
      termScheduleRows.set(courseId, row);
      return row;
    };

    const addToTerm = (course: MateriaPlan) => {
      termIds.push(course.id);
      termCredits += course.creditos;
      scheduledIds.add(course.id);
      coverageIds.add(course.id);
    };

    const creditsAtTermStart = approvedCredits();

    // Las materias fijadas se quedan en su cuatrimestre aunque la oferta publicada
    // o el objetivo de créditos sugieran otro lugar. Si no cumplen requisitos, se
    // avisa pero se respeta la decisión manual.
    for (const courseId of pinnedBySlot.get(slot.id) ?? []) {
      const course = courseMap.get(courseId);
      if (!course || scheduledIds.has(courseId)) continue;
      if (termCredits + course.creditos > maxCredits) {
        const reason = `Está fijada en ${slot.label} y supera el máximo de ${maxCredits} créditos.`;
        pinnedSkipped.set(courseId, reason);
        pinnedWarnings.push(`${course.nombre}: ${reason}`);
        continue;
      }
      const check = checkPlannerEligibility(course, projectedProgress, creditsAtTermStart);
      if (!check.ready) {
        const missingNames = check.missingPrerequisites.map((id) => courseMap.get(id)?.nombre ?? id);
        const details: string[] = [];
        if (missingNames.length > 0) details.push(`faltan correlativas: ${missingNames.join(", ")}`);
        if (check.missingCredits > 0) details.push(`necesita ${check.missingCredits} créditos aprobados más`);
        pinnedWarnings.push(`${course.nombre} quedó fijada en ${slot.label} con requisitos pendientes (${details.join("; ")}).`);
      }
      addToTerm(course);
    }

    // Las materias en curso se ubican en el cuatrimestre actual aunque la oferta publicada no las liste.
    if (slot.id === (validStart ?? termSlots[0]?.id)) {
      const inProgress = materias
        .filter((course) =>
          statusOf(progreso, course.id) === "cursando" &&
          !scheduledIds.has(course.id) &&
          !pinnedCourseIds.has(course.id),
        )
        .sort((left, right) => left.cuatrimestre - right.cuatrimestre || left.id.localeCompare(right.id));
      for (const course of inProgress) {
        if (termCredits + course.creditos <= maxCredits) addToTerm(course);
      }
    }

    const baseScheduleFeasible = hasConflictFreeSchedule(termIds.map(scheduleRowFor));

    const isBeforeStart = Boolean(validStart && slot.id < validStart);
    while (!isBeforeStart) {
      const coverage = calculateCoverage(courseMap, coverageIds, minor);
      const candidates: Candidate[] = [];

      for (const course of requiredCourses) {
        if (scheduledIds.has(course.id) || pinnedCourseIds.has(course.id) || statusOf(progreso, course.id) === "cursando") continue;
        if (course.estadoOferta === "inactiva") continue;
        if (!isOfferedInTerm(course, slot, availabilityByTerm)) continue;
        if (!checkPlannerEligibility(course, projectedProgress, creditsAtTermStart).ready) continue;
        candidates.push({ course, required: true, gain: 0, waste: 0, minorTagged: false, minorPriority: 0 });
      }

      for (const course of electiveCourses) {
        if (scheduledIds.has(course.id) || pinnedCourseIds.has(course.id) || statusOf(progreso, course.id) !== "pendiente") continue;
        if (course.estadoOferta === "inactiva") continue;
        if (!isOfferedInTerm(course, slot, availabilityByTerm)) continue;
        if (!checkPlannerEligibility(course, projectedProgress, creditsAtTermStart).ready) continue;
        const { gain, waste, minorPriority } = usefulness(course, coverage, targets, minor);
        if (gain <= 0) continue;
        candidates.push({
          course,
          required: false,
          gain,
          waste,
          minorTagged: Boolean(minor && (course.minorTags ?? []).includes(minor)),
          minorPriority,
        });
      }

      candidates.sort((left, right) => compareCandidates(dependentCount, left, right, strategy));
      const next = candidates.find((candidate) =>
        termCredits + candidate.course.creditos <= idealCredits &&
        (!candidate.required ||
          isEarlierRequiredYearComplete(candidate.course, requiredCourses, progressAtTermStart)) &&
        (!baseScheduleFeasible ||
          hasConflictFreeSchedule([...termIds, candidate.course.id].map(scheduleRowFor)))
      );
      if (!next) break;
      addToTerm(next.course);
    }

    if (termIds.length > 0) plan[slot.id] = termIds;
    for (const courseId of termIds) projectedProgress[courseId] = "aprobada";

    const missingRequired = requiredCourses.some((course) => !scheduledIds.has(course.id));
    const deficits = activeDeficits(calculateCoverage(courseMap, coverageIds, minor), targets, minor);
    const hasPendingPinned = pinnedCourseIds.size > 0 && termIndex < lastPinnedTermIndex;
    if (!missingRequired && !hasDeficit(deficits) && !hasPendingPinned) break;
  }

  const finalCredits = approvedCredits();
  const unscheduled: PlanSugeridoUnscheduled[] = [];
  for (const course of materias) {
    if (statusOf(progreso, course.id) !== "cursando" || scheduledIds.has(course.id)) continue;
    unscheduled.push({
      courseId: course.id,
      reason: pinnedSkipped.get(course.id) ?? "Está en curso y no entra en el máximo de créditos del cuatrimestre actual.",
    });
  }
  for (const course of requiredCourses) {
    if (scheduledIds.has(course.id) || statusOf(progreso, course.id) === "cursando") continue;
    let reason: string;
    if (pinnedSkipped.has(course.id)) {
      reason = pinnedSkipped.get(course.id) as string;
    } else if (course.estadoOferta === "inactiva") {
      reason = "Tiene oferta inactiva.";
    } else {
      const check = checkPlannerEligibility(course, projectedProgress, finalCredits);
      if (check.missingPrerequisites.length > 0) {
        const names = check.missingPrerequisites.map((id) => courseMap.get(id)?.nombre ?? id);
        reason = `Faltan correlativas: ${names.join(", ")}.`;
      } else if (check.missingCredits > 0) {
        reason = `Necesita ${check.missingCredits} créditos aprobados más.`;
      } else {
        reason = "No se pudo ubicar en los cuatrimestres disponibles.";
      }
    }
    unscheduled.push({ courseId: course.id, reason });
  }

  const finalCoverage = calculateCoverage(courseMap, coverageIds, minor);
  const finalDeficits = activeDeficits(finalCoverage, targets, minor);
  const warnings: string[] = [...pinnedWarnings];
  for (const bucket of activeBuckets(minor)) {
    const missing = finalDeficits[bucket] ?? 0;
    if (missing > 0) warnings.push(deficitWarning(bucket, missing, minor));
  }

  const slotIds = Object.keys(plan).sort();
  const scheduledIdsList = [...scheduledIds];
  const scheduledCredits = scheduledIdsList.reduce(
    (total, id) => total + (courseMap.get(id)?.creditos ?? 0),
    0,
  );
  const publishedTerms = termSlots
    .filter((slot) => availabilityByTerm.has(slot.id))
    .map((slot) => slot.label);

  return {
    plan,
    slotIds,
    scheduledIds: scheduledIdsList,
    scheduledCount: scheduledIdsList.length,
    scheduledCredits,
    termCount: slotIds.length,
    unscheduled,
    warnings,
    minor,
    publishedTerms,
  };
}

function suggestionSignature(plan: Record<string, string[]>): string {
  return Object.entries(plan)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([slotId, ids]) => `${slotId}:${[...ids].sort().join(",")}`)
    .join("|");
}

/** Arma el plan sugerido con la estrategia equilibrada (compatibilidad con llamadas existentes). */
export function armarPlanSugerido(input: ArmarPlanSugeridoInput): PlanSugeridoResult {
  return buildSuggestedPlan(input, PLAN_STRATEGIES[0]);
}

/**
 * Arma varias alternativas de plan sugerido con estrategias distintas de priorización.
 * Todas cumplen las mismas reglas (correlativas, oferta, créditos, fijadas y horarios)
 * y se devuelven sin repetir la misma distribución de materias.
 */
export function armarPlanesSugeridos(input: ArmarPlanSugeridoInput): PlanSugeridoAlternativa[] {
  const seen = new Set<string>();
  const alternatives: PlanSugeridoAlternativa[] = [];
  for (const strategy of PLAN_STRATEGIES) {
    const result = buildSuggestedPlan(input, strategy);
    const signature = suggestionSignature(result.plan);
    if (seen.has(signature)) continue;
    seen.add(signature);
    alternatives.push({
      ...result,
      key: strategy.key,
      title: strategy.title,
      description: strategy.description,
    });
  }
  if (alternatives.length <= 1) return alternatives;
  const [preferred, ...rest] = alternatives;
  rest.sort((left, right) => {
    const leftIssues = left.warnings.length + left.unscheduled.length;
    const rightIssues = right.warnings.length + right.unscheduled.length;
    if (leftIssues !== rightIssues) return leftIssues - rightIssues;
    if (left.termCount !== right.termCount) return left.termCount - right.termCount;
    if (left.scheduledCount !== right.scheduledCount) return left.scheduledCount - right.scheduledCount;
    return left.key.localeCompare(right.key);
  });
  return [preferred, ...rest];
}
