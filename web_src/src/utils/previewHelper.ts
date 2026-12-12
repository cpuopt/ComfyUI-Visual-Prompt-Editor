import { API_PREFIX } from "../api/client";
import { MAX_PREVIEW_IMAGES, VpePreviewCollection, VpePreviewItem, VpePreviewMeta } from "../types";

let previewIdCounter = 0;

export function createPreviewId(): string {
  previewIdCounter += 1;
  return `img_${Date.now().toString(36)}_${previewIdCounter.toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

export function isNonEmptyPreview(item: Partial<VpePreviewMeta> | null | undefined): boolean {
  if (!item) return false;
  return Boolean(item.asset_hash || item.source_url?.trim() || item.inline_base64);
}

export function emptyPreviewMeta(): VpePreviewMeta {
  return {
    source_url: "",
    asset_hash: null,
    inline_base64: null,
  };
}

export function normalizePreviewCollection(
  rawItems: Array<Partial<VpePreviewItem>> | undefined,
  rawActiveIndex: number | undefined,
  legacyPreview?: Partial<VpePreviewMeta> | null
): VpePreviewCollection {
  const items: VpePreviewItem[] = [];
  if (Array.isArray(rawItems) && rawItems.length > 0) {
    for (const raw of rawItems.slice(0, MAX_PREVIEW_IMAGES)) {
      if (!raw || !isNonEmptyPreview(raw)) continue;
      items.push({
        id: raw.id && String(raw.id).trim() ? String(raw.id) : createPreviewId(),
        source_url: String(raw.source_url || ""),
        asset_hash: raw.asset_hash ? String(raw.asset_hash) : null,
        inline_base64: raw.inline_base64 ? String(raw.inline_base64) : null,
      });
    }
  } else if (legacyPreview && isNonEmptyPreview(legacyPreview)) {
    items.push({
      id: createPreviewId(),
      source_url: String(legacyPreview.source_url || ""),
      asset_hash: legacyPreview.asset_hash ? String(legacyPreview.asset_hash) : null,
      inline_base64: legacyPreview.inline_base64 ? String(legacyPreview.inline_base64) : null,
    });
  }

  const active_index =
    items.length > 0
      ? Math.max(0, Math.min(Number(rawActiveIndex ?? 0) || 0, items.length - 1))
      : 0;
  return { items, active_index };
}

export function getActivePreviewItem(collection: VpePreviewCollection): VpePreviewItem | null {
  if (!collection.items.length) return null;
  const idx = Math.max(0, Math.min(collection.active_index, collection.items.length - 1));
  return collection.items[idx] ?? null;
}

// Node numbers can recur in unrelated workflows. Only restore a matching selection.
export function restorePreviewSelection(
  current: VpePreviewCollection,
  saved: VpePreviewCollection
): VpePreviewCollection {
  if (!current.items.length) return saved;
  const selected = getActivePreviewItem(saved);
  if (!selected) return current;
  const index = current.items.findIndex(item =>
    item.id === selected.id && item.asset_hash === selected.asset_hash &&
    item.source_url === selected.source_url
  );
  return index < 0 || index === current.active_index
    ? current
    : { items: current.items, active_index: index };
}

export function resolvePreviewFullSrc(item: VpePreviewMeta | null | undefined): string {
  if (!item) return "";
  if (item.asset_hash) {
    return `${API_PREFIX}/assets/${item.asset_hash}`;
  }
  return item.inline_base64 || "";
}

export function resolvePreviewThumbSrc(
  item: VpePreviewMeta | null | undefined,
  width = 384
): string {
  if (!item) return "";
  if (item.asset_hash) {
    return `${API_PREFIX}/assets/${item.asset_hash}?w=${width}`;
  }
  return item.inline_base64 || "";
}
