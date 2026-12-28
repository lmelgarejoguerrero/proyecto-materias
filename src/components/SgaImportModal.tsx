"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, ChevronDown, ClipboardPaste, FileUp, X } from "lucide-react";

import { Modal } from "@/components/Modal";
import { parseSgaProgress, previewSgaProgress } from "@/lib/sgaProgressImport";
import type { EstadoMateria, MateriaPlan, ProgresoMaterias } from "@/types/plan";

type Source = "portapapeles" | "archivo" | "pegado";
const MAX_SGA_FILE_BYTES = 2_000_000;
const STATUS_OPTIONS: EstadoMateria[] = ["aprobada", "regular", "cursando", "pendiente"];

const STATUS_LABEL: Record<EstadoMateria, string> = {
  pendiente: "Pendiente",
  cursando: "Cursando",
  regular: "Regular",
  aprobada: "Aprobada",
};

const STATUS_SINGULAR: Record<EstadoMateria, string> = {
  pendiente: "pendiente",
  cursando: "en curso",
  regular: "regular",
  aprobada: "aprobada",
};

const STATUS_PLURAL: Record<EstadoMateria, string> = {
  pendiente: "pendientes",
  cursando: "en curso",
  regular: "regulares",
  aprobada: "aprobadas",
};

const STATUS_STYLE: Record<EstadoMateria, string> = {
  pendiente: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  cursando: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-100",
  regular: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-100",
  aprobada: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-100",
};

const STATUS_SELECT_STYLE: Record<EstadoMateria, string> = {
  pendiente: "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200",
  cursando: "border-blue-200 bg-blue-100 text-blue-800 dark:border-blue-700 dark:bg-blue-950 dark:text-blue-100",
  regular: "border-amber-200 bg-amber-100 text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100",
  aprobada: "border-emerald-200 bg-emerald-100 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-100",
};

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:focus-visible:outline-blue-400";

/** Reads the clipboard without prompting for permissions until the browser allows it. */
export async function leerPortapapelesSga(): Promise<string | null> {
  try {
    if (typeof navigator === "undefined" || !navigator.clipboard?.read) return null;
    const items = await navigator.clipboard.read();
    let html = "";
    let text = "";
    for (const item of items) {
      if (!html && item.types.includes("text/html")) html = await (await item.getType("text/html")).text();
      if (!text && item.types.includes("text/plain")) text = await (await item.getType("text/plain")).text();
    }
    return html.trim() || text.trim() || null;
  } catch {
    return null;
  }
}

interface SgaImportModalProps {
  open: boolean;
  onClose: () => void;
  materias: MateriaPlan[];
  progreso: ProgresoMaterias;
  /** Started from the click that opened the modal so the browser keeps the user gesture. */
  clipboardPromise: Promise<string | null> | null;
  onApply: (statuses: ProgresoMaterias, changedCount: number) => void;
}

interface RowDecision {
  checked: boolean;
  status: EstadoMateria;
}

export function SgaImportModal({ open, onClose, materias, progreso, clipboardPromise, onApply }: SgaImportModalProps) {
  const [raw, setRaw] = useState("");
  const [source, setSource] = useState<Source | null>(null);
  const [reading, setReading] = useState(Boolean(clipboardPromise));
  const [readError, setReadError] = useState<string | null>(null);
  const [clipboardMiss, setClipboardMiss] = useState(false);
  const [decisions, setDecisions] = useState<{ key: string; rows: Record<string, RowDecision> }>({ key: "", rows: {} });
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const hasSgaEntries = (value: string) => parseSgaProgress(value, materias).entries.length > 0;

  // The modal is mounted fresh on every open; this only resolves the clipboard read
  // started by the click that opened it. Unrelated clipboard text is ignored instead
  // of greeting the user with an error.
  useEffect(() => {
    if (!clipboardPromise) return;
    let cancelled = false;
    clipboardPromise.then((value) => {
      if (cancelled) return;
      setReading(false);
      if (!value) return;
      if (parseSgaProgress(value, materias).entries.length > 0) {
        setRaw(value);
        setSource("portapapeles");
      } else {
        setClipboardMiss(true);
      }
    });
    return () => { cancelled = true; };
  }, [clipboardPromise, materias]);

  const readClipboard = async () => {
    setReading(true);
    setReadError(null);
    setClipboardMiss(false);
    const value = await leerPortapapelesSga();
    setReading(false);
    if (value && hasSgaEntries(value)) {
      setRaw(value);
      setSource("portapapeles");
    } else if (value) {
      setClipboardMiss(true);
      if (source === "portapapeles" || source === "archivo") clearInput();
    } else {
      setReadError("No pudimos leer el portapapeles. Pegá el texto copiado acá abajo.");
      if (source === "portapapeles" || source === "archivo") clearInput();
      else window.requestAnimationFrame(() => textareaRef.current?.focus());
    }
  };

  const readFile: React.ChangeEventHandler<HTMLInputElement> = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > MAX_SGA_FILE_BYTES) {
      setReadError("El archivo es demasiado grande (máximo 2 MB).");
      return;
    }
    try {
      const text = await file.text();
      setRaw(text);
      setSource("archivo");
      setReadError(null);
      setClipboardMiss(false);
    } catch {
      setReadError("No pudimos leer el archivo.");
    }
  };

  const pasteManually = (value: string) => {
    setReadError(null);
    setClipboardMiss(false);
    setRaw(value);
    setSource(value.trim() ? "pegado" : null);
  };

  const clearInput = (focusTextarea = true) => {
    setRaw("");
    setSource(null);
    setReadError(null);
    setClipboardMiss(false);
    if (focusTextarea) window.requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const result = useMemo(
    () => (raw.trim() ? parseSgaProgress(raw, materias) : null),
    [raw, materias],
  );
  const preview = useMemo(
    () => (result ? previewSgaProgress(result, progreso) : null),
    [result, progreso],
  );

  const resultKey = result?.entries.map((entry) => `${entry.courseId}:${entry.status}`).join("|") ?? "";
  const activeDecisions = decisions.key === resultKey ? decisions.rows : {};

  const rows = (preview?.changes ?? []).map((entry) => {
    const decision = activeDecisions[entry.courseId];
    return {
      ...entry,
      checked: decision?.checked ?? true,
      nextStatus: decision?.status ?? entry.status,
    };
  });
  const selectedRows = rows.filter((row) => row.checked && row.nextStatus !== row.previous);
  const selectedCount = selectedRows.length;
  const allChecked = rows.length > 0 && rows.every((row) => row.checked);

  const updateDecisions = (updater: (current: Record<string, RowDecision>) => Record<string, RowDecision>) => {
    setDecisions((current) => ({
      key: resultKey,
      rows: updater(current.key === resultKey ? current.rows : {}),
    }));
  };
  const setRowChecked = (courseId: string, checked: boolean, fallbackStatus: EstadoMateria) => {
    updateDecisions((current) => ({
      ...current,
      [courseId]: { checked, status: current[courseId]?.status ?? fallbackStatus },
    }));
  };
  const setRowStatus = (courseId: string, status: EstadoMateria, fallbackChecked: boolean) => {
    updateDecisions((current) => ({
      ...current,
      [courseId]: { checked: current[courseId]?.checked ?? fallbackChecked, status },
    }));
  };
  const toggleAll = () => {
    const nextChecked = !allChecked;
    updateDecisions((current) => ({
      ...current,
      ...Object.fromEntries(rows.map((row) => [row.courseId, { checked: nextChecked, status: current[row.courseId]?.status ?? row.status }])),
    }));
  };
  const applySelected = () => {
    if (selectedRows.length === 0) return;
    const statuses: ProgresoMaterias = {};
    for (const row of selectedRows) statuses[row.courseId] = row.nextStatus;
    onApply(statuses, selectedRows.length);
  };

  const hasDetected = Boolean(result && result.entries.length > 0);
  const fromClipboardOrFile = source === "portapapeles" || source === "archivo";
  const sourceLabel = source === "portapapeles" ? "Leído del portapapeles" : source === "archivo" ? "Archivo HTML leído" : "Texto pegado";

  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="sga-import-title"
      className="m-auto w-[calc(100%-2rem)] max-w-2xl rounded-3xl p-0"
    >
      <div className="flex max-h-[85dvh] flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id="sga-import-title" className="text-xl font-semibold text-slate-950">Importar desde SGA</h2>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              Convertimos tu Historia académica o Analítico de notas en estados: aprobadas, regulares y pendientes. Las notas no se guardan.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid size-10 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-slate-400 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            aria-label="Cerrar"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <input
            ref={fileRef}
            type="file"
            accept=".html,.htm,.txt,text/html,text/plain"
            className="hidden"
            onChange={readFile}
            aria-label="Subir Historia académica guardada del SGA"
          />

          {fromClipboardOrFile ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="text-xs text-slate-600"><strong className="font-semibold text-slate-800">{sourceLabel}</strong></p>
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={readClipboard} className="min-h-8 text-xs font-semibold text-blue-700">Leer portapapeles</button>
                <button type="button" onClick={() => fileRef.current?.click()} className="min-h-8 text-xs font-semibold text-slate-600">Subir HTML</button>
                <button type="button" onClick={() => clearInput()} className="min-h-8 text-xs font-semibold text-slate-600">Pegar otro</button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-sm font-medium text-slate-800">Copiá tu Historia académica del SGA</p>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                En SGA abrí <strong className="font-semibold text-slate-700">Historia académica</strong> (también sirve el <strong className="font-semibold text-slate-700">Analítico de notas</strong>), seleccioná todo con Ctrl+A (⌘+A en Mac) y copiá con Ctrl+C (⌘+C en Mac). Después tocá “Leer portapapeles” o pegala abajo.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={readClipboard}
                  disabled={reading}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  <ClipboardPaste className="size-4" aria-hidden="true" /> {reading ? "Leyendo…" : "Leer portapapeles"}
                </button>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:border-slate-400"
                >
                  <FileUp className="size-4" aria-hidden="true" /> Subir HTML guardado
                </button>
              </div>
              {clipboardMiss ? (
                <p role="status" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
                  Lo que tenías en el portapapeles no parece ser tu Historia académica. Copiala de nuevo desde el SGA y tocá “Leer portapapeles”, o pegala acá abajo.
                </p>
              ) : null}
              <label className="mt-4 block">
                <span className="text-xs text-slate-500">O pegá acá el texto copiado (Ctrl+V):</span>
                <textarea
                  ref={textareaRef}
                  autoFocus
                  value={source === "pegado" ? raw : ""}
                  onChange={(event) => pasteManually(event.target.value)}
                  rows={source === "pegado" ? 2 : 3}
                  placeholder="Materia  CURSADA  FINALES…"
                  className="mt-1.5 w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs leading-5 text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  autoComplete="off"
                />
              </label>
            </div>
          )}

          {readError ? <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700">{readError}</p> : null}
          {reading && fromClipboardOrFile ? <p role="status" className="text-xs text-slate-500">Leyendo el portapapeles…</p> : null}

          {result && !hasDetected ? (
            <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
              No encontramos materias del plan en lo que leímos. Fijate de haber copiado la tabla completa de <strong>Historia académica</strong> (Materia, Cursada y Finales).
            </p>
          ) : null}

          {result && preview && hasDetected ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2" aria-label="Estados detectados en el SGA">
                {STATUS_OPTIONS
                  .filter((status) => result.counts[status] > 0)
                  .map((status) => (
                    <span key={status} className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${STATUS_STYLE[status]}`}>
                      {result.counts[status]} {result.counts[status] === 1 ? STATUS_SINGULAR[status] : STATUS_PLURAL[status]}
                    </span>
                  ))}
              </div>

              {rows.length > 0 ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm text-slate-700" aria-live="polite">
                      {selectedCount === rows.length ? (
                        <><strong className="font-semibold text-slate-950">{rows.length}</strong> {rows.length === 1 ? "materia cambia de estado" : "materias cambian de estado"}.</>
                      ) : (
                        <><strong className="font-semibold text-slate-950">{selectedCount}</strong> de {rows.length} {rows.length === 1 ? "cambio seleccionado" : "cambios seleccionados"}.</>
                      )}
                    </p>
                    <button
                      type="button"
                      onClick={toggleAll}
                      className={`min-h-8 text-xs font-semibold text-blue-700 hover:underline ${FOCUS}`}
                    >
                      {allChecked ? "Quitar todos" : "Seleccionar todos"}
                    </button>
                  </div>
                  <p className="text-[11px] leading-5 text-slate-500">
                    Destildá lo que no quieras aplicar o corregí el estado destino de cada materia.
                  </p>
                  <ul className="space-y-1.5">
                    {rows.map((entry) => {
                      const unchangedOverride = entry.checked && entry.nextStatus === entry.previous;
                      return (
                        <li
                          key={entry.courseId}
                          className={`rounded-xl border px-3 py-2.5 transition ${
                            entry.checked ? "border-slate-200 bg-white" : "border-slate-200 bg-slate-50 opacity-70"
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <input
                              type="checkbox"
                              checked={entry.checked}
                              onChange={(event) => setRowChecked(entry.courseId, event.target.checked, entry.status)}
                              aria-label={`Incluir cambio de ${entry.courseName}`}
                              className={`mt-1 size-5 shrink-0 accent-blue-600 ${FOCUS}`}
                            />
                            <div className="min-w-0 flex-1">
                              <span className="font-mono text-[10px] font-semibold text-slate-500">{entry.courseId}</span>
                              <p className="text-xs font-semibold leading-snug text-slate-900">{entry.courseName}</p>
                              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                                <span className="sr-only">Estado actual:</span>
                                <span className={`rounded-md px-2 py-1 ${STATUS_STYLE[entry.previous]}`}>{STATUS_LABEL[entry.previous]}</span>
                                <ArrowRight className="size-3.5 text-slate-400" aria-hidden="true" />
                                <span className="sr-only">Estado a aplicar:</span>
                                <select
                                  value={entry.nextStatus}
                                  disabled={!entry.checked}
                                  onChange={(event) => setRowStatus(entry.courseId, event.target.value as EstadoMateria, true)}
                                  aria-label={`Estado destino para ${entry.courseName}`}
                                  className={`h-8 rounded-lg border px-2 text-[11px] font-semibold outline-none transition focus:border-blue-500 disabled:cursor-not-allowed ${STATUS_SELECT_STYLE[entry.nextStatus]}`}
                                >
                                  {STATUS_OPTIONS.map((status) => (
                                    <option key={status} value={status}>{STATUS_LABEL[status]}</option>
                                  ))}
                                </select>
                                {unchangedOverride ? <span className="font-normal text-slate-500">Sin cambio</span> : null}
                                {!entry.checked ? <span className="font-normal text-slate-500">No se aplica</span> : null}
                              </div>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : (
                <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                  Tus estados ya coinciden con el SGA. No hay cambios para aplicar.
                </p>
              )}

              {preview.unchanged.length > 0 ? (
                <details className="group rounded-xl border border-slate-200 bg-slate-50">
                  <summary className={`flex min-h-10 list-none cursor-pointer items-center justify-between gap-2 rounded-xl px-3 text-xs font-semibold text-slate-700 ${FOCUS}`}>
                    <span>
                      Ya coinciden con el SGA ({preview.unchanged.length})
                    </span>
                    <ChevronDown className="size-4 shrink-0 text-slate-400 transition group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <ul className="space-y-0.5 border-t border-slate-200 p-2">
                    {preview.unchanged.map((entry) => (
                      <li key={entry.courseId} className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5">
                        <span className="min-w-0 truncate text-xs text-slate-700">
                          <span className="font-mono text-[10px] font-semibold text-slate-500">{entry.courseId}</span> · {entry.courseName}
                        </span>
                        <span className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold ${STATUS_STYLE[entry.status]}`}>
                          {STATUS_LABEL[entry.status]}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}

              {result.unknownCourseIds.length > 0 ? (
                <p className="text-[11px] leading-5 text-slate-500">
                  Ignoramos {result.unknownCourseIds.length} {result.unknownCourseIds.length === 1 ? "materia" : "materias"} que no está{result.unknownCourseIds.length === 1 ? "" : "n"} en el plan:{" "}
                  <span className="font-mono">{result.unknownCourseIds.join(", ")}</span>.
                </p>
              ) : null}
              <p className="text-[11px] leading-5 text-slate-500">Las materias que no aparecen en tu Historia académica quedan como están.</p>
            </div>
          ) : null}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-4">
          <button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-600">Cancelar</button>
          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={applySelected}
            className="min-h-11 rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {selectedCount > 0 ? `Aplicar ${selectedCount} ${selectedCount === 1 ? "cambio" : "cambios"}` : "Aplicar cambios"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
