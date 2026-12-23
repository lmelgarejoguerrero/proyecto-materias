"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { isPlannerSlotId, isValidPlannerBlock, parsePlannerStorage, projectPlannerEligibility, restorePlannerSlots } from "@/lib/plannerUtils";
import type { PlannerEligibility, PlannerSlot, PlannerStorage } from "@/lib/plannerUtils";
import { findOffering, findReferenceOffering, normalizeScheduleData } from "@/lib/scheduleUtils";
import type { MateriaPlan, ProgresoMaterias } from "@/types/plan";
import type {
  AcademicPeriod,
  CeitbaSubjectsResponse,
  PlannerScheduleEvent,
  ScheduleBlock,
  ScheduleOffering,
} from "@/types/schedule";

const STORAGE_PLANNER_KEY = "tablero-materias:planificador:v1";
export const MAX_CREDITS = 30;
export const IDEAL_CREDITS = 24;

export interface PlannerScheduleRow {
  course: MateriaPlan;
  offering: ScheduleOffering | undefined;
  isReference: boolean;
}

interface RemovedCourse {
  courseId: string;
  slotId: string;
  commissionId?: string;
}

interface PreviousPlan {
  plan: Record<string, string[]>;
  commissions: Record<string, Record<string, string>>;
  activeSlotId: string;
  slots: PlannerSlot[];
}

interface PlannerContextValue {
  materias: MateriaPlan[];
  progreso: ProgresoMaterias;
  courseMap: Map<string, MateriaPlan>;
  slots: PlannerSlot[];
  currentSlotId: string;
  hydrated: boolean;
  activeSlotId: string;
  activeSlot: PlannerSlot | undefined;
  activeCourses: MateriaPlan[];
  activeScheduleRows: PlannerScheduleRow[];
  activeEvents: PlannerScheduleEvent[];
  activeBlocks: ScheduleBlock[];
  selectedScheduleCount: number;
  selectedReferenceCount: number;
  activeCredits: number;
  creditsBySlot: Record<string, number>;
  totals: { subjects: number; credits: number; terms: number };
  plannedIds: Set<string>;
  eligibility: Record<string, PlannerEligibility>;
  plan: Record<string, string[]>;
  commissionSelections: Record<string, Record<string, string>>;
  offerings: ScheduleOffering[];
  canUndoApplyPlan: boolean;
  scheduleLoading: boolean;
  scheduleError: string | null;
  storageError: string | null;
  error: string | null;
  lastRemoved: RemovedCourse | null;
  selectCommission: (courseId: string, commissionId: string) => void;
  addBlock: (block: Omit<ScheduleBlock, "id">) => boolean;
  removeBlock: (blockId: string) => void;
  selectSlot: (slotId: string) => void;
  moveCourse: (courseId: string, targetSlotId: string) => void;
  removeCourse: (courseId: string, slotId: string) => void;
  undoRemove: () => void;
  applyPlan: (nextPlan: Record<string, string[]>) => void;
  undoApplyPlan: () => void;
  retrySchedules: () => void;
  setError: (message: string | null) => void;
}

const PlannerContext = createContext<PlannerContextValue | null>(null);

function createSlots(count = 6): PlannerSlot[] {
  const today = new Date();
  let year = today.getFullYear();
  const month = today.getMonth() + 1;
  const periodOneIsActive = month < 7 || (month === 7 && today.getDate() <= 25);
  let period: AcademicPeriod = periodOneIsActive ? 1 : 2;

  return Array.from({ length: count }, (_, index) => {
    if (index > 0) {
      if (period === 1) period = 2;
      else {
        period = 1;
        year += 1;
      }
    }
    return {
      id: `${year}-${period}`,
      label: `${period}° cuatrimestre de ${year}`,
      shortLabel: `${year} · ${period}°`,
      year,
      period,
    };
  });
}

interface PlannerProviderProps {
  materias: MateriaPlan[];
  progreso: ProgresoMaterias;
  children: ReactNode;
}

export function PlannerProvider({ materias, progreso, children }: PlannerProviderProps) {
  const initialSlots = useMemo(() => createSlots(), []);
  const [slots, setSlots] = useState(initialSlots);
  const [hasExplicitChanges, setHasExplicitChanges] = useState(false);
  const [storageReadable, setStorageReadable] = useState(false);
  const courseMap = useMemo(() => new Map(materias.map((materia) => [materia.id, materia])), [materias]);
  const [plan, setPlan] = useState<Record<string, string[]>>({});
  const [commissionSelections, setCommissionSelections] = useState<
    Record<string, Record<string, string>>
  >({});
  const [blocks, setBlocks] = useState<Record<string, ScheduleBlock[]>>({});
  const [activeSlotId, setActiveSlotId] = useState(slots[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [scheduleData, setScheduleData] = useState<CeitbaSubjectsResponse | null>(null);
  const [scheduleLoading, setScheduleLoading] = useState(true);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduleRequest, setScheduleRequest] = useState(0);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [lastRemoved, setLastRemoved] = useState<RemovedCourse | null>(null);
  const [previousPlan, setPreviousPlan] = useState<PreviousPlan | null>(null);
  const currentSlotId = initialSlots[0]?.id ?? "";

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setHasExplicitChanges(false);
      setStorageReadable(false);
      let stored: PlannerStorage = { plan: {}, commissions: {}, blocks: {} };
      try {
        const parsed = parsePlannerStorage(window.localStorage.getItem(STORAGE_PLANNER_KEY));
        if (parsed) {
          stored = parsed;
          setStorageReadable(true);
          setStorageError(null);
        } else {
          setStorageError("No pudimos leer el plan guardado. Conservamos los datos originales; sólo se reemplazarán si modificás tu planificación.");
        }
      } catch {
        setStorageError("El navegador bloqueó el acceso al guardado. Podés planificar en esta sesión, pero los cambios podrían perderse al cerrar.");
      }
      const restoredSlots = restorePlannerSlots(initialSlots, stored);
      const validSlots = new Set(restoredSlots.map((slot) => slot.id));
      const seen = new Set<string>();
      const normalized: Record<string, string[]> = {};

      for (const [slotId, ids] of Object.entries(stored.plan)) {
        const unique = ids.filter((id) => {
          if (!courseMap.has(id) || seen.has(id)) return false;
          seen.add(id);
          return true;
        });
        if (validSlots.has(slotId)) normalized[slotId] = unique;
      }

      const normalizedCommissions: Record<string, Record<string, string>> = {};
      for (const [slotId, selections] of Object.entries(stored.commissions)) {
        if (!validSlots.has(slotId)) continue;
        const planned = new Set(normalized[slotId] ?? []);
        normalizedCommissions[slotId] = Object.fromEntries(
          Object.entries(selections).filter(([courseId]) => planned.has(courseId)),
        );
      }

      const normalizedBlocks: Record<string, ScheduleBlock[]> = {};
      for (const [slotId, list] of Object.entries(stored.blocks)) {
        if (validSlots.has(slotId)) normalizedBlocks[slotId] = list;
      }

      setSlots(restoredSlots);
      setPlan(normalized);
      setCommissionSelections(normalizedCommissions);
      setBlocks(normalizedBlocks);
      if (stored.active && validSlots.has(stored.active)) setActiveSlotId(stored.active);
      setHydrated(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [courseMap, initialSlots]);

  useEffect(() => {
    if (!hydrated || !hasExplicitChanges) return;
    let failure: string | null = null;
    try {
      window.localStorage.setItem(
        STORAGE_PLANNER_KEY,
        JSON.stringify({
          version: 3,
          slotActivoId: activeSlotId,
          planificador: plan,
          comisiones: commissionSelections,
          bloqueos: blocks,
        }),
      );
    } catch {
      failure = "No pudimos guardar el plan en este navegador. Conservá esta pestaña abierta para no perder los cambios.";
    }
    const frame = window.requestAnimationFrame(() => setStorageError(failure));
    return () => window.cancelAnimationFrame(frame);
  }, [activeSlotId, blocks, commissionSelections, hasExplicitChanges, hydrated, plan]);

  useEffect(() => {
    const controller = new AbortController();
    const loadSchedules = async () => {
      try {
        setScheduleLoading(true);
        const response = await fetch("/api/horarios", { signal: controller.signal });
        const data = (await response.json()) as CeitbaSubjectsResponse & { error?: string };
        if (!response.ok) throw new Error(data.error || "No se pudieron cargar los horarios.");
        setScheduleData(data);
        setScheduleError(null);
      } catch (caught) {
        if (controller.signal.aborted) return;
        setScheduleError(caught instanceof Error ? caught.message : "No se pudieron cargar los horarios.");
      } finally {
        if (!controller.signal.aborted) setScheduleLoading(false);
      }
    };
    void loadSchedules();
    return () => controller.abort();
  }, [scheduleRequest]);

  const offerings = useMemo(
    () => (scheduleData ? normalizeScheduleData(scheduleData) : []),
    [scheduleData],
  );
  const plannedIds = useMemo(() => new Set(Object.values(plan).flat()), [plan]);
  const creditsBySlot = useMemo(
    () =>
      Object.fromEntries(
        slots.map((slot) => [
          slot.id,
          (plan[slot.id] ?? []).reduce((total, id) => total + (courseMap.get(id)?.creditos ?? 0), 0),
        ]),
      ) as Record<string, number>,
    [courseMap, plan, slots],
  );
  const totals = useMemo(() => {
    const credits = Object.values(creditsBySlot).reduce((total, value) => total + value, 0);
    return {
      subjects: plannedIds.size,
      credits,
      terms: slots.filter((slot) => (plan[slot.id]?.length ?? 0) > 0).length,
    };
  }, [creditsBySlot, plan, plannedIds.size, slots]);

  const activeSlot = slots.find((slot) => slot.id === activeSlotId) ?? slots[0];
  const activeCourses = useMemo(
    () =>
      (plan[activeSlotId] ?? [])
        .map((id) => courseMap.get(id))
        .filter((materia): materia is MateriaPlan => Boolean(materia)),
    [activeSlotId, courseMap, plan],
  );
  const activeScheduleRows = useMemo<PlannerScheduleRow[]>(
    () =>
      activeCourses.map((course) => {
        const exactOffering = activeSlot
          ? findOffering(offerings, course.id, activeSlot.year, activeSlot.period)
          : undefined;
        const referenceOffering =
          activeSlot && !exactOffering?.commissions.length
            ? findReferenceOffering(offerings, course.id, activeSlot.year, activeSlot.period)
            : undefined;
        return {
          course,
          offering: exactOffering?.commissions.length ? exactOffering : referenceOffering ?? exactOffering,
          isReference: Boolean(referenceOffering),
        };
      }),
    [activeCourses, activeSlot, offerings],
  );
  const activeEvents = useMemo(() => {
    if (!activeSlot) return [];
    const events: PlannerScheduleEvent[] = [];
    for (const { course, offering, isReference } of activeScheduleRows) {
      if (!offering) continue;
      const selectedId = commissionSelections[activeSlot.id]?.[course.id];
      const commission = offering.commissions.find((item) => item.id === selectedId);
      if (!commission) continue;
      commission.meetings.forEach((meeting, index) => {
        events.push({
          ...meeting,
          id: `${course.id}:${commission.id}:${index}`,
          courseId: course.id,
          courseName: course.nombre,
          commissionId: commission.id,
          commissionName: commission.name,
          isReference,
          sourceYear: offering.year,
          sourcePeriod: offering.period,
        });
      });
    }
    return events;
  }, [activeScheduleRows, activeSlot, commissionSelections]);
  const selectedScheduleCount = useMemo(
    () =>
      activeScheduleRows.filter(({ course, offering }) =>
        offering?.commissions.some(
          (commission) => commission.id === commissionSelections[activeSlotId]?.[course.id],
        ),
      ).length,
    [activeScheduleRows, activeSlotId, commissionSelections],
  );
  const selectedReferenceCount = useMemo(
    () =>
      activeScheduleRows.filter(
        ({ course, offering, isReference }) =>
          isReference &&
          offering?.commissions.some(
            (commission) => commission.id === commissionSelections[activeSlotId]?.[course.id],
          ),
      ).length,
    [activeScheduleRows, activeSlotId, commissionSelections],
  );
  const eligibility = useMemo(
    () => projectPlannerEligibility(materias, progreso, plan, slots.map((slot) => slot.id), activeSlotId),
    [activeSlotId, materias, plan, progreso, slots],
  );
  const activeCredits = creditsBySlot[activeSlotId] ?? 0;
  const activeBlocks = blocks[activeSlotId] ?? [];

  const addBlock = (input: Omit<ScheduleBlock, "id">) => {
    if (!activeSlot) return false;
    const label = input.label.trim().slice(0, 40) || "Ocupado";
    const candidate = { ...input, label, id: "pending" };
    if (!isValidPlannerBlock(candidate)) return false;
    const toClockMinutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
    const start = toClockMinutes(input.from);
    const end = toClockMinutes(input.to);
    const overlapsExisting = activeBlocks.some((block) => (
      block.day === input.day &&
      start < toClockMinutes(block.to) &&
      toClockMinutes(block.from) < end
    ));
    if (overlapsExisting) return false;
    const block: ScheduleBlock = {
      id: `block-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      day: input.day,
      from: input.from,
      to: input.to,
      label,
    };
    setHasExplicitChanges(true);
    setBlocks((current) => ({
      ...current,
      [activeSlotId]: [...(current[activeSlotId] ?? []), block],
    }));
    return true;
  };

  const removeBlock = (blockId: string) => {
    setHasExplicitChanges(true);
    setBlocks((current) => ({
      ...current,
      [activeSlotId]: (current[activeSlotId] ?? []).filter((block) => block.id !== blockId),
    }));
  };

  const moveCourse = (courseId: string, targetSlotId: string) => {
    const course = courseMap.get(courseId);
    if (!course || !slots.some((slot) => slot.id === targetSlotId)) return;
    const sourceSlotId = slots.find((slot) => (plan[slot.id] ?? []).includes(courseId))?.id;
    const targetWithoutCourse = (plan[targetSlotId] ?? []).filter((id) => id !== courseId);
    const resultCredits = targetWithoutCourse.reduce(
      (total, id) => total + (courseMap.get(id)?.creditos ?? 0),
      course.creditos,
    );
    if (resultCredits > MAX_CREDITS) {
      setError(`${course.nombre} dejaría ese cuatrimestre en ${resultCredits} créditos. El máximo es ${MAX_CREDITS}.`);
      return;
    }

    const next = { ...plan, [targetSlotId]: [...targetWithoutCourse, courseId] };
    if (sourceSlotId && sourceSlotId !== targetSlotId) {
      next[sourceSlotId] = (plan[sourceSlotId] ?? []).filter((id) => id !== courseId);
      setCommissionSelections((current) => {
        const updated = { ...current };
        updated[sourceSlotId] = { ...(current[sourceSlotId] ?? {}) };
        delete updated[sourceSlotId][courseId];
        updated[targetSlotId] = { ...(current[targetSlotId] ?? {}) };
        delete updated[targetSlotId][courseId];
        return updated;
      });
    }
    setHasExplicitChanges(true);
    setPreviousPlan(null);
    setPlan(next);
    setError(null);
  };

  const removeCourse = (courseId: string, slotId: string) => {
    setHasExplicitChanges(true);
    setPreviousPlan(null);
    setLastRemoved({ courseId, slotId, commissionId: commissionSelections[slotId]?.[courseId] });
    setPlan((current) => ({ ...current, [slotId]: (current[slotId] ?? []).filter((id) => id !== courseId) }));
    setCommissionSelections((current) => {
      const updated = { ...current, [slotId]: { ...(current[slotId] ?? {}) } };
      delete updated[slotId][courseId];
      return updated;
    });
    setError(null);
  };

  const undoRemove = () => {
    if (!lastRemoved || plannedIds.has(lastRemoved.courseId)) return;
    const course = courseMap.get(lastRemoved.courseId);
    if (!course) return;
    if ((creditsBySlot[lastRemoved.slotId] ?? 0) + course.creditos > MAX_CREDITS) {
      setError(`Para restaurar ${course.nombre}, liberá créditos en ese cuatrimestre.`);
      return;
    }
    setHasExplicitChanges(true);
    setPreviousPlan(null);
    setPlan((current) => ({ ...current, [lastRemoved.slotId]: [...(current[lastRemoved.slotId] ?? []), lastRemoved.courseId] }));
    if (lastRemoved.commissionId) {
      setCommissionSelections((current) => ({
        ...current,
        [lastRemoved.slotId]: { ...current[lastRemoved.slotId], [lastRemoved.courseId]: lastRemoved.commissionId! },
      }));
    }
    setLastRemoved(null);
    setError(null);
  };

  const applyPlan = (nextPlan: Record<string, string[]>) => {
    const normalized: Record<string, string[]> = {};
    const seen = new Set<string>();
    for (const slotId of Object.keys(nextPlan).sort()) {
      if (!isPlannerSlotId(slotId) || !Array.isArray(nextPlan[slotId])) continue;
      const courseIds = nextPlan[slotId].filter((id) => {
        if (!courseMap.has(id) || seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      if (courseIds.length > 0) normalized[slotId] = courseIds;
    }

    const nextCommissions: Record<string, Record<string, string>> = {};
    for (const [slotId, courseIds] of Object.entries(normalized)) {
      const rows: Record<string, string> = {};
      for (const courseId of courseIds) {
        const selected = commissionSelections[slotId]?.[courseId];
        if (selected) rows[courseId] = selected;
      }
      if (Object.keys(rows).length > 0) nextCommissions[slotId] = rows;
    }

    const nextSlots = restorePlannerSlots(slots, {
      plan: normalized,
      commissions: nextCommissions,
      blocks,
    });
    const firstWithCourses = nextSlots.find((slot) => (normalized[slot.id]?.length ?? 0) > 0)?.id;
    setPreviousPlan({
      plan: Object.fromEntries(Object.entries(plan).map(([slotId, ids]) => [slotId, [...ids]])),
      commissions: Object.fromEntries(
        Object.entries(commissionSelections).map(([slotId, rows]) => [slotId, { ...rows }]),
      ),
      activeSlotId,
      slots: slots.map((slot) => ({ ...slot })),
    });
    setSlots(nextSlots);
    setPlan(normalized);
    setCommissionSelections(nextCommissions);
    if (firstWithCourses) setActiveSlotId(firstWithCourses);
    setHasExplicitChanges(true);
    setLastRemoved(null);
    setError(null);
  };

  const undoApplyPlan = () => {
    if (!previousPlan) return;
    setSlots(previousPlan.slots);
    setPlan(previousPlan.plan);
    setCommissionSelections(previousPlan.commissions);
    setActiveSlotId(previousPlan.activeSlotId);
    setPreviousPlan(null);
    setHasExplicitChanges(true);
    setLastRemoved(null);
    setError(null);
  };

  const selectCommission = (courseId: string, commissionId: string) => {
    setHasExplicitChanges(true);
    setPreviousPlan(null);
    setCommissionSelections((current) => {
      const slotSelections = { ...(current[activeSlotId] ?? {}) };
      if (commissionId) slotSelections[courseId] = commissionId;
      else delete slotSelections[courseId];
      return { ...current, [activeSlotId]: slotSelections };
    });
  };

  const selectSlot = (slotId: string) => {
    if (storageReadable) setHasExplicitChanges(true);
    setActiveSlotId(slotId);
    setError(null);
  };

  const retrySchedules = () => setScheduleRequest((current) => current + 1);

  const value: PlannerContextValue = {
    materias, progreso, courseMap, slots, currentSlotId, hydrated, activeSlotId, activeSlot,
    activeCourses, activeScheduleRows, activeEvents, activeBlocks, selectedScheduleCount, selectedReferenceCount,
    activeCredits, creditsBySlot, totals, plannedIds, eligibility, plan, commissionSelections, offerings,
    canUndoApplyPlan: previousPlan !== null,
    scheduleLoading, scheduleError, storageError, error, lastRemoved,
    selectCommission, addBlock, removeBlock, selectSlot, moveCourse, removeCourse, undoRemove,
    applyPlan, undoApplyPlan, retrySchedules, setError,
  };

  return <PlannerContext.Provider value={value}>{children}</PlannerContext.Provider>;
}

export function usePlanner(): PlannerContextValue {
  const context = useContext(PlannerContext);
  if (!context) throw new Error("usePlanner debe usarse dentro de PlannerProvider");
  return context;
}
