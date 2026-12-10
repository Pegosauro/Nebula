import { writeFile } from "node:fs/promises";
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
  await menu.getByRole("menuitem", { name: "Sposta nel Cestino" }).click();
  await expect(card).toHaveCount(0);
  await page.getByRole("button", { name: "Cestino", exact: true }).click();
  await page.getByRole("dialog", { name: "Cestino del Vault", exact: true }).getByRole("button", { name: "Ripristina" }).click();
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

async function moveNoteToTrash(page: Page, title: string) {
  await page.getByRole("button", { name: `Azioni per ${title}` }).click();
  await page.getByRole("menuitem", { name: "Sposta nel Cestino" }).click();
  await expect(page.getByRole("dialog", { name: "Sposta nel Cestino" })).toHaveCount(0);
  await expect(page.getByRole("article", { name: title, exact: true })).toHaveCount(0);
}

async function markdownFiles(page: Page) {
  return page.evaluate(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("Nebula-Vault-Test");
    const files: Record<string, string> = {};
    async function read(directory: FileSystemDirectoryHandle, prefix = "") {
      for await (const [name, entry] of directory.entries()) {
        const path = prefix + name;
        if (entry.kind === "directory") await read(entry as FileSystemDirectoryHandle, path + "/");
        else if (name.endsWith(".md")) files[path] = await (await (entry as FileSystemFileHandle).getFile()).text();
      }
    }
    await read(root);
    return files;
  });
}

test("Cestino delle Strutture: badge, reload, ripristino, conferma inline e particelle", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop");
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTree(page);
  const markdown = await markdownFiles(page);
  expect(Object.keys(markdown).length).toBeGreaterThan(0);
  const trash = page.getByRole("button", { name: "Cestino", exact: true, includeHidden: true });
  const badge = page.locator(".rail-trash-icon .rail-trash-badge");
  const dialog = page.getByRole("dialog", { name: "Cestino del Vault", exact: true });
  await expect(trash).toHaveCount(0);
  await addNote(page, "Misura Alfa", "Testo sintetico Alfa", "Dimensioni");
  await page.getByRole("button", { name: "Azioni per Misura Alfa" }).click();
  await page.getByRole("menuitem", { name: "Fissa in alto" }).click();
  await addNote(page, "Misura Beta", "Testo sintetico Beta");
  await moveNoteToTrash(page, "Misura Alfa");
  await moveNoteToTrash(page, "Misura Beta");
  await expect(trash).toHaveAccessibleDescription("2 elementi");
  await expect(page.locator(".rail-footer button").last()).toHaveAccessibleName("Impostazioni");
  await expect(page.locator(".rail-footer button").nth(1)).toHaveAccessibleName("Cestino");

  // Existing installations stored note records without the kind discriminator.
  await page.evaluate(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("Nebula-Vault-Test");
    const archive = await (await root.getDirectoryHandle(".nebula")).getFileHandle("tree-note-trash.json");
    const legacy = JSON.parse(await (await archive.getFile()).text());
    for (const item of legacy.entries) delete item.kind;
    const writer = await archive.createWritable();
    await writer.write(JSON.stringify(legacy));
    await writer.close();
  });

  await page.reload();
  await openNotes(page);
  await expect(badge).toHaveText("2");
  await trash.click();
  const alfa = dialog.getByRole("listitem").filter({ hasText: "Misura Alfa" });
  const beta = dialog.getByRole("listitem").filter({ hasText: "Misura Beta" });
  const erase = beta.getByRole("button", { name: "Elimina definitivamente" });
  await erase.click();
  await expect(dialog.getByRole("button", { name: "Annulla" })).toBeFocused();
  await expect(beta).toContainText("non potrà più essere ripristinato");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(dialog).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath("cestino-conferma-1280.png") });

  const warning = beta.getByText(/non potrà più essere ripristinato/);
  const textBounds = await warning.evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const box = range.getBoundingClientRect();
    return { x: box.x, y: box.y, width: box.width };
  });
  const modalBounds = (await dialog.boundingBox())!;
  await page.mouse.move(textBounds.x + textBounds.width + 1, textBounds.y + 8);
  await page.mouse.down();
  await page.mouse.move(textBounds.x + 1, textBounds.y + 8, { steps: 12 });
  await page.mouse.move(modalBounds.x - 8, textBounds.y + 8, { steps: 12 });
  await page.mouse.up();
  await expect(dialog).toBeVisible();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toContain("ripristinato");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.keyboard.press("Control+c");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("ripristinato");
  await dialog.getByRole("button", { name: "Annulla" }).click();
  await expect(erase).toBeFocused();
  await expect(badge).toHaveText("2");
  await erase.click();
  await page.keyboard.press("Escape");
  await expect(erase).toBeFocused();
  await page.mouse.click(modalBounds.x - 8, modalBounds.y + 12);
  await expect(dialog).toBeHidden();
  await expect(trash).toBeFocused();

  await page.setViewportSize({ width: 1920, height: 900 });
  await page.getByRole("button", { name: /^Tema:/ }).click();
  await trash.click();
  await alfa.getByRole("button", { name: "Ripristina" }).click();
  await expect(badge).toHaveText("1");
  await erase.click();
  await expect(dialog).toBeInViewport();
  await expect(erase).toHaveCSS("color", "rgb(255, 255, 255)");
  await page.screenshot({ path: testInfo.outputPath("cestino-conferma-1920.png") });
  const cdp = await page.context().newCDPSession(page);
  const frames: string[] = [];
  cdp.on("Page.screencastFrame", frame => {
    frames.push(frame.data);
    void cdp.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => undefined);
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 82, maxWidth: 1440, maxHeight: 900, everyNthFrame: 1 });
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const fragments = [...document.querySelectorAll(".tree-trash-fragment")].slice(0, 4);
      if (!fragments.length) return;
      document.body.dataset.capturedTrashFragments = JSON.stringify(fragments.map(element => ({
        width: (element as HTMLElement).offsetWidth,
        crop: getComputedStyle(element).overflow,
        contentWidth: (element.firstElementChild as HTMLElement).offsetWidth,
        content: element.textContent,
      })));
      observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  await erase.click();
  await expect(dialog).toBeHidden();
  const fragmentsData = JSON.parse(await page.locator("body").getAttribute("data-captured-trash-fragments") ?? "[]");
  expect(fragmentsData).toHaveLength(4);
  for (const fragment of fragmentsData) {
    expect(fragment.crop).toBe("hidden");
    expect(fragment.contentWidth).toBeGreaterThan(fragment.width * 8);
    expect(fragment.content).toContain("Eliminare «Misura Beta»?");
    expect(fragment.content).toContain("Elimina definitivamente");
  }
  await cdp.send("Page.stopScreencast");
  expect(frames.length).toBeGreaterThan(4);
  await Promise.all(frames.map((frame, index) => writeFile(testInfo.outputPath(`frammenti-${String(index).padStart(2, "0")}.jpg`), Buffer.from(frame, "base64"))));
  await expect(trash).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Impostazioni" })).toBeFocused();
  const restored = page.getByRole("article", { name: "Misura Alfa" });
  await expect(restored).toContainText("Testo sintetico Alfa");
  await expect(restored.getByRole("img", { name: "Fissata in alto" })).toBeVisible();
  await restored.getByRole("button", { name: "Azioni per Misura Alfa" }).click();
  await expect(page.getByRole("menuitemradio", { name: "Dimensioni", checked: true })).toBeVisible();
  await page.reload();
  await openNotes(page);
  await expect(restored).toBeVisible();
  await expect(page.getByRole("article", { name: "Misura Beta" })).toHaveCount(0);
  await expect(trash).toHaveCount(0);
  expect(await markdownFiles(page)).toEqual(markdown);
  expect(errors).toEqual([]);
});

test("mantiene la nota quando la cancellazione fallisce e salta le particelle con movimento ridotto", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openTree(page);
  await addNote(page, "Nota sintetica", "Testo di prova");
  await moveNoteToTrash(page, "Nota sintetica");
  const trash = page.getByRole("button", { name: "Cestino", exact: true, includeHidden: true });
  await trash.click();
  const dialog = page.getByRole("dialog", { name: "Cestino del Vault", exact: true });
  const erase = dialog.getByRole("button", { name: "Elimina definitivamente" });
  await erase.click();
  await page.evaluate(() => {
    const prototype = FileSystemFileHandle.prototype;
    const original = prototype.createWritable;
    prototype.createWritable = function (options) {
      if (this.name === "tree-note-trash.json") {
        prototype.createWritable = original;
        return Promise.reject(new DOMException("Salvataggio simulato non riuscito", "NotAllowedError"));
      }
      return original.call(this, options);
    };
  });
  await erase.click();
  await expect(dialog.getByRole("alert")).toContainText("Salvataggio simulato non riuscito");
  await expect(dialog.getByText("Eliminare «Nota sintetica»?")).toBeVisible();
  await expect(page.locator(".rail-trash-icon .rail-trash-badge")).toHaveText("1");
  await expect(dialog.locator(".tree-trash-fragment")).toHaveCount(0);
  await page.evaluate(() => {
    const observer = new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof Element && (node.matches(".tree-trash-fragment") || node.querySelector(".tree-trash-fragment"))) {
            document.body.dataset.sawTrashParticles = "true";
          }
        }
      }
    });
    observer.observe(document.body, { subtree: true, childList: true });
  });
  await erase.click();
  await expect(dialog).toBeHidden();
  await expect(trash).toHaveCount(0);
  await expect(page.locator("body")).not.toHaveAttribute("data-saw-trash-particles", "true");
});

test("conserva una nota con origine mancante e la fa scadere dopo sette giorni", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop");
  await openTree(page);
  await addNote(page, "Nota orfana", "Testo sintetico da conservare", "Dimensioni");
  await addNote(page, "Nota in scadenza", "Secondo testo sintetico");
  await moveNoteToTrash(page, "Nota orfana");
  await moveNoteToTrash(page, "Nota in scadenza");
  await page.evaluate(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("Nebula-Vault-Test");
    const meta = await root.getDirectoryHandle(".nebula");
    const file = await meta.getFileHandle("tree-note-trash.json");
    const archive = JSON.parse(await (await file.getFile()).text());
    const segments: string[] = archive.entries[0].path.split("/");
    const name = segments.pop()!;
    let directory = root;
    for (const segment of segments) directory = await directory.getDirectoryHandle(segment);
    await directory.removeEntry(name);
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const trash = page.getByRole("button", { name: "Cestino", exact: true, includeHidden: true });
  await trash.click();
  const dialog = page.getByRole("dialog", { name: "Cestino del Vault", exact: true });
  const orphan = dialog.getByRole("listitem").filter({ hasText: "Nota orfana" });
  await expect(orphan.getByRole("button", { name: "Ripristina in una nuova struttura" })).toBeVisible();
  await orphan.getByRole("button", { name: "Ripristina in una nuova struttura" }).click();
  await expect(orphan).toHaveCount(0);
  await expect(page.locator(".rail-trash-icon .rail-trash-badge")).toHaveText("1");
  const recovered = await page.evaluate(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("Nebula-Vault-Test");
    const structures = await root.getDirectoryHandle("Strutture");
    for await (const [name, entry] of structures.entries()) {
      if (name.startsWith("Note recuperate ") && entry.kind === "file") {
        return JSON.parse(await (await (entry as FileSystemFileHandle).getFile()).text());
      }
    }
  });
  expect(recovered.notes).toEqual([expect.objectContaining({
    title: "Nota orfana", body: "Testo sintetico da conservare", categoryId: recovered.categories[0].id,
  })]);
  expect(recovered.categories[0].name).toBe("Dimensioni");
  await expect(dialog.getByText("Nota in scadenza", { exact: true })).toBeVisible();
  await page.clock.setFixedTime(Date.now() + 7 * 24 * 60 * 60 * 1000 + 1000);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(dialog).toBeHidden();
  await expect(trash).toHaveCount(0);
  await expect.poll(() => page.evaluate(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("Nebula-Vault-Test");
    const file = await (await root.getDirectoryHandle(".nebula")).getFileHandle("tree-note-trash.json");
    return JSON.parse(await (await file.getFile()).text()).entries;
  })).toEqual([]);
});
