"use client";

import { useEffect, useState } from "react";
import { Sparkles, WandSparkles, X } from "lucide-react";

import { usePlanner } from "@/components/PlannerProvider";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:focus-visible:outline-blue-400";

/** Interruptor del ajuste automático de comisiones para el cuatrimestre activo. */
export function CommissionAutoToggle() {
  const {
    activeSlot, activeCourses, activeAutoEnabled, setSlotAuto, optimizeActiveCommissions,
  } = usePlanner();
  const [optimizeFeedback, setOptimizeFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!optimizeFeedback) return;
    const timeout = window.setTimeout(() => setOptimizeFeedback(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [optimizeFeedback]);

  if (!activeSlot || activeCourses.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        role="switch"
        aria-checked={activeAutoEnabled}
        aria-label="Ajuste automático"
        onClick={() => setSlotAuto(activeSlot.id, !activeAutoEnabled)}
        title={activeAutoEnabled
          ? "Las comisiones se recalculan solas al agregar o quitar bloqueos y materias. Podés elegir una comisión a mano y se respeta si no genera cruces."
          : "Pausaste el ajuste automático en este cuatrimestre. Podés reactivarlo cuando quieras."}
        className={`inline-flex min-h-9 items-center gap-2 rounded-full border bg-white px-1.5 pr-3 text-xs font-semibold transition dark:bg-slate-900 ${FOCUS} ${
          activeAutoEnabled
            ? "border-blue-200 text-blue-700 hover:border-blue-400 dark:border-blue-800"
            : "border-slate-200 text-slate-600 hover:border-slate-400"
        }`}
      >
        <span
          aria-hidden="true"
          className={`flex h-5 w-8 shrink-0 items-center rounded-full p-0.5 transition ${activeAutoEnabled ? "bg-blue-700" : "bg-slate-300"}`}
        >
          <span className={`size-4 rounded-full bg-white shadow-sm transition ${activeAutoEnabled ? "translate-x-3" : "translate-x-0"}`} />
        </span>
        <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
        Ajuste automático {activeAutoEnabled ? "activado" : "pausado"}
      </button>
      {activeAutoEnabled ? (
        <button
          type="button"
          onClick={() => {
            const result = optimizeActiveCommissions();
            setOptimizeFeedback(
              result === "changed"
                ? "Aplicamos la mejor combinación disponible."
                : result === "same"
                  ? "Ya tenés la mejor combinación disponible."
                  : "No hay comisiones para optimizar en este cuatrimestre.",
            );
          }}
          title="Descarta tus elecciones actuales (salvo las comisiones fijadas) y busca la mejor combinación posible para este cuatrimestre."
          className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-50 ${FOCUS}`}
        >
          <WandSparkles className="size-3.5" aria-hidden="true" /> Buscar mejor combinación
        </button>
      ) : (
        <span className="text-[11px] leading-4 text-slate-500">Elegís las comisiones a mano.</span>
      )}
      {optimizeFeedback ? <span role="status" className="text-[11px] leading-4 text-slate-600">{optimizeFeedback}</span> : null}
    </div>
  );
}

/** Aviso cuando el ajuste automático cambió comisiones del cuatrimestre activo. */
export function AutoCommissionNotice() {
  const {
    activeSlotId, autoNotice, dismissAutoNotice, courseMap, activeAutoEnabled,
  } = usePlanner();
  if (!autoNotice || autoNotice.slotId !== activeSlotId || !activeAutoEnabled) return null;
  const names = autoNotice.courseIds.map((id) => courseMap.get(id)?.nombre ?? id);
  const count = names.length;
  return (
    <div
      role="status"
      className="flex items-start justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs leading-5 text-blue-800 dark:border-blue-800"
    >
      <p className="min-w-0">
        <Sparkles className="mr-1 inline size-3.5 align-[-2px]" aria-hidden="true" />
        <strong className="font-semibold">Ajuste automático:</strong>{" "}
        {names.length > 2
          ? `actualizamos las comisiones de ${names.slice(0, 2).join(", ")} y ${names.length - 2} materia${names.length - 2 === 1 ? "" : "s"} más para evitar cruces o bloqueos.`
          : `actualizamos la${count === 1 ? "" : "s"} comisión${count === 1 ? "" : "es"} de ${names.join(count === 1 ? "" : " y ")} para evitar cruces o bloqueos.`}
      </p>
      <button
        type="button"
        onClick={dismissAutoNotice}
        aria-label="Cerrar aviso de ajuste automático"
        className={`grid size-9 shrink-0 place-items-center rounded-lg transition hover:bg-white/70 ${FOCUS}`}
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
