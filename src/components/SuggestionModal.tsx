"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Mail, Send, X } from "lucide-react";

import { Modal } from "@/components/Modal";
import {
  buildSuggestionMailto,
  MAX_SUGGESTION_EMAIL_LENGTH,
  MAX_SUGGESTION_MESSAGE_LENGTH,
  MAX_SUGGESTION_NAME_LENGTH,
  parseSuggestionDraft,
  SUGGESTION_TO_EMAIL,
} from "@/lib/suggestionForm";

interface SuggestionModalProps {
  open: boolean;
  onClose: () => void;
}

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:focus-visible:outline-blue-400";
const INPUT = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-400 dark:focus:ring-blue-950";
const NETWORK_ERROR = `No pudimos conectar con el servidor. Revisá tu conexión o escribime directo a ${SUGGESTION_TO_EMAIL}.`;

export function SuggestionModal({ open, onClose }: SuggestionModalProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  const mailtoHref = useMemo(
    () => buildSuggestionMailto({ name, email, message }),
    [email, message, name],
  );

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (status === "sending") return;

    const parsed = parseSuggestionDraft({ name, email, message, website });
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }

    setError(null);
    setStatus("sending");
    try {
      const response = await fetch("/api/sugerencias", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ name, email, message, website }),
        signal: AbortSignal.timeout(15_000),
      });
      const data = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) {
        setError(data?.error || `No pudimos enviar tu sugerencia. Escribime directo a ${SUGGESTION_TO_EMAIL}.`);
        setStatus("idle");
        return;
      }
      setName("");
      setEmail("");
      setMessage("");
      setWebsite("");
      setStatus("sent");
    } catch {
      setError(NETWORK_ERROR);
      setStatus("idle");
    }
  };

  const sending = status === "sending";

  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="suggestion-title"
      initialFocusRef={messageRef}
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-3xl p-0"
    >
      <div className="flex max-h-[88dvh] flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-100">
              <Mail className="size-4" aria-hidden="true" />
            </span>
            <div>
              <h2 id="suggestion-title" className="text-xl font-semibold text-slate-950">Dejame tu sugerencia</h2>
              <p className="mt-1 text-xs leading-5 text-slate-500">El mensaje llega directo a mi mail. No se guarda en este dispositivo.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className={`grid size-10 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-slate-400 hover:text-slate-950 ${FOCUS}`}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {status === "sent" ? (
          <div className="px-5 py-8 text-center">
            <div role="status">
              <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-100">
                <CheckCircle2 className="size-6" aria-hidden="true" />
              </span>
              <h3 className="mt-4 text-lg font-semibold tracking-tight text-slate-950">¡Gracias por tu sugerencia!</h3>
              <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-600">
                Me llegó tu mensaje a {SUGGESTION_TO_EMAIL}. Si dejaste tu mail, te respondo ahí.
              </p>
            </div>
            <button
              type="button"
              autoFocus
              onClick={onClose}
              className={`mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-5 text-sm font-semibold text-white transition hover:bg-blue-800 ${FOCUS}`}
            >
              Cerrar
            </button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-medium text-slate-600">Tu nombre (opcional)</span>
                <input
                  type="text"
                  value={name}
                  onChange={(event) => { setName(event.target.value); if (error) setError(null); }}
                  maxLength={MAX_SUGGESTION_NAME_LENGTH}
                  autoComplete="name"
                  placeholder="Cómo te llamás"
                  className={`mt-1.5 ${INPUT}`}
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-slate-600">Tu email (opcional)</span>
                <input
                  type="email"
                  value={email}
                  onChange={(event) => { setEmail(event.target.value); if (error) setError(null); }}
                  maxLength={MAX_SUGGESTION_EMAIL_LENGTH}
                  autoComplete="email"
                  inputMode="email"
                  placeholder="Para que te responda"
                  className={`mt-1.5 ${INPUT}`}
                />
              </label>
            </div>

            <div className="hidden" aria-hidden="true">
              <label htmlFor="suggestion-website">Tu sitio web</label>
              <input
                id="suggestion-website"
                name="website"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={website}
                onChange={(event) => setWebsite(event.target.value)}
              />
            </div>

            <label className="block">
              <span className="flex items-center justify-between gap-2 text-xs font-medium text-slate-600">
                <span>Tu sugerencia</span>
                <span className="font-normal tabular-nums text-slate-500" aria-hidden="true">
                  {message.length} / {MAX_SUGGESTION_MESSAGE_LENGTH}
                </span>
              </span>
              <textarea
                ref={messageRef}
                value={message}
                onChange={(event) => { setMessage(event.target.value); if (error) setError(null); }}
                maxLength={MAX_SUGGESTION_MESSAGE_LENGTH}
                rows={5}
                placeholder="Contame qué te gustaría mejorar o qué problema encontraste…"
                className={`mt-1.5 resize-y ${INPUT}`}
              />
            </label>

            {error ? (
              <div ref={errorRef} tabIndex={-1} role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-800 outline-none dark:border-rose-900 dark:bg-rose-950 dark:text-rose-100">
                <p>{error}</p>
                <a href={mailtoHref} className={`mt-1 inline-block font-semibold underline underline-offset-2 ${FOCUS}`}>
                  Escribirme directo por mail
                </a>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] leading-5 text-slate-500">
                Llega a {SUGGESTION_TO_EMAIL}.
              </p>
              <button
                type="submit"
                disabled={sending}
                className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 dark:disabled:bg-slate-700 dark:disabled:text-slate-400 ${FOCUS}`}
              >
                <Send className="size-4" aria-hidden="true" /> {sending ? "Enviando…" : "Enviar sugerencia"}
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
