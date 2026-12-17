export interface PlaceholderAutocompleteItem {
  value: string;
  description: string;
  keywords?: string[];
}

export interface SlashTriggerMatch {
  start: number;
  end: number;
  query: string;
}

/**
 * Find an active `/` trigger immediately preceding `caret` in `text`.
 * Returns null if the caret is not inside a `/...` token or if `/` is preceded by `/` or `:` (e.g. URLs).
 */
export function findSlashTrigger(text: string, caret: number): SlashTriggerMatch | null {
  if (caret < 1 || caret > text.length) return null;
  let i = caret - 1;
  while (i >= 0) {
    const ch = text[i];
    if (ch === "/") {
      const prev = i > 0 ? text[i - 1] : "";
      if (prev === "/" || prev === ":") return null;
      return {
        start: i,
        end: caret,
        query: text.slice(i + 1, caret),
      };
    }
    if (!/[a-zA-Z0-9_{}]/.test(ch)) {
      return null;
    }
    i--;
  }
  return null;
}

export function filterPlaceholderItems(
  items: readonly PlaceholderAutocompleteItem[],
  query: string
): PlaceholderAutocompleteItem[] {
  const q = query.trim().toLowerCase().replace(/^\{+|\}+$/g, "");
  if (!q) return [...items];
  return items.filter((item) => {
    const lowerVal = item.value.toLowerCase();
    const bare = lowerVal.replace(/^\{+|\}+$/g, "");
    if (bare.includes(q) || lowerVal.includes(q)) return true;
    return (item.keywords ?? []).some((kw) => kw.toLowerCase().includes(q));
  });
}

export function applyPlaceholderSelection(
  text: string,
  triggerStart: number,
  caret: number,
  replacement: string
): { text: string; caret: number } {
  const before = text.slice(0, triggerStart);
  const after = text.slice(caret);
  return {
    text: `${before}${replacement}${after}`,
    caret: triggerStart + replacement.length,
  };
}
