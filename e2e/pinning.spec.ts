import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

import {
  commissionSelect,
  mockSchedules,
  pickCommission,
  plannerState,
  readPlanner,
  seedStorage,
} from "./helpers";

test.describe("Materias y comisiones fijadas", () => {
  test.beforeEach(async ({ page }) => {
    await mockSchedules(page);
  });

  test("una comisión fijada se conserva al agregar un bloqueo y al buscar la mejor combinación, y se libera al desfijarla", async ({ page }) => {
    await seedStorage(page, {
      progress: {},
      planner: plannerState({ "2026-2": ["71.20", "81.07"] }),
    });
    await page.goto("/#horario");
    await expect(page.getByRole("heading", { name: "Horario" })).toBeVisible();

    // Forzamos una comisión concreta (D, viernes 13–16) y la fijamos.
    const pinnedValue = await pickCommission(page, "71.20", "D");
    await page.getByRole("button", { name: "Fijar comisión de Informatica General" }).click();
    await expect(page.getByRole("button", { name: "Liberar comisión de Informatica General" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Comisión fija: el ajuste automático no la cambia.")).toBeVisible();

    let stored = await readPlanner(page);
    await expect.poll(async () => (await readPlanner(page)).comisionesFijas).toEqual(["71.20"]);
    stored = await readPlanner(page);
    expect(stored.comisiones["2026-2"]?.["71.20"]).toBe(pinnedValue);

    // Un bloqueo que choca con la comisión fijada no la mueve; el resto se adapta.
    await page.getByRole("region", { name: "Bloqueos" }).locator("summary").click();
    await page.getByLabel("Día").selectOption("FRIDAY");
    await page.getByLabel("Desde").fill("13:00");
    await page.getByLabel("Hasta").fill("15:00");
    await page.getByLabel("Actividad").fill("Trabajo");
    await page.getByRole("button", { name: /^Bloquear/ }).click();

    await expect(commissionSelect(page, "71.20")).toHaveValue(pinnedValue);
    await expect(page.getByText("Se superpone con uno de tus bloqueos.")).toBeVisible();
    await expect(page.getByRole("switch", { name: /Ajuste automático/ })).toHaveAttribute("aria-checked", "true");
    await expect.poll(async () => (await readPlanner(page)).comisiones["2026-2"]?.["71.20"]).toBe(pinnedValue);

    // Buscar la mejor combinación tampoco cambia la comisión fijada.
    await page.getByRole("button", { name: "Buscar mejor combinación" }).click();
    await expect(page.getByText(/mejor combinación disponible/)).toBeVisible();
    await expect(commissionSelect(page, "71.20")).toHaveValue(pinnedValue);
    stored = await readPlanner(page);
    expect(stored.comisiones["2026-2"]?.["71.20"]).toBe(pinnedValue);
    expect(stored.comisionesFijas).toEqual(["71.20"]);

    // Al liberarla, el ajuste automático vuelve a elegir una comisión sin bloqueos.
    await page.getByRole("button", { name: "Liberar comisión de Informatica General" }).click();
    await expect(page.getByRole("button", { name: "Fijar comisión de Informatica General" })).toBeVisible();
    await expect(commissionSelect(page, "71.20")).not.toHaveValue(pinnedValue);
    await expect.poll(async () => (await readPlanner(page)).comisiones["2026-2"]?.["71.20"]).not.toBe(pinnedValue);
    stored = await readPlanner(page);
    expect(stored.comisionesFijas ?? []).toEqual([]);
  });

  test("una materia fijada en un cuatrimestre se mantiene ahí al armar el plan sugerido", async ({ page }) => {
    await seedStorage(page, {
      progress: {},
      planner: plannerState({ "2027-1": ["81.06"] }),
    });
    await page.goto("/#planificar");
    await page.getByTestId("term-2027-1").click();
    await expect(page.getByTestId("planned-81.06")).toBeVisible();

    await page.getByRole("button", { name: "Fijar Introduccion a la Administracion en este cuatrimestre" }).click();
    await expect(page.getByRole("button", { name: "Liberar Introduccion a la Administracion" })).toBeVisible();
    await expect(page.getByTestId("planned-81.06").getByText("Fija")).toBeVisible();
    await expect.poll(async () => (await readPlanner(page)).materiasFijas).toEqual(["81.06"]);

    await page.getByRole("button", { name: /Armar plan sugerido/ }).first().click();
    const confirm = page.getByRole("dialog", { name: "Reemplazar tu planificación" });
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText("Las materias fijadas se mantienen en su cuatrimestre y las comisiones fijadas no se cambian.");
    await confirm.getByRole("button", { name: "Reemplazar planificación" }).click();

    const feedback = page.getByRole("status").filter({ hasText: "Plan sugerido listo" });
    await expect(feedback).toContainText("1 materia fijada se mantuvo en su cuatrimestre.");
    await expect(page.getByTestId("term-2030-1")).toBeVisible();

    const stored = await readPlanner(page);
    expect(stored.planificador["2027-1"]).toContain("81.06");
    expect(stored.planificador["2026-2"]).not.toContain("81.06");
    expect(stored.materiasFijas).toEqual(["81.06"]);

    // La materia fijada sigue marcada en su cuatrimestre después de aplicar el plan.
    await page.getByTestId("term-2027-1").click();
    const card = page.getByTestId("planned-81.06");
    await expect(card).toBeVisible();
    await expect(card.getByText("Fija")).toBeVisible();
    await expect(page.getByRole("button", { name: "Liberar Introduccion a la Administracion" })).toBeVisible();
  });
});
