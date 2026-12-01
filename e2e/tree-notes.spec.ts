import { expect, test, type Page } from "@playwright/test";

async function openTree(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Apri Vault di prova", exact: true }).click();
  await openNotes(page);
}

async function openNotes(page: Page) {
  await expect(page.getByRole("heading", { name: "Inizio", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Strutture", exact: true }).click();
  await page.getByRole("region", { name: "Strutture", exact: true }).getByRole("button", { name: "FL · Tenda finestra", exact: true }).click();
  const closeSidebar = page.getByRole("button", { name: "Chiudi pannello sinistro" });
  if (await closeSidebar.isVisible()) await closeSidebar.click();
  await page.getByRole("button", { name: "Note", exact: true }).click();
}

async function addNote(page: Page, title: string, body: string, category = "Senza categoria") {
  await page.getByRole("button", { name: "Nuova nota", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Nuova nota" });
  await dialog.getByLabel("Titolo").fill(title);
  await dialog.getByLabel("Testo").fill(body);
  await dialog.getByLabel("Categoria").selectOption({ label: category });
  await dialog.getByRole("button", { name: "Salva nota" }).click();
}

test("mostra le note per esteso e conserva testo, categorie e puntine nel Vault", async ({ page }, testInfo) => {
  const consoleErrors: string[] = [];
  page.on("pageerror", error => consoleErrors.push(error.message));
  await openTree(page);
  const notes = page.getByRole("complementary", { name: "Note dell’albero" });
  const feed = notes.getByRole("region", { name: "Elenco note dell’albero" });
  const toolbar = page.getByRole("region", { name: "Albero", exact: true });
  const tolerances = "Tolleranze di montaggio";
  const card = feed.getByRole("article", { name: tolerances });
  await expect(notes.getByText("Non ci sono ancora note per questo albero.")).toBeVisible();
  await addNote(page, "Appunti di collaudo", "Annotare l’esito della prova di apertura e chiusura.");
  await addNote(page, tolerances, "Misurare la luce netta in tre punti.\nRegistrare la misura minima prima di confermare l’ordine.", "Dimensioni");
  await addNote(page, "Tessuto in esaurimento", "Verificare la disponibilità del tessuto prima di confermare la finitura.", "Avvisi");
  await addNote(page, "Checklist installazione", "Controllare il supporto a parete e la posizione delle staffe prima del montaggio.", "Installazione");

  await expect(feed.getByRole("article")).toHaveCount(4);
  await expect(card).toContainText("Registrare la misura minima");
  await expect(card).not.toContainText("Dimensioni");
  const color = () => card.evaluate(element => getComputedStyle(element).backgroundColor);
  const originalTint = await color();
  const actions = card.getByRole("button", { name: `Azioni per ${tolerances}` });
  await actions.click();
  const menu = page.getByRole("menu", { name: `Azioni per ${tolerances}` });
  await expect(menu.getByRole("menuitemradio", { name: "Dimensioni", checked: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(actions).toBeFocused();
  await actions.click();
  await menu.getByRole("menuitem", { name: "Fissa in alto" }).click();
  await expect(feed.getByRole("article").first()).toHaveAccessibleName(tolerances);
  await expect(card.getByRole("img", { name: "Fissata in alto" })).toBeVisible();

  const checklistActions = feed.getByRole("button", { name: "Azioni per Checklist installazione" });
  if (testInfo.project.name === "chromium-desktop") {
    for (const [width, height] of [[1280, 900], [1524, 1032], [1920, 900]]) {
      await page.setViewportSize({ width, height });
      await checklistActions.click();
      const checklistMenu = page.getByRole("menu", { name: "Azioni per Checklist installazione" });
      await expect(checklistMenu).toBeInViewport();
      const panelBox = (await notes.boundingBox())!;
      const menuBox = (await checklistMenu.boundingBox())!;
      expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(panelBox.x);
      await page.screenshot({ path: testInfo.outputPath(`note-albero-${width}.png`) });
      await page.keyboard.press("Escape");
    }
    const theme = page.getByRole("button", { name: /^Tema:/ });
    await theme.click();
    await expect.poll(color).not.toBe(originalTint);
    await page.screenshot({ path: testInfo.outputPath("note-albero-tema-alternativo.png") });
    await theme.click();
  }

  await actions.click();
  await menu.getByRole("menuitemradio", { name: "Installazione", exact: true }).click();
  await expect.poll(color).not.toBe(originalTint);
  const filter = notes.getByLabel("Filtra note per categoria");
  await filter.selectOption({ label: "Installazione" });
  await expect(feed.getByRole("article")).toHaveCount(2);
  const search = notes.getByRole("searchbox", { name: "Cerca nota" });
  await search.fill("luce netta");
  await expect(feed.getByRole("article")).toHaveCount(1);
  await search.clear();
  await filter.selectOption({ label: "Categoria" });

  await actions.click();
  await menu.getByRole("menuitem", { name: "Modifica nota" }).click();
  const editor = page.getByRole("dialog", { name: "Modifica nota" });
  await editor.getByLabel("Testo").fill("Controllare anche la quota finale.");
  await page.keyboard.press("Escape");
  await expect(editor).toBeVisible();
  await editor.getByRole("button", { name: "Salva nota" }).click();
  await expect(card).toContainText("Controllare anche la quota finale.");

  await notes.getByRole("button", { name: "Chiudi note dell’albero" }).click();
  const save = toolbar.getByRole("button", { name: "Salva", exact: true });
  if (await save.isEnabled()) await save.click();
  await expect(toolbar.getByRole("status")).toHaveText("Salvato nel Vault");
  await page.reload();
  await openNotes(page);
  await expect(feed.getByRole("article").first()).toHaveAccessibleName(tolerances);
  await expect(card).toContainText("Controllare anche la quota finale.");
  await actions.click();
  await expect(menu.getByRole("menuitemradio", { name: "Installazione", checked: true })).toBeVisible();
  await menu.getByRole("menuitem", { name: "Elimina nota" }).click();
  const deletion = page.getByRole("dialog", { name: "Elimina nota" });
  await deletion.getByRole("button", { name: "Elimina nota" }).click();
  await expect(card).toHaveCount(0);
  await notes.getByRole("button", { name: "Chiudi note dell’albero" }).click();
  await toolbar.getByRole("button", { name: "Annulla ultima modifica" }).click();
  await toolbar.getByRole("button", { name: "Note", exact: true }).click();
  await expect(card).toContainText("Controllare anche la quota finale.");
  expect(consoleErrors).toEqual([]);
});

test("puoi selezionare il testo trascinando oltre il dialogo senza chiuderlo", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop");
  await openTree(page);
  await addNote(page, "Nota di prova", "Controllare la misura finale con il disegno.");
  await page.getByRole("button", { name: "Azioni per Nota di prova" }).click();
  await page.getByRole("menuitem", { name: "Modifica nota" }).click();
  const dialog = page.getByRole("dialog", { name: "Modifica nota" });
  const body = dialog.getByLabel("Testo");
  const field = (await body.boundingBox())!;
  const modal = (await dialog.boundingBox())!;
  const y = field.y + 17;
  await page.mouse.move(field.x + 11, y);
  await page.mouse.down();
  await page.mouse.move(field.x + field.width - 8, y, { steps: 12 });
  const outside = modal.x + modal.width + 6;
  await page.mouse.move(outside, y, { steps: 3 });
  await page.mouse.up();
  await expect(dialog).toBeVisible();
  await expect.poll(() => body.evaluate((input: HTMLTextAreaElement) => input.value.slice(input.selectionStart, input.selectionEnd))).toContain("Controllare la misura");
  await page.mouse.click(outside, y);
  await expect(dialog).toBeHidden();
});
