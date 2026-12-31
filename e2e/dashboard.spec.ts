import { expect, test } from "@playwright/test";

import { mockSchedules, seedStorage } from "./helpers";

const PROGRESS = { "81.06": "aprobada", "71.20": "regular", "71.30": "cursando" };

test.describe("Mi avance simplificado", () => {
  test("muestra el CTA principal en el encabezado y quita la sección grande de Podés cursar", async ({ page }) => {
    await mockSchedules(page);
    await seedStorage(page, { progress: PROGRESS });
    await page.goto("/#avance");

    await expect(page.getByRole("heading", { level: 1, name: "Mi avance" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Importar desde SGA" })).toBeVisible();
    const planButton = page.getByRole("button", { name: "Armar cuatrimestre" });
    await expect(planButton).toBeVisible();

    // La tarjeta compacta de resumen se conserva.
    const summary = page.getByRole("region", { name: "Resumen de tu carrera" });
    await expect(summary.getByText("Podés cursar", { exact: true })).toHaveCount(1);
    await expect(summary.getByText("materias con requisitos cumplidos")).toBeVisible();

    // Ya no existe el bloque grande con sugerencias ni su encabezado.
    await expect(page.getByRole("heading", { name: "Podés cursar" })).toHaveCount(0);
    await expect(page.getByText("Sugeridas según tus correlativas")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Ver todas" })).toHaveCount(0);

    await planButton.click();
    await expect(page.getByRole("heading", { level: 1, name: "Planificador" })).toBeVisible();
  });

  test("el acceso a sugerencias aparece en el pie y en Mis datos y abre el formulario", async ({ page }) => {
    await mockSchedules(page);
    await seedStorage(page, { progress: PROGRESS });
    await page.goto("/#avance");

    const footerButton = page.locator("footer").getByRole("button", { name: "Dejame tu sugerencia" });
    await expect(footerButton).toBeVisible();
    await expect(page.locator("footer")).toContainText("¿Tenés una sugerencia para mejorar la app?");

    const menu = page.locator("header details");
    await menu.locator("summary").click();
    const menuButton = menu.getByRole("button", { name: "Dejame tu sugerencia" });
    await expect(menuButton).toBeVisible();
    await menuButton.click();

    const dialog = page.getByRole("dialog", { name: "Dejame tu sugerencia" });
    await expect(dialog).toBeVisible();
    await expect.poll(() => menu.evaluate((element) => (element as HTMLDetailsElement).open)).toBe(false);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await footerButton.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("en el primer ingreso mantiene el onboarding y no duplica el CTA en el encabezado", async ({ page }) => {
    await mockSchedules(page);
    await seedStorage(page, { progress: {} });
    await page.goto("/#avance");

    await expect(page.getByRole("heading", { name: "Importá tu Historia académica del SGA" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Armar cuatrimestre" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Importar desde SGA" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Cargar materias a mano" })).toBeVisible();
  });
});
