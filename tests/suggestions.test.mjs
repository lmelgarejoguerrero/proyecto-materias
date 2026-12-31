import assert from "node:assert/strict";
import test from "node:test";

import { loadTypeScript } from "./load-typescript.mjs";
import { createServerLoader } from "./load-server-typescript.mjs";

const {
  buildSuggestionEmail,
  buildSuggestionMailto,
  DEFAULT_SUGGESTION_FROM,
  MAX_SUGGESTION_MESSAGE_LENGTH,
  parseSuggestionDraft,
  SUGGESTION_TO_EMAIL,
} = loadTypeScript("src/lib/suggestionForm.ts");

function loadRoute({ key = "test-resend-key", fetchImpl, env = {} } = {}) {
  const fetchCalls = [];
  const route = createServerLoader({
    "next/server": {
      NextResponse: {
        json(body, init = {}) {
          return new Response(JSON.stringify(body), {
            status: init.status ?? 200,
            headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
          });
        },
      },
    },
  }, {
    process: { env: { ...(key ? { RESEND_API_KEY: key } : {}), ...env } },
    fetch: async (url, options) => {
      fetchCalls.push({ url, options });
      if (fetchImpl) return fetchImpl(url, options);
      return new Response(JSON.stringify({ id: "email-1" }), { status: 200 });
    },
    console: { error() {} },
  })("src/app/api/sugerencias/route.ts");
  return { POST: route.POST, fetchCalls };
}

function suggestionRequest(body, headers = {}) {
  return new Request("https://example.test/api/sugerencias", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.10", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test("el formulario valida nombre, email y sugerencia con mensajes claros", () => {
  const valid = parseSuggestionDraft({
    name: "  Juan\nPérez  ",
    email: " juan@example.com ",
    message: "  Me gustaría poder exportar el horario.  ",
    website: "",
  });
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.value, {
    name: "Juan Pérez",
    email: "juan@example.com",
    message: "Me gustaría poder exportar el horario.",
  });

  const cases = [
    [null, /formato válido/],
    [[], /formato válido/],
    [{ message: 123 }, /formato válido/],
    [{ message: "   " }, /Escribí tu sugerencia/],
    [{ message: "Hola" }, /al menos 5 caracteres/],
    [{ message: "x".repeat(MAX_SUGGESTION_MESSAGE_LENGTH + 1) }, /demasiado larga/],
    [{ email: "juan", message: "Una sugerencia válida" }, /formato válido/],
    [{ name: "x".repeat(81), message: "Una sugerencia válida" }, /nombre es demasiado largo/],
  ];
  for (const [input, pattern] of cases) {
    const result = parseSuggestionDraft(input);
    assert.equal(result.ok, false);
    assert.match(result.error, pattern);
  }
});

test("el mail incluye los datos del formulario, escapa HTML y responde al email indicado", () => {
  const payload = buildSuggestionEmail(
    { name: "Ana <Ríos>", email: "ana@example.com", message: "Hola <script>alert('x')</script> & gracias" },
    { now: new Date("2026-09-15T12:00:00.000Z"), from: "Mi carrera <sugerencias@midominio.com>" },
  );
  assert.equal(payload.from, "Mi carrera <sugerencias@midominio.com>");
  assert.deepEqual(payload.to, [SUGGESTION_TO_EMAIL]);
  assert.equal(payload.subject, "Sugerencia sobre Mi carrera · Ana <Ríos>");
  assert.equal(payload.reply_to, "ana@example.com");
  assert.match(payload.text, /Nombre: Ana <Ríos>/);
  assert.match(payload.text, /2026-09-15T12:00:00\.000Z/);
  assert.match(payload.text, /Hola <script>alert\('x'\)<\/script> & gracias/);
  assert.match(payload.html, /&lt;script&gt;/);
  assert.match(payload.html, /Ana &lt;Ríos&gt;/);
  assert.ok(!payload.html.includes("<script>alert"));

  const anonymous = buildSuggestionEmail({ name: "", email: "", message: "Solo un comentario" });
  assert.equal(anonymous.from, DEFAULT_SUGGESTION_FROM);
  assert.equal(anonymous.subject, "Sugerencia sobre Mi carrera");
  assert.equal("reply_to" in anonymous, false);
});

test("el enlace de respaldo por mail lleva el mensaje escrito", () => {
  const href = buildSuggestionMailto({ name: "Ana", email: "ana@example.com", message: "Hola & gracias" });
  assert.ok(href.startsWith(`mailto:${SUGGESTION_TO_EMAIL}?subject=Sugerencia%20sobre%20Mi%20carrera&body=`));
  const body = decodeURIComponent(href.split("&body=")[1]);
  assert.match(body, /Hola & gracias/);
  assert.match(body, /Nombre: Ana/);
  assert.match(body, /Email: ana@example.com/);
});

test("la API envía la sugerencia a Resend y devuelve ok", async () => {
  const { POST, fetchCalls } = loadRoute();
  const response = await POST(suggestionRequest({
    name: "Ana",
    email: "ana@example.com",
    message: "Agreguen un calendario de finales.",
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].url, "https://api.resend.com/emails");
  assert.equal(fetchCalls[0].options.method, "POST");
  assert.equal(fetchCalls[0].options.headers.Authorization, "Bearer test-resend-key");
  assert.ok(fetchCalls[0].options.signal);
  const payload = JSON.parse(fetchCalls[0].options.body);
  assert.deepEqual(payload.to, [SUGGESTION_TO_EMAIL]);
  assert.equal(payload.reply_to, "ana@example.com");
  assert.match(payload.subject, /Ana/);
  assert.match(payload.text, /Agreguen un calendario de finales\./);
});

test("la API permite configurar el remitente verificado por variable de entorno", async () => {
  const { POST, fetchCalls } = loadRoute({
    env: { SUGGESTION_FROM_EMAIL: "Mi carrera <sugerencias@midominio.com>" },
  });
  const response = await POST(suggestionRequest({ message: "Una idea para la app" }));
  assert.equal(response.status, 200);
  assert.equal(JSON.parse(fetchCalls[0].options.body).from, "Mi carrera <sugerencias@midominio.com>");
});

test("sin RESEND_API_KEY la API avisa que el envío no está configurado", async () => {
  const { POST, fetchCalls } = loadRoute({ key: "" });
  const response = await POST(suggestionRequest({ message: "Una idea para la app" }));
  assert.equal(response.status, 503);
  const data = await response.json();
  assert.match(data.error, /todavía no está habilitado/);
  assert.match(data.error, new RegExp(SUGGESTION_TO_EMAIL.replaceAll(".", "\\.")));
  assert.equal(fetchCalls.length, 0);
});

test("la API rechaza JSON inválido y campos inválidos sin llamar a Resend", async () => {
  const { POST, fetchCalls } = loadRoute();
  const malformed = await POST(suggestionRequest("{"));
  assert.equal(malformed.status, 400);
  assert.match((await malformed.json()).error, /No pudimos leer/);

  const invalid = await POST(suggestionRequest({ email: "no-es-un-mail", message: "Una sugerencia" }));
  assert.equal(invalid.status, 400);
  assert.match((await invalid.json()).error, /formato válido/);
  assert.equal(fetchCalls.length, 0);
});

test("un error de Resend se convierte en un 502 sin filtrar detalles internos", async () => {
  for (const fetchImpl of [
    async () => new Response(JSON.stringify({ message: "API key invalid: re_secret" }), { status: 401 }),
    async () => { throw new Error("network down re_secret"); },
  ]) {
    const { POST } = loadRoute({ fetchImpl });
    const response = await POST(suggestionRequest({ message: "Una sugerencia válida" }));
    assert.equal(response.status, 502);
    const data = await response.json();
    assert.match(data.error, /No pudimos enviar tu sugerencia/);
    assert.ok(!data.error.includes("re_secret"));
  }
});

test("el campo trampa descarta envíos de bots sin llamar a Resend", async () => {
  const { POST, fetchCalls } = loadRoute();
  const response = await POST(suggestionRequest({
    message: "Una sugerencia de un bot",
    website: "https://spam.example",
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(fetchCalls.length, 0);
});

test("la API limita envíos repetidos por IP y permite reintentar con Retry-After", async () => {
  const { POST, fetchCalls } = loadRoute();
  for (let index = 0; index < 5; index += 1) {
    const response = await POST(suggestionRequest({ message: `Sugerencia número ${index}` }));
    assert.equal(response.status, 200);
  }
  const limited = await POST(suggestionRequest({ message: "Una sugerencia más" }));
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("Retry-After")) > 0);
  assert.match((await limited.json()).error, /varias sugerencias seguidas/);
  assert.equal(fetchCalls.length, 5);

  const otherIp = await POST(suggestionRequest(
    { message: "Desde otra IP" },
    { "x-forwarded-for": "198.51.100.7" },
  ));
  assert.equal(otherIp.status, 200);
  assert.equal(fetchCalls.length, 6);
});
