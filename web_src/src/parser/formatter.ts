import { parsePromptCst } from "./cst";
import type { PromptSpan } from "../types";

export interface PromptFormatOptions {
  autoSpaceAfterComma?: boolean;
  splitSentencesToLines?: boolean;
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
  const spansByLine = new Map<number, PromptSpan[]>();
  for (const span of cst.spans) {
    const arr = spansByLine.get(span.lineIndex);
    if (arr) {
      arr.push(span);
    } else {
      spansByLine.set(span.lineIndex, [span]);
    }
  }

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
    const groups: Array<{ type: "tags" | "sentences"; spans: PromptSpan[] }> = [];
    for (const sp of lineSpans) {
      const groupType = sp.kind === "SENTENCE" ? "sentences" : "tags";
      const last = groups[groups.length - 1];
      if (last && last.type === groupType) {
        last.spans.push(sp);
      } else {
        groups.push({ type: groupType, spans: [sp] });
      }
    }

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
