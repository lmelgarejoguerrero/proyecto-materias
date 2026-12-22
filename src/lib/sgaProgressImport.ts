import type { EstadoMateria, MateriaPlan, ProgresoMaterias } from "@/types/plan";

export interface SgaImportEntry {
  courseId: string;
  courseName: string;
  status: EstadoMateria;
  /** El código del SGA no estaba en el plan y se reconoció por nombre. */
  matchedByName: boolean;
}

export interface SgaImportResult {
  entries: SgaImportEntry[];
  statuses: ProgresoMaterias;
  unknownCourseIds: string[];
  counts: Record<EstadoMateria, number>;
}

/**
 * Parser for the "Historia académica" page of the ITBA SGA, from clipboard text,
 * the HTML clipboard flavor or a saved HTML file. It only derives subject states:
 * grades are read to classify a subject, never stored.
 */

const CHECK_MARKS = "✓✔✅☑";
const COURSE_LINE = /^(.{0,64}?)(\d{2}\.\d{2})(?!\d)(.*)$/u;
const MARK_ONLY_LINE = /^[✓✔✅☑\ufe0f\s|]+$/u;
const CURSADA_GRADE =
  /(\d{1,2}(?:[.,]\d+)?|Aprobado|Aprobada|Ausente)\s+(Primer|Segundo|1\s*[°º]|2\s*[°º]|1(?:er|ro)\.?|2(?:do)\.?)\s*Cuat(?:rimestre)?\.?\s*(?:de\s+)?(20\d{2})/gi;
const FINAL_GRADE = /(\d{1,2}(?:[.,]\d+)?)\s*\(?\s*\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\s*\)?/g;
const FINAL_ABSENT = /\bAusente\b\s*(?:\([^)]*\))?/i;
const FINAL_APPROVED_WORD = /\b(?:Aprobado|Aprobada)\b/i;
const CURSANDO_WORD = /\bCursando\b/i;
const APPROVED_LABEL = /^(?:cursada\s+y\s+final\s+aprobad[ao]s?|(?:materia\s+)?aprobad[ao]s?(?:\s+por\s+equivalencias?)?)$/;
const NEUTRAL_LABEL =
  /^(?:materia\s+)?(?:cursada\s+(?:aprobad[ao]s?|desaprobad[ao]s?|regular|pendiente|en\s+curso|cursando|libre)|final\s+(?:aprobad[ao]s?|desaprobad[ao]s?|pendiente)|no\s+aprobad[ao]s?|desaprobad[ao]s?|regular|pendiente|cursando|en\s+curso|libre|ausente)$/;
// El SGA muestra "Cursada aprobada" cuando solo se aprobó la cursada: no es un final aprobado.
const STATUS_PHRASE =
  /\b(?:cursada\s+(?:y\s+final\s+)?(?:aprobad[ao]s?|desaprobad[ao]s?|regular|pendiente|en\s+curso|cursando|libre)|final\s+(?:aprobad[ao]s?|desaprobad[ao]s?|pendiente)|no\s+aprobad[ao]s?|desaprobad[ao]s?)\b/gi;
const PRIORITY: Record<EstadoMateria, number> = {
  pendiente: 0,
  cursando: 1,
  regular: 2,
  aprobada: 3,
};

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ",
  aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", uuml: "ü",
  Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", Uuml: "Ü",
  ordm: "º", ordf: "ª", deg: "°", check: "✓", checkmark: "✔",
};

function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]+);/gi, (match, entity: string) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (entity.startsWith("#")) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[entity] ?? ENTITIES[entity.toLocaleLowerCase("en")] ?? match;
  });
}

function normalizeName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function normalizeLines(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/\u00a0/g, " ")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

/** Accepts plain text copied from SGA, a saved HTML page, or the HTML clipboard flavor. */
export function htmlToText(value: string): string {
  const withIcons = value.replace(
    /<(?:img|svg|i|span)\b[^>]*\b(?:alt|aria-label|title)=["']([^"']+)["'][^>]*>(?:<\/span>)?/gi,
    (match, label: string) => {
      const normalized = normalizeName(label);
      // Solo un ícono de aprobada se convierte en tilde. "Cursada aprobada" o
      // "Cursada y final aprobados" son etiquetas de estado y deben leerse como texto.
      const approvedIcon =
        /^(?:materia\s+)?aprobad[ao]s?$/.test(normalized) ||
        /^(?:materia\s+)?aprobad[ao]s?\s+por\s+equivalencias?$/.test(normalized) ||
        normalized === "cursada y final aprobados";
      if (approvedIcon) return " ✓ ";
      if (normalized === "cursando" || normalized === "en curso") return " Cursando ";
      return ` ${label} `;
    },
  );
  if (!/<\/?[a-z][a-z0-9]*\b[^>]*>/i.test(withIcons)) {
    return normalizeLines(decodeEntities(withIcons));
  }
  const text = withIcons
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:td|th)>/gi, "\t")
    .replace(/<\/(?:tr|p|div|li|h[1-6])>/gi, "\n")
    .replace(/<hr\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return normalizeLines(decodeEntities(text));
}

function courseName(value: string): string {
  let name = value.replace(/\s+/g, " ").trim();
  const cutMarkers = [
    /\(\s*\d+\s*Cr[eé]ditos?\s*\)/i,
    /\s[-–—]\s*Comisi[oó]n\b/i,
    /\s\d{1,2}(?:[.,]\d+)?\s+(?:Primer|Segundo|1\s*[°º]|2\s*[°º]|1(?:er|ro)\.?|2(?:do)\.?)\s*Cuat/i,
    /\s(?:Aprobado|Aprobada|Ausente)\s+(?:Primer|Segundo|1\s*[°º]|2\s*[°º]|1(?:er|ro)\.?|2(?:do)\.?)\s*Cuat/i,
    /\s\d{1,2}(?:[.,]\d+)?\s*\(\s*\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\s*\)/,
  ];
  for (const marker of cutMarkers) {
    const match = marker.exec(name);
    if (match?.index !== undefined && match.index > 0) name = name.slice(0, match.index);
  }
  return name.replace(/^[\s\-–—:.]+/, "").replace(/[\s\-–—:]+$/, "").trim();
}

function parseGrade(raw: string): number {
  return Number(raw.replace(",", "."));
}

function prefixLabel(prefix: string): string {
  return normalizeName(prefix.replace(/[^a-zA-Z\u00c0-\u024f]+/g, " "));
}

function parseCourseLine(line: string): { courseId: string; name: string; label: string; markedApproved: boolean } | null {
  const match = line.match(COURSE_LINE);
  if (!match) return null;
  const [, rawPrefix, courseId, rawRest] = match;
  const label = prefixLabel(rawPrefix);
  const markedApproved = [...rawPrefix].some((char) => CHECK_MARKS.includes(char)) || APPROVED_LABEL.test(label);
  if (label && !APPROVED_LABEL.test(label) && !NEUTRAL_LABEL.test(label)) return null;
  const rest = rawRest.trimStart();
  // Evita confundir fechas con puntos (17.12.2026) o montos con un código de materia.
  const restLooksLikeCourse = rest.length === 0 || /^[-–—:]/.test(rest) || /^\p{L}/u.test(rest) || /^\d/.test(rest);
  if (!restLooksLikeCourse) return null;
  return { courseId, name: courseName(rawRest), label, markedApproved };
}

function hasApprovedFinalWord(text: string): boolean {
  const match = FINAL_APPROVED_WORD.exec(text);
  if (!match?.index) return Boolean(match);
  // "No aprobado" no cuenta como final aprobado.
  return !/\bno\s*$/i.test(text.slice(0, match.index));
}

function blockStatus(text: string, label: string, markedApproved: boolean): EstadoMateria | null {
  // El tilde verde de la fila es la señal más directa de "aprobada" del SGA.
  if (markedApproved) return "aprobada";
  // Las etiquetas de estado ("Cursada aprobada") no son notas ni finales aprobados.
  const body = text.replace(STATUS_PHRASE, " ");
  let cursadaSeen = false;
  let cursadaApproved = false;
  const rest = body.replace(CURSADA_GRADE, (_match: string, grade: string) => {
    cursadaSeen = true;
    if (/^\d/.test(grade)) {
      if (parseGrade(grade) >= 4) cursadaApproved = true;
    } else if (grade.toLocaleLowerCase("es").startsWith("aprob")) {
      cursadaApproved = true;
    }
    return " ";
  });

  const finalGrades = [...rest.matchAll(FINAL_GRADE)];
  const approvedFinalWord = hasApprovedFinalWord(rest);
  const finalSeen = finalGrades.length > 0 || FINAL_ABSENT.test(rest) || approvedFinalWord;
  const finalApproved = finalGrades.some((match) => parseGrade(match[1]) >= 4) || approvedFinalWord;

  if (finalApproved) return "aprobada";
  if (cursadaApproved) return "regular";
  if (CURSANDO_WORD.test(rest)) return "cursando";
  if (cursadaSeen || finalSeen) return "pendiente";
  if (/^(?:cursada\s+aprobad[ao]s?|regular)$/.test(label)) return "regular";
  if (label === "cursando" || label === "en curso" || label === "cursada en curso" || label === "cursada cursando") return "cursando";
  if (label && NEUTRAL_LABEL.test(label)) return "pendiente";
  return null;
}

interface CourseBlock {
  courseId: string;
  name: string;
  label: string;
  markedApproved: boolean;
  text: string;
}

function extractBlocks(text: string): CourseBlock[] {
  const blocks: CourseBlock[] = [];
  let current: { courseId: string; name: string; label: string; markedApproved: boolean; lines: string[] } | null = null;
  let pendingMark = false;

  const flush = () => {
    if (!current) return;
    blocks.push({ ...current, text: current.lines.join(" ") });
    current = null;
  };

  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;

    if (MARK_ONLY_LINE.test(line)) {
      pendingMark = pendingMark || /[✓✔✅☑]/u.test(line);
      continue;
    }

    const courseLine = parseCourseLine(line);
    if (courseLine) {
      flush();
      current = {
        courseId: courseLine.courseId,
        name: courseLine.name,
        label: courseLine.label,
        markedApproved: pendingMark || courseLine.markedApproved,
        lines: [line],
      };
      pendingMark = false;
      continue;
    }

    if (current) current.lines.push(line);
    pendingMark = false;
  }

  flush();
  return blocks;
}

export function parseSgaProgress(input: string, materias: MateriaPlan[]): SgaImportResult {
  const text = htmlToText(input);
  const byId = new Map(materias.map((materia) => [materia.id, materia]));
  const byName = new Map<string, MateriaPlan | null>();
  for (const materia of materias) {
    const key = normalizeName(materia.nombre);
    if (!key) continue;
    byName.set(key, byName.has(key) ? null : materia);
  }

  const entriesById = new Map<string, SgaImportEntry>();
  const unknown = new Set<string>();

  for (const block of extractBlocks(text)) {
    const status = blockStatus(block.text, block.label, block.markedApproved);
    if (!status) continue;

    let materia = byId.get(block.courseId);
    let matchedByName = false;
    if (!materia && block.name) {
      const candidate = byName.get(normalizeName(block.name));
      if (candidate) {
        materia = candidate;
        matchedByName = true;
      }
    }
    if (!materia) {
      unknown.add(block.courseId);
      continue;
    }

    const existing = entriesById.get(materia.id);
    if (!existing || PRIORITY[status] > PRIORITY[existing.status]) {
      entriesById.set(materia.id, {
        courseId: materia.id,
        courseName: materia.nombre,
        status,
        matchedByName,
      });
    }
  }

  const entries = [...entriesById.values()].sort((left, right) => left.courseId.localeCompare(right.courseId));
  const counts: Record<EstadoMateria, number> = { pendiente: 0, cursando: 0, regular: 0, aprobada: 0 };
  for (const entry of entries) counts[entry.status] += 1;

  return {
    entries,
    statuses: Object.fromEntries(entries.map((entry) => [entry.courseId, entry.status])),
    unknownCourseIds: [...unknown].sort(),
    counts,
  };
}

export interface SgaImportPreview {
  changes: Array<SgaImportEntry & { previous: EstadoMateria }>;
  unchanged: SgaImportEntry[];
}

/** Compares parsed statuses against saved progress, treating missing courses as pendiente. */
export function previewSgaProgress(result: SgaImportResult, progreso: ProgresoMaterias): SgaImportPreview {
  const changes: SgaImportPreview["changes"] = [];
  const unchanged: SgaImportEntry[] = [];
  for (const entry of result.entries) {
    const previous = progreso[entry.courseId] ?? "pendiente";
    if (previous === entry.status) unchanged.push(entry);
    else changes.push({ ...entry, previous });
  }
  return { changes, unchanged };
}
