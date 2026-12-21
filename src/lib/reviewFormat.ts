export function formatReviewScore(value: number | null): string {
  if (value === null) return "—";
  return value.toLocaleString("es-AR", { maximumFractionDigits: 1 });
}

export function difficultyLabel(value: number | null): string {
  if (value === null) return "";
  const rounded = Math.round(value);
  if (rounded <= 1) return "Baja";
  if (rounded === 2) return "Media-baja";
  if (rounded === 3) return "Media";
  if (rounded === 4) return "Media-alta";
  return "Alta";
}
