import { expect, test } from "@playwright/test";

test("changes a folder icon, reloads from disk and restores the default", async ({ page }) => {
  await page.addInitScript(() => {
    window.showDirectoryPicker = async () => {
      const root = await navigator.storage.getDirectory();
      const vault = await root.getDirectoryHandle("Icone", { create: true });
      await vault.getDirectoryHandle("Disegni CAD", { create: true });
      return vault;
    };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Apri Vault", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Inizio", exact: true })).toBeVisible();
  const explorer = page.getByRole("region", { name: "Explorer" });
  if (!await explorer.isVisible()) await page.getByRole("button", { name: "File", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Icona di Disegni CAD" });
  const open = async () => {
    await explorer.getByRole("button", { name: "Disegni CAD", exact: true }).hover();
    await explorer.getByRole("button", { name: "Azioni per Disegni CAD" }).click();
    await page.getByRole("menuitem", { name: "Cambia icona" }).click();
    await expect(dialog).toBeVisible();
  };
  await open();
  const text = (await dialog.locator("strong").boundingBox())!;
  const y = text.y + text.height / 2;
  await page.mouse.move(text.x + 1, y);
  await page.mouse.down();
  await page.mouse.move(text.x + 70, y, { steps: 10 });
  await page.mouse.move(text.x - 75, y + 42, { steps: 6 });
  await page.mouse.up();
  await expect(dialog).toBeVisible();
  await expect.poll(() => page.evaluate(() => String(getSelection()))).toContain("Disegni");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.keyboard.press("Control+c");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("Disegni");
  await page.mouse.click(10, 10);
  await expect(dialog).toBeHidden();
  await open();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await open();
  await dialog.getByRole("button", { name: "Chiudi" }).click();
  await open();
  await dialog.getByRole("searchbox").fill("disegni");
  await dialog.getByRole("button", { name: /cubo/ }).click();
  await dialog.getByRole("button", { name: "Turchese" }).click();
  await dialog.getByText("Applica").click();
  await expect(dialog).toBeHidden();
  const box = explorer.locator(".tree-icon .lucide-box");
  await expect(box).toBeVisible();
  await explorer.getByRole("button", { name: "Aggiorna struttura" }).click();
  await open();
  await expect(dialog.getByRole("button", { name: "Turchese" })).toHaveAttribute("aria-pressed", "true");
  await dialog.getByText("Ripristina").click();
  await dialog.getByText("Applica").click();
  await expect(box).toHaveCount(0);
});
