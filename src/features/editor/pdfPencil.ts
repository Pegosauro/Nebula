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

const symbols = [
  { kind: "quote", color: "#485e80", path: "M4.6 2.2Q1.3 3.8 1.45 7.5L4.1 7.35 4.35 4.9 2.6 5.15Q3.1 3.9 4.6 2.2Z M9.2 2Q5.55 4.1 5.7 7.45L8.52 7.35 8.66 4.8 6.85 5Q7.5 3.45 9.2 2Z" },
  { kind: "tip", color: "#247658", path: "M3.7 7.15 C3.8 5.7 2.25 5.45 2.4 3.65 C2.68 .58 7.8 .8 7.6 4 Q7.58 5.2 6.4 6.38L6.18 7.06Z M3.9 8L6.12 7.85 M4.34 8.99Q5.1 9.51 5.78 8.91 M5 7L4.15 4.3 5.07 4.86 5.96 4.22 5.27 6.84 M.45 3.5L1.37 3.7 M1.02 .96L1.95 1.8 M4.9 .52L5 -.45 M8.1 1.64L8.89 .75 M8.56 3.8L9.74 3.52" },
  { kind: "warning", color: "#a25b18", path: "M.54 8Q1.89 5 4.58 1.06Q5.03 .34 5.57 1.21L9.7 8.23Q10 8.9 9 8.79L1.11 8.93Q.12 8.97 .54 8Z M5.03 3.42L5.14 5.91 M5.11 7.27L5.13 7.39" },
];

// The text's baseline is shifted onto the grid by alignPaper. Offset the frame
// independently so the last baseline has 4.4 mm plus the pencil variation.
export function drawPencilFrames(doc: Document) {
  const font = doc.body.dataset.font;
  if (font !== "Handy" && font !== "MP_Hand") return;
  const ns = "http://www.w3.org/2000/svg";
  const blocks = Array.from(doc.querySelectorAll(".pdf-content blockquote.nebula-quote-block"));
  const boxes = blocks.map(block => block.getBoundingClientRect());
  let seed = 1200;
  blocks.forEach((block, i) => {
    const symbol = symbols.find(item => block.classList.contains("quote-block-" + item.kind));
    const box = boxes[i]!;
    const w = box.width * 25.4 / 96, h = box.height * 25.4 / 96 - .6;
    if (!symbol || w < 22 || h <= 0) return;
    const frame = doc.createElementNS(ns, "svg");
    frame.setAttribute("class", "pdf-pencil pdf-frame");
    frame.setAttribute("aria-hidden", "true");
    frame.setAttribute("viewBox", "0 0 " + w + " " + h);
    frame.setAttribute("preserveAspectRatio", "none");
    frame.style.color = symbol.color;
    const strokes = [
      ...edge(0, 0, 6, false, ++seed), ...edge(20, 0, w - 20, false, ++seed),
      ...edge(0, 0, h, true, ++seed), ...edge(w, 0, h, true, ++seed),
      ...edge(0, h, w, false, ++seed)
    ];
    for (const pass of strokes) {
      const path = doc.createElementNS(ns, "path");
      path.setAttribute("d", pass);
      frame.append(path);
    }
    for (const offset of ["8 -5", "8.11 -4.92", "7.92 -4.96"]) {
      const icon = doc.createElementNS(ns, "path");
      icon.setAttribute("class", "pdf-symbol");
      icon.setAttribute("transform", "translate(" + offset + ")");
      icon.setAttribute("stroke-width", symbol.kind === "quote" ? ".26" : ".34");
      icon.setAttribute("opacity", ".72");
      if (symbol.kind === "quote") {
        icon.setAttribute("fill", "currentColor");
        icon.setAttribute("fill-opacity", ".29");
      }
      icon.setAttribute("d", symbol.path);
      frame.append(icon);
    }
    block.append(frame);
  });
}

// Replace controls only in the isolated print document, before measuring lists.
export function drawPencilCheckboxes(doc: Document) {
  const font = doc.body.dataset.font;
  if (font !== "Handy" && font !== "MP_Hand") return;
  const ns = "http://www.w3.org/2000/svg";
  let seed = 750;
  for (const input of doc.querySelectorAll<HTMLInputElement>('.pdf-content input[type="checkbox"]')) {
    const box = doc.createElement("span");
    box.className = "pdf-checkbox";
    box.setAttribute("role", "img");
    box.setAttribute("aria-label", input.checked ? "Completata" : "Da completare");
    const svg = doc.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 6 6");
    svg.setAttribute("aria-hidden", "true");
    const strokes = [
      ...edge(0, 0, 6, false, ++seed), ...edge(0, 6, 6, false, ++seed),
      ...edge(0, 0, 6, true, ++seed), ...edge(6, 0, 6, true, ++seed)
    ];
    for (const pass of strokes) {
      const path = doc.createElementNS(ns, "path");
      path.setAttribute("d", pass);
      svg.append(path);
    }
    if (input.checked) {
      const tick = doc.createElementNS(ns, "path");
      tick.setAttribute("class", "pdf-tick");
      tick.setAttribute("d", "M1 2.8 Q1.8 3.5 2.5 4.7 Q4.2 1.8 6.7 -.35 M1.1 2.7 L2.45 4.5 Q4.6 1.2 6.55 -.4");
      svg.append(tick);
    }
    box.append(svg);
    input.replaceWith(box);
  }
}
