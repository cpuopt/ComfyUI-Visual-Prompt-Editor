import { t } from "@/i18n";
import {
  deleteCharBackward,
  deleteCharForward,
  history,
  isolateHistory,
  redo,
  redoDepth,
  undo,
  undoDepth,
} from "@codemirror/commands";
import {
  Annotation,
  Compartment,
  EditorSelection,
  EditorState,
  StateEffect,
  StateField,
  Transaction,
} from "@codemirror/state";
import {
  Decoration,
  DecorationSet,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  ViewPlugin,
  ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { VpeApiClient } from "../api/client";
import {
  adjustWeight,
  expandSelectionRange,
  findActiveSpanAtPos,
  normalizeTagKey,
  parsePromptCst,
  toggleInlineMute,
  unwrapWeightShell,
} from "../parser/cst";
import { TranslatedSpanEntry } from "../translation/controller";
import {
  DEFAULT_EDITOR_APPEARANCE,
  DictSearchItem,
  EditorAppearanceConfig,
  FavoriteItem,
  FavoritesConfig,
  PromptCst,
  TextRange,
} from "../types";
import {
  RankedFavoriteItem,
  rankFavoritesForAutocomplete,
} from "../utils/favoritesSort";
import { CommitReason, CommitTracker } from "./stateMachine";

export const commitReasonAnnotation = Annotation.define<CommitReason>();
export const skipActiveRangeSyncAnnotation = Annotation.define<boolean>();

export interface AlignedTagItem {
  text: string;
  left: number;
  maxWidth: number;
  occupiedWidth: number;
  pending: boolean;
  source?: "dict" | "api";
}

export interface InterleavedTranslationPlacement {
  pos: number;
  translatedText: string;
  pending: boolean;
  alignedItems?: AlignedTagItem[];
  sentenceText?: string;
  sentencePending?: boolean;
  isFullBlock?: boolean;
  side?: 1 | -1;
}

let measureCanvasCtx: CanvasRenderingContext2D | null = null;
let measureCanvasFontSize = -1;
function measureTransTextWidth(text: string, fontSize = 11.5): number {
  if (typeof document === "undefined") {
    return text.length * Math.max(8, fontSize);
  }
  if (!measureCanvasCtx) {
    const canvas = document.createElement("canvas");
    measureCanvasCtx = canvas.getContext("2d");
  }
  if (!measureCanvasCtx) {
    return text.length * Math.max(8, fontSize);
  }
  if (measureCanvasFontSize !== fontSize) {
    measureCanvasCtx.font = `${fontSize}px "Inter", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
    measureCanvasFontSize = fontSize;
  }
  return measureCanvasCtx.measureText(text).width;
}

export function estimateMaxCols(
  clientWidth: number,
  gutterWidth: number,
  charWidth: number
): number {
  const effectiveCharWidth = charWidth > 0 ? charWidth : 8.5;
  const usable = Math.max(0, clientWidth - gutterWidth - 24);
  return Math.max(40, Math.min(140, Math.floor(usable / effectiveCharWidth)));
}

export function computeDuplicateTagRanges(
  cst: PromptCst,
  activeRange: TextRange | null,
  maxMatches = 100
): TextRange[] {
  if (!activeRange || activeRange.to <= activeRange.from) {
    return [];
  }
  const activeSpan = cst.spans.find(
    (s) => s.from === activeRange.from && s.to === activeRange.to
  );
  if (
    !activeSpan ||
    (activeSpan.kind !== "DICT_TAG" && activeSpan.kind !== "UNKNOWN_TAG")
  ) {
    return [];
  }
  const targetKey = normalizeTagKey(unwrapWeightShell(activeSpan.rawText).inner);
  if (!targetKey) {
    return [];
  }
  const matches: TextRange[] = [];
  for (const span of cst.spans) {
    if (matches.length >= maxMatches) break;
    if (span.kind !== "DICT_TAG" && span.kind !== "UNKNOWN_TAG") continue;
    if (span.from === activeRange.from && span.to === activeRange.to) continue;
    const key = normalizeTagKey(unwrapWeightShell(span.rawText).inner);
    if (key && key === targetKey) {
      matches.push({ from: span.from, to: span.to });
    }
  }
  return matches;
}

function joinSentenceTranslations(texts: string[]): string {
  let out = "";
  for (const raw of texts) {
    const s = raw.trim();
    if (!s) continue;
    if (!out) {
      out = s;
    } else if (/[\u4e00-\u9fff。！？，；：]$/.test(out)) {
      out += s;
    } else {
      out += ` ${s}`;
    }
  }
  return out;
}

export function buildLineEndTranslations(
  doc: EditorState["doc"],
  entries: TranslatedSpanEntry[],
  measureTagGroup?: (group: TranslatedSpanEntry[]) => AlignedTagItem[] | undefined,
  splitVisualRows?: (tagSpans: TranslatedSpanEntry[]) => TranslatedSpanEntry[][]
): InterleavedTranslationPlacement[] {
  if (entries.length === 0) return [];
  const docLen = doc.length;
  const byLine = new Map<number, TranslatedSpanEntry[]>();
  for (const entry of entries) {
    if (entry.from > docLen || entry.to > docLen) continue;
    const arr = byLine.get(entry.lineIndex);
    if (arr) arr.push(entry);
    else byLine.set(entry.lineIndex, [entry]);
  }
  const sortedLines = Array.from(byLine.entries()).sort((a, b) => a[0] - b[0]);
  const placements: InterleavedTranslationPlacement[] = [];

  for (const [lineIndex, spans] of sortedLines) {
    const lineNum = lineIndex + 1;
    if (lineNum < 1 || lineNum > doc.lines) continue;
    const lineEnd = doc.line(lineNum).to;
    const tagSpans = spans.filter((s) => s.kind !== "SENTENCE");
    const sentenceSpans = spans.filter((s) => s.kind === "SENTENCE");

    const sentenceText = joinSentenceTranslations(
      sentenceSpans.map((s) => s.translatedText)
    );
    const sentencePending = sentenceSpans.some((s) => s.pending);

    const visualRows =
      tagSpans.length > 0 && splitVisualRows ? splitVisualRows(tagSpans) : [tagSpans];
    const nonEmptyRows = visualRows.filter((row) => row.length > 0);

    if (nonEmptyRows.length === 0) {
      if (!sentenceText) continue;
      placements.push({
        pos: lineEnd,
        side: 1,
        translatedText: sentenceText,
        pending: sentencePending,
      });
      continue;
    }

    for (let r = 0; r < nonEmptyRows.length; r++) {
      const rowSpans = nonEmptyRows[r];
      const isLastRow = r === nonEmptyRows.length - 1;
      const tagText = rowSpans
        .map((g) => g.translatedText.trim())
        .filter(Boolean)
        .join("，");
      const tagPending = rowSpans.some((g) => g.pending);
      if (!tagText && (!isLastRow || !sentenceText)) continue;

      let anchorPos = lineEnd;
      if (!isLastRow) {
        const lastSpan = rowSpans[rowSpans.length - 1];
        anchorPos = Math.min(lastSpan.to, lineEnd);
        if (anchorPos < lineEnd && /[,，]/.test(doc.sliceString(anchorPos, anchorPos + 1))) {
          anchorPos += 1;
        }
        // Keep trailing spaces after the comma on the upper visual row so the next visual row
        // starts flush at column 0 without a leading space indent.
        while (anchorPos < lineEnd && /[ \t]/.test(doc.sliceString(anchorPos, anchorPos + 1))) {
          anchorPos += 1;
        }
      }

      const alignedItems = tagText && measureTagGroup ? measureTagGroup(rowSpans) : undefined;
      if (tagText && isLastRow && sentenceText) {
        placements.push({
          pos: anchorPos,
          side: 1,
          translatedText: tagText,
          pending: tagPending,
          alignedItems,
          sentenceText,
          sentencePending,
        });
      } else if (tagText) {
        placements.push({
          pos: anchorPos,
          side: 1,
          translatedText: tagText,
          pending: tagPending,
          alignedItems,
        });
      } else if (isLastRow && sentenceText) {
        placements.push({
          pos: lineEnd,
          side: 1,
          translatedText: sentenceText,
          pending: sentencePending,
        });
      }
    }
  }
  return placements;
}

class InterleavedTranslationWidget extends WidgetType {
  constructor(
    readonly text: string,
    readonly pending: boolean,
    readonly alignedItems?: AlignedTagItem[],
    readonly isFullBlock = false,
    readonly sentenceText?: string,
    readonly sentencePending = false
  ) {
    super();
  }

  get estimatedHeight(): number {
    if (this.isFullBlock) {
      const lines = Math.max(1, this.text.split("\n").length);
      return lines * 20 + 24;
    }
    const hasAligned = Boolean(this.alignedItems && this.alignedItems.length > 0);
    if (hasAligned && this.sentenceText) {
      return 22 + 24;
    }
    return hasAligned ? 22 : 24;
  }

  eq(other: InterleavedTranslationWidget): boolean {
    if (
      this.text !== other.text ||
      this.pending !== other.pending ||
      this.isFullBlock !== other.isFullBlock ||
      this.sentenceText !== other.sentenceText ||
      this.sentencePending !== other.sentencePending
    ) {
      return false;
    }
    const a = this.alignedItems;
    const b = other.alignedItems;
    if (!a && !b) return true;
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (
        a[i].text !== b[i].text ||
        a[i].left !== b[i].left ||
        a[i].maxWidth !== b[i].maxWidth ||
        a[i].occupiedWidth !== b[i].occupiedWidth ||
        a[i].pending !== b[i].pending ||
        a[i].source !== b[i].source
      ) {
        return false;
      }
    }
    return true;
  }

  toDOM(): HTMLElement {
    const outer = document.createElement("div");
    outer.className = this.isFullBlock
      ? "vpe-cm-trans-wrap vpe-cm-trans-fullblock"
      : "vpe-cm-trans-wrap";
    outer.setAttribute("contenteditable", "false");
    outer.setAttribute("aria-readonly", "true");

    const hasAligned = Boolean(this.alignedItems && this.alignedItems.length > 0);
    if (hasAligned && this.alignedItems) {
      const row = document.createElement("div");
      row.className = "vpe-cm-trans-aligned";
      let contentRightEdge = 0;
      for (const item of this.alignedItems) {
        const span = document.createElement("span");
        const sourceClass =
          item.source === "dict"
            ? " is-dict-trans"
            : item.source === "api"
            ? " is-api-trans"
            : "";
        span.className = item.pending
          ? `vpe-cm-trans-tag${sourceClass} is-pending`
          : `vpe-cm-trans-tag${sourceClass}`;
        span.style.left = `${item.left}px`;
        span.style.maxWidth = `${item.maxWidth}px`;
        span.textContent = item.text;
        span.title = item.text;
        row.appendChild(span);
        contentRightEdge = Math.max(contentRightEdge, item.left + item.occupiedWidth);
      }
      row.style.width = `${Math.max(16, Math.ceil(contentRightEdge) + 4)}px`;
      outer.appendChild(row);

      if (this.sentenceText) {
        const sent = document.createElement("div");
        sent.className = this.sentencePending
          ? "vpe-cm-trans-line is-api-trans is-pending"
          : "vpe-cm-trans-line is-api-trans";
        sent.textContent = this.sentenceText;
        outer.appendChild(sent);
      }
      return outer;
    }

    const combinedText = this.sentenceText
      ? `${this.text}\n${this.sentenceText}`
      : this.text;
    const inner = document.createElement("div");
    inner.className =
      this.pending || this.sentencePending
        ? "vpe-cm-trans-line is-api-trans is-pending"
        : "vpe-cm-trans-line is-api-trans";
    inner.textContent = combinedText;
    outer.appendChild(inner);
    return outer;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function buildBlankLineDecorations(state: EditorState): DecorationSet {
  const doc = state.doc;
  const decos = [];
  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i);
    if (line.text.trim().length === 0) {
      decos.push(Decoration.line({ class: "vpe-cm-blank-line" }).range(line.from));
    }
  }
  return Decoration.set(decos, true);
}

const blankLineField = StateField.define<DecorationSet>({
  create: (state) => buildBlankLineDecorations(state),
  update(decos, tr) {
    if (!tr.docChanged) {
      return decos;
    }
    return buildBlankLineDecorations(tr.state);
  },
  provide: (f) => EditorView.decorations.from(f),
});

class HardBreakWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    // Outer wrapper has zero left margin (uses padding-left instead) so `coordsAtPos(line.to, -1)`
    // and `coordsAtPos(line.to, 1)` coincide with 0px gap — preventing a phantom mid-gap caret position.
    const wrap = document.createElement("span");
    wrap.className = "vpe-cm-hard-break";
    wrap.setAttribute("contenteditable", "false");

    const pill = document.createElement("span");
    pill.className = "vpe-cm-hard-break-pill";
    pill.setAttribute("role", "button");
    pill.setAttribute("title", t("remove_hard_break_tooltip"));

    const enterIcon = document.createElement("span");
    enterIcon.className = "vpe-cm-hard-break-enter";
    enterIcon.setAttribute("aria-hidden", "true");
    enterIcon.textContent = "↵";

    const removeIcon = document.createElement("span");
    removeIcon.className = "vpe-cm-hard-break-remove";
    removeIcon.setAttribute("aria-hidden", "true");
    removeIcon.textContent = "×";

    pill.appendChild(enterIcon);
    pill.appendChild(removeIcon);
    wrap.appendChild(pill);
    return wrap;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

const hardBreakWidgetSingleton = new HardBreakWidget();

function buildHardBreakDecorations(state: EditorState): DecorationSet {
  const doc = state.doc;
  if (doc.lines <= 1) {
    return Decoration.none;
  }
  const decos = [];
  for (let i = 1; i < doc.lines; i++) {
    const line = doc.line(i);
    decos.push(
      Decoration.widget({
        widget: hardBreakWidgetSingleton,
        side: 1,
      }).range(line.to)
    );
  }
  return Decoration.set(decos, true);
}

export const hardBreakDecorationsField = StateField.define<DecorationSet>({
  create: (state) => buildHardBreakDecorations(state),
  update(decos, tr) {
    if (!tr.docChanged) {
      return decos;
    }
    return buildHardBreakDecorations(tr.state);
  },
  provide: (f) => EditorView.decorations.from(f),
});

export const setActiveRangeEffect = StateEffect.define<TextRange | null>();
export const setDuplicateRangesEffect = StateEffect.define<TextRange[]>();
const setMuteRangesEffect = StateEffect.define<TextRange[]>();
type SourceRange = TextRange & { kind: "dict" | "unknown" | "sentence" };
const setSourceRangesEffect = StateEffect.define<SourceRange[]>();
export const setInterleavedTranslationsEffect = StateEffect.define<
  InterleavedTranslationPlacement[]
>();

export const activeRangeField = StateField.define<TextRange | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setActiveRangeEffect)) {
        return effect.value;
      }
    }
    if (value && tr.docChanged) {
      return {
        from: tr.changes.mapPos(value.from, 1),
        to: tr.changes.mapPos(value.to, -1),
      };
    }
    return value;
  },
});

export const duplicateRangesField = StateField.define<TextRange[]>({
  create: () => [],
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setDuplicateRangesEffect)) {
        return effect.value;
      }
    }
    if (tr.docChanged && value.length > 0) {
      return value
        .map((r) => ({
          from: tr.changes.mapPos(r.from, 1),
          to: tr.changes.mapPos(r.to, -1),
        }))
        .filter((r) => r.to > r.from);
    }
    return value;
  },
});

const muteRangesField = StateField.define<TextRange[]>({
  create: () => [],
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setMuteRangesEffect)) {
        return effect.value;
      }
    }
    if (tr.docChanged) {
      return value.map((r) => ({
        from: tr.changes.mapPos(r.from, 1),
        to: tr.changes.mapPos(r.to, -1),
      }));
    }
    return value;
  },
});

const sourceRangesField = StateField.define<SourceRange[]>({
  create: () => [],
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setSourceRangesEffect)) {
        return effect.value;
      }
    }
    if (tr.docChanged) {
      return value.map((r) => ({
        kind: r.kind,
        from: tr.changes.mapPos(r.from, 1),
        to: tr.changes.mapPos(r.to, -1),
      }));
    }
    return value;
  },
});

export const decorationsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decos, tr) {
    let shouldRebuild = false;
    for (const effect of tr.effects) {
      if (
        effect.is(setActiveRangeEffect) ||
        effect.is(setDuplicateRangesEffect) ||
        effect.is(setMuteRangesEffect) ||
        effect.is(setSourceRangesEffect)
      ) {
        shouldRebuild = true;
      }
    }
    if (!shouldRebuild) {
      return decos.map(tr.changes);
    }

    const marks: Array<
      ReturnType<typeof Decoration.mark>["range"] extends (...a: never[]) => infer R
        ? R
        : never
    > = [];
    const docLen = tr.state.doc.length;

    const sourceRanges = tr.state.field(sourceRangesField, false) ?? [];
    for (const trRange of sourceRanges) {
      if (trRange.to > trRange.from && trRange.to <= docLen) {
        const cls =
          trRange.kind === "sentence"
            ? "vpe-cm-sentence"
            : trRange.kind === "unknown"
            ? "vpe-cm-tag-nowrap vpe-cm-tag-unknown"
            : "vpe-cm-tag-nowrap vpe-cm-tag-dict";
        marks.push(Decoration.mark({ class: cls }).range(trRange.from, trRange.to));
      }
    }

    const duplicateRanges = tr.state.field(duplicateRangesField, false) ?? [];
    for (const dup of duplicateRanges) {
      if (dup.to > dup.from && dup.to <= docLen) {
        marks.push(
          Decoration.mark({ class: "vpe-cm-duplicate-tag" }).range(dup.from, dup.to)
        );
      }
    }

    const range = tr.state.field(activeRangeField, false);
    if (range && range.to > range.from && range.to <= docLen) {
      const doc = tr.state.doc;
      const headPos = Math.max(
        range.from,
        Math.min(tr.state.selection.main.head, range.to)
      );
      const headLine = doc.lineAt(headPos);
      const clampedFrom = Math.max(range.from, headLine.from);
      const clampedTo = Math.min(range.to, headLine.to);

      if (clampedTo > clampedFrom) {
        marks.push(
          Decoration.mark({ class: "vpe-cm-active-inline" }).range(clampedFrom, clampedTo)
        );
      }
    }

    const muteRanges = tr.state.field(muteRangesField, false) ?? [];
    for (const mr of muteRanges) {
      if (mr.to > mr.from && mr.to <= docLen) {
        marks.push(Decoration.mark({ class: "vpe-cm-muted" }).range(mr.from, mr.to));
      }
    }

    return Decoration.set(marks, true);
  },
  provide: (f) => EditorView.decorations.from(f),
});

export const interleavedTranslationsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decos, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setInterleavedTranslationsEffect)) {
        const items = effect.value;
        if (!items.length) {
          return Decoration.none;
        }
        const docLen = tr.state.doc.length;
        const widgets = [];
        for (const item of items) {
          const clampedPos = Math.max(0, Math.min(item.pos, docLen));
          widgets.push(
            Decoration.widget({
              widget: new InterleavedTranslationWidget(
                item.translatedText,
                item.pending,
                item.alignedItems,
                Boolean(item.isFullBlock),
                item.sentenceText,
                Boolean(item.sentencePending)
              ),
              block: true,
              side: item.isFullBlock ? 3 : (item.side ?? 1),
            }).range(clampedPos)
          );
        }
        return Decoration.set(widgets, true);
      }
    }
    if (tr.docChanged && decos !== Decoration.none) {
      // Preserve real line-end translation anchors when inserting or deleting real `\n`:
      // - Inserting `\n` at `line.to`: keep the upper line's widget BEFORE `\n` (`side: 1`)
      //   so the upper line's translation stays beneath the upper line instead of jumping below `\n`.
      // - Deleting `\n` at a line boundary: keep anchor at `fromB` and deduplicate merged-line widgets.
      const preNewlineAnchors = new Map<number, number>();
      const deletedNewlineBoundaryAnchors = new Map<number, number>();
      tr.changes.iterChanges((fromA, toA, fromB, _toB, inserted) => {
        if (inserted.length > 0) {
          const str = inserted.toString();
          const nlIdx = str.indexOf("\n");
          if (nlIdx !== -1) {
            preNewlineAnchors.set(toA, fromB + nlIdx);
            if (fromA !== toA) {
              preNewlineAnchors.set(fromA, fromB + nlIdx);
            }
          }
        } else if (toA > fromA) {
          const removedStart = tr.startState.doc.sliceString(fromA, Math.min(fromA + 1, toA));
          if (removedStart === "\n") {
            deletedNewlineBoundaryAnchors.set(fromA, fromB);
          }
        }
      });
      if (preNewlineAnchors.size > 0 || deletedNewlineBoundaryAnchors.size > 0) {
        const rebuilt: Array<
          ReturnType<typeof Decoration.widget>["range"] extends (...a: never[]) => infer R
            ? R
            : never
        > = [];
        const seenLineEnds = new Set<number>();
        decos.between(0, tr.startState.doc.length, (from, _to, value) => {
          const widget = value.spec?.widget as InterleavedTranslationWidget | undefined;
          const isFullBlock = Boolean(widget?.isFullBlock);
          const side = typeof value.spec?.side === "number" ? value.spec.side : 1;
          const targetBeforeNl = preNewlineAnchors.get(from);
          if (!isFullBlock && targetBeforeNl !== undefined && widget) {
            const clamped = Math.max(0, Math.min(targetBeforeNl, tr.state.doc.length));
            const lineNum = tr.state.doc.lineAt(clamped).number;
            if (!seenLineEnds.has(lineNum)) {
              seenLineEnds.add(lineNum);
              rebuilt.push(
                Decoration.widget({ widget, block: true, side: 1 }).range(clamped)
              );
            }
            return;
          }
          const targetAfterDeletedNl = deletedNewlineBoundaryAnchors.get(from);
          if (!isFullBlock && targetAfterDeletedNl !== undefined && widget) {
            const clamped = Math.max(0, Math.min(targetAfterDeletedNl, tr.state.doc.length));
            const line = tr.state.doc.lineAt(clamped);
            if (!seenLineEnds.has(line.number)) {
              seenLineEnds.add(line.number);
              rebuilt.push(
                Decoration.widget({ widget, block: true, side: 1 }).range(line.to)
              );
            }
            return;
          }
          const mappedPos = tr.changes.mapPos(from, side >= 0 ? 1 : -1);
          if (!isFullBlock) {
            const lineNum = tr.state.doc.lineAt(mappedPos).number;
            if (seenLineEnds.has(lineNum)) return;
            seenLineEnds.add(lineNum);
          }
          rebuilt.push(value.range(mappedPos));
        });
        return Decoration.set(rebuilt, true);
      }
    }
    return decos.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

export interface ActiveSelectionInfo {
  dictionaryTag?: string;
  kindLabel: string;
  range: TextRange;
  rawText: string;
  weight: number;
}

export interface AutocompleteState {
  open: boolean;
  mode: "dict" | "favorites";
  query: string;
  from: number;
  to: number;
  items: DictSearchItem[];
  favoriteItems: RankedFavoriteItem[];
  activeIndex: number;
  anchorLeft: number;
  anchorTop: number;
  anchorBottom: number;
}

function normalizeAppearance(
  raw?: Partial<EditorAppearanceConfig> | null
): EditorAppearanceConfig {
  return {
    highlight_active_line:
      raw?.highlight_active_line ?? DEFAULT_EDITOR_APPEARANCE.highlight_active_line,
    highlight_active_line_gutter:
      raw?.highlight_active_line_gutter ?? DEFAULT_EDITOR_APPEARANCE.highlight_active_line_gutter,
    show_line_numbers: raw?.show_line_numbers ?? DEFAULT_EDITOR_APPEARANCE.show_line_numbers,
    bracket_matching: raw?.bracket_matching ?? DEFAULT_EDITOR_APPEARANCE.bracket_matching,
    highlight_selection_matches:
      raw?.highlight_selection_matches ?? DEFAULT_EDITOR_APPEARANCE.highlight_selection_matches,
    vscode_chrome_style: raw?.vscode_chrome_style ?? DEFAULT_EDITOR_APPEARANCE.vscode_chrome_style,
    trans_tag_font_size:
      raw?.trans_tag_font_size ?? DEFAULT_EDITOR_APPEARANCE.trans_tag_font_size,
    active_inline_border_style:
      raw?.active_inline_border_style ?? DEFAULT_EDITOR_APPEARANCE.active_inline_border_style,
  };
}

const OPEN_TO_CLOSE: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
const CLOSE_TO_OPEN: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

function isEscapedAt(text: string, idx: number): boolean {
  let slashes = 0;
  for (let i = idx - 1; i >= 0 && text[i] === "\\"; i--) {
    slashes += 1;
  }
  return slashes % 2 === 1;
}

function findMatchingBracket(docStr: string, pos: number): [number, number] | null {
  const candidates = [pos - 1, pos];
  for (const idx of candidates) {
    if (idx < 0 || idx >= docStr.length) continue;
    const ch = docStr[idx];
    if (isEscapedAt(docStr, idx)) continue;
    if (OPEN_TO_CLOSE[ch]) {
      const target = OPEN_TO_CLOSE[ch];
      let depth = 0;
      const limit = Math.min(docStr.length, idx + 4000);
      for (let i = idx; i < limit; i++) {
        if (isEscapedAt(docStr, i)) continue;
        if (docStr[i] === ch) depth += 1;
        else if (docStr[i] === target) {
          depth -= 1;
          if (depth === 0) return [idx, i];
        }
      }
      return null;
    }
    if (CLOSE_TO_OPEN[ch]) {
      const target = CLOSE_TO_OPEN[ch];
      let depth = 0;
      const limit = Math.max(0, idx - 4000);
      for (let i = idx; i >= limit; i--) {
        if (isEscapedAt(docStr, i)) continue;
        if (docStr[i] === ch) depth += 1;
        else if (docStr[i] === target) {
          depth -= 1;
          if (depth === 0) return [i, idx];
        }
      }
      return null;
    }
  }
  return null;
}

const bracketMatchPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = this.build(view);
    }
    update(update: ViewUpdate) {
      if (update.selectionSet || update.docChanged) {
        this.decorations = this.build(update.view);
      }
    }
    build(view: EditorView): DecorationSet {
      const sel = view.state.selection.main;
      if (!sel.empty) return Decoration.none;
      const docStr = view.state.doc.toString();
      const pair = findMatchingBracket(docStr, sel.head);
      if (!pair) return Decoration.none;
      const mark = Decoration.mark({ class: "vpe-cm-bracket-match" });
      return Decoration.set([mark.range(pair[0], pair[0] + 1), mark.range(pair[1], pair[1] + 1)], true);
    }
  },
  { decorations: (v) => v.decorations }
);

const selectionMatchPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = this.build(view);
    }
    update(update: ViewUpdate) {
      if (update.selectionSet || update.docChanged || update.viewportChanged) {
        this.decorations = this.build(update.view);
      }
    }
    build(view: EditorView): DecorationSet {
      const sel = view.state.selection.main;
      if (sel.empty) return Decoration.none;
      const selected = view.state.doc.sliceString(sel.from, sel.to);
      if (!selected || selected.length < 2 || selected.length > 64 || /[\r\n]/.test(selected)) {
        return Decoration.none;
      }
      if (!selected.trim()) return Decoration.none;
      const needle = selected.toLowerCase();
      const mark = Decoration.mark({ class: "vpe-cm-selection-match" });
      const decos = [];
      let count = 0;
      for (const { from, to } of view.visibleRanges) {
        const chunk = view.state.doc.sliceString(from, to).toLowerCase();
        let searchIdx = 0;
        while (searchIdx <= chunk.length - needle.length && count < 100) {
          const hit = chunk.indexOf(needle, searchIdx);
          if (hit === -1) break;
          const absFrom = from + hit;
          const absTo = absFrom + needle.length;
          if (absFrom !== sel.from || absTo !== sel.to) {
            decos.push(mark.range(absFrom, absTo));
            count += 1;
          }
          searchIdx = hit + needle.length;
        }
      }
      return decos.length > 0 ? Decoration.set(decos, true) : Decoration.none;
    }
  },
  { decorations: (v) => v.decorations }
);

export interface CmEditorOptions {
  parent: HTMLElement;
  initialText: string;
  api: VpeApiClient;
  commitTracker: CommitTracker;
  dictKeys: Set<string>;
  appearance?: Partial<EditorAppearanceConfig>;
  getReplaceUnderscore: () => boolean;
  getAutoSpaceAfterComma?: () => boolean;
  getFavorites?: () => FavoriteItem[];
  getFavoritesConfig?: () => FavoritesConfig | undefined;
  onFavoriteUsed?: (item: FavoriteItem) => void;
  isInternalToolbarElement: (el: EventTarget | null) => boolean;
  onCstChange?: (cst: PromptCst) => void;
  onDocChange?: (text: string) => void;
  onHistoryChange?: (canUndo: boolean, canRedo: boolean) => void;
  onActiveSelectionChange?: (info: ActiveSelectionInfo | null) => void;
  onAutocompleteChange?: (state: AutocompleteState) => void;
  onLayoutChange?: () => void;
}

export class VisualPromptCmEditor {
  readonly view: EditorView;
  private dictKeys: Set<string>;
  private lastCst: PromptCst;
  private readOnly = false;
  private selectionStack: TextRange[] = [];
  private interleavedEntries: TranslatedSpanEntry[] = [];
  private lastInterleavedSignature = "";
  private measuredLines = new Set<number>();
  private lastOuterWidth = 0;
  private resizeObserver: ResizeObserver | null = null;
  private refineTimer: number | null = null;
  private resizeTimer: number | null = null;
  private undoCommitTimer: number | null = null;
  private viewportMeasurePending = false;
  private acTimer: number | null = null;
  private acAbort: AbortController | null = null;
  private acSeq = 0;
  private lastInputWasBareComma = false;
  private lastCommaPos = -1;
  private acState: AutocompleteState = {
    open: false,
    mode: "dict",
    query: "",
    from: 0,
    to: 0,
    items: [],
    favoriteItems: [],
    activeIndex: 0,
    anchorLeft: 0,
    anchorTop: 0,
    anchorBottom: 0,
  };
  private readonly onEditorMouseDownCapture: (event: MouseEvent) => void;
  private readonly activeLineComp = new Compartment();
  private readonly activeLineGutterComp = new Compartment();
  private readonly lineNumbersComp = new Compartment();
  private readonly bracketMatchComp = new Compartment();
  private readonly selectionMatchComp = new Compartment();
  private readonly readOnlyComp = new Compartment();
  private appearance: EditorAppearanceConfig;

  constructor(private opts: CmEditorOptions) {
    this.dictKeys = opts.dictKeys;
    this.lastCst = parsePromptCst(opts.initialText, this.dictKeys);
    this.appearance = normalizeAppearance(opts.appearance);
    opts.parent.classList.toggle("vpe-vscode-chrome", this.appearance.vscode_chrome_style);
    opts.parent.dataset.activeBorder = this.appearance.active_inline_border_style ?? "none";

    const customKeymap = keymap.of([
      {
        key: "ArrowDown",
        run: () => {
          const count = this.getAutocompleteItemCount();
          if (!this.acState.open || count === 0) return false;
          this.setAutocompleteActiveIndex((this.acState.activeIndex + 1) % count);
          return true;
        },
      },
      {
        key: "ArrowUp",
        run: () => {
          const count = this.getAutocompleteItemCount();
          if (!this.acState.open || count === 0) return false;
          this.setAutocompleteActiveIndex((this.acState.activeIndex - 1 + count) % count);
          return true;
        },
      },
      {
        key: "Tab",
        run: () => {
          const count = this.getAutocompleteItemCount();
          if (!this.acState.open || count === 0) return false;
          if (this.acState.mode === "favorites") {
            const chosen = this.acState.favoriteItems[this.acState.activeIndex];
            if (chosen) {
              this.applyFavoriteItem(chosen.item);
              return true;
            }
            return false;
          }
          const chosen = this.acState.items[this.acState.activeIndex];
          if (chosen) {
            this.applyAutocompleteItem(chosen);
            return true;
          }
          return false;
        },
      },
      {
        key: "Ctrl-Space",
        run: () => {
          if (this.readOnly) return true;
          this.scheduleAutocompleteQuery(true);
          return true;
        },
      },
      {
        key: "Alt-ArrowUp",
        run: () => {
          this.expandSelection();
          return true;
        },
      },
      {
        key: "Alt-ArrowDown",
        run: () => {
          this.shrinkSelection();
          return true;
        },
      },
      {
        key: "Escape",
        run: () => {
          if (this.acState.open) {
            this.closeAutocomplete();
            return true;
          }
          this.commitPendingEdit();
          this.clearActiveSelection();
          this.view.contentDOM.blur();
          return true;
        },
      },
      {
        key: "Mod-a",
        preventDefault: true,
        stopPropagation: true,
        run: (view) => {
          this.closeAutocomplete();
          view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
          return true;
        },
      },
      {
        key: "Backspace",
        run: (view) => (this.readOnly ? true : deleteCharBackward(view)),
      },
      {
        key: "Delete",
        run: (view) => (this.readOnly ? true : deleteCharForward(view)),
      },
      {
        key: "Mod-z",
        run: () => this.undo(),
      },
      {
        key: "Mod-y",
        run: () => this.redo(),
      },
      {
        key: "Mod-Shift-z",
        run: () => this.redo(),
      },
    ]);

    const state = EditorState.create({
      doc: opts.initialText,
      extensions: [
        this.lineNumbersComp.of(this.appearance.show_line_numbers ? lineNumbers() : []),
        this.activeLineComp.of(
          this.appearance.highlight_active_line ? highlightActiveLine() : []
        ),
        this.activeLineGutterComp.of(
          this.appearance.highlight_active_line_gutter ? highlightActiveLineGutter() : []
        ),
        this.bracketMatchComp.of(this.appearance.bracket_matching ? bracketMatchPlugin : []),
        this.selectionMatchComp.of(
          this.appearance.highlight_selection_matches ? selectionMatchPlugin : []
        ),
        this.readOnlyComp.of(EditorState.readOnly.of(false)),
        EditorView.lineWrapping,
        history(),
        hardBreakDecorationsField,
        drawSelection({ cursorBlinkRate: 900 }),
        activeRangeField,
        duplicateRangesField,
        muteRangesField,
        sourceRangesField,
        blankLineField,
        interleavedTranslationsField,
        decorationsField,
        EditorState.transactionFilter.of((tr) => {
          if (!tr.docChanged || !tr.isUserEvent("input")) {
            return tr;
          }
          let changeCount = 0;
          let replaceFrom = -1;
          let replaceTo = -1;
          let insertText = "";
          tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
            changeCount += 1;
            replaceFrom = fromA;
            replaceTo = toA;
            insertText = inserted.toString();
          });
          if (changeCount !== 1 || replaceFrom < 0 || !insertText) {
            return tr;
          }

          // IME newline guard: when selection before typing was collapsed (`empty`) and browser
          // contenteditable / CJK IME `beforeinput` accidentally spans across a real `\n`,
          // clamp `replaceTo` before `\n` so normal character input never swallows a real line break.
          if (
            tr.startState.selection.main.empty &&
            replaceTo > replaceFrom &&
            !/[\n\r]/.test(insertText)
          ) {
            const prevDocStr = tr.startState.doc.toString();
            const deletedSlice = prevDocStr.slice(replaceFrom, replaceTo);
            const nlRel = deletedSlice.indexOf("\n");
            if (nlRel !== -1) {
              const safeTo = replaceFrom + nlRel;
              return {
                changes: {
                  from: replaceFrom,
                  to: safeTo,
                  insert: insertText,
                },
                selection: EditorSelection.cursor(replaceFrom + insertText.length, -1),
                userEvent: tr.annotation(Transaction.userEvent),
              };
            }
          }

          return tr;
        }),
        customKeymap,
        EditorView.domEventHandlers({
          compositionstart: () => {
            opts.commitTracker.setComposing(true);
            return false;
          },
          compositionend: () => {
            opts.commitTracker.setComposing(false);
            return false;
          },
          focus: () => {
            this.lastInputWasBareComma = false;
            this.lastCommaPos = -1;
            const currentActive = this.getActiveRange();
            const selMain = this.view.state.selection.main;
            // If activeRange was explicitly cleared (e.g. after Tab completion) and caret is still at the same spot,
            // only recompute when focusing fresh into a non-empty span.
            if (currentActive === null && selMain.empty) {
              this.syncDecorations(null);
              return false;
            }
            this.refreshSpans(selMain.head);
            return false;
          },
          blur: (event) => {
            const related = (event as FocusEvent).relatedTarget;
            const isToolbar = opts.isInternalToolbarElement(related);
            const isInsideHost = Boolean(related instanceof Node && opts.parent.contains(related));
            if (!isToolbar && !isInsideHost) {
              this.closeAutocomplete();
              this.maybeInsertSpaceAfterBareComma();
              opts.commitTracker.commitIfDirty(
                this.view.state.doc.toString(),
                this.lastCst,
                "blur"
              );
              this.clearActiveSelection();
            }
            return false;
          },
        }),
        EditorView.updateListener.of((update) => {
          if (update.geometryChanged) {
            this.syncViewportWidthVar();
            opts.onLayoutChange?.();
            if (this.acState.open) {
              this.refreshAutocompleteAnchor();
            }
          }

          if (update.viewportChanged && this.interleavedEntries.length > 0) {
            this.scheduleViewportMeasurement();
          }

          const hasHistoryChange =
            update.docChanged ||
            update.transactions.some(
              (tr) => tr.isUserEvent("undo") || tr.isUserEvent("redo")
            );
          if (hasHistoryChange) {
            this.emitHistoryState(update.state);
          }

          const pos = update.state.selection.main.head;
          const skipSync = update.transactions.some((tr) =>
            Boolean(tr.annotation(skipActiveRangeSyncAnnotation))
          );

          if (update.docChanged) {
            this.measuredLines.clear();
            // Detect whether this edit was purely inserting a single bare comma (`,` or `，`)
            let changeCount = 0;
            let bareComma = false;
            update.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
              changeCount += 1;
              if (fromA === toA && inserted.length === 1 && /[,，]/.test(inserted.toString())) {
                bareComma = true;
              }
            });

            const isUserInput = update.transactions.some((tr) => tr.isUserEvent("input"));
            if (isUserInput && changeCount === 1 && bareComma) {
              this.lastInputWasBareComma = true;
              this.lastCommaPos = pos;
            } else {
              this.lastInputWasBareComma = false;
              this.lastCommaPos = -1;
            }

            const text = update.state.doc.toString();
            this.lastCst = parsePromptCst(text, this.dictKeys);
            opts.onDocChange?.(text);
            opts.onCstChange?.(this.lastCst);

            const isUndo = update.transactions.some((tr) => tr.isUserEvent("undo"));
            const isRedo = update.transactions.some((tr) => tr.isUserEvent("redo"));
            const commitReason = update.transactions
              .map((tr) => tr.annotation(commitReasonAnnotation))
              .find((r): r is CommitReason => Boolean(r));
            const addedToHistory = !update.transactions.every(
              (tr) => tr.annotation(Transaction.addToHistory) === false
            );

            if (skipSync) {
              this.selectionStack = [];
              this.syncDecorations(null);
            } else {
              const span = findActiveSpanAtPos(this.lastCst, pos);
              const range = span ? { from: span.from, to: span.to } : null;
              this.selectionStack = range ? [range] : [];
              this.syncDecorations(range);
            }

            if (commitReason) {
              if (this.undoCommitTimer !== null) {
                window.clearTimeout(this.undoCommitTimer);
                this.undoCommitTimer = null;
              }
              opts.commitTracker.commitIfDirty(text, this.lastCst, commitReason);
            } else if (isUndo || isRedo) {
              const reason: CommitReason = isUndo ? "undo" : "redo";
              if (this.undoCommitTimer !== null) {
                window.clearTimeout(this.undoCommitTimer);
              }
              this.undoCommitTimer = window.setTimeout(() => {
                this.undoCommitTimer = null;
                opts.commitTracker.commitIfDirty(
                  this.view.state.doc.toString(),
                  this.lastCst,
                  reason
                );
              }, 300);
            } else if (isUserInput && addedToHistory) {
              this.scheduleAutocompleteQuery(false);
            }
          } else if (update.selectionSet) {
            if (pos !== this.lastCommaPos) {
              this.lastInputWasBareComma = false;
              this.lastCommaPos = -1;
            }
            if (!skipSync) {
              const prevActive = update.startState.field(activeRangeField, false);
              const selMain = update.state.selection.main;
              const span = selMain.empty ? findActiveSpanAtPos(this.lastCst, pos) : null;
              const nextRange = span ? { from: span.from, to: span.to } : null;

              if (
                prevActive &&
                (pos < prevActive.from || pos > prevActive.to)
              ) {
                opts.commitTracker.commitIfDirty(
                  update.state.doc.toString(),
                  this.lastCst,
                  "range_exit"
                );
              }

              if (
                !nextRange ||
                !prevActive ||
                nextRange.from !== prevActive.from ||
                nextRange.to !== prevActive.to
              ) {
                this.selectionStack = nextRange ? [nextRange] : [];
                this.syncDecorations(nextRange);
              }
            }
            if (this.acState.open && (pos < this.acState.from || pos > this.acState.to)) {
              this.closeAutocomplete();
            }
          }
        }),
      ],
    });

    this.view = new EditorView({ state, parent: opts.parent });
    this.syncViewportWidthVar();
    this.syncDecorations(null);
    this.emitHistoryState(this.view.state);

    this.onEditorMouseDownCapture = (event: MouseEvent) => {
      if (event.button !== 0 || this.view.state.doc.length === 0) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (!target) {
        return;
      }
      // Allow native drag-select & copy on translation widgets without moving the editor caret.
      // Only stopPropagation() — NEVER preventDefault(), so browser text selection works on both tags and sentences.
      if (target.closest(".vpe-cm-trans-wrap")) {
        event.stopPropagation();
        return;
      }
      // Clicking on the hard-break pill (`↵` / `×`) removes that hard break;
      // clicking in the padding gap or to the right of it places the caret BEFORE the badge.
      if (event.detail === 1 && !event.shiftKey) {
        const clickedPill = target.closest(".vpe-cm-hard-break-pill") as HTMLElement | null;
        const lineEl = target.closest(".cm-line") as HTMLElement | null;
        if (clickedPill && lineEl) {
          event.preventDefault();
          event.stopPropagation();
          if (!this.readOnly) {
            const linePos = this.view.posAtDOM(lineEl);
            const doc = this.view.state.doc;
            const line = doc.lineAt(Math.max(0, Math.min(linePos, doc.length)));
            if (line.number < doc.lines && line.to < doc.length) {
              const nextLine = doc.line(line.number + 1);
              const needsSpace =
                line.text.trim().length > 0 &&
                nextLine.text.trim().length > 0 &&
                !/[ \t]$/.test(line.text) &&
                !/^[ \t]/.test(nextLine.text);
              const insert = needsSpace ? " " : "";
              this.view.dispatch({
                changes: { from: line.to, to: line.to + 1, insert },
                selection: EditorSelection.cursor(line.to + insert.length, -1),
                annotations: [
                  isolateHistory.of("full"),
                  commitReasonAnnotation.of("discrete_command"),
                ],
              });
              this.view.focus();
            }
          }
          return;
        }
        if (lineEl) {
          const hardBreakEl = lineEl.querySelector(".vpe-cm-hard-break") as HTMLElement | null;
          if (hardBreakEl) {
            const rect = hardBreakEl.getBoundingClientRect();
            const onSameVisualRow =
              event.clientY >= rect.top - 4 && event.clientY <= rect.bottom + 4;
            if (onSameVisualRow && event.clientX >= rect.left - 1) {
              event.preventDefault();
              event.stopPropagation();
              const linePos = this.view.posAtDOM(lineEl);
              const line = this.view.state.doc.lineAt(
                Math.max(0, Math.min(linePos, this.view.state.doc.length))
              );
              this.view.dispatch({
                selection: EditorSelection.cursor(line.to, -1),
              });
              this.view.focus();
              return;
            }
          }
        }
      }
      // Triple-click on a text line selects the active semantic range (tag / sentence).
      if (event.detail >= 3 && target.closest(".cm-line")) {
        const clickPos = this.view.posAtCoords({ x: event.clientX, y: event.clientY });
        const currentActive = this.getActiveRange();
        const targetRange =
          currentActive &&
          clickPos !== null &&
          clickPos >= currentActive.from &&
          clickPos <= currentActive.to
            ? currentActive
            : clickPos !== null
            ? (() => {
                const sp = findActiveSpanAtPos(this.lastCst, clickPos);
                return sp ? { from: sp.from, to: sp.to } : null;
              })()
            : currentActive;
        if (targetRange && targetRange.to > targetRange.from) {
          event.preventDefault();
          event.stopPropagation();
          const docLen = this.view.state.doc.length;
          const from = Math.max(0, Math.min(targetRange.from, docLen));
          const to = Math.max(from, Math.min(targetRange.to, docLen));
          this.view.dispatch({ selection: { anchor: from, head: to } });
          this.view.focus();
        }
      }
    };
    this.view.dom.addEventListener("mousedown", this.onEditorMouseDownCapture, true);

    if (typeof ResizeObserver !== "undefined") {
      window.requestAnimationFrame(() => {
        this.lastOuterWidth = Math.round(opts.parent.clientWidth);
        this.syncViewportWidthVar();
      });
      this.resizeObserver = new ResizeObserver((entries) => {
        const w = Math.round(entries[0]?.contentRect.width ?? 0);
        this.syncViewportWidthVar();
        if (this.lastOuterWidth === 0) {
          this.lastOuterWidth = w;
          return;
        }
        if (w > 0 && Math.abs(w - this.lastOuterWidth) > 2 && this.interleavedEntries.length > 0) {
          this.lastOuterWidth = w;
          this.measuredLines.clear();
          // Hide interleaved translations immediately while resizing so wrapped lines reflow smoothly
          if (this.lastInterleavedSignature !== "") {
            this.lastInterleavedSignature = "";
            this.view.dispatch({ effects: [setInterleavedTranslationsEffect.of([])] });
          }
          if (this.resizeTimer !== null) window.clearTimeout(this.resizeTimer);
          this.resizeTimer = window.setTimeout(() => {
            this.resizeTimer = null;
            this.applyInterleavedDeterministic(false);
          }, 180);
        }
      });
      this.resizeObserver.observe(opts.parent);
    }
  }

  private syncViewportWidthVar(): void {
    const w = Math.round(this.view.scrollDOM.clientWidth);
    if (w > 0) {
      this.opts.parent.style.setProperty("--vpe-viewport-width", `${w}px`);
    }
  }

  private emitHistoryState(state: EditorState): void {
    this.opts.onHistoryChange?.(undoDepth(state) > 0, redoDepth(state) > 0);
  }

  private scheduleViewportMeasurement(): void {
    if (this.resizeTimer !== null || this.viewportMeasurePending) return;
    const doc = this.view.state.doc;
    let hasUnmeasured = false;
    for (const range of this.view.visibleRanges) {
      const startLine = doc.lineAt(range.from).number;
      const endLine = doc.lineAt(range.to).number;
      for (let ln = startLine; ln <= endLine; ln++) {
        if (!this.measuredLines.has(ln)) {
          hasUnmeasured = true;
          break;
        }
      }
      if (hasUnmeasured) break;
    }
    if (!hasUnmeasured) return;
    this.viewportMeasurePending = true;
    this.requestMeasuredLineEndTranslations(() => {
      this.viewportMeasurePending = false;
    });
  }

  getActiveRange(): TextRange | null {
    const r = this.view.state.field(activeRangeField, false);
    return r ? { from: r.from, to: r.to } : null;
  }

  setReadOnly(readOnly: boolean): void {
    if (this.readOnly === readOnly) return;
    this.readOnly = readOnly;
    if (readOnly) {
      this.closeAutocomplete();
    }
    this.view.dispatch({
      effects: [this.readOnlyComp.reconfigure(EditorState.readOnly.of(readOnly))],
    });
  }

  undo(): boolean {
    if (this.readOnly) return false;
    return undo(this.view);
  }

  redo(): boolean {
    if (this.readOnly) return false;
    return redo(this.view);
  }

  setDictKeys(keys: Set<string>): void {
    this.dictKeys = keys;
    this.opts.commitTracker.setDictKeys(keys);
    if (this.view.hasFocus) {
      this.refreshSpans(this.view.state.selection.main.head);
    } else {
      this.lastCst = parsePromptCst(this.getText(), this.dictKeys);
      this.syncDecorations(this.getActiveRange());
      this.opts.onCstChange?.(this.lastCst);
    }
  }

  setAppearance(raw?: Partial<EditorAppearanceConfig> | null): void {
    const next = normalizeAppearance(raw);
    const layoutChanged =
      next.show_line_numbers !== this.appearance.show_line_numbers ||
      next.trans_tag_font_size !== this.appearance.trans_tag_font_size;
    const dupToggleChanged =
      next.highlight_selection_matches !== this.appearance.highlight_selection_matches;
    this.appearance = next;
    this.opts.parent.classList.toggle("vpe-vscode-chrome", next.vscode_chrome_style);
    this.opts.parent.dataset.activeBorder = next.active_inline_border_style ?? "none";
    this.view.dispatch({
      effects: [
        this.lineNumbersComp.reconfigure(next.show_line_numbers ? lineNumbers() : []),
        this.activeLineComp.reconfigure(next.highlight_active_line ? highlightActiveLine() : []),
        this.activeLineGutterComp.reconfigure(
          next.highlight_active_line_gutter ? highlightActiveLineGutter() : []
        ),
        this.bracketMatchComp.reconfigure(next.bracket_matching ? bracketMatchPlugin : []),
        this.selectionMatchComp.reconfigure(
          next.highlight_selection_matches ? selectionMatchPlugin : []
        ),
      ],
    });
    if (dupToggleChanged) {
      this.syncDecorations(this.getActiveRange());
    }
    if (layoutChanged && this.interleavedEntries.length > 0) {
      this.measuredLines.clear();
      this.lastInterleavedSignature = "";
      this.applyInterleavedDeterministic(false);
    }
  }

  // An internal toolbar can hold DOM focus while a range edit is still pending.
  // Closing the editor in that state will not trigger another CodeMirror blur.
  commitPendingEdit(): void {
    this.maybeInsertSpaceAfterBareComma();
    this.opts.commitTracker.commitIfDirty(
      this.view.state.doc.toString(),
      this.lastCst,
      "esc"
    );
  }

  private maybeInsertSpaceAfterBareComma(): void {
    if (this.readOnly) {
      this.lastInputWasBareComma = false;
      this.lastCommaPos = -1;
      return;
    }
    const shouldAutoSpace = this.opts.getAutoSpaceAfterComma?.() ?? true;
    if (!shouldAutoSpace || !this.lastInputWasBareComma) {
      this.lastInputWasBareComma = false;
      this.lastCommaPos = -1;
      return;
    }
    const pos = this.lastCommaPos;
    this.lastInputWasBareComma = false;
    this.lastCommaPos = -1;

    const doc = this.view.state.doc;
    if (pos < 1 || pos > doc.length) {
      return;
    }
    const prevChar = doc.sliceString(pos - 1, pos);
    const nextChar = pos < doc.length ? doc.sliceString(pos, pos + 1) : "";
    if (!/[,，]/.test(prevChar) || nextChar === " " || nextChar === "\t") {
      return;
    }

    this.view.dispatch({
      changes: { from: pos, to: pos, insert: " " },
      selection: { anchor: pos + 1 },
      annotations: [
        Transaction.addToHistory.of(false),
        skipActiveRangeSyncAnnotation.of(true),
      ],
    });
  }

  clearActiveSelection(): void {
    this.lastInputWasBareComma = false;
    this.lastCommaPos = -1;
    this.selectionStack = [];
    this.closeAutocomplete();
    this.syncDecorations(null);
  }

  private getAutocompleteItemCount(): number {
    return this.acState.mode === "favorites"
      ? this.acState.favoriteItems.length
      : this.acState.items.length;
  }

  private emitAutocompleteState(): void {
    this.opts.onAutocompleteChange?.({ ...this.acState });
  }

  closeAutocomplete(): void {
    if (this.acTimer !== null) {
      window.clearTimeout(this.acTimer);
      this.acTimer = null;
    }
    if (this.acAbort) {
      this.acAbort.abort();
      this.acAbort = null;
    }
    this.acSeq += 1;
    if (
      this.acState.open ||
      this.acState.items.length > 0 ||
      this.acState.favoriteItems.length > 0
    ) {
      this.acState = {
        ...this.acState,
        open: false,
        items: [],
        favoriteItems: [],
        activeIndex: 0,
      };
      this.emitAutocompleteState();
    }
  }

  setAutocompleteActiveIndex(index: number): void {
    const count = this.getAutocompleteItemCount();
    if (!this.acState.open || count === 0) return;
    const clamped = Math.max(0, Math.min(index, count - 1));
    if (clamped !== this.acState.activeIndex) {
      this.acState = { ...this.acState, activeIndex: clamped };
      this.emitAutocompleteState();
    }
  }

  refreshAutocompleteAnchor(): void {
    if (!this.acState.open) return;
    const docLen = this.view.state.doc.length;
    const anchorPos = Math.max(0, Math.min(this.acState.from, docLen));
    const coords =
      this.view.coordsAtPos(anchorPos, 1) ??
      this.view.coordsAtPos(Math.min(this.view.state.selection.main.head, docLen));
    if (!coords) {
      this.closeAutocomplete();
      return;
    }
    const scrollRect = this.view.scrollDOM.getBoundingClientRect();
    if (coords.bottom < scrollRect.top || coords.top > scrollRect.bottom) {
      this.closeAutocomplete();
      return;
    }
    this.acState = {
      ...this.acState,
      anchorLeft: coords.left,
      anchorTop: coords.top,
      anchorBottom: coords.bottom,
    };
    this.emitAutocompleteState();
  }

  applyAutocompleteItem(item: DictSearchItem): void {
    if (this.readOnly || !this.acState.open) return;
    const doc = this.view.state.doc;
    const docLen = doc.length;
    const from = Math.max(0, Math.min(this.acState.from, docLen));
    const to = Math.max(from, Math.min(this.acState.to, docLen));
    const baseTag = this.opts.getReplaceUnderscore()
      ? item.raw_tag.replace(/_/g, " ")
      : item.raw_tag;
    // Always append ", " after completing a tag, absorbing any immediately following
    // comma delimiter on the same line so we never create duplicate ", , ".
    const curLine = doc.lineAt(to);
    const tailOnLine = doc.sliceString(to, curLine.to);
    const trailingDelimMatch = tailOnLine.match(/^[ \t]*[,，][ \t]*/);
    const replaceTo = trailingDelimMatch ? to + trailingDelimMatch[0].length : to;
    const insertText = `${baseTag}, `;
    this.closeAutocomplete();
    this.view.dispatch({
      changes: { from, to: replaceTo, insert: insertText },
      selection: { anchor: from + insertText.length },
      effects: [setActiveRangeEffect.of(null)],
      annotations: [
        isolateHistory.of("full"),
        skipActiveRangeSyncAnnotation.of(true),
        commitReasonAnnotation.of("discrete_command"),
      ],
    });
    this.view.focus();
  }

  applyFavoriteItem(item: FavoriteItem): void {
    if (this.readOnly || !this.acState.open) return;
    const doc = this.view.state.doc;
    const docLen = doc.length;
    const from = Math.max(0, Math.min(this.acState.from, docLen));
    const to = Math.max(from, Math.min(this.acState.to, docLen));
    const content = item.content;
    const endsWithSentencePunct = /[.!?。！？,\n]$/.test(content);
    const curLine = doc.lineAt(to);
    const tailOnLine = doc.sliceString(to, curLine.to);
    const trailingDelimMatch = !endsWithSentencePunct
      ? tailOnLine.match(/^[ \t]*[,，][ \t]*/)
      : null;
    const replaceTo = trailingDelimMatch ? to + trailingDelimMatch[0].length : to;
    const insertText = endsWithSentencePunct ? content : `${content}, `;
    this.closeAutocomplete();
    this.view.dispatch({
      changes: { from, to: replaceTo, insert: insertText },
      selection: { anchor: from + insertText.length },
      effects: [setActiveRangeEffect.of(null)],
      annotations: [
        isolateHistory.of("full"),
        skipActiveRangeSyncAnnotation.of(true),
        commitReasonAnnotation.of("discrete_command"),
      ],
    });
    this.view.focus();
    this.opts.onFavoriteUsed?.(item);
  }

  insertFavoriteText(content: string): boolean {
    if (this.readOnly) return false;
    const sel = this.view.state.selection.main;
    const doc = this.view.state.doc;
    const pos = sel.to;
    const before = doc.sliceString(0, pos);
    const needPrefix = before.trim().length > 0 && !/[,，\n]\s*$/.test(before);
    const endsWithPunct = /[.!?。！？,\n]$/.test(content);
    const insertText = `${needPrefix ? ", " : ""}${content}${endsWithPunct ? "" : ", "}`;
    this.closeAutocomplete();
    this.view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: insertText },
      selection: { anchor: sel.from + insertText.length },
      effects: [setActiveRangeEffect.of(null)],
      annotations: [
        isolateHistory.of("full"),
        skipActiveRangeSyncAnnotation.of(true),
        commitReasonAnnotation.of("discrete_command"),
      ],
    });
    this.view.focus();
    return true;
  }

  private scheduleAutocompleteQuery(explicit: boolean): void {
    const sel = this.view.state.selection.main;
    if (sel.from !== sel.to) {
      this.closeAutocomplete();
      return;
    }
    const pos = sel.head;
    const line = this.view.state.doc.lineAt(pos);
    const beforeCursor = line.text.slice(0, pos - line.from);

    // 1. Check "/" favorites trigger at blank position (line start, whitespace, or comma)
    const slashMatch = beforeCursor.match(/(?:^|[\s,，])\/([^\s,，]*)$/);
    if (slashMatch) {
      if (this.acTimer !== null) {
        window.clearTimeout(this.acTimer);
        this.acTimer = null;
      }
      if (this.acAbort) {
        this.acAbort.abort();
        this.acAbort = null;
      }
      const slashQuery = slashMatch[1] ?? "";
      const slashFrom = pos - 1 - slashQuery.length;
      const slashTo = pos;
      const favorites = this.opts.getFavorites?.() ?? [];
      const favCfg = this.opts.getFavoritesConfig?.();
      const ranked = rankFavoritesForAutocomplete(
        favorites,
        slashQuery,
        favCfg?.recent_used_count ?? 1,
        favCfg?.recent_added_count ?? 1,
        20
      );
      if (!ranked.length || !this.view.hasFocus) {
        this.closeAutocomplete();
        return;
      }
      const docLen = this.view.state.doc.length;
      const coords =
        this.view.coordsAtPos(Math.min(slashFrom, docLen), 1) ??
        this.view.coordsAtPos(Math.min(slashTo, docLen));
      if (!coords) {
        this.closeAutocomplete();
        return;
      }
      this.acState = {
        open: true,
        mode: "favorites",
        query: slashQuery,
        from: slashFrom,
        to: slashTo,
        items: [],
        favoriteItems: ranked,
        activeIndex: 0,
        anchorLeft: coords.left,
        anchorTop: coords.top,
        anchorBottom: coords.bottom,
      };
      this.emitAutocompleteState();
      return;
    }

    const activeSpan = findActiveSpanAtPos(this.lastCst, pos);
    if (activeSpan && activeSpan.kind === "SENTENCE") {
      this.closeAutocomplete();
      return;
    }

    // Keep spaces inside multi-word Danbooru tags (e.g. "chromatic aberration") instead of splitting on whitespace.
    const segMatch = beforeCursor.match(/[^,，()/*]+$/);
    if (!segMatch || !segMatch[0]) {
      this.closeAutocomplete();
      return;
    }
    const rawSeg = segMatch[0];
    const leadingSpaces = rawSeg.length - rawSeg.trimStart().length;
    const query = rawSeg.trimStart();
    if (!query.trim()) {
      this.closeAutocomplete();
      return;
    }
    // Avoid triggering tag autocomplete on long natural-language phrases (4+ words)
    if (!explicit && query.trim().split(/\s+/).length >= 4) {
      this.closeAutocomplete();
      return;
    }

    const from = pos - rawSeg.length + leadingSpaces;
    const to = pos;
    if (!explicit && query.trim().length < 1) {
      this.closeAutocomplete();
      return;
    }

    if (this.acTimer !== null) {
      window.clearTimeout(this.acTimer);
    }
    const delay = explicit ? 0 : 75;
    this.acTimer = window.setTimeout(() => {
      this.acTimer = null;
      void this.runAutocompleteSearch(query, from, to);
    }, delay);
  }

  private async runAutocompleteSearch(query: string, from: number, to: number): Promise<void> {
    if (this.acAbort) {
      this.acAbort.abort();
    }
    const controller = new AbortController();
    this.acAbort = controller;
    const seq = ++this.acSeq;

    try {
      const items = await this.opts.api.searchDictionary(query, 20, controller.signal);
      if (seq !== this.acSeq || controller.signal.aborted) return;
      if (!items.length || !this.view.hasFocus) {
        this.closeAutocomplete();
        return;
      }
      const docLen = this.view.state.doc.length;
      const coords =
        this.view.coordsAtPos(Math.min(from, docLen), 1) ??
        this.view.coordsAtPos(Math.min(to, docLen));
      if (!coords) {
        this.closeAutocomplete();
        return;
      }
      this.acState = {
        open: true,
        mode: "dict",
        query,
        from,
        to,
        items,
        favoriteItems: [],
        activeIndex: 0,
        anchorLeft: coords.left,
        anchorTop: coords.top,
        anchorBottom: coords.bottom,
      };
      this.emitAutocompleteState();
    } catch {
      if (seq === this.acSeq) {
        this.closeAutocomplete();
      }
    } finally {
      if (this.acAbort === controller) {
        this.acAbort = null;
      }
    }
  }

  private hasMidLineBlockWidgets(): boolean {
    const decos = this.view.state.field(interleavedTranslationsField, false);
    if (!decos || decos.size === 0) return false;
    const doc = this.view.state.doc;
    let found = false;
    decos.between(0, doc.length, (from, _to, value) => {
      if (found) return false;
      const widget = value.spec?.widget as InterleavedTranslationWidget | undefined;
      if (widget?.isFullBlock) return;
      const line = doc.lineAt(Math.max(0, Math.min(from, doc.length)));
      if (from < line.to) {
        found = true;
        return false;
      }
    });
    return found;
  }

  setInterleavedSpanTranslations(entries: TranslatedSpanEntry[]): void {
    this.interleavedEntries = entries;
    if (this.refineTimer !== null) {
      window.clearTimeout(this.refineTimer);
      this.refineTimer = null;
    }
    if (entries.length === 0) {
      if (this.lastInterleavedSignature !== "") {
        this.lastInterleavedSignature = "";
        this.measuredLines.clear();
        this.view.dispatch({ effects: [setInterleavedTranslationsEffect.of([])] });
      }
      return;
    }
    // If a width resize is actively in progress, defer rendering until resize settles.
    if (this.resizeTimer !== null) {
      return;
    }
    this.applyInterleavedDeterministic(this.hasMidLineBlockWidgets());
  }

  setBlockTranslation(fullTranslatedText: string): void {
    this.interleavedEntries = [];
    if (this.refineTimer !== null) {
      window.clearTimeout(this.refineTimer);
      this.refineTimer = null;
    }
    const text = fullTranslatedText.trim();
    if (!text) {
      if (this.lastInterleavedSignature !== "") {
        this.lastInterleavedSignature = "";
        this.view.dispatch({ effects: [setInterleavedTranslationsEffect.of([])] });
      }
      return;
    }
    const docLen = this.view.state.doc.length;
    this.dispatchPlacementsIfChanged([
      {
        pos: docLen,
        translatedText: text,
        pending: false,
        isFullBlock: true,
      },
    ]);
  }

  private dispatchPlacementsIfChanged(placements: InterleavedTranslationPlacement[]): void {
    const sig = placements
      .map((p) => {
        const alignedSig = p.alignedItems
          ? p.alignedItems
              .map(
                (it) =>
                  `${it.left}:${it.maxWidth}:${it.pending ? 1 : 0}:${it.source ?? ""}:${it.text}`
              )
              .join("|")
          : "";
        return `${p.pos}:${p.side ?? 1}:${p.pending ? 1 : 0}:${p.isFullBlock ? 1 : 0}:${p.translatedText}:${p.sentenceText ?? ""}:${p.sentencePending ? 1 : 0}:${alignedSig}`;
      })
      .join("\n");
    const activeDecos = this.view.state.field(interleavedTranslationsField, false);
    const actualWidgetCount = activeDecos ? activeDecos.size : 0;
    if (sig === this.lastInterleavedSignature && actualWidgetCount === placements.length) {
      return;
    }
    this.lastInterleavedSignature = sig;
    this.view.dispatch({
      effects: [setInterleavedTranslationsEffect.of(placements)],
    });
    this.view.requestMeasure();
  }

  /**
   * Greedy left-to-right horizontal alignment algorithm for tag translations in logical-line
   * content coordinates. Skips individual off-screen spans when `coordsAtPos` returns `null`
   * instead of failing alignment for the entire line.
   */
  private computeAlignedTagItems(
    group: TranslatedSpanEntry[],
    contentLeft: number,
    contentWidth: number,
    docLen: number
  ): AlignedTagItem[] | undefined {
    if (contentWidth <= 40) return undefined;
    const fontSize = this.appearance.trans_tag_font_size ?? 11.5;

    const measured: Array<{
      text: string;
      rawLeft: number;
      textWidth: number;
      pending: boolean;
      source: "dict" | "api";
    }> = [];

    for (const sp of group) {
      const text = sp.translatedText.trim();
      if (!text) continue;
      const startPos = Math.min(sp.from, docLen);
      const innerPos = sp.to > sp.from ? Math.min(sp.from + 1, docLen) : startPos;
      const startCoords = this.view.coordsAtPos(startPos, 1);
      const innerCoords = this.view.coordsAtPos(innerPos, -1);
      if (!startCoords && !innerCoords) continue;
      const rawLeft = Math.max(
        0,
        Math.round((startCoords ?? innerCoords)!.left - contentLeft)
      );
      const transSource: "dict" | "api" =
        sp.source === "dict"
          ? "dict"
          : sp.source
          ? "api"
          : sp.kind === "DICT_TAG"
          ? "dict"
          : "api";
      measured.push({
        text,
        rawLeft,
        textWidth: Math.ceil(measureTransTextWidth(text, fontSize)),
        pending: sp.pending,
        source: transSource,
      });
    }

    if (measured.length === 0) return undefined;
    measured.sort((a, b) => a.rawLeft - b.rawLeft);

    const MIN_GAP = 8;
    const effectiveRightEdge = Math.max(40, contentWidth - 4);
    const result: AlignedTagItem[] = [];
    let cursorX = 0;

    for (let i = 0; i < measured.length; i++) {
      const item = measured[i];
      const nextRawLeft = i + 1 < measured.length ? measured[i + 1].rawLeft : effectiveRightEdge;
      const left = Math.max(item.rawLeft, cursorX);
      const remainingToEdge = Math.max(20, effectiveRightEdge - left);
      const slotWidth = Math.max(20, nextRawLeft - left - MIN_GAP);
      const reserveForRest = (measured.length - 1 - i) * 28;
      const fairShare =
        i + 1 < measured.length
          ? Math.max(slotWidth, Math.min(item.textWidth + 2, remainingToEdge - reserveForRest))
          : remainingToEdge;
      const maxWidth = Math.max(
        20,
        Math.min(remainingToEdge, Math.max(slotWidth, Math.min(item.textWidth + 2, fairShare)))
      );
      const occupied = Math.min(item.textWidth, maxWidth);

      result.push({
        text: item.text,
        left: Math.round(left),
        maxWidth: Math.round(maxWidth),
        occupiedWidth: Math.ceil(occupied),
        pending: item.pending,
        source: item.source,
      });
      cursorX = left + occupied + MIN_GAP;
    }

    return result;
  }

  private applyInterleavedDeterministic(clearFirst: boolean): void {
    if (this.interleavedEntries.length === 0) {
      return;
    }

    if (this.refineTimer !== null) {
      window.clearTimeout(this.refineTimer);
      this.refineTimer = null;
    }

    const scheduleMeasuredApply = () => {
      this.requestMeasuredLineEndTranslations();
    };

    if (clearFirst) {
      this.lastInterleavedSignature = "";
      this.measuredLines.clear();
      this.view.dispatch({ effects: [setInterleavedTranslationsEffect.of([])] });
      window.requestAnimationFrame(scheduleMeasuredApply);
      return;
    }

    const contentWidth = this.view.contentDOM.getBoundingClientRect().width;
    if (contentWidth > 40) {
      window.requestAnimationFrame(scheduleMeasuredApply);
      return;
    }

    this.refineTimer = window.setTimeout(() => {
      this.refineTimer = null;
      scheduleMeasuredApply();
    }, 32);
  }

  private requestMeasuredLineEndTranslations(onReadComplete?: () => void): void {
    this.view.requestMeasure({
      read: () => {
        onReadComplete?.();
        if (this.interleavedEntries.length === 0 || this.resizeTimer !== null) {
          return null;
        }
        return {
          doc: this.view.state.doc,
          placements: this.computeLineEndPlacements(),
        };
      },
      write: (measured) => {
        if (!measured) return;
        // Never call `view.dispatch()` synchronously inside `measure` (`read` or `write`);
        // defer to a microtask so CM6 finishes its measure cycle first.
        queueMicrotask(() => {
          if (
            this.interleavedEntries.length === 0 ||
            this.resizeTimer !== null ||
            this.view.state.doc !== measured.doc
          ) {
            return;
          }
          this.dispatchPlacementsIfChanged(measured.placements);
        });
      },
    });
  }

  private computeLineEndPlacements(): InterleavedTranslationPlacement[] {
    if (this.interleavedEntries.length === 0) {
      return [];
    }
    const doc = this.view.state.doc;
    const docLen = doc.length;
    const contentRect = this.view.contentDOM.getBoundingClientRect();
    const contentWidth = contentRect.width;
    const splitVisualRows = (tagSpans: TranslatedSpanEntry[]): TranslatedSpanEntry[][] => {
      if (tagSpans.length <= 1) return [tagSpans];
      const rows: TranslatedSpanEntry[][] = [];
      let currentRow: TranslatedSpanEntry[] = [];
      let currentTop: number | null = null;
      for (const sp of tagSpans) {
        const startPos = Math.min(sp.from, docLen);
        const innerPos = sp.to > sp.from ? Math.min(sp.from + 1, docLen) : startPos;
        const coords =
          this.view.coordsAtPos(startPos, 1) ?? this.view.coordsAtPos(innerPos, -1);
        if (!coords) {
          currentRow.push(sp);
          continue;
        }
        if (currentTop === null) {
          currentTop = coords.top;
          currentRow.push(sp);
        } else if (Math.abs(coords.top - currentTop) <= 8) {
          currentRow.push(sp);
        } else {
          if (currentRow.length > 0) rows.push(currentRow);
          currentRow = [sp];
          currentTop = coords.top;
        }
      }
      if (currentRow.length > 0) rows.push(currentRow);
      return rows.length > 0 ? rows : [tagSpans];
    };
    return buildLineEndTranslations(
      doc,
      this.interleavedEntries,
      (tagGroup) => {
        const aligned = this.computeAlignedTagItems(
          tagGroup,
          contentRect.left,
          contentWidth,
          docLen
        );
        if (aligned && tagGroup.length > 0) {
          this.measuredLines.add(tagGroup[0].lineIndex + 1);
        }
        return aligned;
      },
      splitVisualRows
    );
  }

  getText(): string {
    return this.view.state.doc.toString();
  }

  /**
   * Compute viewport anchor coordinates strictly ABOVE the active editing range
   * for the floating editing toolbar.
   */
  getActiveRangeAnchor(halfToolbarWidth = 104): { x: number; y: number; visible: boolean } | null {
    const active = this.getActiveRange();
    if (!active || active.to <= active.from) {
      return null;
    }
    const docLen = this.view.state.doc.length;
    const from = Math.max(0, Math.min(active.from, docLen));
    const to = Math.max(from, Math.min(active.to, docLen));

    const startCoords = this.view.coordsAtPos(from);
    if (!startCoords) {
      return null;
    }
    const endCoords = this.view.coordsAtPos(Math.max(from, to - 1)) ?? startCoords;
    const scrollRect = this.view.scrollDOM.getBoundingClientRect();

    // Hide when the active range's top line is scrolled outside the visible editor viewport
    if (startCoords.top < scrollRect.top - 4 || startCoords.top > scrollRect.bottom) {
      return { x: 0, y: 0, visible: false };
    }

    const sameVisualLine = Math.abs(startCoords.top - endCoords.top) <= 6;
    const rawCenterX = sameVisualLine
      ? (startCoords.left + endCoords.right) / 2
      : startCoords.left + Math.min(halfToolbarWidth, Math.max(40, (scrollRect.right - startCoords.left) / 2));

    const minX = Math.max(halfToolbarWidth + 8, scrollRect.left + halfToolbarWidth);
    const maxX = Math.min(window.innerWidth - halfToolbarWidth - 8, scrollRect.right - halfToolbarWidth);
    const clampedX =
      minX <= maxX
        ? Math.max(minX, Math.min(rawCenterX, maxX))
        : Math.max(halfToolbarWidth + 8, Math.min(rawCenterX, window.innerWidth - halfToolbarWidth - 8));

    const anchorY = Math.max(48, Math.round(startCoords.top) - 8);
    return {
      x: Math.round(clampedX),
      y: anchorY,
      visible: true,
    };
  }

  getSelectedOrActiveText(): { text: string; range: TextRange | null } {
    const sel = this.view.state.selection.main;
    if (sel.to > sel.from) {
      return {
        text: this.view.state.doc.sliceString(sel.from, sel.to),
        range: { from: sel.from, to: sel.to },
      };
    }
    const active = this.getActiveRange();
    if (active && active.to > active.from) {
      return {
        text: this.view.state.doc.sliceString(active.from, active.to),
        range: active,
      };
    }
    return { text: this.getText(), range: null };
  }

  /**
   * External reload / node switch: replace full document without polluting undo history or emitting commit.
   */
  setText(newText: string): void {
    this.closeAutocomplete();
    this.opts.commitTracker.resetBaseline(newText);
    this.view.dispatch({
      changes: { from: 0, to: this.view.state.doc.length, insert: newText },
      selection: { anchor: Math.min(this.view.state.selection.main.head, newText.length) },
      effects: [setActiveRangeEffect.of(null)],
      annotations: [
        Transaction.addToHistory.of(false),
        skipActiveRangeSyncAnnotation.of(true),
      ],
    });
  }

  /**
   * Discrete full-document command (format, applyDiff) with isolated undo step.
   */
  replaceDocDiscrete(
    newText: string,
    reason: CommitReason = "discrete_command"
  ): boolean {
    if (this.readOnly) return false;
    const current = this.getText();
    if (newText === current) {
      return false;
    }
    this.closeAutocomplete();
    this.view.dispatch({
      changes: { from: 0, to: this.view.state.doc.length, insert: newText },
      selection: { anchor: Math.min(this.view.state.selection.main.head, newText.length) },
      annotations: [
        isolateHistory.of("full"),
        commitReasonAnnotation.of(reason),
      ],
    });
    return true;
  }

  replaceActiveRangeLive(newSlice: string): boolean {
    if (this.readOnly) return false;
    const active = this.getActiveRange();
    if (!active) return false;
    const docLen = this.view.state.doc.length;
    const from = Math.max(0, Math.min(active.from, docLen));
    const to = Math.max(from, Math.min(active.to, docLen));
    const nextRange: TextRange = { from, to: from + newSlice.length };

    this.view.dispatch({
      changes: { from, to, insert: newSlice },
      effects: [setActiveRangeEffect.of(nextRange)],
      annotations: [skipActiveRangeSyncAnnotation.of(true)],
    });
    this.selectionStack = [nextRange];
    this.syncDecorations(nextRange);
    return true;
  }

  expandSelection(): boolean {
    const active = this.getActiveRange();
    if (!active) return false;
    const expanded = expandSelectionRange(this.lastCst, active);
    if (!expanded) return false;
    if (this.selectionStack.length === 0) {
      this.selectionStack.push(active);
    }
    this.selectionStack.push(expanded);
    this.syncDecorations(expanded);
    return true;
  }

  shrinkSelection(): boolean {
    if (this.selectionStack.length <= 1) {
      return false;
    }
    this.selectionStack.pop();
    const shrunk = this.selectionStack[this.selectionStack.length - 1] ?? null;
    this.syncDecorations(shrunk);
    return Boolean(shrunk);
  }

  toggleMuteActive(): boolean {
    if (this.readOnly) return false;
    const active = this.getActiveRange();
    if (!active || active.to <= active.from) return false;
    const cur = this.getText();
    const { text, newRange } = toggleInlineMute(cur, active);
    const replacement = text.slice(newRange.from, newRange.to);
    this.view.dispatch({
      changes: { from: active.from, to: active.to, insert: replacement },
      selection: { anchor: newRange.to },
      effects: [setActiveRangeEffect.of(newRange)],
      annotations: [
        isolateHistory.of("full"),
        skipActiveRangeSyncAnnotation.of(true),
        commitReasonAnnotation.of("discrete_command"),
      ],
    });
    this.selectionStack = [newRange];
    this.syncDecorations(newRange);
    return true;
  }

  adjustWeightActive(delta: number): boolean {
    if (this.readOnly) return false;
    const active = this.getActiveRange();
    if (!active || active.to <= active.from) return false;
    const cur = this.getText();
    const { text, newRange } = adjustWeight(cur, active, delta);
    const replacement = text.slice(newRange.from, newRange.to);
    this.view.dispatch({
      changes: { from: active.from, to: active.to, insert: replacement },
      selection: { anchor: newRange.to },
      effects: [setActiveRangeEffect.of(newRange)],
      annotations: [
        isolateHistory.of("full"),
        skipActiveRangeSyncAnnotation.of(true),
        commitReasonAnnotation.of("discrete_command"),
      ],
    });
    this.selectionStack = [newRange];
    this.syncDecorations(newRange);
    return true;
  }

  deleteActive(): boolean {
    if (this.readOnly) return false;
    const active = this.getActiveRange();
    if (!active || active.to <= active.from) return false;
    this.view.dispatch({
      changes: { from: active.from, to: active.to, insert: "" },
      selection: { anchor: active.from },
      effects: [setActiveRangeEffect.of(null)],
      annotations: [
        isolateHistory.of("full"),
        skipActiveRangeSyncAnnotation.of(true),
        commitReasonAnnotation.of("discrete_command"),
      ],
    });
    this.selectionStack = [];
    this.syncDecorations(null);
    return true;
  }

  refreshSpans(pos: number): void {
    this.lastCst = parsePromptCst(this.getText(), this.dictKeys);
    const span = findActiveSpanAtPos(this.lastCst, pos);
    const range = span ? { from: span.from, to: span.to } : null;
    this.selectionStack = range ? [range] : [];
    this.syncDecorations(range);
    this.opts.onCstChange?.(this.lastCst);
  }

  private syncDecorations(activeRange: TextRange | null): void {
    const doc = this.view.state.doc;
    const docLen = doc.length;
    const muteRanges = this.lastCst.spans
      .filter((s) => s.kind === "MUTE_BLOCK")
      .map((s) => ({ from: s.from, to: s.to }));
    const sourceRanges: SourceRange[] = this.lastCst.spans
      .filter((s) => s.kind === "DICT_TAG" || s.kind === "UNKNOWN_TAG" || s.kind === "SENTENCE")
      .map((s) => {
        if (s.kind === "SENTENCE") {
          return { from: s.from, to: s.to, kind: "sentence" as const };
        }
        let to = s.to;
        if (to < docLen && /[,，]/.test(doc.sliceString(to, to + 1))) {
          to += 1;
        }
        return {
          from: s.from,
          to,
          kind: s.kind === "UNKNOWN_TAG" ? ("unknown" as const) : ("dict" as const),
        };
      });
    const duplicateRanges =
      this.view.state.selection.main.empty && this.appearance.highlight_selection_matches
        ? computeDuplicateTagRanges(this.lastCst, activeRange, 100)
        : [];
    this.view.dispatch({
      effects: [
        setActiveRangeEffect.of(activeRange),
        setDuplicateRangesEffect.of(duplicateRanges),
        setMuteRangesEffect.of(muteRanges),
        setSourceRangesEffect.of(sourceRanges),
      ],
    });

    if (!activeRange || activeRange.to <= activeRange.from) {
      this.opts.onActiveSelectionChange?.(null);
      return;
    }

    const matchedSpan = this.lastCst.spans.find(
      (s) => s.from === activeRange.from && s.to === activeRange.to
    );
    let kindLabel = t('tag_block');
    if (matchedSpan) {
      if (matchedSpan.kind === "DICT_TAG") kindLabel = t('dictionary_tag');
      else if (matchedSpan.kind === "UNKNOWN_TAG") kindLabel = t('unknown_tag');
      else if (matchedSpan.kind === "SENTENCE") kindLabel = t('natural_language_sentence');
      else if (matchedSpan.kind === "MUTE_BLOCK") kindLabel = t('muted');
    }
    const rawText = this.view.state.doc.sliceString(activeRange.from, activeRange.to);
    const { weight } = unwrapWeightShell(rawText);
    this.opts.onActiveSelectionChange?.({
      dictionaryTag: matchedSpan?.kind === "DICT_TAG" ? matchedSpan.cleanText : undefined,
      kindLabel,
      range: activeRange,
      rawText,
      weight,
    });
  }

  destroy(): void {
    if (this.refineTimer !== null) window.clearTimeout(this.refineTimer);
    if (this.resizeTimer !== null) window.clearTimeout(this.resizeTimer);
    if (this.undoCommitTimer !== null) window.clearTimeout(this.undoCommitTimer);
    if (this.acTimer !== null) window.clearTimeout(this.acTimer);
    this.acAbort?.abort();
    this.view.dom.removeEventListener("mousedown", this.onEditorMouseDownCapture, true);
    this.resizeObserver?.disconnect();
    this.view.destroy();
  }
}
