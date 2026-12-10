import { create } from "zustand";
import { normalizeRelativePath } from "../../domain/path";
import { VaultEntryNotFoundError } from "../../infrastructure/filesystem/vaultFileOperations";
import { vaultService } from "../vault/vaultService";
import { useVaultStore } from "../vault/vaultStore";
import { treeEntries } from "./entries";
import { isTreePath, newTree, parseTree, removeTreeNote, type Tree, type TreeCategory, type TreeNote } from "./model";
import { serializeTreeFile } from "./serializeTree";
import { useTreeStore } from "./treeStore";

export const TREE_NOTE_TRASH_CHANNEL = "nebula:tree-note-trash";
export const NOTE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
interface TrashEntry {
  id: string;
  path: string;
  rootId: string;
  treeTitle: string;
  note: TreeNote;
  category?: TreeCategory;
  trashedAt: number;
  recoveryPath?: string;
}

export interface TrashRow extends TrashEntry {
  sourceAvailable: boolean;
}

interface TrashState {
  vaultId?: string;
  rows: TrashRow[];
}

export const useTreeNoteTrash = create<TrashState>(() => ({ rows: [] }));

function active(vaultId: string) {
  if (vaultService.currentVaultId() !== vaultId) throw new Error("Il Vault è cambiato.");
}

function readEntries(raw: string | null): TrashEntry[] {
  if (!raw) return [];
  const { version, entries } = JSON.parse(raw);
  if (version !== 1 || !Array.isArray(entries) || !entries.every(entry =>
    entry && typeof entry.id === "string" && typeof entry.path === "string" &&
    isTreePath(entry.path) && normalizeRelativePath(entry.path) === entry.path &&
    (entry.recoveryPath === undefined || typeof entry.recoveryPath === "string" &&
      isTreePath(entry.recoveryPath) && normalizeRelativePath(entry.recoveryPath) === entry.recoveryPath) &&
    typeof entry.rootId === "string" && typeof entry.treeTitle === "string" &&
    Number.isFinite(entry.trashedAt) && typeof entry.note?.id === "string" &&
    typeof entry.note.title === "string" && typeof entry.note.body === "string" &&
    typeof entry.note.pinned === "boolean" &&
    (entry.note.categoryId === null || typeof entry.note.categoryId === "string")
  )) throw new Error("Il file del Cestino non è leggibile.");
  return entries;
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
  return async (entry: TrashEntry) => {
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
  if (vaultService.currentVaultId() === vaultId) useTreeNoteTrash.setState({ vaultId, rows });
}

function notifyTrashChanged(vaultId: string) {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(TREE_NOTE_TRASH_CHANNEL);
  channel.postMessage(vaultId);
  channel.close();
}

export function refreshTreeNoteTrash(vaultId: string) {
  return withTrash(vaultId, async ({ entries, write }) => {
    const now = Date.now();
    const resolve = sourceResolver(vaultId);
    const rows: TrashRow[] = [];
    for (const entry of entries) {
      if (entry.trashedAt + NOTE_RETENTION_MS <= now) continue;
      const source = await resolve(entry);
      // The archive is written before the structure. An interrupted move still
      // has an active note, and an interrupted restore may already have one.
      if (!source?.tree.notes?.some(note => note.id === entry.note.id)) {
        rows.push({ ...entry, sourceAvailable: Boolean(source) });
      }
    }
    publish(vaultId, rows);
    if (rows.length !== entries.length) {
      const kept = new Set(rows.map(row => row.id));
      await write(entries.filter(entry => kept.has(entry.id)));
    }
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
    const entry: TrashEntry = {
      id: crypto.randomUUID(), path, rootId: tree.rootId, treeTitle: tree.title, note,
      category: tree.categories.find(category => category.id === note.categoryId),
      trashedAt: Date.now(),
    };
    const next = entries.filter(item => item.rootId !== tree.rootId || item.note.id !== id);
    await write([...next, entry]);
    active(vaultId);
    await store.persistNoteChange(path, data => removeTreeNote(data, id), data => {
      if (data.notes?.find(item => item.id === id) !== note) throw new Error("La nota è cambiata. Riprova.");
    });
    const current = useTreeNoteTrash.getState();
    const rows = current.vaultId === vaultId ? current.rows.filter(row =>
      (row.rootId !== entry.rootId || row.note.id !== entry.note.id) &&
      row.trashedAt + NOTE_RETENTION_MS > Date.now()) : [];
    publish(vaultId, [...rows, { ...entry, sourceAvailable: true }]);
    notifyTrashChanged(vaultId);
  });
}

function restoreNote(tree: Tree, entry: TrashEntry): Tree {
  if (tree.notes?.some(note => note.id === entry.note.id)) return tree;
  let categories = tree.categories;
  if (entry.category && !categories.some(category => category.id === entry.note.categoryId)) {
    categories = [...categories, { ...entry.category, order: Math.max(0, ...categories.map(category => category.order)) + 1 }];
  }
  const note = categories.some(category => category.id === entry.note.categoryId)
    ? entry.note : { ...entry.note, categoryId: null };
  return { ...tree, categories, notes: [note, ...(tree.notes ?? [])] };
}

export function actOnTrashNote(vaultId: string, id: string, action: "restore" | "recover" | "delete") {
  return withTrash(vaultId, async ({ entries, write }) => {
    const entry = entries.find(item => item.id === id);
    if (!entry || entry.trashedAt + NOTE_RETENTION_MS <= Date.now()) throw new Error("La nota non è più recuperabile.");
    if (action !== "delete") {
      const source = await sourceResolver(vaultId)(entry);
      active(vaultId);
      if (source) {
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
        active(vaultId);
        useVaultStore.setState({ snapshot: result.snapshot });
      }
    }
    await write(entries.filter(item => item.id !== id));
    const current = useTreeNoteTrash.getState();
    if (current.vaultId === vaultId) publish(vaultId, current.rows.filter(row => row.id !== id));
    notifyTrashChanged(vaultId);
  });
}
