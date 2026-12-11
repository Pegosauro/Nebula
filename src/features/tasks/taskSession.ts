import { createStore } from "zustand/vanilla";
import { vaultService } from "../vault/vaultService";
import { emptyBoard, readTaskBoard, remapTaskNotes, trackTaskCompletion, type Task, type TaskBoard, type TaskFilter } from "./taskModel";
import { TaskFileConflict } from "./taskFile";

type BoardState = {
  board?: TaskBoard;
  status: "loading" | "ready" | "saving" | "error" | "conflict";
  error?: string;
};
type TaskFile = ReturnType<typeof vaultService.taskFile>;

export function createTaskSession(file: TaskFile, collapsed: string[] = [], showCompleted = true) {
  const store = createStore<BoardState>(() => ({ status: "loading" }));
  const layout = createStore<{ view: "list" | "matrix"; group: string; filter: TaskFilter; selectedId?: string; collapsed: string[]; showCompleted: boolean }>(() => ({
    view: "list", group: "", filter: "all", collapsed, showCompleted,
  }));
  let saved: string | null = null;
  let reading: Promise<void> | undefined;
  let writing: Promise<void> | undefined;
  let transaction = false;
  const deferredChanges: Array<(board: TaskBoard) => TaskBoard> = [];

  function report(error: unknown) {
    store.setState({ status: error instanceof TaskFileConflict ? "conflict" : "error", error: error instanceof Error ? error.message : "Impossibile accedere alle task." });
  }

  function load(): Promise<void> {
    if (transaction && writing) return writing.then(load);
    if (!reading) {
      store.setState({ status: "loading", error: undefined });
      reading = file.read().then(content => {
        const board = content === null ? emptyBoard : readTaskBoard(content);
        saved = content;
        store.setState({ board, status: "ready" });
      }).catch(report).finally(() => { reading = undefined; });
    }
    return reading;
  }

  function save() {
    if (writing || !store.getState().board) return writing;
    store.setState({ status: "saving", error: undefined });
    writing = (async () => {
      while (true) {
        const board = store.getState().board;
        const content = JSON.stringify(board, null, 2) + "\n";
        if (content !== saved) await file.write(content, saved);
        saved = content;
        if (board === store.getState().board) break;
      }
      store.setState({ status: "ready" });
    })().catch(report).finally(() => { writing = undefined; });
    return writing;
  }

  function change(update: (board: TaskBoard) => TaskBoard) {
    const previous = store.getState().board;
    if (!previous || store.getState().status === "loading") return;
    if (transaction) { deferredChanges.push(update); return; }
    const board = update(previous);
    if (board === previous) return;
    store.setState({ board });
    if (store.getState().status !== "error" && store.getState().status !== "conflict") void save();
  }

  function changeTask(id: string, update: (task: Task) => Task) {
    let changed = false;
    change(board => {
      const task = board.tasks.find(item => item.id === id);
      if (!task) return board;
      const edited = trackTaskCompletion(task, update(task));
      if (edited === task) return board;
      changed = true;
      return { ...board, tasks: board.tasks.map(item => item.id === id ? edited : item) };
    });
    return changed;
  }

  async function flush() {
    await writing;
    const { board, status } = store.getState();
    return !board || (status !== "error" && status !== "conflict");
  }

  async function persistChange(update: (board: TaskBoard) => TaskBoard) {
    await reading;
    if (!await flush()) throw new Error("Salva o risolvi il conflitto delle task prima di continuare.");
    const board = store.getState().board;
    if (!board || transaction) throw new Error("Le task non sono disponibili. Riprova.");
    const next = update(board);
    if (next === board) return;
    const content = JSON.stringify(next, null, 2) + "\n";
    transaction = true;
    store.setState({ status: "saving", error: undefined });
    const pending = (async () => {
      try {
        await file.write(content, saved);
        saved = content;
        store.setState({ board: next, status: "ready" });
      } catch (error) {
        report(error);
        throw error;
      } finally {
        transaction = false;
      }
    })();
    writing = pending.catch(() => undefined);
    try { await pending; } finally {
      writing = undefined;
      const updates = deferredChanges.splice(0);
      if (updates.length) change(current => updates.reduce((value, apply) => apply(value), current));
    }
  }

  return { store, layout, load, save, change, changeTask, flush, persistChange };
}

const sessions = new Map<string, ReturnType<typeof createTaskSession>>();

export async function flushTaskSession(id?: string) {
  return !id || await sessions.get(id)?.flush() !== false;
}

export function reloadTaskSession(id?: string) {
  if (id) void sessions.get(id)?.load();
}

export function taskSession(vaultId: string) {
  let session = sessions.get(vaultId);
  if (!session) {
    const key = `nebula.tasks.collapsed.${vaultId}`;
    const showCompletedKey = `nebula.tasks.showCompleted.${vaultId}`;
    let showCompleted = true;
    let collapsed: string[] = [];
    try {
      showCompleted = localStorage.getItem(showCompletedKey) !== "false";
      const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
      if (Array.isArray(value)) collapsed = value.filter((id): id is string => typeof id === "string");
    } catch { /* Preferences are optional. */ }
    session = createTaskSession(vaultService.taskFile(vaultId), collapsed, showCompleted);
    session.layout.subscribe((state, previous) => {
      try {
        if (state.collapsed !== previous.collapsed) localStorage.setItem(key, JSON.stringify(state.collapsed));
        if (state.showCompleted !== previous.showCompleted) localStorage.setItem(showCompletedKey, String(state.showCompleted));
      } catch { /* Keep the state for this session. */ }
    });
    sessions.set(vaultId, session);
    void session.load();
  }
  return session;
}

export async function updateLinkedTaskPaths(vaultId: string, oldPath: string, newPath: string) {
  const session = taskSession(vaultId);
  if (session.store.getState().status === "loading") await session.load();
  session.change(board => remapTaskNotes(board, oldPath, newPath));
  if (session.store.getState().status === "saving") await session.save();
}
