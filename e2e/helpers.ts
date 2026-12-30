import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect, type Page } from "@playwright/test";

const scheduleFixture = readFileSync(
  resolve(process.cwd(), "e2e/fixtures/horarios.json"),
  "utf8",
);

export const PROGRESS_KEY = "malla-curricular:progreso:v1";
export const PLANNER_KEY = "tablero-materias:planificador:v1";

export interface SeedOptions {
  progress?: Record<string, string>;
  planner?: Record<string, unknown>;
  minors?: string[];
  planMinors?: string[];
  theme?: "light" | "dark";
}

export interface StoredPlanner {
  version: number;
  slotActivoId?: string;
  planificador: Record<string, string[]>;
  comisiones: Record<string, Record<string, string>>;
  bloqueos?: Record<string, Array<{ id: string; day: string; from: string; to: string; label: string }>>;
  sinAuto?: string[];
  materiasFijas?: string[];
  comisionesFijas?: string[];
}

/** Sirve una oferta fija para que las pruebas no dependan de la red. */
export async function mockSchedules(page: Page) {
  await page.route("**/api/horarios", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: scheduleFixture }),
  );
}

/**
 * Fecha fija de las pruebas: 15/09/2026, dentro del 2° cuatrimestre de 2026.
 * Así los cuatrimestres esperados no dependen del día en que se corran.
 */
export const E2E_NOW = new Date(2026, 8, 15, 12, 0, 0);

/**
 * Siembra localStorage una sola vez por contexto de navegador.
 * El marcador evita pisar los cambios del usuario después de recargar.
 */
export async function seedStorage(page: Page, options: SeedOptions) {
  await page.clock.setFixedTime(E2E_NOW);
  await page.addInitScript((seed) => {
    if (localStorage.getItem("__e2e_seeded__") === "1") return;
    if (seed.progress !== undefined) {
      localStorage.setItem("malla-curricular:progreso:v1", JSON.stringify(seed.progress));
    }
    if (seed.planner !== undefined) {
      localStorage.setItem("tablero-materias:planificador:v1", JSON.stringify(seed.planner));
    }
    if (seed.minors !== undefined) {
      localStorage.setItem("malla-curricular:minors:v1", JSON.stringify(seed.minors));
    }
    if (seed.planMinors !== undefined) {
      localStorage.setItem("malla-curricular:plan-minors:v1", JSON.stringify(seed.planMinors));
    }
    if (seed.theme !== undefined) {
      localStorage.setItem("malla-curricular:theme:v1", seed.theme);
    }
    localStorage.setItem("__e2e_seeded__", "1");
  }, options);
}

export function plannerState(
  plan: Record<string, string[]>,
  extra: Partial<StoredPlanner> = {},
): Record<string, unknown> {
  return {
    version: 3,
    slotActivoId: Object.keys(plan).sort()[0] ?? "2026-2",
    planificador: plan,
    comisiones: {},
    bloqueos: {},
    ...extra,
  };
}

export async function readPlanner(page: Page): Promise<StoredPlanner> {
  return page.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as StoredPlanner) : { version: 3, planificador: {}, comisiones: {} };
  }, PLANNER_KEY);
}

export function commissionSelect(page: Page, courseId: string) {
  return page.locator(`select[id="commission-select-${courseId}"]`);
}

export async function pickCommission(page: Page, courseId: string, letter: string) {
  const select = commissionSelect(page, courseId);
  await expect(select).toBeEnabled();
  const value = await select.locator("option").evaluateAll(
    (options, target) =>
      options.find((option) => option.textContent?.includes(`Comisión ${target}`))?.getAttribute("value") ?? "",
    letter,
  );
  expect(value, `Comisión ${letter} de ${courseId}`).not.toBe("");
  await select.selectOption(value);
  return value;
}

export async function addBlock(
  page: Page,
  block: { day: string; from: string; to: string; label: string },
) {
  const details = page.getByRole("region", { name: "Bloqueos" }).locator("details");
  if (!(await details.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await details.locator("summary").click();
  }
  await page.getByLabel("Día").selectOption(block.day);
  await page.getByLabel("Desde").fill(block.from);
  await page.getByLabel("Hasta").fill(block.to);
  await page.getByLabel("Actividad").fill(block.label);
  await page.getByRole("button", { name: /^Bloquear/ }).click();
  await expect(page.getByText(`${block.from}–${block.to}`).first()).toBeVisible();
}

export async function suggestPlanFromPlanner(page: Page) {
  await page.getByRole("button", { name: /Armar plan sugerido/ }).first().click();
  const dialog = page.getByRole("dialog", { name: "Elegí tu plan sugerido" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: /^(Usar este plan|Reemplazar planificación)$/ }).click();
  await expect(dialog).toBeHidden();
}
