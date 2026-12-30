"use client";

import { useEffect, useState } from "react";
import { Layers3, X } from "lucide-react";

import { Modal } from "@/components/Modal";
import { usePlanner } from "@/components/PlannerProvider";
import type { CommissionCombinationsResult } from "@/lib/commissionScheduler";
import { formatCommission } from "@/lib/scheduleUtils";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600";

function combinationKey(selections: Record<string, string>, index: number): string {
  const entries = Object.entries(selections).sort(([left], [right]) => left.localeCompare(right));
  return entries.length > 0 ? entries.map(([courseId, commissionId]) => `${courseId}:${commissionId}`).join("|") : `empty-${index}`;
}

/** Lista las combinaciones de comisiones compatibles del cuatrimestre activo. */
export function CommissionCombinations() {
  const {
    activeSlot, activeCourses, activeScheduleRows, commissionSelections,
    getActiveCommissionCombinations, applyCommissionCombination, pinnedCommissions,
  } = usePlanner();
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(30);
  const [result, setResult] = useState<CommissionCombinationsResult | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!feedback) return;
    const timeout = window.setTimeout(() => setFeedback(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [feedback]);

  const schedulableRows = activeScheduleRows.filter(
    (row) => (row.offering?.commissions.length ?? 0) > 0,
  );
  if (!activeSlot || activeCourses.length === 0 || schedulableRows.length === 0) return null;

  const currentSelections = commissionSelections[activeSlot.id] ?? {};

  const openModal = () => {
    setLimit(30);
    setResult(getActiveCommissionCombinations(30));
    setOpen(true);
  };

  const showMore = () => {
    setLimit(100);
    setResult(getActiveCommissionCombinations(100));
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={openModal}
        title="Ver las combinaciones de comisiones sin cruces, traslados imposibles ni bloqueos de este cuatrimestre."
        className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:border-slate-400 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-500 dark:hover:text-white ${FOCUS}`}
      >
        <Layers3 className="size-3.5" aria-hidden="true" /> Ver combinaciones
      </button>
      {feedback ? (
        <span role="status" className="text-[11px] leading-4 text-slate-600 dark:text-slate-400">{feedback}</span>
      ) : null}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        labelledBy="commission-combinations-title"
        className="m-auto w-[calc(100%-2rem)] max-w-2xl rounded-3xl p-0"
      >
        <div className="flex max-h-[88dvh] flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-5 dark:border-slate-800">
          <div className="min-w-0">
            <h2 id="commission-combinations-title" className="text-xl font-bold tracking-tight">Combinaciones de comisiones</h2>
            <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
              {activeSlot.label} · sin cruces, traslados imposibles ni bloqueos.
              {pinnedCommissions.length > 0 ? " Las comisiones fijadas se mantienen." : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Cerrar combinaciones de comisiones"
            className={`grid size-9 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-slate-400 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 ${FOCUS}`}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {!result || result.combinations.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 px-5 py-8 text-center dark:border-slate-700">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">No hay combinaciones compatibles</p>
              <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
                Probá liberar una comisión fijada, quitar un bloqueo o mover una materia a otro cuatrimestre.
              </p>
            </div>
          ) : (
            <>
              <p className="mb-3 text-xs leading-5 text-slate-600 dark:text-slate-400">
                {result.truncated
                  ? `Mostramos las ${result.combinations.length} mejores combinaciones compatibles; hay más disponibles.`
                  : `Encontramos ${result.combinations.length} ${result.combinations.length === 1 ? "combinación compatible" : "combinaciones compatibles"}.`}
                {" "}Están ordenadas por parecido con tu elección actual, menos días de clase y menos huecos.
              </p>
              <ul className="space-y-3">
                {result.combinations.map((combination, index) => {
                  const key = combinationKey(combination.selections, index);
                  const isCurrent = schedulableRows.every((row) =>
                    currentSelections[row.course.id] === combination.selections[row.course.id],
                  );
                  return (
                    <li
                      key={key}
                      data-testid={`commission-combination-${index + 1}`}
                      className={`rounded-xl border p-3 ${isCurrent ? "border-blue-300 bg-blue-50/60 dark:border-blue-800 dark:bg-blue-950/40" : "border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900/60"}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            Combinación {index + 1}
                          </span>
                          {isCurrent ? (
                            <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800 dark:bg-blue-900 dark:text-blue-200">
                              Actual
                            </span>
                          ) : null}
                          {combination.noSeats > 0 ? (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                              Sin cupo
                            </span>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          disabled={isCurrent}
                          onClick={() => {
                            applyCommissionCombination(combination.selections);
                            setOpen(false);
                            setFeedback(isCurrent
                              ? "Esa combinación ya estaba aplicada."
                              : "Aplicamos la combinación de comisiones.");
                          }}
                          className={`inline-flex min-h-9 items-center rounded-lg px-3 text-xs font-semibold transition disabled:cursor-not-allowed disabled:border disabled:disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 ${FOCUS} ${
                            isCurrent
                              ? ""
                              : "bg-blue-700 text-white hover:bg-blue-800"
                          }`}
                        >
                          {isCurrent ? "Combinación actual" : "Usar esta combinación"}
                        </button>
                      </div>
                      <p className="mt-1 text-[11px] leading-4 text-slate-500 dark:text-slate-400">
                        {combination.days} {combination.days === 1 ? "día" : "días"} con clases
                        <span className="mx-1.5 text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                        {combination.gapMinutes} min libres entre clases
                        <span className="mx-1.5 text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                        {combination.changed} {combination.changed === 1 ? "cambio" : "cambios"} respecto de tu elección
                      </p>
                      <ul className="mt-2 grid gap-1 text-[11px] leading-5 text-slate-600 dark:text-slate-300 sm:grid-cols-2">
                        {schedulableRows.map((row) => {
                          const commissionId = combination.selections[row.course.id];
                          const commission = row.offering?.commissions.find((item) => item.id === commissionId);
                          if (!commission) return null;
                          return (
                            <li key={row.course.id} className="min-w-0">
                              <span className="font-mono text-[10px] font-semibold text-slate-500 dark:text-slate-400">{row.course.id}</span>{" "}
                              <span className="font-semibold text-slate-800 dark:text-slate-100">{row.course.nombre}</span>
                              <span className="block truncate" title={formatCommission(commission)}>
                                {formatCommission(commission)}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </li>
                  );
                })}
              </ul>
              {result.truncated && limit < 100 ? (
                <div className="mt-4 flex justify-center">
                  <button
                    type="button"
                    onClick={showMore}
                    className={`inline-flex min-h-10 items-center rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition hover:border-slate-400 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-500 dark:hover:text-white ${FOCUS}`}
                  >
                    Ver más combinaciones
                  </button>
                </div>
              ) : null}
            </>
          )}
        </div>
        </div>
      </Modal>
    </div>
  );
}
