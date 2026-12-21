import { foroItbaCourseUrl } from "@/lib/scheduleUtils";
import type { ForoCourseReviews, ForoReview, ForoReviewSummary } from "@/types/reviews";

export const FORO_ITBA_ORIGIN = "https://foro-itba.vercel.app";
export const FORO_ITBA_SITEMAP_URL = `${FORO_ITBA_ORIGIN}/sitemap.xml`;

const SITEMAP_TTL_MS = 24 * 60 * 60 * 1000;
const STOP_WORDS = new Set([
  "para", "como", "desde", "entre", "sobre", "hacia", "hasta", "segun", "ante", "bajo",
  "esta", "este", "estos", "estas", "otros", "otras", "todos", "todas", "with", "from",
]);

let sitemapCache: { urls: string[]; expiresAt: number } | null = null;
let sitemapRequest: Promise<string[] | null> | null = null;

function requestInit(accept: string) {
  return {
    headers: { Accept: accept },
    next: { revalidate: 86_400 },
    signal: AbortSignal.timeout(8_000),
  };
}

function decodeFlightPayload(html: string): string | null {
  let flight = "";
  const chunks = html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g);
  for (const chunk of chunks) {
    try {
      flight += JSON.parse(chunk[1]) as string;
    } catch {
      return null;
    }
  }
  return flight || null;
}

function extractJsonValue(text: string, marker: string, beforeIndex: number): unknown {
  const markerIndex = text.lastIndexOf(marker, beforeIndex);
  if (markerIndex === -1) return null;
  const start = markerIndex + marker.length;
  const open = text[start];
  if (open !== "[" && open !== "{") return null;
  const close = open === "[" ? "]" : "}";
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let cursor = start; cursor < text.length; cursor += 1) {
    const char = text[cursor];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === open) depth += 1;
    else if (char === close) {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, cursor + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function validNumber(value: unknown, min: number, max?: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < min || (max !== undefined && value > max)) return null;
  return value;
}

function average(values: Array<number | null>): number | null {
  const present = values.filter((value): value is number => value !== null);
  if (present.length === 0) return null;
  const total = present.reduce((sum, value) => sum + value, 0);
  return Math.round((total / present.length) * 10) / 10;
}

export function parseForoSubjectPage(
  html: string,
  courseId: string,
  url: string,
): ForoCourseReviews | null {
  const flight = decodeFlightPayload(html);
  if (!flight) return null;
  const reviewsIndex = flight.indexOf('"reviews":[');
  if (reviewsIndex === -1) return null;

  const subject = extractJsonValue(flight, '"subject":', reviewsIndex);
  if (!subject || typeof subject !== "object" || Array.isArray(subject)) return null;
  if ((subject as { code?: unknown }).code !== courseId) return null;

  const careers = extractJsonValue(flight, '"careers":', reviewsIndex);
  const careerNames = new Map<string, string>();
  if (Array.isArray(careers)) {
    for (const career of careers) {
      if (!career || typeof career !== "object") continue;
      const entry = career as { id?: unknown; name?: unknown };
      if (typeof entry.id === "string" && typeof entry.name === "string") {
        careerNames.set(entry.id, entry.name);
      }
    }
  }

  const rawReviews = extractJsonValue(flight, '"reviews":', flight.length);
  if (!Array.isArray(rawReviews)) return null;

  const reviews: ForoReview[] = [];
  for (const rawReview of rawReviews) {
    if (!rawReview || typeof rawReview !== "object" || Array.isArray(rawReview)) continue;
    const item = rawReview as Record<string, unknown>;
    if (typeof item.id !== "string") continue;
    reviews.push({
      id: item.id,
      comment: typeof item.comment === "string" ? item.comment.trim() : "",
      difficulty: validNumber(item.difficulty, 1, 5),
      workload: validNumber(item.workload, 0),
      usefulness: validNumber(item.usefulness, 1, 5),
      termTaken: typeof item.term_taken === "string" ? item.term_taken : null,
      createdAt: typeof item.created_at === "string" ? item.created_at : null,
      careerName: typeof item.career_id === "string" ? careerNames.get(item.career_id) ?? null : null,
    });
  }

  const summary: ForoReviewSummary = {
    count: reviews.length,
    difficulty: average(reviews.map((review) => review.difficulty)),
    workload: average(reviews.map((review) => review.workload)),
    usefulness: average(reviews.map((review) => review.usefulness)),
  };

  return { courseId, url, available: true, reviews, summary };
}

export function parseForoSitemap(xml: string): string[] {
  const urls: string[] = [];
  const pattern = /<loc>\s*(https:\/\/foro-itba\.vercel\.app\/materias\/[^<\s]+)\s*<\/loc>/g;
  for (const match of xml.matchAll(pattern)) urls.push(match[1]);
  return urls;
}

function words(value: string): string[] {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es")
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 4 && !STOP_WORDS.has(word));
}

export function findForoSitemapUrl(
  urls: string[],
  courseId: string,
  courseName: string,
): string | null {
  const code = courseId.replaceAll(".", "-").toLocaleLowerCase("es");
  const prefix = `${FORO_ITBA_ORIGIN}/materias/${code}-`;
  const nameWords = new Set(words(courseName));
  if (nameWords.size === 0) return null;

  let best: { url: string; score: number } | null = null;
  for (const url of urls) {
    if (!url.startsWith(prefix)) continue;
    const slugWords = new Set(words(url.slice(prefix.length)));
    let score = 0;
    for (const word of slugWords) if (nameWords.has(word)) score += 1;
    if (score > 0 && (!best || score > best.score)) best = { url, score };
  }
  return best?.url ?? null;
}

async function fetchCoursePage(courseId: string, url: string): Promise<ForoCourseReviews | null> {
  try {
    const response = await fetch(url, requestInit("text/html"));
    if (!response.ok) return null;
    return parseForoSubjectPage(await response.text(), courseId, url);
  } catch {
    return null;
  }
}

async function loadSitemapUrls(): Promise<string[] | null> {
  if (sitemapCache && sitemapCache.expiresAt > Date.now()) return sitemapCache.urls;
  if (sitemapRequest) return sitemapRequest;

  sitemapRequest = (async () => {
    try {
      const response = await fetch(FORO_ITBA_SITEMAP_URL, requestInit("application/xml"));
      if (!response.ok) return null;
      const urls = parseForoSitemap(await response.text());
      if (urls.length === 0) return null;
      sitemapCache = { urls, expiresAt: Date.now() + SITEMAP_TTL_MS };
      return urls;
    } catch {
      return null;
    } finally {
      sitemapRequest = null;
    }
  })();

  return sitemapRequest;
}

export async function loadForoReviews(
  courseId: string,
  courseName: string,
): Promise<ForoCourseReviews> {
  const guessedUrl = foroItbaCourseUrl(courseId, courseName);
  const unavailable: ForoCourseReviews = {
    courseId,
    url: guessedUrl,
    available: false,
    reviews: [],
    summary: null,
  };

  const direct = await fetchCoursePage(courseId, guessedUrl);
  if (direct) return direct;

  const urls = await loadSitemapUrls();
  if (!urls) return unavailable;
  const resolvedUrl = findForoSitemapUrl(urls, courseId, courseName);
  if (!resolvedUrl || resolvedUrl === guessedUrl) return unavailable;

  return (await fetchCoursePage(courseId, resolvedUrl)) ?? {
    ...unavailable,
    url: resolvedUrl,
  };
}
