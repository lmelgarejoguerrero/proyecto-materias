"use client";

import { IDEAL_CREDITS, MAX_CREDITS, usePlanner } from "@/components/PlannerProvider";

export function PlannerTerms() {
  const { slots, plan, creditsBySlot, activeSlotId, hydrated, selectSlot } = usePlanner();

  return (
    <section aria-label="Cuatrimestres" className="rounded-[14px] border border-slate-200 bg-white p-3 sm:p-4">
      <div className="mb-3 flex items-center justify-between gap-3 px-1">
        <p className="text-sm font-semibold text-slate-950">Cuatrimestres</p>
        <span className="text-xs text-slate-500">Objetivo {IDEAL_CREDITS} cr</span>
      </div>
      <div className="grid auto-cols-[minmax(10.5rem,1fr)] grid-flow-col gap-2 overflow-x-auto pb-1 xl:grid-flow-row xl:grid-cols-6 xl:overflow-visible">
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
              className={`min-h-[4.25rem] rounded-[10px] border p-3 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                active
                  ? "border-blue-500 bg-blue-50 ring-1 ring-blue-500"
                  : "border-slate-200 bg-white hover:border-slate-400 hover:bg-slate-50"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900">{slot.shortLabel}</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${high ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}>
                  {credits} cr
                </span>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-200">
                <div className={`h-full rounded-full ${high ? "bg-amber-500" : "bg-blue-600"}`} style={{ width: `${Math.min(100, (credits / MAX_CREDITS) * 100)}%` }} />
              </div>
              <p className="mt-2 text-[11px] text-slate-500">{count === 0 ? "Vacío" : `${count} materia${count === 1 ? "" : "s"}`}</p>
            </button>
          );
        })}
      </div>
    </section>
  );
}
