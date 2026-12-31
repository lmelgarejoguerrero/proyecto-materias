/** Tonos disponibles para las materias del horario. Deben coincidir con los tokens --schedule-* de globals.css. */
export const SCHEDULE_COLORS = [
  "blue",
  "sky",
  "cyan",
  "teal",
  "green",
  "lime",
  "amber",
  "orange",
  "fuchsia",
  "violet",
] as const;

export const SCHEDULE_PALETTE_SIZE = SCHEDULE_COLORS.length;

/** FNV-1a de 32 bits: reparte los códigos de materia de forma estable entre todos los tonos. */
function hashCourseId(courseId: string): number {
  let hash = 2166136261;
  for (let index = 0; index < courseId.length; index += 1) {
    hash ^= courseId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Asigna un tono a cada materia del cuatrimestre.
 * Mientras haya colores libres ninguna materia comparte tono con otra; si sobran materias,
 * se reparten de forma pareja. El resultado es determinista para el mismo conjunto de materias.
 */
export function assignScheduleColors(courseIds: Iterable<string>): Map<string, number> {
  const uniqueIds = [...new Set(courseIds)].sort((left, right) => left.localeCompare(right));
  const usage = Array.from({ length: SCHEDULE_PALETTE_SIZE }, () => 0);
  const assignments = new Map<string, number>();

  for (const courseId of uniqueIds) {
    const start = hashCourseId(courseId) % SCHEDULE_PALETTE_SIZE;
    let chosen = start;
    for (let offset = 0; offset < SCHEDULE_PALETTE_SIZE; offset += 1) {
      const candidate = (start + offset) % SCHEDULE_PALETTE_SIZE;
      if (usage[candidate] === 0) {
        chosen = candidate;
        break;
      }
      if (usage[candidate] < usage[chosen]) chosen = candidate;
    }
    usage[chosen] += 1;
    assignments.set(courseId, chosen);
  }

  return assignments;
}
