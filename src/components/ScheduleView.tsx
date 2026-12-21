"use client";

import { useRef, useState } from "react";
import { Info, ListChecks, Plus, RotateCcw, Trash2 } from "lucide-react";

import { AddCourseModal } from "@/components/AddCourseModal";
import { CourseCommissionField } from "@/components/CourseCommissionField";
import { MAX_CREDITS, usePlanner } from "@/components/PlannerProvider";
import { PlannerSchedule } from "@/components/PlannerSchedule";
import { PlannerTerms } from "@/components/PlannerTerms";
import { ScheduleBlocks } from "@/components/ScheduleBlocks";

interface ScheduleViewProps {
  onOpenPlanner: () => void;
  onOpenCourse: (materiaId: string) => void;
}

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600";

export function ScheduleView({ onOpenPlanner, onOpenCourse }: ScheduleViewProps) {
  const {
    storageError, activeSlot, activeSlotId, activeCourses, activeScheduleRows, activeEvents, activeBlocks,
    selectedScheduleCount, selectedReferenceCount, activeCredits, scheduleLoading, scheduleError,
    retrySchedules, hydrated, courseMap, plannedIds, lastRemoved, removeCourse, undoRemove,
  } = usePlanner();
  const commissionsRef = useRef<HTMLElement>(null);
  const [addOpen, setAddOpen] = useState(false);

  const showCommissions = () => {
    if (activeCourses.length === 0) {
      setAddOpen(true);
      return;
    }
    commissionsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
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
              onClick={onOpenPlanner}
              className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:border-slate-400 hover:text-slate-950 ${FOCUS}`}
            >
              <ListChecks className="size-4" /> Planificador
            </button>
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              disabled={!hydrated}
              className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-blue-700 px-3.5 text-xs font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 ${FOCUS}`}
            >
              <Plus className="size-4" /> Agregar materia
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <PlannerSchedule
            events={activeEvents}
            blocks={activeBlocks}
            activeLabel={activeSlot?.label ?? "Cuatrimestre"}
            subjectsCount={activeCourses.length}
            selectedCount={selectedScheduleCount}
            referenceCount={selectedReferenceCount}
            loading={scheduleLoading}
            sourceError={scheduleError}
            onRetry={retrySchedules}
            onSelectCourses={showCommissions}
            standalone
          />
        </div>

        <ScheduleBlocks />

        <section ref={commissionsRef} aria-labelledby="schedule-commissions-title" className="scroll-mt-24 border-t border-slate-200 p-4 sm:p-5">
          <h3 id="schedule-commissions-title" className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">Comisiones</h3>
          {activeCourses.length > 0 ? (
            <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
              {activeScheduleRows.map(({ course, offering, isReference }) => (
                <article key={`${activeSlotId}-${course.id}`} className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono text-[10px] font-semibold text-slate-500">{course.id}</span>
                      <h4 className="mt-0.5 line-clamp-2 text-xs font-semibold leading-snug text-slate-900">{course.nombre}</h4>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        onClick={() => onOpenCourse(course.id)}
                        className={`grid size-7 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-slate-400 hover:text-slate-950 ${FOCUS}`}
                        aria-label={`Ver detalle y reseñas de ${course.nombre}`}
                        title="Ver detalle y reseñas"
                      >
                        <Info className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeCourse(course.id, activeSlotId)}
                        className={`grid size-7 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-rose-300 hover:text-rose-700 ${FOCUS}`}
                        aria-label={`Quitar ${course.nombre} de ${activeSlot?.label}`}
                        title="Quitar del cuatrimestre"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="mt-2">
                    <CourseCommissionField
                      course={course}
                      offering={offering}
                      isReference={isReference}
                      loading={scheduleLoading}
                    />
                  </div>
                </article>
              ))}
              <button
                type="button"
                onClick={() => setAddOpen(true)}
                disabled={!hydrated}
                className={`flex min-h-28 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white p-3 text-xs font-semibold text-slate-600 transition hover:border-blue-400 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`}
              >
                <Plus className="size-4" /> Agregar materia
              </button>
            </div>
          ) : (
            <div className="mt-3 rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center">
              <p className="text-sm font-semibold text-slate-800">Sin materias en este cuatrimestre</p>
              <p className="mt-1 text-xs text-slate-500">Agregá una materia acá mismo y elegí su comisión.</p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setAddOpen(true)}
                  disabled={!hydrated}
                  className={`inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 ${FOCUS}`}
                >
                  <Plus className="size-4" /> Agregar materia
                </button>
                <button
                  type="button"
                  onClick={onOpenPlanner}
                  className={`inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition hover:border-slate-400 hover:text-slate-950 ${FOCUS}`}
                >
                  <ListChecks className="size-4" /> Ir al Planificador
                </button>
              </div>
            </div>
          )}
        </section>
      </section>

      <AddCourseModal open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  );
}
