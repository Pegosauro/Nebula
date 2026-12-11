import { useCallback, useEffect, useRef, useState } from "react";
import {
  Clock3,
  ChevronsLeft,
  ChevronsRight,
  Files,
  GitBranch,
  ListTree,
  ListTodo,
  Search,
  Settings,
  Trash2,
} from "lucide-react";
import { useSettingsStore } from "../settings/settingsStore";
import { IconButton } from "../../components/ui/IconButton";
import { useWorkspaceStore, type ActivitySection } from "../workspace/workspaceStore";

import { useVaultStore } from "../vault/vaultStore";
import { NOTE_RETENTION_MS, VAULT_TRASH_CHANNEL, refreshVaultTrash, trashExpiredTasks, useVaultTrash } from "../trash/vaultTrash";
import { VaultTrashDialog } from "../trash/VaultTrashDialog";

const primaryItems: Array<{
  id: ActivitySection;
  label: string;
  icon: typeof Files;
}> = [
  { id: "files", label: "File", icon: Files },
  { id: "search", label: "Cerca", icon: Search },
  { id: "structures", label: "Strutture", icon: ListTree },
  { id: "configurators", label: "Configuratori", icon: GitBranch },
  { id: "tasks", label: "Task", icon: ListTodo },
  { id: "recent", label: "Recenti", icon: Clock3 },
];

export function ActivityRail() {
  const activity = useWorkspaceStore((state) => state.activity);
  const setActivity = useWorkspaceStore((state) => state.setActivity);
  const expanded = useSettingsStore(state => state.navigationExpanded);
  const setExpanded = useSettingsStore(state => state.setNavigationExpanded);

  const vaultId = useVaultStore(state => state.status === "ready" ? state.activeVaultId : undefined);
  const scannedAt = useVaultStore(state => state.snapshot?.scannedAt);
  const trash = useVaultTrash();
  const rows = trash.vaultId === vaultId ? trash.rows : [];
  const [deletingLast, setDeletingLast] = useState(false);
  const [openVault, setOpenVault] = useState<string>();
  const settingsButton = useRef<HTMLButtonElement | null>(null);
  const trashButton = useRef<HTMLButtonElement | null>(null);
  const trashOpen = Boolean(vaultId && openVault === vaultId);
  const displayedCount = rows.length || (deletingLast && trashOpen ? 1 : 0);
  const nextExpiry = rows.reduce((soonest, row) => Math.min(soonest, row.trashedAt + NOTE_RETENTION_MS), Infinity);
  const closeTrash = useCallback(() => {
    setOpenVault(undefined);
    setDeletingLast(false);
    requestAnimationFrame(() => (trashButton.current ?? settingsButton.current)?.focus());
  }, []);

  useEffect(() => {
    if (!vaultId) return;
    const refresh = () => { void refreshVaultTrash(vaultId).catch(() => undefined); };
    refresh();
    window.addEventListener("focus", refresh);
    const channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel(VAULT_TRASH_CHANNEL);
    channel?.addEventListener("message", event => { if (event.data === vaultId) refresh(); });
    return () => {
      window.removeEventListener("focus", refresh);
      channel?.close();
    };
  }, [vaultId, scannedAt]);

  useEffect(() => {
    if (!vaultId) return;
    let running = false;
    const cleanup = async () => {
      if (running) return;
      running = true;
      try { await trashExpiredTasks(vaultId); }
      catch { /* Leave unsaved or conflicting tasks untouched; retry on focus or next check. */ }
      finally { running = false; }
    };
    void cleanup();
    window.addEventListener("focus", cleanup);
    const timer = window.setInterval(cleanup, 60_000);
    return () => { window.removeEventListener("focus", cleanup); window.clearInterval(timer); };
  }, [vaultId]);

  useEffect(() => {
    if (!vaultId || nextExpiry === Infinity) return;
    const timer = window.setTimeout(() => {
      useVaultTrash.setState(state => state.vaultId === vaultId
        ? { rows: state.rows.filter(row => row.trashedAt + NOTE_RETENTION_MS > Date.now()) }
        : state);
      void refreshVaultTrash(vaultId).catch(() => undefined);
    }, Math.max(0, nextExpiry - Date.now()));
    return () => window.clearTimeout(timer);
  }, [vaultId, nextExpiry]);

  const choose = (section: ActivitySection) => {
    if (section === "tasks") { setActivity(section); return; }
    if (section === activity && section !== "settings") useWorkspaceStore.getState().toggleSidebar();
    else {
      setActivity(section);
      if (section !== "settings" && window.innerWidth <= 900) useWorkspaceStore.getState().setSidebarOpen(true);
    }
  };

  return (
    <nav className="activity-rail" aria-label="Aree di Nebula">
      <div className="rail-primary">
        {primaryItems.map(({ id, label, icon: Icon }) => (
          <IconButton key={id} label={label} active={activity === id} onClick={() => choose(id)}>
            <Icon size={20} strokeWidth={1.8} />
            <span className="rail-label">{label}</span>
          </IconButton>
        ))}
      </div>
      <div className="rail-footer">
      <IconButton className="rail-expand" label={expanded ? "Comprimi navigazione" : "Espandi navigazione"} onClick={() => setExpanded(!expanded)}>
        {expanded ? <ChevronsLeft size={19} /> : <ChevronsRight size={19} />}<span className="rail-label">Comprimi</span>
      </IconButton>
      {displayedCount > 0 && <IconButton label="Cestino" className="rail-trash" aria-describedby="rail-trash-count"
        ref={button => { trashButton.current = button; }} active={trashOpen} onClick={() => setOpenVault(vaultId)}>
        <span className="rail-trash-icon"><Trash2 size={20} strokeWidth={1.8} aria-hidden="true" />
          <span className="rail-trash-badge" aria-hidden="true">{displayedCount}</span>
        </span>
        <span className="rail-label">Cestino</span>
        <span className="rail-trash-badge rail-trash-expanded-badge" aria-hidden="true">{displayedCount}</span>
        <span id="rail-trash-count" className="rail-trash-sr">{displayedCount} {displayedCount === 1 ? "elemento" : "elementi"}</span>
      </IconButton>}
      <IconButton ref={button => { settingsButton.current = button; }} label="Impostazioni" active={activity === "settings"} onClick={() => choose("settings")}>
        <Settings size={20} strokeWidth={1.8} />
        <span className="rail-label">Impostazioni</span>
      </IconButton>
      </div>
      {trashOpen && vaultId && <VaultTrashDialog key={vaultId} vaultId={vaultId} rows={rows} onClose={closeTrash} onDeletingLast={setDeletingLast} />}
    </nav>
  );
}
