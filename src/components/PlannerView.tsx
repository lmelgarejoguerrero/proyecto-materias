"use client";

import { useEffect, useMemo, useState, type DragEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock3,
  ExternalLink,
  GitCompareArrows,
  GripVertical,
  Info,
  Pin,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Star,
  Trash2,
  Undo2,
  X,
} from "lucide-react";

import { AddCourseModal } from "@/components/AddCourseModal";
import { AutoCommissionNotice, CommissionAutoToggle } from "@/components/CommissionAutoControl";
import { CommissionCombinations } from "@/components/CommissionCombinations";
import { FriendsCoordinator } from "@/components/FriendsModal";
import { CourseCommissionField } from "@/components/CourseCommissionField";
import { Modal } from "@/components/Modal";
import { IDEAL_CREDITS, MAX_CREDITS, usePlanner } from "@/components/PlannerProvider";
import { PlannerTerms } from "@/components/PlannerTerms";
import { MINOR_LABELS, MINOR_OPTIONS } from "@/data/minorsMetadata";
import { useForoReviews } from "@/hooks/useForoReviews";
import { comparePlanScenarios, previewCourseMove, type PlanMoveImpact } from "@/lib/plannerAnalysis";
import { armarPlanesSugeridos, type PlanSugeridoAlternativa, type PlanSugeridoResult } from "@/lib/planSuggestion";
import { foroItbaCourseUrl } from "@/lib/scheduleUtils";
import { formatReviewScore } from "@/lib/reviewFormat";
import type { MinorTag } from "@/types/plan";

interface PlannerViewProps {
  onOpenCourse: (materiaId: string) => void;
  onOpenSchedule: () => void;
}

interface PlanFeedback {
  tone: "success" | "info" | "warning" | "error";
  title: string;
  lines: string[];
  result?: PlanSugeridoResult;
}

interface MoveFeedback {
  tone: "info" | "warning";
  message: string;
}

const MINOR_STORAGE_KEY = "malla-curricular:minors:v1";
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600";

export function PlannerView({ onOpenCourse, onOpenSchedule }: PlannerViewProps) {
  const {
    materias, progreso, courseMap, slots, currentSlotId, activeSlotId, activeSlot, activeCourses,
    activeScheduleRows, selectedScheduleCount, activeCredits, totals, plannedIds, eligibility, hydrated,
    plan, offerings, canUndoApplyPlan, canUndo, canRedo, scenario, dragCourseId, scheduleLoading,
    scheduleError, storageError, error, lastRemoved, moveCourse, removeCourse, undoRemove, applyPlan,
    undoApplyPlan, retrySchedules, setError, undoPlanChange, redoPlanChange, saveScenario,
    restoreScenario, clearScenario, setDragCourseId, pinnedCourses, toggleCoursePin,
  } = usePlanner();
  const [addOpen, setAddOpen] = useState(false);
  const [selectedMinor, setSelectedMinor] = useState<MinorTag | null>(null);
  const [pendingPlans, setPendingPlans] = useState<PlanSugeridoAlternativa[] | null>(null);
  const [selectedPlanKey, setSelectedPlanKey] = useState("");
  const [planFeedback, setPlanFeedback] = useState<PlanFeedback | null>(null);
  const [pendingMove, setPendingMove] = useState<{ courseId: string; impact: PlanMoveImpact } | null>(null);
  const [moveFeedback, setMoveFeedback] = useState<MoveFeedback | null>(null);
  const [scenarioOpen, setScenarioOpen] = useState(false);
  const { courses: foroReviews } = useForoReviews(activeCourses.map((course) => course.id));
  const pendingSuggestion = pendingPlans?.find((plan) => plan.key === selectedPlanKey) ?? pendingPlans?.[0] ?? null;

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const raw = window.localStorage.getItem(MINOR_STORAGE_KEY);
        if (!raw) return;
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) return;
        const found = parsed.find(
          (item): item is MinorTag =>
            typeof item === "string" && (MINOR_OPTIONS as readonly string[]).includes(item),
        );
        setSelectedMinor(found ?? null);
      } catch {
        // Si no se puede leer el minor, se sugiere el plan general de Gestión y Tecnología.
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const describeUnscheduled = (result: PlanSugeridoResult) =>
    result.unscheduled.map((item) => {
      const course = courseMap.get(item.courseId);
      return `${course ? `${course.nombre} (${course.id})` : item.courseId}: ${item.reason}`;
    });

  const regularCount = Object.values(progreso).filter((status) => status === "regular").length;

  const scheduleNote = scheduleError
    ? "No pudimos leer la oferta publicada; ubicamos las materias sólo por correlativas y créditos."
    : null;

  const buildSuggestions = () => {
    const pinned: Record<string, string> = {};
    for (const slot of slots) {
      for (const courseId of plan[slot.id] ?? []) {
        if (pinnedCourses.includes(courseId)) pinned[courseId] = slot.id;
      }
    }
    return armarPlanesSugeridos({
      materias,
      progreso,
      slots,
      startSlotId: currentSlotId,
      minor: selectedMinor,
      offerings,
      idealCredits: IDEAL_CREDITS,
      maxCredits: MAX_CREDITS,
      pinned,
    });
  };

  const handleSuggest = () => {
    const plans = buildSuggestions();
    const suggestion = plans[0];
    if (!suggestion || suggestion.scheduledCount === 0) {
      if (!suggestion || (suggestion.unscheduled.length === 0 && suggestion.warnings.length === 0)) {
        setPlanFeedback({
          tone: "info",
          title: "No quedan materias pendientes",
          lines: ["Tu plan ya cubre los requisitos del título."],
        });
      } else {
        setPlanFeedback({
          tone: "error",
          title: "No se pudo armar un plan",
          lines: [
            ...suggestion.warnings,
            ...describeUnscheduled(suggestion),
            ...(scheduleNote ? [scheduleNote] : []),
          ],
        });
      }
      return;
    }
    setPendingPlans(plans);
    setSelectedPlanKey(suggestion.key);
  };

  const applySuggestion = (suggestion: PlanSugeridoResult) => {
    const savedPreviousAsScenario = !scenario && plannedIds.size > 0;
    const keptPinnedCount = pinnedCourses.filter((id) => suggestion.scheduledIds.includes(id)).length;
    applyPlan(suggestion.plan);
    setPendingPlans(null);
    setMoveFeedback(null);
    const lines: string[] = [
      suggestion.minor
        ? `Minor: ${MINOR_LABELS[suggestion.minor]}.`
        : "Sin minor elegido: cubrimos los mínimos de Gestión y Tecnología.",
      ...(keptPinnedCount > 0
        ? [`${keptPinnedCount} ${keptPinnedCount === 1 ? "materia fijada se mantuvo" : "materias fijadas se mantuvieron"} en su cuatrimestre.`]
        : []),
      ...(regularCount > 0
        ? [regularCount === 1
          ? "La materia regular no se planifica: ya tenés la cursada aprobada."
          : `Las ${regularCount} materias regulares no se planifican: ya tenés la cursada aprobada.`]
        : []),
      ...(suggestion.publishedTerms.length > 0
        ? [`Se respetó la oferta publicada de ${suggestion.publishedTerms.join(", ")}.`]
        : []),
      "El ajuste automático asigna las comisiones según tus bloqueos, cruces y traslados; respeta las comisiones fijadas y podés pausarlo o cambiarlas a mano.",
      ...(savedPreviousAsScenario
        ? ["Guardamos tu plan anterior como escenario para que puedas compararlo."]
        : []),
      ...suggestion.warnings,
      ...(suggestion.unscheduled.length > 0
        ? [`${suggestion.unscheduled.length} ${suggestion.unscheduled.length === 1 ? "materia quedó" : "materias quedaron"} sin ubicar.`]
        : []),
      ...(scheduleNote ? [scheduleNote] : []),
    ];
    setPlanFeedback({
      tone: suggestion.warnings.length > 0 || suggestion.unscheduled.length > 0 ? "warning" : "success",
      title: "Plan sugerido listo",
      lines,
      result: suggestion,
    });
  };

  const handleUndoPlan = () => {
    undoApplyPlan();
    setMoveFeedback(null);
    setPlanFeedback({
      tone: "info",
      title: "Plan anterior restaurado",
      lines: ["Volviste a la planificación que tenías antes del plan sugerido."],
    });
  };

  const courseName = (courseId: string) => courseMap.get(courseId)?.nombre ?? courseId;
  const slotShortLabel = (slotId: string) => slots.find((slot) => slot.id === slotId)?.shortLabel ?? slotId;
  const slotLabel = (slotId: string) => slots.find((slot) => slot.id === slotId)?.label ?? slotId;

  const commitMove = (impact: PlanMoveImpact) => {
    const course = courseMap.get(impact.courseId);
    const target = slots.find((slot) => slot.id === impact.targetSlotId);
    moveCourse(impact.courseId, impact.targetSlotId);
    const parts: string[] = [`Movimos ${course?.nombre ?? impact.courseId} a ${target?.label ?? impact.targetSlotId}.`];
    if (impact.after && !impact.after.ready) {
      const missing = impact.after.missingPrerequisites.map((id) => courseName(id));
      if (missing.length > 0) parts.push(`Queda con correlativas pendientes: ${missing.join(", ")}.`);
      if (impact.after.missingCredits > 0) parts.push(`Necesita ${impact.after.missingCredits} créditos aprobados más.`);
    }
    if (impact.newlyBlocked.length > 0) {
      parts.push(`Afecta los requisitos de ${impact.newlyBlocked.map((item) => courseName(item.courseId)).join(", ")}.`);
    }
    if (impact.unlocked.length > 0) {
      parts.push(`Desbloquea ${impact.unlocked.map((id) => courseName(id)).join(", ")}.`);
    }
    setMoveFeedback({ tone: impact.hasIssues ? "warning" : "info", message: parts.join(" ") });
    setPendingMove(null);
  };

  const requestMoveCourse = (courseId: string, targetSlotId: string) => {
    const source = slots.find((slot) => (plan[slot.id] ?? []).includes(courseId));
    if (source?.id === targetSlotId) return;
    const impact = previewCourseMove({
      materias,
      progreso,
      plan,
      orderedSlotIds: slots.map((slot) => slot.id),
      courseId,
      targetSlotId,
      maxCredits: MAX_CREDITS,
    });
    if (impact.creditsExceeded) {
      setError(`${courseName(courseId)} dejaría ese cuatrimestre en ${impact.targetCredits} créditos. El máximo es ${MAX_CREDITS}.`);
      return;
    }
    if (impact.hasIssues) {
      setPendingMove({ courseId, impact });
      return;
    }
    commitMove(impact);
  };

  const handleDragStart = (event: DragEvent<HTMLElement>, courseId: string) => {
    const target = event.target as HTMLElement;
    if (target.closest("button, select, a, input, textarea")) {
      event.preventDefault();
      return;
    }
    setDragCourseId(courseId);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-materia", courseId);
    event.dataTransfer.setData("text/plain", courseId);
  };

  const handleScenarioClick = () => {
    if (scenario) {
      setScenarioOpen(true);
      return;
    }
    if (plannedIds.size === 0) return;
    saveScenario();
    setScenarioOpen(true);
    setMoveFeedback({
      tone: "info",
      message: "Guardamos tu plan actual como escenario. Hacé cambios o armá un plan sugerido y tocá “Comparar escenario” para ver las diferencias.",
    });
  };

  const scenarioComparison = useMemo(
    () => scenario
      ? comparePlanScenarios({ materias, progreso, slots, leftPlan: scenario.plan, rightPlan: plan })
      : null,
    [materias, plan, progreso, scenario, slots],
  );

  const handleRestoreScenario = () => {
    restoreScenario();
    setScenarioOpen(false);
    setMoveFeedback({
      tone: "info",
      message: "Restauramos el escenario guardado. Podés deshacerlo con Deshacer.",
    });
  };

  const handleDiscardScenario = () => {
    clearScenario();
    setScenarioOpen(false);
  };

  const toneStyles: Record<PlanFeedback["tone"], string> = {
    success: "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-100",
    info: "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200",
    warning: "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100",
    error: "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-100",
  };
  const suggestionBusy = !hydrated || scheduleLoading;
  const suggestionBlockedReason = !hydrated
    ? "Cargando tu planificación…"
    : scheduleLoading
      ? "Cargando la oferta de horarios…"
      : undefined;

  return (
    <div className="space-y-5">
      {storageError ? <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">{storageError}</p> : null}
      {lastRemoved && !plannedIds.has(lastRemoved.courseId) ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-xs text-blue-800">
          <span>Quitaste {courseMap.get(lastRemoved.courseId)?.nombre} del plan.</span>
          <button type="button" onClick={undoRemove} className="inline-flex min-h-9 items-center gap-1.5 font-bold"><RotateCcw className="size-3.5" /> Deshacer</button>
        </div>
      ) : null}
      {moveFeedback ? (
        <div
          role="status"
          aria-live="polite"
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2 text-xs ${
            moveFeedback.tone === "warning"
              ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800"
              : "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800"
          }`}
        >
          <span className="min-w-0 flex-1">{moveFeedback.message}</span>
          <div className="flex shrink-0 items-center gap-1">
            {canUndo ? (
              <button
                type="button"
                onClick={() => { undoPlanChange(); setMoveFeedback(null); }}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 font-bold hover:bg-white/60 ${FOCUS}`}
              >
                <Undo2 className="size-3.5" aria-hidden="true" /> Deshacer
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setMoveFeedback(null)}
              aria-label="Cerrar aviso de movimiento"
              className={`grid size-8 place-items-center rounded-lg hover:bg-white/60 ${FOCUS}`}
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}
      <PlannerTerms onDropCourse={requestMoveCourse} />
      <AutoCommissionNotice />

      {planFeedback ? (
        <div
          role={planFeedback.tone === "error" ? "alert" : "status"}
          className={`rounded-xl border px-4 py-3 text-xs leading-5 ${toneStyles[planFeedback.tone]}`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-sm font-semibold">
                {planFeedback.tone === "success" ? <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" /> : null}
                {planFeedback.tone === "warning" || planFeedback.tone === "error" ? <AlertCircle className="size-4 shrink-0" aria-hidden="true" /> : null}
                {planFeedback.tone === "info" ? <Info className="size-4 shrink-0" aria-hidden="true" /> : null}
                {planFeedback.title}
              </p>
              {planFeedback.result ? (
                <p className="mt-1 font-medium">
                  {planFeedback.result.scheduledCount} {planFeedback.result.scheduledCount === 1 ? "materia" : "materias"} en {planFeedback.result.termCount} {planFeedback.result.termCount === 1 ? "cuatrimestre" : "cuatrimestres"} · {planFeedback.result.scheduledCredits} créditos
                </p>
              ) : null}
              {planFeedback.lines.length > 0 ? (
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {planFeedback.lines.map((line, index) => <li key={`${index}-${line}`}>{line}</li>)}
                </ul>
              ) : null}
              {planFeedback.result && planFeedback.result.unscheduled.length > 0 ? (
                <details className="mt-2">
                  <summary className="cursor-pointer font-semibold underline-offset-2 hover:underline">
                    Ver {planFeedback.result.unscheduled.length} {planFeedback.result.unscheduled.length === 1 ? "materia sin ubicar" : "materias sin ubicar"}
                  </summary>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {describeUnscheduled(planFeedback.result).map((line, index) => <li key={`${index}-${line}`}>{line}</li>)}
                  </ul>
                </details>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {canUndoApplyPlan ? (
                <button
                  type="button"
                  onClick={handleUndoPlan}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-current/25 bg-white/70 px-2.5 text-xs font-bold transition hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:bg-slate-900/60 dark:hover:bg-slate-900"
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" /> Deshacer
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setPlanFeedback(null)}
                aria-label="Cerrar resumen del plan sugerido"
                className="grid size-9 place-items-center rounded-lg transition hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:hover:bg-white/10"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <section className="min-w-0 overflow-hidden rounded-[14px] border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="min-w-0">
            <h2 className="font-[family-name:var(--font-display)] text-xl font-bold tracking-[-0.02em] text-slate-950">{activeSlot?.label}</h2>
            <p className="mt-1 text-xs text-slate-500">{activeCourses.length} {activeCourses.length === 1 ? "materia" : "materias"} · {activeCredits} de {MAX_CREDITS} cr</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSuggest}
              disabled={suggestionBusy}
              title={suggestionBlockedReason}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 text-xs font-semibold text-blue-800 transition hover:border-blue-400 hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:border-slate-200 disabled:opacity-50 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-100 dark:hover:border-blue-600 dark:hover:bg-blue-950"
            >
              <Sparkles className="size-4" aria-hidden="true" /> Armar plan sugerido
            </button>
            <button
              type="button"
              onClick={onOpenSchedule}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:border-slate-400 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <Clock3 className="size-4" aria-hidden="true" /> Ver horario
              {activeCourses.length > 0 ? (
                <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                  {selectedScheduleCount}/{activeCourses.length}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              onClick={handleScenarioClick}
              disabled={!hydrated || (!scenario && plannedIds.size === 0)}
              title={!scenario && plannedIds.size === 0 ? "Agregá materias para guardar un escenario" : scenario ? "Comparar el escenario guardado con tu plan actual" : "Guardar tu plan actual para compararlo después"}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:border-slate-400 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <GitCompareArrows className="size-4" aria-hidden="true" />
              {scenario ? "Comparar escenario" : "Guardar escenario"}
            </button>
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              disabled={!hydrated}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-700 px-3.5 text-xs font-semibold text-white transition hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus className="size-4" aria-hidden="true" /> Agregar materia
            </button>
          </div>
        </div>

        {activeCourses.length > 0 ? (
          <div className="flex flex-col gap-2 border-b border-slate-200 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="flex flex-wrap items-center gap-2">
              <CommissionAutoToggle />
              <CommissionCombinations />
              <FriendsCoordinator />
            </div>
            <p className="text-[11px] leading-5 text-slate-500">
              Recalculamos comisiones al agregar o quitar bloqueos, materias u horarios nuevos.
            </p>
          </div>
        ) : null}

        {activeCredits > IDEAL_CREDITS ? <p className="mx-4 mt-4 rounded-xl bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800 sm:mx-5">Carga alta: superaste la referencia de {IDEAL_CREDITS} créditos. Revisá cuántas horas podés dedicarle a este cuatrimestre.</p> : null}

        <div className="p-4 sm:p-5">
          {scheduleError ? (
            <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
              <span>No pudimos cargar los horarios. {scheduleError}</span>
              <button
                type="button"
                onClick={retrySchedules}
                disabled={scheduleLoading}
                className="inline-flex min-h-9 items-center gap-1.5 font-bold disabled:opacity-50"
              >
                <RefreshCw className="size-3.5" aria-hidden="true" /> Reintentar
              </button>
            </div>
          ) : null}
          {error && !addOpen ? <p className="mb-3 rounded-xl bg-rose-50 p-3 text-xs leading-5 text-rose-700" role="alert">{error}</p> : null}
          {activeCourses.length > 1 ? (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-slate-500">
                <span className="sm:hidden">Usá “Mover a” para cambiar una materia de cuatrimestre.</span>
                <span className="hidden sm:inline">Arrastrá una materia hasta un cuatrimestre de arriba o usá “Mover a” para cambiarla de cuatrimestre.</span>
              </p>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={undoPlanChange}
                  disabled={!canUndo}
                  aria-label="Deshacer cambio en el plan"
                  title="Deshacer"
                  className={`grid size-10 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 sm:size-8 transition hover:border-slate-400 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`}
                >
                  <Undo2 className="size-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={redoPlanChange}
                  disabled={!canRedo}
                  aria-label="Rehacer cambio en el plan"
                  title="Rehacer"
                  className={`grid size-10 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 sm:size-8 transition hover:border-slate-400 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`}
                >
                  <Redo2 className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : null}

          {activeCourses.length > 0 ? (
            <div className="grid gap-3 xl:grid-cols-2">
              {activeScheduleRows.map(({ course, offering, isReference }) => {
                const readiness = eligibility[course.id];
                const reviewSummary = foroReviews[course.id]?.summary;
                const pinned = pinnedCourses.includes(course.id);
                return (
                  <article
                    key={`${activeSlotId}-${course.id}`}
                    draggable={hydrated}
                    onDragStart={(event) => handleDragStart(event, course.id)}
                    onDragEnd={() => setDragCourseId(null)}
                    data-dragging={dragCourseId === course.id ? "true" : undefined}
                    data-testid={`planned-${course.id}`}
                    className={`flex min-w-0 flex-col rounded-xl border border-slate-200 bg-slate-50 p-3 transition ${dragCourseId === course.id ? "opacity-60 ring-2 ring-blue-400" : ""}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="hidden cursor-grab items-center text-slate-400 sm:inline-flex"
                            title="Arrastrá la materia a otro cuatrimestre"
                            aria-hidden="true"
                          >
                            <GripVertical className="size-3.5" />
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-slate-500">{course.id}</span>
                          <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 shadow-sm">{course.creditos} cr</span>
                          {pinned ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-700">
                              <Pin className="size-2.5 fill-current" aria-hidden="true" /> Fija
                            </span>
                          ) : null}
                          {!readiness?.ready ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800">Revisar requisitos</span> : null}
                          {course.estadoOferta === "inactiva" ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800">Oferta inactiva</span> : null}
                        </div>
                        <h3 className="mt-1 text-sm font-semibold leading-snug text-slate-950">{course.nombre}</h3>
                        {!readiness?.ready ? <p className="mt-1 text-[11px] leading-5 text-amber-800">{readiness?.missingPrerequisites.length ? `Faltan: ${readiness.missingPrerequisites.map((id) => courseMap.get(id)?.nombre ?? id).join(", ")}. ` : ""}{readiness?.missingCredits ? `Necesitás ${readiness.missingCredits} créditos aprobados más.` : ""}</p> : null}
                        {reviewSummary && reviewSummary.count > 0 ? (
                          <button
                            type="button"
                            onClick={() => onOpenCourse(course.id)}
                            title="Ver reseñas de Foro ITBA"
                            className="mt-1 flex flex-wrap items-center gap-x-1 text-[11px] text-slate-500 transition hover:text-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                          >
                            <Star className="size-3 shrink-0 fill-amber-400 text-amber-500" aria-hidden="true" />
                            <span className="font-semibold">ForoITBA</span>
                            {reviewSummary.difficulty !== null ? (
                              <span className="whitespace-nowrap">· <span className="hidden sm:inline">Dificultad </span>{formatReviewScore(reviewSummary.difficulty)}/5</span>
                            ) : null}
                            <span className="whitespace-nowrap">· {reviewSummary.count} reseña{reviewSummary.count === 1 ? "" : "s"}</span>
                          </button>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <button
                          type="button"
                          onClick={() => toggleCoursePin(course.id)}
                          aria-pressed={pinned}
                          aria-label={pinned ? `Liberar ${course.nombre}` : `Fijar ${course.nombre} en este cuatrimestre`}
                          title={pinned
                            ? "La materia está fijada en este cuatrimestre. Tocá para liberarla."
                            : "Fijala en este cuatrimestre para que el plan sugerido no la mueva."}
                          className={`grid size-10 place-items-center rounded-lg border transition sm:size-8 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                            pinned
                              ? "border-blue-300 bg-blue-50 text-blue-700 hover:border-blue-400"
                              : "border-slate-200 bg-white text-slate-500 hover:border-slate-400 hover:text-slate-950"
                          }`}
                        >
                          <Pin className={`size-3.5 ${pinned ? "fill-current" : ""}`} aria-hidden="true" />
                        </button>
                        <a
                          href={foroItbaCourseUrl(course.id, course.nombre)}
                          target="_blank"
                          rel="noreferrer"
                          className="grid size-10 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 sm:size-8 transition hover:border-slate-400 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                          aria-label={`Ver reseñas de ${course.nombre} en Foro ITBA`}
                          title="Abrir reseñas en Foro ITBA"
                        >
                          <ExternalLink className="size-3.5" aria-hidden="true" />
                        </a>
                        <button
                          type="button"
                          onClick={() => onOpenCourse(course.id)}
                          className="grid size-10 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 sm:size-8 transition hover:border-slate-400 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                          aria-label={`Ver detalle de ${course.nombre}`}
                          title="Ver detalle y reseñas"
                        >
                          <Info className="size-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeCourse(course.id, activeSlotId)}
                          className="grid size-10 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 sm:size-8 transition hover:border-rose-300 hover:text-rose-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                          aria-label={`Quitar ${course.nombre} de ${activeSlot?.label}`}
                          title="Quitar del cuatrimestre"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      <CourseCommissionField
                        course={course}
                        offering={offering}
                        isReference={isReference}
                        loading={scheduleLoading}
                      />
                      <label className="block min-w-0 self-start">
                        <span className="sr-only">Mover {course.nombre} a otro cuatrimestre</span>
                        <select
                          value={activeSlotId}
                          onChange={(event) => requestMoveCourse(course.id, event.target.value)}
                          className="h-10 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 outline-none focus:border-blue-500"
                        >
                          <option value={activeSlotId} disabled>En {activeSlot?.shortLabel}</option>
                          {slots.filter((target) => target.id !== activeSlotId).map((target) => (
                            <option key={target.id} value={target.id}>Mover a {target.shortLabel}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="grid min-h-[16rem] place-items-center rounded-xl border border-dashed border-slate-300 px-6 text-center">
              <div>
                <p className="text-sm font-semibold text-slate-800">Cuatrimestre vacío</p>
                <p className="mt-1 text-xs text-slate-500">Agregá materias y elegí la comisión, o armá un plan completo según tus correlativas.</p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAddOpen(true)}
                    disabled={!hydrated}
                    className="inline-flex min-h-10 items-center gap-2 rounded-[10px] bg-blue-700 px-4 text-xs font-semibold text-white transition hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Plus className="size-4" aria-hidden="true" /> Agregar materia
                  </button>
                  <button
                    type="button"
                    onClick={handleSuggest}
                    disabled={suggestionBusy}
                    title={suggestionBlockedReason}
                    className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-blue-200 bg-blue-50 px-4 text-xs font-semibold text-blue-800 transition hover:border-blue-400 hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:border-slate-200 disabled:opacity-50 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-100 dark:hover:border-blue-600 dark:hover:bg-blue-950"
                  >
                    <Sparkles className="size-4" aria-hidden="true" /> Armar plan sugerido
                  </button>
                </div>
              </div>
            </div>
          )}
          {activeCourses.length === 1 ? (
            <div className="mt-3 flex justify-end gap-1">
              <button
                type="button"
                onClick={undoPlanChange}
                disabled={!canUndo}
                aria-label="Deshacer cambio en el plan"
                title="Deshacer"
                className={`grid size-10 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 sm:size-8 transition hover:border-slate-400 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`}
              >
                <Undo2 className="size-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={redoPlanChange}
                disabled={!canRedo}
                aria-label="Rehacer cambio en el plan"
                title="Rehacer"
                className={`grid size-10 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 sm:size-8 transition hover:border-slate-400 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`}
              >
                <Redo2 className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-slate-200 px-1 pt-4 text-[11px] leading-5 text-slate-500">
        <p>
          <strong className="font-semibold text-slate-700">{totals.subjects}</strong> materias planificadas
          <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
          <strong className="font-semibold text-slate-700">{totals.credits}</strong> créditos
          <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
          <strong className="font-semibold text-slate-700">{totals.terms}</strong> {totals.terms === 1 ? "cuatrimestre" : "cuatrimestres"}
        </p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-medium">
          {canUndoApplyPlan && !planFeedback ? (
            <button
              type="button"
              onClick={handleUndoPlan}
              className="inline-flex items-center gap-1 text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <RotateCcw className="size-3" aria-hidden="true" /> Deshacer plan sugerido
            </button>
          ) : null}
          <a href="https://ceitba.org.ar/scheduler/LN?plan=L20" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-700 hover:underline">
            Horarios CEITBA <ExternalLink className="size-3" aria-hidden="true" />
          </a>
          <a href="https://foro-itba.vercel.app/carreras/licenciatura-en-negocios" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-700 hover:underline">
            Reseñas Foro ITBA <ExternalLink className="size-3" aria-hidden="true" />
          </a>
        </div>
      </div>

      <AddCourseModal open={addOpen} onClose={() => setAddOpen(false)} />

      <Modal
        open={pendingMove !== null}
        onClose={() => setPendingMove(null)}
        labelledBy="move-impact-title"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl p-6"
      >
        {pendingMove ? (() => {
          const { impact } = pendingMove;
          const course = courseMap.get(pendingMove.courseId);
          const fromLabel = impact.fromSlotId ? slotLabel(impact.fromSlotId) : "Sin cuatrimestre";
          const target = slots.find((slot) => slot.id === impact.targetSlotId);
          return (
            <>
              <span className="mb-4 grid size-12 place-items-center rounded-2xl bg-amber-50 text-amber-800">
                <AlertTriangle className="size-5" aria-hidden="true" />
              </span>
              <h2 id="move-impact-title" className="text-xl font-semibold tracking-tight">Mover con requisitos pendientes</h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                Vas a mover <strong className="font-semibold text-slate-900">{course?.nombre ?? impact.courseId}</strong> de {fromLabel} a <strong className="font-semibold text-slate-900">{target?.label ?? impact.targetSlotId}</strong>.
              </p>
              {impact.after && !impact.after.ready ? (
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                  <p className="font-semibold">La materia no cumple sus requisitos en ese cuatrimestre:</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {impact.after.missingPrerequisites.map((id) => (
                      <li key={id}>Falta la correlativa {courseName(id)}.</li>
                    ))}
                    {impact.after.missingCredits > 0 ? (
                      <li>Necesita {impact.after.missingCredits} créditos aprobados más.</li>
                    ) : null}
                  </ul>
                </div>
              ) : null}
              {impact.newlyBlocked.length > 0 ? (
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                  <p className="font-semibold">Estas materias del plan dejan de cumplir requisitos:</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {impact.newlyBlocked.map((item) => (
                      <li key={item.courseId}>
                        {courseName(item.courseId)}
                        {item.missingPrerequisites.length > 0
                          ? `: faltan ${item.missingPrerequisites.map((id) => courseName(id)).join(", ")}`
                          : item.missingCredits > 0
                            ? `: necesita ${item.missingCredits} créditos aprobados más`
                            : ""}
                        .
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {impact.unlocked.length > 0 ? (
                <p className="mt-2 text-xs leading-5 text-emerald-700">
                  También desbloquea {impact.unlocked.map((id) => courseName(id)).join(", ")}.
                </p>
              ) : null}
              <p className="mt-3 text-xs leading-5 text-slate-500">
                {impact.targetCredits} de {MAX_CREDITS} créditos en {target?.shortLabel}. Podés deshacer el cambio después.
              </p>
              <div className="mt-6 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  autoFocus
                  onClick={() => setPendingMove(null)}
                  className="min-h-11 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-600 transition hover:border-slate-400 hover:text-slate-950 dark:border-slate-700 dark:text-slate-300 dark:hover:border-slate-500 dark:hover:text-white"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => commitMove(impact)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white transition hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                >
                  <ArrowRight className="size-4" aria-hidden="true" /> Mover igual
                </button>
              </div>
            </>
          );
        })() : null}
      </Modal>

      <Modal
        open={pendingPlans !== null}
        onClose={() => setPendingPlans(null)}
        labelledBy="suggested-plan-title"
        className="m-auto w-[calc(100%-2rem)] max-w-3xl rounded-3xl p-0"
      >
        {pendingPlans && pendingSuggestion ? (
          <div className="flex max-h-[88dvh] flex-col">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-5 dark:border-slate-800">
              <div className="min-w-0">
                <span className="mb-3 grid size-11 place-items-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-200">
                  <Sparkles className="size-5" aria-hidden="true" />
                </span>
                <h2 id="suggested-plan-title" className="text-xl font-bold tracking-tight">Elegí tu plan sugerido</h2>
                <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
                  {pendingPlans.length} {pendingPlans.length === 1 ? "alternativa disponible" : "alternativas disponibles"} con correlativas, oferta, créditos y horarios compatibles.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingPlans(null)}
                aria-label="Cerrar planes sugeridos"
                className={`grid size-9 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-slate-400 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 ${FOCUS}`}
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-5">
              <div role="radiogroup" aria-label="Planes sugeridos" className="space-y-3">
                {pendingPlans.map((planOption, index) => {
                  const selected = planOption.key === selectedPlanKey;
                  const hasIssues = planOption.warnings.length > 0 || planOption.unscheduled.length > 0;
                  return (
                    <div
                      key={planOption.key}
                      data-testid={`suggested-plan-${planOption.key}`}
                      className={`rounded-xl border p-3 transition ${selected ? "border-blue-400 bg-blue-50/60 dark:border-blue-700 dark:bg-blue-950/40" : "border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900/60"}`}
                    >
                      <label className="flex cursor-pointer items-start gap-3">
                        <input
                          type="radio"
                          name="suggested-plan"
                          value={planOption.key}
                          checked={selected}
                          onChange={() => setSelectedPlanKey(planOption.key)}
                          autoFocus={index === 0}
                          className="mt-0.5 size-4 shrink-0 accent-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-950 dark:text-slate-100">{planOption.title}</span>
                            {index === 0 ? (
                              <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800 dark:bg-blue-900 dark:text-blue-200">
                                Recomendado
                              </span>
                            ) : null}
                            {hasIssues ? (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                                Revisar
                              </span>
                            ) : null}
                          </span>
                          <span className="mt-0.5 block text-xs leading-5 text-slate-600 dark:text-slate-300">{planOption.description}</span>
                          <span className="mt-1 block text-[11px] leading-4 text-slate-500 dark:text-slate-400">
                            {planOption.scheduledCount} {planOption.scheduledCount === 1 ? "materia" : "materias"} · {planOption.termCount} {planOption.termCount === 1 ? "cuatrimestre" : "cuatrimestres"} · {planOption.scheduledCredits} créditos
                          </span>
                        </span>
                      </label>
                      {selected ? (
                        <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900/70">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400">Materias por cuatrimestre</p>
                          <div className="mt-2 space-y-2">
                            {planOption.slotIds.map((slotId) => {
                              const ids = planOption.plan[slotId] ?? [];
                              const credits = ids.reduce((total, id) => total + (courseMap.get(id)?.creditos ?? 0), 0);
                              return (
                                <div key={slotId}>
                                  <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                                    {slotLabel(slotId)} <span className="font-normal text-slate-500 dark:text-slate-400">· {credits} cr</span>
                                  </p>
                                  <p className="text-[11px] leading-5 text-slate-600 dark:text-slate-300">
                                    {ids.map((id) => courseName(id)).join(" · ")}
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                          {planOption.unscheduled.length > 0 ? (
                            <details className="mt-2">
                              <summary className="cursor-pointer text-[11px] font-semibold text-amber-800 underline-offset-2 hover:underline dark:text-amber-300">
                                Ver {planOption.unscheduled.length} {planOption.unscheduled.length === 1 ? "materia sin ubicar" : "materias sin ubicar"}
                              </summary>
                              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] leading-5 text-amber-800 dark:text-amber-300">
                                {describeUnscheduled(planOption).map((line) => <li key={line}>{line}</li>)}
                              </ul>
                            </details>
                          ) : null}
                          {planOption.warnings.length > 0 ? (
                            <ul className="mt-2 list-disc space-y-0.5 pl-4 text-[11px] leading-5 text-amber-800 dark:text-amber-300">
                              {planOption.warnings.map((line) => <li key={line}>{line}</li>)}
                            </ul>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="border-t border-slate-200 p-5 dark:border-slate-800">
              <p className="text-xs leading-5 text-slate-600 dark:text-slate-400">
                {plannedIds.size > 0 ? (
                  <>
                    {plannedIds.size === 1
                      ? "Reemplaza la materia que tenés planificada."
                      : `Reemplaza las ${plannedIds.size} materias que tenés planificadas.`}{" "}
                    Las materias fijadas se mantienen en su cuatrimestre y las comisiones fijadas no se cambian. Las comisiones se conservan para materias que quedan en el mismo cuatrimestre y el ajuste automático asigna el resto; tus bloqueos horarios no cambian. Guardamos tu plan actual como escenario para comparar. Podés deshacerlo después.
                  </>
                ) : (
                  "Elegí una distribución y aplicá el plan. Las comisiones se asignan automáticamente según tus bloqueos, cruces y traslados; podés deshacerlo después."
                )}
              </p>
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingPlans(null)}
                  className="min-h-11 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-600 transition hover:border-slate-400 hover:text-slate-950 dark:border-slate-700 dark:text-slate-300 dark:hover:border-slate-500 dark:hover:text-white"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => applySuggestion(pendingSuggestion)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white transition hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                >
                  <Sparkles className="size-4" aria-hidden="true" /> {plannedIds.size > 0 ? "Reemplazar planificación" : "Usar este plan"}
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={scenarioOpen && scenario !== null && scenarioComparison !== null}
        onClose={() => setScenarioOpen(false)}
        labelledBy="scenario-title"
        className="m-auto w-[calc(100%-2rem)] max-w-3xl rounded-3xl p-0"
      >
        {scenario && scenarioComparison ? (
          <div className="flex max-h-[85dvh] flex-col">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 id="scenario-title" className="text-xl font-semibold tracking-tight">Comparar escenarios</h2>
                <p className="mt-1 text-xs text-slate-500">Escenario guardado contra tu plan actual.</p>
              </div>
              <button
                type="button"
                onClick={() => setScenarioOpen(false)}
                aria-label="Cerrar comparación de escenarios"
                className={`grid size-9 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-slate-400 hover:text-slate-950 ${FOCUS}`}
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
              <div className="grid gap-2 sm:grid-cols-2">
                {([
                  { key: "left", title: "Escenario guardado", side: scenarioComparison.left },
                  { key: "right", title: "Plan actual", side: scenarioComparison.right },
                ] as const).map(({ key, title, side }) => (
                  <section
                    key={key}
                    aria-label={title}
                    className={`rounded-xl border p-3 ${key === "right" ? "border-blue-200 bg-blue-50/60" : "border-slate-200 bg-slate-50"}`}
                  >
                    <h3 className="text-xs font-bold text-slate-700">{title}</h3>
                    <p className="mt-1.5 text-sm font-semibold text-slate-950">
                      {side.subjects} {side.subjects === 1 ? "materia" : "materias"} · {side.credits} cr
                    </p>
                    <p className="mt-1 text-[11px] leading-5 text-slate-500">
                      {side.terms} {side.terms === 1 ? "cuatrimestre" : "cuatrimestres"} · máximo {side.maxTermCredits} cr en un cuatrimestre
                    </p>
                    <p className={`mt-1 text-[11px] font-semibold leading-5 ${side.issues > 0 ? "text-amber-800" : "text-emerald-700"}`}>
                      {side.issues === 0
                        ? "Sin requisitos pendientes"
                        : `${side.issues} ${side.issues === 1 ? "materia con requisitos por revisar" : "materias con requisitos por revisar"}`}
                    </p>
                  </section>
                ))}
              </div>

              {scenarioComparison.same ? (
                <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-600">
                  No hay diferencias entre el escenario guardado y tu plan actual. Moví materias o probá un plan sugerido para comparar.
                </p>
              ) : (
                <section aria-labelledby="scenario-changes-title">
                  <h3 id="scenario-changes-title" className="text-xs font-bold text-slate-700">Qué cambió</h3>
                  <ul className="mt-2 space-y-1.5 text-xs leading-5 text-slate-700">
                    {scenarioComparison.changes.map((change) => (
                      <li key={`${change.kind}-${change.courseId}`} className="flex flex-wrap items-baseline gap-x-1.5">
                        <span className="font-mono text-[10px] font-semibold text-slate-500">{change.courseId}</span>
                        <span className="font-semibold text-slate-900">{courseName(change.courseId)}</span>
                        {change.kind === "moved" ? (
                          <span>
                            : {slotShortLabel(change.fromSlotId ?? "")} <ArrowRight className="inline size-3" aria-hidden="true" /> {slotShortLabel(change.toSlotId ?? "")}
                          </span>
                        ) : change.kind === "added" ? (
                          <span>: se agrega en {slotShortLabel(change.toSlotId ?? "")}</span>
                        ) : (
                          <span>: se quita de {slotShortLabel(change.fromSlotId ?? "")}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section aria-labelledby="scenario-load-title">
                <h3 id="scenario-load-title" className="text-xs font-bold text-slate-700">Carga por cuatrimestre</h3>
                <div className="mt-2 space-y-1.5">
                  {scenarioComparison.slots
                    .filter((row) => row.leftCredits > 0 || row.rightCredits > 0 || row.leftCourses.length > 0 || row.rightCourses.length > 0)
                    .map((row) => {
                      const delta = row.rightCredits - row.leftCredits;
                      return (
                        <div key={row.slotId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                          <span className="font-semibold text-slate-700">{row.label}</span>
                          <span className="font-mono tabular-nums text-slate-600">
                            {row.leftCredits} cr <ArrowRight className="inline size-3" aria-hidden="true" /> {row.rightCredits} cr
                            {delta !== 0 ? (
                              <span className={`ml-2 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${delta > 0 ? "bg-amber-100 text-amber-800" : "bg-emerald-50 text-emerald-700"}`}>
                                {delta > 0 ? "+" : ""}{delta} cr
                              </span>
                            ) : null}
                          </span>
                        </div>
                      );
                    })}
                </div>
              </section>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3">
              <button
                type="button"
                onClick={handleDiscardScenario}
                className={`inline-flex min-h-10 items-center rounded-xl px-3 text-xs font-semibold text-slate-500 transition hover:text-rose-700 ${FOCUS}`}
              >
                Descartar escenario
              </button>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setScenarioOpen(false)}
                  className={`min-h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-600 transition hover:border-slate-400 hover:text-slate-950 ${FOCUS}`}
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  onClick={handleRestoreScenario}
                  disabled={scenarioComparison.same}
                  title={scenarioComparison.same ? "El escenario guardado ya coincide con tu plan actual" : undefined}
                  className={`inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`}
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" /> Restaurar escenario guardado
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
