import { isVaultTrashFile, isVaultTrashPath } from "../../domain/vaultTrash";
import type { VaultEntry } from "../../domain/vault";
import { completedTaskExpired, readTaskBoard, withoutTaskCompletionDate, type Task, type TaskGroup } from "../tasks/taskModel";
import { taskSession } from "../tasks/taskSession";
import { create } from "zustand";
import { basename, normalizeRelativePath } from "../../domain/path";
import { VaultEntryNotFoundError } from "../../infrastructure/filesystem/vaultFileOperations";
import { vaultService } from "../vault/vaultService";
import { useVaultStore } from "../vault/vaultStore";
import { treeEntries } from "../trees/entries";
import { isTreePath, newTree, parseTree, removeTreeNote, type Tree, type TreeCategory, type TreeNote } from "../trees/model";
import { serializeTreeFile } from "../trees/serializeTree";
import { useTreeStore } from "../trees/treeStore";

export const VAULT_TRASH_CHANNEL = "nebula:tree-note-trash";
export const NOTE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
interface NoteEntry {
  kind: "note";
  id: string;
  path: string;
  rootId: string;
  treeTitle: string;
  note: TreeNote;
  category?: TreeCategory;
  trashedAt: number;
  recoveryPath?: string;
}

interface FileEntry {
  kind: "file";
  id: string;
  path: string;
  bytes: string;
  lastModified: number;
  openingNote: boolean;
  trashedAt: number;
  pending?: boolean;
}

interface TaskEntry {
  kind: "task";
  id: string;
  task: Task;
  group?: TaskGroup;
  index: number;
  trashedAt: number;
  pending?: boolean;
}

type TrashEntry = NoteEntry | FileEntry | TaskEntry;
export type TrashRow = TrashEntry & { sourceAvailable: boolean };

interface TrashState {
  vaultId?: string;
  rows: TrashRow[];
  notice?: string;
}

export const useVaultTrash = create<TrashState>(() => ({ rows: [] }));
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
function announce(message: string) {
  clearTimeout(noticeTimer);
  useVaultTrash.setState({ notice: message });
  noticeTimer = setTimeout(() => useVaultTrash.setState({ notice: undefined }), 4500);
}

export function trashTitle(entry: TrashEntry) {
  if (entry.kind === "file") return basename(entry.path);
  return entry.kind === "task" ? entry.task.title : entry.note.title;
}

export function trashOrigin(entry: TrashEntry) {
  if (entry.kind === "file") return entry.path;
  if (entry.kind === "note") return entry.treeTitle;
  return entry.group ? `Task · ${entry.group.name}` : "Task";
}

function active(vaultId: string) {
  if (vaultService.currentVaultId() !== vaultId) throw new Error("Il Vault è cambiato.");
}

function readEntries(raw: string | null): TrashEntry[] {
  if (!raw) return [];
  const { version, entries } = JSON.parse(raw);
  if (version !== 1 || !Array.isArray(entries)) throw new Error("Il file del Cestino non è leggibile.");
  return entries.map(entry => {
    const invalid = () => { throw new Error("Il file del Cestino non è leggibile."); };
    if (!entry || typeof entry.id !== "string" || !Number.isFinite(entry.trashedAt)) return invalid();
    if (entry.kind === "file") {
      return typeof entry.path === "string" && isVaultTrashPath(entry.path) && typeof entry.bytes === "string"
        && Number.isFinite(entry.lastModified) ? entry : invalid();
    }
    if (entry.kind === "task") {
      readTaskBoard(JSON.stringify({ version: 1, groups: entry.group ? [entry.group] : [], tasks: [entry.task] }));
      return Number.isInteger(entry.index) ? entry : invalid();
    }
    if ((entry.kind !== undefined && entry.kind !== "note") || typeof entry.path !== "string" ||
        !isTreePath(entry.path) || normalizeRelativePath(entry.path) !== entry.path ||
        typeof entry.rootId !== "string" || typeof entry.treeTitle !== "string" ||
        typeof entry.note?.id !== "string" || typeof entry.note.title !== "string" || typeof entry.note.body !== "string" ||
        typeof entry.note.pinned !== "boolean" || (entry.note.categoryId !== null && typeof entry.note.categoryId !== "string") ||
        (entry.recoveryPath !== undefined && (typeof entry.recoveryPath !== "string" || !isTreePath(entry.recoveryPath) ||
          normalizeRelativePath(entry.recoveryPath) !== entry.recoveryPath))) return invalid();
    return { ...entry, kind: "note" };
  });
}

let queue = Promise.resolve();
function withTrash<T>(vaultId: string, operation: (context: {
  entries: TrashEntry[];
  write: (entries: TrashEntry[]) => Promise<void>;
}) => Promise<T>): Promise<T> {
  const run = async () => {
    active(vaultId);
    const file = vaultService.treeNoteTrashFile(vaultId);
    let raw = await file.read();
    active(vaultId);
    return operation({
      entries: readEntries(raw),
      write: async entries => {
        const content = JSON.stringify({ version: 1, entries });
        if (raw !== content) await file.write(content, raw);
        raw = content;
      },
    });
  };
  const task = queue.then(() => navigator.locks
    ? navigator.locks.request(`nebula:tree-note-trash:${vaultId}`, run)
    : run());
  queue = task.then(() => undefined, () => undefined);
  return task;
}

function sourceResolver(vaultId: string) {
  const root = useVaultStore.getState().snapshot?.root;
  const paths = root ? treeEntries(root).map(entry => entry.path) : [];
  const reads = new Map<string, Promise<Tree | undefined>>();
  function read(path: string) {
    active(vaultId);
    let result = reads.get(path);
    if (!result) {
      result = vaultService.readText(path).then(snapshot => {
        try { return parseTree(snapshot.content); }
        catch { return undefined; } // A damaged structure is never a restore target.
      }, error => {
        if (error instanceof VaultEntryNotFoundError || error instanceof DOMException && error.name === "NotFoundError") return undefined;
        throw error;
      });
      reads.set(path, result);
    }
    return result;
  }
  return async (entry: NoteEntry) => {
    if (entry.recoveryPath) {
      const recovered = await read(entry.recoveryPath);
      if (recovered?.rootId === entry.id && recovered.notes?.some(note => note.id === entry.note.id)) {
        return { path: entry.recoveryPath, tree: recovered };
      }
    }
    const original = await read(entry.path);
    if (original?.rootId === entry.rootId) return { path: entry.path, tree: original };
    const matches = [];
    for (const path of paths) {
      if (path === entry.path) continue;
      const tree = await read(path);
      if (tree?.rootId === entry.rootId) matches.push({ path, tree });
    }
    return matches.length === 1 ? matches[0] : undefined;
  };
}

function publish(vaultId: string, rows: TrashRow[]) {
  if (vaultService.currentVaultId() === vaultId) useVaultTrash.setState({ vaultId, rows });
}

function notifyTrashChanged(vaultId: string) {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(VAULT_TRASH_CHANNEL);
  channel.postMessage(vaultId);
  channel.close();
}

export function refreshVaultTrash(vaultId: string) {
  return withTrash(vaultId, async ({ entries, write }) => {
    const now = Date.now();
    const resolve = sourceResolver(vaultId);
    const rows: TrashRow[] = [];
    const kept: TrashEntry[] = [];
    let tasks: Task[] | undefined;
    for (const entry of entries) {
      if (entry.trashedAt + NOTE_RETENTION_MS <= now) continue;
      if (entry.kind === "note") {
        const source = await resolve(entry);
        if (source?.tree.notes?.some(note => note.id === entry.note.id)) continue;
        kept.push(entry);
        rows.push({ ...entry, sourceAvailable: Boolean(source) });
        continue;
      }
      if (entry.pending) {
        if (entry.kind === "file") {
          try {
            const { file } = await vaultService.readTrashSource(entry.path);
            if (file.lastModified === entry.lastModified && await encodeFile(file) === entry.bytes) continue;
          } catch (error) {
            if (!(error instanceof VaultEntryNotFoundError) && !(error instanceof DOMException && error.name === "NotFoundError")) throw error;
          }
        } else {
          if (!tasks) {
            const content = await vaultService.taskFile(vaultId).read();
            tasks = content ? readTaskBoard(content).tasks : [];
          }
          if (tasks.some(task => task.id === entry.task.id)) continue;
        }
      }
      const ready = { ...entry, pending: undefined };
      kept.push(ready);
      rows.push({ ...ready, sourceAvailable: true });
    }
    publish(vaultId, rows);
    if (kept.length !== entries.length || entries.some(entry => entry.kind !== "note" && entry.pending)) await write(kept);
  });
}

export async function trashTreeNote(path: string, id: string) {
  const vaultId = vaultService.currentVaultId();
  if (!vaultId) throw new Error("Il Vault non è disponibile.");
  await withTrash(vaultId, async ({ entries, write }) => {
    const store = useTreeStore.getState();
    await store.load(path);
    active(vaultId);
    const tree = useTreeStore.getState().sessions[path]?.data;
    const note = tree?.notes?.find(item => item.id === id);
    if (!tree || !note) throw new Error("La nota non è più disponibile.");
    const entry: NoteEntry = {
      kind: "note", id: crypto.randomUUID(), path, rootId: tree.rootId, treeTitle: tree.title, note,
      category: tree.categories.find(category => category.id === note.categoryId),
      trashedAt: Date.now(),
    };
    const next = entries.filter(item => item.kind !== "note" || item.rootId !== tree.rootId || item.note.id !== id);
    await write([...next, entry]);
    active(vaultId);
    await store.persistNoteChange(path, data => removeTreeNote(data, id), data => {
      if (data.notes?.find(item => item.id === id) !== note) throw new Error("La nota è cambiata. Riprova.");
    });
    const current = useVaultTrash.getState();
    const rows = current.vaultId === vaultId ? current.rows.filter(row =>
      (row.kind !== "note" || row.rootId !== entry.rootId || row.note.id !== entry.note.id) &&
      row.trashedAt + NOTE_RETENTION_MS > Date.now()) : [];
    publish(vaultId, [...rows, { ...entry, sourceAvailable: true }]);
    notifyTrashChanged(vaultId);
    announce(`«${note.title}» spostata nel Cestino.`);
  });
}

function restoreNote(tree: Tree, entry: NoteEntry): Tree {
  if (tree.notes?.some(note => note.id === entry.note.id)) return tree;
  let categories = tree.categories;
  if (entry.category && !categories.some(category => category.id === entry.note.categoryId)) {
    categories = [...categories, { ...entry.category, order: Math.max(0, ...categories.map(category => category.order)) + 1 }];
  }
  const note = categories.some(category => category.id === entry.note.categoryId)
    ? entry.note : { ...entry.note, categoryId: null };
  return { ...tree, categories, notes: [note, ...(tree.notes ?? [])] };
}

async function encodeFile(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(binary);
}

function publishAdded(vaultId: string, entry: TrashEntry) {
  const current = useVaultTrash.getState();
  const rows = current.vaultId === vaultId ? current.rows : [];
  publish(vaultId, [...rows.filter(row => row.id !== entry.id), { ...entry, sourceAvailable: true }]);
  notifyTrashChanged(vaultId);
  announce(`«${trashTitle(entry)}» spostato nel Cestino.`);
}

export function archiveVaultFile(vaultId: string, entry: VaultEntry, assertUnchanged: () => void) {
  if (!isVaultTrashFile(entry)) throw new Error("File protetto dal Cestino.");
  return withTrash(vaultId, async ({ entries, write }) => {
    const { file, openingNote } = await vaultService.readTrashSource(entry.path);
    const item: FileEntry = {
      kind: "file", id: crypto.randomUUID(), path: entry.path, bytes: await encodeFile(file),
      lastModified: file.lastModified, openingNote, trashedAt: Date.now(), pending: true,
    };
    await write([...entries, item]);
    active(vaultId);
    const snapshot = await vaultService.removeTrashSource(entry, file, assertUnchanged);
    // A pending item remains recoverable after interruption as soon as its source is absent.
    const ready = { ...item, pending: undefined };
    await write([...entries, ready]).catch(() => undefined);
    publishAdded(vaultId, ready);
    return snapshot;
  });
}

export function trashTask(vaultId: string, id: string) {
  return withTrash(vaultId, async ({ entries, write }) => {
    const session = taskSession(vaultId);
    if (!await session.flush()) throw new Error("Salva o risolvi il conflitto delle task prima di continuare.");
    const board = session.store.getState().board;
    const task = board?.tasks.find(item => item.id === id);
    if (!board || !task) throw new Error("La task non è più disponibile.");
    const entry: TaskEntry = {
      kind: "task", id: crypto.randomUUID(), task, group: board.groups.find(group => group.id === task.groupId),
      index: board.tasks.indexOf(task), trashedAt: Date.now(), pending: true,
    };
    await write([...entries, entry]);
    active(vaultId);
    await session.persistChange(current => {
      if (current.tasks.find(item => item.id === id) !== task) throw new Error("La task è cambiata. Riprova.");
      return { ...current, tasks: current.tasks.filter(item => item.id !== id) };
    });
    const ready = { ...entry, pending: undefined };
    await write([...entries, ready]).catch(() => undefined);
    publishAdded(vaultId, ready);
  });
}

export function trashExpiredTasks(vaultId: string, now = Date.now()) {
  return withTrash(vaultId, async ({ entries, write }) => {
    const session = taskSession(vaultId);
    if (session.store.getState().status === "loading") await session.load();
    if (!await session.flush()) return 0;
    active(vaultId);
    const board = session.store.getState().board;
    if (!board) return 0;
    const eligible = board.tasks.flatMap((task, index) => completedTaskExpired(task, now) ? [{ task, index }] : []);
    if (!eligible.length) return 0;
    const archived: TaskEntry[] = eligible.map(({ task, index }) => ({
      kind: "task", id: crypto.randomUUID(), task,
      group: board.groups.find(group => group.id === task.groupId),
      index, trashedAt: now, pending: true,
    }));
    const ids = new Set(eligible.map(({ task }) => task.id));
    const previous = entries.filter(entry => entry.kind !== "task" || !entry.pending || !ids.has(entry.task.id));
    await write([...previous, ...archived]);
    active(vaultId);
    await session.persistChange(current => {
      active(vaultId);
      const currentById = new Map(current.tasks.map(task => [task.id, task]));
      if (eligible.some(({ task }) => currentById.get(task.id) !== task)) throw new Error("Le task sono cambiate. Pulizia rinviata.");
      return { ...current, tasks: current.tasks.filter(task => !ids.has(task.id)) };
    });
    const ready = archived.map(entry => ({ ...entry, pending: undefined }));
    await write([...previous, ...ready]).catch(() => undefined);
    const current = useVaultTrash.getState();
    const rows = current.vaultId === vaultId ? current.rows : [];
    publish(vaultId, [...rows, ...ready.map(entry => ({ ...entry, sourceAvailable: true }))]);
    notifyTrashChanged(vaultId);
    announce(ready.length === 1 ? "Una task completata è stata spostata nel Cestino." :
      `${ready.length} task completate sono state spostate nel Cestino.`);
    return ready.length;
  });
}

export function actOnVaultTrash(vaultId: string, id: string, action: "restore" | "recover" | "delete") {
  return withTrash(vaultId, async ({ entries, write }) => {
    const entry = entries.find(item => item.id === id);
    if (!entry || entry.trashedAt + NOTE_RETENTION_MS <= Date.now()) throw new Error("La nota non è più recuperabile.");
    let destination = trashOrigin(entry);
    if (action !== "delete" && entry.kind === "file") {
      const bytes = Uint8Array.from(atob(entry.bytes), char => char.charCodeAt(0));
      const snapshot = await vaultService.restoreTrashFile(entry.path, bytes, entry.openingNote);
      active(vaultId);
      useVaultStore.getState().acceptRestoredSnapshot(snapshot);
    } else if (action !== "delete" && entry.kind === "task") {
      await taskSession(vaultId).persistChange(board => {
        if (board.tasks.some(task => task.id === entry.task.id)) throw new Error("Esiste già una task con lo stesso identificativo.");
        const groups = entry.group && !board.groups.some(group => group.id === entry.group?.id)
          ? [...board.groups, entry.group] : board.groups;
        const tasks = [...board.tasks];
        tasks.splice(entry.index, 0, completedTaskExpired(entry.task) ? withoutTaskCompletionDate(entry.task) : entry.task);
        return { ...board, groups, tasks };
      });
    } else if (action !== "delete" && entry.kind === "note") {
      const source = await sourceResolver(vaultId)(entry);
      active(vaultId);
      if (source) {
        destination = source.path;
        const store = useTreeStore.getState();
        await store.load(source.path);
        active(vaultId);
        const current = useTreeStore.getState().sessions[source.path]?.data;
        if (!current || current.rootId !== source.tree.rootId) throw new Error("La struttura di origine è cambiata.");
        if (!current.notes?.some(note => note.id === entry.note.id)) {
          await store.persistNoteChange(source.path, tree => restoreNote(tree, entry));
        }
      } else {
        if (action !== "recover") throw new Error("La struttura di origine non è disponibile. Riapri il Cestino per ripristinare la nota in una nuova struttura.");
        const folder = useVaultStore.getState().snapshot?.root.find(item => item.name.toLocaleLowerCase() === "strutture")?.name ?? "Strutture";
        const name = `Note recuperate ${entry.id}`;
        const recoveryPath = `${folder}/${name}.tree.json`;
        // Record the destination before creating it so reopening can recognize
        // a restore whose final archive write was interrupted.
        await write(entries.map(item => item.id === id ? { ...item, recoveryPath } : item));
        active(vaultId);
        const tree = newTree(`Note recuperate · ${entry.treeTitle}`, "REC", entry.treeTitle);
        const recovered = { ...tree, rootId: entry.id, nodes: [{ ...tree.nodes[0]!, id: entry.id }] };
        const content = serializeTreeFile(restoreNote(recovered, entry));
        parseTree(content);
        const result = await vaultService.createTree(name, content);
        destination = result.path;
        active(vaultId);
        useVaultStore.setState({ snapshot: result.snapshot });
      }
    }
    await write(entries.filter(item => item.id !== id));
    const current = useVaultTrash.getState();
    if (current.vaultId === vaultId) publish(vaultId, current.rows.filter(row => row.id !== id));
    notifyTrashChanged(vaultId);
    if (action !== "delete") {
      const message = `«${trashTitle(entry)}» ripristinato in ${destination}.`;
      announce(message);
      return message;
    }
  });
}
