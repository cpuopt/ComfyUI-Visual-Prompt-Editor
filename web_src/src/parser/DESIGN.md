# Prompt spans and formatting

[简体中文](./DESIGN.zh.md)

## Overview

The parser preserves the original document alongside classified spans. Formatting and range commands return new text for the editor to apply.

## Interface

- Pass raw text and a set of normalized keys. The result contains `rawText`, `spans` and `tagBlocks`. Lookup lowercases, unescapes bracket characters and folds underscores and whitespace into spaces. [cst.ts:parsePromptCst] [cst.ts:normalizeTagKey]
- Cursor lookup includes the right endpoint and allows a trailing gap of spaces or tabs. Expansion requires an exact dictionary span and a larger containing tag block. [cst.ts:findActiveSpanAtPos] [cst.ts:expandSelectionRange]
- Formatting normalizes line endings, collapses blank lines and separates runs of tags and sentences. Commas get a following space by default. The one-sentence wrapper forces `splitSentencesToLines`. `wrapLongLines` shares the CST line-grouping skeleton and inserts real `\n` breaks at comma boundaries for over-wide tag lines (measured by `visualColWidth`, CJK = 2 / ASCII = 1) and at CST sentence boundaries for multi-sentence lines, while never splitting a single sentence mid-sentence and preserving blank lines and cross-line `/* ... */` comments. [formatter.ts:formatPromptText] [formatter.ts:formatNaturalLanguageOneSentencePerLine] [formatter.ts:wrapLongLines] [formatter.ts:visualColWidth]

## Invariants

- Tag splitting respects escapes, bracket depth and inline comments for both comma widths. Sentence splitting skips decimals and ellipses. Only adjacent `DICT_TAG` spans within a tag run share a block. `UNKNOWN_TAG` and `MUTE_BLOCK` end that block. [cst.ts:splitTopLevelCommas] [cst.ts:splitSentencesInLine] [cst.ts:parsePromptCst]
- Explicit numeric weights take precedence over implicit nesting at 1.1 per level. Adjustment rounds to tenths, clamps to 0.1–3.0 and unwraps at 1.0. Muting strips inner comment delimiters before wrapping, so it can change spacing. [cst.ts:unwrapWeightShell] [cst.ts:adjustWeight] [cst.ts:toggleInlineMute]

## Side Effects

- Range commands return `{ text, newRange }` with a slice-exclusive end. Formatting returns a string. These functions leave editor history and persistence to callers. [cst.ts:adjustWeight] [cst.ts:toggleInlineMute] [formatter.ts:formatPromptText]

## Verification

From `web_src`, run `npm test` and `npm run typecheck`. Check mixed prose and tags, escaped commas and a weight returning to 1.0.
