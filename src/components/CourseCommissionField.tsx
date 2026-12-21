"use client";

import { usePlanner } from "@/components/PlannerProvider";
import { formatCommission } from "@/lib/scheduleUtils";
import type { MateriaPlan } from "@/types/plan";
import type { ScheduleOffering } from "@/types/schedule";

interface CourseCommissionFieldProps {
  course: MateriaPlan;
  offering: ScheduleOffering | undefined;
  isReference: boolean;
  loading: boolean;
}

export function CourseCommissionField({
  course,
  offering,
  isReference,
  loading,
}: CourseCommissionFieldProps) {
  const { activeSlotId, commissionSelections, selectCommission } = usePlanner();
  const storedCommission = commissionSelections[activeSlotId]?.[course.id] ?? "";
  const selectedCommission = offering?.commissions.some(
    (commission) => commission.id === storedCommission,
  )
    ? storedCommission
    : "";

  return (
    <label className="block min-w-0">
      <span className="sr-only">Comisión de {course.nombre}</span>
      <select
        value={selectedCommission}
        onChange={(event) => selectCommission(course.id, event.target.value)}
        disabled={loading || !offering || offering.commissions.length === 0}
        className="h-10 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 outline-none focus:border-blue-500 disabled:cursor-not-allowed disabled:text-slate-400"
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
        {offering?.commissions.map((commission) => (
          <option key={commission.id} value={commission.id}>{formatCommission(commission)}</option>
        ))}
      </select>
      {storedCommission && !selectedCommission && !loading ? (
        <span className="mt-1 block text-[10px] leading-4 text-amber-700">
          La comisión guardada cambió o ya no está publicada. Elegí una de la oferta actual.
        </span>
      ) : null}
      {isReference && offering ? (
        <span className="mt-1 block text-[10px] font-semibold text-amber-700">
          Oferta del {offering.period}° cuatrimestre de {offering.year}; usala sólo como referencia.
        </span>
      ) : null}
    </label>
  );
}
