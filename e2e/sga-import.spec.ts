import { expect, test } from "@playwright/test";

import { mockSchedules, PROGRESS_KEY, seedStorage } from "./helpers";

const SGA_TEXT = `
Rendimiento académico: 6,64
Ciclo Básico
Año 1 - Cuatrimestre 1
Materia
CURSADA
FINALES
Acciones
Nota (Fecha)
Nota (Fecha)
✔ 71.20 - Informática General (3 Créditos)
3 Primer Cuat. 2024
7 Primer Cuat. 2025
6,50 (10-12-2025) Acta: 86158
✔ 71.30 - Introducción a la tecnología informática (3 Créditos)
9 Primer Cuat. 2024
9,00 (06-07-2024) Acta: 82675
✔ 71.90 - Certificaciones tecnológicas (0 Créditos)
Aprobado Primer Cuat. 2025
Aprobado (06-02-2026) Acta: 86635
81.67 - Logística E-commerce (3 Créditos)
4,5 Primer Cuat. 2025
2,00 (10-12-2025) Acta: 11111
11.85 - Toma de Decisiones (6 Créditos)
2 Primer Cuat. 2024
93.20 - Análisis Matemático (6 Créditos)
2 Segundo Cuat. 2024
4 Primer Cuat. 2025
4,00 (08-07-2025) Acta: 84778
99.99 - Materia Inventada (3 Créditos)
9 Primer Cuat. 2024
`;

test.describe("Importar desde SGA", () => {
  test.beforeEach(async ({ page }) => {
    await mockSchedules(page);
    await seedStorage(page, { progress: {} });
  });

  test("previsualiza, permite destildar y corregir estados, aplica y persiste el progreso", async ({ page }) => {
    await page.goto("/#avance");

    // En el primer ingreso el CTA está en el onboarding.
    await page.getByRole("button", { name: "Importar desde SGA" }).first().click();
    await expect(page.getByRole("heading", { name: "Importar desde SGA" })).toBeVisible();

    await page.getByPlaceholder("Materia  CURSADA  FINALES…").fill(SGA_TEXT);

    const detected = page.locator('[aria-label="Estados detectados en el SGA"]');
    await expect(detected).toContainText("4 aprobadas");
    await expect(detected).toContainText("1 regular");
    await expect(detected).toContainText("1 pendiente");
    await expect(page.getByText("Ignoramos 1 materia que no está en el plan")).toBeVisible();
    // Toma de Decisiones ya estaba pendiente: coincide con el SGA y no requiere cambio.
    await expect(page.getByText("Ya coinciden con el SGA (1)")).toBeVisible();
    await expect(page.locator('input[type="checkbox"][aria-label^="Incluir cambio de"]')).toHaveCount(5);

    // Destildar Análisis Matemático y corregir Logística E-commerce a cursando.
    await page.getByLabel("Incluir cambio de Analisis Matematico").uncheck();
    await expect(page.getByLabel("Incluir cambio de Analisis Matematico")).not.toBeChecked();
    await page.getByLabel("Estado destino para Logística E-commerce").selectOption("cursando");
    await expect(page.getByRole("button", { name: "Aplicar 4 cambios" })).toBeVisible();

    await page.getByRole("button", { name: "Aplicar 4 cambios" }).click();
    await expect(page.getByRole("heading", { name: "Importar desde SGA" })).toBeHidden();
    await expect(page.getByRole("status").filter({ hasText: "4 materias actualizadas desde el SGA." })).toBeVisible();

    const stored = await page.evaluate((key) => {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    }, PROGRESS_KEY);
    expect(stored).toEqual({
      "71.20": "aprobada",
      "71.30": "aprobada",
      "71.90": "aprobada",
      "81.67": "cursando",
    });

    // Al recargar, el progreso importado sigue disponible y el onboarding desaparece.
    await page.reload();
    await expect(page.getByRole("heading", { name: "Importá tu Historia académica del SGA" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Resumen de tu carrera" })).toContainText("3");
    const afterReload = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? "{}"), PROGRESS_KEY);
    expect(afterReload).toEqual(stored);
  });

  test("al salir sin aplicar no modifica el progreso", async ({ page }) => {
    await page.goto("/#avance");
    await page.getByRole("button", { name: "Importar desde SGA" }).first().click();
    await page.getByPlaceholder("Materia  CURSADA  FINALES…").fill(SGA_TEXT);
    await expect(page.getByRole("button", { name: "Aplicar 5 cambios" })).toBeVisible();

    await page.getByRole("button", { name: "Cancelar" }).click();
    await expect(page.getByRole("heading", { name: "Importar desde SGA" })).toBeHidden();
    const stored = await page.evaluate((key) => window.localStorage.getItem(key), PROGRESS_KEY);
    expect(JSON.parse(stored ?? "{}")).toEqual({});
  });
});
