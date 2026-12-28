"use client";

import { useMemo, useRef, useState } from "react";
import { Plus, Search, X } from "lucide-react";

import { Modal } from "@/components/Modal";
import { MAX_CREDITS, usePlanner } from "@/components/PlannerProvider";
import type { MateriaPlan } from "@/types/plan";

interface AddCourseModalProps {
  open: boolean;
  onClose: () => void;
}

export function AddCourseModal({ open, onClose }: AddCourseModalProps) {
  const {
    materias, progreso, activeSlot, activeSlotId, activeCredits, plannedIds,
    eligibility, hydrated, scheduleError, moveCourse, setError, error,
  } = usePlanner();
  const [search, setSearch] = useState("");
  const [showAll, setShowAll] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const available = useMemo(() => {
    const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es");
    const term = normalize(search.trim());
    return materias
      // Regulares y aprobadas ya no se cursan: solo vuelven si las pasás a pendiente.
      .filter((materia) => {
        const status = progreso[materia.id] ?? "pendiente";
        return status !== "aprobada" && status !== "regular";
      })
      .filter((materia) => !plannedIds.has(materia.id))
      .filter((materia) => showAll || materia.estadoOferta !== "inactiva")
      .filter(
        (materia) =>
          showAll ||
          eligibility[materia.id]?.ready ||
          progreso[materia.id] === "cursando",
      )
      .filter(
        (materia) =>
          !term ||
          normalize(materia.id).includes(term) ||
          normalize(materia.nombre).includes(term),
      )
      .sort((left, right) => {
        const leftScore = eligibility[left.id]?.ready ? 0 : 1;
        const rightScore = eligibility[right.id]?.ready ? 0 : 1;
        if (leftScore !== rightScore) return leftScore - rightScore;
        if (left.cuatrimestre !== right.cuatrimestre) return left.cuatrimestre - right.cuatrimestre;
        return left.id.localeCompare(right.id);
      });
  }, [materias, eligibility, plannedIds, progreso, search, showAll]);

  // Agrupamos por año del plan y, dentro de cada uno, por cuatrimestre.
  const grouped = useMemo(() => {
    const byYear = new Map<number, Map<number, MateriaPlan[]>>();
    for (const materia of available) {
      const term = materia.cuatrimestre;
      const year = Math.ceil(term / 2);
      const terms = byYear.get(year) ?? new Map<number, MateriaPlan[]>();
      const courses = terms.get(term) ?? [];
      courses.push(materia);
      terms.set(term, courses);
      byYear.set(year, terms);
    }
    return [...byYear.entries()]
      .sort(([left], [right]) => left - right)
      .map(([year, terms]) => ({
        year,
        total: [...terms.values()].reduce((sum, courses) => sum + courses.length, 0),
        terms: [...terms.entries()].sort(([left], [right]) => left - right),
      }));
  }, [available]);

  const close = () => {
    setError(null);
    setSearch("");
    setShowAll(false);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      labelledBy="add-course-title"
      initialFocusRef={searchRef}
      className="m-auto w-[calc(100%-2rem)] max-w-2xl rounded-3xl p-0"
    >
      <div className="flex max-h-[85dvh] flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id="add-course-title" className="text-xl font-semibold text-slate-950">Agregar materia</h2>
            <p className="mt-1 text-xs text-slate-500">{activeSlot?.label}</p>
          </div>
          <button
            type="button"
            onClick={close}
            className="grid size-10 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-slate-400 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            aria-label="Cerrar"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="shrink-0 space-y-3 border-b border-slate-200 px-5 py-4">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchRef}
              type="search"
              aria-label="Buscar materias para agregar al plan"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar por nombre o código"
              autoComplete="off"
              enterKeyHint="search"
              className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div role="group" className="grid grid-cols-2 rounded-xl bg-slate-100 p-1" aria-label="Filtrar materias disponibles">
              <button type="button" onClick={() => setShowAll(false)} aria-pressed={!showAll} className={`min-h-9 rounded-lg px-3 text-xs font-bold ${!showAll ? "bg-white text-slate-950 shadow-sm" : "text-slate-500"}`}>
                Cursables
              </button>
              <button type="button" onClick={() => setShowAll(true)} aria-pressed={showAll} className={`min-h-9 rounded-lg px-3 text-xs font-bold ${showAll ? "bg-white text-slate-950 shadow-sm" : "text-slate-500"}`}>
                Todas
              </button>
            </div>
            <div className="flex items-center gap-3">
              <p className="text-xs font-semibold text-slate-500">{available.length} para agregar</p>
              {search ? <button type="button" onClick={() => setSearch("")} className="text-xs font-bold text-blue-700">Limpiar</button> : null}
            </div>
          </div>
          <p className="text-[11px] leading-5 text-slate-500">“Según tu plan” asume aprobar cuatris anteriores; correlativas del mismo cuatri no cuentan.</p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="p-4 sm:p-5">
            {scheduleError ? (
              <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900" role="status">
                No pudimos cargar los horarios. Podés agregar la materia y elegir la comisión cuando estén disponibles.
              </p>
            ) : null}
            {error ? <p className="mb-3 rounded-xl bg-rose-50 p-3 text-xs leading-5 text-rose-700" role="alert">{error}</p> : null}
            {available.length > 0 ? (
              <div className="space-y-6">
                {grouped.map(({ year, total, terms }) => (
                  <section key={year} aria-labelledby={`add-year-${year}`}>
                    <div className="sticky top-0 z-10 -mx-4 mb-3 flex items-baseline justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2 sm:-mx-5 sm:px-5">
                      <h3 id={`add-year-${year}`} className="text-sm font-semibold text-slate-950">Año {year}</h3>
                      <span className="text-[11px] font-semibold text-slate-500">
                        {total} {total === 1 ? "materia" : "materias"}
                      </span>
                    </div>
                    <div className="space-y-4">
                      {terms.map(([term, courses]) => (
                        <div key={term} aria-label={`${term % 2 === 1 ? "1.er" : "2.º"} cuatrimestre de año ${year}`}>
                          <div className="mb-2 flex items-baseline justify-between gap-2">
                            <h4 className="text-xs font-semibold text-slate-600">
                              {term % 2 === 1 ? "1.er" : "2.º"} cuatrimestre
                            </h4>
                            <span className="text-[11px] text-slate-500">
                              {courses.length} {courses.length === 1 ? "materia" : "materias"}
                            </span>
                          </div>
                          <div className="grid gap-2 sm:grid-cols-2">
                            {courses.map((materia) => {
                              const readiness = eligibility[materia.id];
                              const ready = readiness?.ready;
                              const exceedsCredits = activeCredits + materia.creditos > MAX_CREDITS;
                              return (
                                <div key={`available-${materia.id}`} className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-mono text-[10px] font-semibold text-slate-500">{materia.id}</span>
                                      <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${ready ? "bg-indigo-100 text-indigo-700" : "bg-slate-100 text-slate-500"}`}>
                                        {materia.estadoOferta === "inactiva" ? "Oferta inactiva" : ready ? readiness.projected ? "Según tu plan" : "Podés cursar" : "Revisar requisitos"}
                                      </span>
                                    </div>
                                    <p className="mt-1 text-sm font-semibold leading-snug text-slate-900">{materia.nombre}</p>
                                    <p className="mt-1 text-xs text-slate-500">{materia.creditos} cr{exceedsCredits ? " · No entra en este cuatri" : ""}</p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => moveCourse(materia.id, activeSlotId)}
                                    disabled={!hydrated || exceedsCredits}
                                    title={exceedsCredits ? `Máximo ${MAX_CREDITS} créditos por cuatrimestre` : undefined}
                                    className="grid size-10 shrink-0 place-items-center rounded-lg bg-blue-700 text-white transition hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
                                    aria-label={`Agregar ${materia.nombre} a ${activeSlot?.label}`}
                                  >
                                    <Plus className="size-4" aria-hidden="true" />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-xs text-slate-500">
                Sin materias. Probá “Todas” o cambiá la búsqueda.
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
