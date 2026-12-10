import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Check, Filter, MoreHorizontal, Pencil, Pin, PinOff, Plus, Search, Trash2, X } from "lucide-react";
import { EditorDialog } from "../editor/EditorDialog";
import type { Tree, TreeCategory, TreeNote, TreeNoteFields } from "./model";

type NoteInput = Pick<TreeNoteFields, "title" | "body" | "categoryId">;
type SaveResult = { id: string } | { error: string };
type OpenMenu = { id: string; anchor: HTMLButtonElement };
type NoteDialog = { kind: "new" } | { kind: "edit" | "delete"; note: TreeNote };
const normalize = (value: string) => value.toLocaleLowerCase("it").normalize("NFD").replace(/\p{M}/gu, "");

interface TreeNotesPanelProps {
  id: string;
  tree: Tree;
  onClose: () => void;
  onSave: (id: string | null, fields: NoteInput) => SaveResult;
  onChange: (id: string, patch: Partial<TreeNoteFields>) => string | undefined;
  onDelete: (id: string) => Promise<void>;
}

export function TreeNotesPanel({ id, tree, onClose, onSave, onChange, onDelete }: TreeNotesPanelProps) {
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string>();
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [menu, setMenu] = useState<OpenMenu>();
  const [dialog, setDialog] = useState<NoteDialog>();
  const [error, setError] = useState<string>();
  const [revealedId, setRevealedId] = useState<string>();
  const feed = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const menuId = useId();
  const categories = [...tree.categories].sort((a, b) => a.order - b.order);
  const categoriesById = new Map(categories.map(category => [category.id, category]));
  const filter = categories.some(category => `category:${category.id}` === categoryFilter) || categoryFilter === "none" ? categoryFilter : "";
  const term = normalize(query.trim());
  const notes = tree.notes ?? [];
  const visible = notes.filter(note => {
    const category = note.categoryId === null ? "none" : `category:${note.categoryId}`;
    return (!filter || filter === category) && (!term || normalize(`${note.title}\n${note.body}`).includes(term));
  }).sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const activeNote = visible.find(note => note.id === menu?.id);
  const closeMenu = useCallback((anchor?: HTMLButtonElement) => {
    setMenu(undefined);
    if (anchor) requestAnimationFrame(() => { if (anchor.isConnected) anchor.focus({ preventScroll: true }); });
  }, []);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);

  useLayoutEffect(() => {
    if (!revealedId) return;
    const card = Array.from(feed.current?.children ?? []).find(element => (element as HTMLElement).dataset.noteId === revealedId);
    card?.scrollIntoView?.({ block: "nearest" });
    setRevealedId(undefined);
  }, [revealedId]);

  const save = (fields: NoteInput) => {
    const noteId = dialog?.kind === "edit" ? dialog.note.id : null;
    const result = onSave(noteId, fields);
    if ("error" in result) return result.error;
    setError(undefined);
    if (!noteId) {
      setQuery("");
      setCategoryFilter("");
      setRevealedId(result.id);
    }
    setDialog(undefined);
    return undefined;
  };
  const change = (id: string, patch: Partial<TreeNoteFields>) => {
    setError(onChange(id, patch));
    if (menu) closeMenu(menu.anchor);
  };

  return (
    <aside id={id} className="tree-notes" aria-labelledby={titleId} onKeyDown={event => {
      if (event.key !== "Escape" || dialog) return;
      event.preventDefault();
      event.stopPropagation();
      if (menu) closeMenu(menu.anchor);
      else onClose();
    }}>
      <header className="tree-notes-header">
        <div className="tree-notes-heading">
          <h2 ref={heading} id={titleId} tabIndex={-1}>Note dell’albero</h2>
          <button type="button" className="tree-notes-icon" aria-label="Chiudi note dell’albero" onClick={onClose}><X size={19} /></button>
        </div>
        <button type="button" className="button button-primary tree-notes-add" onClick={() => setDialog({ kind: "new" })}><Plus size={16} />Nuova nota</button>
        <div className="tree-notes-filters">
          <label className="tree-search"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Cerca nota" placeholder="Cerca nota" value={query} onChange={event => { closeMenu(); setQuery(event.target.value); }} /></label>
          <label className="tree-notes-filter">
            <Filter size={15} aria-hidden="true" />
            <select aria-label="Filtra note per categoria" value={filter} onChange={event => { closeMenu(); setCategoryFilter(event.target.value); }}>
              <option value="">Categoria</option>
              <option value="none">Senza categoria</option>
              {categories.map(category => <option key={category.id} value={`category:${category.id}`}>{category.name}</option>)}
            </select>
          </label>
        </div>
      </header>
      {error && <p className="config-error tree-notes-error" role="alert">{error}</p>}
      <div className="tree-notes-feed" ref={feed} tabIndex={0} role="region" aria-label="Elenco note dell’albero">
        {!visible.length && <p className="tree-muted tree-notes-empty" role="status">{term || filter ? "Nessuna nota corrisponde ai filtri." : "Non ci sono ancora note per questo albero."}</p>}
        {visible.map(note => {
          const category = note.categoryId === null ? undefined : categoriesById.get(note.categoryId);
          const open = activeNote?.id === note.id;
          return (
            <article key={note.id} data-note-id={note.id} className="tree-note-card" aria-label={note.title} style={category ? { "--tree-note-color": category.color } as CSSProperties : undefined}>
              <header>
                <h3>{note.title}</h3>
                {note.pinned && <Pin size={15} className="tree-note-pin" role="img" aria-label="Fissata in alto" />}
                <button type="button" className="tree-notes-icon" aria-label={`Azioni per ${note.title}`} title={`Azioni per ${note.title}`} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={event => {
                  if (open) closeMenu();
                  else setMenu({ id: note.id, anchor: event.currentTarget });
                }}><MoreHorizontal size={19} aria-hidden="true" /></button>
              </header>
              {note.body && <p>{note.body}</p>}
            </article>
          );
        })}
      </div>
      {menu && activeNote && <TreeNoteMenu key={activeNote.id} id={menuId} note={activeNote} anchor={menu.anchor} categories={categories}
        onDismiss={closeMenu}
        onPin={() => change(activeNote.id, { pinned: !activeNote.pinned })}
        onCategory={categoryId => change(activeNote.id, { categoryId })}
        onAction={kind => { menu.anchor.focus({ preventScroll: true }); closeMenu(); setDeleteError(undefined); setDialog({ kind, note: activeNote }); }}
      />}
      {dialog && dialog.kind !== "delete" && <TreeNoteEditor note={dialog.kind === "edit" ? dialog.note : undefined} categories={categories} onSave={save} onClose={() => setDialog(undefined)} />}
      {dialog?.kind === "delete" && <EditorDialog title="Sposta nel Cestino" className="tree-dialog" onClose={() => { if (!deleting) setDialog(undefined); }}>
        <div className="tree-dialog-body">
          <p>Spostare «{dialog.note.title}» nel Cestino? Potrai ripristinarla per 7 giorni.</p>
          {deleteError && <p className="config-error" role="alert">{deleteError}</p>}
        </div>
        <footer>
          <button type="button" className="button" disabled={deleting} onClick={() => setDialog(undefined)}>Annulla</button>
          <button type="button" className="button tree-danger" disabled={deleting} onClick={async () => {
            setDeleting(true);
            setDeleteError(undefined);
            try {
              await onDelete(dialog.note.id);
              setDialog(undefined);
              requestAnimationFrame(() => feed.current?.focus());
            } catch (error) {
              setDeleteError(error instanceof Error ? error.message : "Spostamento nel Cestino non riuscito.");
            } finally { setDeleting(false); }
          }}>{deleting ? "Spostamento…" : "Sposta nel Cestino"}</button>
        </footer>
      </EditorDialog>}
    </aside>
  );
}

function TreeNoteEditor({ note, categories, onSave, onClose }: { note?: TreeNote; categories: TreeCategory[]; onSave: (fields: NoteInput) => string | undefined; onClose: () => void }) {
  const [title, setTitle] = useState(note?.title ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const [categoryId, setCategoryId] = useState(note?.categoryId ?? "");
  const [error, setError] = useState<string>();
  const titleField = useRef<HTMLInputElement>(null);
  useEffect(() => { titleField.current?.focus(); }, []);
  const dirty = title !== (note?.title ?? "") || body !== (note?.body ?? "") || categoryId !== (note?.categoryId ?? "");
  const dismiss = () => {
    if (dirty) { setError("Per uscire scegli «Salva nota» o «Annulla»."); return; }
    onClose();
  };
  return <EditorDialog title={note ? "Modifica nota" : "Nuova nota"} className="tree-dialog tree-note-editor" onClose={dismiss}>
    <form onSubmit={event => {
      event.preventDefault();
      if (title.trim()) setError(onSave({ title, body, categoryId: categoryId || null }));
    }}>
      <div className="tree-dialog-body">
        <label>Titolo<input ref={titleField} value={title} onChange={event => setTitle(event.target.value)} required /></label>
        {!note && <label>Categoria<select value={categoryId} onChange={event => setCategoryId(event.target.value)}>
          <option value="">Senza categoria</option>
          {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select></label>}
        <label>Testo<textarea rows={6} value={body} onChange={event => setBody(event.target.value)} /></label>
        {error && <p role="alert" className="config-error">{error}</p>}
      </div>
      <footer>
        <button type="button" className="button" onClick={onClose}>Annulla</button>
        <button type="submit" className="button button-primary" disabled={!title.trim()}>Salva nota</button>
      </footer>
    </form>
  </EditorDialog>;
}

interface NoteMenuProps {
  id: string;
  note: TreeNote;
  anchor: HTMLButtonElement;
  categories: TreeCategory[];
  onDismiss: (anchor?: HTMLButtonElement) => void;
  onPin: () => void;
  onCategory: (id: string | null) => void;
  onAction: (kind: "edit" | "delete") => void;
}

function TreeNoteMenu({ id, note, anchor, categories, onDismiss, onPin, onCategory, onAction }: NoteMenuProps) {
  const popup = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const surface = popup.current;
    if (!surface) return;
    const panel = anchor.closest(".tree-notes");
    const feed = anchor.closest(".tree-notes-feed");
    const place = () => {
      const bounds = anchor.getBoundingClientRect();
      const feedBounds = feed?.getBoundingClientRect();
      if (feedBounds && (bounds.bottom <= feedBounds.top || bounds.top >= feedBounds.bottom)) { onDismiss(); return; }
      const gap = 8;
      const { offsetWidth: width, offsetHeight: height } = surface;
      const panelLeft = panel?.getBoundingClientRect().left ?? bounds.left;
      const side = panelLeft >= width + gap * 2;
      const left = side ? panelLeft - width - gap : bounds.right - width;
      const top = side ? bounds.top : bounds.bottom + gap;
      surface.style.left = `${Math.max(gap, Math.min(left, window.innerWidth - width - gap))}px`;
      surface.style.top = `${Math.max(gap, Math.min(top, window.innerHeight - height - gap))}px`;
    };
    place();
    surface.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(place);
    if (panel) observer?.observe(panel);
    observer?.observe(surface);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { observer?.disconnect(); window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [anchor, onDismiss]);
  useEffect(() => {
    const dismissOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!popup.current?.contains(target) && !anchor.contains(target)) onDismiss();
    };
    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [anchor, onDismiss]);
  const handleKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") event.preventDefault();
      anchor.focus({ preventScroll: true });
      onDismiss();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const items = Array.from(popup.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
      : (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  };
  return createPortal(
    <div id={id} ref={popup} className="tree-note-menu" role="menu" aria-label={`Azioni per ${note.title}`} onKeyDown={handleKeys}>
      <button type="button" role="menuitem" onClick={onPin}>{note.pinned ? <PinOff size={16} /> : <Pin size={16} />}{note.pinned ? "Rimuovi puntina" : "Fissa in alto"}</button>
      <div className="tree-note-menu-categories" role="group" aria-label="Cambia categoria">
        <span aria-hidden="true">Cambia categoria</span>
        {[{ id: null, name: "Senza categoria", color: "var(--text-muted)" }, ...categories].map(category => (
          <button key={category.id ?? ""} type="button" role="menuitemradio" aria-checked={note.categoryId === category.id} onClick={() => onCategory(category.id)}>
            <span className="tree-note-menu-dot" style={{ backgroundColor: category.color }} aria-hidden="true" />
            <span>{category.name}</span>
            {note.categoryId === category.id && <Check size={16} aria-hidden="true" />}
          </button>
        ))}
      </div>
      <div className="tree-note-menu-edit" role="group" aria-label="Gestione nota">
        <button type="button" role="menuitem" onClick={() => onAction("edit")}><Pencil size={15} />Modifica nota</button>
        <button type="button" role="menuitem" className="tree-danger-text" onClick={() => onAction("delete")}><Trash2 size={15} />Sposta nel Cestino</button>
      </div>
    </div>,
    document.body,
  );
}
