import { externalLinkTitle, externalLinkTitleSuffix } from "../../domain/externalLinks";
import { splitTextComments } from "../../domain/textComments";
import { fencedPayload } from "../../domain/codeBlock";
import { calloutTag, quoteBlockGlyph, quoteKind } from "./quoteBlocks";
import { internalNoteMarkerRanges, maskInternalNoteMarkers } from "./internalNoteMarkers";
import { withoutFrontmatter } from "../../domain/noteProperties";
import DOMPurify from "dompurify";
import { Marked, type Token, type Tokens } from "marked";
import { markdownTables } from "../../features/editor/markdownTools";
import { applyTableLayout } from "./renderTableLayout";
import type { KnowledgeIndexData } from "../../domain/knowledge";
import { resolveKnowledgeTarget } from "../../domain/resolveKnowledge";
import { parseWikilinks } from "./parseKnowledge";
import { isPaletteColor } from "../../domain/colorPalette";
import { highlightPattern, splitHighlight } from "../../domain/markdownHighlight";
import { imageWidth } from "../../domain/imageWidth";

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
function renderWikilinks(source: string, knowledge: KnowledgeIndexData): string {
  const documents = knowledge.documents;
  let output = source;
  for (const link of parseWikilinks(source).toReversed()) {
    const candidates = resolveKnowledgeTarget(link.target, documents);
    const status = candidates.length === 1 ? "resolved" : candidates.length > 1 ? "ambiguous" : "unresolved";
    const title = status === "resolved" ? candidates[0] ?? link.target : status === "ambiguous" ? `${candidates.length} possibili destinazioni` : "Nota non ancora creata";
    const anchor = `<a href="#" class="nebula-wikilink is-${status}" data-nebula-target="${escapeHtml(link.target)}" title="${escapeHtml(title)}">${escapeHtml(link.display)}</a>`;
    output = `${output.slice(0, link.start)}${anchor}${output.slice(link.end)}`;
  }
  return output;
}
function preserveQuoteLines(tokens: Token[]): Token[] {
  return tokens.flatMap<Token>(token => {
    // Nested quotes pass through the same renderer. Image descriptions stay inline.
    if (token.type === "blockquote" || token.type === "image") return token;
    if (token.type === "list") {
      const list = token as Tokens.List;
      return { ...list, items: list.items.map(item => ({ ...item, tokens: preserveQuoteLines(item.tokens) })) };
    }
    if ("tokens" in token && token.tokens) return { ...token, tokens: preserveQuoteLines(token.tokens) };
    if (token.type !== "text") return token;
    const leaf = token as Tokens.Text;
    if (leaf.escaped || !leaf.text.includes("\n")) return token;

    // Only Markdown soft breaks remain in plain text tokens. Explicit breaks
    // and the contents of code spans already have their own token types.
    return leaf.text.split("\n").flatMap<Token>((text, index) => {
      const line: Token[] = index ? [{ type: "br", raw: "\n" }] : [];
      if (text) line.push({ ...leaf, text, raw: text });
      return line;
    });
  });
}

type PdfSpace = Tokens.Space & { pdfBlankRows?: number };

function blankRowsToken(rows: number): PdfSpace {
  return { type: "space", raw: "", pdfBlankRows: rows };
}

// Markdown consumes a line ending between blocks. Count only the additional
// physical lines. Work on block tokens so code, tables and inline syntax retain
// their original meaning. Loose list items have their own separator in item.raw.
function preserveBlankRows(tokens: Token[], includeTrailing = true): Token[] {
  const count = (raw: string) => (raw.match(/\n/g) ?? []).length;
  const trailing = (raw: string) => count(raw.match(/(?:\n[ \t]*)+$/)?.[0] ?? "");
  const result: Token[] = [];
  let previous: Token | undefined;
  for (const [index, token] of tokens.entries()) {
    if (token.type === "space") {
      const rows = Math.max(0, count(token.raw) + (previous ? trailing(previous.raw) - 1 : 0));
      if (rows && (includeTrailing || index < tokens.length - 1)) result.push(blankRowsToken(rows));
      continue;
    }
    if (token.type === "blockquote") {
      const quote = token as Tokens.Blockquote;
      quote.tokens = preserveBlankRows(quote.tokens);
    } else if (token.type === "list") {
      const list = token as Tokens.List;
      list.items.forEach((item, i) => {
        item.tokens = preserveBlankRows(item.tokens, false);
        if (i < list.items.length - 1) {
          const rows = Math.max(0, trailing(item.raw) - 1);
          if (rows) item.tokens.push(blankRowsToken(rows));
        }
      });
    }
    // A block tokenizer may consume several line endings without emitting a
    // separate space token (e.g. HTML blocks or link reference definitions).
    const next = tokens[index + 1];
    if (next?.type !== "space" && (next || includeTrailing) &&
        token.type !== "code" && token.type !== "blockquote" && token.type !== "list") {
      const rows = Math.max(0, trailing(token.raw) - 1);
      result.push(token);
      if (rows) result.push(blankRowsToken(rows));
    } else result.push(token);
    previous = token;
  }
  return result;
}

const parser = new Marked({ gfm: true, breaks: false });
parser.use({
  extensions: [{
    name: "highlight", level: "inline",
    start: src => src.indexOf("=="),
    tokenizer(src) {
      const match = highlightPattern.exec(src);
      if (!match) return;
      const { text, color, prefixLength } = splitHighlight(match[1]!);
      return { type: "highlight", raw: match[0], text, color: prefixLength ? color.name : null, tokens: this.lexer.inlineTokens(text) };
    },
    renderer(token) { return `<mark${token.color ? ` data-highlight-color="${token.color}"` : ""}>${this.parser.parseInline(token.tokens!)}</mark>`; },
  }],
  renderer: {
    space(token) {
      return '<div class="pdf-empty-line" aria-hidden="true"></div>\n'.repeat((token as PdfSpace).pdfBlankRows ?? 0);
    },
    code(token) {
      const key = (token as Tokens.Code & { nebulaKey?: string }).nebulaKey;
      if (key === undefined) return false;
      return `<pre data-nebula-code="${key}"><code>${escapeHtml(token.text)}</code></pre>\n`;
    },
    blockquote({ tokens }) {
      return `<blockquote>\n${this.parser.parse(preserveQuoteLines(tokens))}</blockquote>\n`;
    },
    table(token) {
      const key = (token as Tokens.Table & { nebulaKey?: string }).nebulaKey;
      if (key === undefined) return false;
      const row = (cells: Tokens.TableCell[], header: boolean) => `<tr>${cells.map((cell, column) => {
        const tag = header ? "th" : "td", align = token.align[column];
        return `<${tag}${align ? ` align="${align}"` : ""}>${this.parser.parseInline(cell.tokens)}</${tag}>`;
      }).join("")}</tr>`;
      return `<table data-nebula-table="${key}"><thead>${row(token.header, true)}</thead><tbody>${token.rows.map(cells => row(cells, false)).join("")}</tbody></table>\n`;
    },
    checkbox(token) {
      const key = (token as Tokens.Checkbox & { nebulaKey?: string }).nebulaKey;
      return `<input type="checkbox"${key ? ` data-nebula-task="${key}"` : ""} disabled${token.checked ? " checked" : ""}>`;
    },
    image({ href, text, title }) {
      const width = imageWidth(title);
      if (/^https?:\/\//i.test(href)) return `<img src="${escapeHtml(href)}" alt="${escapeHtml(text)}"${width ? ` width="${width}"` : ""} loading="lazy" referrerpolicy="no-referrer">`;
      if (/^[a-z][a-z\d+.-]*:|^\/\//i.test(href)) return `<span class="image-error">Immagine non supportata</span>`;
      return `<span class="local-image" data-nebula-image="${escapeHtml(href)}"${width ? ` data-nebula-image-width="${width}"` : ""} role="img" aria-label="${escapeHtml(text || "Immagine")}">Caricamento immagine…</span>`;
    },
  },
});
export function renderMarkdownSafe(source: string, knowledge?: KnowledgeIndexData, options?: { omitMedia?: boolean; interactiveCode?: boolean; externalLinkAppearance?: boolean; preserveLineSpacing?: boolean }): string {
  source = withoutFrontmatter(splitTextComments(source).body);
  if (options?.preserveLineSpacing) {
    // Capture markers are metadata, even when blank lines are significant.
    for (const { from, to } of internalNoteMarkerRanges(source).toReversed()) {
      source = source.slice(0, from) + source.slice(to);
    }
  } else source = maskInternalNoteMarkers(source);
  const tables = source.includes("<!-- nebula-table:") ? markdownTables(source) : [];
  const input = knowledge ? renderWikilinks(source, knowledge) : source;
  const tokens = parser.lexer(input, options?.preserveLineSpacing ? { ...parser.defaults, breaks: true } : undefined);
  const tablePrefix = `${crypto.randomUUID()}:`;
  let index = 0;
  for (const token of tokens) if (token.type === "table") (token as Tokens.Table & { nebulaKey: string }).nebulaKey = `${tablePrefix}${index++}`;
  let taskIndex = 0;
  const codeBlocks: Array<{ info: string; source: string }> = [];
  parser.walkTokens(tokens, token => {
    if (token.type === "checkbox") (token as Tokens.Checkbox & { nebulaKey: string }).nebulaKey = `${tablePrefix}${taskIndex++}`;
    if (options?.interactiveCode && token.type === "code") {
      const code = token as Tokens.Code & { nebulaKey: string };
      code.nebulaKey = `${tablePrefix}${codeBlocks.length}`;
      codeBlocks.push({ info: code.lang ?? "", source: code.codeBlockStyle === "indented" ? code.text : fencedPayload(code.raw) ?? code.text });
    }
  });
  const rendered = parser.parser(options?.preserveLineSpacing ? preserveBlankRows(tokens) : tokens);
  const safe = DOMPurify.sanitize(rendered, {
    FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "form", "svg", "math", ...(options?.omitMedia ? ["img", "video", "audio", "source"] : [])],
    FORBID_ATTR: ["style", "srcdoc", "srcset", "contenteditable", "data-task-index", "data-text-comment", "data-text-comment-focus", "data-nebula-link-appearance"],
    ADD_ATTR: ["data-nebula-target", "data-nebula-image", "data-nebula-task", "data-nebula-table", "data-nebula-code", "referrerpolicy"],
  });
  const container = document.createElement("div"); container.innerHTML = safe;
  for (const input of container.querySelectorAll<HTMLInputElement>("input[data-nebula-task]")) {
    const key = input.dataset.nebulaTask!;
    if (input.type !== "checkbox" || !key.startsWith(tablePrefix)) { input.removeAttribute("data-nebula-task"); continue; }
    input.dataset.nebulaTask = key.slice(tablePrefix.length);
    input.closest("li")?.classList.add("nebula-task-item");
  }
  for (const table of container.querySelectorAll<HTMLTableElement>("table[data-nebula-table]")) {
    // Raw HTML cannot impersonate the generated Markdown table indexes.
    const key = table.dataset.nebulaTable!;
    if (!key.startsWith(tablePrefix)) { table.removeAttribute("data-nebula-table"); continue; }
    const tableIndex = Number(key.slice(tablePrefix.length)); table.dataset.nebulaTable = String(tableIndex);
    const layout = tables[tableIndex]?.layout;
    if (layout) applyTableLayout(table, layout);
  }
  for (const pre of container.querySelectorAll<HTMLPreElement>("pre[data-nebula-code]")) {
    const key = pre.dataset.nebulaCode!;
    const block = key.startsWith(tablePrefix) ? codeBlocks[Number(key.slice(tablePrefix.length))] : undefined;
    if (block) pre.dataset.nebulaCode = JSON.stringify(block);
    else pre.removeAttribute("data-nebula-code");
  }
  for (const mark of container.querySelectorAll<HTMLElement>("mark[data-highlight-color]")) {
    const color = mark.dataset.highlightColor!;
    if (isPaletteColor(color)) mark.style.setProperty("--highlight-color", color);
  }
  // Raw HTML images get the same safe path handling as Markdown images.
  for (const img of container.querySelectorAll("img")) {
    const src = img.getAttribute("src") ?? "";
    if (!/^https?:\/\//i.test(src)) {
      if (src && !/^[a-z][a-z\d+.-]*:|^\/\//i.test(src)) {
        const placeholder = document.createElement("span"); placeholder.className = "local-image";
        placeholder.dataset.nebulaImage = src; placeholder.setAttribute("role", "img"); placeholder.setAttribute("aria-label", img.alt || "Immagine"); placeholder.textContent = "Caricamento immagine…";
        if (/^[1-9]\d{0,3}$/.test(img.getAttribute("width") ?? "")) placeholder.dataset.nebulaImageWidth = img.getAttribute("width")!;
        img.replaceWith(placeholder);
      } else img.remove();
    } else { img.loading = "lazy"; img.referrerPolicy = "no-referrer"; }
  }
  for (const a of container.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    if (/^https?:|^mailto:/i.test(a.getAttribute("href") ?? "")) { a.target = "_blank"; a.rel = "noopener noreferrer"; }
    if (!/^https?:/i.test(a.getAttribute("href") ?? "") || !a.hasAttribute("title")) continue;
    const { tooltip, appearance } = externalLinkTitle(a.title);
    if (!appearance) continue;
    if (tooltip) a.title = tooltip;
    else a.removeAttribute("title");
    if (options?.externalLinkAppearance) a.dataset.nebulaLinkAppearance = externalLinkTitleSuffix(appearance);
  }
  for (const quote of container.querySelectorAll("blockquote")) {
    const nested = quote.parentElement?.closest("blockquote");
    const p = quote.firstElementChild;
    const first = p?.tagName === "P" && p.firstChild?.nodeType === Node.TEXT_NODE ? p.firstChild : null;
    const match = calloutTag.exec(first?.textContent ?? "");
    const tag = match?.[1]?.toUpperCase();
    const kind = quoteKind(tag);
    if (first && match && tag) {
      const body = first.textContent!.slice(match[0].length).trimStart();
      if (body) first.textContent = body;
      else {
        if (first.nextSibling?.nodeName === "BR") first.nextSibling.remove();
        first.remove();
        if (!p!.textContent?.trim() && p!.children.length === 0) p!.remove();
      }
      if (!nested) quote.classList.add("markdown-callout", `callout-${tag.toLowerCase()}`);
    }
    // Scrittura uses the outer block type for the entire quote.
    if (nested) continue;
    if (kind) {
      quote.classList.add("nebula-quote-block", `quote-block-${kind}`);
      const content = document.createElement("div");
      content.className = "quote-block-content";
      content.append(...quote.childNodes);
      const icon = document.createElement("span");
      icon.className = "quote-block-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.append(quoteBlockGlyph(kind));
      quote.append(icon, content);
    } else if (tag) {
      const labels: Record<string, string> = { NOTE: "Nota", IMPORTANT: "Importante", CAUTION: "Avvertenza" };
      const label = document.createElement("strong");
      label.className = "callout-label";
      label.textContent = labels[tag]!;
      quote.prepend(label);
    }
  }
  return container.innerHTML;
}
