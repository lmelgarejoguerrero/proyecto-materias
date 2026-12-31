import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./load-typescript.mjs";

const scheduleColors = loadTypeScript("src/lib/scheduleColors.ts");
const { SCHEDULE_COLORS, assignScheduleColors } = scheduleColors;

test("asigna un color distinto a cada materia mientras haya tonos disponibles", () => {
  const courseIds = ["11.84", "81.24", "10.09", "11.83", "81.48", "81.21", "81.68", "71.20"];
  const assignments = assignScheduleColors([...courseIds, "11.84", "81.24"]);
  assert.equal(assignments.size, courseIds.length);
  const assigned = courseIds.map((courseId) => assignments.get(courseId));
  assert.equal(new Set(assigned).size, courseIds.length);
  for (const index of assigned) {
    assert.ok(Number.isInteger(index) && index >= 0 && index < SCHEDULE_COLORS.length);
  }
  assert.deepEqual([...assignScheduleColors([...courseIds].reverse())], [...assignments]);
  assert.deepEqual([...assignScheduleColors(courseIds)], [...assignments]);
});

test("reparte los tonos de forma pareja cuando hay más materias que colores", () => {
  const courseIds = Array.from({ length: 37 }, (_, index) => `${String(index + 10).padStart(2, "0")}.01`);
  const assignments = assignScheduleColors(courseIds);
  const usage = Array.from({ length: SCHEDULE_COLORS.length }, () => 0);
  for (const index of assignments.values()) usage[index] += 1;
  assert.equal(assignments.size, courseIds.length);
  assert.ok(usage.every((count) => count > 0));
  assert.ok(Math.max(...usage) - Math.min(...usage) <= 1);
});
