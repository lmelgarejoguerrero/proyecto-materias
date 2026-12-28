"use client";

import { useState, type FormEvent } from "react";
import { ChevronDown, Plus, X } from "lucide-react";

import { usePlanner } from "@/components/PlannerProvider";

const DAY_OPTIONS = [
  { id: "MONDAY", label: "Lunes" },
  { id: "TUESDAY", label: "Martes" },
  { id: "WEDNESDAY", label: "Miércoles" },
  { id: "THURSDAY", label: "Jueves" },
  { id: "FRIDAY", label: "Viernes" },
  { id: "SATURDAY", label: "Sábado" },
  { id: "SUNDAY", label: "Domingo" },
] as const;

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600";
const FIELD = "mt-1 h-10 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 outline-none focus:border-blue-500";

function dayLabel(day: string): string {
  return DAY_OPTIONS.find((option) => option.id === day)?.label ?? day;
}

function toMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

export function ScheduleBlocks() {
  const { activeSlot, activeBlocks, addBlock, removeBlock } = usePlanner();
  const [day, setDay] = useState<string>("MONDAY");
  const [from, setFrom] = useState("09:00");
  const [to, setTo] = useState("17:00");
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!/^\d{2}:\d{2}$/.test(from) || !/^\d{2}:\d{2}$/.test(to) || toMinutes(to) <= toMinutes(from)) {
      setError("La hora de fin tiene que ser posterior a la de inicio.");
      return;
    }
    const added = addBlock({ day, from, to, label: label.trim().slice(0, 40) });
    if (!added) {
      setError("Ya tenés un bloqueo que se superpone con ese día y horario.");
      return;
    }
    setError(null);
    setLabel("");
  };

  return (
    <section aria-labelledby="schedule-blocks-title" className="border-t border-slate-200">
      <details className="group">
        <summary className={`flex min-h-14 list-none cursor-pointer items-center justify-between gap-3 px-4 py-3 sm:px-5 ${FOCUS}`}>
          <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
            <span id="schedule-blocks-title" className="text-sm font-semibold text-slate-900">Bloqueos</span>
            {activeBlocks.length > 0 ? (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                {activeBlocks.length} bloqueo{activeBlocks.length === 1 ? "" : "s"}
              </span>
            ) : (
              <span className="text-xs text-slate-500">Reservá horarios fijos para trabajo, facultad o lo que necesites</span>
            )}
          </span>
          <ChevronDown className="size-4 shrink-0 text-slate-400 transition group-open:rotate-180" aria-hidden="true" />
        </summary>

        <div className="border-t border-slate-100 px-4 pb-4 pt-3 sm:px-5 sm:pb-5">
          <p className="max-w-2xl text-xs leading-5 text-slate-500">
            Si una materia cae sobre un bloqueo, vas a ver las dos superpuestas en tu semana.
          </p>
          <form onSubmit={submit} className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_minmax(0,1.4fr)_auto] xl:items-end">
            <label className="block min-w-0 text-xs font-semibold text-slate-500">
              Día
              <select value={day} onChange={(event) => { setDay(event.target.value); setError(null); }} className={FIELD}>
                {DAY_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
              </select>
            </label>
            <label className="block min-w-0 text-xs font-semibold text-slate-500">
              Desde
              <input type="time" step={300} value={from} aria-invalid={Boolean(error)} aria-describedby={error ? "schedule-blocks-error" : undefined} onChange={(event) => { setFrom(event.target.value); setError(null); }} className={FIELD} />
            </label>
            <label className="block min-w-0 text-xs font-semibold text-slate-500">
              Hasta
              <input type="time" step={300} value={to} aria-invalid={Boolean(error)} aria-describedby={error ? "schedule-blocks-error" : undefined} onChange={(event) => { setTo(event.target.value); setError(null); }} className={FIELD} />
            </label>
            <label className="block min-w-0 text-xs font-semibold text-slate-500">
              Actividad
              <input
                type="text"
                maxLength={40}
                value={label}
                onChange={(event) => { setLabel(event.target.value); setError(null); }}
                placeholder="Trabajo, facultad…"
                className={FIELD}
              />
            </label>
            <button
              type="submit"
              disabled={!activeSlot}
              className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-4 text-xs font-semibold text-white transition hover:bg-blue-800 disabled:opacity-50 ${FOCUS}`}
            >
              <Plus className="size-4" aria-hidden="true" /> Bloquear
            </button>
          </form>

          {error ? <p id="schedule-blocks-error" role="alert" className="mt-2 text-xs font-semibold text-rose-700">{error}</p> : null}

          {activeBlocks.length > 0 ? (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label="Horarios bloqueados">
              {activeBlocks.map((block) => (
                <li key={block.id} className="inline-flex min-h-9 max-w-full items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs text-amber-900">
                  <span className="font-bold">{dayLabel(block.day)}</span>
                  <span className="font-mono text-[11px]">{block.from}–{block.to}</span>
                  <span className="max-w-36 truncate">{block.label || "Ocupado"}</span>
                  <button
                    type="button"
                    onClick={() => removeBlock(block.id)}
                    aria-label={`Quitar bloqueo de ${dayLabel(block.day)} de ${block.from} a ${block.to}`}
                    title="Quitar bloqueo"
                    className={`grid size-9 shrink-0 place-items-center rounded-md text-amber-800 transition hover:bg-white sm:size-7 ${FOCUS}`}
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </details>
    </section>
  );
}
