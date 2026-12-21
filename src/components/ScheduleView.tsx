"use client";

import { useRef } from "react";
import { Info, ListChecks } from "lucide-react";

import { CourseCommissionField } from "@/components/CourseCommissionField";
import { MAX_CREDITS, usePlanner } from "@/components/PlannerProvider";
import { PlannerSchedule } from "@/components/PlannerSchedule";
import { PlannerTerms } from "@/components/PlannerTerms";

interface ScheduleViewProps {
  onOpenPlanner: () => void;
  onOpenCourse: (materiaId: string) => void;
}

export function ScheduleView({ onOpenPlanner, onOpenCourse }: ScheduleViewProps) {
  const {
    storageError, activeSlot, activeSlotId, activeCourses, activeScheduleRows, activeEvents,
    selectedScheduleCount, selectedReferenceCount, activeCredits, scheduleLoading, scheduleError,
    retrySchedules,
  } = usePlanner();
  const commissionsRef = useRef<HTMLElement>(null);

  const showCommissions = () => {
    if (activeCourses.length === 0) {
      onOpenPlanner();
      return;
    }
    commissionsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="space-y-5">
      {storageError ? <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">{storageError}</p> : null}

      <PlannerTerms />

      <section className="min-w-0 overflow-hidden rounded-[14px] border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="min-w-0">
            <h2 className="font-[family-name:var(--font-display)] text-xl font-bold tracking-[-0.02em] text-slate-950">{activeSlot?.label}</h2>
            <p className="mt-1 text-xs text-slate-500">{activeCourses.length} materias · {activeCredits} de {MAX_CREDITS} cr</p>
          </div>
          <button
            type="button"
            onClick={onOpenPlanner}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:border-slate-400 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <ListChecks className="size-4" /> Editar materias
          </button>
        </div>

        <div className="p-4 sm:p-5">
          <PlannerSchedule
            events={activeEvents}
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
                    <button
                      type="button"
                      onClick={() => onOpenCourse(course.id)}
                      className="grid size-7 shrink-0 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-slate-400 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                      aria-label={`Ver detalle y reseñas de ${course.nombre}`}
                      title="Ver detalle y reseñas"
                    >
                      <Info className="size-3.5" />
                    </button>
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
            </div>
          ) : (
            <div className="mt-3 rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center">
              <p className="text-sm font-semibold text-slate-800">Sin materias en este cuatrimestre</p>
              <button
                type="button"
                onClick={onOpenPlanner}
                className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white transition hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                <ListChecks className="size-4" /> Ir al Planificador
              </button>
            </div>
          )}
        </section>
      </section>
    </div>
  );
}
