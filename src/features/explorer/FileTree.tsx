import { isVaultTrashFile } from "../../domain/vaultTrash";
import { configTitle, isConfiguratorPath } from "../configurator/model";
import { isTreePath, treeTitle } from "../trees/model";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Shapes,
  ChevronRight,
  File,
  FileText,
  GitBranch,
  ListTree,
  Link2,
  Folder,
  FolderOpen,
  FolderInput,
  FilePlus2,
  FolderPlus,
  MoreHorizontal,
  Copy,
  Pencil,
  Trash2,
} from "lucide-react";
import { folderOpeningNote, type VaultEntry } from "../../domain/vault";
import { dirname, isPathInside, withoutMarkdownExtension } from "../../domain/path";
import { useWorkspaceStore } from "../workspace/workspaceStore";

import { FolderIconDialog } from "./FolderIconDialog";
import { iconByName, iconColor } from "./folderIcons";
import { useFileTreeDrag } from "./useFileTreeDrag";
import { readExplorerState, saveExplorerState, type ExplorerState } from "./explorerState";

export type FileTreeAction = import("./VaultOperationDialog").VaultOperationRequest | { type: "duplicate"; entry: VaultEntry };

interface FileTreeProps {
  vaultId?: string;
  entries: VaultEntry[];
  vaultRevision: number;
  duplicating?: boolean;
  onAction: (request: FileTreeAction) => void;
  onMove?: (entry: VaultEntry, destination: string) => Promise<string>;
}

// Keep service files available to the Vault adapter and image resolver; only
// their directory is omitted from navigation, including nested attachments.
function visibleEntries(entries: VaultEntry[]) {
  return entries.filter(entry => entry.type !== "directory" || entry.name.toLowerCase() !== "attachments");
}

function EntryIcon({ entry, expanded }: { entry: VaultEntry; expanded: boolean }) {
  if (entry.type === "directory") {
    if (entry.folderIcon) {
      const Custom = iconByName.get(entry.folderIcon.name)?.Icon;
      if (Custom) {
        const Icon = expanded && Custom === Folder ? FolderOpen : Custom;
        return <Icon size={16} color={iconColor(entry.folderIcon.color)} />;
      }
    }
    return expanded ? <FolderOpen size={16} /> : <Folder size={16} />;
  }
  if (isConfiguratorPath(entry.path)) return <GitBranch size={16} />;
  if (isTreePath(entry.path)) return <ListTree size={16} />;
  if (entry.extension === ".md") return <FileText size={16} />;
  return <File size={16} />;
}

interface TreeNodeProps {
  entry: VaultEntry;
  depth: number;
  expanded: Set<string>;
  openedByClick?: string;
  toggle: (path: string) => void;
  menuPath?: string;
  setMenuPath: (path?: string) => void;
  onAction: FileTreeProps["onAction"];
  drag: ReturnType<typeof useFileTreeDrag>;
  duplicating?: boolean;
}

function TreeNode({ entry, depth, expanded, openedByClick, toggle, menuPath, setMenuPath, onAction, duplicating, drag }: TreeNodeProps) {
  const [anchor, setAnchor] = useState<DOMRect>();
  const actions = useRef<HTMLButtonElement>(null);
  const selectedEntry = useWorkspaceStore((state) => state.selectedEntry);
  const openEntry = useWorkspaceStore((state) => state.openEntry);
  const selectEntry = useWorkspaceStore((state) => state.selectEntry);
  const isDirectory = entry.type === "directory";
  const openingNote = folderOpeningNote(entry);
  const children = isDirectory && entry.children ? visibleEntries(entry.children) : undefined;
  const childCount = children?.length ?? 0;
  const isExpanded = isDirectory && expanded.has(entry.path);
  const isSelected = selectedEntry?.path === entry.path;
  const isSource = drag.feedback?.source === entry.path;
  const destination = drag.feedback?.target?.path === entry.path ? drag.feedback.target : undefined;
  const displayName = isConfiguratorPath(entry.path) ? configTitle(entry.name) : isTreePath(entry.path) ? treeTitle(entry.name) : entry.extension === ".md" ? withoutMarkdownExtension(entry.name) : entry.name;

  return (
    <li className="tree-node">
      <div className={`tree-row${isSelected ? " is-selected" : ""}${isSource ? " is-drag-source" : ""}${destination ? destination.allowed ? " is-drop-target" : " is-drop-blocked" : ""}${drag.landed === entry.path ? " is-drop-landed" : ""}`}
        data-tree-destination={isDirectory ? entry.path : undefined} style={{ "--tree-depth": depth } as React.CSSProperties}>
        {openingNote && <button className="tree-chevron tree-folder-toggle" type="button"
          aria-label={`${isExpanded ? "Comprimi" : "Espandi"} ${displayName}`} aria-expanded={isExpanded}
          onClick={() => { selectEntry(entry); toggle(entry.path); }}>
          <ChevronRight size={14} aria-hidden="true" />
        </button>}
        <button
          type="button"
          className="tree-row-main"
          onPointerDown={event => {
            if (event.pointerType !== "touch" && event.button === 0 && event.isPrimary !== false) drag.start(entry, displayName, event.currentTarget, event.nativeEvent);
          }}
          onTouchStart={event => {
            if (event.touches.length === 1) drag.start(entry, displayName, event.currentTarget, event.nativeEvent);
          }}
          onClick={() => {
            if (!isDirectory) {
              openEntry(entry);
              return;
            }
            toggle(entry.path);
            if (openingNote && !isExpanded) openEntry(openingNote);
            else selectEntry(entry);
          }}
          aria-expanded={isDirectory ? isExpanded : undefined}
          aria-description={openingNote && !isExpanded ? `Apre ${withoutMarkdownExtension(openingNote.name)}` : undefined}
        >
          <span className="tree-chevron" aria-hidden="true">
            {isDirectory && !openingNote && <ChevronRight size={14} />}
          </span>
          <span className="tree-icon" aria-hidden="true"><EntryIcon entry={entry} expanded={isExpanded} /></span>
          <span className="tree-name">{displayName}</span>
          {openingNote ? <span className="tree-opening-note" title={`Nota di apertura: ${withoutMarkdownExtension(openingNote.name)}`} aria-hidden="true"><Link2 size={14} /></span>
            : childCount > 0 && <span className="tree-count">{childCount}</span>}
        </button>
        <button
          type="button"
          className="tree-more" ref={actions}
          aria-label={`Azioni per ${displayName}`}
          aria-expanded={menuPath === entry.path}
          onClick={(event) => {
            event.stopPropagation();
            setMenuPath(menuPath === entry.path ? undefined : entry.path);
          }}
        ><MoreHorizontal size={15} /></button>
      </div>
      {menuPath === entry.path ? (
        <div className="tree-menu" role="menu" onClick={(event) => event.stopPropagation()}>
          {isDirectory ? (
            <>
              <button type="button" role="menuitem" onClick={() => { setMenuPath(undefined); onAction({ type: "create-note", parentPath: entry.path }); }}><FilePlus2 size={15} />Nuova nota</button>
              <button type="button" role="menuitem" onClick={() => { setMenuPath(undefined); onAction({ type: "create-folder", parentPath: entry.path }); }}><FolderPlus size={15} />Nuova cartella</button>
              <button type="button" role="menuitem" onClick={() => {
                setAnchor(actions.current?.getBoundingClientRect());
                setMenuPath(undefined);
              }}><Shapes size={15} />Cambia icona…</button>
              <span className="tree-menu-separator" />
            </>
          ) : null}
          <button type="button" role="menuitem" onClick={() => { setMenuPath(undefined); onAction({ type: "rename", entry }); }}><Pencil size={15} />Rinomina</button>
          {!isDirectory && entry.extension === ".md" ? <button type="button" role="menuitem" disabled={duplicating} onClick={() => { setMenuPath(undefined); onAction({ type: "duplicate", entry }); }}><Copy size={15} />Duplica nota</button> : null}
          <button type="button" role="menuitem" onClick={() => { setMenuPath(undefined); onAction({ type: "move", entry }); }}><FolderInput size={15} />Sposta in…</button>
          <button className="is-danger" type="button" role="menuitem" onClick={() => { setMenuPath(undefined); onAction({ type: "delete", entry }); }}><Trash2 size={15} />{isVaultTrashFile(entry) ? "Sposta nel Cestino" : "Elimina"}</button>
        </div>
      ) : null}
      {anchor && <FolderIconDialog entry={entry} anchor={anchor} close={() => {
        setAnchor(undefined);
        actions.current?.focus({ preventScroll: true });
      }} />}
      {isExpanded && children && childCount > 0 && (
        <ul className={drag.feedback?.expandedOnHover === entry.path ? "is-drag-expansion" : openedByClick === entry.path ? "is-click-expansion" : undefined}>
          {children.map((child) => (
            <TreeNode key={child.id} entry={child} depth={depth + 1} expanded={expanded} openedByClick={openedByClick} toggle={toggle} menuPath={menuPath} setMenuPath={setMenuPath} onAction={onAction} duplicating={duplicating} drag={drag} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function FileTree(props: FileTreeProps) {
  return <VaultFileTree key={props.vaultId ?? "current"} {...props} />;
}

function VaultFileTree({ entries, vaultId, onAction, onMove, duplicating }: FileTreeProps) {
  const [initial] = useState<ExplorerState>(() => readExplorerState(vaultId) ?? {
    expanded: entries.filter(entry => entry.type === "directory").map(entry => entry.path), scrollTop: 0,
  });
  const memory = useRef(initial), tree = useRef<HTMLUListElement>(null);
  const [{ expanded, openedByClick }, setExpansion] = useState<{ expanded: Set<string>; openedByClick?: string }>(() => ({
    expanded: new Set(initial.expanded),
  }));
  const [menuPath, setMenuPath] = useState<string>();

  useLayoutEffect(() => {
    const scroller = tree.current?.closest<HTMLElement>(".explorer-scroll");
    if (!scroller) return;
    scroller.scrollTop = memory.current.scrollTop;
    let pending: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      clearTimeout(pending);
      memory.current = { ...memory.current, scrollTop: scroller.scrollTop };
      saveExplorerState(vaultId, memory.current);
    };
    const scroll = () => { clearTimeout(pending); pending = setTimeout(flush, 150); };
    scroller.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("pagehide", flush);
    return () => { flush(); scroller.removeEventListener("scroll", scroll); window.removeEventListener("pagehide", flush); };
  }, [vaultId]);

  useEffect(() => {
    const closeMenu = () => setMenuPath(undefined);
    window.addEventListener("click", closeMenu);
    return () => window.removeEventListener("click", closeMenu);
  }, []);

  const updateExpansion = (next: Set<string>, openedByClick?: string) => {
    memory.current = { ...memory.current, expanded: [...next] };
    saveExplorerState(vaultId, memory.current);
    setExpansion({ expanded: next, openedByClick });
  };
  const toggle = (path: string) => {
    const next = new Set(memory.current.expanded);
    if (next.delete(path)) updateExpansion(next);
    else updateExpansion(next.add(path), path);
  };
  const expand = (path: string) => {
    const next = new Set(memory.current.expanded);
    if (next.has(path)) return;
    next.add(path);
    updateExpansion(next);
  };
  const drag = useFileTreeDrag(tree, entries, expanded, expand, onMove && (async (entry, destination) => {
    setMenuPath(undefined);
    const path = await onMove(entry, destination);
    const next = new Set(memory.current.expanded.map(item => isPathInside(item, entry.path) ? path + item.slice(entry.path.length) : item));
    if (destination) next.add(destination);
    updateExpansion(next);
    return path;
  }));

  return (
    <ul ref={tree} className={`file-tree${drag.feedback ? " is-dragging" : ""}`} aria-label="Contenuto del Vault">
      {visibleEntries(entries).map((entry) => (
        <TreeNode key={entry.id} entry={entry} depth={0} expanded={expanded} openedByClick={openedByClick} toggle={toggle} menuPath={menuPath} setMenuPath={setMenuPath} onAction={onAction} duplicating={duplicating} drag={drag} />
      ))}
      {drag.feedback && dirname(drag.feedback.source) && <li aria-hidden="true" data-tree-destination=""
        className={`tree-root-drop${drag.feedback.target?.path === "" && drag.feedback.target.allowed ? " is-drop-target" : ""}`}>Sposta nella radice</li>}
    </ul>
  );
}
