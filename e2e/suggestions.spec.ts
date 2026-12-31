import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { mockSchedules, seedStorage } from "./helpers";

const PROGRESS = { "81.06": "aprobada", "71.20": "regular" };

test.describe("Formulario de sugerencias", () => {
  test.beforeEach(async ({ page }) => {
    await mockSchedules(page);
    await seedStorage(page, { progress: PROGRESS });
  });

  test("valida, envía la sugerencia a la API y muestra la confirmación", async ({ page }) => {
    const requests: unknown[] = [];
    await page.route("**/api/sugerencias", async (route) => {
      requests.push(route.request().postDataJSON());
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      });
    });
    await page.goto("/#avance");
    await page.locator("footer").getByRole("button", { name: "Dejame tu sugerencia" }).click();
    const dialog = page.getByRole("dialog", { name: "Dejame tu sugerencia" });
    await expect(dialog).toBeVisible();

    const message = dialog.getByLabel("Tu sugerencia");
    const name = dialog.getByLabel("Tu nombre (opcional)");
    const email = dialog.getByLabel("Tu email (opcional)");
    const submit = dialog.getByRole("button", { name: "Enviar sugerencia" });
    await expect(message).toBeFocused();

    // Validación en el cliente: no llama a la API.
    await submit.click();
    await expect(dialog.getByRole("alert")).toContainText("Escribí tu sugerencia");
    expect(requests).toEqual([]);

    await email.fill("no-es-un-mail");
    await message.fill("Agreguen un calendario de finales.");
    await submit.click();
    await expect(dialog.getByRole("alert")).toContainText("Revisá el email");
    expect(requests).toEqual([]);

    await email.fill("juan@example.com");
    await name.fill("Juan");
    const violations = await new AxeBuilder({ page })
      .include("dialog[open]")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(violations.violations.map((violation) => ({
      id: violation.id,
      targets: violation.nodes.map((node) => node.target.join(" ")),
    }))).toEqual([]);

    await submit.click();
    await expect(dialog.getByRole("status")).toContainText("¡Gracias por tu sugerencia!");
    await expect(dialog.getByRole("status")).toContainText("lmelgarejoguerrero@itba.edu.ar");
    expect(requests).toEqual([{
      name: "Juan",
      email: "juan@example.com",
      message: "Agreguen un calendario de finales.",
      website: "",
    }]);

    await dialog.getByRole("button", { name: "Cerrar", exact: true }).last().click();
    await expect(dialog).toBeHidden();

    // Al reabrir, el formulario arranca vacío.
    await page.locator("footer").getByRole("button", { name: "Dejame tu sugerencia" }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Tu sugerencia")).toHaveValue("");
    await expect(dialog.getByLabel("Tu nombre (opcional)")).toHaveValue("");
    await expect(dialog.getByLabel("Tu email (opcional)")).toHaveValue("");
  });

  test("si el envío falla conserva el mensaje y ofrece mandarlo por mail", async ({ page }) => {
    await page.route("**/api/sugerencias", (route) => route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        error: "El formulario todavía no está habilitado para enviar mails. Escribime directo a lmelgarejoguerrero@itba.edu.ar.",
      }),
    }));
    await page.goto("/#avance");

    const menu = page.locator("header details");
    await menu.locator("summary").click();
    await menu.getByRole("button", { name: "Dejame tu sugerencia" }).click();
    const dialog = page.getByRole("dialog", { name: "Dejame tu sugerencia" });
    await expect(dialog).toBeVisible();

    const draft = "Me gustaría ver los finales en la app.";
    await dialog.getByLabel("Tu nombre (opcional)").fill("Ana");
    await dialog.getByLabel("Tu sugerencia").fill(draft);
    await dialog.getByRole("button", { name: "Enviar sugerencia" }).click();

    const alert = dialog.getByRole("alert");
    await expect(alert).toContainText("todavía no está habilitado");
    await expect(alert).toBeFocused();
    await expect(dialog.getByLabel("Tu sugerencia")).toHaveValue(draft);
    await expect(dialog.getByLabel("Tu nombre (opcional)")).toHaveValue("Ana");

    const fallback = alert.getByRole("link", { name: "Escribirme directo por mail" });
    await expect(fallback).toHaveAttribute(
      "href",
      /^mailto:lmelgarejoguerrero@itba\.edu\.ar\?subject=Sugerencia%20sobre%20Mi%20carrera&body=/,
    );
    const href = await fallback.getAttribute("href");
    expect(decodeURIComponent(href ?? "")).toContain(draft);
    expect(decodeURIComponent(href ?? "")).toContain("Nombre: Ana");
    await expect(dialog.getByRole("button", { name: "Enviar sugerencia" })).toBeEnabled();
  });

  test("en móvil el formulario entra en pantalla sin desbordar", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#avance");
    await page.locator("footer").getByRole("button", { name: "Dejame tu sugerencia" }).click();
    const dialog = page.getByRole("dialog", { name: "Dejame tu sugerencia" });
    await expect(dialog).toBeVisible();

    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.x ?? 0).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(391);
    expect(box?.y ?? 0).toBeGreaterThanOrEqual(0);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(845);

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
  });
});
