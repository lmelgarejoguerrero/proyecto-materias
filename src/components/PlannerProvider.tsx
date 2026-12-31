"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import {
  annotateCommissionOptions,
  listCommissionCombinations,
  suggestCommissions,
  type CommissionCombinationsResult,
  type CommissionOptionAnnotation,
  type SchedulerRow,
} from "@/lib/commissionScheduler";
import { getCurrentPlannerTerm, isPlannerSlotId, isValidPlannerBlock, parsePlannerStorage, projectPlannerEligibility, restorePlannerSlots } from "@/lib/plannerUtils";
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
const MAX_HISTORY = 30;

export interface PlannerScheduleRow {
  course: MateriaPlan;
  offering: ScheduleOffering | undefined;
  isReference: boolean;
}

export interface PlannerScenario {
  plan: Record<string, string[]>;
  commissions: Record<string, Record<string, string>>;
  manualSlots: string[];
  pinnedCourses: string[];
  pinnedCommissions: string[];
  slots: PlannerSlot[];
  savedAt: number;
}

interface RemovedCourse {
  courseId: string;
  slotId: string;
  commissionId?: string;
}

interface PlanSnapshot {
  plan: Record<string, string[]>;
  commissions: Record<string, Record<string, string>>;
  blocks: Record<string, ScheduleBlock[]>;
  manualSlots: string[];
  pinnedCourses: string[];
  pinnedCommissions: string[];
  activeSlotId: string;
  slots: PlannerSlot[];
}

interface AutoNotice {
  slotId: string;
  courseIds: string[];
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
  blocks: Record<string, ScheduleBlock[]>;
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
  // Ajuste automático de comisiones
  activeAutoEnabled: boolean;
  activeSuggestedCommissions: Record<string, string>;
  activeCommissionAnnotations: Record<string, Record<string, CommissionOptionAnnotation>>;
  autoNotice: AutoNotice | null;
  setSlotAuto: (slotId: string, enabled: boolean) => void;
  optimizeActiveCommissions: () => "changed" | "same" | "unavailable";
  getActiveCommissionCombinations: (limit?: number) => CommissionCombinationsResult;
  applyCommissionCombination: (selections: Record<string, string>) => void;
  applyCoordinatedCommissions: (
    selections: Record<string, string>,
    pinCourseIds?: string[],
  ) => { changed: number; pinned: number };
  dismissAutoNotice: () => void;
  // Materias y comisiones fijadas
  pinnedCourses: string[];
  pinnedCommissions: string[];
  toggleCoursePin: (courseId: string) => void;
  toggleCommissionPin: (courseId: string) => void;
  // Historial, escenario y arrastre
  canUndo: boolean;
  canRedo: boolean;
  undoPlanChange: () => void;
  redoPlanChange: () => void;
  scenario: PlannerScenario | null;
  saveScenario: () => void;
  restoreScenario: () => void;
  clearScenario: () => void;
  dragCourseId: string | null;
  setDragCourseId: (courseId: string | null) => void;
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
  const start = getCurrentPlannerTerm();
  let year = start.year;
  let period: AcademicPeriod = start.period;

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
      year,
      period,
      shortLabel: `${year} · ${period}°`,
    };
  });
}

function clonePlan(source: Record<string, string[]>): Record<string, string[]> {
  return Object.fromEntries(Object.entries(source).map(([slotId, ids]) => [slotId, [...ids]]));
}

function cloneCommissions(
  source: Record<string, Record<string, string>>,
): Record<string, Record<string, string>> {
  return Object.fromEntries(
    Object.entries(source).map(([slotId, rows]) => [slotId, { ...rows }]),
  );
}

function cloneBlocks(source: Record<string, ScheduleBlock[]>): Record<string, ScheduleBlock[]> {
  return Object.fromEntries(
    Object.entries(source).map(([slotId, list]) => [slotId, list.map((block) => ({ ...block }))]),
  );
}

function cloneSlots(source: PlannerSlot[]): PlannerSlot[] {
  return source.map((slot) => ({ ...slot }));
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
  const [manualSlots, setManualSlots] = useState<string[]>([]);
  const [pinnedCourses, setPinnedCourses] = useState<string[]>([]);
  const [pinnedCommissions, setPinnedCommissions] = useState<string[]>([]);
  const [activeSlotId, setActiveSlotId] = useState(slots[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [scheduleData, setScheduleData] = useState<CeitbaSubjectsResponse | null>(null);
  const [scheduleLoading, setScheduleLoading] = useState(true);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduleRequest, setScheduleRequest] = useState(0);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [lastRemoved, setLastRemoved] = useState<RemovedCourse | null>(null);
  const [undoApplyAvailable, setUndoApplyAvailable] = useState(false);
  const [past, setPast] = useState<PlanSnapshot[]>([]);
  const [future, setFuture] = useState<PlanSnapshot[]>([]);
  const [scenario, setScenario] = useState<PlannerScenario | null>(null);
  const [autoNotice, setAutoNotice] = useState<AutoNotice | null>(null);
  const [dragCourseId, setDragCourseId] = useState<string | null>(null);
  const priorityRef = useRef<{ slotId: string; courseId: string } | null>(null);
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
      setManualSlots((stored.manualSlots ?? []).filter((slotId) => validSlots.has(slotId)));
      const plannedCourseIds = new Set(Object.values(normalized).flat());
      const withCommission = new Set(
        Object.values(normalizedCommissions).flatMap((rows) => Object.keys(rows)),
      );
      setPinnedCourses((stored.pinnedCourses ?? []).filter((id) => plannedCourseIds.has(id)));
      setPinnedCommissions(
        (stored.pinnedCommissions ?? []).filter((id) => plannedCourseIds.has(id) && withCommission.has(id)),
      );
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
          ...(manualSlots.length > 0 ? { sinAuto: manualSlots } : {}),
          ...(pinnedCourses.length > 0 ? { materiasFijas: pinnedCourses } : {}),
          ...(pinnedCommissions.length > 0 ? { comisionesFijas: pinnedCommissions } : {}),
        }),
      );
    } catch {
      failure = "No pudimos guardar el plan en este navegador. Conservá esta pestaña abierta para no perder los cambios.";
    }
    const frame = window.requestAnimationFrame(() => setStorageError(failure));
    return () => window.cancelAnimationFrame(frame);
  }, [activeSlotId, blocks, commissionSelections, hasExplicitChanges, hydrated, manualSlots, pinnedCommissions, pinnedCourses, plan]);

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
  const activeSchedulerRows = useMemo<SchedulerRow[]>(
    () =>
      activeScheduleRows.map(({ course, offering }) => ({
        courseId: course.id,
        courseName: course.nombre,
        offering,
      })),
    [activeScheduleRows],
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
  const activeBlocks = useMemo(() => blocks[activeSlotId] ?? [], [blocks, activeSlotId]);
  const activeAutoEnabled = !manualSlots.includes(activeSlotId);
  const activePinnedMap = useMemo(() => {
    const selected = commissionSelections[activeSlotId] ?? {};
    const pinned: Record<string, string> = {};
    for (const courseId of pinnedCommissions) {
      const commissionId = selected[courseId];
      if (!commissionId) continue;
      const row = activeScheduleRows.find(({ course }) => course.id === courseId);
      if (row?.offering?.commissions.some((commission) => commission.id === commissionId)) {
        pinned[courseId] = commissionId;
      }
    }
    return pinned;
  }, [activeScheduleRows, activeSlotId, commissionSelections, pinnedCommissions]);

  const activeSuggestion = useMemo(
    () =>
      suggestCommissions({
        rows: activeSchedulerRows,
        blocks: activeBlocks,
        current: commissionSelections[activeSlotId] ?? {},
        pinned: activePinnedMap,
      }),
    [activeSchedulerRows, activeBlocks, activeSlotId, activePinnedMap, commissionSelections],
  );
  const activeCommissionAnnotations = useMemo(
    () =>
      annotateCommissionOptions(
        activeSchedulerRows,
        activeBlocks,
        commissionSelections[activeSlotId] ?? {},
        activeSuggestion.selections,
      ),
    [activeSchedulerRows, activeBlocks, activeSlotId, commissionSelections, activeSuggestion],
  );

  // Ajuste automático: recalcula las comisiones de cada cuatrimestre con ajuste activo
  // cuando cambian materias, bloqueos u oferta. Respeta las selecciones vigentes mientras
  // sean compatibles y prioriza la comisión que el usuario acaba de elegir.
  useEffect(() => {
    if (!hydrated || scheduleLoading) return;
    const nextCommissions = { ...commissionSelections };
    let anyChanged = false;
    const changedBySlot: Record<string, string[]> = {};
    const priority = priorityRef.current;
    priorityRef.current = null;

    for (const slot of slots) {
      const ids = plan[slot.id] ?? [];
      if (ids.length === 0 || manualSlots.includes(slot.id)) continue;
      const rows: SchedulerRow[] = ids.map((courseId) => {
        const course = courseMap.get(courseId);
        const exact = findOffering(offerings, courseId, slot.year, slot.period);
        const reference = !exact?.commissions.length
          ? findReferenceOffering(offerings, courseId, slot.year, slot.period)
          : undefined;
        const offering = exact?.commissions.length ? exact : reference ?? exact;
        return { courseId, courseName: course?.nombre ?? courseId, offering };
      });
      if (rows.every((row) => (row.offering?.commissions.length ?? 0) === 0)) continue;
      const currentForSlot = commissionSelections[slot.id] ?? {};
      const pinnedForSlot: Record<string, string> = {};
      for (const row of rows) {
        if (!pinnedCommissions.includes(row.courseId)) continue;
        const selected = currentForSlot[row.courseId];
        if (selected && row.offering?.commissions.some((commission) => commission.id === selected)) {
          pinnedForSlot[row.courseId] = selected;
        }
      }
      const result = suggestCommissions({
        rows,
        blocks: blocks[slot.id] ?? [],
        current: currentForSlot,
        priorityCourseId: priority?.slotId === slot.id ? priority.courseId : undefined,
        pinned: pinnedForSlot,
      });
      const merged: Record<string, string> = {};
      let slotChanged = false;
      for (const row of rows) {
        const existing = currentForSlot[row.courseId];
        const hasCommissions = (row.offering?.commissions.length ?? 0) > 0;
        const nextId = hasCommissions ? result.selections[row.courseId] ?? existing : existing;
        if (nextId) merged[row.courseId] = nextId;
        if (nextId !== existing) slotChanged = true;
      }
      if (slotChanged) {
        anyChanged = true;
        nextCommissions[slot.id] = merged;
        changedBySlot[slot.id] = rows
          .filter((row) => merged[row.courseId] !== currentForSlot[row.courseId])
          .map((row) => row.courseId);
      }
    }

    if (!anyChanged) return;
    setCommissionSelections(nextCommissions);
    setHasExplicitChanges(true);
    const preferred =
      (changedBySlot[activeSlotId] ? [activeSlotId, changedBySlot[activeSlotId]] as const : null) ??
      Object.entries(changedBySlot)[0];
    if (preferred) setAutoNotice({ slotId: preferred[0], courseIds: preferred[1] });
  }, [
    activeSlotId, blocks, commissionSelections, courseMap, hydrated, manualSlots, offerings, pinnedCommissions,
    plan, scheduleLoading, slots,
  ]);

  const captureSnapshot = (): PlanSnapshot => ({
    plan: clonePlan(plan),
    commissions: cloneCommissions(commissionSelections),
    blocks: cloneBlocks(blocks),
    manualSlots: [...manualSlots],
    pinnedCourses: [...pinnedCourses],
    pinnedCommissions: [...pinnedCommissions],
    activeSlotId,
    slots: cloneSlots(slots),
  });

  const applySnapshot = (snapshot: PlanSnapshot) => {
    setSlots(cloneSlots(snapshot.slots));
    setPlan(clonePlan(snapshot.plan));
    setCommissionSelections(cloneCommissions(snapshot.commissions));
    setBlocks(cloneBlocks(snapshot.blocks));
    setManualSlots([...snapshot.manualSlots]);
    setPinnedCourses([...snapshot.pinnedCourses]);
    setPinnedCommissions([...snapshot.pinnedCommissions]);
    // Al deshacer un movimiento conservamos el cuatrimestre que estás mirando
    // mientras siga existiendo en el plan restaurado.
    if (snapshot.slots.some((slot) => slot.id === activeSlotId)) setActiveSlotId(activeSlotId);
    else setActiveSlotId(snapshot.activeSlotId);
  };

  const recordHistory = () => {
    const snapshot = captureSnapshot();
    setPast((current) => [...current.slice(-(MAX_HISTORY - 1)), snapshot]);
    setFuture([]);
    setLastRemoved(null);
    setUndoApplyAvailable(false);
  };

  const undoPlanChange = () => {
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    const current = captureSnapshot();
    setPast((items) => items.slice(0, -1));
    setFuture((items) => [current, ...items].slice(0, MAX_HISTORY));
    applySnapshot(previous);
    setHasExplicitChanges(true);
    setLastRemoved(null);
    setUndoApplyAvailable(false);
    setAutoNotice(null);
    setError(null);
  };

  const redoPlanChange = () => {
    if (future.length === 0) return;
    const next = future[0];
    const current = captureSnapshot();
    setFuture((items) => items.slice(1));
    setPast((items) => [...items.slice(-(MAX_HISTORY - 1)), current]);
    applySnapshot(next);
    setHasExplicitChanges(true);
    setLastRemoved(null);
    setUndoApplyAvailable(false);
    setAutoNotice(null);
    setError(null);
  };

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
    recordHistory();
    setHasExplicitChanges(true);
    setBlocks((current) => ({
      ...current,
      [activeSlotId]: [...(current[activeSlotId] ?? []), block],
    }));
    return true;
  };

  const removeBlock = (blockId: string) => {
    if (!activeBlocks.some((block) => block.id === blockId)) return;
    recordHistory();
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
    if (sourceSlotId === targetSlotId) return;

    recordHistory();
    const next = { ...plan, [targetSlotId]: [...targetWithoutCourse, courseId] };
    if (sourceSlotId) {
      next[sourceSlotId] = (plan[sourceSlotId] ?? []).filter((id) => id !== courseId);
      setCommissionSelections((current) => {
        const updated = { ...current };
        updated[sourceSlotId] = { ...(current[sourceSlotId] ?? {}) };
        delete updated[sourceSlotId][courseId];
        updated[targetSlotId] = { ...(current[targetSlotId] ?? {}) };
        delete updated[targetSlotId][courseId];
        return updated;
      });
    } else {
      setCommissionSelections((current) => {
        const updated = { ...current };
        updated[targetSlotId] = { ...(current[targetSlotId] ?? {}) };
        delete updated[targetSlotId][courseId];
        return updated;
      });
    }
    setHasExplicitChanges(true);
    setPlan(next);
    setError(null);
    setAutoNotice(null);
    setDragCourseId(null);
    // La materia conserva su fijación de cuatrimestre, pero la comisión se pierde al moverse.
    setPinnedCommissions((current) => current.filter((id) => id !== courseId));
  };

  const removeCourse = (courseId: string, slotId: string) => {
    recordHistory();
    setHasExplicitChanges(true);
    setAutoNotice(null);
    setLastRemoved({ courseId, slotId, commissionId: commissionSelections[slotId]?.[courseId] });
    setPlan((current) => ({ ...current, [slotId]: (current[slotId] ?? []).filter((id) => id !== courseId) }));
    setPinnedCourses((current) => current.filter((id) => id !== courseId));
    setPinnedCommissions((current) => current.filter((id) => id !== courseId));
    setCommissionSelections((current) => {
      const updated = { ...current, [slotId]: { ...(current[slotId] ?? {}) } };
      delete updated[slotId][courseId];
      return updated;
    });
    setError(null);
  };

  const undoRemove = () => {
    if (!lastRemoved || plannedIds.has(lastRemoved.courseId)) return;
    undoPlanChange();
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

    // Guardamos el plan anterior como escenario para poder compararlo después.
    if (!scenario && plannedIds.size > 0) {
      setScenario({
        plan: clonePlan(plan),
        commissions: cloneCommissions(commissionSelections),
        manualSlots: [...manualSlots],
        pinnedCourses: [...pinnedCourses],
        pinnedCommissions: [...pinnedCommissions],
        slots: cloneSlots(slots),
        savedAt: Date.now(),
      });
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
    const nextManualSlots = manualSlots.filter((slotId) => (normalized[slotId]?.length ?? 0) === 0);
    const nextPinnedCourses = pinnedCourses.filter((courseId) => {
      return Object.values(normalized).some((ids) => ids.includes(courseId));
    });
    const nextPinnedCommissions = pinnedCommissions.filter((courseId) => {
      return Object.values(nextCommissions).some((rows) => Boolean(rows[courseId]));
    });

    const nextSlots = restorePlannerSlots(slots, {
      plan: normalized,
      commissions: nextCommissions,
      blocks,
      manualSlots: nextManualSlots,
    });
    const firstWithCourses = nextSlots.find((slot) => (normalized[slot.id]?.length ?? 0) > 0)?.id;
    recordHistory();
    setSlots(nextSlots);
    setPlan(normalized);
    setCommissionSelections(nextCommissions);
    setManualSlots(nextManualSlots);
    setPinnedCourses(nextPinnedCourses);
    setPinnedCommissions(nextPinnedCommissions);
    if (firstWithCourses) setActiveSlotId(firstWithCourses);
    setHasExplicitChanges(true);
    setLastRemoved(null);
    setUndoApplyAvailable(true);
    setAutoNotice(null);
    setError(null);
  };

  const undoApplyPlan = () => {
    if (!undoApplyAvailable) return;
    undoPlanChange();
  };

  const selectCommission = (courseId: string, commissionId: string) => {
    recordHistory();
    setHasExplicitChanges(true);
    setError(null);
    if (!commissionId) {
      // Vaciar una comisión con ajuste automático activo pausa el ajuste en este cuatrimestre.
      setManualSlots((current) => current.includes(activeSlotId) ? current : [...current, activeSlotId]);
      setPinnedCommissions((current) => current.filter((id) => id !== courseId));
      priorityRef.current = null;
    } else {
      priorityRef.current = { slotId: activeSlotId, courseId };
    }
    setCommissionSelections((current) => {
      const slotSelections = { ...(current[activeSlotId] ?? {}) };
      if (commissionId) slotSelections[courseId] = commissionId;
      else delete slotSelections[courseId];
      return { ...current, [activeSlotId]: slotSelections };
    });
  };

  const toggleCoursePin = (courseId: string) => {
    if (!plannedIds.has(courseId)) return;
    recordHistory();
    setHasExplicitChanges(true);
    setError(null);
    setPinnedCourses((current) =>
      current.includes(courseId) ? current.filter((id) => id !== courseId) : [...current, courseId],
    );
  };

  const toggleCommissionPin = (courseId: string) => {
    if (pinnedCommissions.includes(courseId)) {
      recordHistory();
      setHasExplicitChanges(true);
      setError(null);
      setAutoNotice(null);
      setPinnedCommissions((current) => current.filter((id) => id !== courseId));
      return;
    }
    const row = activeScheduleRows.find(({ course }) => course.id === courseId);
    const selected = commissionSelections[activeSlotId]?.[courseId];
    if (!selected || !row?.offering?.commissions.some((commission) => commission.id === selected)) return;
    recordHistory();
    setHasExplicitChanges(true);
    setError(null);
    setAutoNotice(null);
    setPinnedCommissions((current) => (current.includes(courseId) ? current : [...current, courseId]));
  };

  const setSlotAuto = (slotId: string, enabled: boolean) => {
    const isManual = manualSlots.includes(slotId);
    if (enabled === !isManual) return;
    recordHistory();
    setManualSlots(enabled
      ? manualSlots.filter((id) => id !== slotId)
      : [...manualSlots, slotId]);
    setHasExplicitChanges(true);
    setError(null);
    if (enabled) setAutoNotice(null);
  };

  const optimizeActiveCommissions = (): "changed" | "same" | "unavailable" => {
    if (
      !activeSlot ||
      !activeSchedulerRows.some((row) => (row.offering?.commissions.length ?? 0) > 0)
    ) {
      return "unavailable";
    }
    const currentForSlot = commissionSelections[activeSlotId] ?? {};
    const result = suggestCommissions({
      rows: activeSchedulerRows,
      blocks: activeBlocks,
      current: currentForSlot,
      forceBest: true,
      pinned: activePinnedMap,
    });
    const merged: Record<string, string> = {};
    let changed = false;
    for (const row of activeSchedulerRows) {
      const nextId = result.selections[row.courseId] ?? currentForSlot[row.courseId];
      if (nextId) merged[row.courseId] = nextId;
      if (nextId !== currentForSlot[row.courseId]) changed = true;
    }
    if (!changed) {
      setAutoNotice(null);
      return "same";
    }
    recordHistory();
    setCommissionSelections((current) => ({ ...current, [activeSlotId]: merged }));
    setHasExplicitChanges(true);
    setError(null);
    setAutoNotice({
      slotId: activeSlotId,
      courseIds: activeSchedulerRows
        .filter((row) => merged[row.courseId] !== currentForSlot[row.courseId])
        .map((row) => row.courseId),
    });
    return "changed";
  };

  const getActiveCommissionCombinations = useCallback((limit?: number): CommissionCombinationsResult => {
    if (!activeSlot) return { combinations: [], truncated: false };
    return listCommissionCombinations({
      rows: activeSchedulerRows,
      blocks: activeBlocks,
      current: commissionSelections[activeSlotId] ?? {},
      pinned: activePinnedMap,
    }, limit);
  }, [activeBlocks, activePinnedMap, activeSlot, activeSlotId, activeSchedulerRows, commissionSelections]);

  const applyCommissionCombination = (selectionsForSlot: Record<string, string>) => {
    if (!activeSlot) return;
    const currentForSlot = commissionSelections[activeSlotId] ?? {};
    const merged: Record<string, string> = { ...currentForSlot };
    let changed = false;
    for (const row of activeSchedulerRows) {
      const nextId = selectionsForSlot[row.courseId];
      if (!nextId) continue;
      const valid = row.offering?.commissions.some((commission) => commission.id === nextId) ?? false;
      if (!valid || merged[row.courseId] === nextId) continue;
      merged[row.courseId] = nextId;
      changed = true;
    }
    if (!changed) return;
    recordHistory();
    setCommissionSelections((current) => ({ ...current, [activeSlotId]: merged }));
    setHasExplicitChanges(true);
    setAutoNotice(null);
    setError(null);
  };

  const applyCoordinatedCommissions = (
    selectionsForSlot: Record<string, string>,
    pinCourseIds?: string[],
  ) => {
    if (!activeSlot) return { changed: 0, pinned: 0 };
    const currentForSlot = commissionSelections[activeSlotId] ?? {};
    const merged: Record<string, string> = { ...currentForSlot };
    const pinSet = new Set(pinCourseIds ?? Object.keys(selectionsForSlot));
    const validSelections: Record<string, string> = {};
    const toPin: string[] = [];
    for (const row of activeScheduleRows) {
      const nextId = selectionsForSlot[row.course.id];
      if (!nextId) continue;
      const valid = row.offering?.commissions.some((commission) => commission.id === nextId) ?? false;
      if (!valid) continue;
      validSelections[row.course.id] = nextId;
      if (pinSet.has(row.course.id)) toPin.push(row.course.id);
      merged[row.course.id] = nextId;
    }
    const changed = Object.entries(validSelections).filter(
      ([courseId, nextId]) => currentForSlot[courseId] !== nextId,
    ).length;
    const newPins = toPin.filter((id) => !pinnedCommissions.includes(id));
    if (changed === 0 && newPins.length === 0) return { changed: 0, pinned: 0 };
    recordHistory();
    setCommissionSelections((current) => ({ ...current, [activeSlotId]: merged }));
    setPinnedCommissions((current) => {
      const next = new Set(current);
      for (const id of toPin) next.add(id);
      return [...next];
    });
    setHasExplicitChanges(true);
    setAutoNotice(null);
    setError(null);
    priorityRef.current = null;
    return { changed, pinned: toPin.length };
  };

  const saveScenario = () => {
    setScenario({
      plan: clonePlan(plan),
      commissions: cloneCommissions(commissionSelections),
      manualSlots: [...manualSlots],
      pinnedCourses: [...pinnedCourses],
      pinnedCommissions: [...pinnedCommissions],
      slots: cloneSlots(slots),
      savedAt: Date.now(),
    });
  };

  const restoreScenario = () => {
    if (!scenario) return;
    recordHistory();
    const restoredSlots = cloneSlots(scenario.slots);
    setSlots(restoredSlots);
    setPlan(clonePlan(scenario.plan));
    setCommissionSelections(cloneCommissions(scenario.commissions));
    setManualSlots([...scenario.manualSlots]);
    setPinnedCourses([...scenario.pinnedCourses]);
    setPinnedCommissions([...scenario.pinnedCommissions]);
    if (restoredSlots.some((slot) => slot.id === activeSlotId)) {
      // Conservamos el cuatrimestre activo.
    } else if (restoredSlots[0]) {
      setActiveSlotId(restoredSlots[0].id);
    }
    setHasExplicitChanges(true);
    setLastRemoved(null);
    setUndoApplyAvailable(false);
    setAutoNotice(null);
    setError(null);
  };

  const clearScenario = () => setScenario(null);

  const selectSlot = (slotId: string) => {
    if (storageReadable) setHasExplicitChanges(true);
    setActiveSlotId(slotId);
    setError(null);
  };

  const retrySchedules = () => setScheduleRequest((current) => current + 1);

  const value: PlannerContextValue = {
    materias, progreso, courseMap, slots, currentSlotId, hydrated, activeSlotId, activeSlot,
    activeCourses, activeScheduleRows, activeEvents, activeBlocks, blocks, selectedScheduleCount, selectedReferenceCount,
    activeCredits, creditsBySlot, totals, plannedIds, eligibility, plan, commissionSelections, offerings,
    canUndoApplyPlan: undoApplyAvailable,
    scheduleLoading, scheduleError, storageError, error, lastRemoved,
    activeAutoEnabled,
    activeSuggestedCommissions: activeSuggestion.selections,
    activeCommissionAnnotations,
    autoNotice,
    setSlotAuto,
    optimizeActiveCommissions,
    getActiveCommissionCombinations,
    applyCommissionCombination,
    applyCoordinatedCommissions,
    dismissAutoNotice: () => setAutoNotice(null),
    pinnedCourses,
    pinnedCommissions,
    toggleCoursePin,
    toggleCommissionPin,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    undoPlanChange,
    redoPlanChange,
    scenario,
    saveScenario,
    restoreScenario,
    clearScenario,
    dragCourseId,
    setDragCourseId,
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
