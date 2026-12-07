import { describe, expect, it } from "vitest";
import {
  adjustWeight,
  expandSelectionRange,
  findActiveSpanAtPos,
  parsePromptCst,
  toggleInlineMute,
} from "../src/parser/cst";

const DICT = new Set([
  "1girl",
  "solo",
  "blue eyes",
  "long hair",
  "masterpiece",
  "violet (persona 5)",
]);

describe("parsePromptCst", () => {
  it("distinguishes dictionary tags and natural language sentences accurately", () => {
    const prompt = "1girl, (blue_eyes:1.2), long hair\nA soft breeze blows across the rooftop.";
    const cst = parsePromptCst(prompt, DICT);

    expect(cst.spans).toHaveLength(4);
    expect(cst.spans[0].kind).toBe("DICT_TAG");
    expect(cst.spans[1].kind).toBe("DICT_TAG");
    expect(cst.spans[1].cleanText).toBe("blue_eyes");
    expect(cst.spans[2].kind).toBe("DICT_TAG");
    expect(cst.spans[3].kind).toBe("SENTENCE");
    expect(cst.tagBlocks).toHaveLength(1);
    expect(cst.tagBlocks[0].spanIds).toHaveLength(3);
  });

  it("does not misclassify weights, decimals, ellipses, or escaped parens as sentences", () => {
    const prompt = "(masterpiece:1.2), v1.5, ..., \\(smile\\)";
    const cst = parsePromptCst(prompt, DICT);

    expect(cst.spans.some((s) => s.kind === "SENTENCE")).toBe(false);
    expect(cst.spans[0].kind).toBe("DICT_TAG");
  });

  it("splits a multi-sentence paragraph into individual SENTENCE spans", () => {
    const para =
      "She stands on the rooftop. A gentle breeze blows through her hair! The sky glows softly.";
    const cst = parsePromptCst(para, DICT);

    expect(cst.spans).toHaveLength(3);
    expect(cst.spans.map((s) => s.rawText)).toEqual([
      "She stands on the rooftop.",
      "A gentle breeze blows through her hair!",
      "The sky glows softly.",
    ]);
    const second = findActiveSpanAtPos(cst, 35);
    expect(second?.rawText).toBe("A gentle breeze blows through her hair!");
  });

  it("matches both escaped and unescaped parenthesized tags against dictionary", () => {
    const prompt = "violet \\(persona 5\\), violet (persona 5), (violet \\(persona 5\\):1.2)";
    const cst = parsePromptCst(prompt, DICT);

    expect(cst.spans).toHaveLength(3);
    expect(cst.spans.every((s) => s.kind === "DICT_TAG")).toBe(true);
    expect(cst.tagBlocks).toHaveLength(1);
    expect(cst.tagBlocks[0].spanIds).toHaveLength(3);
  });

  it("expands a single DICT_TAG to its entire contiguous TAG_BLOCK", () => {
    const prompt = "1girl, solo, blue eyes";
    const cst = parsePromptCst(prompt, DICT);
    const active = findActiveSpanAtPos(cst, 8); // inside "solo"
    expect(active?.cleanText).toBe("solo");

    const expanded = expandSelectionRange(cst, { from: active!.from, to: active!.to });
    expect(expanded).toEqual({ from: 0, to: prompt.length });
  });

  it("separates leading tags and following sentences when merged onto one line", () => {
    const extendedDict = new Set([
      ...DICT,
      "win variation (umamusume)",
      "umamusume",
      "chromatic aberration",
      "bright",
      "glowing",
    ]);
    const prompt =
      "win variation \\(umamusume\\), win variation \\(dramatic tutu\\) \\(umamusume\\), umamusume, chromatic aberration,A dramatic, painterly anime illustration of Win Variation posed like a delicate ballerina and marionette. Bright, glowing warm-white beams of light wrap tightly around her wrists.";
    const cst = parsePromptCst(prompt, extendedDict);

    expect(cst.spans.map((s) => [s.kind, s.rawText])).toEqual([
      ["DICT_TAG", "win variation \\(umamusume\\)"],
      ["UNKNOWN_TAG", "win variation \\(dramatic tutu\\) \\(umamusume\\)"],
      ["DICT_TAG", "umamusume"],
      ["DICT_TAG", "chromatic aberration"],
      [
        "SENTENCE",
        "A dramatic, painterly anime illustration of Win Variation posed like a delicate ballerina and marionette.",
      ],
      [
        "SENTENCE",
        "Bright, glowing warm-white beams of light wrap tightly around her wrists.",
      ],
    ]);
  });

  it("separates trailing tags placed after a sentence on the same line", () => {
    const prompt = "She stands on the rooftop. 1girl, solo, blue eyes";
    const cst = parsePromptCst(prompt, DICT);

    expect(cst.spans.map((s) => [s.kind, s.rawText])).toEqual([
      ["SENTENCE", "She stands on the rooftop."],
      ["DICT_TAG", "1girl"],
      ["DICT_TAG", "solo"],
      ["DICT_TAG", "blue eyes"],
    ]);
  });

  it("keeps unfinished lowercase tag separate from following sentence and stays active on trailing space", () => {
    const prompt = "1girl, solo, chromatic , A dramatic, painterly anime illustration.";
    const cst = parsePromptCst(prompt, DICT);

    expect(cst.spans.map((s) => [s.kind, s.rawText])).toEqual([
      ["DICT_TAG", "1girl"],
      ["DICT_TAG", "solo"],
      ["UNKNOWN_TAG", "chromatic"],
      ["SENTENCE", "A dramatic, painterly anime illustration."],
    ]);

    const spacePos = prompt.indexOf("chromatic ") + "chromatic ".length;
    const active = findActiveSpanAtPos(cst, spacePos);
    expect(active?.rawText).toBe("chromatic");
  });

  it("never misclassifies a tag line ending with a short 1-char or dotted unknown tag as a sentence", () => {
    const prompt = "1girl, solo, q.\nA dramatic, painterly anime illustration.";
    const cst = parsePromptCst(prompt, DICT);

    expect(cst.spans.map((s) => [s.kind, s.rawText])).toEqual([
      ["DICT_TAG", "1girl"],
      ["DICT_TAG", "solo"],
      ["UNKNOWN_TAG", "q."],
      ["SENTENCE", "A dramatic, painterly anime illustration."],
    ]);
  });

  it("keeps a single-letter capitalized unknown tag before a glued sentence separate on commit", () => {
    const prompt = "1girl, solo, Q, A dramatic, painterly anime illustration.";
    const cst = parsePromptCst(prompt, DICT);

    expect(cst.spans.map((s) => [s.kind, s.rawText])).toEqual([
      ["DICT_TAG", "1girl"],
      ["DICT_TAG", "solo"],
      ["UNKNOWN_TAG", "Q"],
      ["SENTENCE", "A dramatic, painterly anime illustration."],
    ]);
  });
});

describe("toggleInlineMute & adjustWeight", () => {
  it("toggles /* ... */ and flattens nested comments when muting outer range", () => {
    const initial = "1girl, /* solo */, blue eyes";
    const muted = toggleInlineMute(initial, { from: 0, to: initial.length });
    expect(muted.text).toBe("/* 1girl, solo , blue eyes */");

    const unmuted = toggleInlineMute(muted.text, muted.newRange);
    expect(unmuted.text).toBe("1girl, solo , blue eyes");
  });

  it("adjusts weight with ±0.1 step, clamps [0.1, 3.0], and unwraps at 1.0", () => {
    const text = "blue eyes";
    const up = adjustWeight(text, { from: 0, to: text.length }, 0.1);
    expect(up.text).toBe("(blue eyes:1.1)");

    const back = adjustWeight(up.text, up.newRange, -0.1);
    expect(back.text).toBe("blue eyes");

    const capped = adjustWeight("(blue eyes:3.0)", { from: 0, to: 15 }, 0.5);
    expect(capped.text).toBe("(blue eyes:3.0)");
  });
});
