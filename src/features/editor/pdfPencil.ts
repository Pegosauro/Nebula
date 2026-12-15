// Coordinates are millimetres. Keep the same pencil marks across repeated prints.
function edge(x: number, y: number, length: number, vertical: boolean, seed: number) {
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const a = random() * 6.28, b = random() * 6.28, c = random() * 6.28;
  const steps = Math.ceil(length / .45);
  const passes: string[] = [];
  // Several translucent, closely spaced passes give the fine graphite texture.
  for (let pass = 0; pass < 5; pass++) {
    let d = "";
    const bias = (random() - .5) * .21;
    const phase = random() * 6.28;
    for (let i = 0; i <= steps; i++) {
      const t = (length + .64) * i / steps - .32;
      const offset = .14 * Math.sin(t / 12 + a) + .075 * Math.sin(t / 4.5 + b)
        + .035 * Math.sin(t / 1.8 + c) + bias + .062 * Math.sin(t / 6 + phase)
        + (random() - .5) * .065;
      const px = x + (vertical ? offset : t), py = y + (vertical ? t : offset);
      d += (i ? "L" : "M") + px.toFixed(2) + " " + py.toFixed(2);
    }
    passes.push(d);
  }
  return passes;
}

// Attach strokes to individual cells so repeated headers travel with their borders.
// Each shared edge is drawn once, including across colspan and rowspan boundaries.
export function drawPencilTables(doc: Document) {
  const font = doc.body.dataset.font;
  if (font !== "Handy" && font !== "MP_Hand") return;
  const ns = "http://www.w3.org/2000/svg";
  const mm = 25.4 / 96;
  let seed = 42;
  for (const table of doc.querySelectorAll<HTMLTableElement>(".pdf-content table")) {
    const bounds = table.getBoundingClientRect();
    const cells = Array.from(table.rows).flatMap(row => Array.from(row.cells))
      .map(cell => ({ cell, rect: cell.getBoundingClientRect() }));
    for (const { cell, rect } of cells) {
      if (!rect.width || !rect.height) continue;
      const w = rect.width * mm, h = rect.height * mm;
      const strokes = [...edge(0, h, w, false, ++seed), ...edge(w, 0, h, true, ++seed)];
      if (rect.left < bounds.left + 1) strokes.push(...edge(0, 0, h, true, ++seed));
      if (rect.top < bounds.top + 1) strokes.push(...edge(0, 0, w, false, ++seed));
      const svg = doc.createElementNS(ns, "svg");
      svg.setAttribute("class", "pdf-pencil");
      svg.setAttribute("aria-hidden", "true");
      svg.setAttribute("viewBox", "0 0 " + w + " " + h);
      svg.setAttribute("preserveAspectRatio", "none");
      for (const pass of strokes) {
        const path = doc.createElementNS(ns, "path");
        path.setAttribute("d", pass);
        svg.append(path);
      }
      cell.append(svg);
    }
  }
}
