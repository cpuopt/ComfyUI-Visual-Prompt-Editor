import { describe, expect, it } from "vitest";
import type { FavoriteItem } from "@/types";
import { rankFavoritesForAutocomplete } from "@/utils/favoritesSort";

function makeFav(partial: Partial<FavoriteItem> & { id: string; content: string }): FavoriteItem {
  return {
    alias: "",
    note: "",
    preview_image_ids: [],
    use_count: 0,
    created_at: 1000,
    last_used_at: null,
    ...partial,
  };
}

describe("rankFavoritesForAutocomplete", () => {
  const items: FavoriteItem[] = [
    makeFav({ id: "a", content: "masterpiece, best quality", alias: "质量词", use_count: 10, created_at: 100, last_used_at: 500 }),
    makeFav({ id: "b", content: "cyberpunk neon city", alias: "赛博夜景", use_count: 2, created_at: 200, last_used_at: 900 }),
    makeFav({ id: "c", content: "watercolor soft lighting", alias: "水彩", use_count: 1, created_at: 300, last_used_at: null }),
    makeFav({ id: "d", content: "1girl, solo, blue eyes", alias: "蓝眼少女", use_count: 5, created_at: 150, last_used_at: 400 }),
  ];

  it("orders empty query as: top n recent_used + top m recent_added + remaining by use_count DESC", () => {
    const ranked = rankFavoritesForAutocomplete(items, "", 1, 1);
    expect(ranked.map((r) => r.item.id)).toEqual(["b", "c", "a", "d"]);
    expect(ranked[0].badge).toBe("recent_used");
    expect(ranked[1].badge).toBe("recent_added");
    expect(ranked[2].badge).toBeUndefined();
  });

  it("deduplicates when the most recently used item is also the most recently added", () => {
    const overlap = [
      makeFav({ id: "x", content: "newest and latest used", use_count: 1, created_at: 500, last_used_at: 1000 }),
      makeFav({ id: "y", content: "second newest", use_count: 2, created_at: 400, last_used_at: null }),
      makeFav({ id: "z", content: "high usage", use_count: 20, created_at: 100, last_used_at: 200 }),
    ];
    const ranked = rankFavoritesForAutocomplete(overlap, "", 1, 1);
    expect(ranked.map((r) => r.item.id)).toEqual(["x", "y", "z"]);
  });

  it("ranks non-empty query by match score, then use_count, created_at, last_used_at", () => {
    const ranked = rankFavoritesForAutocomplete(items, "cyber", 1, 1);
    expect(ranked.map((r) => r.item.id)).toEqual(["b"]);

    const aliasRanked = rankFavoritesForAutocomplete(items, "质量词", 1, 1);
    expect(aliasRanked.map((r) => r.item.id)).toEqual(["a"]);
  });
});
