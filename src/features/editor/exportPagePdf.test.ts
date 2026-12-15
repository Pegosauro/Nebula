import { pdfSizeChoice, pdfPaperSettings, readNoteProperties, updateNoteProperty } from "../../domain/noteProperties";
import { addPaper, pdfHeights } from "./pdfPaper";
import { afterEach, describe, expect, it, vi } from "vitest";
import { exportPagePdf, pagePdfContent, pdfStyles } from "./exportPagePdf";
import { serializeTable } from "./markdownTools";

afterEach(()=>{document.querySelectorAll('iframe[title="Esportazione pagina PDF"]').forEach(f=>f.remove());vi.restoreAllMocks();});
describe("local page PDF export",()=>{
  it("renders the latest Markdown without frontmatter/internal markers or scripts and preserves merged tables",()=>{
    const table=serializeTable([["A","B"],["Uno","Due"]],[],{widths:[200,600],spans:[{row:1,column:0,rows:1,columns:2}]});
    const content=`---\ntags: [private]\n---\n# Titolo\n\n**Ultima modifica**\n\n${table}\n\n<script>alert(1)</script>\n<!-- nebula-quick-note:abc -->`;
    const article=pagePdfContent(content);
    expect([...article.querySelectorAll("h1")].map(heading=>heading.textContent)).toEqual(["Titolo"]);
    expect(article.querySelector("strong")?.textContent).toBe("Ultima modifica");
    expect(article.querySelector("script")).toBeNull();expect(article.textContent).not.toContain("private");
    expect(article.querySelector('td[colspan="2"]')).not.toBeNull();
    expect(article.querySelector("table")?.style.width).toBe("100%");
    expect([...article.querySelectorAll("col")].map(c=>c.style.width)).toEqual(["25%","75%"]);
    expect(article.textContent).not.toContain("nebula-quick-note");
    expect(pdfStyles).toContain("size: A4");
  });
  it("opens the system printer on an isolated document and cleans up after cancellation/printing",async()=>{
    const original=document.title;
    const code=Array.from({length:18},(_,index)=>`Riga ${index+1}`).join("\n");
    const promise=exportPagePdf(`Contenuto corrente\n\n\`\`\`\n${code}\n\`\`\``,"Nome della nota.md");
    const frame=document.querySelector<HTMLIFrameElement>('iframe[title="Esportazione pagina PDF"]')!;
    const win=frame.contentWindow!;
    const print=vi.spyOn(win,"print").mockImplementation(()=>{});vi.spyOn(win,"focus").mockImplementation(()=>{});
    expect(await promise).toBe(0);expect(print).toHaveBeenCalledOnce();
    expect(frame.contentDocument!.body.textContent).toContain("Contenuto corrente");
    expect(frame.contentDocument!.body.textContent).not.toContain("Nome della nota");
    expect(frame.contentDocument!.querySelector("pre code")?.textContent?.trimEnd()).toBe(code);
    expect(frame.contentDocument!.querySelector(".pdf-date")?.textContent).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(frame.contentDocument!.body.dataset.font).toBeUndefined();
    expect(frame.contentDocument!.title).toBe("");expect(document.title).toBe(original);
    win.dispatchEvent(new Event("afterprint"));expect(frame.isConnected).toBe(false);
  });
});

describe("PDF paper", () => {
  it("uses a blank sheet by default and ignores unknown YAML values", () => {
    const doc = document.implementation.createHTMLDocument();
    for (const pdfPaper of ["", "other"]) {
      addPaper(doc, pdfPaperSettings({ pdfPaper, pdfIntensity: "unknown" }));
      expect(doc.querySelector("svg")).toBeNull();
    }
  });
  it.each(["grid", "dots"])("saves %s with the note and draws light vector marks", paper => {
    const original = "---\r\npdfFont: MP_Hand\r\n---\r\nTesto";
    const note = updateNoteProperty(updateNoteProperty(original, "pdfPaper", paper), "pdfIntensity", "light");
    const doc = document.implementation.createHTMLDocument();
    addPaper(doc, pdfPaperSettings(readNoteProperties(note).values));
    const path = doc.querySelector(".pdf-paper-sheet path")!;
    expect(path.getAttribute("stroke")).toBe(paper === "dots" ? "#a9bacd" : "#ccd7e4");
    expect(path.getAttribute("d")!.split("M").length - 1).toBe(paper === "dots" ? 1961 : 90);
    expect(updateNoteProperty(updateNoteProperty(note, "pdfPaper", ""), "pdfIntensity", "")).toBe(original);
  });
});

describe("PDF sizes", () => {
  it("uses the reduced standard headings for existing notes and unrecognized sizes", () => {
    for (const value of ["", "unknown"]) {
      expect(pdfHeights(pdfSizeChoice(value))).toEqual([3, 6, 5, 4, 3]);
    }
  });
  it("changes all five heights together and resets without losing other preferences", () => {
    const source = '---\r\npdfFont: "Handy"\r\npdfPaper: "dots"\r\n---\r\nTesto';
    const heights = (s: string) => pdfHeights(pdfSizeChoice(readNoteProperties(s).values.pdfSize));
    const small = updateNoteProperty(source, "pdfSize", "small");
    const large = updateNoteProperty(small, "pdfSize", "large");
    expect(heights(small)).toEqual([2, 5, 4, 3, 2]);
    expect(heights(large)).toEqual([4, 7, 6, 5, 4]);
    expect(updateNoteProperty(large, "pdfSize", "")).toBe(source);
  });
});
