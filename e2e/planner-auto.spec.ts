import { expect, test } from "@playwright/test";

import {
  addBlock,
  commissionSelect,
  mockSchedules,
  pickCommission,
  readPlanner,
  seedStorage,
  suggestPlanFromPlanner,
} from "./helpers";

const PLAN_SUMMARY = "53 materias en 8 cuatrimestres · 192 créditos";

test.describe("Plan sugerido y ajuste automático de comisiones", () => {
  test.beforeEach(async ({ page }) => {
    await mockSchedules(page);
    await seedStorage(page, { progress: {} });
  });

  test("arma un plan completo y asigna comisiones compatibles en todos los cuatrimestres", async ({ page }) => {
    await page.goto("/#planificar");
    await suggestPlanFromPlanner(page);

    const suggestion = page.getByRole("status").filter({ hasText: "Plan sugerido listo" });
    await expect(suggestion).toBeVisible();
    await expect(suggestion).toContainText(PLAN_SUMMARY);
    await expect(page.getByTestId("term-2029-2")).toBeVisible();
    await expect(page.locator('[data-testid^="term-"]')).toHaveCount(8);

    const selects = page.locator('select[id^="commission-select-"]');
    await expect(selects).toHaveCount(6);
    const values = await selects.evaluateAll((elements) =>
      elements.map((element) => (element as HTMLSelectElement).value),
    );
    for (const value of values) expect(value).not.toBe("");

    const stored = await readPlanner(page);
    expect(stored.version).toBe(3);
    expect(Object.keys(stored.planificador)).toHaveLength(8);
    expect(stored.planificador["2026-2"]).toHaveLength(6);
    expect(
      Object.values(stored.planificador).some(
        (ids) => ids.includes("11.83") && ids.includes("81.34"),
      ),
    ).toBe(false);
    expect(stored.comisiones["2026-2"]?.["71.20"]).toContain("A|TUESDAY|17:00");
    expect(stored.sinAuto).toBeUndefined();
    expect(stored.slotActivoId).toBe("2026-2");

    await expect(page.getByRole("switch", { name: /Ajuste automático/ })).toHaveAttribute("aria-checked", "true");
  });

  test("usa un color distinto para cada materia y el mismo en todos sus bloques", async ({ page }) => {
    await page.goto("/#planificar");
    await suggestPlanFromPlanner(page);
    await expect(page.getByRole("status").filter({ hasText: "Plan sugerido listo" })).toBeVisible();

    await page.getByRole("button", { name: /Ver horario/ }).click();
    await expect(page.getByRole("heading", { name: "Horario" })).toBeVisible();

    const cards = page.locator('[data-event-color][data-course-id]');
    await expect(cards.first()).toBeVisible();
    const events = await cards.evaluateAll((elements) =>
      elements.map((element) => ({
        courseId: element.getAttribute("data-course-id") ?? "",
        name: element.getAttribute("data-event-color") ?? "",
        background: getComputedStyle(element).backgroundColor,
      })),
    );
    const byCourse = new Map<string, { name: string; background: string }>();
    for (const event of events) {
      const existing = byCourse.get(event.courseId);
      if (existing) {
        expect(event, `Color inconsistente para ${event.courseId}`).toEqual({ ...existing, courseId: event.courseId });
      } else {
        byCourse.set(event.courseId, { name: event.name, background: event.background });
      }
    }

    const unique = [...byCourse.values()];
    expect(unique.length).toBeGreaterThanOrEqual(5);
    expect(unique.every((item) => item.name && item.name !== "conflict")).toBe(true);
    expect(new Set(unique.map((item) => item.name)).size).toBe(unique.length);
    expect(new Set(unique.map((item) => item.background)).size).toBe(unique.length);
  });

  test("después del fin de clases el plan sugerido arranca en el cuatrimestre siguiente", async ({ page }) => {
    // 28/12/2026: el 2° cuatrimestre de 2026 ya terminó (las clases van hasta el 30/11).
    await page.clock.setFixedTime(new Date(2026, 11, 28, 12, 0, 0));
    await page.goto("/#planificar");
    await expect(page.getByTestId("term-2027-1")).toBeVisible();
    await suggestPlanFromPlanner(page);

    const suggestion = page.getByRole("status").filter({ hasText: "Plan sugerido listo" });
    await expect(suggestion).toBeVisible();
    await expect(page.getByTestId("term-2027-1")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("term-2026-2")).toHaveCount(0);

    const stored = await readPlanner(page);
    expect(Object.keys(stored.planificador)).not.toContain("2026-2");
    expect(Object.keys(stored.planificador).sort()[0]).toBe("2027-1");
    expect(stored.planificador["2027-1"]).toContain("81.06");
    expect(stored.planificador["2027-1"].length).toBeGreaterThanOrEqual(6);
    expect(stored.slotActivoId).toBe("2027-1");
  });

  test("recalcula comisiones al crear un bloqueo, se pausa y retoma el ajuste, y persiste al recargar", async ({ page }) => {
    await page.goto("/#planificar");
    await suggestPlanFromPlanner(page);
    await expect(page.getByRole("status").filter({ hasText: "Plan sugerido listo" })).toBeVisible();

    await page.getByRole("button", { name: /Ver horario/ }).click();
    await expect(page.getByRole("heading", { name: "Horario" })).toBeVisible();

    const initial = await readPlanner(page);
    const initialCommission = initial.comisiones["2026-2"]?.["71.20"];
    expect(initialCommission).toContain("A|TUESDAY|17:00");

    // Un bloqueo el martes a la tarde choca con Informática General (comisión A, martes 17–20).
    await addBlock(page, { day: "TUESDAY", from: "17:00", to: "19:00", label: "Trabajo" });

    const notice = page.getByRole("status").filter({ hasText: "Ajuste automático" });
    await expect(notice).toContainText("Informatica General");
    await expect(commissionSelect(page, "71.20")).not.toHaveValue(initialCommission);
    const movedValue = await commissionSelect(page, "71.20").inputValue();
    expect(movedValue).not.toContain("TUESDAY|17:00");
    await expect(page.getByText("Sin cruces detectados")).toBeVisible();

    const afterBlock = await readPlanner(page);
    expect(afterBlock.comisiones["2026-2"]?.["71.20"]).toBe(movedValue);
    expect(afterBlock.bloqueos?.["2026-2"]).toHaveLength(1);
    expect(afterBlock.bloqueos?.["2026-2"]?.[0]).toMatchObject({
      day: "TUESDAY",
      from: "17:00",
      to: "19:00",
      label: "Trabajo",
    });

    // Pausar el ajuste automático y elegir una comisión a mano.
    const toggle = page.getByRole("switch", { name: /Ajuste automático/ });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(page.getByText("Elegís las comisiones a mano.")).toBeVisible();
    const manualValue = await pickCommission(page, "81.07", "B");
    await expect(commissionSelect(page, "81.07")).toHaveValue(manualValue);

    const paused = await readPlanner(page);
    expect(paused.sinAuto).toEqual(["2026-2"]);
    expect(paused.comisiones["2026-2"]?.["81.07"]).toBe(manualValue);

    // Al recargar se conservan bloqueo, pausa y comisión manual.
    await page.reload();
    await expect(page.getByRole("heading", { name: "Horario" })).toBeVisible();
    await expect(page.getByRole("switch", { name: /Ajuste automático/ })).toHaveAttribute("aria-checked", "false");
    await expect(commissionSelect(page, "81.07")).toHaveValue(manualValue);
    await expect(commissionSelect(page, "71.20")).toHaveValue(movedValue);
    const blocksDetails = page.getByRole("region", { name: "Bloqueos" }).locator("details");
    await blocksDetails.locator("summary").click();
    await expect(blocksDetails.getByText("17:00–19:00")).toBeVisible();

    // Reactivar el ajuste reacomoda la comisión manual: B choca con el bloqueo del martes.
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await expect(commissionSelect(page, "81.07")).not.toHaveValue(manualValue);
    const autoValue = await commissionSelect(page, "81.07").inputValue();
    expect(autoValue).toContain("A|");
    await expect(page.getByText("Sin cruces detectados")).toBeVisible();
    const resumed = await readPlanner(page);
    expect(resumed.sinAuto).toBeUndefined();

    // Al quitar el bloqueo del martes se libera B. Un bloqueo nuevo que choca con A
    // hace que el ajuste automático vuelva a elegir B sin cruces.
    await blocksDetails.getByRole("button", { name: /Quitar bloqueo de Martes/ }).click();
    await expect(blocksDetails.getByRole("button", { name: /Quitar bloqueo de Martes/ })).toHaveCount(0);
    await addBlock(page, { day: "WEDNESDAY", from: "11:00", to: "13:00", label: "Facultad" });
    await expect(commissionSelect(page, "81.07")).toHaveValue(manualValue);
    await expect(page.getByText("Sin cruces detectados")).toBeVisible();
  });

  test("prioriza una comisión elegida a mano y busca la mejor combinación a pedido", async ({ page }) => {
    await page.goto("/#planificar");
    await suggestPlanFromPlanner(page);
    await expect(page.getByRole("status").filter({ hasText: "Plan sugerido listo" })).toBeVisible();
    const beforeManual = await readPlanner(page);
    const initial71 = beforeManual.comisiones["2026-2"]?.["71.20"];
    expect(initial71).toContain("A|TUESDAY|17:00");

    // Elegir Sistemas Contables comisión B (martes 16–19) obliga a mover Informática General.
    const manual = await pickCommission(page, "81.07", "B");
    await expect(page.getByRole("switch", { name: /Ajuste automático/ })).toHaveAttribute("aria-checked", "true");
    await expect(commissionSelect(page, "81.07")).toHaveValue(manual);
    await expect.poll(async () => (await readPlanner(page)).comisiones["2026-2"]?.["81.07"]).toBe(manual);
    await expect
      .poll(async () => (await readPlanner(page)).comisiones["2026-2"]?.["71.20"])
      .not.toBe(initial71);

    // El horario queda sin cruces y la comisión manual se mantiene.
    await page.getByRole("button", { name: /Ver horario/ }).click();
    await expect(page.getByRole("heading", { name: "Horario" })).toBeVisible();
    await expect(page.getByText("Sin cruces detectados")).toBeVisible();
    await expect(commissionSelect(page, "81.07")).toHaveValue(manual);

    // Buscar la mejor combinación siempre da una respuesta visible.
    await page.getByRole("button", { name: "Buscar mejor combinación" }).click();
    await expect(page.getByText(/mejor combinación disponible/)).toBeVisible();
  });

  test("muestra varias alternativas de plan sugerido y permite elegir una distinta", async ({ page }) => {
    await page.goto("/#planificar");
    await page.getByRole("button", { name: /Armar plan sugerido/ }).first().click();

    const dialog = page.getByRole("dialog", { name: "Elegí tu plan sugerido" });
    await expect(dialog).toBeVisible();
    const radios = dialog.getByRole("radio");
    await expect(radios.first()).toBeChecked();
    expect(await radios.count()).toBeGreaterThan(1);

    const alternative = dialog.getByRole("radio", { name: /Correlativas primero/ });
    await alternative.check();
    await expect(alternative).toBeChecked();
    await expect(dialog).toContainText("Materias por cuatrimestre");

    await dialog.getByRole("button", { name: "Usar este plan" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Plan sugerido listo" })).toBeVisible();

    const stored = await readPlanner(page);
    expect(stored.planificador["2026-2"]).toHaveLength(6);
    expect(stored.planificador["2027-1"]).toHaveLength(6);
  });

  test("lista combinaciones de comisiones compatibles y permite aplicar otra", async ({ page }) => {
    await page.goto("/#planificar");
    await suggestPlanFromPlanner(page);
    await expect(page.getByRole("status").filter({ hasText: "Plan sugerido listo" })).toBeVisible();

    await page.getByRole("button", { name: /Ver horario/ }).click();
    await expect(page.getByRole("heading", { name: "Horario" })).toBeVisible();
    await page.getByRole("button", { name: "Ver combinaciones" }).click();

    const dialog = page.getByRole("dialog", { name: "Combinaciones de comisiones" });
    await expect(dialog).toBeVisible();
    const cards = dialog.locator('[data-testid^="commission-combination-"]');
    await expect(cards.first()).toBeVisible();
    expect(await cards.count()).toBeGreaterThan(1);
    await expect(cards.first()).toContainText("Actual");

    const before = (await readPlanner(page)).comisiones["2026-2"]?.["71.20"];
    await cards.nth(1).getByRole("button", { name: "Usar esta combinación" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Aplicamos la combinación de comisiones.")).toBeVisible();
    await expect.poll(async () => (await readPlanner(page)).comisiones["2026-2"]?.["71.20"]).not.toBe(before);
    await expect(page.getByText("Sin cruces detectados")).toBeVisible();
  });
});
