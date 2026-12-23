import { expect, test } from "@playwright/test";

import {
  mockSchedules,
  plannerState,
  readPlanner,
  seedStorage,
  suggestPlanFromPlanner,
} from "./helpers";

test.describe("Planificador flexible", () => {
  test("avisa cuando mover una materia deja a otra sin correlativa y permite deshacer/rehacer", async ({ page }) => {
    await mockSchedules(page);
    await seedStorage(page, {
      progress: {},
      planner: plannerState({ "2026-2": ["81.06"], "2027-1": ["81.20"] }),
    });
    await page.goto("/#planificar");
    await expect(page.getByRole("heading", { name: "2° cuatrimestre de 2026" })).toBeVisible();
    await expect(page.getByTestId("planned-81.06")).toBeVisible();

    await page.getByLabel("Mover Introduccion a la Administracion a otro cuatrimestre").selectOption("2027-2");

    const dialog = page.getByRole("dialog", { name: "Mover con requisitos pendientes" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Estas materias del plan dejan de cumplir requisitos:");
    await expect(dialog).toContainText("Comercializacion");
    await expect(dialog).toContainText("faltan Introduccion a la Administracion");
    await dialog.getByRole("button", { name: "Mover igual" }).click();
    await expect(dialog).toBeHidden();

    const feedback = page.getByRole("status").filter({ hasText: "Movimos Introduccion a la Administracion" });
    await expect(feedback).toContainText("2° cuatrimestre de 2027");
    await expect(feedback).toContainText("Afecta los requisitos de Comercializacion");

    const moved = await readPlanner(page);
    expect(moved.planificador["2026-2"]).toEqual([]);
    expect(moved.planificador["2027-2"]).toEqual(["81.06"]);
    expect(moved.planificador["2027-1"]).toEqual(["81.20"]);

    // En 2027-1, Comercializacion queda marcada con requisitos pendientes.
    await page.getByTestId("term-2027-1").click();
    const affected = page.getByTestId("planned-81.20");
    await expect(affected.getByText("Revisar requisitos")).toBeVisible();
    await expect(affected).toContainText("Faltan: Introduccion a la Administracion.");

    // Deshacer conserva el cuatrimestre activo y recupera la correlativa.
    await page.getByRole("button", { name: "Deshacer cambio en el plan" }).click();
    await expect(page.getByTestId("term-2027-1")).toHaveAttribute("aria-pressed", "true");
    await expect(affected.getByText("Revisar requisitos")).toBeHidden();
    const undone = await readPlanner(page);
    expect(undone.planificador["2026-2"]).toEqual(["81.06"]);
    expect(undone.planificador["2027-1"]).toEqual(["81.20"]);
    expect(undone.planificador["2027-2"] ?? []).toEqual([]);

    // Rehacer vuelve al estado con el problema y lo informa.
    await page.getByRole("button", { name: "Rehacer cambio en el plan" }).click();
    await expect(affected.getByText("Revisar requisitos")).toBeVisible();
    const redone = await readPlanner(page);
    expect(redone.planificador["2026-2"]).toEqual([]);
    expect(redone.planificador["2027-2"]).toEqual(["81.06"]);
  });

  test("avisa cuando la materia movida no cumple sus propios requisitos", async ({ page }) => {
    await mockSchedules(page);
    await seedStorage(page, {
      progress: {},
      planner: plannerState({ "2026-2": ["81.06"], "2027-1": ["81.20"] }),
    });
    await page.goto("/#planificar");
    await page.getByTestId("term-2027-1").click();
    await expect(page.getByTestId("planned-81.20")).toBeVisible();

    await page.getByLabel("Mover Comercializacion a otro cuatrimestre").selectOption("2026-2");
    const dialog = page.getByRole("dialog", { name: "Mover con requisitos pendientes" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("La materia no cumple sus requisitos en ese cuatrimestre:");
    await expect(dialog).toContainText("Falta la correlativa Introduccion a la Administracion.");
    await dialog.getByRole("button", { name: "Mover igual" }).click();

    const feedback = page.getByRole("status").filter({ hasText: "Movimos Comercializacion" });
    await expect(feedback).toContainText("Queda con correlativas pendientes: Introduccion a la Administracion.");

    await page.getByTestId("term-2026-2").click();
    const card = page.getByTestId("planned-81.20");
    await expect(card.getByText("Revisar requisitos")).toBeVisible();
    await expect(card).toContainText("Faltan: Introduccion a la Administracion.");
  });

  test("mueve materias arrastrándolas a otro cuatrimestre", async ({ page }) => {
    await mockSchedules(page);
    await seedStorage(page, {
      progress: {},
      planner: plannerState({ "2026-2": ["71.20"], "2027-1": [] }),
    });
    await page.goto("/#planificar");
    await expect(page.getByTestId("planned-71.20")).toBeVisible();

    await page.getByTestId("planned-71.20").locator("h4").dragTo(page.getByTestId("term-2027-1"));

    const feedback = page.getByRole("status").filter({ hasText: "Movimos Informatica General" });
    await expect(feedback).toContainText("1° cuatrimestre de 2027");
    const stored = await readPlanner(page);
    expect(stored.planificador["2026-2"] ?? []).toEqual([]);
    expect(stored.planificador["2027-1"]).toEqual(["71.20"]);

    await page.getByTestId("term-2027-1").click();
    await expect(page.getByTestId("planned-71.20")).toBeVisible();
  });

  test("guarda el plan anterior como escenario al aplicar el plan sugerido y permite restaurarlo", async ({ page }) => {
    await mockSchedules(page);
    await seedStorage(page, {
      progress: {},
      planner: plannerState({ "2026-2": ["81.06"] }),
    });
    await page.goto("/#planificar");
    await expect(page.getByTestId("planned-81.06")).toBeVisible();

    await suggestPlanFromPlanner(page);
    const confirm = page.getByRole("dialog", { name: "Reemplazar tu planificación" });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Reemplazar planificación" }).click();

    const suggestion = page.getByRole("status").filter({ hasText: "Plan sugerido listo" });
    await expect(suggestion).toContainText("Guardamos tu plan anterior como escenario para que puedas compararlo.");
    await expect(page.getByTestId("term-2029-2")).toBeVisible();

    await page.getByRole("button", { name: "Comparar escenario" }).click();
    const dialog = page.getByRole("dialog", { name: "Comparar escenarios" });
    await expect(dialog).toBeVisible();
    const savedSide = dialog.getByRole("region", { name: "Escenario guardado" });
    await expect(savedSide).toContainText("1 materia · 6 cr");
    const currentSide = dialog.getByRole("region", { name: "Plan actual" });
    await expect(currentSide).toContainText("53 materias · 192 cr");
    await expect(dialog.getByRole("heading", { name: "Qué cambió" })).toBeVisible();
    await expect(dialog.getByText("se agrega en").first()).toBeVisible();
    const comercializacion = dialog.locator("li", { hasText: "Comercializacion" });
    await expect(comercializacion).toContainText("se agrega en 2027 · 2°");
    const loadRow = dialog.locator("div", { hasText: "2° cuatrimestre de 2026" }).filter({ hasText: "+18 cr" }).last();
    await expect(loadRow).toContainText("6 cr");
    await expect(loadRow).toContainText("24 cr");

    await dialog.getByRole("button", { name: "Restaurar escenario guardado" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("status").filter({ hasText: "Restauramos el escenario guardado" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "2° cuatrimestre de 2026" })).toBeVisible();
    await expect(page.getByTestId("planned-81.06")).toBeVisible();
    await expect(page.locator('[data-testid^="term-"]')).toHaveCount(6);
    const restored = await readPlanner(page);
    expect(restored.planificador).toEqual({ "2026-2": ["81.06"] });
  });

  test("guarda un escenario, compara los cambios tras mover y permite descartarlo", async ({ page }) => {
    await mockSchedules(page);
    await seedStorage(page, {
      progress: {},
      planner: plannerState({ "2026-2": ["81.06"], "2027-1": ["81.20"] }),
    });
    await page.goto("/#planificar");
    await expect(page.getByTestId("planned-81.06")).toBeVisible();

    await page.getByRole("button", { name: "Guardar escenario" }).click();
    let dialog = page.getByRole("dialog", { name: "Comparar escenarios" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("No hay diferencias entre el escenario guardado y tu plan actual.");
    await expect(dialog.getByRole("button", { name: "Restaurar escenario guardado" })).toBeDisabled();
    await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: "Comparar escenario" })).toBeVisible();

    await page.getByLabel("Mover Introduccion a la Administracion a otro cuatrimestre").selectOption("2027-2");
    await page.getByRole("dialog", { name: "Mover con requisitos pendientes" }).getByRole("button", { name: "Mover igual" }).click();

    await page.getByRole("button", { name: "Comparar escenario" }).click();
    dialog = page.getByRole("dialog", { name: "Comparar escenarios" });
    await expect(dialog.getByRole("heading", { name: "Qué cambió" })).toBeVisible();
    const change = dialog.locator("li", { hasText: "Introduccion a la Administracion" });
    await expect(change).toContainText("2026 · 2°");
    await expect(change).toContainText("2027 · 2°");
    await expect(dialog.getByRole("region", { name: "Escenario guardado" })).toContainText("2 materias · 9 cr");
    await expect(dialog.getByRole("region", { name: "Plan actual" })).toContainText("2 materias · 9 cr");

    await dialog.getByRole("button", { name: "Descartar escenario" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: "Guardar escenario" })).toBeVisible();
  });
});
