"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  AlertCircle, BookOpenCheck, CalendarRange,
  Check, CheckCircle2, ChevronDown, ClipboardPaste, Clock3, Download, GraduationCap,
  Layers3, Mail, Moon, RotateCcw, Sun, Undo2, Upload, X,
} from "lucide-react";

import { CourseDrawer } from "@/components/CourseDrawer";
import { DashboardView } from "@/components/DashboardView";
import { Modal } from "@/components/Modal";
import { PlannerProvider } from "@/components/PlannerProvider";
import { SgaImportModal, leerPortapapelesSga } from "@/components/SgaImportModal";
import { enriquecerMateriasConMinors } from "@/data/minorsMetadata";
import planRaw from "@/data/planDeEstudio.json";
import { useProgreso } from "@/hooks/useProgreso";
import { calcularCreditosTitulo, calcularProyeccionGraduacion, validarPlan } from "@/lib/planUtils";
import { aplicarBackup, crearBackup, MAX_BACKUP_BYTES, parsearBackup, type BackupValidado } from "@/lib/progressBackup";
import type { EstadoMateria, PlanDeEstudio, ProgresoMaterias } from "@/types/plan";

function ViewLoading() {
  return <div role="status" className="rounded-3xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">Preparando tu espacio…</div>;
}
const MinorsView = dynamic(() => import("@/components/MinorsView").then((module) => module.MinorsView), { loading: ViewLoading });
const PlannerView = dynamic(() => import("@/components/PlannerView").then((module) => module.PlannerView), { loading: ViewLoading });
const ScheduleView = dynamic(() => import("@/components/ScheduleView").then((module) => module.ScheduleView), { loading: ViewLoading });
const plan = planRaw as PlanDeEstudio;
type View = "avance" | "minors" | "planificar" | "horario";
type Notice = { message: string; error?: boolean; previous?: ProgresoMaterias; courseId?: string };
const VIEWS = [
  { id: "avance", label: "Mi avance", description: "Materias y progreso", icon: BookOpenCheck },
  { id: "minors", label: "Mis electivas", description: "Minors y créditos", icon: Layers3 },
  { id: "planificar", label: "Planificador", description: "Cuatris y materias", icon: CalendarRange },
  { id: "horario", label: "Horario", description: "Tu semana", icon: Clock3 },
] as const;
const STATUS_LABEL: Record<EstadoMateria, string> = { pendiente: "pendiente", cursando: "cursando", regular: "regular", aprobada: "aprobada" };
const SUGGESTION_EMAIL = "lmelgarejoguerrero@itba.edu.ar";
const SUGGESTION_MAILTO = `mailto:${SUGGESTION_EMAIL}?subject=${encodeURIComponent("Sugerencia sobre Mi carrera")}&body=${encodeURIComponent("Contame tu sugerencia o idea para mejorar la app:\n\n")}`;

function viewFromHash(): View {
  const hash = window.location.hash.slice(1);
  if (hash === "minors") return "minors";
  if (hash === "horario") return "horario";
  return hash === "planificar" || hash === "planificador" ? "planificar" : "avance";
}

export function MallaApp() {
  const materias = useMemo(() => enriquecerMateriasConMinors(plan.materias), []);
  const validation = useMemo(() => validarPlan(materias), [materias]);
  const [view, setView] = useState<View>("avance");
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirmation, setConfirmation] = useState<"reset" | "regularize" | null>(null);
  const [pendingBackup, setPendingBackup] = useState<{ data: BackupValidado; name: string } | null>(null);
  const [sgaImport, setSgaImport] = useState<{ open: boolean; clipboard: Promise<string | null> | null }>({ open: false, clipboard: null });
  const [dataRevision, setDataRevision] = useState(0);
  const [darkTheme, setDarkTheme] = useState(false);
  const [noticePaused, setNoticePaused] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDetailsElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const {
    progreso, estadoVisualPorMateria, materiasHabilitadas, creditosAprobados, creditosCursando,
    actualizarEstadosMasivos, aprobarCursadas, resetearProgreso, reemplazarProgreso,
    storageError, storageSincronizado,
  } = useProgreso(materias);

  useEffect(() => {
    const sync = () => setView(viewFromHash());
    const frame = window.requestAnimationFrame(sync);
    window.addEventListener("hashchange", sync);
    return () => { window.cancelAnimationFrame(frame); window.removeEventListener("hashchange", sync); };
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setDarkTheme(document.documentElement.classList.contains("dark"));
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!notice || notice.error || noticePaused) return;
    const timeout = window.setTimeout(() => setNotice(null), 12_000);
    return () => window.clearTimeout(timeout);
  }, [notice, noticePaused]);

  useEffect(() => {
    const closeMenu = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !menuRef.current?.contains(event.target as Node)) {
        if (menuRef.current) menuRef.current.open = false;
      }
    };
    document.addEventListener("click", closeMenu);
    document.addEventListener("keydown", closeMenu);
    return () => { document.removeEventListener("click", closeMenu); document.removeEventListener("keydown", closeMenu); };
  }, []);

  const changeView = useCallback((next: View) => {
    window.location.hash = next === "avance" ? "" : next;
    setView(next);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    // Move keyboard and screen-reader focus to the new view after navigation.
    window.requestAnimationFrame(() => mainRef.current?.focus({ preventScroll: true }));
  }, []);
  const closeCourse = useCallback(() => setSelectedCourseId(null), []);
  const closeMenu = () => { if (menuRef.current) menuRef.current.open = false; };
  const degreeCredits = calcularCreditosTitulo(materias, progreso);
  const projectedCredits = useMemo(() => calcularCreditosTitulo(materias, Object.fromEntries(
    Object.entries(progreso).map(([id, status]) => [id, status === "cursando" || status === "regular" ? "aprobada" : status]),
  )), [materias, progreso]);
  const progressPercent = Math.min(100, (degreeCredits / plan.creditosTitulo) * 100);
  const projectedPercent = Math.min(100, (projectedCredits / plan.creditosTitulo) * 100);
  const degreeComplete = degreeCredits >= plan.creditosTitulo;
  const graduation = useMemo(
    () => calcularProyeccionGraduacion(Math.max(degreeCredits, projectedCredits), plan.creditosTitulo),
    [degreeCredits, projectedCredits],
  );
  const graduationMessage = degreeComplete ? (
    <>Créditos del título completos</>
  ) : (
    <>Te recibirías en <strong className="font-semibold text-slate-700">{graduation.etiqueta}</strong></>
  );
  const courseCount = (status: EstadoMateria) => materias.filter((materia) => progreso[materia.id] === status).length;
  const isFirstRun = storageSincronizado && Object.keys(progreso).length === 0;
  const availableCount = materias.filter((materia) => estadoVisualPorMateria[materia.id] === "puedo_cursar" && materia.estadoOferta !== "inactiva").length;
  const selectedCourse = materias.find((materia) => materia.id === selectedCourseId) ?? null;
  const hasValidationIssues = validation.idsDuplicados.length > 0 || validation.correlativasInexistentes.length > 0;

  const exportData = () => {
    closeMenu();
    try {
      let content: string;
      let onlyProgress = false;
      try {
        content = crearBackup(window.localStorage, plan.plan, progreso);
      } catch {
        content = crearBackup(null, plan.plan, progreso);
        onlyProgress = true;
      }
      const blob = new Blob([content], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `mi-carrera-l20-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice({ message: onlyProgress ? "Descargamos una copia de tus estados. No se pudieron leer el minor ni la planificación del navegador." : "Copia de seguridad descargada. Guardala para recuperar tu plan.", error: onlyProgress });
    } catch {
      setNotice({ message: "No pudimos exportar los datos. Revisá los permisos de almacenamiento del navegador.", error: true });
    }
  };

  const importData: React.ChangeEventHandler<HTMLInputElement> = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error("El archivo es demasiado grande. El máximo es 1 MB.");
      const data = parsearBackup(await file.text(), materias, plan.plan);
      setPendingBackup({ data, name: file.name });
    } catch (error) {
      setNotice({ message: error instanceof Error ? error.message : "No pudimos leer el archivo.", error: true });
    }
  };

  const confirmImport = () => {
    if (!pendingBackup) return;
    try {
      aplicarBackup(window.localStorage, pendingBackup.data);
      if (pendingBackup.data.progreso) reemplazarProgreso(pendingBackup.data.progreso);
      setDataRevision((value) => value + 1);
      setPendingBackup(null);
      setNotice({ message: "Copia restaurada. Tu progreso y tu planificación están listos." });
    } catch (error) {
      setPendingBackup(null);
      setNotice({ message: error instanceof Error ? error.message : "No se pudieron guardar los datos importados.", error: true });
    }
  };

  const setCourseStatus = (courseId: string, status: EstadoMateria) => {
    if ((progreso[courseId] ?? "pendiente") === status) return;
    setNotice({ message: `${materias.find((m) => m.id === courseId)?.nombre ?? "Materia"}: ${STATUS_LABEL[status]}.`, previous: { ...progreso }, courseId });
    actualizarEstadosMasivos([courseId], status);
  };
  const setCourseStatuses = (courseIds: string[], status: EstadoMateria) => {
    const changed = courseIds.filter((id) => (progreso[id] ?? "pendiente") !== status);
    if (changed.length === 0) {
      setNotice({ message: "Las materias seleccionadas ya estaban en ese estado." });
      return;
    }
    const previous = { ...progreso };
    const labels: Record<EstadoMateria, [string, string]> = {
      pendiente: ["pendiente", "pendientes"],
      cursando: ["en curso", "en curso"],
      regular: ["regular", "regulares"],
      aprobada: ["aprobada", "aprobadas"],
    };
    const singular = changed.length === 1;
    actualizarEstadosMasivos(changed, status);
    setNotice({
      message: `${changed.length} ${singular ? "materia marcada" : "materias marcadas"} como ${labels[status][singular ? 0 : 1]}.`,
      previous,
    });
  };
  const undo = () => {
    if (!notice?.previous) return;
    reemplazarProgreso(notice.previous);
    setNotice({ message: "Cambio deshecho. Recuperaste el estado anterior." });
  };
  // Clipboard read starts inside the click so the browser keeps the user gesture.
  const openSgaImport = () => setSgaImport({ open: true, clipboard: leerPortapapelesSga() });
  const closeSgaImport = () => setSgaImport({ open: false, clipboard: null });
  const applySgaImport = (statuses: ProgresoMaterias, changedCount: number) => {
    const previous = { ...progreso };
    reemplazarProgreso({ ...progreso, ...statuses });
    closeSgaImport();
    setNotice({
      message: `${changedCount} ${changedCount === 1 ? "materia actualizada" : "materias actualizadas"} desde el SGA.`,
      previous,
    });
  };
  const confirmAction = () => {
    const previous = { ...progreso };
    if (confirmation === "reset") resetearProgreso();
    else aprobarCursadas();
    setNotice({ message: confirmation === "reset" ? "Estados reiniciados." : "Las materias cursando ahora están regulares.", previous });
    setConfirmation(null);
  };
  const toggleTheme = () => {
    const dark = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
    setDarkTheme(dark);
    try { window.localStorage.setItem("malla-curricular:theme:v1", dark ? "dark" : "light"); } catch { /* The theme still works for this session. */ }
  };

  const navigation = (mobile = false) => (
    <nav aria-label={mobile ? "Navegación móvil" : "Secciones principales"} className={mobile ? "grid grid-cols-4 gap-1" : "space-y-1"}>
      {VIEWS.map((item) => {
        const Icon = item.icon;
        const active = view === item.id;
        const activeTone = mobile
          ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
          : "bg-[var(--color-accent)] text-[var(--color-accent-ink)]";
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => changeView(item.id)}
            aria-current={active ? "page" : undefined}
            className={`flex w-full rounded-[10px] transition-[background-color,color,transform] duration-150 ${mobile ? "min-h-14 flex-col items-center justify-center gap-1 px-1 text-center" : "min-h-11 items-center gap-3 px-3 text-left"} ${active ? activeTone : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"}`}
          >
            <Icon className={`${mobile ? "size-5" : "size-4"} shrink-0`} aria-hidden="true" />
            <span className="min-w-0">
              <span className={`block ${mobile ? "text-[11px] font-semibold leading-tight" : "text-sm font-medium"}`}>{item.label}</span>
              {!mobile ? <span className={`mt-0.5 block text-xs ${active ? "text-[var(--color-accent-ink)] opacity-80" : "text-slate-500"}`}>{item.description}</span> : null}
            </span>
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="app-shell min-h-screen text-slate-950">
      <a href="#main-content" className="skip-link">Saltar al contenido</a>
      <header className="sticky top-0 z-50 border-b border-slate-200 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <button type="button" onClick={() => changeView("avance")} className="flex min-w-0 items-center gap-3 rounded-[10px] text-left">
            <span className="brand-mark grid size-9 shrink-0 place-items-center rounded-[10px]"><GraduationCap className="size-5" aria-hidden="true" /></span>
            <span className="min-w-0">
              <span className="block font-[family-name:var(--font-display)] text-lg font-bold tracking-[-0.03em]">
                Mi carrera<span className="text-[var(--color-accent)]">.</span>
              </span>
              <span className="block truncate text-xs text-slate-500">
                <span className="sm:hidden">Plan L20</span>
                <span className="hidden sm:inline">Gestión de Negocios, plan L20</span>
              </span>
            </span>
          </button>
          <div className="flex items-center gap-2 sm:gap-3">
            <span
              className={`hidden text-xs sm:inline ${storageError ? "text-amber-800" : "text-slate-500"}`}
              title="Tus datos se guardan en este navegador. Exportá una copia para llevarlos a otro dispositivo."
            >
              {storageError ? "Sin guardar en este dispositivo" : storageSincronizado ? "Guardado en este dispositivo" : "Cargando progreso…"}
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Modo oscuro"
              aria-pressed={darkTheme}
              title={darkTheme ? "Activar modo claro" : "Activar modo oscuro"}
              className="grid size-11 shrink-0 place-items-center rounded-[10px] border border-slate-200 bg-white text-slate-500 transition hover:border-slate-400 hover:text-slate-950 sm:size-10"
            >
              <Moon className="size-4 dark:hidden" aria-hidden="true" /><Sun className="hidden size-4 dark:block" aria-hidden="true" />
            </button>
            <details ref={menuRef} className="group relative">
              <summary className="flex min-h-11 list-none items-center gap-2 rounded-[10px] border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:border-slate-400 sm:min-h-10">
                <span className="sm:hidden">Datos</span><span className="hidden sm:inline">Mis datos</span>
                <ChevronDown className="size-3.5 transition group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div className="absolute right-0 top-12 z-50 w-64 rounded-[14px] border border-slate-200 bg-white p-2 shadow-[var(--shadow-lift)]">
                <p className="px-3 py-2 text-xs leading-5 text-slate-500">Tu progreso vive en este navegador. Importalo del SGA o llevate una copia.</p>
                <button type="button" onClick={() => { closeMenu(); openSgaImport(); }} className="flex min-h-11 w-full items-center gap-3 rounded-[10px] px-3 text-left text-sm text-slate-700 hover:bg-slate-100"><ClipboardPaste className="size-4" aria-hidden="true" /> Importar desde SGA</button>
                <button type="button" onClick={exportData} className="flex min-h-11 w-full items-center gap-3 rounded-[10px] px-3 text-left text-sm text-slate-700 hover:bg-slate-100"><Download className="size-4" aria-hidden="true" /> Descargar copia</button>
                <button type="button" onClick={() => { closeMenu(); importRef.current?.click(); }} className="flex min-h-11 w-full items-center gap-3 rounded-[10px] px-3 text-left text-sm text-slate-700 hover:bg-slate-100"><Upload className="size-4" aria-hidden="true" /> Restaurar copia</button>
                <div className="my-1 border-t border-slate-100" />
                <a href={SUGGESTION_MAILTO} onClick={closeMenu} title={`Escribime a ${SUGGESTION_EMAIL}`} className="flex min-h-11 w-full items-center gap-3 rounded-[10px] px-3 text-left text-sm text-slate-700 hover:bg-slate-100"><Mail className="size-4" aria-hidden="true" /> Mandame un mensaje</a>
                <div className="my-1 border-t border-slate-100" />
                <button type="button" onClick={() => { closeMenu(); setConfirmation("reset"); }} className="flex min-h-11 w-full items-center gap-3 rounded-[10px] px-3 text-left text-sm text-rose-700 hover:bg-rose-50"><RotateCcw className="size-4" aria-hidden="true" /> Reiniciar estados</button>
              </div>
            </details>
            <input ref={importRef} type="file" accept="application/json,.json" aria-label="Seleccionar copia de seguridad" className="hidden" onChange={importData} />
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1440px] lg:grid lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="sticky top-16 hidden h-[calc(100dvh-4rem)] flex-col overflow-y-auto border-r border-slate-200 px-4 py-6 lg:flex">
          {navigation()}
          <div className="mt-6 border-t border-slate-200 pt-5">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-medium text-slate-600">Hacia tu título</span>
              <GraduationCap className="size-4 text-[var(--color-accent)]" aria-hidden="true" />
            </div>
            <p className="mt-3 px-1 font-[family-name:var(--font-display)] text-3xl font-bold tracking-[-0.03em] tabular-nums">
              {progressPercent.toFixed(0)}<span className="ml-0.5 text-lg font-medium text-slate-500">%</span>
            </p>
            <p className="mt-1 px-1 text-[11px] leading-5 text-slate-500">{graduationMessage}</p>
            <div
              role="progressbar"
              aria-label="Créditos completados para el título"
              aria-valuemin={0}
              aria-valuemax={plan.creditosTitulo}
              aria-valuenow={degreeCredits}
              aria-valuetext={
                projectedCredits > degreeCredits
                  ? `${degreeCredits} de ${plan.creditosTitulo} créditos aprobados (${progressPercent.toFixed(0)}%); ${projectedCredits} créditos (${projectedPercent.toFixed(0)}%) si aprobás lo que tenés en curso y regular`
                  : `${degreeCredits} de ${plan.creditosTitulo} créditos aprobados (${progressPercent.toFixed(0)}%)`
              }
              className="relative mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100"
            >
              <div className="absolute inset-y-0 left-0 rounded-full bg-[var(--color-accent-soft)]" style={{ width: `${projectedPercent}%` }} />
              <div className="absolute inset-y-0 left-0 rounded-full bg-[var(--color-accent)] transition-[width] duration-200" style={{ width: `${progressPercent}%` }} />
            </div>
            <p className="mt-2 px-1 text-xs text-slate-500">
              <strong className="font-medium text-slate-700 tabular-nums">{degreeCredits}</strong> de {plan.creditosTitulo} créditos
            </p>
            {projectedCredits > degreeCredits ? (
              <p className="mt-3 px-1 text-[11px] leading-5 text-slate-500">
                Llegarías al {projectedPercent.toFixed(0)}% ({projectedCredits} cr) si aprobás lo que tenés en curso y regular.
              </p>
            ) : null}
          </div>
        </aside>

        <main ref={mainRef} id="main-content" tabIndex={-1} className="min-w-0 px-4 pb-28 pt-6 outline-none sm:px-6 sm:pt-8 lg:px-8 lg:pb-24 lg:pt-8">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="mb-1 text-xs text-slate-500">Plan {plan.plan}</p>
              <h1 className="font-[family-name:var(--font-display)] text-[28px] font-bold leading-[1.05] tracking-[-0.03em] sm:text-[32px]">
                {VIEWS.find((item) => item.id === view)?.label}
              </h1>
            </div>
            {view === "avance" && !isFirstRun ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={openSgaImport}
                  className="inline-flex min-h-11 items-center gap-2 rounded-[10px] border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:border-slate-400 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                >
                  <ClipboardPaste className="size-4" aria-hidden="true" /> Importar desde SGA
                </button>
                <button
                  type="button"
                  onClick={() => changeView("planificar")}
                  className="inline-flex min-h-11 items-center gap-2 rounded-[10px] bg-blue-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                >
                  <CalendarRange className="size-4" aria-hidden="true" /> Armar cuatrimestre
                </button>
              </div>
            ) : null}
          </div>
          <div className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 lg:hidden">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">Hacia tu título</span>
              <span className="text-slate-500">{degreeCredits} de {plan.creditosTitulo} cr · {progressPercent.toFixed(0)}%</span>
            </div>
            <div role="progressbar" aria-label="Créditos completados para el título" aria-valuemin={0} aria-valuemax={plan.creditosTitulo} aria-valuenow={degreeCredits} className="relative mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="absolute inset-y-0 left-0 rounded-full bg-blue-200" style={{ width: `${projectedPercent}%` }} />
              <div className="absolute inset-y-0 left-0 rounded-full bg-blue-600" style={{ width: `${progressPercent}%` }} />
            </div>
            <p className="mt-2 text-[11px] leading-5 text-slate-500">{graduationMessage}</p>
            {projectedCredits > degreeCredits ? (
              <p className="mt-3 border-t border-slate-100 pt-3 text-[11px] leading-5 text-slate-500">
                Llegarías al {projectedPercent.toFixed(0)}% ({projectedCredits} cr) si aprobás lo que tenés en curso y regular.
              </p>
            ) : null}
          </div>
          {storageError ? <div role="alert" className="mb-5 flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><AlertCircle className="size-5 shrink-0" /><p>{storageError}</p></div> : null}
          {hasValidationIssues ? <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="status">El plan tiene {validation.idsDuplicados.length} códigos duplicados y {validation.correlativasInexistentes.length} correlativas sin materia asociada.</div> : null}

          {view === "avance" && !isFirstRun ? (
            <section aria-label="Resumen de tu carrera" className="mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border border-slate-200 bg-slate-200 xl:grid-cols-4">
              {[
                { label: "Créditos aprobados", value: `${creditosAprobados}`, suffix: "cr", detail: `${courseCount("aprobada")} ${courseCount("aprobada") === 1 ? "materia finalizada" : "materias finalizadas"}`, icon: CheckCircle2 },
                { label: "En curso", value: `${creditosCursando}`, suffix: "cr", detail: `${courseCount("cursando")} ${courseCount("cursando") === 1 ? "materia cursando" : "materias cursando"}`, icon: BookOpenCheck },
                { label: "Regulares", value: `${courseCount("regular")}`, suffix: "", detail: "cursada aprobada, falta final", icon: Clock3 },
                { label: "Podés cursar", value: `${availableCount}`, suffix: "", detail: "materias con requisitos cumplidos", icon: Layers3 },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.label} className="bg-white px-4 py-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-slate-500">{item.label}</p>
                      <Icon className="size-4 text-[var(--color-accent)]" aria-hidden="true" />
                    </div>
                    <p className="mt-2 font-[family-name:var(--font-display)] text-2xl font-bold tracking-[-0.03em] tabular-nums">
                      {item.value}
                      {item.suffix ? <span className="ml-1 text-sm font-medium text-slate-500">{item.suffix}</span> : null}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-4 text-slate-500">{item.detail}</p>
                  </div>
                );
              })}
            </section>
          ) : null}

          {view === "avance" ? <DashboardView materias={materias} progreso={progreso} estadoVisualPorMateria={estadoVisualPorMateria} onOpenCourse={setSelectedCourseId} onSetEstados={setCourseStatuses} onImportSga={openSgaImport} onboarding={isFirstRun} />
            : view === "minors" ? <MinorsView key={`minors-${dataRevision}`} materias={materias} progreso={progreso} onOpenCourse={setSelectedCourseId} />
            : (
              <PlannerProvider key={`planner-${dataRevision}`} materias={materias} progreso={progreso}>
                {view === "planificar"
                  ? <PlannerView onOpenCourse={setSelectedCourseId} onOpenSchedule={() => changeView("horario")} />
                  : <ScheduleView onOpenPlanner={() => changeView("planificar")} onOpenCourse={setSelectedCourseId} />}
              </PlannerProvider>
            )}
          {courseCount("cursando") > 0 && view === "avance" ? <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50 px-5 py-4"><div><p className="text-sm font-semibold text-blue-800">¿Terminaste la cursada?</p><p className="mt-1 text-xs text-blue-700">Pasá tus {courseCount("cursando")} materias en curso a regulares.</p></div><button type="button" onClick={() => setConfirmation("regularize")} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-blue-200 bg-white px-4 text-xs font-semibold text-blue-700"><Check className="size-4" /> Cerrar cursada</button></div> : null}
          <footer className="mt-10 border-t border-slate-200 pt-5 text-[11px] leading-5 text-slate-500">
            <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700"><Mail className="size-4" aria-hidden="true" /></span>
                <div>
                  <p className="text-sm font-semibold text-slate-900">¿Tenés una sugerencia para mejorar la app?</p>
                  <p className="mt-0.5 text-xs leading-5 text-slate-500">Mandame un mensaje a <strong className="break-all font-medium text-slate-700">{SUGGESTION_EMAIL}</strong> y contame tu idea.</p>
                </div>
              </div>
              <a
                href={SUGGESTION_MAILTO}
                className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-[10px] border border-blue-200 bg-blue-50 px-4 text-xs font-semibold text-blue-800 transition hover:border-blue-400 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                <Mail className="size-4" aria-hidden="true" /> Mandame un mensaje
              </a>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <span>Mi carrera · Gestión de Negocios · Plan L20</span>
              <span>Verificá la oferta y los requisitos de inscripción en el SGA.</span>
            </div>
          </footer>
        </main>
      </div>

      {/* Mobile navigation lives at the bottom for thumb reach and frees vertical space. */}
      <div className="fixed inset-x-0 bottom-0 z-50 border-t border-slate-200 bg-white/90 pb-[env(safe-area-inset-bottom)] shadow-[var(--shadow-lift)] backdrop-blur-md lg:hidden">
        <div className="mx-auto max-w-lg px-3 py-1.5">{navigation(true)}</div>
      </div>

      {notice ? (
        <div
          role={notice.error ? "alert" : "status"}
          onMouseEnter={() => setNoticePaused(true)}
          onMouseLeave={() => setNoticePaused(false)}
          onFocus={() => setNoticePaused(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setNoticePaused(false);
          }}
          className={`fixed bottom-24 left-4 right-4 z-[70] flex items-center gap-3 rounded-2xl border bg-white p-4 shadow-xl sm:left-auto sm:max-w-lg lg:bottom-5 ${notice.error ? "border-rose-200" : "border-slate-200"}`}
        >
          <span className={notice.error ? "text-rose-700" : "text-emerald-700"}>{notice.error ? <AlertCircle className="size-5" aria-hidden="true" /> : <CheckCircle2 className="size-5" aria-hidden="true" />}</span>
          <p className="flex-1 text-sm text-slate-700">{notice.message}</p>
          {notice.previous ? <button type="button" onClick={undo} className="min-h-10 rounded-lg px-2 text-xs font-semibold text-blue-700">Deshacer</button> : null}
          <button type="button" aria-label="Cerrar aviso" onClick={() => setNotice(null)} className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-slate-100"><X className="size-4" aria-hidden="true" /></button>
        </div>
      ) : null}
      <CourseDrawer materia={selectedCourse} materias={materias} progreso={progreso} habilitada={selectedCourse ? materiasHabilitadas[selectedCourse.id] ?? false : false} onClose={closeCourse} onSetEstado={setCourseStatus} onOpenCourse={setSelectedCourseId} onUndo={notice?.previous && notice.courseId === selectedCourseId ? undo : undefined} />
      {sgaImport.open ? (
        <SgaImportModal
          open
          onClose={closeSgaImport}
          materias={materias}
          progreso={progreso}
          clipboardPromise={sgaImport.clipboard}
          onApply={applySgaImport}
        />
      ) : null}
      <Modal open={confirmation !== null || pendingBackup !== null} onClose={() => { setConfirmation(null); setPendingBackup(null); }} labelledBy="confirm-title" className="m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl p-6">
        <span className="mb-4 grid size-12 place-items-center rounded-2xl bg-blue-50 text-blue-700">{pendingBackup ? <Upload className="size-5" /> : <Undo2 className="size-5" />}</span>
        <h2 id="confirm-title" className="text-xl font-semibold tracking-tight">{pendingBackup ? "Restaurar tu copia" : confirmation === "reset" ? "¿Reiniciar los estados?" : "¿Cerrar la cursada?"}</h2>
        <p className="mt-3 text-sm leading-6 text-slate-600">{pendingBackup ? `“${pendingBackup.name}” contiene ${pendingBackup.data.materiasConProgreso} ${pendingBackup.data.materiasConProgreso === 1 ? "materia" : "materias"} con progreso y ${pendingBackup.data.materiasPlanificadas} ${pendingBackup.data.materiasPlanificadas === 1 ? "materia planificada" : "materias planificadas"}. Reemplazará los apartados incluidos en la copia.` : confirmation === "reset" ? "Todas las materias volverán a pendientes. Tu minor y tus cuatrimestres se conservan. Podés deshacer el cambio desde el aviso." : `Las ${courseCount("cursando")} materias que estás cursando pasarán a regulares. Los finales quedarán pendientes.`}</p>
        {pendingBackup ? <button type="button" onClick={exportData} className="mt-3 inline-flex min-h-10 items-center gap-2 text-xs font-semibold text-blue-700"><Download className="size-4" /> Descargar una copia de mis datos actuales</button> : null}
        <div className="mt-6 flex justify-end gap-2"><button type="button" autoFocus onClick={() => { setConfirmation(null); setPendingBackup(null); }} className="min-h-11 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-600">Cancelar</button><button type="button" onClick={pendingBackup ? confirmImport : confirmAction} className={`min-h-11 rounded-xl px-4 text-sm font-semibold text-white ${confirmation === "reset" ? "bg-rose-700 hover:bg-rose-800" : "bg-blue-700 hover:bg-blue-800"}`}>{pendingBackup ? "Restaurar copia" : confirmation === "reset" ? "Reiniciar estados" : "Marcar regulares"}</button></div>
      </Modal>
    </div>
  );
}
