import { useEffect, useId, useRef, useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { EditorDialog } from "../editor/EditorDialog";
import { actOnVaultTrash, NOTE_RETENTION_MS, trashOrigin, trashTitle, type TrashRow } from "./vaultTrash";
import { captureTrashRow, TrashFragments, trashAnimationMs, type TrashRowSnapshot } from "./TrashFragments";

const dateFormat = new Intl.DateTimeFormat("it-IT", { dateStyle: "medium", timeStyle: "short" });

export function VaultTrashDialog({ vaultId, rows, onClose, onDeletingLast }: {
  vaultId: string;
  rows: TrashRow[];
  onClose: () => void;
  onDeletingLast: (active: boolean) => void;
}) {
  const [confirming, setConfirming] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [departing, setDeparting] = useState<{ index: number; snapshot: TrashRowSnapshot }>();
  const intro = useRef<HTMLParagraphElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const actions = useRef(new Map<string, HTMLButtonElement>());
  const warningId = useId();
  const questionId = useId();

  useEffect(() => {
    if (!departing) return;
    const timer = window.setTimeout(() => {
      setDeparting(undefined);
      onDeletingLast(false);
      intro.current?.focus();
    }, trashAnimationMs);
    return () => window.clearTimeout(timer);
  }, [departing, onDeletingLast]);

  useEffect(() => {
    if (!rows.length && !busy && !departing && !error) onClose();
  }, [rows.length, busy, departing, error, onClose]);

  function dismissConfirmation() {
    const previous = confirming;
    setConfirming(undefined);
    setError(undefined);
    if (previous) requestAnimationFrame(() => actions.current.get(previous)?.focus());
  }

  async function run(row: TrashRow, action: "restore" | "recover" | "delete", target?: HTMLElement | null) {
    const snapshot = target && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? captureTrashRow(target) : undefined;
    if (snapshot && rows.length === 1) onDeletingLast(true);
    setBusy(row.id);
    setError(undefined);
    setNotice(undefined);
    const index = rows.findIndex(item => item.id === row.id);
    try {
      const message = await actOnVaultTrash(vaultId, row.id, action);
      setConfirming(undefined);
      if (snapshot) setDeparting({ index, snapshot });
      else {
        setNotice(message);
        intro.current?.focus();
      }
    } catch (caught) {
      onDeletingLast(false);
      setError(caught instanceof Error ? caught.message : "Operazione non riuscita.");
    } finally { setBusy(undefined); }
  }

  const locked = Boolean(busy || departing);
  const fragments = departing && <TrashFragments key="fragments" snapshot={departing.snapshot} />;
  const renderRow = (row: TrashRow) => {
    const pending = confirming === row.id;
    const type = row.kind === "note" ? "Nota" : row.kind === "task" ? "Task" : row.path.toLowerCase().endsWith(".md") ? "MD" : "JSON";
    return <li className={`tree-trash-row${pending ? " is-confirming" : ""}`} key={row.id}>
      <div className="tree-trash-description">
        <strong id={pending ? questionId : undefined}>{pending
          ? <><Trash2 size={17} aria-hidden="true" /> Eliminare «{trashTitle(row)}»?</>
          : <><span className={`trash-item-kind trash-item-${type.toLowerCase()}`}>{type}</span><span>{trashTitle(row)}</span></>}</strong>
        {pending ? <p id={warningId}>L’elemento non potrà più essere ripristinato.</p>
          : <>
            <p>{trashOrigin(row)} · Fino al {dateFormat.format(row.trashedAt + NOTE_RETENTION_MS)}</p>
            {!row.sourceAvailable && <p>Struttura di origine non disponibile.</p>}
          </>}
      </div>
      <div className="tree-trash-actions">
        {pending ? <>
          <button ref={cancel} type="button" className="button" aria-describedby={`${questionId} ${warningId}`} disabled={locked} onClick={dismissConfirmation}>Annulla</button>
          <button type="button" className="button tree-danger" aria-describedby={`${questionId} ${warningId}`} disabled={locked}
            onClick={event => void run(row, "delete", event.currentTarget.closest("li"))}>Elimina definitivamente</button>
        </> : <>
          <button type="button" className="button button-primary" disabled={locked}
            onClick={() => void run(row, row.sourceAvailable ? "restore" : "recover")}><RotateCcw size={15} aria-hidden="true" />
            {row.sourceAvailable ? "Ripristina" : "Ripristina in una nuova struttura"}
          </button>
          <button type="button" className="button tree-trash-delete" disabled={locked}
            ref={button => { if (button) actions.current.set(row.id, button); else actions.current.delete(row.id); }}
            onClick={() => { setConfirming(row.id); setError(undefined); setNotice(undefined); requestAnimationFrame(() => cancel.current?.focus()); }}>
            <Trash2 size={15} aria-hidden="true" />Elimina definitivamente
          </button>
        </>}
      </div>
    </li>;
  };
  const items = rows.map(renderRow);
  if (departing && fragments) items.splice(departing.index, 0, fragments);

  return <EditorDialog title="Cestino del Vault" titleIcon={<span className="tree-trash-title-icon"><Trash2 size={20} aria-hidden="true" /></span>} wide className="tree-trash-dialog"
    onClose={() => { if (!locked) onClose(); }}
    onEscape={() => { if (!locked) confirming ? dismissConfirmation() : onClose(); }}>
    <div className="tree-trash-body">
      <p ref={intro} tabIndex={-1}>File, note e task di questo Vault. Conservazione di 7 giorni.</p>
      {error && <p className="config-error" role="alert">{error}</p>}
      <span className="rail-trash-sr" role="status">{rows.length === 1 ? "1 elemento nel Cestino" : `${rows.length} elementi nel Cestino`}</span>
      {!items.length && <p>Il Cestino è vuoto.</p>}
      <ul className="tree-trash-list" aria-label="Elementi nel Cestino">{items}</ul>
      {notice && <p className="trash-restore-notice" role="status">{notice}</p>}
      <footer className="tree-trash-footer">
        <p>I file già presenti non vengono sovrascritti.</p>
        <button type="button" className="button" disabled={locked} onClick={onClose}>Chiudi</button>
      </footer>
    </div>
  </EditorDialog>;
}
