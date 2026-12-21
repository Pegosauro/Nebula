import { useLayoutEffect, useRef, useState } from "react";
import { Check, RotateCcw, Search, X } from "lucide-react";
import { useBackdropDismiss } from "../../components/ui/popupDismissal";
import type { VaultEntry } from "../../domain/vault";
import { useVaultStore } from "../vault/vaultStore";
import { folderColors, folderIcons, iconByName, iconColor } from "./folderIcons";
import "./folderIconDialog.css";

const normalize = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

export function FolderIconDialog({ entry, anchor, close }: { entry: VaultEntry; anchor: DOMRect; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [choice, setChoice] = useState(entry.folderIcon ?? { name: "Folder", color: "gray" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const save = useVaultStore(state => state.setFolderIcon);
  const dismiss = () => { if (!saving) close(); };
  const backdrop = useBackdropDismiss(dialog, dismiss);
  const Preview = (iconByName.get(choice.name) ?? folderIcons[0]).Icon;
  const terms = normalize(query.trim()).split(/\s+/);
  const results = folderIcons.filter(({ name, label }) => terms.every(term => normalize(name + " " + label).includes(term)));

  const tabStop = Math.max(0, results.findIndex(item => item.name === choice.name));

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const place = () => {
      el.style.left = Math.max(8, Math.min(anchor.right + 12, window.innerWidth - el.offsetWidth - 8)) + "px";
      el.style.top = Math.max(8, Math.min(anchor.top - 10, window.innerHeight - el.offsetHeight - 8)) + "px";
    };
    const observer = new ResizeObserver(place);
    observer.observe(el);
    place();
    window.addEventListener("resize", place);
    grid.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
    return () => { observer.disconnect(); window.removeEventListener("resize", place); el.close(); };
  }, [anchor]);

  async function apply() {
    setSaving(true);
    setError("");
    try {
      await save(entry, choice.name === "Folder" && choice.color === "gray" ? undefined : choice);
      close();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Impossibile salvare l’icona.");
      setSaving(false);
    }
  }

  return <dialog ref={dialog} className="folder-picker" aria-label={`Icona di ${entry.name}`} {...backdrop}
    onCancel={event => { event.preventDefault(); dismiss(); }}>
    <fieldset disabled={saving}>
      <div className="fp-heading">
        <Preview size={19} color={iconColor(choice.color)} />
        <strong title={entry.name}>{entry.name}</strong>
        <button aria-label="Chiudi" onClick={dismiss}><X size={16} /></button>
      </div>
      <label className="fp-search"><Search size={16} />
        <input type="search" autoFocus aria-label="Cerca icona" placeholder="Cerca icona…" value={query}
          onChange={event => { setQuery(event.target.value); grid.current!.scrollTop = 0; }} />
      </label>
      <div ref={grid} className="fp-grid" role="group" aria-label="Icone">
        {results.map(({ name, Icon, label }, index) => <button key={name}
          tabIndex={index === tabStop ? 0 : -1}
          onKeyDown={event => {
            const delta = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: -7, ArrowDown: 7 }[event.key];
            if (!delta) return;
            event.preventDefault();
            const next = index + delta;
            if (next >= 0 && next < results.length) {
              setChoice({ ...choice, name: results[next].name });
              (grid.current?.children[next] as HTMLButtonElement)?.focus();
            }
          }} title={label} aria-label={label}
          aria-pressed={choice.name === name} onClick={() => setChoice({ ...choice, name })}><Icon size={19} /></button>)}
        {!results.length && <span role="status">Nessuna icona trovata</span>}
      </div>
      <div className="fp-caption">Colore</div>
      <div className="fp-colors" role="group" aria-label="Colore">
        {folderColors.map(([color, label]) => <button key={color} title={label} aria-label={label}
          aria-pressed={choice.color === color} onClick={() => setChoice({ ...choice, color })}>
          <span style={{ background: iconColor(color) }}>{choice.color === color && <Check size={15} />}</span>
        </button>)}
      </div>
      {error && <div role="alert">{error}</div>}
      <div className="fp-actions">
        <button onClick={() => { setChoice({ name: "Folder", color: "gray" }); setQuery(""); grid.current!.scrollTop = 0; }}>
          <RotateCcw size={14} />Ripristina
        </button>
        <button className="fp-apply" onClick={apply}>{saving ? "Salvataggio…" : "Applica"}</button>
      </div>
    </fieldset>
  </dialog>;
}
