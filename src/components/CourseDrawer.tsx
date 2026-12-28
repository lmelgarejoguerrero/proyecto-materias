"use client";

import { ArrowRight, Check, CheckCircle2, Circle, Clock3, ExternalLink, LockKeyhole, Play, Undo2, X } from "lucide-react";

import { Modal } from "@/components/Modal";
import { MINOR_COLORES, MINOR_LABELS } from "@/data/minorsMetadata";
import { useForoReviews } from "@/hooks/useForoReviews";
import { cumpleCorrelativa, sumarCreditosAprobados } from "@/lib/planUtils";
import { difficultyLabel, formatReviewScore } from "@/lib/reviewFormat";
import { foroItbaCourseUrl } from "@/lib/scheduleUtils";
import type { EstadoMateria, MateriaPlan, ProgresoMaterias } from "@/types/plan";

interface CourseDrawerProps {
  materia: MateriaPlan | null;
  materias: MateriaPlan[];
  progreso: ProgresoMaterias;
  habilitada: boolean;
  onClose: () => void;
  onSetEstado: (materiaId: string, estado: EstadoMateria) => void;
  onOpenCourse?: (materiaId: string) => void;
  onUndo?: () => void;
}

const ESTADOS: Array<{
  value: EstadoMateria;
  label: string;
  hint: string;
  icon: typeof Circle;
  className: string;
}> = [
  {
    value: "pendiente",
    label: "Pendiente",
    hint: "Todavía no la empezaste",
    icon: Circle,
    className: "border-slate-200 bg-white text-slate-700 hover:border-slate-400",
  },
  {
    value: "cursando",
    label: "Cursando",
    hint: "La estás cursando ahora",
    icon: Play,
    className: "border-blue-200 bg-blue-50 text-blue-800 hover:border-blue-400",
  },
  {
    value: "regular",
    label: "Regular",
    hint: "Cursada aprobada; falta el final",
    icon: Clock3,
    className: "border-amber-200 bg-amber-50 text-amber-800 hover:border-amber-400",
  },
  {
    value: "aprobada",
    label: "Aprobada",
    hint: "Materia finalizada",
    icon: Check,
    className: "border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-400",
  },
];

export function CourseDrawer({
  materia,
  materias,
  progreso,
  habilitada,
  onClose,
  onSetEstado,
  onOpenCourse,
  onUndo,
}: CourseDrawerProps) {
  const { courses: foroReviews, loading: reviewsLoading, error: reviewsError, retry: retryReviews } = useForoReviews(materia ? [materia.id] : []);
  if (!materia) return null;

  const reviews = foroReviews[materia.id];
  const reviewsUrl = reviews?.url ?? foroItbaCourseUrl(materia.id, materia.nombre);
  const reviewComments = reviews?.reviews.filter((review) => review.comment) ?? [];
  const estado = progreso[materia.id] ?? "pendiente";
  const approvedCredits = sumarCreditosAprobados(materias, progreso);
  const missingCredits = Math.max(0, materia.creditosRequeridos - approvedCredits);
  const dependents = materias.filter((item) => item.correlativas.includes(materia.id));
  const mapa = new Map(materias.map((item) => [item.id, item]));
  const correlativas = materia.correlativas.map((id) => ({
    id,
    materia: mapa.get(id),
    estado: progreso[id] ?? "pendiente",
  }));

  return (
    <Modal
      open={true}
      onClose={onClose}
      labelledBy="course-drawer-title"
      className="course-dialog fixed bottom-0 left-auto right-0 top-auto m-0 max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-3xl bg-[#fbfbfd] md:bottom-0 md:top-0 md:h-dvh md:max-h-dvh md:max-w-[30rem] md:rounded-none md:rounded-l-3xl"
    >
        <div className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-[#fbfbfd]/95 px-5 py-4 backdrop-blur">
          <div>
            <p className="font-mono text-xs font-semibold tracking-wide text-blue-700">{materia.id}</p>
            <p className="mt-0.5 text-xs text-slate-500">{materia.creditos} créditos</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid size-10 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-slate-400 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            aria-label="Cerrar materia"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="space-y-7 p-5 sm:p-6">
          <div>
            <div className="flex flex-wrap gap-2">
              <span
                className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                  materia.estadoOferta === "inactiva"
                    ? "bg-slate-200 text-slate-600"
                    : "bg-emerald-100 text-emerald-800"
                }`}
              >
                {materia.estadoOferta === "inactiva" ? "Oferta inactiva" : "Oferta vigente"}
              </span>
              {habilitada && estado === "pendiente" ? (
                <span className="rounded-full bg-blue-100 px-2.5 py-1 text-xs font-semibold text-blue-800">
                  La podés cursar
                </span>
              ) : null}
            </div>
            <h2 id="course-drawer-title" className="mt-3 text-2xl font-semibold leading-tight text-slate-950">
              {materia.nombre}
            </h2>
          </div>

          <section>
            <p className="text-xs font-medium text-slate-500">Tu estado</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 md:grid-cols-1">
              {ESTADOS.map((item) => {
                const Icon = item.icon;
                const activo = estado === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => onSetEstado(materia.id, item.value)}
                    aria-pressed={activo}
                    className={`flex min-h-16 items-center gap-3 rounded-2xl border px-4 py-3 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${item.className} ${
                      activo ? "ring-2 ring-[var(--color-accent)] ring-offset-2 ring-offset-[var(--color-paper)]" : ""
                    }`}
                  >
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white/80">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <span>
                      <span className="block text-sm font-bold">{item.label}</span>
                      <span className="mt-0.5 block text-xs opacity-75">{item.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            {onUndo ? <div role="status" className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-slate-100 px-3 py-2"><span className="inline-flex items-center gap-2 text-xs text-slate-600"><CheckCircle2 className="size-4 text-emerald-700" /> Estado actualizado</span><button type="button" onClick={onUndo} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-blue-700"><Undo2 className="size-3.5" /> Deshacer</button></div> : null}
            {!habilitada && estado === "pendiente" ? <p className="mt-3 text-xs leading-5 text-slate-500">Todavía faltan requisitos para cursarla. Podés registrar una aprobación o equivalencia previa.</p> : null}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-slate-500">Requisitos</p>
                <p className="mt-1 text-sm text-slate-700">
                  {materia.creditosRequeridos > 0
                    ? `${materia.creditosRequeridos} créditos aprobados`
                    : "Sin mínimo de créditos"}
                </p>
                {materia.creditosRequeridos > 0 ? <p className={`mt-1 text-xs ${missingCredits ? "text-amber-800" : "text-emerald-700"}`}>{missingCredits ? `Tenés ${approvedCredits} aprobados · faltan ${missingCredits} cr` : "Mínimo de créditos cumplido"}</p> : null}
                {materia.correlativas.length > 0 ? <p className="mt-2 text-xs text-slate-500">Requiere {materia.tipoCorrelativa === "final" ? "final aprobado" : "cursada regular o final aprobado"} en las correlativas.</p> : null}
              </div>
              <LockKeyhole className="size-5 text-slate-400" aria-hidden="true" />
            </div>

            {correlativas.length > 0 ? (
              <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
                {correlativas.map((item) => {
                  const cumplida = cumpleCorrelativa(item.estado, materia.tipoCorrelativa);
                  return (
                    <div key={item.id} className="flex items-start justify-between gap-3 text-sm">
                      <button type="button" disabled={!item.materia || !onOpenCourse} onClick={() => onOpenCourse?.(item.id)} className="rounded-md text-left hover:text-blue-700">
                        <span className="font-mono text-xs text-slate-500">{item.id}</span>
                        <p className="mt-0.5 text-slate-800">{item.materia?.nombre ?? "Materia correlativa"}</p>
                      </button>
                      <span className={`shrink-0 text-xs font-semibold ${cumplida ? "text-emerald-700" : "text-slate-500"}`}>
                        {cumplida ? "Cumplida" : "Pendiente"}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="mt-3 text-sm text-slate-500">No tiene correlativas específicas.</p>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs font-medium text-slate-500">Reseñas de Foro ITBA</p>
              <a
                href={reviewsUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded text-xs font-semibold text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                Ver en Foro ITBA <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            </div>

            {reviewsLoading && !reviews ? (
              <p className="mt-3 text-xs text-slate-500">Cargando reseñas…</p>
            ) : reviewsError && !reviews ? (
              <p className="mt-3 text-xs leading-5 text-slate-500">
                No pudimos cargar las reseñas.{" "}
                <button type="button" onClick={retryReviews} className="min-h-8 font-semibold text-blue-700">Reintentar</button>
              </p>
            ) : reviews?.available && reviews.summary ? (
              reviews.summary.count > 0 ? (
                <>
                  <p className="mt-1 text-xs text-slate-500">
                    {reviews.summary.count} reseña{reviews.summary.count === 1 ? "" : "s"} de estudiantes
                  </p>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <div className="rounded-xl bg-slate-50 px-3 py-2">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">Dificultad</p>
                      <p className="mt-1 text-sm font-bold text-slate-900">
                        {formatReviewScore(reviews.summary.difficulty)}<span className="text-xs font-medium text-slate-500">/5</span>
                      </p>
                      {reviews.summary.difficulty !== null ? <p className="text-[10px] text-slate-500">{difficultyLabel(reviews.summary.difficulty)}</p> : null}
                    </div>
                    <div className="rounded-xl bg-slate-50 px-3 py-2">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">Carga real</p>
                      <p className="mt-1 text-sm font-bold text-slate-900">
                        {formatReviewScore(reviews.summary.workload)}
                        {reviews.summary.workload !== null ? <span className="text-xs font-medium text-slate-500">/{materia.creditos}</span> : null}
                      </p>
                      <p className="text-[10px] text-slate-500">carga / créditos</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 px-3 py-2">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">Utilidad</p>
                      <p className="mt-1 text-sm font-bold text-slate-900">
                        {formatReviewScore(reviews.summary.usefulness)}<span className="text-xs font-medium text-slate-500">/5</span>
                      </p>
                    </div>
                  </div>
                  {reviewComments.length > 0 ? (
                    <div className="mt-3 space-y-2">
                      {reviewComments.slice(0, 3).map((review) => {
                        const meta = [review.careerName, review.termTaken].filter(Boolean).join(" · ") || "Reseña de estudiante";
                        const scores = [
                          review.difficulty !== null ? `Dificultad ${formatReviewScore(review.difficulty)}/5` : null,
                          review.workload !== null ? `Carga ${formatReviewScore(review.workload)}` : null,
                          review.usefulness !== null ? `Utilidad ${formatReviewScore(review.usefulness)}/5` : null,
                        ].filter(Boolean).join(" · ");
                        return (
                          <article key={review.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                            <p className="text-[11px] text-slate-500">{meta}</p>
                            <p className="mt-1.5 text-xs leading-5 text-slate-700">{review.comment}</p>
                            {scores ? <p className="mt-2 text-[10px] text-slate-500">{scores}</p> : null}
                          </article>
                        );
                      })}
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="mt-3 text-xs leading-5 text-slate-500">Todavía no hay reseñas para esta materia.</p>
              )
            ) : reviews && !reviews.available ? (
              <p className="mt-3 text-xs leading-5 text-slate-500">No encontramos reseñas de esta materia en Foro ITBA.</p>
            ) : null}
          </section>

          {dependents.length > 0 ? <section><p className="text-xs font-medium text-slate-500">Abre camino a {dependents.length} materias</p><p className="mt-2 text-xs leading-5 text-slate-500">Estas materias la tienen como correlativa. Pueden requerir otros créditos o materias.</p><div className="mt-3 space-y-1">{dependents.map((item) => <button key={item.id} type="button" onClick={() => onOpenCourse?.(item.id)} disabled={!onOpenCourse} className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs text-slate-700 hover:border-blue-300"><span><span className="mr-2 font-mono text-slate-400">{item.id}</span>{item.nombre}</span><ArrowRight className="size-3.5 shrink-0 text-blue-600" /></button>)}</div></section> : null}

          {(materia.minorTags?.length ?? 0) > 0 ? (
            <section>
              <p className="text-xs font-medium text-slate-500">Aporta a</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {materia.minorTags?.map((minor) => (
                  <span
                    key={minor}
                    className="rounded-full border bg-white px-3 py-1.5 text-xs font-semibold"
                    style={{ borderColor: `${MINOR_COLORES[minor]}66`, color: MINOR_COLORES[minor] }}
                  >
                    {MINOR_LABELS[minor]}
                  </span>
                ))}
              </div>
            </section>
          ) : null}
        </div>
    </Modal>
  );
}
