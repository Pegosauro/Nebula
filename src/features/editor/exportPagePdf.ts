import { renderMarkdownSafe } from "../../infrastructure/markdown/renderMarkdown";
import { resolveImagePath } from "../../infrastructure/filesystem/vaultImages";
import { vaultService } from "../vault/vaultService";
import { navigationKnowledge } from "../configurator/navigationKnowledge";
import highlightStyles from "../../styles/highlight-colors.css?inline";
import quoteBlockStyles from "../../styles/quote-blocks.css?inline";
import { applyImageWidth } from "../../domain/imageWidth";

import { drawPencilCheckboxes, drawPencilFrames, drawPencilTables } from "./pdfPencil";
import { addPaper, alignPaper, snapBlocks } from "./pdfPaper";
import { pdfSizeChoice, pdfPaperSettings, pdfFontChoice, readNoteProperties } from "../../domain/noteProperties";
import fontFaces from "../../fonts/pdfFonts.css?inline";

export const pdfStyles = `
${fontFaces}
body[data-font="MP_Hand"] { font-family: "MP_Hand", system-ui, sans-serif; font-variant-ligatures: common-ligatures; }
body[data-font="Handy"] { font-family: "Handy", system-ui, sans-serif; }
.pdf-date { position: fixed; top: 9mm; left: 20mm; font: 9pt/1.3 system-ui, sans-serif; color: #606b7b; }
.pdf-paper-sheet { position: fixed; left: 14mm; top: 19mm; width: 182mm; height: 262mm; pointer-events: none; }
@page { size: A4; margin: 0; }
* { box-sizing: border-box; } html { color-scheme: light; }
body { margin: 0; color: #202735; background: white; font: var(--size-0, 4.2mm)/5mm system-ui, sans-serif; overflow-wrap: anywhere; }
.pdf-content {
  position: relative; top: var(--shift-0, 0px); width: 210mm;
  padding: 25mm 20mm 17mm; box-decoration-break: clone; -webkit-box-decoration-break: clone;
}
.pdf-block { display: flow-root; }
.pdf-block > p:has(> img:only-child) { break-inside: avoid; }
p,ul,ol,li { margin-block: 0; }
.pdf-empty-line { display: block; height: 5mm; break-inside: avoid; }
h1,h2,h3,h4,h5,h6 { position: relative; font-weight: 700; line-height: 10mm; break-after: avoid; margin: 0; }
h1 { font-size: var(--size-1, 8.4mm); top: var(--shift-1, 0px); }
h2 { font-size: var(--size-2, 7mm); top: var(--shift-2, 0px); }
h3 { font-size: var(--size-3, 5.6mm); top: var(--shift-3, 0px); }
h4,h5,h6 { font-size: var(--size-4, 4.2mm); top: var(--shift-4, 0px); }
:is(h1,h2,h3,h4,h5,h6):has(+ :not(h1,h2,h3,h4,h5,h6,hr,.pdf-empty-line)) { padding-bottom: 5mm; }
hr { display: none; }
@media print {
  .pdf-content > .pdf-page-break { break-before: page; }
}
p,li { orphans: 3; widows: 3; } img { max-width: 100%; height: auto; max-height: 245mm; object-fit: contain; break-inside: avoid; }
pre { margin: 5mm 0; white-space: pre-wrap; overflow-wrap: anywhere; background: #f2f3f5; padding: 5mm; border: 1px solid #ddd; }
code { font-family: ui-monospace, monospace; font-size: .9em; } blockquote { margin: 5mm 0; border-left: 3px solid #8b5cf6; padding: 5mm; background: #f6f4fb; }
a { color: #49398d; text-decoration: underline; } table { border-collapse: collapse; width: 100%; table-layout: fixed; font-family: inherit; font-size: .82em; line-height: 5mm; margin: 5mm 0; }
th,td { padding: calc(2.5mm - .5px) 2.5mm; border: 1px solid #828d9e; vertical-align: top; overflow-wrap: anywhere; } th { background: #f0f1f4; } thead:not([hidden]) { display: table-header-group; } tr { break-inside: avoid; }
body:is([data-font="MP_Hand"],[data-font="Handy"]) table { border-collapse: separate; border-spacing: 0; }
body:is([data-font="MP_Hand"],[data-font="Handy"]) :is(th,td) { position: relative; border: 0; padding-block: 2.5mm; }
.pdf-pencil { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; z-index: 1; fill: none; stroke: #394150; stroke-opacity: .32; stroke-width: .13; stroke-linecap: round; stroke-linejoin: round; }
input[type=checkbox] { accent-color: #5d478f; } .image-error { color: #a32e2e; } video,audio { display: none; }
body:is([data-font="MP_Hand"],[data-font="Handy"]) ul > li.nebula-task-item::marker { content: ""; }
.pdf-checkbox { display: inline-block; position: relative; width: clamp(2.5mm, 1em, 3.6mm); height: 0; margin-inline: .3mm 1mm; }
body[data-font="Handy"] .pdf-checkbox { width: clamp(2.5mm, .733em, 3.6mm); }
.pdf-checkbox svg { position: absolute; bottom: 0; left: 0; width: 100%; aspect-ratio: 1; overflow: visible; fill: none; stroke: #394150; stroke-width: .24; stroke-opacity: .36; stroke-linecap: round; stroke-linejoin: round; }
.pdf-checkbox .pdf-tick { stroke: #5d478f; stroke-width: .62; stroke-opacity: 1; }
body { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
${highlightStyles}
${quoteBlockStyles}
.pdf-content blockquote.nebula-quote-block:is(.quote-block-quote,.quote-block-tip,.quote-block-warning) { margin: 5mm 0; padding-block: 5mm; border-block-width: 0; --quote-top: 5mm; }
body:is([data-font="MP_Hand"],[data-font="Handy"]) blockquote.nebula-quote-block:is(.quote-block-quote,.quote-block-tip,.quote-block-warning) {
  margin: 10mm 0 0; padding: 5mm 6mm; border: 0; background: none;
  break-inside: avoid;
}
body:is([data-font="MP_Hand"],[data-font="Handy"]) .nebula-quote-block > .quote-block-icon { display: none; }
body:is([data-font="MP_Hand"],[data-font="Handy"]) .quote-block-warning > .quote-block-content { color: #a25b18; font-weight: 700; }
body:is([data-font="MP_Hand"],[data-font="Handy"]) .quote-block-warning > .quote-block-content * { color: inherit; font-weight: inherit; }
body:is([data-font="MP_Hand"],[data-font="Handy"]) .pdf-block:has(> .nebula-quote-block) + p { padding-top: 5mm; }
.pdf-pencil.pdf-frame {
  top: calc(0px - var(--shift-0, 0px)); bottom: auto; height: calc(100% - .6mm);
  stroke: currentColor;
}
.pdf-frame .pdf-symbol { stroke-opacity: 1; }
`;

export function pagePdfContent(content: string): HTMLElement {
  const article=document.createElement("article");
  const body=document.createElement("div");body.className="pdf-content";body.innerHTML=renderMarkdownSafe(content,navigationKnowledge(),{preserveLineSpacing:true});
  for(const table of body.querySelectorAll<HTMLTableElement>("table")) {
    table.style.width="100%";
    const cols=[...table.querySelectorAll<HTMLTableColElement>("col")];
    const sum=cols.reduce((n,c)=>n+(parseFloat(c.style.width)||0),0);
    if(sum)for(const col of cols)col.style.width=`${(parseFloat(col.style.width)||0)/sum*100}%`;
  }
  for(const img of body.querySelectorAll<HTMLImageElement>("img"))img.loading="eager";
  for(const control of body.querySelectorAll<HTMLInputElement>("input"))control.disabled=true;
  article.append(body);return article;
}

/** Group consecutive rules and the adjacent empty rows into one page break. */
export function markPdfPageBreaks(root: Element) {
  let hasContent = false;
  let hasRule = false;
  let firstEmptyRow: Element | undefined;
  for (const child of root.children) {
    if (child.matches("hr")) {
      if (hasContent) hasRule = true;
      continue;
    }
    if (child.matches(".pdf-empty-line")) {
      if (hasContent) firstEmptyRow ??= child;
      continue;
    }
    // Break before the whole gap, not after its rules. Otherwise a 5 mm blank
    // row can flow onto a new sheet just before the forced break, leaving a
    // page with only the date. Keep the rows themselves, now on the next page.
    if (hasRule) (firstEmptyRow ?? child).classList.add("pdf-page-break");
    firstEmptyRow = undefined;
    hasRule = false;
    hasContent = true;
  }
}

/** Uses the local browser PDF printer: no upload, rasterization or editor mutation. */
export async function exportPagePdf(content: string, sourcePath: string): Promise<number> {
  const frame=document.createElement("iframe");frame.title="Esportazione pagina PDF";frame.setAttribute("aria-hidden","true");
  frame.style.cssText="position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;";
  document.body.append(frame);
  const urls:string[]=[];let warnings=0;
  let expiry:ReturnType<typeof setTimeout> | undefined;
  const cleanup=()=>{clearTimeout(expiry);frame.remove();urls.forEach(url=>URL.revokeObjectURL(url));};
  try {
    const doc=frame.contentDocument, win=frame.contentWindow;
    if(!doc || !win)throw new Error("Impossibile aprire l’esportazione PDF.");
    doc.documentElement.lang="it";
    const style=doc.createElement("style");style.textContent=pdfStyles;doc.head.append(style);
    const date = doc.createElement("div");
    date.className = "pdf-date";
    date.textContent = new Date().toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" });
    doc.body.append(date);
    const { values } = readNoteProperties(content);
    addPaper(doc, pdfPaperSettings(values));
    const font = pdfFontChoice(values.pdfFont);
    if (font) {
      doc.body.dataset.font = font;
      const styles = font === "MP_Hand" ? ["normal", "bold", "italic", "italic bold"] : ["normal"];
      const faces = await Promise.all(styles.map(style => doc.fonts.load(`${style} 16px "${font}"`).catch(() => [])));
      if (faces.some(matches => !matches.length)) throw new Error(`Font ${font} non disponibile. Ricarica Nebula o scegli Predefinito.`);
    }
    const article=pagePdfContent(content);doc.body.append(doc.adoptNode(article));
    await Promise.all([...article.querySelectorAll<HTMLElement>("[data-nebula-image]")].map(async placeholder=>{
      try {
        const blob=await vaultService.readImage(resolveImagePath(sourcePath,placeholder.dataset.nebulaImage!));
        const url=URL.createObjectURL(blob);urls.push(url);
        const img=doc.createElement("img");img.alt=placeholder.getAttribute("aria-label") ?? "";applyImageWidth(img, placeholder.dataset.nebulaImageWidth);img.src=url;placeholder.replaceWith(img);
      }catch {warnings++;placeholder.textContent=`Immagine non disponibile: ${placeholder.dataset.nebulaImage}`;placeholder.className="image-error";}
    }));
    await Promise.all([...article.querySelectorAll<HTMLImageElement>("img")].map(img=>new Promise<void>(resolve=>{
      let timer:ReturnType<typeof setTimeout>;
      const finish=(failed=false)=>{clearTimeout(timer);img.onload=null;img.onerror=null;if(failed){warnings++;const label=doc.createElement("span");label.className="image-error";label.textContent=`Immagine non disponibile: ${img.alt || "immagine"}`;img.replaceWith(label);}resolve();};
      timer=setTimeout(()=>finish(true),10000);
      if(img.complete){finish(img.naturalWidth===0);return;}
      img.onload=()=>finish();img.onerror=()=>finish(true);
    })));
    await doc.fonts?.ready;
    alignPaper(doc, pdfSizeChoice(values.pdfSize));
    drawPencilCheckboxes(doc);
    snapBlocks(doc);
    markPdfPageBreaks(article.querySelector(".pdf-content")!);
    drawPencilTables(doc);
    drawPencilFrames(doc);
    const finish=()=>cleanup();
    win.addEventListener("afterprint",finish,{once:true});
    // Retain image URLs while the system dialog is open, including Safari's asynchronous printer.
    expiry=setTimeout(finish,300000);
    win.focus();win.print();
    return warnings;
  }catch(error){cleanup();throw error;}
}
