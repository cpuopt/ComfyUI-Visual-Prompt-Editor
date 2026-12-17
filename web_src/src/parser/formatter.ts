import { parsePromptCst } from "./cst";
import type { PromptSpan } from "../types";

export interface PromptFormatOptions {
  autoSpaceAfterComma?: boolean;
  splitSentencesToLines?: boolean;
}

export interface WrapLongLinesOptions {
  maxChars: number;
  autoSpaceAfterComma?: boolean;
  /** Character offsets of existing non-hard (reflow-created) `\n` breaks that may be merged back. */
  softBreakPositions?: Iterable<number>;
  /**
   * Optional width measurement function (e.g. Canvas 2D pixel measurement of `.cm-content` font).
   * When provided, `maxChars` is interpreted in the same unit as `measureWidth` (e.g. pixels).
   * Defaults to `visualColWidth` (columns).
   */
  measureWidth?: (text: string) => number;
}

export interface ReflowWidthResult {
  text: string;
  /** Character offsets of all non-hard `\n` breaks in `text`. */
  softBreakPositions: number[];
}

type LineSpanGroup = {
  type: "tags" | "sentences";
  spans: PromptSpan[];
};

const WIDE_CHAR_RE =
  /[\u1100-\u115F\u2E80-\u9FFF\uAC00-\uD7A3\uF900-\uFAFF\uFE10-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]/;

/**
 * Estimate visual column width: CJK / fullwidth characters count as 2 columns, ASCII as 1.
 */
export function visualColWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += WIDE_CHAR_RE.test(ch) ? 2 : 1;
  }
  return width;
}

function groupSpansByLine(spans: PromptSpan[]): Map<number, PromptSpan[]> {
  const spansByLine = new Map<number, PromptSpan[]>();
  for (const span of spans) {
    const arr = spansByLine.get(span.lineIndex);
    if (arr) {
      arr.push(span);
    } else {
      spansByLine.set(span.lineIndex, [span]);
    }
  }
  return spansByLine;
}

function groupContiguousLineSpans(lineSpans: PromptSpan[]): LineSpanGroup[] {
  const groups: LineSpanGroup[] = [];
  for (const sp of lineSpans) {
    const groupType = sp.kind === "SENTENCE" ? "sentences" : "tags";
    const last = groups[groups.length - 1];
    if (last && last.type === groupType) {
      last.spans.push(sp);
    } else {
      groups.push({ type: groupType, spans: [sp] });
    }
  }
  return groups;
}

function cleanInlineSpacesOutsideComments(text: string): string {
  // Split around /* ... */ comments so we don't mangle comment interiors
  const parts = text.split(/(\/\*[\s\S]*?\*\/)/g);
  return parts
    .map((part) => {
      if (part.startsWith("/*") && part.endsWith("*/")) {
        return part;
      }
      return part.replace(/[ \t]{2,}/g, " ");
    })
    .join("");
}

function formatTagSpanText(span: PromptSpan): string {
  const raw = span.rawText.trim();
  if (span.kind === "MUTE_BLOCK" || raw === "BREAK" || /^<[^>]+>$/.test(raw)) {
    return raw;
  }
  let text = cleanInlineSpacesOutsideComments(raw).trim();
  // Normalize spaces around explicit ComfyUI weight colon: `(foo : 1.2)` -> `(foo:1.2)`
  text = text.replace(/^(\(+)([\s\S]+?)\s*:\s*(\d+(?:\.\d+)?)(\)+)$/, "$1$2:$3$4");
  return text;
}

function formatSentenceSpanText(span: PromptSpan): string {
  let text = cleanInlineSpacesOutsideComments(span.rawText).trim();
  // Clean accidental trailing comma right after a sentence-ending period (e.g. "effect.,")
  text = text.replace(/([.!?。！？])[,，]+$/g, "$1");
  // Remove stray space before common ASCII punctuation (`,`, `.`, `!`, `?`, `;`, `:`)
  text = text.replace(/([A-Za-z0-9\u4e00-\u9fff)\]"'])\s+([,.;!?])(?=\s|$|["')\]])/g, "$1$2");
  return text.trim();
}

function joinSentencesOnSingleLine(sentences: string[]): string {
  let out = "";
  for (const s of sentences) {
    if (!s) continue;
    if (!out) {
      out = s;
    } else if (/[。！？]$/.test(out)) {
      out += s;
    } else {
      out += ` ${s}`;
    }
  }
  return out;
}

/**
 * Normalize prompt formatting (whitespace, commas, blank lines, tag/sentence separation)
 * while preserving CST structure and optionally splitting natural-language sentences
 * onto individual lines.
 */
export function formatPromptText(
  text: string,
  dictKeys: Set<string>,
  options: PromptFormatOptions = {}
): string {
  const autoSpace = options.autoSpaceAfterComma ?? true;
  const splitSentencesToLines = options.splitSentencesToLines ?? false;
  const normalized = text.replace(/\r\n?/g, "\n");
  if (!normalized.trim()) {
    return "";
  }

  const cst = parsePromptCst(normalized, dictKeys);
  const rawLines = normalized.split("\n");
  const spansByLine = groupSpansByLine(cst.spans);

  const tagSep = autoSpace ? ", " : ",";
  const outputLines: string[] = [];
  let pendingBlank = false;

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx++) {
    const rawLine = rawLines[lineIdx];
    if (!rawLine.trim()) {
      if (outputLines.length > 0) {
        pendingBlank = true;
      }
      continue;
    }

    const lineSpans = spansByLine.get(lineIdx) ?? [];
    if (lineSpans.length === 0) {
      // Skip lines containing only stray commas/delimiters
      if (/^[,，\s]+$/.test(rawLine)) {
        continue;
      }
      if (pendingBlank) {
        outputLines.push("");
        pendingBlank = false;
      }
      outputLines.push(cleanInlineSpacesOutsideComments(rawLine).trim());
      continue;
    }

    if (pendingBlank) {
      outputLines.push("");
      pendingBlank = false;
    }

    // Group contiguous spans on this line into tag runs vs sentence runs
    const groups = groupContiguousLineSpans(lineSpans);

    const rawLineHadTrailingComma = /[,，][ \t]*$/.test(rawLine);

    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      const group = groups[gIdx];
      const isLastGroupOnLine = gIdx === groups.length - 1;
      if (group.type === "tags") {
        const formattedTags = group.spans
          .map((sp) => formatTagSpanText(sp))
          .filter((t) => t.length > 0);
        if (formattedTags.length === 0) continue;
        let lineOut = formattedTags.join(tagSep);
        const keepTrailingComma = isLastGroupOnLine ? rawLineHadTrailingComma : true;
        if (keepTrailingComma && !lineOut.endsWith(",")) {
          lineOut += ",";
        }
        outputLines.push(lineOut);
      } else {
        const formattedSentences = group.spans
          .map((sp) => formatSentenceSpanText(sp))
          .filter((s) => s.length > 0);
        if (formattedSentences.length === 0) continue;
        if (splitSentencesToLines) {
          for (const s of formattedSentences) {
            outputLines.push(s);
          }
        } else {
          outputLines.push(joinSentencesOnSingleLine(formattedSentences));
        }
      }
    }
  }

  return outputLines.join("\n");
}

export function formatNaturalLanguageOneSentencePerLine(
  text: string,
  dictKeys: Set<string>,
  options: Omit<PromptFormatOptions, "splitSentencesToLines"> = {}
): string {
  return formatPromptText(text, dictKeys, {
    ...options,
    splitSentencesToLines: true,
  });
}

function wrapTagTokensToLines(
  tokens: string[],
  maxWidth: number,
  tagSep: string,
  keepFinalTrailingComma: boolean,
  measure: (text: string) => number = visualColWidth
): string[] {
  const lines: string[] = [];
  let current = "";

  for (const token of tokens) {
    if (!current) {
      current = token;
      continue;
    }
    const candidate = current + tagSep + token;
    // Measure candidate including potential trailing comma on wrapped intermediate line
    const candidateForWidth = candidate.endsWith(",") ? candidate : `${candidate},`;
    if (measure(candidateForWidth) > maxWidth) {
      lines.push(current.endsWith(",") ? current : `${current},`);
      current = token;
    } else {
      current = candidate;
    }
  }

  if (current) {
    if (keepFinalTrailingComma && !current.endsWith(",")) {
      current += ",";
    }
    lines.push(current);
  }
  return lines;
}

/**
 * Scan raw lines to mark any line that participates in a multi-line `/* ... *\/` comment block.
 */
function findMultilineCommentLines(rawLines: string[]): Set<number> {
  const protectedLines = new Set<number>();
  let inBlock = false;
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    let pos = 0;
    const startedInBlock = inBlock;
    let openedUnclosedOnThisLine = false;
    while (pos < line.length) {
      if (!inBlock) {
        const openIdx = line.indexOf("/*", pos);
        if (openIdx === -1) break;
        const closeIdx = line.indexOf("*/", openIdx + 2);
        if (closeIdx === -1) {
          inBlock = true;
          openedUnclosedOnThisLine = true;
          break;
        }
        pos = closeIdx + 2;
      } else {
        const closeIdx = line.indexOf("*/", pos);
        if (closeIdx === -1) break;
        inBlock = false;
        pos = closeIdx + 2;
      }
    }
    if (startedInBlock || openedUnclosedOnThisLine) {
      protectedLines.add(i);
    }
  }
  return protectedLines;
}

function wrapSentenceTokensToLines(
  sentences: string[],
  maxWidth: number,
  measure: (text: string) => number = visualColWidth
): string[] {
  const lines: string[] = [];
  let current = "";

  for (const s of sentences) {
    if (!s) continue;
    if (!current) {
      current = s;
      continue;
    }
    const sep = /[。！？]$/.test(current) ? "" : " ";
    const candidate = current + sep + s;
    if (measure(candidate) > maxWidth) {
      lines.push(current);
      current = s;
    } else {
      current = candidate;
    }
  }

  if (current) {
    lines.push(current);
  }
  return lines;
}

/**
 * Adaptive width reflow (creates/removes non-hard `\n` breaks while strictly preserving hard breaks):
 * - Adjacent lines joined by a soft break (offset in `options.softBreakPositions`) form one reflowable
 *   paragraph and are merged before re-wrapping to `maxChars`.
 * - Hard breaks (any `\n` not in `softBreakPositions`), blank lines, and cross-line `/* ... *\/`
 *   comments are immutable boundaries and are never merged or overwritten.
 * - Tag runs wrap at comma boundaries; sentence runs wrap at CST sentence boundaries (and merge back
 *   when width increases) while NEVER splitting a single sentence mid-sentence.
 * - Returns both the new text and the exact character offsets of all soft `\n` breaks in the result.
 */
export function reflowPromptToWidth(
  text: string,
  dictKeys: Set<string>,
  options: WrapLongLinesOptions
): ReflowWidthResult {
  const maxWidth = Math.max(1, options.maxChars);
  const measure = options.measureWidth ?? visualColWidth;
  const autoSpace = options.autoSpaceAfterComma ?? true;
  const tagSep = autoSpace ? ", " : ",";
  const normalized = text.replace(/\r\n?/g, "\n");
  if (!normalized.trim()) {
    return { text: normalized, softBreakPositions: [] };
  }

  const softBreakSet = new Set<number>();
  if (options.softBreakPositions) {
    for (const pos of options.softBreakPositions) {
      if (pos >= 0 && pos < normalized.length && normalized[pos] === "\n") {
        softBreakSet.add(pos);
      }
    }
  }

  const cst = parsePromptCst(normalized, dictKeys);
  const rawLines = normalized.split("\n");
  const spansByLine = groupSpansByLine(cst.spans);
  const multilineCommentLines = findMultilineCommentLines(rawLines);

  // Compute each line's trailing `\n` offset (`nlOffsets[i]` is the offset of `\n` after rawLines[i]).
  const nlOffsets: number[] = [];
  let cursor = 0;
  for (let i = 0; i < rawLines.length; i++) {
    cursor += rawLines[i].length;
    if (i < rawLines.length - 1) {
      nlOffsets.push(cursor);
      cursor += 1;
    }
  }

  // Partition lines into immutable lines (blank / multiline comment) and reflowable paragraphs
  // (contiguous non-blank, non-comment lines connected by soft breaks).
  type Segment =
    | { kind: "verbatim"; lineIdx: number }
    | { kind: "paragraph"; lineIndices: number[] };

  const segments: Segment[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const rawLine = rawLines[i];
    const isVerbatim = !rawLine.trim() || multilineCommentLines.has(i);
    if (isVerbatim) {
      segments.push({ kind: "verbatim", lineIdx: i });
      continue;
    }
    const prev = segments[segments.length - 1];
    const joinedBySoftBreak = i > 0 && softBreakSet.has(nlOffsets[i - 1]);
    if (prev && prev.kind === "paragraph" && joinedBySoftBreak) {
      prev.lineIndices.push(i);
    } else {
      segments.push({ kind: "paragraph", lineIndices: [i] });
    }
  }

  const outputLines: string[] = [];
  const softBreakLineIndices = new Set<number>(); // output line index whose trailing `\n` is soft

  for (const seg of segments) {
    if (seg.kind === "verbatim") {
      outputLines.push(rawLines[seg.lineIdx]);
      continue;
    }

    const lineIndices = seg.lineIndices;
    const isSingleOriginalLine = lineIndices.length === 1;
    const allSpans: PromptSpan[] = [];
    for (const idx of lineIndices) {
      const sp = spansByLine.get(idx);
      if (sp && sp.length > 0) {
        allSpans.push(...sp);
      }
    }

    if (allSpans.length === 0) {
      // No semantic spans: keep verbatim lines and preserve their internal soft breaks.
      for (let k = 0; k < lineIndices.length; k++) {
        outputLines.push(rawLines[lineIndices[k]]);
        if (k < lineIndices.length - 1) {
          softBreakLineIndices.add(outputLines.length - 1);
        }
      }
      continue;
    }

    const groups = groupContiguousLineSpans(allSpans);
    const lastRawLine = rawLines[lineIndices[lineIndices.length - 1]];
    const paragraphHadTrailingComma = /[,，][ \t]*$/.test(lastRawLine);

    if (isSingleOriginalLine) {
      const rawLine = rawLines[lineIndices[0]];
      const lineWidth = measure(rawLine);

      // Single pure-tag line within width or single tag: leave untouched verbatim
      if (groups.length === 1 && groups[0].type === "tags") {
        if (lineWidth <= maxWidth || groups[0].spans.length <= 1) {
          outputLines.push(rawLine);
          continue;
        }
      }

      // Single pure-sentence line: leave untouched if 1 sentence (never split) or within width
      if (groups.length === 1 && groups[0].type === "sentences") {
        if (groups[0].spans.length <= 1 || lineWidth <= maxWidth) {
          outputLines.push(rawLine);
          continue;
        }
      }

      // Single mixed line within width: leave untouched verbatim
      if (groups.length > 1 && lineWidth <= maxWidth) {
        outputLines.push(rawLine);
        continue;
      }
    }

    // Reflow the paragraph's groups into one or more output lines
    const paraOut: string[] = [];
    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      const group = groups[gIdx];
      const isLastGroup = gIdx === groups.length - 1;
      if (group.type === "tags") {
        const tokens = group.spans
          .map((sp) => sp.rawText.trim())
          .filter((t) => t.length > 0);
        if (tokens.length === 0) continue;
        // Trailing comma required when followed by a sentence group to prevent gluing
        const keepTrailingComma = isLastGroup ? paragraphHadTrailingComma : true;
        paraOut.push(
          ...wrapTagTokensToLines(tokens, maxWidth, tagSep, keepTrailingComma, measure)
        );
      } else {
        const sentences = group.spans
          .map((sp) => sp.rawText.trim())
          .filter((s) => s.length > 0);
        if (sentences.length === 0) continue;
        paraOut.push(...wrapSentenceTokensToLines(sentences, maxWidth, measure));
      }
    }

    // If a mixed paragraph had groups split only because it was previously multi-line,
    // check whether rejoining the whole paragraph fits on a single line (width increased).
    if (groups.length > 1 && paraOut.length > 1) {
      const joined = paraOut.join(" ");
      if (measure(joined) <= maxWidth) {
        outputLines.push(joined);
        continue;
      }
    }

    for (let k = 0; k < paraOut.length; k++) {
      outputLines.push(paraOut[k]);
      if (k < paraOut.length - 1) {
        softBreakLineIndices.add(outputLines.length - 1);
      }
    }
  }

  const outText = outputLines.join("\n");
  const nextSoftBreakPositions: number[] = [];
  let outCursor = 0;
  for (let i = 0; i < outputLines.length - 1; i++) {
    outCursor += outputLines[i].length;
    if (softBreakLineIndices.has(i)) {
      nextSoftBreakPositions.push(outCursor);
    }
    outCursor += 1;
  }

  return { text: outText, softBreakPositions: nextSoftBreakPositions };
}

/**
 * Convenience wrapper returning only the reflowed text.
 */
export function wrapLongLines(
  text: string,
  dictKeys: Set<string>,
  options: WrapLongLinesOptions
): string {
  return reflowPromptToWidth(text, dictKeys, options).text;
}
