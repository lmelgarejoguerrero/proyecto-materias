import { NextResponse } from "next/server";

import planRaw from "@/data/planDeEstudio.json";
import { FORO_ITBA_ORIGIN, loadForoReviews } from "@/lib/foroReviews";
import type { PlanDeEstudio } from "@/types/plan";
import type { ForoCourseReviews } from "@/types/reviews";

const plan = planRaw as PlanDeEstudio;
const courseNames = new Map(plan.materias.map((materia) => [materia.id, materia.nombre]));
const COURSE_ID = /^\d{2}\.\d{2}$/;
const MAX_COURSES = 12;

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const requested = (requestUrl.searchParams.get("ids") ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => COURSE_ID.test(id));
  const ids = [...new Set(requested)];

  if (ids.length === 0) {
    return NextResponse.json(
      { error: "Indicá al menos una materia válida." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (ids.length > MAX_COURSES) {
    return NextResponse.json(
      { error: `Máximo ${MAX_COURSES} materias por consulta.` },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const entries = await Promise.all(
    ids.map(async (courseId): Promise<[string, ForoCourseReviews]> => {
      const courseName = courseNames.get(courseId);
      if (!courseName) {
        return [courseId, {
          courseId,
          url: `${FORO_ITBA_ORIGIN}/materias/${courseId.replaceAll(".", "-").toLocaleLowerCase("es")}`,
          available: false,
          reviews: [],
          summary: null,
        }];
      }
      return [courseId, await loadForoReviews(courseId, courseName)];
    }),
  );

  return NextResponse.json(
    { courses: Object.fromEntries(entries) },
    { headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" } },
  );
}
