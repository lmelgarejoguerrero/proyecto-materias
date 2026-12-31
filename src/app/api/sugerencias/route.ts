import { NextResponse } from "next/server";

import {
  buildSuggestionEmail,
  DEFAULT_SUGGESTION_FROM,
  parseSuggestionDraft,
  SUGGESTION_TO_EMAIL,
} from "@/lib/suggestionForm";

export const dynamic = "force-dynamic";

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const MAX_BODY_BYTES = 16_000;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 5;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" };
const NOT_CONFIGURED_ERROR = `El formulario todavía no está habilitado para enviar mails. Escribime directo a ${SUGGESTION_TO_EMAIL}.`;
const SEND_ERROR = `No pudimos enviar tu sugerencia. Intentá de nuevo en unos minutos o escribime directo a ${SUGGESTION_TO_EMAIL}.`;

const attempts = new Map<string, { count: number; resetAt: number }>();

function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "desconocida";
}

function takeAttempt(key: string, now: number): { allowed: boolean; retryAfter: number } {
  for (const [storedKey, entry] of attempts) {
    if (entry.resetAt <= now) attempts.delete(storedKey);
  }
  const current = attempts.get(key);
  if (!current || current.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfter: 0 };
  }
  if (current.count >= RATE_LIMIT_MAX_REQUESTS) {
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) };
  }
  current.count += 1;
  return { allowed: true, retryAfter: 0 };
}

function json(body: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { ...NO_STORE_HEADERS, ...extraHeaders } });
}

export async function POST(request: Request) {
  const declaredSize = Number(request.headers.get("content-length") ?? 0);
  if (declaredSize > MAX_BODY_BYTES) {
    return json({ error: "La sugerencia es demasiado larga." }, 413);
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ error: "No pudimos leer la sugerencia enviada." }, 400);
  }

  const parsed = parseSuggestionDraft(raw);
  if (!parsed.ok) return json({ error: parsed.error }, 400);

  // Los bots suelen completar campos ocultos: respondemos como si se hubiera enviado.
  if (parsed.website) return json({ ok: true });

  const rate = takeAttempt(clientKey(request), Date.now());
  if (!rate.allowed) {
    return json(
      { error: "Enviaste varias sugerencias seguidas. Esperá unos minutos antes de intentar de nuevo." },
      429,
      { "Retry-After": String(rate.retryAfter) },
    );
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return json({ error: NOT_CONFIGURED_ERROR }, 503);

  const payload = buildSuggestionEmail(parsed.value, {
    from: process.env.SUGGESTION_FROM_EMAIL?.trim() || DEFAULT_SUGGESTION_FROM,
    to: SUGGESTION_TO_EMAIL,
  });

  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) {
      return json({ error: SEND_ERROR }, 502);
    }
    return json({ ok: true });
  } catch {
    return json({ error: SEND_ERROR }, 502);
  }
}
