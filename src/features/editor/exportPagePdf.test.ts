import { drawPencilCheckboxes, drawPencilFrames, drawPencilTables } from "./pdfPencil";
import { pdfSizeChoice, pdfPaperSettings, readNoteProperties, updateNoteProperty } from "../../domain/noteProperties";
import { addPaper, pdfHeights, snapBlocks } from "./pdfPaper";
import { afterEach, describe, expect, it, vi } from "vitest";
import { exportPagePdf, markPdfPageBreaks, pagePdfContent, pdfStyles } from "./exportPagePdf";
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

describe("PDF pencil borders", () => {
  it.each(["MP_Hand", "Handy", "", "unknown"])("draws shared edges once for %s", font => {
    const doc = document.implementation.createHTMLDocument();
    doc.body.dataset.font = font;
    doc.body.innerHTML = '<div class="pdf-content"><table><tr><th colspan="2">A</th></tr><tr><td>B</td><td>C</td></tr></table></div>';
    const boxes = [[0, 0, 100], [0, 0, 100], [0, 20, 50], [50, 20, 50]] as const;
    doc.querySelectorAll("table,th,td").forEach((el, i) => {
      const [left, top, width] = boxes[i]!;
      vi.spyOn(el, "getBoundingClientRect").mockReturnValue({ left, top, width, height: 20 } as DOMRect);
    });
    drawPencilTables(doc);
    const counts = Array.from(doc.querySelectorAll("th,td"), el => el.querySelectorAll(".pdf-pencil path").length);
    expect(counts).toEqual(font === "MP_Hand" || font === "Handy" ? [20, 15, 10] : [0, 0, 0]);
    expect(doc.body.textContent).toBe("ABC");
  });
});

describe("PDF grid and callouts", () => {
  it("rounds individual header and body rows before measuring the table", () => {
    const doc = document.implementation.createHTMLDocument();
    doc.body.innerHTML = '<div class="pdf-content"><table><thead><tr><th>A</th></tr></thead><tbody><tr><td>B</td></tr></tbody></table><p>C</p></div>';
    const root = doc.querySelector<HTMLElement>(".pdf-content")!;
    Object.defineProperty(root, "offsetWidth", { value: 840 });
    vi.spyOn(root, "getBoundingClientRect").mockReturnValue({ width: 840 } as DOMRect);
    const rows = Array.from(doc.querySelectorAll("tr"));
    rows.forEach((row, i) => {
      vi.spyOn(row, "getBoundingClientRect").mockReturnValue({ height: i ? 53 : 40 } as DOMRect);
    });
    snapBlocks(doc);
    expect(rows.map(row => row.style.height)).toEqual(["10mm", "15mm"]);
    expect(root.querySelector(".pdf-block + p")?.textContent).toBe("C");
  });

  it.each(["MP_Hand", "Handy", ""])("adds three distinct decorative icons only for handwriting (%s)", font => {
    const doc = document.implementation.createHTMLDocument();
    doc.body.dataset.font = font;
    doc.body.innerHTML = '<div class="pdf-content">' + ["quote", "tip", "warning"].map(kind =>
      `<blockquote class="nebula-quote-block quote-block-${kind}"><p>${kind}</p></blockquote>`
    ).join("") + "</div>";
    for (const block of doc.querySelectorAll("blockquote")) {
      vi.spyOn(block, "getBoundingClientRect").mockReturnValue({ width: 640, height: 76 } as DOMRect);
    }
    drawPencilFrames(doc);
    const frames = Array.from(doc.querySelectorAll('.pdf-frame[aria-hidden="true"]'));
    expect(frames).toHaveLength(font ? 3 : 0);
    expect(new Set(frames.map(frame => frame.querySelector(".pdf-symbol")!.getAttribute("d"))).size).toBe(font ? 3 : 0);
    expect(doc.body.textContent).toBe("quotetipwarning");
  });
});

describe("PDF pencil checkboxes", () => {
  it.each(["MP_Hand", "Handy", ""])("preserves task state with %s", font => {
    const doc = document.implementation.createHTMLDocument();
    doc.body.dataset.font = font;
    doc.body.append(doc.adoptNode(pagePdfContent("- [ ] Prima\n- [x] Seconda")));
    drawPencilCheckboxes(doc);
    expect(doc.querySelectorAll('input[type="checkbox"]')).toHaveLength(font ? 0 : 2);
    const boxes = Array.from(doc.querySelectorAll(".pdf-checkbox"));
    expect(boxes.map(box => !!box.querySelector(".pdf-tick"))).toEqual(font ? [false, true] : []);
    expect(doc.body.textContent).toContain("Seconda");
  });
});

describe("PDF source line spacing", () => {
  it("preserves single line breaks and counts blank rows without changing inline formatting", () => {
    const article = pagePdfContent("---\r\npdfFont: Handy\r\n---\r\nPrima\r\n**Seconda**\r\n\r\nTerza\r\n \r\n\r\nQuarta");
    const content = article.querySelector(".pdf-content")!;
    expect(Array.from(content.children, el => el.classList.contains("pdf-empty-line") ? "empty" : el.innerHTML))
      .toEqual(["Prima<br><strong>Seconda</strong>", "empty", "Terza", "empty", "empty", "Quarta"]);
  });

  it("keeps blank rows inside a list and a quote", () => {
    const article = pagePdfContent("- Prima\n  seconda\n\n\n- Terza\n\n> [!TIP]\n> Prima\n>\n> Seconda");
    const items = article.querySelectorAll("li");
    expect(items[0]?.querySelector("br")).not.toBeNull();
    expect(items[0]?.querySelectorAll(".pdf-empty-line")).toHaveLength(2);
    expect(items[1]?.querySelectorAll(".pdf-empty-line")).toHaveLength(0);
    expect(article.querySelectorAll(".quote-block-content .pdf-empty-line")).toHaveLength(1);
    expect(article.querySelector(".quote-block-content")?.textContent).not.toContain("[!TIP]");
  });

  it("keeps the contents of fenced code and tables intact", () => {
    const article = pagePdfContent("```txt\nA\n\nB\n```\n\n| X | Y |\n| --- | --- |\n| A | B |\n\nFine");
    expect(article.querySelector("code")?.textContent?.trimEnd()).toBe("A\n\nB");
    expect(article.querySelectorAll("tbody td")).toHaveLength(2);
    expect(article.querySelectorAll(".pdf-content > .pdf-empty-line")).toHaveLength(2);
    expect(article.querySelectorAll("pre .pdf-empty-line, table .pdf-empty-line")).toHaveLength(0);
  });

  it("does not turn a quick note metadata marker into a visible empty row", () => {
    const article = pagePdfContent("## 16/12/2026 · 13:15\n<!-- nebula-quick-note:abc -->\n\nTesto");
    expect(article.querySelectorAll(".pdf-empty-line")).toHaveLength(1);
    expect(article.textContent).not.toContain("nebula-quick-note");
  });

  it("preserves leading and trailing blank rows, while a single terminal newline adds none", () => {
    expect(pagePdfContent("\n\nA\n\n\n").querySelectorAll(".pdf-empty-line")).toHaveLength(4);
    expect(pagePdfContent("A\n").querySelectorAll(".pdf-empty-line")).toHaveLength(0);
  });
});


describe("PDF page separator runs", () => {
  it.each([1, 2, 3])("uses one break for %s consecutive rules without dropping empty rows", count => {
    const content = pagePdfContent(["Prima", ...Array(count).fill("---"), "Dopo"].join("\n\n")).querySelector(".pdf-content")!;
    markPdfPageBreaks(content);
    expect(content.querySelectorAll("hr")).toHaveLength(count);
    expect(content.querySelectorAll(".pdf-empty-line")).toHaveLength(count + 1);
    expect(content.querySelectorAll(":scope > .pdf-page-break")).toHaveLength(1);
    expect(content.querySelector(".pdf-page-break")?.previousElementSibling?.textContent).toBe("Prima");
    expect(content.querySelector(".pdf-page-break")?.classList.contains("pdf-empty-line")).toBe(true);
  });

  it("keeps independent breaks and ignores leading and trailing separator runs", () => {
    const content = pagePdfContent("***\n\nPrima\n\n---\n\nSeconda\n\n---\n\nTerza\n\n---\n\n").querySelector(".pdf-content")!;
    markPdfPageBreaks(content);
    expect(content.querySelectorAll("hr")).toHaveLength(4);
    expect(content.querySelectorAll(":scope > .pdf-page-break")).toHaveLength(2);
    expect(Array.from(content.querySelectorAll(".pdf-page-break"), el => el.previousElementSibling?.textContent)).toEqual(["Prima", "Seconda"]);
  });

  it("starts the forced break at the first blank row, before any adjacent separator", () => {
    const content = pagePdfContent("Prima\n\n\n---\n\n---\n\nDopo").querySelector(".pdf-content")!;
    markPdfPageBreaks(content);
    expect(content.querySelectorAll(".pdf-empty-line")).toHaveLength(4);
    expect(content.querySelector(".pdf-page-break")).toBe(content.querySelector(".pdf-empty-line"));
    expect(content.querySelectorAll(".pdf-page-break")).toHaveLength(1);
  });

  it("marks ordinary rules without surrounding empty rows and preserves other blank rows", () => {
    const content = pagePdfContent("Prima\n***\nDopo\n\n\nFine").querySelector(".pdf-content")!;
    markPdfPageBreaks(content);
    expect(content.querySelector(".pdf-page-break")?.textContent).toBe("Dopo");
    expect(content.querySelectorAll(".pdf-empty-line")).toHaveLength(2);
  });
});
