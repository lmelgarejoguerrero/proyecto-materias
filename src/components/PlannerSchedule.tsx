"use client";

import { useState, type CSSProperties } from "react";
import { AlertTriangle, CalendarClock, CalendarDays, CheckCircle2, ChevronDown, ExternalLink, List, RefreshCw } from "lucide-react";

import {
  detectBlockOverlaps,
  detectScheduleConflicts,
  formatMeeting,
  formatMeetingLocation,
  isAsynchronousMeeting,
  isValidScheduleMeeting,
  layoutScheduleEvents,
  timeToMinutes,
} from "@/lib/scheduleUtils";
import { assignScheduleColors, SCHEDULE_COLORS } from "@/lib/scheduleColors";
import type { PlannerScheduleEvent, ScheduleBlock } from "@/types/schedule";

const DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
const DAY_LABELS: Record<string, string> = {
  MONDAY: "Lunes", TUESDAY: "Martes", WEDNESDAY: "Miércoles", THURSDAY: "Jueves",
  FRIDAY: "Viernes", SATURDAY: "Sábado", SUNDAY: "Domingo",
};
const HOUR_HEIGHT = 56;
const MIN_VISIBLE_HOURS = 5;
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:focus-visible:outline-blue-400";
// El conflicto se marca con un anillo rojo: el color de fondo sigue siendo el de la materia
// para que la misma materia se vea igual en todos sus días y no se confunda con otra.
const CONFLICT_RING = "ring-2 ring-rose-500/85 dark:ring-rose-400/85";
const BLOCK_OVERLAP_RING = "ring-2 ring-amber-400/70";

interface EventSurfaceOptions {
  hasBlockOverlap: boolean;
  colorIndex: number | undefined;
}

function eventSurfaceStyle({ hasBlockOverlap, colorIndex }: EventSurfaceOptions): CSSProperties {
  const colorName = SCHEDULE_COLORS[colorIndex ?? 0];
  const paper = `var(--schedule-${colorName}-paper)`;
  return {
    backgroundColor: hasBlockOverlap
      ? `color-mix(in oklab, ${paper} 68%, transparent)`
      : paper,
    borderColor: `var(--schedule-${colorName}-border)`,
    color: `var(--schedule-${colorName}-ink)`,
  };
}

interface PlannerScheduleProps {
  events: PlannerScheduleEvent[];
  blocks?: ScheduleBlock[];
  activeLabel: string;
  subjectsCount: number;
  selectedCount: number;
  referenceCount: number;
  loading: boolean;
  sourceError: string | null;
  onRetry?: () => void;
  onSelectCourses?: () => void;
  standalone?: boolean;
}

export function PlannerSchedule({
  events, blocks = [], activeLabel, subjectsCount, selectedCount, referenceCount, loading, sourceError,
  onRetry, onSelectCourses, standalone = false,
}: PlannerScheduleProps) {
  const [view, setView] = useState<"semana" | "agenda">("semana");
  const validEvents = events.filter(isValidScheduleMeeting);
  const validBlocks = blocks.filter((block) => {
    const start = timeToMinutes(block.from);
    const end = timeToMinutes(block.to);
    return DAYS.includes(block.day) && Number.isFinite(start) && Number.isFinite(end) && start < end;
  });
  const scheduled = validEvents.filter((event) => !isAsynchronousMeeting(event));
  const asynchronous = validEvents.filter(isAsynchronousMeeting);
  const colorByCourse = assignScheduleColors(scheduled.map((event) => event.courseId));
  const conflicts = detectScheduleConflicts(validEvents);
  const conflictedIds = new Set(conflicts.flatMap((conflict) => conflict.eventIds));
  const overlapConflictIds = new Set(
    conflicts.filter((conflict) => conflict.kind === "overlap").flatMap((conflict) => conflict.eventIds),
  );
  const commuteConflictIds = new Set(
    conflicts.filter((conflict) => conflict.kind === "commute").flatMap((conflict) => conflict.eventIds),
  );
  const overlapConflictCount = conflicts.filter((conflict) => conflict.kind === "overlap").length;
  const commuteConflictCount = conflicts.filter((conflict) => conflict.kind === "commute").length;
  const conflictSummary = (eventId: string) => {
    const overlap = overlapConflictIds.has(eventId);
    const commute = commuteConflictIds.has(eventId);
    if (overlap && commute) return "Cruce de horario y traslado insuficiente entre sedes";
    if (commute) return "Traslado insuficiente entre sedes";
    return "Cruce de horario";
  };
  const blockOverlaps = detectBlockOverlaps(validEvents, validBlocks);
  const blockOverlapIds = new Set(blockOverlaps.map((overlap) => overlap.eventId));
  const blockLabelsByEvent = new Map<string, string[]>();
  for (const overlap of blockOverlaps) {
    const labels = blockLabelsByEvent.get(overlap.eventId) ?? [];
    if (!labels.includes(overlap.blockLabel)) labels.push(overlap.blockLabel);
    blockLabelsByEvent.set(overlap.eventId, labels);
  }
  const layout = layoutScheduleEvents(scheduled);
  const visibleDays = DAYS.filter((day, index) =>
    index < 5 || scheduled.some((event) => event.day === day) || validBlocks.some((block) => block.day === day),
  );
  const agendaDays = DAYS.filter((day) =>
    scheduled.some((event) => event.day === day) || validBlocks.some((block) => block.day === day),
  );
  const rangeStarts = [
    ...scheduled.map((event) => timeToMinutes(event.time_from)),
    ...validBlocks.map((block) => timeToMinutes(block.from)),
  ];
  const rangeEnds = [
    ...scheduled.map((event) => timeToMinutes(event.time_to)),
    ...validBlocks.map((block) => timeToMinutes(block.to)),
  ];
  const earliestMinute = rangeStarts.length > 0 ? Math.min(...rangeStarts) : 8 * 60;
  const latestMinute = rangeEnds.length > 0 ? Math.max(...rangeEnds) : 13 * 60;
  const earliestHour = Math.floor(earliestMinute / 60);
  const latestHour = Math.ceil(latestMinute / 60);
  const firstHour = Math.max(0, earliestHour > 9 ? earliestHour - 1 : Math.min(8, earliestHour));
  const lastHour = Math.min(24, Math.max(firstHour + MIN_VISIBLE_HOURS, latestHour + (latestHour < 18 ? 1 : 0)));
  const minutes = (lastHour - firstHour) * 60;
  const bodyHeight = (lastHour - firstHour) * HOUR_HEIGHT;
  const hours = scheduled.reduce((total, event) => total + timeToMinutes(event.time_to) - timeToMinutes(event.time_from), 0) / 60;
  const gridColumns = `3.5rem repeat(${visibleDays.length}, minmax(0, 1fr))`;
  const eventById = new Map(events.map((event) => [event.id, event]));

  if (loading && subjectsCount > 0 && events.length === 0) {
    return (
      <div role="status" className="grid min-h-[18rem] place-items-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-6 text-center">
        <div>
          <RefreshCw className="mx-auto size-6 animate-spin text-blue-700" aria-hidden="true" />
          <p className="mt-3 text-sm font-semibold text-slate-800">Actualizando horarios…</p>
          <p className="mt-1 text-xs text-slate-500">Podés seguir organizando tus materias mientras tanto.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {subjectsCount > 0 ? (
          <p className="text-xs text-slate-500">
            {standalone ? null : (
              <>
                <span className="font-semibold text-slate-800">Horario</span>
                <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
              </>
            )}
            {selectedCount} de {subjectsCount} con comisión
            {hours > 0 ? (
              <>
                <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
                {hours.toLocaleString("es-AR", { maximumFractionDigits: 1 })} h semanales
              </>
            ) : null}
          </p>
        ) : standalone ? null : <span className="text-xs font-semibold text-slate-800">Horario</span>}
        <div className="flex flex-wrap items-center gap-2">
          {conflicts.length > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700">
              <AlertTriangle className="size-3.5" />{" "}
              {overlapConflictCount > 0 && commuteConflictCount > 0
                ? `${overlapConflictCount} cruce${overlapConflictCount === 1 ? "" : "s"} · ${commuteConflictCount} traslado${commuteConflictCount === 1 ? "" : "s"} entre sedes`
                : overlapConflictCount > 0
                  ? `${overlapConflictCount} cruce${overlapConflictCount === 1 ? "" : "s"}`
                  : `${commuteConflictCount} traslado${commuteConflictCount === 1 ? "" : "s"} entre sedes`}
            </span>
          ) : selectedCount > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700">
              <CheckCircle2 className="size-3.5" /> Sin cruces detectados
            </span>
          ) : null}
          {blockOverlaps.length > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800">
              <AlertTriangle className="size-3.5" /> {blockOverlaps.length} en bloqueo
            </span>
          ) : null}
          {scheduled.length > 0 || validBlocks.length > 0 ? (
            <div role="group" className="flex rounded-xl bg-slate-100 p-1" aria-label="Formato del horario">
              <button type="button" onClick={() => setView("semana")} aria-pressed={view === "semana"} className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-bold ${FOCUS} ${view === "semana" ? "bg-white text-blue-700 shadow-sm" : "text-slate-500"}`}><CalendarDays className="size-3.5" aria-hidden="true" /> Semana</button>
              <button type="button" onClick={() => setView("agenda")} aria-pressed={view === "agenda"} className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-bold ${FOCUS} ${view === "agenda" ? "bg-white text-blue-700 shadow-sm" : "text-slate-500"}`}><List className="size-3.5" aria-hidden="true" /> Agenda</button>
            </div>
          ) : null}
        </div>
      </div>

      {sourceError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
          <p><strong>No pudimos actualizar los horarios.</strong> {sourceError}</p>
          {onRetry ? <button type="button" onClick={onRetry} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-white px-3 font-bold disabled:opacity-50"><RefreshCw className="size-3.5" /> Reintentar</button> : null}
        </div>
      ) : null}

      {referenceCount > 0 ? (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>{referenceCount} {referenceCount === 1 ? "materia usa" : "materias usan"} horarios de otra oferta publicada como referencia. Confirmalos cuando se publique la oferta de este período.</span>
        </div>
      ) : null}

      {conflicts.length > 0 ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3" aria-live="polite">
          <p className="text-xs font-bold text-rose-700">Revisá estas comisiones</p>
          <ul className="mt-2 space-y-1.5 text-xs leading-5 text-rose-700">
            {conflicts.map((conflict) => {
              const first = eventById.get(conflict.eventIds[0]);
              const second = eventById.get(conflict.eventIds[1]);
              if (conflict.kind === "commute") {
                return (
                  <li key={`${conflict.eventIds.join(":")}:commute`}>
                    <strong>Traslado entre sedes · {DAY_LABELS[conflict.day]}:</strong>{" "}
                    {first?.courseName} ({first?.building || "sin sede"}, {first?.time_from.slice(0, 5)}–{first?.time_to.slice(0, 5)}) y {second?.courseName} ({second?.building || "sin sede"}, {second?.time_from.slice(0, 5)}–{second?.time_to.slice(0, 5)}) — {conflict.gapMinutes === 0 ? "no tenés tiempo" : `tenés ${conflict.gapMinutes} min`} para trasladarte; necesitás al menos {conflict.requiredGapMinutes} min.
                  </li>
                );
              }
              return (
                <li key={conflict.eventIds.join(":")}>
                  <strong>{DAY_LABELS[conflict.day]} {conflict.from}–{conflict.to}:</strong>{" "}
                  {conflict.eventIds.map((id) => eventById.get(id)?.courseName).join(" y ")}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {blockOverlaps.length > 0 ? (
        <details className="group rounded-xl border border-amber-200 bg-amber-50">
          <summary className={`flex min-h-10 list-none cursor-pointer items-center justify-between gap-2 rounded-xl px-3 text-xs font-bold text-amber-900 ${FOCUS}`}>
            <span className="flex items-center gap-1.5">
              <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
              {blockOverlaps.length === 1 ? "1 materia coincide con tus bloqueos" : `${blockOverlaps.length} materias coinciden con tus bloqueos`}
            </span>
            <ChevronDown className="size-4 shrink-0 text-amber-800 transition group-open:rotate-180" aria-hidden="true" />
          </summary>
          <ul className="space-y-1.5 border-t border-amber-200/70 px-3 py-2.5 text-xs leading-5 text-amber-900" aria-live="polite">
            {blockOverlaps.map((overlap) => (
              <li key={`${overlap.eventId}:${overlap.blockId}:${overlap.from}`}>
                <strong>{DAY_LABELS[overlap.day]} {overlap.from}–{overlap.to}:</strong>{" "}
                {eventById.get(overlap.eventId)?.courseName ?? "Materia"} coincide con “{overlap.blockLabel}”.
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {events.length === 0 && validBlocks.length === 0 ? (
        <div className="grid min-h-[18rem] place-items-center rounded-xl border border-dashed border-slate-300 px-6 text-center">
          <div className="max-w-sm">
            <CalendarClock className="mx-auto size-8 text-slate-400" aria-hidden="true" />
            <p className="mt-3 text-sm font-semibold text-slate-800">{subjectsCount === 0 ? "Tu semana empieza con una materia" : "Elegí una comisión para ver tu semana"}</p>
            <p className="mt-2 text-xs leading-5 text-slate-500">{subjectsCount === 0 ? "Agregá las materias que querés cursar en este cuatrimestre y después elegí sus comisiones." : standalone ? "Elegí la comisión de cada materia para armar tu semana." : "En Materias vas a encontrar los días, horarios y cupos publicados para cada comisión."}</p>
            {onSelectCourses && (!standalone || subjectsCount > 0) ? <button type="button" onClick={onSelectCourses} className={`mt-4 min-h-10 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white hover:bg-blue-800 ${standalone ? "" : "xl:hidden"}`}>{subjectsCount === 0 ? "Agregar materias" : standalone ? "Elegir comisiones" : "Ir a materias"}</button> : null}
          </div>
        </div>
      ) : (
        <>
          {scheduled.length > 0 || validBlocks.length > 0 ? (
            view === "semana" ? (
              <div>
                {scheduled.length === 0 ? (
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    <span>Todavía no agregaste materias. Tus bloqueos ya están marcados.</span>
                    {onSelectCourses ? <button type="button" onClick={onSelectCourses} className="font-bold text-blue-700 hover:underline">Agregar materias</button> : null}
                  </div>
                ) : null}
                <p className="mb-2 text-[11px] text-slate-500 sm:hidden">Deslizá para ver la semana o usá Agenda.</p>
                <div tabIndex={0} role="region" aria-label={`Calendario semanal: ${activeLabel}`} className={`${standalone ? "" : "max-h-[32rem]"} overflow-auto overscroll-contain rounded-xl border border-slate-200 bg-white focus-visible:outline-2 focus-visible:outline-blue-600`}>
                  <div style={{ minWidth: `${56 + visibleDays.length * 96}px` }}>
                    <div className="sticky top-0 z-20 grid border-b border-slate-200 bg-white" style={{ gridTemplateColumns: gridColumns }}>
                      <div className="sticky left-0 z-30 border-r border-slate-200 bg-white" />
                      {visibleDays.map((day) => <div key={day} className="border-r border-slate-200 px-2 py-3 text-center text-xs font-bold text-slate-700 last:border-r-0">{DAY_LABELS[day]}</div>)}
                    </div>
                    <div className="grid" style={{ gridTemplateColumns: gridColumns }}>
                      <div className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50" style={{ height: bodyHeight }}>
                        {Array.from({ length: lastHour - firstHour }, (_, index) => (
                          <span key={index} className="absolute right-2 font-mono text-[10px] text-slate-500" style={{ top: index * HOUR_HEIGHT + 4 }}>{(firstHour + index).toString().padStart(2, "0")}:00</span>
                        ))}
                      </div>
                      {visibleDays.map((day) => (
                        <div
                          key={day}
                          className="relative border-r border-slate-200 last:border-r-0"
                          style={{
                            height: bodyHeight,
                            backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${HOUR_HEIGHT - 1}px, rgb(226 232 240 / 0.8) ${HOUR_HEIGHT - 1}px, rgb(226 232 240 / 0.8) ${HOUR_HEIGHT}px)`,
                          }}
                        >
                          {validBlocks
                            .filter((block) => block.day === day)
                            .sort((left, right) => timeToMinutes(left.from) - timeToMinutes(right.from))
                            .map((block) => {
                              const start = timeToMinutes(block.from);
                              const end = timeToMinutes(block.to);
                              return (
                                <div
                                  key={block.id}
                                  aria-hidden="true"
                                  className="schedule-block pointer-events-none absolute z-0 overflow-hidden rounded-lg border px-1.5 py-1 text-[10px] leading-tight"
                                  style={{ top: `${((start - firstHour * 60) / minutes) * 100}%`, height: `${((end - start) / minutes) * 100}%`, left: "3px", right: "3px" }}
                                >
                                  <p className="truncate font-bold text-amber-900">{block.label || "Ocupado"}</p>
                                  <p className="font-mono text-[9px] text-amber-800">{block.from}–{block.to}</p>
                                </div>
                              );
                            })}
                          {scheduled.filter((event) => event.day === day).map((event) => {
                            const start = timeToMinutes(event.time_from);
                            const end = timeToMinutes(event.time_to);
                            const duration = end - start;
                            const compact = duration <= 75;
                            const position = layout.get(event.id) ?? { index: 0, count: 1 };
                            const conflicted = conflictedIds.has(event.id);
                            const hasBlockOverlap = blockOverlapIds.has(event.id);
                            const blockLabels = blockLabelsByEvent.get(event.id) ?? [];
                            const location = formatMeetingLocation(event);
                            const colorIndex = colorByCourse.get(event.courseId);
                            const colorName = SCHEDULE_COLORS[colorIndex ?? 0];
                            return (
                              <div
                                key={event.id}
                                tabIndex={0}
                                data-course-id={event.courseId}
                                data-block-overlap={hasBlockOverlap ? "true" : undefined}
                                data-conflict={conflicted ? "true" : undefined}
                                data-event-color={colorName}
                                className={`absolute z-10 overflow-hidden rounded-lg border p-1.5 text-[11px] leading-tight shadow-sm focus:z-30 focus:overflow-visible focus:outline-2 focus:outline-blue-600 ${conflicted ? CONFLICT_RING : hasBlockOverlap ? BLOCK_OVERLAP_RING : ""}`}
                                style={{
                                  top: `${((start - firstHour * 60) / minutes) * 100}%`,
                                  height: `${((end - start) / minutes) * 100}%`,
                                  left: `calc(${position.index * 100 / position.count}% + 3px)`,
                                  width: `calc(${100 / position.count}% - 6px)`,
                                  ...eventSurfaceStyle({ hasBlockOverlap, colorIndex }),
                                }}
                                title={`${event.courseName} · Comisión ${event.commissionName} · ${formatMeeting(event)}${blockLabels.length ? ` · Bloqueo: ${blockLabels.join(", ")}` : ""}`}
                                aria-label={`${event.courseName}, comisión ${event.commissionName}, ${formatMeeting(event)}${hasBlockOverlap ? `, coincide con bloqueo ${blockLabels.join(", ")}` : ""}${conflicted ? `, ${conflictSummary(event.id).toLocaleLowerCase("es")}` : ""}`}
                              >
                                <p className="font-mono text-[10px] font-bold">{event.courseId}</p>
                                <p className={`mt-0.5 line-clamp-1 text-[10px] font-semibold ${compact ? "" : "sm:line-clamp-2 sm:text-[11px]"}`}>{event.courseName}</p>
                                <p className="mt-0.5 font-mono text-[10px]">{event.time_from.slice(0, 5)}–{event.time_to.slice(0, 5)}</p>
                                {!compact ? <p className="mt-0.5 truncate text-[10px] opacity-75">Com. {event.commissionName}{location ? ` · ${location}` : ""}</p> : null}
                                {hasBlockOverlap && !compact ? <p className="mt-0.5 truncate text-[10px] font-bold text-amber-900">Bloqueo: {blockLabels.join(", ")}</p> : null}
                              </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {agendaDays.map((day) => (
                  <section key={day}>
                    <h3 className="mb-2 text-xs font-bold text-slate-500">{DAY_LABELS[day]}</h3>
                    <div className="space-y-2">
                      {validBlocks
                        .filter((block) => block.day === day)
                        .sort((left, right) => timeToMinutes(left.from) - timeToMinutes(right.from))
                        .map((block) => (
                          <article key={`block-${block.id}`} className="schedule-block flex gap-3 rounded-xl border p-3 text-amber-900">
                            <p className="shrink-0 font-mono text-xs font-semibold">{block.from}<span className="mt-1 block font-normal opacity-60">{block.to}</span></p>
                            <div><h4 className="text-sm font-semibold">Bloqueo · {block.label || "Ocupado"}</h4><p className="mt-1 text-xs opacity-75">Horario reservado</p></div>
                          </article>
                        ))}
                      {scheduled.filter((event) => event.day === day).sort((left, right) => timeToMinutes(left.time_from) - timeToMinutes(right.time_from)).map((event) => {
                        const conflicted = conflictedIds.has(event.id);
                        const hasBlockOverlap = blockOverlapIds.has(event.id);
                        const blockLabels = blockLabelsByEvent.get(event.id) ?? [];
                        const colorIndex = colorByCourse.get(event.courseId);
                        const colorName = SCHEDULE_COLORS[colorIndex ?? 0];
                        return (
                          <article key={event.id} data-course-id={event.courseId} data-block-overlap={hasBlockOverlap ? "true" : undefined} data-conflict={conflicted ? "true" : undefined} data-event-color={colorName} className={`flex gap-3 rounded-xl border p-3 ${conflicted ? CONFLICT_RING : hasBlockOverlap ? BLOCK_OVERLAP_RING : ""}`} style={eventSurfaceStyle({ hasBlockOverlap, colorIndex })}>
                            <p className="shrink-0 font-mono text-xs font-semibold">{event.time_from.slice(0, 5)}<span className="mt-1 block font-normal opacity-60">{event.time_to.slice(0, 5)}</span></p>
                            <div><h4 className="text-sm font-semibold">{event.courseName}</h4><p className="mt-1 text-xs opacity-75">{event.courseId} · Comisión {event.commissionName} · {formatMeetingLocation(event) || "Aula por confirmar"}</p>{conflicted ? <p className="mt-1 text-xs font-bold">{conflictSummary(event.id)}</p> : null}{hasBlockOverlap ? <p className="mt-1 text-xs font-bold">Coincide con bloqueo: {blockLabels.join(", ")}</p> : null}</div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )
          ) : null}

          {asynchronous.length > 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-bold text-slate-700">Actividades asincrónicas</p>
              <p className="mt-1 text-xs leading-5 text-slate-500">Sin asistencia en un horario fijo. No se cuentan como cruces.</p>
              <ul className="mt-3 space-y-2">{asynchronous.map((event) => <li key={event.id} className="rounded-lg bg-white px-3 py-2 text-xs text-slate-700"><strong>{event.courseName}</strong> · Comisión {event.commissionName}</li>)}</ul>
            </div>
          ) : null}
        </>
      )}

      <details className="group rounded-xl border border-slate-200 bg-slate-50">
        <summary className={`flex min-h-10 list-none cursor-pointer items-center justify-between gap-2 rounded-xl px-3 text-[11px] font-semibold text-slate-600 ${FOCUS}`}>
          <span>Traslados entre sedes y fuente de horarios</span>
          <ChevronDown className="size-4 shrink-0 text-slate-400 transition group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="space-y-1.5 border-t border-slate-200 px-3 py-2.5 text-[11px] leading-5 text-slate-500">
          <p>Traslados entre sedes: SDF ↔ SDT/SDR requiere 30 min; SDT ↔ SDR, 10 min. Las materias sobre un bloqueo se muestran translúcidas.</p>
          <p className="flex flex-wrap items-center justify-between gap-2">
            <span>Oferta del SGA con respaldo de CEITBA. Confirmá horarios y cupos antes de inscribirte.</span>
            <a href="https://ceitba.org.ar/scheduler/LN?plan=L20" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-blue-700 hover:underline">Consultar CEITBA <ExternalLink className="size-3" /></a>
          </p>
        </div>
      </details>
    </div>
  );
}
