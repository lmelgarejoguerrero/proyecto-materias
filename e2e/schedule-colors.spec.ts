import { expect, test } from "@playwright/test";

import { mockSchedules, plannerState, seedStorage } from "./helpers";

// 11.83 comisión B: martes 19–22 y jueves 16–19 (SDF).
// 81.68 comisión A: jueves 19–22 (SDR). El jueves a las 19 hay traslado imposible entre sedes.
const B_11_83 = "B|THURSDAY|16:00:00|19:00:00|SDF|903F;TUESDAY|19:00:00|22:00:00|SDF|602F";
const A_81_68 = "A|THURSDAY|19:00:00|22:00:00|SDR|109R";

test.describe("Colores del horario", () => {
  test("mantiene el color de cada materia aunque tenga un cruce y da otro color a materias distintas en conflicto", async ({ page }) => {
    await mockSchedules(page);
    await seedStorage(page, {
      progress: {},
      planner: plannerState(
        { "2026-2": ["11.83", "81.68"] },
        {
          slotActivoId: "2026-2",
          comisiones: { "2026-2": { "11.83": B_11_83, "81.68": A_81_68 } },
          sinAuto: ["2026-2"],
        },
      ),
    });
    await page.goto("/#horario");

    await expect(page.getByRole("heading", { name: "Horario" })).toBeVisible();
    const cards = page.locator('[data-event-color][data-course-id]');
    await expect(cards).toHaveCount(3);
    await expect(page.getByText("1 traslado entre sedes")).toBeVisible();

    const events = await cards.evaluateAll((elements) =>
      elements.map((element) => ({
        courseId: element.getAttribute("data-course-id"),
        color: element.getAttribute("data-event-color"),
        conflict: element.getAttribute("data-conflict"),
        background: getComputedStyle(element).backgroundColor,
      })),
    );

    // 11.83 aparece el martes (sin conflicto) y el jueves (en conflicto): mismo color.
    const operaciones = events.filter((event) => event.courseId === "11.83");
    expect(operaciones).toHaveLength(2);
    expect(new Set(operaciones.map((event) => event.color)).size).toBe(1);
    expect(new Set(operaciones.map((event) => event.background)).size).toBe(1);
    expect(operaciones.filter((event) => event.conflict === "true")).toHaveLength(1);

    // El jueves 11.83 y 81.68 comparten horario en conflicto, pero no el color.
    const sistemas = events.filter((event) => event.courseId === "81.68");
    expect(sistemas).toHaveLength(1);
    expect(sistemas[0].conflict).toBe("true");
    expect(sistemas[0].color).not.toBe(operaciones[0].color);
    expect(sistemas[0].background).not.toBe(operaciones[0].background);

    // La vista Agenda conserva los mismos colores y muestra el aviso de traslado.
    await page.getByRole("button", { name: "Agenda" }).click();
    const agenda = page.locator('[data-event-color][data-course-id]');
    await expect(agenda).toHaveCount(3);
    const agendaEvents = await agenda.evaluateAll((elements) =>
      elements.map((element) => ({
        courseId: element.getAttribute("data-course-id"),
        color: element.getAttribute("data-event-color"),
        conflict: element.getAttribute("data-conflict"),
      })),
    );
    expect(agendaEvents.filter((event) => event.courseId === "11.83").map((event) => event.color))
      .toEqual([operaciones[0].color, operaciones[0].color]);
    expect(agendaEvents.find((event) => event.courseId === "81.68")).toEqual({
      courseId: "81.68",
      color: sistemas[0].color,
      conflict: "true",
    });
    await expect(page.getByText("Traslado insuficiente entre sedes").first()).toBeVisible();
  });
});
