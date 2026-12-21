export type VaultEntryType = "directory" | "file";

export interface FolderIcon { name: string; color: string }

export interface VaultEntry {
  folderIcon?: FolderIcon;
  id: string;
  name: string;
  path: string;
  type: VaultEntryType;
  extension: string;
  size?: number;
  modifiedAt?: number;
  children?: VaultEntry[];
  openingNoteName?: string;
}

export interface VaultStats {
  directories: number;
  files: number;
  notes: number;
  boards: number;
}

export interface VaultSnapshot {
  name: string;
  root: VaultEntry[];
  stats: VaultStats;
  scannedAt: number;
}

export interface VaultScanProgress {
  phase: "scan";
  current: number;
  path: string;
}

export interface RecentVault {
  id: string;
  name: string;
  lastOpenedAt: number;
}

export type VaultPermission = "granted" | "prompt" | "denied";

export const VAULT_BACKUP_HISTORY = ".nebula-backup-history";

export const DEFAULT_IGNORED_DIRECTORIES = new Set([
  ".git",
  ".nebula",
  ".obsidian",
  ".trash",
  "node_modules",
  VAULT_BACKUP_HISTORY,
]);

export function findVaultEntry(entries: VaultEntry[], path: string): VaultEntry | undefined {
  for (const entry of entries) {
    if (entry.path === path) return entry;
    if (entry.children) {
      const nested = findVaultEntry(entry.children, path);
      if (nested) return nested;
    }
  }
  return undefined;
}

export function folderOpeningNote(folder: VaultEntry | undefined): VaultEntry | undefined {
  if (!folder?.openingNoteName) return;
  return folder.children?.find(entry => entry.name === folder.openingNoteName && entry.type === "file" && entry.extension === ".md");
}
