import { t } from "@/i18n";
import { history, redo, undo } from "@codemirror/commands";
import {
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
  PromptSpan,
  TextRange,
} from "../types";
import {
  RankedFavoriteItem,
  rankFavoritesForAutocomplete,
} from "../utils/favoritesSort";
import { EditStateMachine } from "./stateMachine";

export interface AlignedTagItem {
  text: string;
  left: number;
  maxWidth: number;
  occupiedWidth: number;
  pending: boolean;
}

export interface InterleavedTranslationPlacement {
  pos: number;
  translatedText: string;
  pending: boolean;
  alignedItems?: AlignedTagItem[];
  isFullBlock?: boolean;
  side?: 1 | -1;
}

let measureCanvasCtx: CanvasRenderingContext2D | null = null;
function measureTransTextWidth(text: string): number {
  if (typeof document === "undefined") {
    return text.length * 12;
  }
  if (!measureCanvasCtx) {
    const canvas = document.createElement("canvas");
    measureCanvasCtx = canvas.getContext("2d");
    if (measureCanvasCtx) {
      measureCanvasCtx.font = '11.5px "Inter", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    }
  }
  if (!measureCanvasCtx) {
    return text.length * 12;
  }
  return measureCanvasCtx.measureText(text).width;
}

class InterleavedTranslationWidget extends WidgetType {
  constructor(
    readonly text: string,
    readonly pending: boolean,
    readonly alignedItems?: AlignedTagItem[],
    readonly isFullBlock = false
  ) {
    super();
  }

  get estimatedHeight(): number {
    if (this.isFullBlock) {
      const lines = Math.max(1, this.text.split("\n").length);
      return lines * 20 + 24;
    }
    return this.alignedItems && this.alignedItems.length > 0 ? 22 : 24;
  }

  eq(other: InterleavedTranslationWidget): boolean {
    if (
      this.text !== other.text ||
      this.pending !== other.pending ||
      this.isFullBlock !== other.isFullBlock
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
        a[i].pending !== b[i].pending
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

    if (this.alignedItems && this.alignedItems.length > 0) {
      const row = document.createElement("div");
      row.className = "vpe-cm-trans-aligned";
      let contentRightEdge = 0;
      for (const item of this.alignedItems) {
        const span = document.createElement("span");
        span.className = item.pending
          ? "vpe-cm-trans-tag is-pending"
          : "vpe-cm-trans-tag";
        span.style.left = `${item.left}px`;
        span.style.maxWidth = `${item.maxWidth}px`;
        span.textContent = item.text;
        span.title = item.text;
        row.appendChild(span);
        contentRightEdge = Math.max(contentRightEdge, item.left + item.occupiedWidth);
      }
      row.style.width = `${Math.max(16, Math.ceil(contentRightEdge) + 4)}px`;
      outer.appendChild(row);
      return outer;
    }

    const inner = document.createElement("div");
    inner.className = this.pending
      ? "vpe-cm-trans-line is-pending"
      : "vpe-cm-trans-line";
    inner.textContent = this.text;
    outer.appendChild(inner);
    return outer;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

class TrailingBlankLineWidget extends WidgetType {
  get estimatedHeight(): number {
    return 26;
  }

  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const el = document.createElement("div");
    el.className = "vpe-cm-trailing-blank";
    el.setAttribute("contenteditable", "false");
    el.setAttribute("aria-hidden", "true");
    return el;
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
  const lastLine = doc.line(doc.lines);
  if (doc.length > 0 && lastLine.text.trim().length > 0) {
    decos.push(
      Decoration.widget({
        widget: new TrailingBlankLineWidget(),
        block: true,
        side: 2,
      }).range(doc.length)
    );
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

const setActiveRangeEffect = StateEffect.define<TextRange | null>();
const setMuteRangesEffect = StateEffect.define<TextRange[]>();
type SourceRange = TextRange & { sentence: boolean };
const setSourceRangesEffect = StateEffect.define<SourceRange[]>();
const setInterleavedTranslationsEffect = StateEffect.define<InterleavedTranslationPlacement[]>();

const activeRangeField = StateField.define<TextRange | null>({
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
        sentence: r.sentence,
        from: tr.changes.mapPos(r.from, 1),
        to: tr.changes.mapPos(r.to, -1),
      }));
    }
    return value;
  },
});

const decorationsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decos, tr) {
    let shouldRebuild = false;
    for (const effect of tr.effects) {
      if (
        effect.is(setActiveRangeEffect) ||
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
        marks.push(
          Decoration.mark({ class: trRange.sentence ? "vpe-cm-sentence" : "vpe-cm-tag-nowrap" }).range(trRange.from, trRange.to)
        );
      }
    }

    const range = tr.state.field(activeRangeField, false);
    if (range && range.to > range.from && range.to <= docLen) {
      // Never allow an active dashed editing box (`vpe-cm-active-inline`) to bleed across a real `\n`!
      // And unless the user explicitly expanded to a multi-tag `TAG_BLOCK`, clamp an individual span's
      // dashed box at any mid-line interleaved translation block widget so it never wraps around
      // the next visual row's content.
      const doc = tr.state.doc;
      const headPos = Math.max(
        range.from,
        Math.min(tr.state.selection.main.head, range.to)
      );
      const headLine = doc.lineAt(headPos);
      let clampedFrom = Math.max(range.from, headLine.from);
      let clampedTo = Math.min(range.to, headLine.to);

      const isExplicitExpandedTagBlock =
        clampedTo > clampedFrom &&
        /,|，/.test(doc.sliceString(clampedFrom, clampedTo)) &&
        !/[.!?。！？]/.test(doc.sliceString(clampedFrom, clampedTo));

      const interleaved = tr.state.field(interleavedTranslationsField, false);
      if (
        !isExplicitExpandedTagBlock &&
        interleaved &&
        interleaved !== Decoration.none &&
        clampedTo > clampedFrom
      ) {
        interleaved.between(clampedFrom, clampedTo, (wPos, _wTo, value) => {
          const widget = value.spec?.widget as InterleavedTranslationWidget | undefined;
          if (widget?.isFullBlock) return;
          if (wPos > clampedFrom && wPos < clampedTo) {
            if (headPos <= wPos) {
              clampedTo = Math.min(clampedTo, wPos);
            } else {
              clampedFrom = Math.max(clampedFrom, wPos);
            }
          }
        });
        while (
          clampedTo > clampedFrom &&
          /[,， \t]/.test(doc.sliceString(clampedTo - 1, clampedTo))
        ) {
          clampedTo -= 1;
        }
        while (
          clampedFrom < clampedTo &&
          /[,， \t]/.test(doc.sliceString(clampedFrom, clampedFrom + 1))
        ) {
          clampedFrom += 1;
        }
      }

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

const interleavedTranslationsField = StateField.define<DecorationSet>({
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
                Boolean(item.isFullBlock)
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
      // Keep non-full-block line-end / visual-line-break translation widgets anchored at the end
      // of the upper line whenever text or a newline is inserted or deleted at their anchor position:
      // - If `\n` (or `text + \n`) is inserted at `from`, place the widget right BEFORE `\n` (`side: 1`)
      //   so the upper line's translation stays beneath the upper line instead of jumping below `\n`.
      // - If text WITHOUT `\n` is inserted at `from` (e.g. typing a new tag after `green eyes,` right
      //   at the interleaved visual-row break), map with `assoc = 1` so the widget moves to the END
      //   of the newly inserted text (e.g. after `x, `) and the new tag stays on the upper line
      //   instead of being pushed onto the next line below the widget!
      // - If a trailing `\n` starting right at `from` is deleted (e.g. blur cleanup of temporary
      //   trailing blank line `[N, N+1)`), keep the upper line's widget anchored at `fromB` instead
      //   of letting `decos.map(tr.changes)` drop the `side: 1` point widget at the deletion boundary.
      const preNewlineAnchors = new Map<number, number>();
      const nonNewlineChangeEnds = new Map<number, number>();
      const deletedNewlineBoundaryAnchors = new Map<number, number>();
      tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
        if (inserted.length > 0) {
          const str = inserted.toString();
          const nlIdx = str.indexOf("\n");
          if (nlIdx !== -1) {
            preNewlineAnchors.set(toA, fromB + nlIdx);
            if (fromA !== toA) {
              preNewlineAnchors.set(fromA, fromB + nlIdx);
            }
          } else {
            nonNewlineChangeEnds.set(fromA, toB);
            if (toA !== fromA) {
              nonNewlineChangeEnds.set(toA, toB);
            }
          }
        } else if (toA > fromA) {
          const removedStart = tr.startState.doc.sliceString(fromA, Math.min(fromA + 1, toA));
          if (removedStart === "\n") {
            deletedNewlineBoundaryAnchors.set(fromA, fromB);
          }
        }
      });
      if (
        preNewlineAnchors.size > 0 ||
        nonNewlineChangeEnds.size > 0 ||
        deletedNewlineBoundaryAnchors.size > 0
      ) {
        const rebuilt: Array<
          ReturnType<typeof Decoration.widget>["range"] extends (...a: never[]) => infer R
            ? R
            : never
        > = [];
        decos.between(0, tr.startState.doc.length, (from, _to, value) => {
          const widget = value.spec?.widget as InterleavedTranslationWidget | undefined;
          const isFullBlock = Boolean(widget?.isFullBlock);
          const side = typeof value.spec?.side === "number" ? value.spec.side : 1;
          const targetBeforeNl = preNewlineAnchors.get(from);
          if (!isFullBlock && targetBeforeNl !== undefined && widget) {
            rebuilt.push(
              Decoration.widget({
                widget,
                block: true,
                side: 1,
              }).range(Math.max(0, Math.min(targetBeforeNl, tr.state.doc.length)))
            );
            return;
          }
          const targetAfterInsert = nonNewlineChangeEnds.get(from);
          if (!isFullBlock && targetAfterInsert !== undefined) {
            rebuilt.push(
              value.range(Math.max(0, Math.min(targetAfterInsert, tr.state.doc.length)))
            );
            return;
          }
          const targetAfterDeletedNl = deletedNewlineBoundaryAnchors.get(from);
          if (!isFullBlock && targetAfterDeletedNl !== undefined && widget) {
            rebuilt.push(
              Decoration.widget({
                widget,
                block: true,
                side: 1,
              }).range(Math.max(0, Math.min(targetAfterDeletedNl, tr.state.doc.length)))
            );
            return;
          }
          const mappedPos = tr.changes.mapPos(from, side >= 0 ? 1 : -1);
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
    word_wrap: raw?.word_wrap ?? DEFAULT_EDITOR_APPEARANCE.word_wrap,
    bracket_matching: raw?.bracket_matching ?? DEFAULT_EDITOR_APPEARANCE.bracket_matching,
    highlight_selection_matches:
      raw?.highlight_selection_matches ?? DEFAULT_EDITOR_APPEARANCE.highlight_selection_matches,
    vscode_chrome_style: raw?.vscode_chrome_style ?? DEFAULT_EDITOR_APPEARANCE.vscode_chrome_style,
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

const activeLineSlicesPlugin = ViewPlugin.fromClass(
  class {
    private activeEls = new Set<HTMLElement>();
    private rafId: number | null = null;
    private destroyed = false;

    constructor(private view: EditorView) {
      this.scheduleSync();
    }

    update(update: ViewUpdate) {
      const interleavedChanged = update.transactions.some((tr) =>
        tr.effects.some((e) => e.is(setInterleavedTranslationsEffect))
      );
      if (
        update.selectionSet ||
        update.docChanged ||
        update.viewportChanged ||
        update.focusChanged ||
        update.geometryChanged ||
        interleavedChanged
      ) {
        this.scheduleSync();
      }
    }

    private scheduleSync() {
      if (this.rafId !== null) return;
      this.rafId = window.requestAnimationFrame(() => {
        this.rafId = null;
        if (!this.destroyed) {
          this.sync();
        }
      });
    }

    private sync() {
      const nextEls = new Set<HTMLElement>();
      if (this.view.hasFocus) {
        const doc = this.view.state.doc;
        const activeLineFroms = new Set<number>();
        for (const range of this.view.state.selection.ranges) {
          activeLineFroms.add(doc.lineAt(range.head).from);
        }

        if (activeLineFroms.size > 0) {
          const children = this.view.contentDOM.children;
          for (let i = 0; i < children.length; i++) {
            const child = children[i];
            if (!(child instanceof HTMLElement) || !child.classList.contains("cm-line")) {
              continue;
            }
            try {
              const pos = this.view.posAtDOM(child, 0);
              if (pos >= 0 && pos <= doc.length && activeLineFroms.has(doc.lineAt(pos).from)) {
                nextEls.add(child);
              }
            } catch {
              // ignore unmapped DOM nodes
            }
          }
        }
      }

      for (const el of this.activeEls) {
        if (!nextEls.has(el)) {
          el.classList.remove("vpe-cm-active-line-slice");
        }
      }
      for (const el of nextEls) {
        if (!el.classList.contains("vpe-cm-active-line-slice")) {
          el.classList.add("vpe-cm-active-line-slice");
        }
      }
      this.activeEls = nextEls;
    }

    destroy() {
      this.destroyed = true;
      if (this.rafId !== null) {
        window.cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      for (const el of this.activeEls) {
        el.classList.remove("vpe-cm-active-line-slice");
      }
      this.activeEls.clear();
    }
  }
);

export interface CmEditorOptions {
  parent: HTMLElement;
  initialText: string;
  api: VpeApiClient;
  fsm: EditStateMachine;
  dictKeys: Set<string>;
  appearance?: Partial<EditorAppearanceConfig>;
  getReplaceUnderscore: () => boolean;
  getAutoSpaceAfterComma?: () => boolean;
  getFavorites?: () => FavoriteItem[];
  getFavoritesConfig?: () => FavoritesConfig | undefined;
  onFavoriteUsed?: (item: FavoriteItem) => void;
  isInternalToolbarElement: (el: EventTarget | null) => boolean;
  onCstChange?: (cst: PromptCst) => void;
  onActiveSelectionChange?: (info: ActiveSelectionInfo | null) => void;
  onAutocompleteChange?: (state: AutocompleteState) => void;
  onLayoutChange?: () => void;
}

export class VisualPromptCmEditor {
  readonly view: EditorView;
  private dictKeys: Set<string>;
  private lastCst: PromptCst;
  private suppressDocEvent = false;
  private interleavedEntries: TranslatedSpanEntry[] = [];
  private lastInterleavedSignature = "";
  private lastOuterWidth = 0;
  private resizeObserver: ResizeObserver | null = null;
  private refineTimer: number | null = null;
  private resizeTimer: number | null = null;
  private acTimer: number | null = null;
  private acAbort: AbortController | null = null;
  private acSeq = 0;
  private lastInputWasBareComma = false;
  private lastCommaPos = -1;
  private tempNewlinePos: number | null = null;
  private tempNewlineRestoreSpace = false;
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
  private replayingMouseClick = false;
  private cancelMouseGesture: (() => void) | null = null;
  private readonly onScrollerMouseMove: (event: MouseEvent) => void;
  private readonly onScrollerMouseLeave: () => void;
  private tailHoverEl: HTMLDivElement | null = null;
  private readonly activeLineComp = new Compartment();
  private readonly activeLineGutterComp = new Compartment();
  private readonly lineNumbersComp = new Compartment();
  private readonly wordWrapComp = new Compartment();
  private readonly bracketMatchComp = new Compartment();
  private readonly selectionMatchComp = new Compartment();
  private appearance: EditorAppearanceConfig;

  constructor(private opts: CmEditorOptions) {
    this.dictKeys = opts.dictKeys;
    this.lastCst = parsePromptCst(opts.initialText, this.dictKeys);
    this.appearance = normalizeAppearance(opts.appearance);
    opts.parent.classList.toggle("vpe-vscode-chrome", this.appearance.vscode_chrome_style);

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
        key: "Delete",
        run: (view) => {
          const sel = view.state.selection.main;
          if (sel.from !== sel.to) {
            return false;
          }
          const pos = sel.head;
          const doc = view.state.doc;
          // Prevent Delete at the end of a non-empty real line from eating `\n` and pulling
          // the next line into the current line.
          const curLine = doc.lineAt(pos);
          if (pos === curLine.to && pos < doc.length && curLine.text.trim().length > 0) {
            return true;
          }
          const active = opts.fsm.getActiveRange();
          if (!active || active.to <= active.from) {
            return false;
          }
          if (pos >= active.to && pos < doc.length) {
            const ahead = doc.sliceString(pos, Math.min(doc.length, pos + 4));
            // Prevent Delete from eating the delimiter (`,` / `，` / `\n`) at the end of the active
            // editing range and accidentally merging the next tag or sentence into it.
            if (/^[ \t]*(?:[,，]|\n)/.test(ahead)) {
              return true;
            }
          }
          return false;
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
        key: "Mod-z",
        run: (view) => {
          if (opts.fsm.getMode() === "RANGE_EDITING") {
            return undo(view);
          }
          const prev = opts.fsm.undoDocument();
          if (prev !== null) {
            this.replaceDocSilently(prev);
            return true;
          }
          return false;
        },
      },
      {
        key: "Mod-y",
        run: (view) => {
          if (opts.fsm.getMode() === "RANGE_EDITING") {
            return redo(view);
          }
          const next = opts.fsm.redoDocument();
          if (next !== null) {
            this.replaceDocSilently(next);
            return true;
          }
          return false;
        },
      },
    ]);

    const state = EditorState.create({
      doc: opts.initialText,
      extensions: [
        this.lineNumbersComp.of(this.appearance.show_line_numbers ? lineNumbers() : []),
        this.activeLineComp.of(
          this.appearance.highlight_active_line
            ? [highlightActiveLine(), activeLineSlicesPlugin]
            : []
        ),
        this.activeLineGutterComp.of(
          this.appearance.highlight_active_line_gutter ? highlightActiveLineGutter() : []
        ),
        this.bracketMatchComp.of(this.appearance.bracket_matching ? bracketMatchPlugin : []),
        this.selectionMatchComp.of(
          this.appearance.highlight_selection_matches ? selectionMatchPlugin : []
        ),
        history(),
        drawSelection({ cursorBlinkRate: 900 }),
        activeRangeField,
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

          const prevDocStr = tr.startState.doc.toString();

          // Hard guard: if the selection before typing was collapsed (`empty`) and the browser's
          // contenteditable / IME `beforeinput` accidentally included a real `\n` in `[replaceFrom, replaceTo]`
          // (which eats the real newline and makes the next real line's line number vanish!),
          // NEVER allow typing a normal character to delete `\n`! Clamp `replaceTo` before `\n`.
          if (
            tr.startState.selection.main.empty &&
            replaceTo > replaceFrom &&
            !/[\n\r]/.test(insertText)
          ) {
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

          if (
            replaceFrom !== replaceTo ||
            replaceFrom <= 0 ||
            /[\n\r,，]/.test(insertText) ||
            !insertText.trim()
          ) {
            return tr;
          }
          const insertFrom = replaceFrom;
          const lineStartIdx = prevDocStr.lastIndexOf("\n", insertFrom - 1) + 1;
          const lineEndRaw = prevDocStr.indexOf("\n", insertFrom);
          const lineEndIdx = lineEndRaw === -1 ? prevDocStr.length : lineEndRaw;

          // Strictly restrict `nextSent` to the SAME real logical line (`s.to <= lineEndIdx`)!
          const nextSent = this.lastCst.spans.find((s) => {
            if (s.kind !== "SENTENCE") return false;
            if (s.from < insertFrom || s.to > lineEndIdx) return false;
            const gap = prevDocStr.slice(insertFrom, s.from);
            return /^[ \t]*$/.test(gap);
          });

          const beforeOnLine = prevDocStr.slice(lineStartIdx, insertFrom);
          const afterComma = /[,，][ \t]*$/.test(beforeOnLine);

          // Case A: Typing after a tag comma right before a same-logical-line SENTENCE -> split with `\n`
          if (nextSent && afterComma) {
            const shouldSpace = this.opts.getAutoSpaceAfterComma?.() ?? true;
            const prefix = /[,，]$/.test(beforeOnLine) && shouldSpace ? " " : "";
            return {
              changes: {
                from: insertFrom,
                to: nextSent.from,
                insert: `${prefix}${insertText}\n`,
              },
              selection: EditorSelection.cursor(
                insertFrom + prefix.length + insertText.length,
                1
              ),
              userEvent: tr.annotation(Transaction.userEvent),
            };
          }

          // Case B: Typing at the exact visual-row break (`insertFrom < lineEndIdx`, NEVER at a real `\n`!)
          // where an upper visual row had NO trailing comma and sits right before an interleaved
          // visual-row break widget or same-line SENTENCE -> insert leading `, ` and trailing separator
          // ONCE on the first character, then restore normal `assoc: 1` so subsequent characters
          // (`a` -> `ab` -> `abs`) append normally without EVER inserting `, ` inside `ab, s`!
          const startSel = tr.startState.selection.main;
          if (
            !afterComma &&
            insertFrom < lineEndIdx &&
            startSel.empty &&
            startSel.assoc < 0 &&
            beforeOnLine.trim().length > 0
          ) {
            const startInterleaved = tr.startState.field(interleavedTranslationsField, false);
            let atMidLineInterleavedBreak = false;
            if (startInterleaved && startInterleaved !== Decoration.none) {
              startInterleaved.between(insertFrom, insertFrom, (wFrom, _wTo, value) => {
                const w = value.spec?.widget as InterleavedTranslationWidget | undefined;
                const wSide = typeof value.spec?.side === "number" ? value.spec.side : 1;
                // Only mid-line soft-wrap widgets have `side < 0`; real line-end widgets have `side: 1`!
                if (!w?.isFullBlock && wSide < 0 && wFrom === insertFrom) {
                  atMidLineInterleavedBreak = true;
                }
              });
            }
            if (atMidLineInterleavedBreak || nextSent) {
              const shouldSpace = this.opts.getAutoSpaceAfterComma?.() ?? true;
              const leadSep = shouldSpace ? ", " : ",";
              if (nextSent) {
                return {
                  changes: {
                    from: insertFrom,
                    to: nextSent.from,
                    insert: `${leadSep}${insertText}\n`,
                  },
                  selection: EditorSelection.cursor(
                    insertFrom + leadSep.length + insertText.length,
                    1
                  ),
                  userEvent: tr.annotation(Transaction.userEvent),
                };
              }
              const trailSep = shouldSpace ? ", " : ",";
              return {
                changes: {
                  from: insertFrom,
                  to: insertFrom,
                  insert: `${leadSep}${insertText}${trailSep}`,
                },
                selection: EditorSelection.cursor(
                  insertFrom + leadSep.length + insertText.length,
                  1
                ),
                userEvent: tr.annotation(Transaction.userEvent),
              };
            }
          }

          // Case C: Typing after a tag comma right before ANY existing next tag on the SAME real line
          // (`insertFrom < lineEndIdx`, outside natural-language SENTENCE spans) -> auto-insert trailing
          // `, ` delimiter ONCE so typing a new tag after a comma never merges into the following tag,
          // and place caret with normal `assoc: 1` before the new `, ` so subsequent keys (`b`, `s`)
          // just type `abs, `!
          const enclosingSentence = this.lastCst.spans.find(
            (s) => s.kind === "SENTENCE" && insertFrom > s.from && insertFrom <= s.to
          );
          const editingTagStart = this.opts.fsm.getActiveRange()?.from === insertFrom;
          if (afterComma && insertFrom < lineEndIdx && !enclosingSentence && !editingTagStart) {
            const nextNonSpaceMatch = prevDocStr
              .slice(insertFrom, lineEndIdx)
              .match(/^[ \t]*([^\s,，])/);
            if (nextNonSpaceMatch) {
              const gapLen = nextNonSpaceMatch[0].length - 1;
              const nextTokenStart = insertFrom + gapLen;
              const shouldSpace = this.opts.getAutoSpaceAfterComma?.() ?? true;
              const prefix = /[,，]$/.test(beforeOnLine) && shouldSpace ? " " : "";
              const sep = shouldSpace ? ", " : ",";
              return {
                changes: {
                  from: insertFrom,
                  to: nextTokenStart,
                  insert: `${prefix}${insertText}${sep}`,
                },
                selection: EditorSelection.cursor(
                  insertFrom + prefix.length + insertText.length,
                  1
                ),
                userEvent: tr.annotation(Transaction.userEvent),
              };
            }
          }

          return tr;
        }),
        customKeymap,
        this.wordWrapComp.of(this.appearance.word_wrap ? EditorView.lineWrapping : []),
        EditorView.domEventHandlers({
          compositionstart: () => {
            opts.fsm.setComposing(true);
            return false;
          },
          compositionend: () => {
            opts.fsm.setComposing(false);
            return false;
          },
          focus: () => {
            this.lastInputWasBareComma = false;
            this.lastCommaPos = -1;
            if (this.tailHoverEl) {
              this.tailHoverEl.style.opacity = "0";
            }
            const selMain = this.view.state.selection.main;
            const headPos = selMain.head;
            const docStr = this.view.state.doc.toString();
            const lineStart = docStr.lastIndexOf("\n", Math.max(0, headPos - 1)) + 1;
            const beforeCaret = docStr.slice(lineStart, headPos);
            // A blank row tail may share its offset with the next tag's first letter.
            // Ordinary text clicks can also have negative affinity at that letter.
            const interleaved = this.view.state.field(interleavedTranslationsField, false);
            let atMidLineInterleavedBreak = false;
            if (selMain.assoc < 0 && interleaved && interleaved !== Decoration.none) {
              interleaved.between(headPos, headPos, (wFrom, _wTo, value) => {
                const w = value.spec?.widget as InterleavedTranslationWidget | undefined;
                const wSide = typeof value.spec?.side === "number" ? value.spec.side : 1;
                if (!w?.isFullBlock && wSide < 0 && wFrom === headPos) {
                  atMidLineInterleavedBreak = true;
                }
              });
            }
            if (
              selMain.assoc < 0 &&
              (atMidLineInterleavedBreak || (this.replayingMouseClick && /[,，][ \t]*$/.test(beforeCaret)))
            ) {
              this.lastCst = parsePromptCst(docStr, this.dictKeys);
              this.opts.fsm.setActiveRange(null, true);
              this.syncDecorations(null);
              this.opts.onCstChange?.(this.lastCst);
              return false;
            }
            this.refreshSpans(headPos);
            return false;
          },
          blur: (event) => {
            const related = (event as FocusEvent).relatedTarget;
            const isToolbar = opts.isInternalToolbarElement(related);
            const isInsideHost = Boolean(related instanceof Node && opts.parent.contains(related));
            if (!isToolbar && !isInsideHost) {
              this.closeAutocomplete();
              this.maybeInsertSpaceAfterBareComma();
              this.cleanupUnusedTrailingNewline();
              opts.fsm.onBlur(false);
              this.clearActiveSelection();
            }
            return false;
          },
        }),
        EditorView.updateListener.of((update) => {
          if (update.geometryChanged) {
            opts.onLayoutChange?.();
            if (this.acState.open) {
              this.refreshAutocompleteAnchor();
            }
          }
          if (this.suppressDocEvent) {
            return;
          }
          const pos = update.state.selection.main.head;
          if (update.docChanged) {
            this.tempNewlinePos = null;
            this.tempNewlineRestoreSpace = false;
            // Detect whether this edit was purely inserting a single bare comma (`,` or `，`)
            let changeCount = 0;
            let bareComma = false;
            update.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
              changeCount += 1;
              if (fromA === toA && inserted.length === 1 && /[,，]/.test(inserted.toString())) {
                bareComma = true;
              }
            });

            if (changeCount === 1 && bareComma) {
              this.lastInputWasBareComma = true;
              this.lastCommaPos = pos;
            } else {
              this.lastInputWasBareComma = false;
              this.lastCommaPos = -1;
            }

            // If this edit inserted a trailing `,` / `, ` delimiter after the caret (e.g. Case B
            // auto-isolating a newly typed tag before the next tag on the same logical line),
            // flag `lastInputWasBareComma` ONLY when no trailing space was included; here `sep`
            // already handled spacing.
            const text = update.state.doc.toString();
            this.lastCst = parsePromptCst(text, this.dictKeys);
            const span = findActiveSpanAtPos(this.lastCst, pos);
            const range = span ? { from: span.from, to: span.to } : null;
            opts.fsm.onTextInput(text, range);
            this.syncDecorations(range);
            opts.onCstChange?.(this.lastCst);
            this.scheduleAutocompleteQuery(false);
          } else if (update.selectionSet) {
            if (
              this.tempNewlinePos !== null &&
              pos !== this.tempNewlinePos &&
              pos !== this.tempNewlinePos + 1
            ) {
              this.cleanupUnusedTrailingNewline();
            }
            if (pos !== this.lastCommaPos) {
              this.lastInputWasBareComma = false;
              this.lastCommaPos = -1;
            }
            const selMain = update.state.selection.main;
            const interleaved = update.state.field(interleavedTranslationsField, false);
            let atMidLineInterleavedBreak = false;
            if (selMain.empty && selMain.assoc < 0 && interleaved && interleaved !== Decoration.none) {
              interleaved.between(pos, pos, (wFrom, _wTo, value) => {
                const w = value.spec?.widget as InterleavedTranslationWidget | undefined;
                const wSide = typeof value.spec?.side === "number" ? value.spec.side : 1;
                if (!w?.isFullBlock && wSide < 0 && wFrom === pos) {
                  atMidLineInterleavedBreak = true;
                }
              });
            }
            const isVisualRowEndBeforeNextSpan =
              selMain.empty &&
              selMain.assoc < 0 &&
              atMidLineInterleavedBreak;
            const span = isVisualRowEndBeforeNextSpan ? null : findActiveSpanAtPos(this.lastCst, pos);
            const range = span ? { from: span.from, to: span.to } : null;
            opts.fsm.onCursorMove(pos, range);
            this.syncDecorations(opts.fsm.getActiveRange());
            if (this.acState.open && (pos < this.acState.from || pos > this.acState.to)) {
              this.closeAutocomplete();
            }
          }
        }),
      ],
    });

    this.view = new EditorView({ state, parent: opts.parent });
    this.syncDecorations(null);

    this.onEditorMouseDownCapture = (event: MouseEvent) => {
      // Only intercept primary-button clicks when the editor already has content
      if (event.button !== 0 || this.view.state.doc.length === 0) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (!target) {
        return;
      }
      // Do not interfere with scrollbar interaction
      const scrollRect = this.view.scrollDOM.getBoundingClientRect();
      if (
        event.clientX >= scrollRect.left + this.view.scrollDOM.clientWidth ||
        event.clientY >= scrollRect.top + this.view.scrollDOM.clientHeight
      ) {
        return;
      }
      if (!this.replayingMouseClick && event.detail === 1 && !event.shiftKey) {
        const pos = this.view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
        const coords = pos === null ? null : this.view.coordsAtPos(pos, -1);
        const isBlank = target === this.view.contentDOM ||
          target === this.view.scrollDOM || target === this.view.dom ||
          Boolean(target.closest(".vpe-cm-trailing-blank, .vpe-cm-trans-wrap"));
        // posAtCoords snaps to the nearest caret. The left half of a glyph can
        // therefore be several pixels to its right without being blank space.
        // Leave text presses to CodeMirror, including its native drag selection.
        const line = target.closest(".cm-line");
        let isLineTail = false;
        if (line && !isBlank && coords && event.clientX > coords.right + 1) {
          const range = document.createRange();
          range.selectNodeContents(line);
          const rowY = (coords.top + coords.bottom) / 2;
          isLineTail = !Array.from(range.getClientRects()).some(rect =>
            rect.top <= rowY && rowY <= rect.bottom && rect.right >= event.clientX - 1
          );
        }
        if (isBlank || isLineTail) {
          event.preventDefault();
          event.stopPropagation();
          this.cancelMouseGesture?.();
          const anchor = pos ?? this.view.state.doc.length;
          let dragging = false;
          const move = (moveEvent: MouseEvent) => {
            if (!dragging && Math.hypot(
              moveEvent.clientX - event.clientX,
              moveEvent.clientY - event.clientY
            ) < 4) return;
            dragging = true;
            moveEvent.preventDefault();
            const head = this.view.posAtCoords({
              x: moveEvent.clientX, y: moveEvent.clientY,
            }, false);
            if (head === null) return;
            this.view.focus();
            this.view.dispatch({ selection: { anchor, head } });
          };
          const cleanup = () => {
            window.removeEventListener("mousemove", move, true);
            window.removeEventListener("mouseup", up, true);
            window.removeEventListener("blur", cleanup);
            this.cancelMouseGesture = null;
          };
          const up = () => {
            cleanup();
            if (dragging) return;
            this.replayingMouseClick = true;
            try {
              this.onEditorMouseDownCapture(event);
            } finally {
              this.replayingMouseClick = false;
            }
          };
          this.cancelMouseGesture = cleanup;
          window.addEventListener("mousemove", move, true);
          window.addEventListener("mouseup", up, true);
          window.addEventListener("blur", cleanup);
          return;
        }
      }
      // Clicks on the virtual first trailing blank line below content:
      // insert a trailing newline, place the caret on that blank line, and enter editing mode.
      if (target.closest(".vpe-cm-trailing-blank")) {
        event.preventDefault();
        event.stopPropagation();
        this.maybeInsertSpaceAfterBareComma();
        const endPos = this.view.state.doc.length;
        this.suppressDocEvent = true;
        try {
          this.view.dispatch({
            changes: { from: endPos, to: endPos, insert: "\n" },
            selection: { anchor: endPos + 1 },
          });
          this.tempNewlinePos = endPos;
          this.tempNewlineRestoreSpace = false;
          this.lastCst = parsePromptCst(this.view.state.doc.toString(), this.dictKeys);
          opts.fsm.onCursorMove(endPos + 1, null);
          this.syncDecorations(null);
        } finally {
          this.suppressDocEvent = false;
        }
        this.view.focus();
        return;
      }
      // Clicks on actual text lines (.cm-line):
      // 1) If clicking the blank tail of ANY visual line that sits ABOVE a soft-wrapped continuation
      //    (either another tag on the next visual line or a same-logical-line SENTENCE, visually
      //    separated by an interleaved translation widget or soft wrap), place the caret BEFORE the
      //    trailing spaces on the clicked upper visual line (never at the start of the next line's
      //    first tag/sentence), and insert a real '\n' before a same-line SENTENCE or interleaved split.
      // 2) Intercept triple-click to select only the active range.
      if (target.closest(".cm-line")) {
        if (event.detail === 1 && this.replayingMouseClick) {
          const lineEl = target.closest(".cm-line") as HTMLElement;
          const doc = this.view.state.doc;
          let clickedLine = null as ReturnType<typeof doc.lineAt> | null;
          try {
            const domPos = this.view.posAtDOM(lineEl, 0);
            if (domPos >= 0 && domPos <= doc.length) {
              clickedLine = doc.lineAt(domPos);
            }
          } catch {
            // ignore posAtDOM fallback
          }
          if (!clickedLine) {
            const clickPos = this.view.posAtCoords({ x: event.clientX, y: event.clientY });
            if (clickPos !== null) {
              clickedLine = doc.lineAt(clickPos);
            }
          }
          if (!clickedLine) {
            // Fallback for clicks on empty `.cm-line` tail space when an interleaved block widget
            // split the logical line into multiple `.cm-line` slices (where `posAtDOM(lineEl, 0)`
            // throws or `posAtCoords` returns null): probe at the left edge of `.cm-content` on
            // the same vertical `clientY` row!
            const contentLeft = this.view.contentDOM.getBoundingClientRect().left;
            const rowStartPos = this.view.posAtCoords({
              x: contentLeft + 6,
              y: event.clientY,
            });
            if (rowStartPos !== null) {
              clickedLine = doc.lineAt(rowStartPos);
            }
          }
          if (clickedLine) {
            // Find the last span on `clickedLine` at/above `event.clientY` (`lastUpperSpan`) and
            // any continuation span on the SAME logical line below `event.clientY` (`firstLowerSpan`).
            let lastUpperSpan: PromptSpan | null = null;
            let firstLowerSpan: PromptSpan | null = null;
            for (const s of this.lastCst.spans) {
              if (s.to <= clickedLine.from || s.from > clickedLine.to) continue;
              const innerPos =
                s.to > s.from ? Math.min(s.from + 1, doc.length) : Math.min(s.from, doc.length);
              const c = this.view.coordsAtPos(innerPos, -1) ?? this.view.coordsAtPos(s.from, 1);
              if (!c) continue;
              if (event.clientY < c.top - 2) {
                firstLowerSpan = s;
                break;
              }
              lastUpperSpan = s;
            }

            if (lastUpperSpan && firstLowerSpan) {
              // Case 1: Clicked the blank tail of an upper soft-wrapped / interleaved row that has
              // more spans on the SAME logical line below it (`firstLowerSpan`).
              let upperEndPos = firstLowerSpan.from;
              while (
                upperEndPos > clickedLine.from &&
                /[ \t]/.test(doc.sliceString(upperEndPos - 1, upperEndPos))
              ) {
                upperEndPos -= 1;
              }
              const upperCoords = this.view.coordsAtPos(
                Math.max(clickedLine.from, upperEndPos),
                -1
              );
              const lastUpperCharCoords = this.view.coordsAtPos(
                Math.max(clickedLine.from, lastUpperSpan.to - 1),
                1
              );
              const upperInnerCoords = this.view.coordsAtPos(
                Math.min(lastUpperSpan.from + 1, doc.length),
                -1
              );
              const refRowCoords = lastUpperCharCoords ?? upperInnerCoords;
              const validUpperCoords =
                upperCoords &&
                refRowCoords &&
                Math.abs(upperCoords.top - refRowCoords.top) <= 6
                  ? upperCoords
                  : null;
              const rowCoords = validUpperCoords ?? refRowCoords ?? upperCoords;
              if (
                rowCoords &&
                event.clientY >= rowCoords.top - 5 &&
                event.clientY <= rowCoords.bottom + 5 &&
                event.clientX >=
                  (validUpperCoords?.right ?? lastUpperCharCoords?.right ?? rowCoords.right) - 2
              ) {
                if (
                  upperEndPos === lastUpperSpan.to &&
                  upperEndPos < firstLowerSpan.from &&
                  /[,，]/.test(doc.sliceString(upperEndPos, upperEndPos + 1))
                ) {
                  upperEndPos += 1;
                }
                event.preventDefault();
                event.stopPropagation();
                this.maybeInsertSpaceAfterBareComma();
                this.cleanupUnusedTrailingNewline();
                const insertPos = firstLowerSpan.from;
                const upperEndedWithComma = /[,，]$/.test(
                  doc.sliceString(clickedLine.from, upperEndPos)
                );
                this.suppressDocEvent = true;
                try {
                  if (firstLowerSpan.kind === "SENTENCE") {
                    const hadSpaceGap = insertPos > upperEndPos;
                    this.view.dispatch({
                      changes: { from: upperEndPos, to: insertPos, insert: "\n" },
                      selection: EditorSelection.cursor(upperEndPos, -1),
                    });
                    this.tempNewlinePos = upperEndPos;
                    this.tempNewlineRestoreSpace = hadSpaceGap;
                    this.lastCst = parsePromptCst(this.view.state.doc.toString(), this.dictKeys);
                    const activeSp = upperEndedWithComma
                      ? null
                      : findActiveSpanAtPos(this.lastCst, upperEndPos);
                    const activeR = activeSp ? { from: activeSp.from, to: activeSp.to } : null;
                    opts.fsm.onCursorMove(upperEndPos, activeR);
                    this.syncDecorations(opts.fsm.getActiveRange());
                  } else {
                    const caretPos = insertPos;
                    this.view.dispatch({
                      selection: EditorSelection.cursor(caretPos, -1),
                    });
                    opts.fsm.onCursorMove(caretPos, null);
                    this.syncDecorations(null);
                  }
                } finally {
                  this.suppressDocEvent = false;
                }
                this.view.focus();
                return;
              }
            } else if (clickedLine.text.trim().length > 0) {
              // Case 2: Clicked the blank tail of a REAL logical line's last visual row
              // (`firstLowerSpan === null`, i.e. before a real `\n` or end of doc).
              // Place the caret cleanly at `clickedLine.to` so typing at line end works normally
              // without jumping into the next line.
              const lastCharCoords =
                clickedLine.to > clickedLine.from
                  ? this.view.coordsAtPos(clickedLine.to - 1, 1)
                  : this.view.coordsAtPos(clickedLine.to, -1);
              if (
                lastCharCoords &&
                event.clientY >= lastCharCoords.top - 5 &&
                event.clientY <= lastCharCoords.bottom + 5 &&
                event.clientX >= lastCharCoords.right + 1
              ) {
                event.preventDefault();
                event.stopPropagation();
                this.maybeInsertSpaceAfterBareComma();
                this.cleanupUnusedTrailingNewline();
                const caretPos = clickedLine.to;
                const endedWithComma = /[,，][ \t]*$/.test(clickedLine.text);
                this.suppressDocEvent = true;
                try {
                  this.view.dispatch({
                    selection: EditorSelection.cursor(caretPos, -1),
                  });
                  const activeSp = endedWithComma
                    ? null
                    : findActiveSpanAtPos(this.lastCst, caretPos);
                  const activeR = activeSp ? { from: activeSp.from, to: activeSp.to } : null;
                  opts.fsm.onCursorMove(caretPos, activeR);
                  this.syncDecorations(opts.fsm.getActiveRange());
                } finally {
                  this.suppressDocEvent = false;
                }
                this.view.focus();
                return;
              }
            }
          }
        }
        if (event.detail >= 3) {
          const clickPos = this.view.posAtCoords({ x: event.clientX, y: event.clientY });
          const currentActive = opts.fsm.getActiveRange();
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
        return;
      }
      // Clicks on empty space in .cm-content / .cm-scroller or on translation widgets
      // exit editing state and blur instead of placing the cursor at the end of the doc.
      if (
        target === this.view.contentDOM ||
        target === this.view.scrollDOM ||
        target === this.view.dom ||
        Boolean(target.closest(".vpe-cm-trans-wrap"))
      ) {
        if (!target.closest(".vpe-cm-trans-line")) {
          event.preventDefault();
        }
        event.stopPropagation();
        this.maybeInsertSpaceAfterBareComma();
        this.cleanupUnusedTrailingNewline();
        opts.fsm.onBlur(false);
        // Clearing the semantic editing range also clears CodeMirror's text
        // selection. Suppress cursor handling so collapsing it cannot reopen a range.
        this.suppressDocEvent = true;
        try {
          this.view.dispatch({
            selection: EditorSelection.cursor(this.view.state.selection.main.head),
          });
        } finally {
          this.suppressDocEvent = false;
        }
        this.clearActiveSelection();
        if (this.view.hasFocus) {
          this.view.contentDOM.blur();
        }
        const activeEl = document.activeElement;
        if (
          activeEl instanceof HTMLElement &&
          activeEl !== document.body &&
          opts.isInternalToolbarElement(activeEl)
        ) {
          activeEl.blur();
        }
      }
    };
    this.view.dom.addEventListener("mousedown", this.onEditorMouseDownCapture, true);

    const tailHover = document.createElement("div");
    tailHover.className = "vpe-cm-tail-hover";
    tailHover.setAttribute("aria-hidden", "true");
    this.view.scrollDOM.appendChild(tailHover);
    this.tailHoverEl = tailHover;

    this.onScrollerMouseLeave = () => {
      if (this.tailHoverEl) {
        this.tailHoverEl.style.opacity = "0";
      }
    };

    this.onScrollerMouseMove = (event: MouseEvent) => {
      if (!this.tailHoverEl) return;
      if (event.buttons !== 0 || this.view.hasFocus) {
        this.tailHoverEl.style.opacity = "0";
        return;
      }
      const target = event.target as HTMLElement | null;
      const lineEl = target?.closest(".cm-line") as HTMLElement | null;
      if (!lineEl || lineEl.classList.contains("vpe-cm-blank-line")) {
        this.tailHoverEl.style.opacity = "0";
        return;
      }
      const doc = this.view.state.doc;
      let lineStartPos = -1;
      try {
        lineStartPos = this.view.posAtDOM(lineEl, 0);
      } catch {
        const contentLeft = this.view.contentDOM.getBoundingClientRect().left;
        const rowStartPos = this.view.posAtCoords({
          x: contentLeft + 6,
          y: event.clientY,
        });
        if (rowStartPos !== null) {
          lineStartPos = rowStartPos;
        }
      }
      if (lineStartPos < 0 || lineStartPos > doc.length) {
        this.tailHoverEl.style.opacity = "0";
        return;
      }
      const line = doc.lineAt(lineStartPos);
      if (line.text.trim().length === 0) {
        this.tailHoverEl.style.opacity = "0";
        return;
      }

      // Support tail hover on BOTH real line ends AND soft-wrapped / interleaved visual rows:
      // find the rightmost character on the visual row matching `event.clientY`.
      const contentRect = this.view.contentDOM.getBoundingClientRect();
      let rowEndCoords = this.view.coordsAtPos(line.to, -1);
      let isRealLineEnd = true;

      if (
        !rowEndCoords ||
        event.clientY < rowEndCoords.top - 4 ||
        event.clientY > rowEndCoords.bottom + 4
      ) {
        // Find the last span on this logical line that sits on the hovered visual row (`clientY`)
        let rowLastSpan: PromptSpan | null = null;
        let rowNextSpan: PromptSpan | null = null;
        for (const s of this.lastCst.spans) {
          if (s.to <= line.from || s.from > line.to) continue;
          const innerPos =
            s.to > s.from ? Math.min(s.from + 1, doc.length) : Math.min(s.from, doc.length);
          const c = this.view.coordsAtPos(innerPos, -1) ?? this.view.coordsAtPos(s.from, 1);
          if (!c) continue;
          if (event.clientY < c.top - 2) {
            rowNextSpan = s;
            break;
          }
          rowLastSpan = s;
        }
        if (!rowLastSpan) {
          this.tailHoverEl.style.opacity = "0";
          return;
        }
        let candidatePos = rowNextSpan ? rowNextSpan.from : line.to;
        while (
          candidatePos > line.from &&
          /[ \t]/.test(doc.sliceString(candidatePos - 1, candidatePos))
        ) {
          candidatePos -= 1;
        }
        const candCoords = this.view.coordsAtPos(candidatePos, -1);
        const spanEndCoords = this.view.coordsAtPos(Math.max(line.from, rowLastSpan.to - 1), 1);
        const resolvedCoords =
          candCoords &&
          event.clientY >= candCoords.top - 4 &&
          event.clientY <= candCoords.bottom + 4
            ? candCoords
            : spanEndCoords &&
              event.clientY >= spanEndCoords.top - 4 &&
              event.clientY <= spanEndCoords.bottom + 4
            ? spanEndCoords
            : null;
        if (!resolvedCoords) {
          this.tailHoverEl.style.opacity = "0";
          return;
        }
        rowEndCoords = resolvedCoords;
        isRealLineEnd = candidatePos === line.to;
      }

      const newlineOffset = isRealLineEnd && line.number < doc.lines ? 18 : 4;
      const gapLeft = rowEndCoords.right + newlineOffset;
      const gapWidth = contentRect.right - gapLeft;
      if (
        gapWidth >= 12 &&
        event.clientX > rowEndCoords.right + 2 &&
        event.clientX <= contentRect.right &&
        event.clientY >= rowEndCoords.top - 1 &&
        event.clientY <= rowEndCoords.bottom + 1
      ) {
        const scrollRect = this.view.scrollDOM.getBoundingClientRect();
        const left = gapLeft - scrollRect.left + this.view.scrollDOM.scrollLeft;
        const top = rowEndCoords.top - scrollRect.top + this.view.scrollDOM.scrollTop;
        const height = Math.max(18, rowEndCoords.bottom - rowEndCoords.top);
        this.tailHoverEl.style.left = `${Math.round(left)}px`;
        this.tailHoverEl.style.top = `${Math.round(top)}px`;
        this.tailHoverEl.style.width = `${Math.round(gapWidth)}px`;
        this.tailHoverEl.style.height = `${Math.round(height)}px`;
        this.tailHoverEl.style.opacity = "1";
      } else {
        this.tailHoverEl.style.opacity = "0";
      }
    };

    this.view.scrollDOM.addEventListener("mousemove", this.onScrollerMouseMove);
    this.view.scrollDOM.addEventListener("mouseleave", this.onScrollerMouseLeave);
    this.view.scrollDOM.addEventListener("scroll", this.onScrollerMouseLeave, { passive: true });

    if (typeof ResizeObserver !== "undefined") {
      window.requestAnimationFrame(() => {
        this.lastOuterWidth = Math.round(opts.parent.clientWidth);
      });
      this.resizeObserver = new ResizeObserver((entries) => {
        const w = Math.round(entries[0]?.contentRect.width ?? 0);
        if (this.lastOuterWidth === 0) {
          this.lastOuterWidth = w;
          return;
        }
        if (w > 0 && Math.abs(w - this.lastOuterWidth) > 12 && this.interleavedEntries.length > 0) {
          this.lastOuterWidth = w;
          if (this.resizeTimer !== null) window.clearTimeout(this.resizeTimer);
          this.resizeTimer = window.setTimeout(() => {
            this.resizeTimer = null;
            this.applyInterleavedDeterministic(true);
          }, 140);
        }
      });
      this.resizeObserver.observe(opts.parent);
    }
  }

  setDictKeys(keys: Set<string>): void {
    this.dictKeys = keys;
    this.opts.fsm.setDictKeys(keys);
    if (this.view.hasFocus) {
      this.refreshSpans(this.view.state.selection.main.head);
    }
  }

  setAppearance(raw?: Partial<EditorAppearanceConfig> | null): void {
    const next = normalizeAppearance(raw);
    const layoutChanged =
      next.show_line_numbers !== this.appearance.show_line_numbers ||
      next.word_wrap !== this.appearance.word_wrap;
    this.appearance = next;
    this.opts.parent.classList.toggle("vpe-vscode-chrome", next.vscode_chrome_style);
    this.view.dispatch({
      effects: [
        this.lineNumbersComp.reconfigure(next.show_line_numbers ? lineNumbers() : []),
        this.activeLineComp.reconfigure(
          next.highlight_active_line ? [highlightActiveLine(), activeLineSlicesPlugin] : []
        ),
        this.activeLineGutterComp.reconfigure(
          next.highlight_active_line_gutter ? highlightActiveLineGutter() : []
        ),
        this.wordWrapComp.reconfigure(next.word_wrap ? EditorView.lineWrapping : []),
        this.bracketMatchComp.reconfigure(next.bracket_matching ? bracketMatchPlugin : []),
        this.selectionMatchComp.reconfigure(
          next.highlight_selection_matches ? selectionMatchPlugin : []
        ),
      ],
    });
    if (layoutChanged && this.interleavedEntries.length > 0) {
      this.lastInterleavedSignature = "";
      this.applyInterleavedDeterministic(false);
    }
  }

  // An internal toolbar can hold DOM focus while a range edit is still pending.
  // Closing the editor in that state will not trigger another CodeMirror blur.
  commitPendingEdit(): void {
    this.maybeInsertSpaceAfterBareComma();
    this.cleanupUnusedTrailingNewline();
    this.opts.fsm.onEscape();
  }

  private cleanupUnusedTrailingNewline(): void {
    if (this.tempNewlinePos === null) {
      return;
    }
    const pos = this.tempNewlinePos;
    const restoreSpace = this.tempNewlineRestoreSpace;
    this.tempNewlinePos = null;
    this.tempNewlineRestoreSpace = false;
    const doc = this.view.state.doc;
    if (pos < 0 || pos >= doc.length) {
      return;
    }
    if (doc.sliceString(pos, pos + 1) !== "\n") {
      return;
    }
    this.suppressDocEvent = true;
    try {
      this.view.dispatch({
        changes: { from: pos, to: pos + 1, insert: restoreSpace ? " " : "" },
      });
      this.lastCst = parsePromptCst(this.view.state.doc.toString(), this.dictKeys);
    } finally {
      this.suppressDocEvent = false;
    }
  }

  private maybeInsertSpaceAfterBareComma(): void {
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

    this.suppressDocEvent = true;
    try {
      this.view.dispatch({
        changes: { from: pos, to: pos, insert: " " },
        selection: { anchor: pos + 1 },
      });
      const updatedText = this.view.state.doc.toString();
      this.lastCst = parsePromptCst(updatedText, this.dictKeys);
      this.opts.fsm.onTextInput(updatedText, null);
      this.opts.onCstChange?.(this.lastCst);
    } finally {
      this.suppressDocEvent = false;
    }
  }

  clearActiveSelection(): void {
    this.lastInputWasBareComma = false;
    this.lastCommaPos = -1;
    this.closeAutocomplete();
    this.opts.fsm.setActiveRange(null, true);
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
    if (!this.acState.open) return;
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
    this.suppressDocEvent = true;
    try {
      this.view.dispatch({
        changes: { from, to: replaceTo, insert: insertText },
        selection: { anchor: from + insertText.length },
      });
      this.opts.fsm.applyDiscreteCommand(this.view.state.doc.toString());
      this.refreshSpans(from + insertText.length);
      this.view.focus();
    } finally {
      this.suppressDocEvent = false;
    }
  }

  applyFavoriteItem(item: FavoriteItem): void {
    if (!this.acState.open) return;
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
    this.suppressDocEvent = true;
    try {
      this.view.dispatch({
        changes: { from, to: replaceTo, insert: insertText },
        selection: { anchor: from + insertText.length },
      });
      this.opts.fsm.applyDiscreteCommand(this.view.state.doc.toString());
      this.refreshSpans(from + insertText.length);
      this.view.focus();
    } finally {
      this.suppressDocEvent = false;
    }
    this.opts.onFavoriteUsed?.(item);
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

  setInterleavedSpanTranslations(entries: TranslatedSpanEntry[]): void {
    this.interleavedEntries = entries;
    if (this.refineTimer !== null) {
      window.clearTimeout(this.refineTimer);
      this.refineTimer = null;
    }
    if (entries.length === 0) {
      if (this.lastInterleavedSignature !== "") {
        this.lastInterleavedSignature = "";
        this.view.dispatch({ effects: [setInterleavedTranslationsEffect.of([])] });
      }
      return;
    }
    this.lastOuterWidth = Math.round(this.opts.parent.clientWidth);
    this.applyInterleavedDeterministic(false);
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
          ? p.alignedItems.map((it) => `${it.left}:${it.maxWidth}:${it.text}`).join("|")
          : "";
        return `${p.pos}:${p.side ?? 1}:${p.pending ? 1 : 0}:${p.isFullBlock ? 1 : 0}:${p.translatedText}:${alignedSig}`;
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
   * Greedy left-to-right horizontal alignment algorithm for tag translations:
   * aligns each tag's translation directly underneath the tag's visual start X coordinate,
   * while guaranteeing zero horizontal overlap and staying within the editor content width.
   */
  private computeAlignedTagItems(
    group: TranslatedSpanEntry[],
    contentLeft: number,
    contentWidth: number,
    docLen: number
  ): AlignedTagItem[] | undefined {
    if (contentWidth <= 40) return undefined;

    const measured: Array<{
      text: string;
      rawLeft: number;
      textWidth: number;
      pending: boolean;
    }> = [];

    for (const sp of group) {
      const text = sp.translatedText.trim();
      if (!text) continue;
      const startPos = Math.min(sp.from, docLen);
      const innerPos = sp.to > sp.from ? Math.min(sp.from + 1, docLen) : startPos;
      const startCoords = this.view.coordsAtPos(startPos, 1);
      const innerCoords = this.view.coordsAtPos(innerPos, -1);
      if (!startCoords && !innerCoords) return undefined;
      // If startCoords snapped to the end of the previous visual line across a block widget,
      // this tag starts flush-left on the new visual line (rawLeft = 0).
      const snappedPrevLine =
        Boolean(startCoords && innerCoords) &&
        Math.abs(startCoords!.top - innerCoords!.top) > 6;
      const rawLeft = snappedPrevLine
        ? 0
        : Math.max(0, Math.round((startCoords ?? innerCoords)!.left - contentLeft));
      measured.push({
        text,
        rawLeft,
        textWidth: Math.ceil(measureTransTextWidth(text)),
        pending: sp.pending,
      });
    }

    if (measured.length === 0) return undefined;
    measured.sort((a, b) => a.rawLeft - b.rawLeft);

    const MIN_GAP = 8;
    const result: AlignedTagItem[] = [];
    let cursorX = 0;

    for (let i = 0; i < measured.length; i++) {
      const item = measured[i];
      const nextRawLeft = i + 1 < measured.length ? measured[i + 1].rawLeft : contentWidth;
      const left = Math.max(item.rawLeft, cursorX);
      const remainingToEdge = Math.max(20, contentWidth - left);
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
      });
      cursorX = left + occupied + MIN_GAP;
    }

    return result;
  }

  /**
   * Phase 1: Immediately dispatch logical-line placements synchronously so translations
   * are guaranteed visible on frame 0 with zero dropped updates.
   * Phase 2: After layout settles, refine multi-visual-line tag lines by grouping tags
   * sharing the same visual top coordinate.
   */
  private applyInterleavedDeterministic(clearFirst: boolean): void {
    if (this.interleavedEntries.length === 0) {
      return;
    }

    if (this.refineTimer !== null) {
      window.clearTimeout(this.refineTimer);
      this.refineTimer = null;
    }

    if (clearFirst) {
      // Only clear when container width actually changed so soft-wrap line breaks re-measure cleanly
      this.lastInterleavedSignature = "";
      this.view.dispatch({ effects: [setInterleavedTranslationsEffect.of([])] });
      window.requestAnimationFrame(() => {
        this.refineSoftWrappedTagLines();
      });
      return;
    }

    // Single-pass aligned placement on next animation frame: avoids the Phase-1 -> Phase-2 layout jump
    const contentWidth = this.view.contentDOM.getBoundingClientRect().width;
    if (contentWidth > 40) {
      window.requestAnimationFrame(() => {
        this.refineSoftWrappedTagLines();
      });
      return;
    }

    // Fallback if DOM has not been laid out yet (e.g. first mount before paint)
    this.refineTimer = window.setTimeout(() => {
      this.refineTimer = null;
      this.refineSoftWrappedTagLines();
    }, 32);
  }

  private refineSoftWrappedTagLines(): void {
    if (this.interleavedEntries.length === 0) {
      return;
    }
    const doc = this.view.state.doc;
    const docLen = doc.length;
    const byLine = new Map<number, TranslatedSpanEntry[]>();
    for (const entry of this.interleavedEntries) {
      if (entry.from > docLen || entry.to > docLen) continue;
      const arr = byLine.get(entry.lineIndex) ?? [];
      arr.push(entry);
      byLine.set(entry.lineIndex, arr);
    }
    const sortedLines = Array.from(byLine.entries()).sort((a, b) => a[0] - b[0]);
    const refined: InterleavedTranslationPlacement[] = [];

    for (const [lineIndex, spans] of sortedLines) {
      const tagSpans = spans.filter((s) => s.kind !== "SENTENCE");
      const sentenceSpans = spans.filter((s) => s.kind === "SENTENCE");

      if (tagSpans.length > 0) {
        const visualGroups: TranslatedSpanEntry[][] = [];
        let currentGroup: TranslatedSpanEntry[] = [];
        let currentTop: number | null = null;

        for (const sp of tagSpans) {
          // Measure inside the first character of the span (sp.from + 1, side -1) so an existing
          // block widget sitting at the sp.from boundary never pulls this tag onto the previous line.
          const innerPos =
            sp.to > sp.from ? Math.min(sp.from + 1, docLen) : Math.min(sp.from, docLen);
          const coords =
            this.view.coordsAtPos(innerPos, -1) ??
            this.view.coordsAtPos(Math.min(sp.from, docLen), 1);
          const top: number | null = coords ? coords.top : currentTop;
          if (
            currentTop !== null &&
            top !== null &&
            Math.abs(top - currentTop) > 6 &&
            currentGroup.length > 0
          ) {
            visualGroups.push(currentGroup);
            currentGroup = [sp];
            currentTop = top;
          } else {
            currentGroup.push(sp);
            if (currentTop === null) {
              currentTop = top;
            }
          }
        }
        if (currentGroup.length > 0) {
          visualGroups.push(currentGroup);
        }

        const contentRect = this.view.contentDOM.getBoundingClientRect();
        for (let gIdx = 0; gIdx < visualGroups.length; gIdx++) {
          const group = visualGroups[gIdx];
          const text = group
            .map((g) => g.translatedText.trim())
            .filter(Boolean)
            .join("，");
          if (!text) continue;
          const last = group[group.length - 1];
          let anchor = last.to;
          let side: 1 | -1 = 1;
          if (gIdx === visualGroups.length - 1 && sentenceSpans.length === 0) {
            const lineNum = lineIndex + 1;
            if (lineNum >= 1 && lineNum <= doc.lines) {
              anchor = doc.line(lineNum).to;
            }
          } else {
            if (anchor < docLen && /[,，]/.test(doc.sliceString(anchor, anchor + 1))) {
              anchor += 1;
            }
            // Consume trailing spaces after comma so the next visual line starts flush-left
            while (anchor < docLen && /[ \t]/.test(doc.sliceString(anchor, anchor + 1))) {
              anchor += 1;
            }
            // Place mid-line block widget strictly BEFORE the first character of the next visual line
            side = -1;
          }
          const alignedItems = this.computeAlignedTagItems(
            group,
            contentRect.left,
            contentRect.width,
            docLen
          );
          refined.push({
            pos: anchor,
            side,
            translatedText: text,
            pending: group.some((g) => g.pending),
            alignedItems,
          });
        }
      }

      // Always render each sentence's translation individually right beneath that sentence
      for (const sp of sentenceSpans) {
        const text = sp.translatedText.trim();
        if (!text) continue;
        let anchor = Math.min(sp.to, docLen);
        while (anchor < docLen && /[ \t]/.test(doc.sliceString(anchor, anchor + 1))) {
          anchor += 1;
        }
        refined.push({
          pos: anchor,
          translatedText: text,
          pending: sp.pending,
        });
      }
    }

    this.dispatchPlacementsIfChanged(refined);
  }

  getText(): string {
    return this.view.state.doc.toString();
  }

  /**
   * Compute viewport anchor coordinates strictly ABOVE the active editing range
   * for the floating editing toolbar.
   */
  getActiveRangeAnchor(halfToolbarWidth = 104): { x: number; y: number; visible: boolean } | null {
    const active = this.opts.fsm.getActiveRange();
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
    const active = this.opts.fsm.getActiveRange();
    if (active && active.to > active.from) {
      return {
        text: this.view.state.doc.sliceString(active.from, active.to),
        range: active,
      };
    }
    return { text: this.getText(), range: null };
  }

  replaceActiveRangeLive(newSlice: string): boolean {
    const active = this.opts.fsm.getActiveRange();
    if (!active) return false;
    const docLen = this.view.state.doc.length;
    const from = Math.max(0, Math.min(active.from, docLen));
    const to = Math.max(from, Math.min(active.to, docLen));
    const nextRange: TextRange = { from, to: from + newSlice.length };

    this.suppressDocEvent = true;
    try {
      this.view.dispatch({
        changes: { from, to, insert: newSlice },
      });
      const fullText = this.view.state.doc.toString();
      this.lastCst = parsePromptCst(fullText, this.dictKeys);
      this.opts.fsm.onTextInput(fullText, nextRange);
      this.syncDecorations(nextRange);
      this.opts.onCstChange?.(this.lastCst);
    } finally {
      this.suppressDocEvent = false;
    }
    return true;
  }

  replaceDocSilently(newText: string): void {
    this.suppressDocEvent = true;
    try {
      this.view.dispatch({
        changes: { from: 0, to: this.view.state.doc.length, insert: newText },
      });
      this.lastCst = parsePromptCst(newText, this.dictKeys);
      const pos = Math.min(this.view.state.selection.main.head, newText.length);
      const span = findActiveSpanAtPos(this.lastCst, pos);
      const range = span ? { from: span.from, to: span.to } : null;
      this.opts.fsm.setActiveRange(range, true);
      this.syncDecorations(range);
      this.opts.onCstChange?.(this.lastCst);
    } finally {
      this.suppressDocEvent = false;
    }
  }

  expandSelection(): boolean {
    const active = this.opts.fsm.getActiveRange();
    if (!active) return false;
    const expanded = expandSelectionRange(this.lastCst, active);
    if (!expanded) return false;
    this.opts.fsm.pushExpandedRange(expanded);
    this.syncDecorations(expanded);
    return true;
  }

  shrinkSelection(): boolean {
    const shrunk = this.opts.fsm.popShrinkRange();
    this.syncDecorations(shrunk);
    return Boolean(shrunk);
  }

  toggleMuteActive(): boolean {
    const active = this.opts.fsm.getActiveRange();
    if (!active || active.to <= active.from) return false;
    const { text, newRange } = toggleInlineMute(this.getText(), active);
    this.replaceDocSilently(text);
    this.opts.fsm.setActiveRange(newRange, true);
    this.opts.fsm.applyDiscreteCommand(text);
    this.syncDecorations(newRange);
    return true;
  }

  adjustWeightActive(delta: number): boolean {
    const active = this.opts.fsm.getActiveRange();
    if (!active || active.to <= active.from) return false;
    const { text, newRange } = adjustWeight(this.getText(), active, delta);
    this.replaceDocSilently(text);
    this.opts.fsm.setActiveRange(newRange, true);
    this.opts.fsm.applyDiscreteCommand(text);
    this.syncDecorations(newRange);
    return true;
  }

  deleteActive(): boolean {
    const active = this.opts.fsm.getActiveRange();
    if (!active || active.to <= active.from) return false;
    const cur = this.getText();
    const next = cur.slice(0, active.from) + cur.slice(active.to);
    this.replaceDocSilently(next);
    this.opts.fsm.applyDiscreteCommand(next);
    return true;
  }

  refreshSpans(pos: number): void {
    this.lastCst = parsePromptCst(this.getText(), this.dictKeys);
    const span = findActiveSpanAtPos(this.lastCst, pos);
    const range = span ? { from: span.from, to: span.to } : null;
    this.opts.fsm.setActiveRange(range, true);
    this.syncDecorations(range);
    this.opts.onCstChange?.(this.lastCst);
  }

  private syncDecorations(activeRange: TextRange | null): void {
    const doc = this.view.state.doc;
    const docLen = doc.length;
    const muteRanges = this.lastCst.spans
      .filter((s) => s.kind === "MUTE_BLOCK")
      .map((s) => ({ from: s.from, to: s.to }));
    const sourceRanges = this.lastCst.spans
      .filter((s) => s.kind === "DICT_TAG" || s.kind === "UNKNOWN_TAG" || s.kind === "SENTENCE")
      .map((s) => {
        if (s.kind === "SENTENCE") return { from: s.from, to: s.to, sentence: true };
        let to = s.to;
        // Include immediately following comma so a lone comma never wraps onto the next line
        if (to < docLen && /[,，]/.test(doc.sliceString(to, to + 1))) {
          to += 1;
        }
        return { from: s.from, to, sentence: false };
      });
    this.view.dispatch({
      effects: [
        setActiveRangeEffect.of(activeRange),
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
    this.cancelMouseGesture?.();
    if (this.refineTimer !== null) window.clearTimeout(this.refineTimer);
    if (this.resizeTimer !== null) window.clearTimeout(this.resizeTimer);
    if (this.acTimer !== null) window.clearTimeout(this.acTimer);
    this.acAbort?.abort();
    this.view.dom.removeEventListener("mousedown", this.onEditorMouseDownCapture, true);
    this.view.scrollDOM.removeEventListener("mousemove", this.onScrollerMouseMove);
    this.view.scrollDOM.removeEventListener("mouseleave", this.onScrollerMouseLeave);
    this.view.scrollDOM.removeEventListener("scroll", this.onScrollerMouseLeave);
    this.tailHoverEl?.remove();
    this.tailHoverEl = null;
    this.resizeObserver?.disconnect();
    this.view.destroy();
  }
}
