import type { FolderIcon } from "../../domain/vault";

export const folderIconFile = ".nebula-folder-icon.json";

export async function readFolderIcon(handle: FileSystemFileHandle): Promise<FolderIcon | undefined> {
  const file = await handle.getFile();
  if (file.size > 1024) return;
  const data = JSON.parse(await file.text());
  if (data?.version === 1 && typeof data.name === "string" && /^[A-Za-z0-9]{1,60}$/.test(data.name)
    && typeof data.color === "string" && /^[a-z]{1,20}$/.test(data.color)) {
    return { name: data.name, color: data.color };
  }
}

export async function writeFolderIcon(folder: FileSystemDirectoryHandle, expected?: FolderIcon, icon?: FolderIcon) {
  const existing = await folder.getFileHandle(folderIconFile).catch(error => {
    if (error.name !== "NotFoundError") throw error;
    return undefined;
  });
  const current = existing && await readFolderIcon(existing).catch(() => undefined);
  if ((existing && !current) || current?.name !== expected?.name || current?.color !== expected?.color) {
    throw new Error("Impostazioni dell’icona cambiate o illeggibili. Aggiorna la struttura del Vault.");
  }
  if (!icon) {
    if (existing) await folder.removeEntry(folderIconFile);
    return;
  }
  const handle = existing ?? await folder.getFileHandle(folderIconFile, { create: true });
  try {
    const stream = await handle.createWritable();
    try {
      await stream.write(JSON.stringify({ version: 1, name: icon.name, color: icon.color }) + "\n");
      await stream.close();
    } catch (error) {
      await stream.abort().catch(() => undefined);
      throw error;
    }
  } catch (error) {
    if (!existing) await folder.removeEntry(folderIconFile).catch(() => undefined);
    throw error;
  }
}
