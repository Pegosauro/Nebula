import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { EditorDialog } from "../editor/EditorDialog";
import { actOnTrashNote, NOTE_RETENTION_MS, type TrashRow } from "./treeNoteTrash";

const dateFormat = new Intl.DateTimeFormat("it-IT", { dateStyle: "medium", timeStyle: "short" });
const particles = Array.from({ length: 144 }, (_, index) => {
  const column = index % 24;
  const row = Math.floor(index / 24);
  return {
    left: `${2 + column * 4.1}%`,
    top: `${8 + row * 15 + (index * 7 % 9)}%`,
    "--dx": `${(column - 11.5) * (3 + index % 8)}px`,
    "--dy": `${(row - 2.5) * 23 + (index * 17 % 42) - 21}px`,
    "--delay": `${index * 13 % 125}ms`,
    "--ink": ["var(--danger)", "var(--accent)", "var(--text-muted)"][index % 3],
    "--size": `${2 + index % 5}px`,
  } as CSSProperties;
});
const animationMs = 560;

export function TreeNoteTrashDialog({ vaultId, rows, onClose }: {
  vaultId: string;
  rows: TrashRow[];
  onClose: () => void;
}) {
  const [confirming, setConfirming] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [departing, setDeparting] = useState<{ row: TrashRow; index: number }>();
  const intro = useRef<HTMLParagraphElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const actions = useRef(new Map<string, HTMLButtonElement>());
  const warningId = useId();
  const questionId = useId();

  useEffect(() => {
    if (!departing) return;
    const timer = window.setTimeout(() => {
      setDeparting(undefined);
      intro.current?.focus();
    }, animationMs);
    return () => window.clearTimeout(timer);
  }, [departing]);

  useEffect(() => {
    if (!rows.length && !busy && !departing && !error) onClose();
  }, [rows.length, busy, departing, error, onClose]);

  function dismissConfirmation() {
    const previous = confirming;
    setConfirming(undefined);
    setError(undefined);
    if (previous) requestAnimationFrame(() => actions.current.get(previous)?.focus());
  }

  async function run(row: TrashRow, action: "restore" | "recover" | "delete") {
    setBusy(row.id);
    setError(undefined);
    const index = rows.findIndex(item => item.id === row.id);
    try {
      await actOnTrashNote(vaultId, row.id, action);
      setConfirming(undefined);
      if (action === "delete" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        setDeparting({ row, index });
      } else {
        intro.current?.focus();
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "Operazione non riuscita.");
    } finally { setBusy(undefined); }
  }

  const displayed = [...rows];
  if (departing) displayed.splice(departing.index, 0, departing.row);
  const locked = Boolean(busy || departing);

  return <EditorDialog title="Cestino" titleIcon={<span className="tree-trash-title-icon"><Trash2 size={20} aria-hidden="true" /></span>} wide className="tree-trash-dialog"
    onClose={() => { if (!locked) onClose(); }}
    onEscape={() => { if (!locked) confirming ? dismissConfirmation() : onClose(); }}>
    <div className="tree-trash-body">
      <p ref={intro} tabIndex={-1}>Le note delle Strutture restano nel Cestino per 7 giorni.</p>
      {error && <p className="config-error" role="alert">{error}</p>}
      <span className="rail-trash-sr" role="status">{rows.length === 1 ? "1 nota nel Cestino" : `${rows.length} note nel Cestino`}</span>
      {!displayed.length && <p>Il Cestino è vuoto.</p>}
      <ul className="tree-trash-list" aria-label="Note nel Cestino">
        {displayed.map(row => {
          if (row.id === departing?.row.id) return <li className="tree-trash-row is-disintegrating" key={row.id} aria-hidden="true">
            {particles.map((style, index) => <span className="tree-trash-particle" key={index} style={style} />)}
          </li>;
          const pending = confirming === row.id;
          return <li className={`tree-trash-row${pending ? " is-confirming" : ""}`} key={row.id}>
            <div className="tree-trash-description">
              <strong id={pending ? questionId : undefined}>{pending ? <><Trash2 size={17} aria-hidden="true" /> Eliminare «{row.note.title}»?</> : row.note.title}</strong>
              {pending ? <p id={warningId}>La nota non potrà più essere ripristinata.</p> : <>
                <p>{row.treeTitle} · Fino al {dateFormat.format(row.trashedAt + NOTE_RETENTION_MS)}</p>
                {!row.sourceAvailable && <p>Struttura di origine non disponibile. Puoi ripristinare la nota in una nuova struttura.</p>}
              </>}
            </div>
            <div className="tree-trash-actions">
              {pending ? <>
                <button ref={cancel} type="button" className="button" aria-describedby={`${questionId} ${warningId}`} disabled={locked} onClick={dismissConfirmation}>Annulla</button>
                <button type="button" className="button tree-danger" aria-describedby={`${questionId} ${warningId}`} disabled={locked} onClick={() => void run(row, "delete")}>Elimina definitivamente</button>
              </> : <>
                <button type="button" className="button" disabled={locked} onClick={() => void run(row, row.sourceAvailable ? "restore" : "recover")}><RotateCcw size={15} aria-hidden="true" />{row.sourceAvailable ? "Ripristina" : "Ripristina in una nuova struttura"}</button>
                <button type="button" className="button tree-trash-delete" disabled={locked}
                  ref={button => { if (button) actions.current.set(row.id, button); else actions.current.delete(row.id); }}
                  onClick={() => { setConfirming(row.id); setError(undefined); requestAnimationFrame(() => cancel.current?.focus()); }}>
                  <Trash2 size={15} aria-hidden="true" />Elimina definitivamente
                </button>
              </>}
            </div>
          </li>;
        })}
      </ul>
      <footer className="tree-trash-footer">
        <p>Il Cestino riguarda solo le note generiche delle Strutture.</p>
        <button type="button" className="button" disabled={locked} onClick={onClose}>Chiudi</button>
      </footer>
    </div>
  </EditorDialog>;
}
