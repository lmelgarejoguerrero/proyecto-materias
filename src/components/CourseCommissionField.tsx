"use client";

import { Pin } from "lucide-react";

import { usePlanner } from "@/components/PlannerProvider";
import { sortCommissionsForDisplay } from "@/lib/commissionScheduler";
import { formatCommission } from "@/lib/scheduleUtils";
import type { MateriaPlan } from "@/types/plan";
import type { ScheduleCommission, ScheduleOffering } from "@/types/schedule";

interface CourseCommissionFieldProps {
  course: MateriaPlan;
  offering: ScheduleOffering | undefined;
  isReference: boolean;
  loading: boolean;
}

function optionPrefix(annotation: { recommended: boolean; block: boolean; overlapsWith: string[]; commuteWith: string[]; noSeats: boolean } | undefined, autoEnabled: boolean): string {
  if (!annotation) return "";
  if (annotation.block) return "En bloqueo · ";
  if (annotation.overlapsWith.length > 0) return "Cruza con otra materia · ";
  if (annotation.commuteWith.length > 0) return "Traslado insuficiente · ";
  if (annotation.noSeats) return "Sin cupo · ";
  if (annotation.recommended && autoEnabled) return "Sugerida · ";
  return "";
}

export function CourseCommissionField({
  course,
  offering,
  isReference,
  loading,
}: CourseCommissionFieldProps) {
  const {
    activeSlotId, commissionSelections, selectCommission, activeCommissionAnnotations, activeAutoEnabled,
    pinnedCommissions, toggleCommissionPin,
  } = usePlanner();
  const storedCommission = commissionSelections[activeSlotId]?.[course.id] ?? "";
  const selectedCommission = offering?.commissions.some(
    (commission) => commission.id === storedCommission,
  )
    ? storedCommission
    : "";
  const annotations = activeCommissionAnnotations[course.id];
  const selectedAnnotation = selectedCommission ? annotations?.[selectedCommission] : undefined;
  const commissions: ScheduleCommission[] = sortCommissionsForDisplay(offering?.commissions ?? [], annotations);
  const issues = selectedAnnotation
    ? [
      selectedAnnotation.block ? "Se superpone con uno de tus bloqueos." : null,
      selectedAnnotation.overlapsWith.length > 0 ? `Se cruza con ${selectedAnnotation.overlapsWith.join(", ")}.` : null,
      selectedAnnotation.commuteWith.length > 0 ? `No alcanza el tiempo de traslado con ${selectedAnnotation.commuteWith.join(", ")}.` : null,
      selectedAnnotation.noSeats ? "La comisión no tiene cupo disponible." : null,
    ].filter((item): item is string => Boolean(item))
    : [];
  const hintId = `commission-hint-${course.id}`;
  const selectId = `commission-select-${course.id}`;
  const pinned = pinnedCommissions.includes(course.id);
  const hasHint = Boolean(
    pinned ||
    (storedCommission && !selectedCommission && !loading) ||
    issues.length > 0 ||
    (selectedAnnotation?.recommended && selectedAnnotation.conflictFree && activeAutoEnabled) ||
    (isReference && offering),
  );

  return (
    <div className="block min-w-0">
      <div className="flex items-start gap-1.5">
        <label htmlFor={selectId} className="sr-only">Comisión de {course.nombre}</label>
        <select
          id={selectId}
          value={selectedCommission}
          onChange={(event) => selectCommission(course.id, event.target.value)}
          disabled={loading || !offering || offering.commissions.length === 0}
          aria-describedby={hasHint ? hintId : undefined}
          className={`h-10 min-w-0 flex-1 rounded-lg border bg-white px-2 text-xs font-semibold text-slate-700 outline-none focus:border-blue-500 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-slate-900 dark:text-slate-200 ${
            issues.length > 0 ? "border-amber-400" : "border-slate-200 dark:border-slate-700"
          }`}
        >
          <option value="">
            {loading
              ? "Cargando horarios…"
              : offering?.commissions.length
                ? isReference
                  ? `Referencia ${offering.period}° ${offering.year} · elegir comisión`
                  : "Elegir comisión"
                : "Horarios todavía no publicados"}
          </option>
          {commissions.map((commission) => (
            <option key={commission.id} value={commission.id}>
              {optionPrefix(annotations?.[commission.id], activeAutoEnabled)}
              {formatCommission(commission)}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => toggleCommissionPin(course.id)}
          disabled={!selectedCommission || loading}
          aria-pressed={pinned}
          aria-label={pinned ? `Liberar comisión de ${course.nombre}` : `Fijar comisión de ${course.nombre}`}
          title={pinned
            ? "La comisión está fijada: el ajuste automático no la cambia. Tocá para liberarla."
            : "Fijar esta comisión para que el ajuste automático no la cambie; las demás se adaptan."}
          className={`grid size-10 shrink-0 place-items-center rounded-lg border transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-40 ${
            pinned
              ? "border-blue-300 bg-blue-50 text-blue-700 hover:border-blue-400 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-200"
              : "border-slate-200 bg-white text-slate-500 hover:border-slate-400 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:border-slate-500 dark:hover:text-white"
          }`}
        >
          <Pin className={`size-3.5 ${pinned ? "fill-current" : ""}`} aria-hidden="true" />
        </button>
      </div>
      <span id={hintId} className="block">
        {pinned ? (
          <span className="mt-1 block text-[11px] leading-4 font-semibold text-blue-700 dark:text-blue-300">
            Comisión fija: el ajuste automático no la cambia.
          </span>
        ) : null}
        {storedCommission && !selectedCommission && !loading ? (
          <span className="mt-1 block text-[11px] leading-4 text-amber-700">
            La comisión guardada cambió o ya no está publicada. Elegí una de la oferta actual.
          </span>
        ) : null}
        {issues.length > 0 ? (
          <span className="mt-1 block text-[11px] leading-4 text-amber-700">{issues.join(" ")}</span>
        ) : null}
        {selectedAnnotation?.recommended && selectedAnnotation.conflictFree && activeAutoEnabled ? (
          <span className="mt-1 block text-[11px] leading-4 font-semibold text-emerald-700">
            Sugerida: sin cruces ni bloqueos.
          </span>
        ) : null}
        {isReference && offering ? (
          <span className="mt-1 block text-[11px] leading-4 font-semibold text-amber-700">
            Oferta del {offering.period}° cuatrimestre de {offering.year}; usala sólo como referencia.
          </span>
        ) : null}
      </span>
    </div>
  );
}
