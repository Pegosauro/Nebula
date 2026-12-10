import { useLayoutEffect, useRef } from "react";

export const trashAnimationMs = 1000;

export interface TrashRowSnapshot {
  row: HTMLElement;
  width: number;
  height: number;
}

export function captureTrashRow(row: HTMLElement): TrashRowSnapshot {
  const { width, height } = row.getBoundingClientRect();
  const copy = row.cloneNode(true) as HTMLElement;
  copy.querySelectorAll("[id]").forEach(element => element.removeAttribute("id"));
  return { row: copy, width, height };
}

export function TrashFragments({ snapshot }: { snapshot: TrashRowSnapshot }) {
  const container = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    const host = container.current;
    if (!host) return;
    host.inert = true;
    const fragments = document.createDocumentFragment();
    const columns = Math.ceil(snapshot.width / 17);
    const rows = Math.ceil(snapshot.height / 13);
    const width = snapshot.width / columns;
    const height = snapshot.height / rows;

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        const index = y * columns + x;
        const tile = document.createElement("div");
        tile.className = "tree-trash-fragment";
        tile.style.cssText = `left:${x * width}px;top:${y * height}px;width:${width + .2}px;height:${height + .2}px`;
        tile.style.setProperty("--dx", `${18 + (index * 13 % 86) + x * 1.4}px`);
        tile.style.setProperty("--dy", `${(y - rows / 2) * (7 + index % 5) + (index * 19 % 40) - 20}px`);
        tile.style.setProperty("--spin", `${(index * 17 % 92) - 46}deg`);
        tile.style.setProperty("--delay", `${205 * (columns - x - 1) / columns + index * 17 % 93}ms`);
        const clone = snapshot.row.cloneNode(true) as HTMLElement;
        clone.style.cssText = `position:absolute;left:${-x * width}px;top:${-y * height}px;width:${snapshot.width}px;height:${snapshot.height}px;margin:0`;
        tile.append(clone);
        fragments.append(tile);
      }
    }
    host.append(fragments);
    return () => host.replaceChildren();
  }, [snapshot]);
  return <li ref={container} className="tree-trash-fragments" aria-hidden="true" style={{ height: snapshot.height }} />;
}
