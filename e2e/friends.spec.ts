import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import {
  commissionSelect,
  mockSchedules,
  plannerState,
  readPlanner,
  seedStorage,
} from "./helpers";

const FRIENDS_KEY = "tablero-materias:amigos:v1";

// Comisiones reales del fixture para 2026-2.
const A_71_20 = "A|TUESDAY|17:00:00|20:00:00|SDR|006R";
const D_71_20 = "D|FRIDAY|13:00:00|16:00:00|SDR|008R";
const A_81_07 = "A|SATURDAY|13:00:00|14:00:00|Online|Virtual asincrónica;TUESDAY|13:00:00|16:00:00|SDR|005R;WEDNESDAY|11:00:00|13:00:00|SDR|102R";
const B_81_07 = "B|SATURDAY|13:00:00|14:00:00|Online|Virtual asincrónica;TUESDAY|16:00:00|19:00:00|SDR|005R;WEDNESDAY|13:00:00|15:00:00|SDR|104R";
const FRIEND_BLOCKS = {
  "2026-2": [
    ["TUESDAY", "17:00", "20:00", "Trabajo"],
    ["WEDNESDAY", "17:00", "20:00", "Trabajo"],
  ],
};

function friendCode(
  terms: Record<string, Record<string, string>>,
  blocks: Record<string, string[][]> = FRIEND_BLOCKS,
  name = "Ana",
  activeTerm = "2026-2",
): string {
  const payload = { v: 1, n: name, a: activeTerm, t: terms, b: blocks };
  return `PM-AMIGO-1.${Buffer.from(JSON.stringify(payload), "utf8").toString("base64url")}`;
}

test.describe("Coordinación de comisiones con amigos", () => {
  test.beforeEach(async ({ page }) => {
    await mockSchedules(page);
    await seedStorage(page, {
      progress: {},
      planner: plannerState(
        { "2026-2": ["71.20", "81.07"] },
        {
          slotActivoId: "2026-2",
          comisiones: {
            "2026-2": { "71.20": A_71_20, "81.07": A_81_07 },
          },
        },
      ),
    });
  });

  test("comparte el código, coordina con un amigo, fija las comisiones y las conserva al recargar", async ({ page }) => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/#horario");
    await expect(page.getByRole("heading", { name: "Horario" })).toBeVisible();

    await page.getByRole("button", { name: "Coordinar con amigos" }).click();
    const dialog = page.getByRole("dialog", { name: "Coordinar con amigos" });
    await expect(dialog).toBeVisible();

    // Código propio: incluye nombre, materias y comisión elegida.
    await dialog.getByLabel("Tu nombre").fill("Juan");
    await dialog.getByRole("button", { name: "Copiar mi código" }).click();
    await expect(dialog.getByText(/Código copiado/)).toBeVisible();
    const clipboardCode = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboardCode.startsWith("PM-AMIGO-1.")).toBe(true);
    const decoded = JSON.parse(
      Buffer.from(clipboardCode.slice("PM-AMIGO-1.".length), "base64url").toString("utf8"),
    );
    expect(decoded.n).toBe("Juan");
    expect(Object.keys(decoded.t["2026-2"]).sort()).toEqual(["71.20", "81.07"]);
    expect(decoded.t["2026-2"]["71.20"]).toBe(A_71_20);

    await dialog.locator("summary").click();
    await expect(dialog.getByLabel("Código de tu horario para compartir")).toHaveValue(clipboardCode);

    // Un código inválido no agrega amigos y muestra un error claro.
    await dialog.getByLabel("Código de tu amigo/a").fill("PM-AMIGO-1.@@@");
    await dialog.getByRole("button", { name: "Agregar amigo/a" }).click();
    await expect(dialog.getByRole("alert")).toContainText("caracteres inválidos");

    const anaCode = friendCode({
      "2026-2": { "71.20": A_71_20, "81.07": B_81_07 },
    });
    await dialog.getByLabel("Código de tu amigo/a").fill(anaCode);
    await dialog.getByRole("button", { name: "Agregar amigo/a" }).click();
    await expect(dialog.getByRole("status").filter({ hasText: "Agregamos a Ana" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /^Ana/ })).toContainText("2 en común");

    // La sugerencia conjunta evita los bloqueos de Ana: 71.20 pasa a D y 81.07 queda en A.
    await expect(dialog.getByRole("heading", { name: "Materias en común con Ana" })).toBeVisible();
    await expect(dialog.getByText("2 de 2 en la misma comisión")).toBeVisible();
    await expect(dialog.getByText("Sin cruces ni bloqueos para ambos")).toBeVisible();

    const card71 = dialog.getByTestId("friend-shared-71.20");
    await expect(card71).toContainText("Comisión D");
    await expect(card71).toContainText("Cambia para vos");
    await expect(card71).toContainText("Cambia para Ana");

    const card81 = dialog.getByTestId("friend-shared-81.07");
    await expect(card81).toContainText("Comisión A");
    await expect(card81).toContainText("Cambia para Ana");
    await expect(card81).not.toContainText("Cambia para vos");

    const violations = await new AxeBuilder({ page })
      .include("dialog[open]")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(violations.violations.map((violation) => ({
      id: violation.id,
      targets: violation.nodes.map((node) => node.target.join(" ")),
    }))).toEqual([]);

    await dialog.getByRole("button", { name: "Copiar sugerencia" }).click();
    await expect(dialog.getByText("Sugerencia copiada para mandarle a tu amigo/a.")).toBeVisible();
    const suggestionText = await page.evaluate(() => navigator.clipboard.readText());
    expect(suggestionText).toContain("Hola Ana, coordinemos 2° cuatrimestre de 2026");
    expect(suggestionText).toContain("71.20");
    expect(suggestionText).toContain("Comisión D");

    // Aplicar actualiza mis comisiones y las fija.
    await dialog.getByRole("button", { name: "Aplicar y fijar comisiones" }).click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("status").filter({ hasText: "Aplicamos y fijamos 2 comisiones coordinadas con Ana." }),
    ).toBeVisible();
    await expect(commissionSelect(page, "71.20")).toHaveValue(D_71_20);
    await expect(commissionSelect(page, "81.07")).toHaveValue(A_81_07);

    await expect.poll(async () => (await readPlanner(page)).comisionesFijas?.slice().sort()).toEqual([
      "71.20",
      "81.07",
    ]);
    const stored = await readPlanner(page);
    expect(stored.comisiones["2026-2"]["71.20"]).toBe(D_71_20);
    expect(stored.comisiones["2026-2"]["81.07"]).toBe(A_81_07);

    // Los amigos y el nombre quedan guardados aparte del planificador.
    await expect.poll(async () => page.evaluate((key) => {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as { friends?: unknown[] }).friends?.length ?? 0 : 0;
    }, FRIENDS_KEY)).toBe(1);
    const friendsStorage = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}"), FRIENDS_KEY);
    expect(friendsStorage.ownerName).toBe("Juan");
    expect(friendsStorage.friends[0].name).toBe("Ana");
    expect(friendsStorage.friends[0].terms["2026-2"]["71.20"]).toBe(A_71_20);

    // Al recargar se mantienen las comisiones coordinadas y los amigos guardados.
    await page.reload();
    await expect(page.getByRole("heading", { name: "Horario" })).toBeVisible();
    await expect(commissionSelect(page, "71.20")).toHaveValue(D_71_20);
    await expect(commissionSelect(page, "81.07")).toHaveValue(A_81_07);

    await page.getByRole("button", { name: "Coordinar con amigos" }).click();
    const reopened = page.getByRole("dialog", { name: "Coordinar con amigos" });
    await expect(reopened).toBeVisible();
    await expect(reopened.getByLabel("Tu nombre")).toHaveValue("Juan");
    await expect(reopened.getByRole("button", { name: /^Ana/ })).toBeVisible();

    // Pegar un código actualizado de la misma persona reemplaza sus datos.
    const updatedCode = friendCode({
      "2026-2": { "71.20": D_71_20, "81.07": A_81_07 },
    });
    await reopened.getByLabel("Código de tu amigo/a").fill(updatedCode);
    await reopened.getByRole("button", { name: "Agregar amigo/a" }).click();
    await expect(reopened.getByRole("status").filter({ hasText: "Actualizamos el horario de Ana" })).toBeVisible();
    await expect(reopened.getByTestId("friend-shared-71.20")).toContainText("Ya coinciden");
    await expect(reopened.getByTestId("friend-shared-81.07")).toContainText("Ya coinciden");

    // Quitar un amigo lo borra de la lista guardada.
    await reopened.getByRole("button", { name: "Quitar a Ana" }).click();
    await expect(reopened.getByText("Cuando agregues el código de un amigo/a")).toBeVisible();
    await expect.poll(async () => page.evaluate((key) => {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as { friends?: unknown[] }).friends?.length ?? 0 : 0;
    }, FRIENDS_KEY)).toBe(0);
  });
});
