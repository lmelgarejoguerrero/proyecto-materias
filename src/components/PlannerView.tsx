"use client";

import { useMemo, useRef, useState } from "react";
import {
  Clock3,
  ExternalLink,
  Info,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";

import { CourseCommissionField } from "@/components/CourseCommissionField";
import { Modal } from "@/components/Modal";
import { IDEAL_CREDITS, MAX_CREDITS, usePlanner } from "@/components/PlannerProvider";
import { PlannerTerms } from "@/components/PlannerTerms";
import { useForoReviews } from "@/hooks/useForoReviews";
import { foroItbaCourseUrl } from "@/lib/scheduleUtils";
import { formatReviewScore } from "@/lib/reviewFormat";

interface PlannerViewProps {
  onOpenCourse: (materiaId: string) => void;
  onOpenSchedule: () => void;
}

export function PlannerView({ onOpenCourse, onOpenSchedule }: PlannerViewProps) {
  const {
    materias, progreso, courseMap, slots, activeSlotId, activeSlot, activeCourses, activeScheduleRows,
    selectedScheduleCount, activeCredits, totals, plannedIds, eligibility, hydrated,
    scheduleLoading, scheduleError, storageError, error, lastRemoved, moveCourse, removeCourse,
    undoRemove, retrySchedules, setError,
  } = usePlanner();
  const [addOpen, setAddOpen] = useState(false);
  const [search, setSearch] = useState("");
  const addSearchRef = useRef<HTMLInputElement>(null);
  const [showAll, setShowAll] = useState(false);
  const { courses: foroReviews } = useForoReviews(activeCourses.map((course) => course.id));

  const available = useMemo(() => {
    const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es");
    const term = normalize(search.trim());
    return materias
      // Regulares y aprobadas ya no se cursan: solo vuelven si las pasás a pendiente.
      .filter((materia) => {
        const status = progreso[materia.id] ?? "pendiente";
        return status !== "aprobada" && status !== "regular";
      })
      .filter((materia) => !plannedIds.has(materia.id))
      .filter((materia) => showAll || materia.estadoOferta !== "inactiva")
      .filter(
        (materia) =>
          showAll ||
          eligibility[materia.id]?.ready ||
          progreso[materia.id] === "cursando",
      )
      .filter(
        (materia) =>
          !term ||
          normalize(materia.id).includes(term) ||
          normalize(materia.nombre).includes(term),
      )
      .sort((left, right) => {
        const leftScore = eligibility[left.id]?.ready ? 0 : 1;
        const rightScore = eligibility[right.id]?.ready ? 0 : 1;
        if (leftScore !== rightScore) return leftScore - rightScore;
        if (left.cuatrimestre !== right.cuatrimestre) return left.cuatrimestre - right.cuatrimestre;
        return left.id.localeCompare(right.id);
      });
  }, [materias, eligibility, plannedIds, progreso, search, showAll]);

  const closeAdd = () => {
    setAddOpen(false);
    setError(null);
  };

  return (
    <div className="space-y-5">
      {storageError ? <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">{storageError}</p> : null}
      {lastRemoved && !plannedIds.has(lastRemoved.courseId) ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-xs text-blue-800">
          <span>Quitaste {courseMap.get(lastRemoved.courseId)?.nombre} del plan.</span>
          <button type="button" onClick={undoRemove} className="inline-flex min-h-9 items-center gap-1.5 font-bold"><RotateCcw className="size-3.5" /> Deshacer</button>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1">
        <p className="text-xs text-slate-500">
          <strong className="font-semibold text-slate-900">{totals.subjects}</strong> materias
          <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
          <strong className="font-semibold text-slate-900">{totals.credits}</strong> créditos
          <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
          <strong className="font-semibold text-slate-900">{totals.terms}</strong> cuatrimestres
        </p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium">
          <a href="https://ceitba.org.ar/scheduler/LN?plan=L20" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-700 hover:underline">
            Horarios CEITBA <ExternalLink className="size-3" />
          </a>
          <a href="https://foro-itba.vercel.app/carreras/licenciatura-en-negocios" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-700 hover:underline">
            Reseñas Foro ITBA <ExternalLink className="size-3" />
          </a>
        </div>
      </div>

      <PlannerTerms />

      <section className="min-w-0 overflow-hidden rounded-[14px] border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="min-w-0">
            <h2 className="font-[family-name:var(--font-display)] text-xl font-bold tracking-[-0.02em] text-slate-950">{activeSlot?.label}</h2>
            <p className="mt-1 text-xs text-slate-500">{activeCourses.length} materias · {activeCredits} de {MAX_CREDITS} cr</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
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
              onClick={() => { setError(null); setAddOpen(true); }}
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
                <p className="mt-1 text-xs text-slate-500">Agregá materias y elegí la comisión.</p>
              </div>
            </div>
          )}
        </div>
      </section>

      <Modal
        open={addOpen}
        onClose={closeAdd}
        labelledBy="add-course-title"
        initialFocusRef={addSearchRef}
        className="m-auto w-[calc(100%-2rem)] max-w-2xl rounded-3xl p-0"
      >
        <div className="flex max-h-[85dvh] flex-col">
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div>
              <h2 id="add-course-title" className="text-xl font-semibold text-slate-950">Agregar materia</h2>
              <p className="mt-1 text-xs text-slate-500">{activeSlot?.label}</p>
            </div>
            <button
              type="button"
              onClick={closeAdd}
              className="grid size-9 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-slate-400 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              aria-label="Cerrar"
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="shrink-0 space-y-3 border-b border-slate-200 px-5 py-4">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={addSearchRef}
                type="search"
                aria-label="Buscar materias para agregar al plan"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar por nombre o código"
                className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1" aria-label="Filtrar materias disponibles">
                <button type="button" onClick={() => setShowAll(false)} aria-pressed={!showAll} className={`min-h-9 rounded-lg px-3 text-xs font-bold ${!showAll ? "bg-white text-slate-950 shadow-sm" : "text-slate-500"}`}>
                  Cursables
                </button>
                <button type="button" onClick={() => setShowAll(true)} aria-pressed={showAll} className={`min-h-9 rounded-lg px-3 text-xs font-bold ${showAll ? "bg-white text-slate-950 shadow-sm" : "text-slate-500"}`}>
                  Todas
                </button>
              </div>
              <div className="flex items-center gap-3">
                <p className="text-xs font-semibold text-slate-500">{available.length} para agregar</p>
                {search ? <button type="button" onClick={() => setSearch("")} className="text-xs font-bold text-blue-700">Limpiar</button> : null}
              </div>
            </div>
            <p className="text-[11px] leading-5 text-slate-500">“Según tu plan” asume aprobar cuatris anteriores; correlativas del mismo cuatri no cuentan.</p>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
            {error ? <p className="mb-3 rounded-xl bg-rose-50 p-3 text-xs leading-5 text-rose-700" role="alert">{error}</p> : null}
            {available.length > 0 ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {available.map((materia) => {
                  const readiness = eligibility[materia.id];
                  const ready = readiness?.ready;
                  const exceedsCredits = activeCredits + materia.creditos > MAX_CREDITS;
                  return (
                    <div key={`available-${materia.id}`} className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10px] font-semibold text-slate-500">{materia.id}</span>
                          <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${ready ? "bg-indigo-100 text-indigo-700" : "bg-slate-100 text-slate-500"}`}>
                            {materia.estadoOferta === "inactiva" ? "Oferta inactiva" : ready ? readiness.projected ? "Según tu plan" : "Podés cursar" : "Revisar requisitos"}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-semibold leading-snug text-slate-900">{materia.nombre}</p>
                        <p className="mt-1 text-xs text-slate-500">{materia.creditos} cr{exceedsCredits ? " · No entra en este cuatri" : ""}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => moveCourse(materia.id, activeSlotId)}
                        disabled={!hydrated || exceedsCredits}
                        title={exceedsCredits ? `Máximo ${MAX_CREDITS} créditos por cuatrimestre` : undefined}
                        className="grid size-9 shrink-0 place-items-center rounded-lg bg-blue-700 text-white transition hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                        aria-label={`Agregar ${materia.nombre} a ${activeSlot?.label}`}
                      >
                        <Plus className="size-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-xs text-slate-500">
                Sin materias. Probá “Todas” o cambiá la búsqueda.
              </div>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
