import type { pdfPaperSettings } from "../../domain/noteProperties";

type Paper = ReturnType<typeof pdfPaperSettings>;

// Vector marks are page content, so they also print with background graphics disabled.
export function addPaper(doc: Document, { paper, intensity }: Paper) {
  if (!paper) return;
  const ns = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(ns, "svg");
  svg.setAttribute("class", "pdf-paper-sheet");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("viewBox", "0 0 182 262");
  const path = doc.createElementNS(ns, "path");
  const dots = paper === "dots";
  const colors = dots ? ["#c0ccda", "#a9bacd", "#8d9fb5"] : ["#dce4ec", "#ccd7e4", "#b2c1d2"];
  path.setAttribute("stroke", colors[intensity === "medium" ? 2 : intensity === "light" ? 1 : 0]!);
  path.setAttribute("stroke-width", dots ? "0.38" : "0.105");
  path.setAttribute("fill", "none");
  if (dots) path.setAttribute("stroke-linecap", "round");
  const marks: string[] = [];
  for (let x = 1; x <= 181; x += 5) {
    if (dots) {
      for (let y = 1; y <= 261; y += 5) marks.push(`M${x} ${y}h0.001`);
    } else marks.push(`M${x} 1v260`);
  }
  if (!dots) for (let y = 1; y <= 261; y += 5) marks.push(`M1 ${y}h180`);
  path.setAttribute("d", marks.join(""));
  svg.append(path);
  doc.body.prepend(svg);
}

// Measure H in the actual system font. For the embedded fonts use the outlines
// from the approved A4 sample, including the small overshoot of Handy.
export function pdfHeights(size: "small" | "large" | "") {
  const delta = size === "large" ? 1 : size === "small" ? -1 : 0;
  // Body, H1, H2, H3, H4. Keep the baseline grid independent of glyph height.
  return [3, 6, 5, 4, 3].map(mm => mm + delta);
}

export function alignPaper(doc: Document, sizeChoice: "small" | "large" | "") {
  const win = doc.defaultView;
  if (!win || !doc.body.offsetWidth) return;
  const body = doc.body;
  const family = win.getComputedStyle(body).fontFamily;
  const ctx = doc.createElement("canvas").getContext("2d");
  const measure = (bold: boolean) => {
    if (body.dataset.font === "Handy") return .733;
    if (body.dataset.font === "MP_Hand") return bold ? .998 : 1;
    if (!ctx) return .714;
    ctx.font = (bold ? "bold " : "") + "1000px " + family;
    const m = ctx.measureText("H");
    return (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) / 1000 || .714;
  };
  const regular = measure(false), bold = measure(true);
  const probe = doc.createElement("div");
  probe.style.cssText = "position:absolute;visibility:hidden;top:0;left:0;width:100mm";
  body.append(probe);
  const rows = pdfHeights(sizeChoice).map((height, index) => {
    const row = doc.createElement("div");
    const size = height / (index ? bold : regular) + "mm";
    body.style.setProperty("--size-" + index, size);
    row.style.cssText = "font-size:" + size + ";font-weight:" + (index ? 700 : 400) + ";line-height:" + (index ? 10 : 5) + "mm";
    const marker = doc.createElement("span");
    marker.style.display = "inline-block";
    row.append("H", marker);
    probe.append(row);
    return { row, marker };
  });
  const offsets = rows.map(({ row, marker }) => row.getBoundingClientRect().bottom - marker.getBoundingClientRect().top);
  probe.remove();
  offsets.forEach((v, i) => body.style.setProperty("--shift-" + i, (i ? v - offsets[0]! : v) + "px"));
}

// Reserve whole grid rows for variable-height blocks without scaling their contents.
// Measure in one pass so large notes do not force a layout for every block.
export function snapBlocks(doc: Document) {
  const root = doc.querySelector<HTMLElement>(".pdf-content");
  if (!root?.offsetWidth) return;
  const step = root.getBoundingClientRect().width / 42; // A4 width / 5 mm
  // Printed fragments start a new grid and repeat the header. Each row must
  // occupy whole steps even when a merged cell or an image sets its height.
  const rows = Array.from(root.querySelectorAll("tr"));
  const rowHeights = rows.map(row => row.getBoundingClientRect().height);
  rows.forEach((row, i) => {
    const height = rowHeights[i]!;
    if (height) row.style.height = Math.ceil((height - .05) / step) * 5 + "mm";
  });
  const blocks = Array.from(root.children).filter(el => el.matches("table,pre,blockquote,figure,ul,ol") || el.querySelector("img"));
  const slots = blocks.map(el => {
    const slot = doc.createElement("div");
    slot.className = "pdf-block";
    el.before(slot);
    slot.append(el);
    return slot;
  });
  const heights = slots.map(slot => slot.getBoundingClientRect().height);
  slots.forEach((slot, i) => {
    const height = heights[i]!;
    const extra = Math.ceil((height - .25) / step) * step - height;
    if (extra > 0) slot.style.paddingBottom = extra + "px";
  });
}
