import assert from "node:assert/strict";
import test from "node:test";
import { createServerLoader } from "./load-server-typescript.mjs";

function flightHtml(payload) {
  return `<!doctype html><html><body><script>self.__next_f.push([1,${JSON.stringify(payload)}])</script></body></html>`;
}

function subjectPayload({ code = "71.20", reviews = [] } = {}) {
  return `22:["$","$L34",null,{"subject":{"code":"${code}","name":"Informática General","slug":"71-20-informatica-general"},"careers":[{"id":"c1","name":"Licenciatura en Negocios"}],"reviews":${JSON.stringify(reviews)}}]`;
}

const REVIEWS = [
  {
    id: "r1", comment: " Muy buena ", difficulty: 4, workload: 6, usefulness: 3,
    term_taken: "1C 2024", created_at: "2026-12-02T22:24:58.798Z", career_id: "c1",
  },
  {
    id: "r2", comment: "", difficulty: 9, workload: -1, usefulness: 5,
    term_taken: null, created_at: null, career_id: "missing",
  },
];

const foro = createServerLoader()("src/lib/foroReviews.ts");

test("parses reviews and averages from a ForoITBA subject page", () => {
  const parsed = foro.parseForoSubjectPage(
    flightHtml(subjectPayload({ reviews: REVIEWS })),
    "71.20",
    "https://foro-itba.vercel.app/materias/71-20-informatica-general",
  );
  assert.ok(parsed);
  assert.equal(parsed.available, true);
  assert.deepEqual(parsed.summary, { count: 2, difficulty: 4, workload: 6, usefulness: 4 });
  assert.equal(parsed.reviews[0].comment, "Muy buena");
  assert.equal(parsed.reviews[0].careerName, "Licenciatura en Negocios");
  assert.equal(parsed.reviews[1].difficulty, null);
  assert.equal(parsed.reviews[1].workload, null);
  assert.equal(parsed.reviews[1].careerName, null);
});

test("rejects pages for another course or without review data", () => {
  assert.equal(foro.parseForoSubjectPage(flightHtml(subjectPayload({ code: "99.99", reviews: REVIEWS })), "71.20", "x"), null);
  assert.equal(foro.parseForoSubjectPage("<html><title>Materia no encontrada</title></html>", "71.20", "x"), null);
  assert.equal(foro.parseForoSubjectPage(flightHtml("22:[\"$L34\",null,{}]"), "71.20", "x"), null);
});

test("resolves abbreviated ForoITBA slugs through the sitemap without mismatching names", () => {
  const sitemap = `<urlset>
    <url><loc>https://foro-itba.vercel.app/materias/15-09-agile</loc></url>
    <url><loc>https://foro-itba.vercel.app/materias/15-65-derecho-digital</loc></url>
    <url><loc>https://foro-itba.vercel.app/materias/71-20-informatica-general</loc></url>
  </urlset>`;
  const urls = foro.parseForoSitemap(sitemap);
  assert.equal(urls.length, 3);
  assert.equal(foro.findForoSitemapUrl(urls, "15.09", "Agile, Lean y Lean Six Sigma"), "https://foro-itba.vercel.app/materias/15-09-agile");
  assert.equal(foro.findForoSitemapUrl(urls, "15.65", "Logística Internacional"), null);
  assert.equal(foro.findForoSitemapUrl(urls, "71.20", "Informática General"), "https://foro-itba.vercel.app/materias/71-20-informatica-general");
});

test("loads a course from the exact URL and falls back to the sitemap for abbreviated slugs", async () => {
  const requested = [];
  const fetch = async (url) => {
    requested.push(url);
    if (url.endsWith("/sitemap.xml")) {
      return new Response(`<urlset><url><loc>https://foro-itba.vercel.app/materias/15-09-agile</loc></url></urlset>`);
    }
    if (url.endsWith("/15-09-agile")) return new Response(flightHtml(subjectPayload({ code: "15.09", reviews: REVIEWS })));
    if (url.endsWith("/71-20-informatica-general")) return new Response(flightHtml(subjectPayload({ reviews: REVIEWS })));
    return new Response("<html>Materia no encontrada</html>");
  };
  const loader = createServerLoader({}, { fetch })("src/lib/foroReviews.ts");

  const direct = await loader.loadForoReviews("71.20", "Informática General");
  assert.equal(direct.available, true);
  assert.equal(direct.url, "https://foro-itba.vercel.app/materias/71-20-informatica-general");
  assert.equal(requested.length, 1);

  const resolved = await loader.loadForoReviews("15.09", "Agile, Lean y Lean Six Sigma");
  assert.equal(resolved.available, true);
  assert.equal(resolved.url, "https://foro-itba.vercel.app/materias/15-09-agile");
  assert.equal(resolved.summary.count, 2);

  const missing = await loader.loadForoReviews("71.72", "Computación cuántica para los negocios");
  assert.equal(missing.available, false);
  assert.equal(missing.summary, null);
});

test("the reviews route validates ids and returns a map of course reviews", async () => {
  let requests = 0;
  const fetch = async (url) => {
    requests += 1;
    if (url.includes("71-20-informatica-general")) {
      return new Response(flightHtml(subjectPayload({ reviews: REVIEWS })));
    }
    return new Response("<html>Materia no encontrada</html>");
  };
  const GET = createServerLoader({}, { fetch })("src/app/api/resenas/route.ts").GET;

  const invalid = await GET(new Request("https://example.test/api/resenas?ids=bad"));
  assert.equal(invalid.status, 400);
  assert.equal(requests, 0);

  const response = await GET(new Request("https://example.test/api/resenas?ids=71.20,71.20,71.72"));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.deepEqual(Object.keys(data.courses).sort(), ["71.20", "71.72"]);
  assert.equal(data.courses["71.20"].summary.count, 2);
  assert.equal(data.courses["71.72"].available, false);
});
