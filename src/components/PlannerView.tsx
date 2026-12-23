"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  ExternalLink,
  Info,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Star,
  Trash2,
  X,
} from "lucide-react";

import { AddCourseModal } from "@/components/AddCourseModal";
import { CourseCommissionField } from "@/components/CourseCommissionField";
import { Modal } from "@/components/Modal";
import { IDEAL_CREDITS, MAX_CREDITS, usePlanner } from "@/components/PlannerProvider";
import { PlannerTerms } from "@/components/PlannerTerms";
import { MINOR_LABELS, MINOR_OPTIONS } from "@/data/minorsMetadata";
import { useForoReviews } from "@/hooks/useForoReviews";
import { armarPlanSugerido, type PlanSugeridoResult } from "@/lib/planSuggestion";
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

const MINOR_STORAGE_KEY = "malla-curricular:minors:v1";

export function PlannerView({ onOpenCourse, onOpenSchedule }: PlannerViewProps) {
  const {
    materias, progreso, courseMap, slots, currentSlotId, activeSlotId, activeSlot, activeCourses,
    activeScheduleRows, selectedScheduleCount, activeCredits, totals, plannedIds, eligibility, hydrated,
    offerings, canUndoApplyPlan, scheduleLoading, scheduleError, storageError, error, lastRemoved,
    moveCourse, removeCourse, undoRemove, applyPlan, undoApplyPlan, retrySchedules,
  } = usePlanner();
  const [addOpen, setAddOpen] = useState(false);
  const [selectedMinor, setSelectedMinor] = useState<MinorTag | null>(null);
  const [pendingSuggestion, setPendingSuggestion] = useState<PlanSugeridoResult | null>(null);
  const [planFeedback, setPlanFeedback] = useState<PlanFeedback | null>(null);
  const { courses: foroReviews } = useForoReviews(activeCourses.map((course) => course.id));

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

  const buildSuggestion = () => armarPlanSugerido({
    materias,
    progreso,
    slots,
    startSlotId: currentSlotId,
    minor: selectedMinor,
    offerings,
    idealCredits: IDEAL_CREDITS,
    maxCredits: MAX_CREDITS,
  });

  const handleSuggest = () => {
    const suggestion = buildSuggestion();
    if (suggestion.scheduledCount === 0) {
      if (suggestion.unscheduled.length === 0 && suggestion.warnings.length === 0) {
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
    if (plannedIds.size > 0) {
      setPendingSuggestion(suggestion);
      return;
    }
    applySuggestion(suggestion);
  };

  const applySuggestion = (suggestion: PlanSugeridoResult) => {
    applyPlan(suggestion.plan);
    setPendingSuggestion(null);
    const lines: string[] = [
      suggestion.minor
        ? `Minor: ${MINOR_LABELS[suggestion.minor]}.`
        : "Sin minor elegido: cubrimos los mínimos de Gestión y Tecnología.",
      ...(regularCount > 0
        ? [regularCount === 1
          ? "La materia regular no se planifica: ya tenés la cursada aprobada."
          : `Las ${regularCount} materias regulares no se planifican: ya tenés la cursada aprobada.`]
        : []),
      ...(suggestion.publishedTerms.length > 0
        ? [`Se respetó la oferta publicada de ${suggestion.publishedTerms.join(", ")}.`]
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
    setPlanFeedback({
      tone: "info",
      title: "Plan anterior restaurado",
      lines: ["Volviste a la planificación que tenías antes del plan sugerido."],
    });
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
      <PlannerTerms />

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
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 text-xs font-semibold text-blue-800 transition hover:border-blue-400 hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-100 dark:hover:border-blue-600 dark:hover:bg-blue-950"
            >
              <Sparkles className="size-4" /> Armar plan sugerido
            </button>
            <button
              type="button"
              onClick={onOpenSchedule}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:border-slate-400 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <Clock3 className="size-4" /> Ver horario
              {activeCourses.length > 0 ? (
                <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                  {selectedScheduleCount}/{activeCourses.length}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              disabled={!hydrated}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-700 px-3.5 text-xs font-semibold text-white transition hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
            >
              <Plus className="size-4" /> Agregar materia
            </button>
          </div>
        </div>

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
                <RefreshCw className="size-3.5" /> Reintentar
              </button>
            </div>
          ) : null}
          {error && !addOpen ? <p className="mb-3 rounded-xl bg-rose-50 p-3 text-xs leading-5 text-rose-700" role="alert">{error}</p> : null}

          {activeCourses.length > 0 ? (
            <div className="grid gap-3 xl:grid-cols-2">
              {activeScheduleRows.map(({ course, offering, isReference }) => {
                const readiness = eligibility[course.id];
                const reviewSummary = foroReviews[course.id]?.summary;
                return (
                  <article key={`${activeSlotId}-${course.id}`} className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10px] font-semibold text-slate-500">{course.id}</span>
                          <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 shadow-sm">{course.creditos} cr</span>
                          {!readiness?.ready ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[9px] font-bold text-amber-800">Revisar requisitos</span> : null}
                          {course.estadoOferta === "inactiva" ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[9px] font-bold text-amber-800">Oferta inactiva</span> : null}
                        </div>
                        <h4 className="mt-1 text-sm font-semibold leading-snug text-slate-950">{course.nombre}</h4>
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
                        <a
                          href={foroItbaCourseUrl(course.id, course.nombre)}
                          target="_blank"
                          rel="noreferrer"
                          className="grid size-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-slate-400 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                          aria-label={`Ver reseñas de ${course.nombre} en Foro ITBA`}
                          title="Abrir reseñas en Foro ITBA"
                        >
                          <ExternalLink className="size-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => onOpenCourse(course.id)}
                          className="grid size-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-slate-400 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                          aria-label={`Ver detalle de ${course.nombre}`}
                          title="Ver detalle y reseñas"
                        >
                          <Info className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeCourse(course.id, activeSlotId)}
                          className="grid size-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-rose-300 hover:text-rose-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                          aria-label={`Quitar ${course.nombre} de ${activeSlot?.label}`}
                          title="Quitar del cuatrimestre"
                        >
                          <Trash2 className="size-3.5" />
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
                          onChange={(event) => moveCourse(course.id, event.target.value)}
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
                    className="inline-flex min-h-10 items-center gap-2 rounded-[10px] bg-blue-700 px-4 text-xs font-semibold text-white transition hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                  >
                    <Plus className="size-4" /> Agregar materia
                  </button>
                  <button
                    type="button"
                    onClick={handleSuggest}
                    disabled={suggestionBusy}
                    title={suggestionBlockedReason}
                    className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-blue-200 bg-blue-50 px-4 text-xs font-semibold text-blue-800 transition hover:border-blue-400 hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-100 dark:hover:border-blue-600 dark:hover:bg-blue-950"
                  >
                    <Sparkles className="size-4" /> Armar plan sugerido
                  </button>
                </div>
              </div>
            </div>
          )}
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
            Horarios CEITBA <ExternalLink className="size-3" />
          </a>
          <a href="https://foro-itba.vercel.app/carreras/licenciatura-en-negocios" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-700 hover:underline">
            Reseñas Foro ITBA <ExternalLink className="size-3" />
          </a>
        </div>
      </div>

      <AddCourseModal open={addOpen} onClose={() => setAddOpen(false)} />

      <Modal
        open={pendingSuggestion !== null}
        onClose={() => setPendingSuggestion(null)}
        labelledBy="suggested-plan-title"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl p-6"
      >
        {pendingSuggestion ? (
          <>
            <span className="mb-4 grid size-12 place-items-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-200">
              <Sparkles className="size-5" aria-hidden="true" />
            </span>
            <h2 id="suggested-plan-title" className="text-xl font-semibold tracking-tight">Reemplazar tu planificación</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              La propuesta ubica <strong className="font-semibold text-slate-900">{pendingSuggestion.scheduledCount} {pendingSuggestion.scheduledCount === 1 ? "materia" : "materias"}</strong> en {pendingSuggestion.termCount} {pendingSuggestion.termCount === 1 ? "cuatrimestre" : "cuatrimestres"} ({pendingSuggestion.scheduledCredits} créditos).
            </p>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              {plannedIds.size === 1
                ? "Reemplaza la materia que tenés planificada."
                : `Reemplaza las ${plannedIds.size} materias que tenés planificadas.`} Las comisiones se conservan sólo para materias que quedan en el mismo cuatrimestre; tus bloqueos horarios no cambian. Podés deshacerlo después.
            </p>
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setPendingSuggestion(null)}
                className="min-h-11 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-600 transition hover:border-slate-400 hover:text-slate-950 dark:border-slate-700 dark:text-slate-300 dark:hover:border-slate-500 dark:hover:text-white"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => applySuggestion(pendingSuggestion)}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white transition hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                <Sparkles className="size-4" aria-hidden="true" /> Reemplazar planificación
              </button>
            </div>
          </>
        ) : null}
      </Modal>
    </div>
  );
}
