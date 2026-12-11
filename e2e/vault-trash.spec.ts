import { expect, test, type Page } from "@playwright/test";

const treePath = "Strutture/FL · Tenda finestra.tree.json";
const configPath = "Configurators/Pergola dimostrativa.config.json";
const markdownPath = "Prova Cestino.md";
const dataPath = "Dati prova.json";
const taskTitle = "Task sintetica del Cestino";
const taskPath = ".nebula/tasks.json";

async function opfs(page: Page, path: string, content?: string) {
  return page.evaluate(async ({ path, content }) => {
    let directory = await (await navigator.storage.getDirectory()).getDirectoryHandle("Nebula-Vault-Test");
    const segments = path.split("/");
    const name = segments.pop()!;
    for (const segment of segments) directory = await directory.getDirectoryHandle(segment, { create: content !== undefined });
    if (content === undefined) {
      try {
        const file = await (await directory.getFileHandle(name)).getFile();
        return [...new Uint8Array(await file.arrayBuffer())];
      } catch (error) {
        if (error instanceof DOMException && error.name === "NotFoundError") return null;
        throw error;
      }
    }
    const file = await directory.getFileHandle(name, { create: true });
    const writer = await file.createWritable();
    await writer.write(content);
    await writer.close();
    return null;
  }, { path, content });
}

const trash = (page: Page) => page.getByRole("button", { name: "Cestino", exact: true, includeHidden: true });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Cestino del Vault", exact: true });
const files = (page: Page) => page.getByRole("region", { name: "Explorer", exact: true });
const taskFixture = {
  version: 1,
  groups: [{ id: "g-test", name: "Gruppo di prova", color: "blue" }],
  tasks: [{
    id: "task-test", title: taskTitle, done: false, pinned: true, groupId: "g-test", due: null, urgency: "urgent",
    subtasks: [{ id: "sub-test", title: "Passaggio sintetico", done: true }],
    notes: [markdownPath], comments: [{ id: "c-test", text: "Commento sintetico", createdAt: "2026-12-01T10:00:00.000Z" }],
  }],
};
const parse = (bytes: number[] | null) => JSON.parse(new TextDecoder().decode(Uint8Array.from(bytes ?? [])));

async function open(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Apri Vault di prova", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Inizio", exact: true })).toBeVisible();
}

async function archiveFile(page: Page, title: string) {
  const actions = files(page).getByRole("button", { name: `Azioni per ${title}`, exact: true });
  await actions.click();
  await page.getByRole("menuitem", { name: "Sposta nel Cestino" }).click();
  await expect(actions).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("un solo Cestino per Markdown, Strutture, Configuratori, JSON e singole task", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop");
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await open(page);
  await opfs(page, markdownPath, "\uFEFF# Nota sintetica\r\nTesto con accenti.\r\n");
  await opfs(page, dataPath, '{"tipo":"personale","test":true}\n');
  await opfs(page, taskPath, JSON.stringify(taskFixture));
  const expected = new Map(await Promise.all(
    [markdownPath, treePath, configPath, dataPath].map(async path => [path, await opfs(page, path)] as const),
  ));
  await page.reload();
  await expect(page.getByRole("heading", { name: "Inizio", exact: true })).toBeVisible();
  await expect(trash(page)).toHaveCount(0);
  await archiveFile(page, "Prova Cestino");
  await archiveFile(page, dataPath);
  const folderStrutture = files(page).getByRole("button", { name: /^Strutture/ }).first();
  if (await folderStrutture.getAttribute("aria-expanded") !== "true") await folderStrutture.click();
  await archiveFile(page, "FL · Tenda finestra");
  const folderConfigurators = files(page).getByRole("button", { name: /^Configurators/ }).first();
  if (await folderConfigurators.getAttribute("aria-expanded") !== "true") await folderConfigurators.click();
  await archiveFile(page, "Pergola dimostrativa");
  for (const path of expected.keys()) expect(await opfs(page, path)).toBeNull();
  await page.getByRole("button", { name: "Task", exact: true }).click();
  await page.getByRole("button", { name: taskTitle, exact: true }).click();
  await page.getByRole("button", { name: "Sposta nel Cestino" }).click();
  await expect(page.getByRole("button", { name: taskTitle, exact: true })).toHaveCount(0);
  await expect(trash(page)).toHaveAccessibleDescription("5 elementi");
  expect(parse(await opfs(page, taskPath))).toEqual({ ...taskFixture, tasks: [] });

  await page.reload();
  await expect(trash(page)).toHaveAccessibleDescription("5 elementi");
  // A file created outside Nebula at the original path must survive a restore attempt.
  await opfs(page, dataPath, '{"collisione":true}');
  await trash(page).click();
  const restore = async (filename: string, originalPath: string) => {
    const item = dialog(page).getByRole("listitem").filter({ hasText: filename });
    await item.getByRole("button", { name: "Ripristina", exact: true }).click();
    await expect(dialog(page).getByRole("status").filter({ hasText: "ripristinato" })).toContainText(originalPath);
    await expect(item).toHaveCount(0);
  };
  const collision = dialog(page).getByRole("listitem").filter({ hasText: dataPath });
  await collision.getByRole("button", { name: "Ripristina", exact: true }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("Esiste già");
  await expect(trash(page)).toHaveAccessibleDescription("5 elementi");
  expect(parse(await opfs(page, dataPath))).toEqual({ collisione: true });
  await page.evaluate(async name => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("Nebula-Vault-Test");
    await root.removeEntry(name);
  }, dataPath);
  await page.evaluate(name => {
    const prototype = FileSystemFileHandle.prototype;
    const original = prototype.createWritable;
    prototype.createWritable = function (options) {
      if (this.name === name) {
        prototype.createWritable = original;
        return Promise.reject(new DOMException("Ripristino simulato fallito", "NotAllowedError"));
      }
      return original.call(this, options);
    };
  }, dataPath);
  await collision.getByRole("button", { name: "Ripristina", exact: true }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("Ripristino simulato fallito");
  await expect(trash(page)).toHaveAccessibleDescription("5 elementi");
  await expect(dialog(page).getByRole("status").filter({ hasText: "ripristinato" })).toHaveCount(0);
  expect(await opfs(page, dataPath)).toBeNull();
  await restore(dataPath, dataPath);
  await restore(markdownPath, markdownPath);
  await restore(treePath.split("/").at(-1)!, treePath);
  await restore(configPath.split("/").at(-1)!, configPath);
  await expect(trash(page)).toHaveAccessibleDescription("1 elemento");
  await dialog(page).getByRole("button", { name: "Ripristina", exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(trash(page)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: /ripristinato in Task.*Gruppo di prova/ })).toBeVisible();
  for (const [path, bytes] of expected) expect(await opfs(page, path)).toEqual(bytes);
  expect(parse(await opfs(page, taskPath))).toEqual(taskFixture);

  await page.getByRole("button", { name: "Strutture", exact: true }).click();
  await page.getByRole("region", { name: "Strutture", exact: true }).getByRole("button", { name: "FL · Tenda finestra" }).click();
  await expect(page.getByRole("heading", { name: "FL · Tenda finestra", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Configuratori", exact: true }).click();
  await page.getByRole("region", { name: "Configuratori", exact: true }).getByRole("button", { name: "Pergola dimostrativa" }).click();
  await expect(page.getByRole("heading", { name: "Pergola dimostrativa", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("un errore di archivio lascia il file originale e non mostra un successo", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop");
  await open(page);
  await opfs(page, dataPath, '{"originale":true}');
  await page.reload();
  await expect(page.getByRole("heading", { name: "Inizio", exact: true })).toBeVisible();
  await page.evaluate(() => {
    const prototype = FileSystemFileHandle.prototype;
    const original = prototype.createWritable;
    prototype.createWritable = function (options) {
      if (this.name === "tree-note-trash.json") return Promise.reject(new DOMException("Scrittura Cestino simulata fallita", "NotAllowedError"));
      return original.call(this, options);
    };
  });
  await files(page).getByRole("button", { name: `Azioni per ${dataPath}`, exact: true }).click();
  await page.getByRole("menuitem", { name: "Sposta nel Cestino" }).click();
  await expect(files(page).getByRole("alert")).toBeVisible();
  await expect(trash(page)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "spostato nel Cestino" })).toHaveCount(0);
  expect(parse(await opfs(page, dataPath))).toEqual({ originale: true });
});

test("il ripristino mantiene la copia quando la cartella di origine è assente", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop");
  await open(page);
  const folder = "Cartella prova Cestino";
  const path = `${folder}/Dati orfani.json`;
  await opfs(page, path, '{"daRecuperare":true}');
  await page.reload();
  await expect(page.getByRole("heading", { name: "Inizio", exact: true })).toBeVisible();
  const directory = files(page).getByRole("button", { name: new RegExp(`^${folder}`) }).first();
  if (await directory.getAttribute("aria-expanded") !== "true") await directory.click();
  await archiveFile(page, "Dati orfani.json");
  await page.evaluate(async name => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("Nebula-Vault-Test");
    await root.removeEntry(name);
  }, folder);
  await trash(page).click();
  await dialog(page).getByRole("button", { name: "Ripristina", exact: true }).click();
  await expect(dialog(page).getByRole("alert")).toContainText(folder);
  await expect(trash(page)).toHaveAccessibleDescription("1 elemento");
  expect(await page.evaluate(async name => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("Nebula-Vault-Test");
    try { await root.getDirectoryHandle(name); return true; } catch { return false; }
  }, folder)).toBe(false);
  // Recreate the destination explicitly, then verify the archived contents.
  await page.evaluate(async name => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("Nebula-Vault-Test");
    await root.getDirectoryHandle(name, { create: true });
  }, folder);
  await dialog(page).getByRole("button", { name: "Ripristina", exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  expect(parse(await opfs(page, path))).toEqual({ daRecuperare: true });
});

test("Task: nasconde le completate, conserva le vecchie spunte e usa il Cestino standard a 7 giorni", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop");
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const day = 86_400_000;
  const now = Date.parse("2026-12-11T12:00:00Z");
  await page.clock.install({ time: now });
  await open(page);
  await opfs(page, taskPath, JSON.stringify({
    ...taskFixture,
    tasks: [
      { ...taskFixture.tasks[0], id: "qa-legacy", title: "Spunta storica", done: true },
      { ...taskFixture.tasks[0], id: "qa-expiry", title: "Completata con data", done: true, completedAt: now - 7 * day + 5000 },
      { ...taskFixture.tasks[0], id: "qa-purge", title: "Si elimina dopo sette giorni", done: true, completedAt: now - 7 * day + 5000 },
      { ...taskFixture.tasks[0], id: "qa-open", title: "Da fare adesso", done: false },
    ],
  }));
  await page.reload();
  await page.getByRole("button", { name: "Task", exact: true }).click();
  const taskArea = page.getByRole("region", { name: "Task" });
  const visibility = taskArea.getByRole("switch", { name: "Mostra completate" });
  const title = (name: string) => taskArea.getByRole("button", { name, exact: true });
  await expect(title("Completata con data")).toBeVisible();
  await visibility.click();
  await expect(title("Completata con data")).toHaveCount(0);
  await expect(taskArea.getByText("3 completate nascoste")).toBeVisible();
  await expect(trash(page)).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Task", exact: true }).click();
  await expect(visibility).toHaveAttribute("aria-checked", "false");
  await visibility.click();
  await expect(title("Spunta storica")).toBeVisible();
  await page.clock.setSystemTime(now + 6000);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(trash(page)).toHaveAccessibleDescription("2 elementi");
  await expect(title("Completata con data")).toHaveCount(0);
  await expect(title("Spunta storica")).toBeVisible();
  await trash(page).click();
  await expect(dialog(page).getByText("Completata con data", { exact: true })).toBeVisible();
  await dialog(page).getByRole("listitem").filter({ hasText: "Completata con data" }).getByRole("button", { name: "Ripristina", exact: true }).click();
  await expect(dialog(page).getByText("Completata con data", { exact: true })).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Chiudi", exact: true }).first().click();
  await expect(title("Completata con data")).toBeVisible();
  await expect(trash(page)).toHaveAccessibleDescription("1 elemento");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(title("Completata con data")).toBeVisible();
  const task = parse(await opfs(page, taskPath)).tasks.find((item: { id: string }) => item.id === "qa-expiry");
  expect(task.done).toBe(true);
  expect(task.completedAt).toBeUndefined();
  await page.clock.setSystemTime(now + 7 * day + 20_000);
  await page.reload();
  await page.getByRole("button", { name: "Task", exact: true }).click();
  await expect(title("Spunta storica")).toBeVisible();
  await expect(title("Si elimina dopo sette giorni")).toHaveCount(0);
  await expect(trash(page)).toHaveCount(0);
  await expect.poll(async () => parse(await opfs(page, ".nebula/tree-note-trash.json")).entries.length).toBe(0);
  expect(errors).toEqual([]);
});

test("Task: anima la spunta, la riapertura e l'uscita dalla lista filtrata", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop");
  await open(page);
  await opfs(page, taskPath, JSON.stringify({
    ...taskFixture,
    tasks: [
      taskFixture.tasks[0],
      { ...taskFixture.tasks[0], id: "neighbor", title: "Da fare dopo", pinned: false },
    ],
  }));
  await page.reload();
  await page.getByRole("button", { name: "Task", exact: true }).click();
  const checkbox = page.getByRole("checkbox", { name: `Completata: ${taskTitle}`, exact: true });
  const switcher = page.getByRole("switch", { name: "Mostra completate" });
  const row = page.locator('[data-task-row="task-test"]');
  const order = page.locator(".tasks-list [data-task-row] .task-card-title");
  const ghost = page.locator(".task-motion-ghost");
  await expect(order).toHaveText([taskTitle, "Da fare dopo"]);

  async function toggleAndReadDirection() {
    return checkbox.evaluate(button => {
      button.click();
      // React's discrete event update has committed by the next frame.
      return new Promise(resolve => requestAnimationFrame(() => {
        const card = button.closest("article")!;
        const slide = card.getAnimations().map(anim => (anim.effect as KeyframeEffect).getKeyframes()[0].translate).find(Boolean);
        resolve(parseFloat(String(slide).split(" ")[1]));
      }));
    });
  }

  expect(await toggleAndReadDirection()).toBeLessThan(0);
  await expect(order).toHaveText(["Da fare dopo", taskTitle]);
  await expect(checkbox).toBeChecked();
  expect(await toggleAndReadDirection()).toBeGreaterThan(0);
  await expect(order).toHaveText([taskTitle, "Da fare dopo"]);
  await expect(checkbox).not.toBeChecked();

  await switcher.click();
  await checkbox.focus();
  await checkbox.press("Space");
  await expect(row).toHaveCount(0);
  await expect(switcher).toBeFocused();
  await expect(ghost).toHaveCount(1);
  await expect(ghost.locator(".task-check")).toHaveAttribute("aria-checked", "true");
  await expect(ghost).toHaveCount(0);

  await switcher.click();
  await row.getByRole("button", { name: taskTitle }).click();
  await page.getByRole("checkbox", { name: "Completata", exact: true }).click();
  await expect(order).toHaveText([taskTitle, "Da fare dopo"]);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await switcher.click();
  await checkbox.press("Space");
  await expect(row).toHaveCount(0);
  await expect(switcher).toBeFocused();
  await expect(ghost).toHaveCount(0);
});
