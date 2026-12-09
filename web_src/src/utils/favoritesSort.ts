import type { FavoriteItem } from "@/types";

export interface RankedFavoriteItem {
  item: FavoriteItem;
  badge?: "recent_used" | "recent_added";
  score: number;
}

export function normalizeFavoriteContent(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
}

function scoreSingleToken(item: FavoriteItem, token: string): number {
  const alias = item.alias.toLowerCase();
  const content = item.content.toLowerCase();
  const note = item.note.toLowerCase();

  if (alias) {
    if (alias === token) return 100;
    if (alias.startsWith(token)) return 85;
    const aliasIdx = alias.indexOf(token);
    if (aliasIdx >= 0) return 65 - Math.min(10, aliasIdx * 0.2);
  }

  if (content.startsWith(token)) return 75;
  const contentIdx = content.indexOf(token);
  if (contentIdx >= 0) {
    return 50 - Math.min(10, contentIdx * 0.1);
  }

  if (note && note.includes(token)) {
    return 35;
  }

  return 0;
}

/**
 * Rank favorites for "/" autocomplete:
 * - Empty query:
 *   1) Top `recentUsedCount` (n) items by `last_used_at` DESC (where last_used_at != null)
 *   2) Top `recentAddedCount` (m) remaining items by `created_at` DESC
 *   3) Remaining items by `use_count` DESC, then `last_used_at` DESC, then `created_at` DESC
 * - Non-empty query:
 *   Filter items matching all space-separated tokens, then sort by:
 *   matchScore DESC -> use_count DESC -> created_at DESC -> last_used_at DESC
 */
export function rankFavoritesForAutocomplete(
  items: FavoriteItem[],
  query: string,
  recentUsedCount = 1,
  recentAddedCount = 1,
  limit = 20
): RankedFavoriteItem[] {
  const trimmed = query.trim().toLowerCase();
  const n = Math.max(0, Math.floor(recentUsedCount));
  const m = Math.max(0, Math.floor(recentAddedCount));

  if (!trimmed) {
    const result: RankedFavoriteItem[] = [];
    const seen = new Set<string>();

    // 1. Most recently used n items
    if (n > 0) {
      const used = items
        .filter((it) => it.last_used_at !== null)
        .sort((a, b) => (b.last_used_at ?? 0) - (a.last_used_at ?? 0));
      for (const it of used) {
        if (result.length >= n) break;
        seen.add(it.id);
        result.push({ item: it, badge: "recent_used", score: 0 });
      }
    }

    // 2. Most recently added m items (deduplicated)
    if (m > 0) {
      const added = items
        .filter((it) => !seen.has(it.id))
        .sort((a, b) => b.created_at - a.created_at);
      let addedCount = 0;
      for (const it of added) {
        if (addedCount >= m) break;
        seen.add(it.id);
        result.push({ item: it, badge: "recent_added", score: 0 });
        addedCount += 1;
      }
    }

    // 3. Remaining sorted by use_count DESC, last_used_at DESC, created_at DESC
    const rest = items
      .filter((it) => !seen.has(it.id))
      .sort((a, b) => {
        if (b.use_count !== a.use_count) return b.use_count - a.use_count;
        const luDiff = (b.last_used_at ?? 0) - (a.last_used_at ?? 0);
        if (luDiff !== 0) return luDiff;
        return b.created_at - a.created_at;
      });

    for (const it of rest) {
      result.push({ item: it, score: 0 });
    }

    return result.slice(0, limit);
  }

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const matched: RankedFavoriteItem[] = [];

  for (const it of items) {
    let totalScore = 0;
    let allMatched = true;
    for (const tok of tokens) {
      const s = scoreSingleToken(it, tok);
      if (s <= 0) {
        allMatched = false;
        break;
      }
      totalScore += s;
    }
    if (allMatched) {
      matched.push({ item: it, score: totalScore / tokens.length });
    }
  }

  matched.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.item.use_count !== a.item.use_count) return b.item.use_count - a.item.use_count;
    if (b.item.created_at !== a.item.created_at) return b.item.created_at - a.item.created_at;
    return (b.item.last_used_at ?? 0) - (a.item.last_used_at ?? 0);
  });

  return matched.slice(0, limit);
}
