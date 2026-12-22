"use client";

import { IDEAL_CREDITS, usePlanner } from "@/components/PlannerProvider";

export function PlannerTerms() {
  const { slots, plan, creditsBySlot, activeSlotId, hydrated, selectSlot } = usePlanner();

  return (
    <section aria-label="Cuatrimestres" className="rounded-[14px] border border-slate-200 bg-white p-2 sm:p-2.5">
      <div className="flex items-center gap-2">
        <span className="hidden shrink-0 pl-1.5 pr-1 text-xs font-semibold text-slate-500 lg:block">Cuatrimestres</span>
        <div role="group" aria-label="Elegir cuatrimestre" className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-0.5">
          {slots.map((slot) => {
            const credits = creditsBySlot[slot.id] ?? 0;
            const count = plan[slot.id]?.length ?? 0;
            const active = activeSlotId === slot.id;
            const high = credits > IDEAL_CREDITS;
            return (
              <button
                key={slot.id}
                type="button"
                onClick={() => selectSlot(slot.id)}
                disabled={!hydrated}
                aria-pressed={active}
                className={`flex min-h-11 min-w-[6.75rem] flex-1 shrink-0 flex-col justify-center rounded-[10px] border px-2.5 py-1.5 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                  active
                    ? "border-blue-500 bg-blue-50 ring-1 ring-blue-500"
                    : "border-slate-200 bg-white hover:border-slate-400 hover:bg-slate-50"
                }`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className={`whitespace-nowrap text-xs font-bold ${active ? "text-blue-700" : "text-slate-900"}`}>{slot.shortLabel}</span>
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${high ? "bg-amber-100 text-amber-800" : active ? "bg-white text-blue-700" : "bg-slate-100 text-slate-600"}`}>
                    {credits} cr
                  </span>
                </span>
                <span className={`mt-0.5 text-[10px] ${active ? "text-blue-700" : "text-slate-500"}`}>
                  {count === 0 ? "Vacío" : `${count} ${count === 1 ? "materia" : "materias"}`}
                </span>
              </button>
            );
          })}
        </div>
        <span className="hidden shrink-0 pr-1 text-[11px] text-slate-500 xl:block">Objetivo {IDEAL_CREDITS} cr</span>
      </div>
    </section>
  );
}
