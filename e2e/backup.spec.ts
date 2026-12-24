import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

import { mockSchedules, PLANNER_KEY, PROGRESS_KEY, readPlanner, seedStorage } from "./helpers";

const BACKUP_PLANNER = {
  version: 3,
  slotActivoId: "2026-2",
  planificador: {
    "2026-2": ["71.20", "81.07"],
    "2027-1": ["81.06"],
  },
  comisiones: {
    "2026-2": {
      "71.20": "A|TUESDAY|17:00:00|20:00:00|SDR|006R",
    },
  },
  bloqueos: {
    "2026-2": [{ id: "block-1", day: "MONDAY", from: "09:00", to: "11:00", label: "Trabajo" }],
  },
  sinAuto: ["2027-1"],
  materiasFijas: ["81.06"],
  comisionesFijas: ["71.20"],
};

const BACKUP_PROGRESS = {
  "71.20": "regular",
  "81.06": "aprobada",
  "93.20": "cursando",
};

test("exporta y restaura progreso, plan, bloqueos, sinAuto y fijaciones", async ({ page }) => {
  await mockSchedules(page);
  await seedStorage(page, {
    progress: BACKUP_PROGRESS,
    planner: BACKUP_PLANNER,
  });
  await page.goto("/#avance");
  await expect(page.getByRole("heading", { level: 1, name: "Mi avance" })).toBeVisible();

  // Descargar copia desde "Mis datos".
  await page.locator("summary", { hasText: "Mis datos" }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar copia" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^mi-carrera-l20-\d{4}-\d{2}-\d{2}\.json$/);
  const backupPath = await download.path();
  expect(backupPath).toBeTruthy();
  const backupText = readFileSync(backupPath!, "utf8");
  const backup = JSON.parse(backupText);
  expect(backup.version).toBe(3);
  expect(backup.plan).toBe("L20");
  expect(backup.storage[PROGRESS_KEY]).toEqual(BACKUP_PROGRESS);
  expect(backup.storage[PLANNER_KEY]).toMatchObject(BACKUP_PLANNER);

  // Simular otro dispositivo con datos distintos.
  await page.evaluate(() => {
    window.localStorage.setItem("malla-curricular:progreso:v1", JSON.stringify({ "71.30": "cursando" }));
    window.localStorage.setItem(
      "tablero-materias:planificador:v1",
      JSON.stringify({ version: 3, slotActivoId: "2026-2", planificador: { "2026-2": ["71.30"] }, comisiones: {} }),
    );
  });
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Mi avance" })).toBeVisible();

  // Restaurar la copia descargada desde el menú.
  await page.locator("summary", { hasText: "Mis datos" }).click();
  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restaurar copia" }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name: download.suggestedFilename(),
    mimeType: "application/json",
    buffer: Buffer.from(backupText, "utf8"),
  });

  const dialog = page.getByRole("dialog", { name: "Restaurar tu copia" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("3 materias con progreso y 3 materias planificadas");
  await dialog.getByRole("button", { name: "Restaurar copia" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("status").filter({ hasText: "Copia restaurada. Tu progreso y tu planificación están listos." }),
  ).toBeVisible();

  const restoredProgress = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? "{}"), PROGRESS_KEY);
  expect(restoredProgress).toEqual(BACKUP_PROGRESS);
  const restoredPlanner = await readPlanner(page);
  expect(restoredPlanner.planificador).toEqual(BACKUP_PLANNER.planificador);
  expect(restoredPlanner.comisiones).toEqual(BACKUP_PLANNER.comisiones);
  expect(restoredPlanner.bloqueos).toEqual(BACKUP_PLANNER.bloqueos);
  expect(restoredPlanner.sinAuto).toEqual(["2027-1"]);
  expect(restoredPlanner.materiasFijas).toEqual(["81.06"]);
  expect(restoredPlanner.comisionesFijas).toEqual(["71.20"]);

  // Tras recargar, el plan restaurado conserva bloqueos y comisión fijada en el horario.
  await page.goto("/#horario");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Horario" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Liberar comisión de Informatica General" })).toBeVisible();
  await expect(page.getByText("Comisión fija: el ajuste automático no la cambia.")).toBeVisible();
  const blocks = page.getByRole("region", { name: "Bloqueos" }).locator("details");
  await blocks.locator("summary").click();
  await expect(blocks.getByText("09:00–11:00")).toBeVisible();

  // El cuatrimestre pausado sigue con el ajuste automático desactivado.
  await page.goto("/#planificar");
  await page.getByTestId("term-2027-1").click();
  await page.getByRole("button", { name: /Ver horario/ }).click();
  await expect(page.getByRole("heading", { name: "Horario" })).toBeVisible();
  await expect(page.getByRole("switch", { name: /Ajuste automático/ })).toHaveAttribute("aria-checked", "false");
  await expect(page.getByText("Elegís las comisiones a mano.")).toBeVisible();
  const afterReload = await readPlanner(page);
  expect(afterReload.sinAuto).toContain("2027-1");
  expect(afterReload.comisionesFijas).toEqual(["71.20"]);
});
