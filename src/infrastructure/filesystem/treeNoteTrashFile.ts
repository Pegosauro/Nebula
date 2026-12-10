const fileName = "tree-note-trash.json";

export function openTreeNoteTrashFile(root: FileSystemDirectoryHandle) {
  async function read() {
    try {
      const folder = await root.getDirectoryHandle(".nebula");
      return await (await (await folder.getFileHandle(fileName)).getFile()).text();
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotFoundError") return null;
      throw error;
    }
  }

  async function write(content: string, expected: string | null) {
    if (await read() !== expected) throw new Error("Il Cestino è cambiato. Riaprilo e riprova.");
    const folder = await root.getDirectoryHandle(".nebula", { create: true });
    const file = await folder.getFileHandle(fileName, { create: true });
    try {
      const stream = await file.createWritable();
      try {
        await stream.write(content);
        await stream.close();
      } catch (error) {
        await stream.abort(error).catch(() => undefined);
        throw error;
      }
    } catch (error) {
      if (expected === null) await folder.removeEntry(fileName).catch(() => undefined);
      throw error;
    }
  }

  return { read, write };
}
