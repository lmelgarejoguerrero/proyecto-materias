import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { mockSchedules, plannerState, seedStorage, type SeedOptions } from "./helpers";

const VIEWS = [
  { hash: "avance", heading: "Mi avance" },
  { hash: "minors", heading: "Mis electivas" },
  { hash: "planificar", heading: "Planificador" },
  { hash: "horario", heading: "Horario" },
] as const;

const BASE_PROGRESS = {
  "81.06": "aprobada",
  "93.21": "aprobada",
  "71.20": "regular",
  "71.30": "cursando",
};

const PLANNER = plannerState(
  { "2026-2": ["71.30", "81.07", "94.60", "94.61"] },
  {
    bloqueos: {
      "2026-2": [{ id: "block-1", day: "TUESDAY", from: "08:00", to: "10:00", label: "Trabajo" }],
    },
  },
);

async function axeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return results.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    targets: violation.nodes.map((node) => node.target.join(" ")),
  }));
}

async function openSeededView(page: Page, hash: string, seed: SeedOptions) {
  await mockSchedules(page);
  await seedStorage(page, seed);
  await page.goto(`/#${hash}`);
  const heading = VIEWS.find((view) => view.hash === hash)?.heading ?? "";
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  if (hash === "planificar" || hash === "horario") {
    await expect(page.locator('select[id^="commission-select-"]').first()).toBeEnabled();
  }
  await page.waitForTimeout(350);
}

const DEFAULT_SEED: SeedOptions = {
  progress: BASE_PROGRESS,
  planner: PLANNER,
  minors: ["tecnologia-datos"],
  planMinors: ["71.88", "81.29"],
};

test.describe("Accesibilidad", () => {
  test("las cuatro vistas no tienen violaciones automáticas de WCAG AA en escritorio", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const view of VIEWS) {
      await openSeededView(page, view.hash, DEFAULT_SEED);
      const violations = await axeViolations(page);
      expect(violations, `Vista ${view.hash}`).toEqual([]);
    }
  });

  test("las cuatro vistas no tienen violaciones de WCAG AA en modo oscuro y móvil", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const view of VIEWS) {
      await openSeededView(page, view.hash, { ...DEFAULT_SEED, theme: "dark" });
      const violations = await axeViolations(page);
      expect(violations, `Vista ${view.hash} (oscuro, móvil)`).toEqual([]);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(overflow.scrollWidth, `Desborde horizontal en ${view.hash}`).toBeLessThanOrEqual(overflow.clientWidth + 1);
    }
  });

  test("el diálogo de agregar materia atrapa el foco, no tiene violaciones y se cierra con Escape", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openSeededView(page, "planificar", DEFAULT_SEED);

    const trigger = page.getByRole("button", { name: "Agregar materia" }).first();
    await trigger.focus();
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Agregar materia" });
    await expect(dialog).toBeVisible();
    const search = dialog.getByRole("searchbox", { name: "Buscar materias para agregar al plan" });
    await expect(search).toBeFocused();

    for (let step = 0; step < 6; step += 1) {
      await page.keyboard.press("Tab");
      const focusInsideDialog = await page.evaluate(() => Boolean(document.activeElement?.closest("dialog")));
      expect(focusInsideDialog).toBe(true);
    }

    const violations = await axeViolations(page);
    expect(violations).toEqual([]);

    // Escape también cierra el diálogo cuando la búsqueda tiene texto.
    await search.fill("Contabilidad");
    await expect(search).toHaveValue("Contabilidad");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("el comparador de escenarios no tiene violaciones y se cierra con Escape", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openSeededView(page, "planificar", DEFAULT_SEED);
    await page.getByRole("button", { name: "Guardar escenario" }).click();
    const dialog = page.getByRole("dialog", { name: "Comparar escenarios" });
    await expect(dialog).toBeVisible();
    await page.waitForTimeout(200);
    const violations = await axeViolations(page);
    expect(violations).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("el tema y el ajuste automático exponen su estado de forma estable", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openSeededView(page, "planificar", DEFAULT_SEED);

    const themeToggle = page.getByRole("button", { name: "Modo oscuro", exact: true });
    await expect(themeToggle).toHaveAttribute("aria-pressed", "false");
    await themeToggle.click();
    await expect(themeToggle).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("html")).toHaveClass(/dark/);
    await themeToggle.click();
    await expect(themeToggle).toHaveAttribute("aria-pressed", "false");

    const autoSwitch = page.getByRole("switch", { name: "Ajuste automático", exact: true });
    await expect(autoSwitch).toHaveAttribute("aria-checked", "true");
  });

  test("la navegación móvil vive abajo, cambia de vista y mueve el foco al contenido", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openSeededView(page, "avance", DEFAULT_SEED);
    const desktopNav = page.getByRole("navigation", { name: "Secciones principales" });
    const mobileNav = page.getByRole("navigation", { name: "Navegación móvil" });
    await expect(desktopNav).toBeHidden();
    await expect(mobileNav).toBeVisible();

    const box = await mobileNav.boundingBox();
    expect(box).not.toBeNull();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(844 * 0.85);

    await mobileNav.getByRole("button", { name: "Planificador", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Planificador" })).toBeVisible();
    await expect(page.locator("main")).toBeFocused();
    await expect(mobileNav.getByRole("button", { name: "Planificador", exact: true })).toHaveAttribute("aria-current", "page");

    await page.getByRole("button", { name: "Agregar materia", exact: true }).first().click();
    const dialog = page.getByRole("dialog", { name: "Agregar materia" });
    const addSearch = dialog.getByRole("searchbox", { name: "Buscar materias para agregar al plan" });
    await expect(addSearch).toBeFocused();
    const fontSize = await addSearch.evaluate((element) => getComputedStyle(element).fontSize);
    expect(parseFloat(fontSize)).toBeGreaterThanOrEqual(16);
  });
});
