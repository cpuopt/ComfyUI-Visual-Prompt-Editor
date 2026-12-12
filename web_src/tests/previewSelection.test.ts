import { expect, it } from "vitest";
import { getActivePreviewItem, restorePreviewSelection } from "../src/utils/previewHelper";

const items = ["a", "b", "c"].map(id => ({
  id, asset_hash: id.repeat(64), source_url: "", inline_base64: null
}));
const saved = { items, active_index: 2 };

it("restores the last selected original even after reordering", () => {
  const workflow = { items: [items[1], items[2], items[0]], active_index: 0 };
  const restored = restorePreviewSelection(workflow, saved);
  expect(restored.active_index).toBe(1);
  expect(getActivePreviewItem(restored)?.asset_hash).toBe(items[2].asset_hash);
  expect(restored.items).toBe(workflow.items);
});

it("keeps the workflow selection if the saved image is gone or replaced", () => {
  const workflow = { items: items.slice(0, 2), active_index: 1 };
  expect(restorePreviewSelection(workflow, saved)).toBe(workflow);
  const replaced = { items: [...workflow.items, { ...items[2], asset_hash: "new" }], active_index: 1 };
  expect(restorePreviewSelection(replaced, saved)).toBe(replaced);
});

it("restores all previews when workflow metadata is missing", () => {
  expect(restorePreviewSelection({ items: [], active_index: 0 }, saved)).toBe(saved);
});
