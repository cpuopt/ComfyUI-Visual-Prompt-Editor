import { PromptCst, PromptSpan, TagBlock, TextRange } from "../types";

export function normalizeTagKey(tag: string): string {
  return tag
    .trim()
    .toLowerCase()
    .replace(/\\([()[\]{}])/g, "$1")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ");
}

/**
 * Strip ComfyUI outer weight wrapper like `(masterpiece:1.2)` or `((blue eyes))`
 * without breaking escaped parentheses `\(foo\)`.
 */
export function unwrapWeightShell(raw: string): {
  inner: string;
  weight: number;
  hasExplicitWeight: boolean;
} {
  let trimmed = raw.trim();
  const explicitMatch = trimmed.match(/^\(([\s\S]+):(\d+(?:\.\d+)?)\)$/);
  if (explicitMatch && !trimmed.startsWith("\\(")) {
    const inner = explicitMatch[1].trim();
    const parsed = Number.parseFloat(explicitMatch[2]);
    if (!Number.isNaN(parsed)) {
      return { inner, weight: parsed, hasExplicitWeight: true };
    }
  }

  let depth = 0;
  while (
    trimmed.startsWith("(") &&
    trimmed.endsWith(")") &&
    !trimmed.startsWith("\\(") &&
    !trimmed.endsWith("\\)")
  ) {
    const candidate = trimmed.slice(1, -1).trim();
    if (!candidate) break;
    trimmed = candidate;
    depth += 1;
  }

  if (depth > 0) {
    return {
      inner: trimmed,
      weight: Number((1.1 ** depth).toFixed(2)),
      hasExplicitWeight: false,
    };
  }

  return { inner: trimmed, weight: 1.0, hasExplicitWeight: false };
}

/**
 * Determine whether a line contains a true sentence-ending period, ignoring:
 * - decimals inside weights (`:1.2`) or versions (`v1.5`)
 * - ellipses (`...`)
 * - LoRA tags (`<lora:foo:0.8>`)
 * - inline mute blocks (`/* ... *\/`)
 */
function hasTrueSentencePeriod(line: string): boolean {
  const sanitized = line
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\d+\.\d+/g, " ")
    .replace(/\.{2,}/g, " ")
    .trim();
  return /(?:^|[^\d.])\.(?:\s|$|["')\]])/.test(sanitized) || /[。！？]/.test(sanitized);
}

function isSpecialToken(clean: string): boolean {
  return clean === "BREAK" || /^<[^>]+>$/.test(clean);
}

/**
 * Split a line by top-level commas (`,` or `，`), respecting parentheses and `/* ... *\/` blocks.
 */
function splitTopLevelCommas(
  line: string,
  lineStartOffset: number
): Array<{ from: number; to: number; text: string }> {
  const segments: Array<{ from: number; to: number; text: string }> = [];
  let parenDepth = 0;
  let inComment = false;
  let segStart = 0;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    const next = line[i + 1];

    if (inComment) {
      if (ch === "*" && next === "/") {
        inComment = false;
        i += 1;
      }
      continue;
    }

    if (ch === "\\" && next !== undefined) {
      i += 1;
      continue;
    }

    if (ch === "/" && next === "*") {
      inComment = true;
      i += 1;
      continue;
    }

    if (ch === "(" || ch === "[" || ch === "{") {
      parenDepth += 1;
      continue;
    }
    if (ch === ")" || ch === "]" || ch === "}") {
      parenDepth = Math.max(0, parenDepth - 1);
      continue;
    }

    if (parenDepth === 0 && (ch === "," || ch === "，")) {
      segments.push({
        from: lineStartOffset + segStart,
        to: lineStartOffset + i,
        text: line.slice(segStart, i),
      });
      segStart = i + 1;
    }
  }

  segments.push({
    from: lineStartOffset + segStart,
    to: lineStartOffset + line.length,
    text: line.slice(segStart),
  });

  return segments;
}

function trimRange(raw: string, baseFrom: number): { from: number; to: number; text: string } {
  const lead = raw.match(/^\s*/)?.[0].length ?? 0;
  const trail = raw.match(/\s*$/)?.[0].length ?? 0;
  const from = baseFrom + lead;
  const to = Math.max(from, baseFrom + raw.length - trail);
  return { from, to, text: raw.slice(lead, raw.length - trail) };
}

/**
 * Split a natural-language line into individual sentences at true sentence terminators
 * (`.`, `!`, `?`, `。`, `！`, `？`), ignoring decimals (`1.2`, `v1.5`), ellipses (`...`),
 * and `/* ... *\/` mute blocks.
 */
function splitSentencesInLine(
  line: string,
  lineStartOffset: number
): Array<{ from: number; to: number; text: string }> {
  const results: Array<{ from: number; to: number; text: string }> = [];
  let inComment = false;
  let segStart = 0;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    const next = line[i + 1];
    const prev = i > 0 ? line[i - 1] : "";

    if (inComment) {
      if (ch === "*" && next === "/") {
        inComment = false;
        i += 1;
      }
      continue;
    }

    if (ch === "/" && next === "*") {
      inComment = true;
      i += 1;
      continue;
    }

    const isCjkEnd = ch === "。" || ch === "！" || ch === "？";
    const isAsciiEnd = ch === "." || ch === "!" || ch === "?";
    if (!isCjkEnd && !isAsciiEnd) {
      continue;
    }

    if (ch === ".") {
      // Skip decimals (1.2, v1.5) and ellipses (...)
      if (/\d/.test(prev) && next !== undefined && /\d/.test(next)) {
        continue;
      }
      if (prev === "." || next === ".") {
        continue;
      }
    }

    // Consume closing quotes/parens right after sentence punctuation
    let endIdx = i + 1;
    while (endIdx < line.length && /["')\]”’》]/.test(line[endIdx])) {
      endIdx += 1;
    }

    // For ASCII punctuation, require whitespace or end-of-line after terminator
    if (isAsciiEnd && endIdx < line.length && !/\s/.test(line[endIdx])) {
      continue;
    }

    const trimmed = trimRange(line.slice(segStart, endIdx), lineStartOffset + segStart);
    if (trimmed.text.length > 0) {
      results.push(trimmed);
    }
    segStart = endIdx;
    i = endIdx - 1;
  }

  if (segStart < line.length) {
    const tail = trimRange(line.slice(segStart), lineStartOffset + segStart);
    if (tail.text.length > 0) {
      results.push(tail);
    }
  }

  return results;
}

function looksLikeShortUnfinishedTag(text: string): boolean {
  if (!text || hasTrueSentencePeriod(text)) return false;
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length < 1 || words.length > 3) return false;
  // Single short words (even capitalized like `X` or `Rem`) or 2-3 lowercase words are unfinished/custom tags,
  // whereas multi-word capitalized openers like `A dramatic` or capitalized adjectives like `Bright` followed by
  // prose start a sentence.
  if (words.length === 1) {
    if (/^[A-Z][a-z]{2,}$/.test(words[0])) {
      return false;
    }
    return !/^(?:A|An|The|She|He|It|They|Her|His|Their|In|On|At|With)$/.test(words[0]);
  }
  return !/^[A-Z]/.test(text);
}

function isTagLikePart(text: string, dictKeys: Set<string>): boolean {
  if (!text || hasTrueSentencePeriod(text)) return false;
  if (text.startsWith("/*") && text.endsWith("*/")) return true;
  if (isSpecialToken(text)) return true;
  const { inner, hasExplicitWeight } = unwrapWeightShell(text);
  if (hasExplicitWeight) return true;
  const normKey = normalizeTagKey(inner);
  return normKey.length > 0 && dictKeys.has(normKey);
}

/**
 * Pure lossless Prompt CST / Span Parser.
 */
export function parsePromptCst(rawText: string, dictKeys: Set<string>): PromptCst {
  const spans: PromptSpan[] = [];
  const tagBlocks: TagBlock[] = [];
  let spanSeq = 0;
  let blockSeq = 0;

  const emitTagParts = (
    parts: Array<{ from: number; to: number; text: string }>,
    lineIndex: number
  ): void => {
    let currentBlock: TagBlock | null = null;
    for (const part of parts) {
      if (part.text.startsWith("/*") && part.text.endsWith("*/")) {
        currentBlock = null;
        spans.push({
          id: `sp_${++spanSeq}`,
          kind: "MUTE_BLOCK",
          from: part.from,
          to: part.to,
          rawText: part.text,
          cleanText: part.text.slice(2, -2).trim(),
          lineIndex,
        });
        continue;
      }

      const { inner } = unwrapWeightShell(part.text);
      const normKey = normalizeTagKey(inner);
      const isKnownTag = normKey.length > 0 && dictKeys.has(normKey);

      if (isKnownTag) {
        if (!currentBlock) {
          currentBlock = {
            id: `blk_${++blockSeq}`,
            lineIndex,
            from: part.from,
            to: part.to,
            spanIds: [],
          };
          tagBlocks.push(currentBlock);
        }
        const id = `sp_${++spanSeq}`;
        currentBlock.to = part.to;
        currentBlock.spanIds.push(id);
        spans.push({
          id,
          kind: "DICT_TAG",
          from: part.from,
          to: part.to,
          rawText: part.text,
          cleanText: inner,
          lineIndex,
          blockId: currentBlock.id,
        });
      } else {
        currentBlock = null;
        spans.push({
          id: `sp_${++spanSeq}`,
          kind: "UNKNOWN_TAG",
          from: part.from,
          to: part.to,
          rawText: part.text,
          cleanText: inner,
          lineIndex,
        });
      }
    }
  };

  const emitSentencePiece = (
    piece: { from: number; to: number; text: string },
    lineIndex: number
  ): void => {
    if (
      piece.text.startsWith("/*") &&
      piece.text.endsWith("*/") &&
      piece.text.indexOf("*/") === piece.text.length - 2
    ) {
      spans.push({
        id: `sp_${++spanSeq}`,
        kind: "MUTE_BLOCK",
        from: piece.from,
        to: piece.to,
        rawText: piece.text,
        cleanText: piece.text.slice(2, -2).trim(),
        lineIndex,
      });
      return;
    }

    const pieceParts = splitTopLevelCommas(piece.text, piece.from)
      .map((p) => trimRange(p.text, p.from))
      .filter((p) => p.text.length > 0);

    // If this piece has no sentence period and looks like pure comma-separated tags
    // (e.g. tags placed after a sentence on the same line: "She smiles. 1girl, solo")
    if (
      !hasTrueSentencePeriod(piece.text) &&
      pieceParts.length >= 2 &&
      pieceParts.some((p) => isTagLikePart(p.text, dictKeys))
    ) {
      emitTagParts(pieceParts, lineIndex);
      return;
    }

    // Detect a leading run of Danbooru tags glued onto the start of a sentence on the same line
    // (e.g. "1girl, solo, chromatic aberration,A dramatic, painterly anime illustration...")
    if (pieceParts.length >= 2) {
      const firstProseIdx = pieceParts.findIndex(
        (p) =>
          hasTrueSentencePeriod(p.text) ||
          (!isTagLikePart(p.text, dictKeys) && p.text.split(/\s+/).length >= 6)
      );

      if (firstProseIdx > 0) {
        let lastTagIdx = firstProseIdx - 1;
        while (lastTagIdx >= 0 && !isTagLikePart(pieceParts[lastTagIdx].text, dictKeys)) {
          lastTagIdx -= 1;
        }

        if (lastTagIdx >= 0) {
          // Keep short lowercase unfinished/unknown tags (e.g. "chromatic" while editing
          // "chromatic aberration") out of the following natural-language sentence.
          while (
            lastTagIdx + 1 < firstProseIdx &&
            looksLikeShortUnfinishedTag(pieceParts[lastTagIdx + 1].text)
          ) {
            lastTagIdx += 1;
          }

          const nextPartText = pieceParts[lastTagIdx + 1]?.text ?? "";
          const looksLikeCapitalizedProseOpener =
            lastTagIdx <= 1 &&
            /^[A-Z][a-z]+$/.test(pieceParts[0].text) &&
            /^[a-z]/.test(nextPartText);

          if (!looksLikeCapitalizedProseOpener) {
            emitTagParts(pieceParts.slice(0, lastTagIdx + 1), lineIndex);
            const sentenceStart = pieceParts[lastTagIdx + 1].from;
            const sentenceText = piece.text.slice(sentenceStart - piece.from);
            const trimmedSentence = trimRange(sentenceText, sentenceStart);
            if (trimmedSentence.text.length > 0) {
              spans.push({
                id: `sp_${++spanSeq}`,
                kind: "SENTENCE",
                from: trimmedSentence.from,
                to: trimmedSentence.to,
                rawText: trimmedSentence.text,
                cleanText: trimmedSentence.text.replace(/\/\*[\s\S]*?\*\//g, "").trim(),
                lineIndex,
              });
            }
            return;
          }
        }
      }
    }

    spans.push({
      id: `sp_${++spanSeq}`,
      kind: "SENTENCE",
      from: piece.from,
      to: piece.to,
      rawText: piece.text,
      cleanText: piece.text.replace(/\/\*[\s\S]*?\*\//g, "").trim(),
      lineIndex,
    });
  };

  const lines = rawText.split("\n");
  let offset = 0;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    const lineStart = offset;
    const lineEnd = lineStart + line.length;
    offset = lineEnd + 1; // +1 for '\n'

    const trimmedLine = trimRange(line, lineStart);
    if (!trimmedLine.text) {
      continue;
    }

    // Whole-line inline mute block
    if (
      trimmedLine.text.startsWith("/*") &&
      trimmedLine.text.endsWith("*/") &&
      trimmedLine.text.indexOf("*/") === trimmedLine.text.length - 2
    ) {
      spans.push({
        id: `sp_${++spanSeq}`,
        kind: "MUTE_BLOCK",
        from: trimmedLine.from,
        to: trimmedLine.to,
        rawText: trimmedLine.text,
        cleanText: trimmedLine.text.slice(2, -2).trim(),
        lineIndex,
      });
      continue;
    }

    const parts = splitTopLevelCommas(line, lineStart)
      .map((p) => trimRange(p.text, p.from))
      .filter((p) => p.text.length > 0);

    // Determine whether this logical line is a natural language sentence line.
    // Never classify a comma-separated line of short lowercase tokens (e.g. `1girl, solo, q`,
    // where `q` is a newly typed 1-char unfinished tag) as a sentence line just because `q.` or
    // similar didn't match dictionary keys!
    const hasTagPrefix =
      parts.length >= 2 &&
      (isTagLikePart(parts[0].text, dictKeys) || looksLikeShortUnfinishedTag(parts[0].text));
    const hasProseSegment = parts.some(
      (p) =>
        (hasTrueSentencePeriod(p.text) && p.text.trim().split(/\s+/).length >= 3) ||
        (!isTagLikePart(p.text, dictKeys) && p.text.split(/\s+/).length >= 6)
    );
    const looksLikeSentenceLine =
      (!hasTagPrefix && hasTrueSentencePeriod(trimmedLine.text)) ||
      (hasTagPrefix && hasProseSegment) ||
      (parts.length === 1 &&
        !isSpecialToken(parts[0].text) &&
        !dictKeys.has(normalizeTagKey(unwrapWeightShell(parts[0].text).inner)) &&
        (/^[A-Z]/.test(trimmedLine.text) || trimmedLine.text.split(/\s+/).length >= 4));

    if (looksLikeSentenceLine) {
      const sentencePieces = splitSentencesInLine(line, lineStart);
      for (const piece of sentencePieces) {
        emitSentencePiece(piece, lineIndex);
      }
      continue;
    }

    // Tag-style line: classify each comma-separated token and group adjacent DICT_TAG spans
    emitTagParts(parts, lineIndex);
  }

  return { rawText, spans, tagBlocks };
}

/**
 * Find the active dashed-box range for a cursor position.
 * - Dictionary-recognized tag -> that tag's range.
 * - Unrecognized token on a sentence line or sentence -> sentence range.
 * - Unknown token on a tag line -> that token's line/span range.
 */
export function findActiveSpanAtPos(cst: PromptCst, pos: number): PromptSpan | null {
  for (const span of cst.spans) {
    if (pos >= span.from && pos <= span.to) {
      return span;
    }
  }
  // If the cursor is sitting in trailing horizontal spaces right after a tag span WITHOUT
  // crossing a comma or newline (e.g. typing "chromatic " before "aberration"), keep that span active.
  for (let i = cst.spans.length - 1; i >= 0; i--) {
    const span = cst.spans[i];
    if (pos > span.to) {
      const gap = cst.rawText.slice(span.to, pos);
      if (/^[ \t]+$/.test(gap)) {
        return span;
      }
      break;
    }
  }
  return null;
}

/**
 * Expand selection range: if currently on a DICT_TAG inside a contiguous TAG_BLOCK,
 * expand to the full contiguous TAG_BLOCK.
 */
export function expandSelectionRange(
  cst: PromptCst,
  current: TextRange
): TextRange | null {
  const active = cst.spans.find((s) => s.from === current.from && s.to === current.to);
  if (active && active.kind === "DICT_TAG" && active.blockId) {
    const block = cst.tagBlocks.find((b) => b.id === active.blockId);
    if (block && (block.from !== current.from || block.to !== current.to)) {
      return { from: block.from, to: block.to };
    }
  }
  return null;
}

/**
 * Toggle C-style /* ... *\/ inline mute on a range, flattening any nested comments inside.
 */
export function toggleInlineMute(
  fullText: string,
  range: TextRange
): { text: string; newRange: TextRange } {
  const slice = fullText.slice(range.from, range.to);
  const trimmed = slice.trim();

  let replacement: string;
  if (
    trimmed.startsWith("/*") &&
    trimmed.endsWith("*/") &&
    trimmed.indexOf("*/") === trimmed.length - 2
  ) {
    replacement = trimmed.slice(2, -2).trim();
  } else {
    // Flatten any existing inner /* or */ tokens to guarantee non-nested valid comments
    const flattened = slice.replace(/\/\*|\*\//g, "").replace(/\s{2,}/g, " ").trim();
    replacement = `/* ${flattened} */`;
  }

  const nextText = fullText.slice(0, range.from) + replacement + fullText.slice(range.to);
  return {
    text: nextText,
    newRange: { from: range.from, to: range.from + replacement.length },
  };
}

/**
 * Adjust ComfyUI weight `(content:1.1)` on a range with step ±0.1, clamp [0.1, 3.0], unwrap at 1.0.
 */
export function adjustWeight(
  fullText: string,
  range: TextRange,
  delta: number
): { text: string; newRange: TextRange } {
  const slice = fullText.slice(range.from, range.to);
  const { inner, weight } = unwrapWeightShell(slice);
  const clamped = Math.min(3.0, Math.max(0.1, Math.round((weight + delta) * 10) / 10));

  const replacement = clamped === 1.0 ? inner : `(${inner}:${clamped.toFixed(1)})`;
  const nextText = fullText.slice(0, range.from) + replacement + fullText.slice(range.to);
  return {
    text: nextText,
    newRange: { from: range.from, to: range.from + replacement.length },
  };
}
