import { extensionOf, normalizeRelativePath } from "./path";
import type { VaultEntry } from "./vault";

export function isVaultTrashPath(path: string): boolean {
  return normalizeRelativePath(path) === path && !path.split("/").some(part => part.startsWith("."))
    && [".md", ".json"].includes(extensionOf(path));
}

export function isVaultTrashFile(entry: VaultEntry): boolean {
  return entry.type === "file" && isVaultTrashPath(entry.path);
}
