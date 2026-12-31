import { ExternalLinkWidget } from "./externalLinkCard";
import { editorExternalLink, type ExternalLinkMenu } from "./externalLinkEditing";
import { TextButtonWidget } from "./textButtonWidget";
import type { TextButtonMenu } from "./textButtonEditing";
import { isInlineTextBlock, underlineSpans } from "./underlineMarkup";
import { compactCodeBlocks, decorateCodeBlock, expandCodeBeforeDeleting, formulaLayouts } from "./liveCodeBlocks";
import { deleteAroundHiddenSyntax } from "./hiddenSyntaxEditing";
import { navigationKnowledge } from "../configurator/navigationKnowledge";
import { analyzeMarkdown, type MarkdownAnalysis } from "./markdownAnalysis";
import { vaultService } from "../vault/vaultService";
import { resolveImagePath } from "../../infrastructure/filesystem/vaultImages";
import { syntaxTree } from "@codemirror/language";
import { Decoration, EditorView, keymap, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { EditorState, Facet, Prec, StateField, type Range } from "@codemirror/state";
import { resolveKnowledgeTarget } from "../../domain/resolveKnowledge";
import { useKnowledgeStore } from "../knowledge/knowledgeStore";
import { headingEntries, type MarkdownTable } from "./markdownTools";
import { renderMarkdownSafe } from "../../infrastructure/markdown/renderMarkdown";
import { renderedLinkHref } from "./noteLinkTarget";
import { parseWikilinks } from "../../infrastructure/markdown/parseKnowledge";
import { undo, redo, isolateHistory } from "@codemirror/commands";
import { InlineTable } from "./inlineTable";
import { HeadingWidget, headingLevelMenu, type HeadingMarker } from "./headingLevelMenu";
import { findHighlights } from "../../domain/markdownHighlight";
import { calloutTag, quoteKind, type QuoteBlockKind } from "../../infrastructure/markdown/quoteBlocks";
import { applyTextEdit } from "./editorCommands";
import { exitQuotedBlock, quoteBlockAt } from "./quoteBlockEditing";
import { QuoteBlockIcon, quoteBlockMenu } from "./quoteBlockMenu";
import { HighlightIcon, highlightPalette, openHighlightPalette, type HighlightMarker } from "./highlightPalette";
import { animateChecklistToggle } from "../../components/ui/checklistMotion";
import { applyImageWidth } from "../../domain/imageWidth";
import { bindImageEditing, editorImage, removeImageAtSelection } from "./editorImageEditing";

const inlineTables = new WeakMap<HTMLElement, InlineTable>();

// A selection is a reading/formatting gesture, never a request to expose source.
export const revealMarkdownAtCursor = Facet.define<boolean, boolean>({ combine: values => values[0] ?? true });

export function revealsSyntax(state: EditorState, from: number, to: number): boolean {
  return state.facet(revealMarkdownAtCursor) && !state.readOnly && state.selection.ranges.every(range => range.empty) &&
    state.selection.ranges.some(range => range.head >= from && range.head <= to);
}
class LabelWidget extends WidgetType {
  constructor(readonly text: string, readonly className: string) { super(); }
  eq(other: LabelWidget) { return this.text === other.text && this.className === other.className; }
  toDOM() { const span = document.createElement("span"); span.className = this.className; span.textContent = this.text; return span; }
  ignoreEvent() { return false; }
}
class TableWidget extends WidgetType {
  private images: ImageWidget[] = [];
  constructor(readonly table: MarkdownTable, readonly raw: string, readonly edit: (table: MarkdownTable) => void, readonly sourcePath: string, readonly openLink: (target: string) => void, readonly readOnly: boolean) { super(); }
  eq(other: TableWidget) { return this.raw === other.raw && this.table.from === other.table.from && this.edit === other.edit && this.readOnly === other.readOnly; }
  updateDOM(dom: HTMLElement) {
    const inline = inlineTables.get(dom);
    if (!inline || this.readOnly) return false;
    inline.sync(this.table, this.raw); return true;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("div"); wrap.className = "live-table markdown-preview";
    if (this.readOnly) wrap.innerHTML = renderMarkdownSafe(this.raw, navigationKnowledge());
    wrap.addEventListener("click", event => {
      const link = (event.target as HTMLElement).closest<HTMLAnchorElement>("a"); if (!link) return;
      if (link.dataset.nebulaTarget) { event.preventDefault(); this.openLink(link.dataset.nebulaTarget); return; }
      const href = link.getAttribute("href") ?? "";
      if (/^(https?:|mailto:)/i.test(href)) return;
      event.preventDefault();
      try {
        if (/(?:\.md|\.config\.json)(?:#|$)/i.test(href)) this.openLink(resolveImagePath(this.sourcePath, href.split("#")[0]!).replace(/\.md$/i, ""));
        else if (href.startsWith("#")) {
          const name = decodeURIComponent(href.slice(1)).replaceAll("-", " ").toLocaleLowerCase();
          const heading = headingEntries(view.state.doc.toString()).find(item => item.text.toLocaleLowerCase() === name);
          if (heading) { view.dispatch({ selection: { anchor: heading.from }, scrollIntoView: true }); view.focus(); }
        }
      } catch { /* Invalid relative path or anchor. */ }
    });
    const decorate = (host: HTMLElement) => {
      this.images.forEach(image => image.destroy()); this.images = [];
      host.querySelectorAll<HTMLElement>("[data-nebula-image]").forEach(placeholder => {
        const widget = new ImageWidget(this.sourcePath, placeholder.dataset.nebulaImage!, placeholder.getAttribute("aria-label") ?? "", placeholder.dataset.nebulaImageWidth);
        this.images.push(widget); placeholder.replaceWith(widget.toDOM(view));
      });
    };
    if (!this.readOnly) inlineTables.set(wrap, new InlineTable(wrap, this.table, this.raw, {
      change: (table, text, isolate) => { if (!view.state.readOnly) view.dispatch({ changes: { from: table.from, to: table.to, insert: text }, userEvent: "input.table", ...(isolate ? { annotations: isolateHistory.of(isolate) } : {}) }); },
      history: forward => {
        if (view.state.readOnly) return;
        (forward ? redo : undo)(view);
        // History can replace the focused table cell. Return focus to the editor
        // so the next undo/redo keystroke works even without another click.
        view.focus();
      },
      decorate, measure: () => view.requestMeasure(), dispose: () => this.images.forEach(image => image.destroy()),
    }));
    else decorate(wrap);
    return wrap;
  }
  destroy(dom: HTMLElement) { const inline = inlineTables.get(dom); if (inline) { inline.destroy(); inlineTables.delete(dom); } else this.images.forEach(image => image.destroy()); }
  ignoreEvent() { return true; }
}


class TaskWidget extends WidgetType {
  constructor(readonly checked: boolean, readonly from: number, readonly readOnly: boolean) { super(); }
  eq(other: TaskWidget) { return other.checked === this.checked && other.from === this.from && other.readOnly === this.readOnly; }
  updateDOM(dom: HTMLElement, _view: EditorView, previous: TaskWidget) {
    if (!(dom instanceof HTMLInputElement) || previous.from !== this.from || previous.readOnly !== this.readOnly) return false;
    this.updateCheckbox(dom);
    if (!this.readOnly && previous.checked !== this.checked) animateChecklistToggle(dom, this.checked);
    return true;
  }
  toDOM(view: EditorView) {
    const input = document.createElement("input"); input.type = "checkbox"; input.disabled = this.readOnly;
    input.className = "live-task";
    this.updateCheckbox(input);
    input.addEventListener("mousedown", event => event.preventDefault());
    input.addEventListener("change", () => {
      const from = this.from + 1, to = this.from + 2;
      if (view.state.readOnly) { input.checked = view.state.sliceDoc(from, to).toLowerCase() === "x"; return; }
      view.dispatch({ changes: { from, to, insert: input.checked ? "x" : " " }, userEvent: "input" });
    });
    return input;
  }
  private updateCheckbox(input: HTMLInputElement) {
    input.checked = this.checked;
    input.setAttribute("aria-label", this.checked ? "Segna attività da fare" : "Completa attività");
  }
  ignoreEvent() { return true; }
}
class ImageWidget extends WidgetType {
  private resource = { disposed: false, url: undefined as string | undefined };
  constructor(readonly sourcePath: string, readonly reference: string, readonly alt: string, readonly width?: string | number, readonly editable = false) { super(); }
  eq(other: ImageWidget) { return other.reference === this.reference && other.sourcePath === this.sourcePath && other.alt === this.alt && other.width === this.width && other.editable === this.editable; }
  updateDOM(dom: HTMLElement, view: EditorView, previous: ImageWidget) {
    if (previous.sourcePath !== this.sourcePath || previous.reference !== this.reference || previous.alt !== this.alt || previous.editable !== this.editable) return false;
    const image = dom.querySelector("img");
    if (!image) return false;
    this.resource = previous.resource;
    if (this.width === undefined) image.removeAttribute("width"); else applyImageWidth(image, this.width);
    view.requestMeasure();
    return true;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("span"); wrap.className = "live-image";
    wrap.dataset.imageReference = this.reference;
    const image = document.createElement("img"); image.alt = this.alt; image.referrerPolicy = "no-referrer";
    applyImageWidth(image, this.width);
    const resource = this.resource;
    image.addEventListener("load", () => { if (!resource.disposed) view.requestMeasure(); });
    image.addEventListener("error", () => { wrap.textContent = `Immagine non disponibile: ${this.alt || this.reference}`; });
    if (/^https?:\/\//i.test(this.reference)) image.src = this.reference;
    else void (async () => {
      try {
        const blob = await vaultService.readImage(resolveImagePath(this.sourcePath, this.reference));
        if (resource.disposed) return;
        resource.url = URL.createObjectURL(blob); image.src = resource.url;
      } catch { if (!resource.disposed) wrap.textContent = `Immagine non disponibile: ${this.alt || this.reference}`; }
    })();
    wrap.append(image);
    if (this.editable) bindImageEditing(view, wrap, image);
    return wrap;
  }
  destroy() { this.resource.disposed = true; if (this.resource.url) URL.revokeObjectURL(this.resource.url); }
  ignoreEvent() { return this.editable; }
}
class BulletWidget extends WidgetType {
  toDOM() { const span = document.createElement("span"); span.className = "live-bullet"; span.textContent = "•"; return span; }
  ignoreEvent() { return false; }
}

function decorateQuoteBlock(
  view: EditorView,
  block: { from: number; to: number; kind: QuoteBlockKind },
  tagLength: number,
  decorations: Range<Decoration>[],
  quoteMarks: Set<number>,
  hide: (from: number, to: number) => void,
) {
  const { doc, readOnly } = view.state;
  const first = doc.lineAt(block.from);
  const last = doc.lineAt(block.to);
  const prefix = /^>[ \t]?/.exec(doc.sliceString(block.from, first.to))?.[0] ?? "";
  const markerEnd = block.from + prefix.length + tagLength;
  const hideHeader = tagLength > 0 && first.number < last.number && !doc.sliceString(markerEnd, first.to).trim();
  const firstBody = first.number + Number(hideHeader);

  if (hideHeader) {
    decorations.push(Decoration.line({ class: "live-quote-meta" }).range(first.from));
    quoteMarks.add(block.from);
    hide(block.from, first.to);
  }
  for (let number = firstBody; number <= last.number; number++) {
    const line = doc.line(number);
    const start = number === first.number ? block.from : line.from;
    const leading = /^[ \t]*>[ \t]?/.exec(doc.sliceString(start, line.to))?.[0] ?? "";
    let anchor = start + leading.length;
    if (number === first.number && tagLength) {
      anchor = markerEnd;
      if (/^[ \t]/.test(doc.sliceString(anchor, line.to))) anchor++;
    }
    if (leading) {
      quoteMarks.add(start + leading.indexOf(">"));
      hide(start, anchor);
    }
    const isFirst = number === firstBody;
    const isLast = number === last.number;
    decorations.push(Decoration.line({
      class: `live-quote-block quote-block-${block.kind}${isFirst ? " live-block-start" : ""}${isLast ? " live-block-end" : ""}`,
    }).range(line.from));
    if (isFirst) {
      const menu = view.state.field(quoteBlockMenu);
      const widget = new QuoteBlockIcon({ ...block, anchor }, menu?.from === block.from, readOnly);
      decorations.push(Decoration.widget({ widget, side: -1 }).range(anchor));
    }
  }
}

function liveLinkAttributes(href: string) {
  return { "data-live-href": href, title: "Clic per aprire · Alt+clic per modificare" };
}

function build(view: EditorView, sourcePath: string, analysis: MarkdownAnalysis, onExternalLink: (target: ExternalLinkMenu) => void): DecorationSet {
  const decorations: Range<Decoration>[] = [];
  const metadataEnd = analysis.metadata?.end ?? 0;
  const markers = analysis.markers;
  const hiddenMarker = (from: number, to = from) => markers.some(marker => from >= marker.from && to < marker.to);
  const active = (from: number, to: number) => revealsSyntax(view.state, from, to);
  const selection = view.state.selection.main;
  const cursorLine = view.hasFocus && !view.state.readOnly ? view.state.doc.lineAt(selection.head) : null;
  const headingMenu = view.state.field(headingLevelMenu);
  const focusedHeading = view.dom.querySelector(".live-heading-icon:focus");
  const palette = view.state.field(highlightPalette);
  const quoteMarks = new Set<number>();
  const visitedQuotes = new Set<number>();
  const visitedCode = new Set<number>();
  const visitedTextBlocks = new Set<number>();
  const hide = (from: number, to: number, owner?: { from: number; to: number }) => { if (to > from) decorations.push(Decoration.replace({ nebulaSyntax: true, nebulaOwner: owner && { from: owner.from, to: owner.to } }).range(from, to)); };
  const addMark = (from: number, to: number, className: string, attributes?: Record<string, string>) => { if (to > from) decorations.push(Decoration.mark({ class: className, attributes }).range(from, to)); };
  const tree = syntaxTree(view.state);
  const documents = navigationKnowledge().documents;
  const inCode = (at: number) => {
    for (let node = tree.resolveInner(at, 1); node; node = node.parent!) if (/Code|Table/.test(node.name)) return true;
    return false;
  };
  for (const { from, to } of view.visibleRanges) {
    tree.iterate({ from, to, enter(node) {
      if (node.to <= metadataEnd || hiddenMarker(node.from, node.to)) return false;
      const name = node.name, parent = node.node.parent;
      if (name === "Table") return false;
      const heading = /^(?:ATX|Setext)Heading([1-6])$/.exec(name);
      if (heading) decorations.push(Decoration.line({ class: `live-heading live-h${heading[1]}`, attributes: { "data-heading-from": String(node.from) } }).range(view.state.doc.lineAt(node.from).from));
      if (name === "FencedCode" || name === "CodeBlock") {
        if (!visitedCode.has(node.from)) {
          visitedCode.add(node.from);
          decorateCodeBlock(view, node.node, decorations, active, hide);
        }
        return false;
      }
      if (isInlineTextBlock(name) && !visitedTextBlocks.has(node.from)) {
        visitedTextBlocks.add(node.from);
        for (const span of underlineSpans(tree, (start, end) => view.state.sliceDoc(start, end), node.from, node.to)) {
          addMark(span.contentFrom, span.contentTo, "live-underline");
          if (!active(span.from, span.to)) {
            hide(span.from, span.contentFrom, span);
            hide(span.contentTo, span.to, span);
          }
        }
      }
      if (name === "StrongEmphasis") addMark(node.from, node.to, "live-strong");
      if (name === "Emphasis") addMark(node.from, node.to, "live-emphasis");
      if (name === "Strikethrough") addMark(node.from, node.to, "live-strike");
      if (name === "InlineCode") addMark(node.from, node.to, "live-code");
      if (name === "Blockquote") {
        let outer = parent;
        while (outer && outer.name !== "Blockquote") outer = outer.parent;
        if (!outer && !visitedQuotes.has(node.from)) {
          visitedQuotes.add(node.from);
          const first = view.state.sliceDoc(node.from, view.state.doc.lineAt(node.from).to);
          const callout = calloutTag.exec(first.replace(/^>[ \t]?/, ""));
          const tag = callout?.[1]?.toUpperCase();
          const kind = quoteKind(tag);
          if (kind) {
            decorateQuoteBlock(view, { from: node.from, to: node.to, kind }, callout?.[0].length ?? 0, decorations, quoteMarks, hide);
          } else if (callout && tag) {
            for (let line = view.state.doc.lineAt(node.from); ; line = view.state.doc.lineAt(line.to + 1)) {
              decorations.push(Decoration.line({
                class: `live-callout live-callout-${tag.toLowerCase()}${line.from <= node.from ? " live-block-start" : ""}${line.to >= node.to ? " live-block-end" : ""}`,
              }).range(line.from));
              if (line.to >= node.to) break;
            }
            const start = node.from + first.indexOf("[!");
            const end = start + callout[0].length;
            const labels: Record<string, string> = { NOTE: "Nota", IMPORTANT: "Importante", CAUTION: "Avvertenza" };
            if (!active(start, end)) decorations.push(Decoration.replace({ widget: new LabelWidget(labels[tag]!, "live-callout-label") }).range(start, end));
          }
        }
      }
      if (name === "QuoteMark" && quoteMarks.has(node.from)) return;
      const external = editorExternalLink(view.state, node.node);
      if (external?.standalone && !(cursorLine && selection.head > external.from && selection.head < external.to && active(external.from, external.to))) {
        decorations.push(Decoration.replace({ widget: new ExternalLinkWidget(external, view.state.readOnly ? undefined : onExternalLink), nebulaLinkLabel: external.labelRange }).range(node.from, node.to));
        return false;
      }
      const linkAttribute = external
        ? { "data-live-href": external.draft.address, "data-external-link-from": String(external.from) }
        : null;
      if (name === "Autolink" || (name === "URL" && !["Link", "Image"].includes(parent?.name ?? ""))) {
        const url = name === "Autolink" ? node.node.getChild("URL") : node.node;
        if (url) {
          addMark(node.from, node.to, "live-link", linkAttribute ?? liveLinkAttributes(renderedLinkHref(view.state.sliceDoc(url.from, url.to))));
          if (name === "Autolink" && !active(node.from, node.to)) { hide(node.from, url.from, node); hide(url.to, node.to, node); }
        }
        return false;
      }
      if (name === "Link" && node.node.getChild("URL")) {
        const url = node.node.getChild("URL")!;
        addMark(node.from, node.to, "live-link", linkAttribute ?? liveLinkAttributes(view.state.sliceDoc(url.from, url.to)));
        if (!active(node.from, node.to)) {
          const marks = node.node.getChildren("LinkMark");
          if (marks.length >= 2) { hide(marks[0]!.from, marks[0]!.to, node); hide(marks[1]!.from, node.to, node); }
        }
      }
      if (name === "Image" && !active(node.from + 1, node.to - 1)) {
        const image = editorImage(view.state, node.node);
        if (image) {
          decorations.push(Decoration.replace({ nebulaSyntax: true, widget: new ImageWidget(sourcePath, image.reference, image.alt, image.width, !view.state.readOnly) }).range(node.from, node.to));
          return false;
        }
      }
      if (name === "HorizontalRule" && !active(node.from, node.to)) {
        decorations.push(Decoration.replace({ widget: new LabelWidget("", "live-divider") }).range(node.from, node.to)); return false;
      }
      const headingPrefix = name === "HeaderMark" && parent?.from === node.from && /^ATXHeading([1-4])$/.exec(parent.name);
      if (headingPrefix) {
        const line = view.state.doc.lineAt(node.from);
        const end = node.to + (view.state.sliceDoc(node.to, line.to).match(/^[ \t]*/)?.[0].length ?? 0);
        const current = cursorLine?.from === line.from || headingMenu?.from === node.from ||
          focusedHeading?.getAttribute("data-heading-marker") === String(node.from);
        if (!current || view.state.readOnly || selection.from < line.from || selection.to > line.to) {
          hide(node.from, end);
        } else {
          const last = parent?.lastChild;
          const closing = last?.name === "HeaderMark" && last.from > node.from
            ? { from: end + view.state.sliceDoc(end, last.from).replace(/[ \t]+$/, "").length, to: line.to }
            : undefined;
          const level = Number(headingPrefix[1]) as HeadingMarker["level"];
          const widget = new HeadingWidget({ from: node.from, to: node.to, prefixTo: end, level, closing }, headingMenu?.from === node.from);
          decorations.push(Decoration.replace({ widget, nebulaSyntax: true, nebulaHeading: { closing } }).range(node.from, end));
        }
        return;
      }
      // Inline delimiters use their own formatted span; structural markers use only their prefix.
      const extent = ["EmphasisMark", "StrikethroughMark", "CodeMark"].includes(name) ? parent : null;
      if (!active(extent?.from ?? node.from, extent?.to ?? node.to)) {
        if (name === "ListMark" && /^[-+*]$/.test(view.state.sliceDoc(node.from, node.to))) {
          if (/^[-+*]\s+\[[ xX]\]/.test(view.state.sliceDoc(node.from, view.state.doc.lineAt(node.from).to))) hide(node.from, node.to + 1);
          else decorations.push(Decoration.replace({ widget: new BulletWidget() }).range(node.from, node.to));
        }
        if (name === "TaskMarker") decorations.push(Decoration.replace({ widget: new TaskWidget(/x/i.test(view.state.sliceDoc(node.from, node.to)), node.from, view.state.readOnly) }).range(node.from, node.to));
        else if (["HeaderMark", "EmphasisMark", "CodeMark", "StrikethroughMark", "QuoteMark"].includes(name)) {
          const end = ["HeaderMark", "QuoteMark"].includes(name) && view.state.sliceDoc(node.to, node.to + 1) === " " ? node.to + 1 : node.to;
          hide(node.from, end, extent ?? undefined);
        }
      }
    } });
    const text = view.state.sliceDoc(from, to);
    for (const { from: start, to: end, prefixFrom, textFrom, textTo, color } of findHighlights(text, from)) {
      if (start < metadataEnd || inCode(start)) continue;
      const owner = { from: start, to: end };
      addMark(start, end, "live-highlight", { "data-highlight-color": color.name, ...(color.hex ? { style: `--highlight-color:${color.hex}` } : {}) });
      if (active(start, end)) {
        addMark(start, prefixFrom, "live-highlight-delimiter");
        addMark(textTo, end, "live-highlight-delimiter");
      } else {
        hide(start, prefixFrom, owner);
        hide(textTo, end, owner);
      }
      const menuOpen = palette?.from === prefixFrom;
      const cursorInside = cursorLine && selection.from >= prefixFrom && selection.to <= textTo;
      if (menuOpen || cursorInside) {
        const marker: HighlightMarker = { from: prefixFrom, to: textFrom, color };
        const widget = new HighlightIcon(marker, menuOpen);
        if (prefixFrom === textFrom) {
          decorations.push(Decoration.widget({ widget, side: -1, nebulaHighlight: marker }).range(prefixFrom));
        } else {
          decorations.push(Decoration.replace({ widget, nebulaHighlight: marker, nebulaSyntax: true, nebulaOwner: owner }).range(prefixFrom, textFrom));
        }
      } else hide(prefixFrom, textFrom, owner);
    }
    for (const link of parseWikilinks(text)) {
      const start = from + link.start, end = from + link.end;
      if (start < metadataEnd || inCode(start)) continue;
      const candidates = resolveKnowledgeTarget(link.target, documents);
      const status = candidates.length === 1 ? "resolved" : candidates.length > 1 ? "ambiguous" : "unresolved";
      addMark(start, end, `live-link live-wikilink is-${status}`, { "data-live-target": link.target, title: `${link.target} · Clic per aprire · Alt+clic per modificare` });
      if (!active(start, end)) {
        const pipe = link.raw.indexOf("|");
        const displayAt = link.raw.indexOf(link.display, 2);
        const labelStart = pipe >= 0 ? pipe + 1 : displayAt >= 2 ? displayAt : 2;
        hide(start, start + labelStart, { from: start, to: end }); hide(end - 2, end, { from: start, to: end });
      }
    }
  }
  return Decoration.set(decorations, true);
}
export function createLiveMarkdown(sourcePath: string, onTable: (table: MarkdownTable) => void = () => {}, onOpenLink: (target: string) => void = () => {}, onTextButton: (target: TextButtonMenu) => void = () => {}, onExternalLink: (target: ExternalLinkMenu) => void = () => {}) {
  // Block replacements must be provided directly by state, before viewport measurement.
  const tables = (state: EditorState, analysis: MarkdownAnalysis) => {
    const ranges = analysis.tables.map(({ table, raw }) =>
      Decoration.replace({ block: true, widget: new TableWidget(table, raw, onTable, sourcePath, onOpenLink, state.readOnly) }).range(table.from, table.to));
    for (const button of analysis.textButtons) {
      ranges.push(Decoration.replace({ block: true, widget: new TextButtonWidget(button.raw, button.config, state.readOnly, onTextButton) }).range(button.from, button.to));
    }
    for (const marker of analysis.markers) ranges.push(Decoration.replace({ block: true }).range(marker.from, marker.to));
    if (analysis.metadata) ranges.push(Decoration.replace({ block: true }).range(0, analysis.metadata.end));
    return Decoration.set(ranges, true);
  };
  const tableField = StateField.define<{ analysis: MarkdownAnalysis; decorations: DecorationSet }>({
    create: state => { const analysis = analyzeMarkdown(state.doc); return { analysis, decorations: tables(state, analysis) }; },
    update: (value, transaction) => {
      if (!transaction.docChanged && transaction.startState.readOnly === transaction.state.readOnly) return value;
      const analysis = transaction.docChanged ? analyzeMarkdown(transaction.state.doc, value.analysis, transaction.changes, transaction.isUserEvent("input.table")) : value.analysis;
      return { analysis, decorations: tables(transaction.state, analysis) };
    },
    provide: field => [EditorView.decorations.from(field, value => value.decorations), EditorView.atomicRanges.of(view => view.state.field(field).decorations)],
  });
  const separateTextBelowBlocks = EditorState.transactionFilter.of(transaction => {
    const state = transaction.startState;
    if (!transaction.docChanged || state.readOnly || !transaction.isUserEvent("input") || transaction.isUserEvent("input.table")) return transaction;

    const boundaries = new Set<number>();
    const { tables } = state.field(tableField).analysis;
    const endsWithTable = (position: number) => tables.some(({ table }) => table.to === position && !table.layout);
    transaction.changes.iterChanges((from, to, newFrom, _newTo, inserted) => {
      if (!inserted.length) return;
      const line = state.doc.lineAt(from);
      const doc = transaction.newDoc;
      // A paste can create the line after a table and fill it in one edit.
      if (from === to && from === line.to && inserted.lines > 1 && !inserted.line(1).text && endsWithTable(from)) {
        const next = doc.lineAt(newFrom + 1);
        if (next.text.trim()) boundaries.add(next.from);
        return;
      }
      if (line.number === 1 || to > line.to || line.text.trim()) return;
      const previous = state.doc.line(line.number - 1);
      if (!previous.text.trim()) return;
      const next = doc.lineAt(newFrom);
      if (next.number === 1 || !next.text.trim() || !doc.line(next.number - 1).text.trim()) return;

      if (endsWithTable(previous.to) || (!next.text.trimStart().startsWith(">") && quoteBlockAt(state, previous.to, previous.to))) {
        boundaries.add(next.from);
      }
    });
    if (!boundaries.size) return transaction;

    // Markdown can absorb an adjacent paragraph into either block. Keep the
    // separator in the same undoable edit as the new text.
    const changes = Array.from(boundaries, from => ({ from, insert: "\n" }));
    return [transaction, { changes, sequential: true }];
  });
  const hiddenSyntax = (decorations: DecorationSet) => {
    const ranges: Range<Decoration>[] = [];
    for (const cursor = decorations.iter(); cursor.value; cursor.next()) {
      const { nebulaSyntax, nebulaLinkLabel } = cursor.value.spec;
      if (nebulaSyntax === true) ranges.push(cursor.value.range(cursor.from, cursor.to));
      if (!nebulaLinkLabel) continue;
      // The widget replaces the whole link visually. Edits beside it still
      // operate on its label and preserve its hidden Markdown destination.
      const mask = Decoration.replace({ nebulaOwner: { from: cursor.from, to: cursor.to } });
      if (cursor.from < nebulaLinkLabel.from) ranges.push(mask.range(cursor.from, nebulaLinkLabel.from));
      if (nebulaLinkLabel.to < cursor.to) ranges.push(mask.range(nebulaLinkLabel.to, cursor.to));
    }
    return Decoration.set(ranges, true);
  };
  const inline = ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    syntax: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view, sourcePath, view.state.field(tableField).analysis, onExternalLink);
      this.syntax = hiddenSyntax(this.decorations);
    }
    update(update: ViewUpdate) {
      const headingMenuChanged = update.startState.field(headingLevelMenu, false) !== update.state.field(headingLevelMenu, false);
      const quoteMenuChanged = update.startState.field(quoteBlockMenu) !== update.state.field(quoteBlockMenu);
      const codeLayoutChanged = update.startState.field(formulaLayouts) !== update.state.field(formulaLayouts) || update.startState.field(compactCodeBlocks) !== update.state.field(compactCodeBlocks);
      if (codeLayoutChanged || headingMenuChanged || quoteMenuChanged || update.docChanged || update.selectionSet || update.focusChanged || update.viewportChanged || update.startState.field(highlightPalette, false) !== update.state.field(highlightPalette, false) || update.startState.facet(revealMarkdownAtCursor) !== update.state.facet(revealMarkdownAtCursor) || update.startState.readOnly !== update.state.readOnly || syntaxTree(update.startState) !== syntaxTree(update.state)) {
        this.decorations = build(update.view, sourcePath, update.state.field(tableField).analysis, onExternalLink);
        this.syntax = hiddenSyntax(this.decorations);
      }
    }
  }, { decorations: value => value.decorations, provide: plugin => EditorView.atomicRanges.of(view => view.plugin(plugin)?.syntax ?? Decoration.none) });
  const erase = (forward: boolean, word = false) => (view: EditorView) => {
    if (expandCodeBeforeDeleting(view, forward)) return true;
    if (!word && removeImageAtSelection(view, forward)) return true;
    const plugin = view.plugin(inline);
    if (!forward && !word && !view.state.readOnly && !view.composing && view.state.selection.ranges.length === 1) {
      const { empty, head } = view.state.selection.main;
      let marker: HighlightMarker | undefined;
      if (empty) plugin?.decorations.between(head, head, (_from, to, decoration) => {
        if (to === head && decoration.spec.nebulaHighlight) marker = decoration.spec.nebulaHighlight as HighlightMarker;
      });
      if (marker) { openHighlightPalette(view, marker); return true; }
    }
    return deleteAroundHiddenSyntax(view, plugin?.syntax ?? Decoration.none, forward, word);
  };
  return [tableField, formulaLayouts, compactCodeBlocks, highlightPalette, headingLevelMenu, quoteBlockMenu, separateTextBelowBlocks, inline, Prec.high(keymap.of([
    { key: "Enter", run(view) {
      if (view.composing) return false;
      const edit = exitQuotedBlock(view.state);
      if (!edit) return false;
      applyTextEdit(view, edit);
      return true;
    } },
    { key: "Backspace", run: erase(false), shift: erase(false) },
    { key: "Delete", run: erase(true) },
    { key: "Mod-Backspace", mac: "Alt-Backspace", run: erase(false, true) },
    { key: "Mod-Delete", mac: "Alt-Delete", run: erase(true, true) },
  ])), EditorView.domEventHandlers({ beforeinput(event, view) {
    if (event.inputType !== "deleteContentBackward" && event.inputType !== "deleteContentForward") return false;
    if (!erase(event.inputType === "deleteContentForward")(view)) return false;
    event.preventDefault(); return true;
  } })];
}
