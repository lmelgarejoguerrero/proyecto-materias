import { expect, test } from "@playwright/test";

import { mockSchedules, PROGRESS_KEY, seedStorage } from "./helpers";

test.describe("Cambio de estado masivo en Mi avance", () => {
  test.beforeEach(async ({ page }) => {
    await mockSchedules(page);
    await seedStorage(page, { progress: { "81.06": "regular" } });
  });

  test("selecciona varias materias, aplica un estado, permite deshacer y persiste", async ({ page }) => {
    await page.goto("/#avance");
    await expect(page.getByRole("heading", { level: 1, name: "Mi avance" })).toBeVisible();

    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    const actions = page.getByRole("region", { name: "Acciones de selección múltiple" });
    await expect(actions).toBeVisible();
    await expect(actions.getByRole("status")).toHaveText("0 seleccionadas");

    // En modo selección, tocar una tarjeta la selecciona en vez de abrir el detalle.
    await page.getByTestId("course-71.20").click();
    await page.getByTestId("course-71.30").click();
    await expect(page.getByTestId("course-71.20")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("course-71.20")).toHaveAttribute("data-selected", "true");
    await expect(actions.getByRole("status")).toHaveText("2 seleccionadas");
    await expect(page.getByRole("button", { name: "Aplicar (2)" })).toBeVisible();

    await actions.getByLabel("Marcar seleccionadas como").selectOption("cursando");
    await page.getByRole("button", { name: "Aplicar (2)" }).click();

    await expect(actions).toBeHidden();
    const notice = page.getByRole("status").filter({ hasText: "2 materias marcadas como en curso." });
    await expect(notice).toBeVisible();

    const progress = async () =>
      page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? "{}"), PROGRESS_KEY);
    expect(await progress()).toEqual({
      "81.06": "regular",
      "71.20": "cursando",
      "71.30": "cursando",
    });

    // Persiste al recargar.
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Mi avance" })).toBeVisible();
    expect(await progress()).toMatchObject({ "71.20": "cursando", "71.30": "cursando" });

    // El mismo cambio se puede hacer y deshacer en bloque.
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();
    await page.getByTestId("course-71.20").click();
    await page.getByTestId("course-71.30").click();
    await page.getByRole("region", { name: "Acciones de selección múltiple" })
      .getByLabel("Marcar seleccionadas como")
      .selectOption("aprobada");
    await page.getByRole("button", { name: "Aplicar (2)" }).click();
    await expect(page.getByRole("status").filter({ hasText: "2 materias marcadas como aprobadas." })).toBeVisible();
    expect(await progress()).toMatchObject({ "71.20": "aprobada", "71.30": "aprobada" });

    await page.getByRole("button", { name: "Deshacer" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Cambio deshecho. Recuperaste el estado anterior." })).toBeVisible();
    expect(await progress()).toEqual({
      "81.06": "regular",
      "71.20": "cursando",
      "71.30": "cursando",
    });
  });

  test("selecciona todas las visibles, cancela con Escape y no cambia nada al salir", async ({ page }) => {
    await page.goto("/#avance");
    await page.getByRole("button", { name: "Seleccionar", exact: true }).click();

    // Filtramos por búsqueda para acotar las visibles y seleccionarlas todas.
    await page.getByPlaceholder("Buscar por nombre o código…").fill("Sistemas Contables");
    await expect(page.locator('[data-testid^="course-"]')).toHaveCount(1);
    const actions = page.getByRole("region", { name: "Acciones de selección múltiple" });
    await actions.getByRole("button", { name: "Seleccionar la visible" }).click();
    await expect(actions.getByRole("status")).toHaveText("1 seleccionada");
    await expect(page.getByTestId("course-81.07")).toHaveAttribute("data-selected", "true");

    await page.keyboard.press("Escape");
    await expect(actions).toBeHidden();
    await expect(page.getByRole("button", { name: "Seleccionar", exact: true })).toBeVisible();
    const stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? "{}"), PROGRESS_KEY);
    expect(stored).toEqual({ "81.06": "regular" });
  });
});
