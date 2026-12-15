import { expect, it } from "vitest";
import { promptContext } from "../src/ai/promptContext";

it("keeps weighted and unknown tags in source order, excluding prose and muted content", () => {
  const text = "(blue eyes:1.2), custom_tag, 1girl\nA woman stands in front of the house.\n/* hidden */";
  expect(promptContext(text, new Set(["blue eyes", "1girl"]))).toEqual({
    full_text: text, tags: "(blue eyes:1.2), custom_tag, 1girl",
  });
  expect(promptContext("A woman stands in front of the house.", new Set()).tags).toBe("");
});
