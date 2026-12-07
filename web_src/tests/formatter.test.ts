import { describe, expect, it } from "vitest";
import {
  formatNaturalLanguageOneSentencePerLine,
  formatPromptText,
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
