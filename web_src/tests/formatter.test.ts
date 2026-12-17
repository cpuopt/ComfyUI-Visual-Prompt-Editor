import { describe, expect, it } from "vitest";
import {
  formatNaturalLanguageOneSentencePerLine,
  formatPromptText,
  reflowPromptToWidth,
  visualColWidth,
  wrapLongLines,
} from "../src/parser/formatter";

const DICT = new Set([
  "1girl",
  "solo",
  "blue eyes",
  "long hair",
  "masterpiece",
  "chromatic aberration",
]);

describe("prompt formatter", () => {
  it("normalizes tag commas, spacing, weights, and blank lines without splitting sentences", () => {
    const input =
      "\n  1girl ,  solo,,   blue eyes ， (masterpiece : 1.2) ,  \n\n\nShe stands   under the moonlight .  She smiles softly .,  \n\n";
    const formatted = formatPromptText(input, DICT);
    expect(formatted).toBe(
      "1girl, solo, blue eyes, (masterpiece:1.2),\n\nShe stands under the moonlight. She smiles softly."
    );
  });

  it("separates tags glued onto the start of a sentence on the same line", () => {
    const input = "1girl, solo, chromatic aberration,A dramatic, painterly anime illustration.";
    const formatted = formatPromptText(input, DICT);
    expect(formatted).toBe(
      "1girl, solo, chromatic aberration,\nA dramatic, painterly anime illustration."
    );
  });

  it("splits natural-language sentences onto individual lines while preserving tags and decimals", () => {
    const input =
      "1girl, solo, (masterpiece:1.2),\nShe stands with both arms raised. She gazes back at the viewer! Version v1.5 looks crisp... Bright beams wrap around her wrists.";
    const formatted = formatNaturalLanguageOneSentencePerLine(input, DICT);
    expect(formatted).toBe(
      [
        "1girl, solo, (masterpiece:1.2),",
        "She stands with both arms raised.",
        "She gazes back at the viewer!",
        "Version v1.5 looks crisp... Bright beams wrap around her wrists.",
      ].join("\n")
    );
  });

  it("splits Chinese natural-language sentences onto individual lines", () => {
    const input = "1girl, solo,\n她站在月光下。微风吹过她的长发！夜空繁星点点？";
    const formatted = formatNaturalLanguageOneSentencePerLine(input, DICT);
    expect(formatted).toBe(
      ["1girl, solo,", "她站在月光下。", "微风吹过她的长发！", "夜空繁星点点？"].join("\n")
    );
  });
});

describe("wrapLongLines", () => {
  it("wraps long tag lines at comma boundaries and preserves final trailing comma state", () => {
    const withComma = "1girl, solo, blue eyes, long hair, masterpiece, chromatic aberration,";
    const wrappedWith = wrapLongLines(withComma, DICT, { maxChars: 30 });
    expect(wrappedWith).toBe(
      [
        "1girl, solo, blue eyes,",
        "long hair, masterpiece,",
        "chromatic aberration,",
      ].join("\n")
    );

    const withoutComma = "1girl, solo, blue eyes, long hair, masterpiece";
    const wrappedWithout = wrapLongLines(withoutComma, DICT, { maxChars: 30 });
    expect(wrappedWithout).toBe(
      ["1girl, solo, blue eyes,", "long hair, masterpiece"].join("\n")
    );
  });

  it("leaves short tag lines untouched and keeps a single over-wide tag on its own line", () => {
    const shortLine = "1girl,  solo,blue eyes";
    expect(wrapLongLines(shortLine, DICT, { maxChars: 60 })).toBe(shortLine);

    const singleLongTag =
      "(extremely_detailed_cyberpunk_skyline_with_neon_reflections:1.25)";
    expect(wrapLongLines(singleLongTag, DICT, { maxChars: 30 })).toBe(singleLongTag);
  });

  it("splits over-wide multi-sentence lines at CST sentence boundaries while never splitting a single 220+ char sentence", () => {
    const longSingleSentence =
      "A lone traveler stands quietly at the edge of an ancient cliff overlooking a vast sea of glowing clouds while the distant twin moons cast long silver shadows across the weathered stone ruins below the starlit horizon.";
    expect(longSingleSentence.length).toBeGreaterThan(200);

    const input = `Sentence A. Sentence B.\n${longSingleSentence}`;
    // When width is narrow (20 cols), "Sentence A. Sentence B." (23 cols) splits into two soft-wrapped lines
    const narrow = reflowPromptToWidth(input, DICT, { maxChars: 20 });
    expect(narrow.text).toBe(["Sentence A.", "Sentence B.", longSingleSentence].join("\n"));
    // Only the break between Sentence A and Sentence B is soft; the original `\n` before longSingleSentence stays hard
    expect(narrow.softBreakPositions).toEqual(["Sentence A.".length]);

    // When width increases (60 cols), soft-wrapped sentences merge back while the hard break stays intact
    const wide = reflowPromptToWidth(narrow.text, DICT, {
      maxChars: 60,
      softBreakPositions: narrow.softBreakPositions,
    });
    expect(wide.text).toBe(input);
    expect(wide.softBreakPositions).toEqual([]);
  });

  it("reflows tags narrower then restores them when width increases, without ever merging hard breaks", () => {
    const p1 = "1girl, solo, blue eyes, long hair, masterpiece, chromatic aberration,";
    const p2 = "1girl, solo, blue eyes, long hair, masterpiece";
    const initial = `${p1}\n${p2}`;

    // Narrow width: both paragraphs wrap; the original `\n` between p1 and p2 is a hard break
    const narrow = reflowPromptToWidth(initial, DICT, { maxChars: 30 });
    expect(narrow.text).toBe(
      [
        "1girl, solo, blue eyes,",
        "long hair, masterpiece,",
        "chromatic aberration,",
        "1girl, solo, blue eyes,",
        "long hair, masterpiece",
      ].join("\n")
    );
    // All recorded soft breaks must point to `\n`, and the hard break after "chromatic aberration," must NOT be in softBreakPositions
    for (const pos of narrow.softBreakPositions) {
      expect(narrow.text[pos]).toBe("\n");
    }
    const hardBreakOffset = [
      "1girl, solo, blue eyes,",
      "long hair, masterpiece,",
      "chromatic aberration,",
    ].join("\n").length;
    expect(narrow.softBreakPositions).not.toContain(hardBreakOffset);
    expect(narrow.softBreakPositions.length).toBe(3);

    // Wide width: soft breaks are eliminated and each paragraph restores to 1 line, preserving the hard break
    const wide = reflowPromptToWidth(narrow.text, DICT, {
      maxChars: 100,
      softBreakPositions: narrow.softBreakPositions,
    });
    expect(wide.text).toBe(initial);
    expect(wide.softBreakPositions).toEqual([]);
  });

  it("uses visual column width (CJK = 2, ASCII = 1) when wrapping tag lines", () => {
    expect(visualColWidth("abc中文")).toBe(7);
    const input = "/* 中文注释标签一 */, /* 中文注释标签二 */, 1girl, solo";
    const wrapped = wrapLongLines(input, DICT, { maxChars: 28 });
    expect(wrapped.split("\n").length).toBeGreaterThan(1);
  });

  it("handles mixed tag + sentence lines: skips short lines, splits over-wide or multi-sentence lines with trailing comma", () => {
    const shortMixed = "1girl, A soft breeze blows.";
    expect(wrapLongLines(shortMixed, DICT, { maxChars: 60 })).toBe(shortMixed);

    const wideMixed =
      "1girl, solo, blue eyes, long hair, A dramatic anime illustration under moonlight.";
    expect(wrapLongLines(wideMixed, DICT, { maxChars: 40 })).toBe(
      [
        "1girl, solo, blue eyes, long hair,",
        "A dramatic anime illustration under moonlight.",
      ].join("\n")
    );

    const multiSentenceMixed = "1girl, Sentence A. Sentence B.";
    expect(wrapLongLines(multiSentenceMixed, DICT, { maxChars: 20 })).toBe(
      ["1girl,", "Sentence A.", "Sentence B."].join("\n")
    );
    expect(wrapLongLines(multiSentenceMixed, DICT, { maxChars: 80 })).toBe(
      multiSentenceMixed
    );
  });

  it("preserves blank lines and cross-line /* ... */ comments intact", () => {
    const input = [
      "1girl, solo,",
      "",
      "/* multi-line comment start",
      "   1girl, solo, blue eyes, long hair, masterpiece, chromatic aberration",
      "   multi-line comment end */",
      "",
      "1girl, solo, blue eyes, long hair, masterpiece,",
    ].join("\n");
    const wrapped = wrapLongLines(input, DICT, { maxChars: 30 });
    expect(wrapped).toBe(
      [
        "1girl, solo,",
        "",
        "/* multi-line comment start",
        "   1girl, solo, blue eyes, long hair, masterpiece, chromatic aberration",
        "   multi-line comment end */",
        "",
        "1girl, solo, blue eyes,",
        "long hair, masterpiece,",
      ].join("\n")
    );
  });

  it("is idempotent on repeated invocations with carried softBreakPositions", () => {
    const input =
      "1girl, solo, blue eyes, long hair, masterpiece, chromatic aberration,\nSentence A. Sentence B.";
    const once = reflowPromptToWidth(input, DICT, { maxChars: 30 });
    const twice = reflowPromptToWidth(once.text, DICT, {
      maxChars: 30,
      softBreakPositions: once.softBreakPositions,
    });
    expect(twice.text).toBe(once.text);
    expect(twice.softBreakPositions).toEqual(once.softBreakPositions);
  });
});
