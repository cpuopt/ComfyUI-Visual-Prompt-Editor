import { describe, expect, it } from "vitest";
import { history, isolateHistory, redo, redoDepth, undo, undoDepth } from "@codemirror/commands";
import { Compartment, EditorState, Transaction } from "@codemirror/state";
import { parsePromptCst } from "../src/parser/cst";
import {
  activeRangeField,
  buildLineEndTranslations,
  commitReasonAnnotation,
  computeDuplicateTagRanges,
  decorationsField,
  duplicateRangesField,
  estimateMaxCols,
  hardBreakDecorationsField,
  interleavedTranslationsField,
  setActiveRangeEffect,
  setDuplicateRangesEffect,
  setInterleavedTranslationsEffect,
  skipActiveRangeSyncAnnotation,
} from "../src/editor/cmEditor";
import type { TranslatedSpanEntry } from "../src/translation/controller";

const DICT = new Set(["1girl", "solo", "blue eyes", "red", "tired"]);

describe("Phase 1 CM6 EditorState & pure helpers", () => {
  it("unifies typing, isolated discrete commands, and non-history mutations in CM6 history()", () => {
    let state = EditorState.create({
      doc: "1girl",
      extensions: [history()],
    });
    expect(undoDepth(state)).toBe(0);
    expect(redoDepth(state)).toBe(0);

    // Non-history external reload (setText / auto-space) does not pollute undo stack
    state = state.update({
      changes: { from: 0, to: state.doc.length, insert: "1girl, solo" },
      annotations: [Transaction.addToHistory.of(false)],
    }).state;
    expect(undoDepth(state)).toBe(0);

    // User typing
    state = state.update({
      changes: { from: state.doc.length, to: state.doc.length, insert: ", blue" },
      annotations: [Transaction.userEvent.of("input.type")],
    }).state;
    expect(undoDepth(state)).toBe(1);

    // Discrete command with isolateHistory.of("full") creates an independent undo step
    state = state.update({
      changes: { from: 0, to: 5, insert: "(1girl:1.2)" },
      annotations: [
        isolateHistory.of("full"),
        commitReasonAnnotation.of("discrete_command"),
      ],
    }).state;
    expect(state.doc.toString()).toBe("(1girl:1.2), solo, blue");
    expect(undoDepth(state)).toBe(2);

    // Undo once rolls back only the discrete weight change
    const runCommand = (cmd: typeof undo) => {
      cmd({
        state,
        dispatch: (tr) => {
          state = tr.state;
        },
      });
    };
    runCommand(undo);
    expect(state.doc.toString()).toBe("1girl, solo, blue");
    expect(undoDepth(state)).toBe(1);
    expect(redoDepth(state)).toBe(1);

    // Undo again rolls back the typing
    runCommand(undo);
    expect(state.doc.toString()).toBe("1girl, solo");
    expect(undoDepth(state)).toBe(0);
    expect(redoDepth(state)).toBe(2);

    // Redo restores step by step
    runCommand(redo);
    expect(state.doc.toString()).toBe("1girl, solo, blue");
    runCommand(redo);
    expect(state.doc.toString()).toBe("(1girl:1.2), solo, blue");
  });

  it("keeps activeRange cleared when Tab completion attaches skipActiveRangeSyncAnnotation", () => {
    let state = EditorState.create({
      doc: "1girl, bl solo",
      extensions: [activeRangeField, duplicateRangesField, decorationsField],
    });
    state = state.update({
      changes: { from: 7, to: 9, insert: "blue eyes, " },
      selection: { anchor: 18 },
      effects: [setActiveRangeEffect.of(null), setDuplicateRangesEffect.of([])],
      annotations: [
        skipActiveRangeSyncAnnotation.of(true),
        commitReasonAnnotation.of("discrete_command"),
      ],
    }).state;

    expect(state.doc.toString()).toBe("1girl, blue eyes,  solo");
    expect(state.field(activeRangeField)).toBeNull();
    expect(state.field(duplicateRangesField)).toEqual([]);
  });

  it("computes CST normalized duplicate tag ranges without substring false positives", () => {
    const doc = "(1girl:1.2), red, tired, /* 1girl */, 1girl, This is a red sentence.";
    const cst = parsePromptCst(doc, DICT);

    const last1Girl = cst.spans.filter((s) => s.rawText === "1girl").pop()!;
    const dupsFor1Girl = computeDuplicateTagRanges(cst, {
      from: last1Girl.from,
      to: last1Girl.to,
    });
    // Matches (1girl:1.2), excludes /* 1girl */ (MUTE_BLOCK) and self
    expect(dupsFor1Girl).toHaveLength(1);
    expect(doc.slice(dupsFor1Girl[0].from, dupsFor1Girl[0].to)).toBe("(1girl:1.2)");

    const redTag = cst.spans.find((s) => s.rawText === "red")!;
    const dupsForRed = computeDuplicateTagRanges(cst, {
      from: redTag.from,
      to: redTag.to,
    });
    // Does NOT false-match "tired" or "This is a red sentence."
    expect(dupsForRed).toEqual([]);

    // Respects maxMatches cap
    const many = Array.from({ length: 120 }, () => "1girl").join(", ");
    const manyCst = parsePromptCst(many, DICT);
    const first = manyCst.spans[0];
    const capped = computeDuplicateTagRanges(manyCst, { from: first.from, to: first.to }, 100);
    expect(capped).toHaveLength(100);
  });

  it("produces at most 1 line-end placement per logical line for multi-sentence and mixed lines", () => {
    const text = "Sentence A. Sentence B.\n1girl, solo, A dramatic scene.";
    const state = EditorState.create({ doc: text });
    const entries: TranslatedSpanEntry[] = [
      {
        kind: "SENTENCE",
        from: 0,
        to: 11,
        lineIndex: 0,
        rawText: "Sentence A.",
        translatedText: "句子甲。",
        pending: false,
      },
      {
        kind: "SENTENCE",
        from: 12,
        to: 23,
        lineIndex: 0,
        rawText: "Sentence B.",
        translatedText: "句子乙。",
        pending: false,
      },
      {
        kind: "DICT_TAG",
        from: 24,
        to: 29,
        lineIndex: 1,
        rawText: "1girl",
        translatedText: "1女孩",
        pending: false,
      },
      {
        kind: "DICT_TAG",
        from: 31,
        to: 35,
        lineIndex: 1,
        rawText: "solo",
        translatedText: "单人",
        pending: false,
      },
      {
        kind: "SENTENCE",
        from: 37,
        to: 53,
        lineIndex: 1,
        rawText: "A dramatic scene.",
        translatedText: "戏剧性的场景。",
        pending: false,
      },
    ];

    const placements = buildLineEndTranslations(state.doc, entries);
    expect(placements).toHaveLength(2);
    // Line 1 (2 sentences merged into 1 widget at line.to)
    expect(placements[0].pos).toBe(state.doc.line(1).to);
    expect(placements[0].side).toBe(1);
    expect(placements[0].translatedText).toBe("句子甲。句子乙。");
    // Line 2 (tags + sentence merged into 1 dual-segment widget at line.to)
    expect(placements[1].pos).toBe(state.doc.line(2).to);
    expect(placements[1].side).toBe(1);
    expect(placements[1].translatedText).toBe("1女孩，单人");
    expect(placements[1].sentenceText).toBe("戏剧性的场景。");
  });

  it("keeps real line-end translation anchored before newly inserted \\n and deduplicates on \\n deletion", () => {
    let state = EditorState.create({
      doc: "1girl, solo\nblue eyes",
      extensions: [interleavedTranslationsField],
    });
    state = state.update({
      effects: [
        setInterleavedTranslationsEffect.of([
          { pos: 11, side: 1, translatedText: "1女孩，单人", pending: false },
          { pos: 21, side: 1, translatedText: "蓝眼睛", pending: false },
        ]),
      ],
    }).state;

    // Press Enter at end of line 1 (pos 11): line 1 widget must stay at pos 11 (before \n), NOT jump to pos 12
    state = state.update({
      changes: { from: 11, to: 11, insert: "\n" },
    }).state;
    const positionsAfterEnter: number[] = [];
    state.field(interleavedTranslationsField).between(0, state.doc.length, (from) => {
      positionsAfterEnter.push(from);
    });
    expect(positionsAfterEnter).toEqual([11, 22]);

    // Delete the blank line's \n (pos 11..12) and then merge line 1 & 2 (pos 11..12 again): no duplicate widgets on same line
    state = state.update({ changes: { from: 11, to: 12, insert: "" } }).state;
    state = state.update({ changes: { from: 11, to: 12, insert: "" } }).state;
    const positionsAfterMerge: number[] = [];
    state.field(interleavedTranslationsField).between(0, state.doc.length, (from) => {
      positionsAfterMerge.push(from);
    });
    expect(positionsAfterMerge).toHaveLength(1);
    expect(positionsAfterMerge[0]).toBe(state.doc.line(1).to);
  });

  it("enforces EditorState.readOnly compartment and clamps estimateMaxCols to [40, 140]", () => {
    const readOnlyComp = new Compartment();
    let state = EditorState.create({
      doc: "1girl",
      extensions: [readOnlyComp.of(EditorState.readOnly.of(false))],
    });
    expect(state.readOnly).toBe(false);
    state = state.update({
      effects: [readOnlyComp.reconfigure(EditorState.readOnly.of(true))],
    }).state;
    expect(state.readOnly).toBe(true);

    expect(estimateMaxCols(200, 40, 8.5)).toBe(40);
    expect(estimateMaxCols(2400, 40, 8.5)).toBe(140);
    expect(estimateMaxCols(800, 40, 8)).toBe(92);
  });

  it("places ↵ hard-break badges on every non-final real newline and updates on edit", () => {
    let state = EditorState.create({
      doc: "1girl, solo,\nblue eyes,\nlong hair",
      extensions: [hardBreakDecorationsField],
    });

    const getHardBreakPositions = (st: EditorState): number[] => {
      const posList: number[] = [];
      st.field(hardBreakDecorationsField).between(0, st.doc.length, (from) => {
        posList.push(from);
      });
      return posList;
    };

    expect(getHardBreakPositions(state)).toEqual([
      state.doc.line(1).to,
      state.doc.line(2).to,
    ]);

    // Deleting the first newline removes its badge
    state = state.update({
      changes: { from: state.doc.line(1).to, to: state.doc.line(1).to + 1, insert: " " },
    }).state;
    expect(getHardBreakPositions(state)).toEqual([state.doc.line(1).to]);
  });

  it("splits interleaved tag translations per wrapped visual row when splitVisualRows is supplied", () => {
    const docText = "1girl, solo, blue eyes, long hair";
    const state = EditorState.create({ doc: docText });
    const entries: TranslatedSpanEntry[] = [
      { kind: "DICT_TAG", from: 0, to: 5, lineIndex: 0, rawText: "1girl", translatedText: "1女孩", pending: false },
      { kind: "DICT_TAG", from: 7, to: 11, lineIndex: 0, rawText: "solo", translatedText: "单人", pending: false },
      { kind: "DICT_TAG", from: 13, to: 22, lineIndex: 0, rawText: "blue eyes", translatedText: "蓝眼睛", pending: false },
      { kind: "DICT_TAG", from: 24, to: 33, lineIndex: 0, rawText: "long hair", translatedText: "长发", pending: false },
    ];
    const placements = buildLineEndTranslations(
      state.doc,
      entries,
      undefined,
      (spans) => [spans.slice(0, 2), spans.slice(2)]
    );
    expect(placements).toHaveLength(2);
    // Row 1 anchors after "solo, " (pos 13) so Row 2 starts flush at "blue eyes" with zero leading space
    expect(placements[0].pos).toBe(13);
    expect(placements[0].translatedText).toBe("1女孩，单人");
    expect(placements[1].pos).toBe(state.doc.line(1).to);
    expect(placements[1].translatedText).toBe("蓝眼睛，长发");
  });
});
