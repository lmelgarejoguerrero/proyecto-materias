export const SUGGESTION_TO_EMAIL = "lmelgarejoguerrero@itba.edu.ar";
export const SUGGESTION_SUBJECT = "Sugerencia sobre Mi carrera";
export const DEFAULT_SUGGESTION_FROM = "Mi carrera <onboarding@resend.dev>";

export const MAX_SUGGESTION_NAME_LENGTH = 80;
export const MAX_SUGGESTION_EMAIL_LENGTH = 254;
export const MAX_SUGGESTION_MESSAGE_LENGTH = 2000;
export const MIN_SUGGESTION_MESSAGE_LENGTH = 5;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface SuggestionMessage {
  name: string;
  email: string;
  message: string;
}

export type SuggestionParseResult =
  | { ok: true; value: SuggestionMessage; website: string }
  | { ok: false; error: string };

export interface SuggestionEmailPayload {
  from: string;
  to: string[];
  subject: string;
  text: string;
  html: string;
  reply_to?: string;
}

function cleanSingleLine(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
}

function cleanMessage(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim();
}

export function parseSuggestionDraft(raw: unknown): SuggestionParseResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "El mensaje no tiene un formato válido." };
  }
  const record = raw as Record<string, unknown>;
  for (const field of ["name", "email", "message", "website"] as const) {
    if (record[field] !== undefined && typeof record[field] !== "string") {
      return { ok: false, error: "El mensaje no tiene un formato válido." };
    }
  }

  const website = typeof record.website === "string" ? record.website.trim() : "";
  const name = cleanSingleLine(typeof record.name === "string" ? record.name : "");
  const email = cleanSingleLine(typeof record.email === "string" ? record.email : "");
  const message = cleanMessage(typeof record.message === "string" ? record.message : "");

  if (name.length > MAX_SUGGESTION_NAME_LENGTH) {
    return { ok: false, error: `El nombre es demasiado largo (máximo ${MAX_SUGGESTION_NAME_LENGTH} caracteres).` };
  }
  if (email.length > MAX_SUGGESTION_EMAIL_LENGTH) {
    return { ok: false, error: `El email es demasiado largo (máximo ${MAX_SUGGESTION_EMAIL_LENGTH} caracteres).` };
  }
  if (email && !EMAIL_PATTERN.test(email)) {
    return { ok: false, error: "Revisá el email: tiene que tener un formato válido." };
  }
  if (!message) {
    return { ok: false, error: "Escribí tu sugerencia antes de enviarla." };
  }
  if (message.length < MIN_SUGGESTION_MESSAGE_LENGTH) {
    return { ok: false, error: `Contame un poco más: la sugerencia tiene que tener al menos ${MIN_SUGGESTION_MESSAGE_LENGTH} caracteres.` };
  }
  if (message.length > MAX_SUGGESTION_MESSAGE_LENGTH) {
    return { ok: false, error: `La sugerencia es demasiado larga (máximo ${MAX_SUGGESTION_MESSAGE_LENGTH} caracteres).` };
  }

  return { ok: true, value: { name, email, message }, website };
}

export function escapeSuggestionHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function buildSuggestionEmail(
  input: SuggestionMessage,
  options: { from?: string; to?: string; now?: Date } = {},
): SuggestionEmailPayload {
  const name = cleanSingleLine(input.name);
  const email = cleanSingleLine(input.email);
  const message = cleanMessage(input.message);
  const date = (options.now ?? new Date()).toISOString();
  const from = options.from?.trim() || DEFAULT_SUGGESTION_FROM;
  const to = options.to?.trim() || SUGGESTION_TO_EMAIL;
  const subject = name ? `${SUGGESTION_SUBJECT} · ${name}` : SUGGESTION_SUBJECT;

  const text = [
    "Nueva sugerencia desde Mi carrera",
    "",
    `Nombre: ${name || "No indicado"}`,
    `Email: ${email || "No indicado"}`,
    `Fecha: ${date}`,
    "",
    "Mensaje:",
    message,
  ].join("\n");

  const html = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.55;">
      <h2 style="margin: 0 0 16px;">Nueva sugerencia desde Mi carrera</h2>
      <p style="margin: 0 0 4px;"><strong>Nombre:</strong> ${escapeSuggestionHtml(name || "No indicado")}</p>
      <p style="margin: 0 0 4px;"><strong>Email:</strong> ${escapeSuggestionHtml(email || "No indicado")}</p>
      <p style="margin: 0 0 16px;"><strong>Fecha:</strong> ${escapeSuggestionHtml(date)}</p>
      <div style="white-space: pre-wrap; border-left: 3px solid #1d4ed8; padding-left: 12px;">${escapeSuggestionHtml(message)}</div>
    </div>
  `.trim();

  return {
    from,
    to: [to],
    subject,
    text,
    html,
    ...(email ? { reply_to: email } : {}),
  };
}

export function buildSuggestionMailto(input: Partial<SuggestionMessage>): string {
  const name = cleanSingleLine(input.name ?? "");
  const email = cleanSingleLine(input.email ?? "");
  const message = cleanMessage(input.message ?? "");
  const lines = [
    message || "Contame tu sugerencia o idea para mejorar la app:",
    "",
    name ? `Nombre: ${name}` : "",
    email ? `Email: ${email}` : "",
  ].filter((line, index) => index < 2 || line);
  return `mailto:${SUGGESTION_TO_EMAIL}?subject=${encodeURIComponent(SUGGESTION_SUBJECT)}&body=${encodeURIComponent(lines.join("\n").trim())}`;
}
