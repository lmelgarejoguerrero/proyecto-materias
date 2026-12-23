import { expect, test } from "@playwright/test";

import { mockSchedules, plannerState, readPlanner, seedStorage } from "./helpers";

test.describe("Agregar materia", () => {
  test("agrupa las materias por año y cuatrimestre y permite agregar desde la búsqueda", async ({ page }) => {
    await mockSchedules(page);
    await seedStorage(page, {
      progress: {},
      planner: plannerState({ "2026-2": ["81.06"], "2027-1": [] }),
    });
    await page.goto("/#planificar");
    await expect(page.getByRole("heading", { name: "2° cuatrimestre de 2026" })).toBeVisible();

    await page.getByRole("button", { name: "Agregar materia" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Agregar materia" });
    await expect(dialog).toBeVisible();

    // En "Cursables" las materias habilitadas se agrupan por año y cuatrimestre.
    await expect(dialog.getByRole("heading", { level: 3, name: "Año 1" })).toBeVisible();
    await expect(dialog.getByRole("heading", { level: 4, name: "1.er cuatrimestre" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Agregar Sistemas Contables/ })).toBeVisible();

    // "Todas" muestra los cinco años del plan con sus cuatrimestres.
    await dialog.getByRole("button", { name: "Todas" }).click();
    await expect(dialog.getByRole("heading", { level: 3, name: /^Año \d$/ })).toHaveCount(5);
    const yearTwo = dialog.locator("section", {
      has: page.getByRole("heading", { level: 3, name: "Año 2" }),
    });
    await expect(yearTwo.getByRole("heading", { level: 4, name: "1.er cuatrimestre" })).toBeVisible();
    await expect(yearTwo.getByRole("heading", { level: 4, name: "2.º cuatrimestre" })).toBeVisible();

    // La búsqueda conserva la agrupación y el botón agrega la materia al cuatrimestre activo.
    await dialog.getByRole("searchbox").fill("Contabilidad");
    await expect(dialog.getByRole("heading", { level: 3, name: /^Año \d$/ })).toHaveCount(1);
    await expect(dialog.getByRole("heading", { level: 3, name: "Año 1" })).toBeVisible();
    await expect(dialog.getByRole("heading", { level: 4, name: "2.º cuatrimestre" })).toBeVisible();
    await expect(dialog.getByRole("heading", { level: 4, name: "1.er cuatrimestre" })).toHaveCount(0);

    await dialog.getByRole("button", { name: /Agregar Contabilidad Gerencial/ }).click();
    await expect(dialog.getByRole("button", { name: /Agregar Contabilidad Gerencial/ })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
    await expect(dialog).toBeHidden();

    const stored = await readPlanner(page);
    expect(stored.planificador["2026-2"]).toEqual(["81.06", "81.11"]);
  });
});
