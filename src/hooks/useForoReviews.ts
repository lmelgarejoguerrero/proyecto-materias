"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import type { ForoCourseReviews } from "@/types/reviews";

const reviewCache = new Map<string, ForoCourseReviews>();

function cachedCourses(ids: string[]): Record<string, ForoCourseReviews> {
  const result: Record<string, ForoCourseReviews> = {};
  for (const id of ids) {
    const value = reviewCache.get(id);
    if (value) result[id] = value;
  }
  return result;
}

export function useForoReviews(ids: string[]) {
  const key = [...new Set(ids)].filter(Boolean).sort().join(",");
  const list = useMemo(() => (key ? key.split(",") : []), [key]);
  const [results, setResults] = useState<Record<string, ForoCourseReviews>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [attempt, setAttempt] = useState(0);

  const missing = list.filter((id) => !reviewCache.has(id) && !(id in errors));

  useEffect(() => {
    const pending = list.filter((id) => !reviewCache.has(id) && !(id in errors));
    if (pending.length === 0) return;

    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch(`/api/resenas?ids=${encodeURIComponent(pending.join(","))}`, {
          signal: controller.signal,
        });
        const data = (await response.json()) as {
          courses?: Record<string, ForoCourseReviews>;
          error?: string;
        };
        if (!response.ok) throw new Error(data.error || "No se pudieron cargar las reseñas.");
        if (controller.signal.aborted) return;
        const entries = data.courses ?? {};
        for (const [id, value] of Object.entries(entries)) reviewCache.set(id, value);
        const withoutData = pending.filter((id) => !(id in entries));
        setResults((current) => ({ ...current, ...entries }));
        if (withoutData.length > 0) {
          setErrors((current) => ({
            ...current,
            ...Object.fromEntries(withoutData.map((id) => [id, "Sin datos de reseñas."])),
          }));
        }
      } catch (caught) {
        if (controller.signal.aborted) return;
        const message = caught instanceof Error ? caught.message : "No se pudieron cargar las reseñas.";
        setErrors((current) => ({
          ...current,
          ...Object.fromEntries(pending.map((id) => [id, message])),
        }));
      }
    };
    void load();
    return () => controller.abort();
  }, [attempt, errors, list]);

  const retry = useCallback(() => {
    setErrors({});
    setAttempt((current) => current + 1);
  }, []);

  const courses = useMemo(
    () => ({ ...cachedCourses(list), ...results }),
    [list, results],
  );
  const error = list.map((id) => errors[id]).find(Boolean) ?? null;

  return { courses, loading: missing.length > 0, error, retry };
}
