import { describe, expect, it } from "vitest";
import {
  applyPlaceholderSelection,
  filterPlaceholderItems,
  findSlashTrigger,
  type PlaceholderAutocompleteItem,
} from "../src/utils/placeholderAutocomplete";

const DEFAULT_ITEMS: PlaceholderAutocompleteItem[] = [
  { value: "{tags}", description: "Tags only", keywords: ["tag", "tags"] },
  { value: "{prompts}", description: "Full prompt text", keywords: ["prompt", "prompts"] },
];

describe("placeholderAutocomplete", () => {
  it("triggers on bare slash at start, after space, or after CJK text", () => {
    expect(findSlashTrigger("/", 1)).toEqual({ start: 0, end: 1, query: "" });
    expect(findSlashTrigger("rewrite /", 9)).toEqual({ start: 8, end: 9, query: "" });
    expect(findSlashTrigger("优化一下/", 5)).toEqual({ start: 4, end: 5, query: "" });
  });

  it("extracts trailing query after slash", () => {
    expect(findSlashTrigger("use /ta", 7)).toEqual({ start: 4, end: 7, query: "ta" });
    expect(findSlashTrigger("use /pro and more", 8)).toEqual({ start: 4, end: 8, query: "pro" });
  });

  it("does not trigger on URL slashes or across whitespace", () => {
    expect(findSlashTrigger("https://", 8)).toBeNull();
    expect(findSlashTrigger("http:/", 6)).toBeNull();
    expect(findSlashTrigger("foo / bar", 9)).toBeNull();
    expect(findSlashTrigger("foo /\nbar", 9)).toBeNull();
  });

  it("lists {tags} and {prompts} by default and filters by query", () => {
    expect(filterPlaceholderItems(DEFAULT_ITEMS, "").map((i) => i.value)).toEqual([
      "{tags}",
      "{prompts}",
    ]);
    expect(filterPlaceholderItems(DEFAULT_ITEMS, "t").map((i) => i.value)).toEqual([
      "{tags}",
      "{prompts}",
    ]);
    expect(filterPlaceholderItems(DEFAULT_ITEMS, "tag").map((i) => i.value)).toEqual(["{tags}"]);
    expect(filterPlaceholderItems(DEFAULT_ITEMS, "pro").map((i) => i.value)).toEqual([
      "{prompts}",
    ]);
    expect(filterPlaceholderItems(DEFAULT_ITEMS, "xyz")).toEqual([]);
  });

  it("replaces trigger token and places caret after inserted placeholder", () => {
    const res = applyPlaceholderSelection("refine /ta please", 7, 10, "{tags}");
    expect(res).toEqual({ text: "refine {tags} please", caret: 13 });
  });
});
