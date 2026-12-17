# CodeMirror editing and commit history

[简体中文](./DESIGN.zh.md)

## Overview

`VisualPromptCmEditor` owns the live document, selection, native CodeMirror `history()`, read-only lock, and decorations under a single-line horizontal-scroll layout (no soft word-wrap). `CommitTracker` is a lightweight commit-boundary gate that tracks only `committedText` and IME composition state so external translation requests fire only on commit boundaries, while node text sync runs via debounced `onDocChange`.

## Interface

- Provide a parent element, initial text, API client, `CommitTracker`, dictionary keys, and input policies. Optional callbacks report the parse tree, live doc changes, undo/redo availability, active selection, autocomplete state, and layout updates. `onCommit` returns an unsubscribe function and emits text, tree, and commit reason. [cmEditor.ts:CmEditorOptions] [cmEditor.ts:VisualPromptCmEditor] [stateMachine.ts:CommitTracker]
- Read the explicit selection first, then the active range, then the whole document with a null range. `setText` reloads external text without adding to undo history; `replaceDocDiscrete`, `wrapLongLines`, `insertFavoriteText`, `toggleMuteActive`, `adjustWeightActive`, and `deleteActive` dispatch isolated undo steps via `isolateHistory.of("full")` and `commitReasonAnnotation`. `replaceActiveRangeLive` dispatches local edits for `LeftRail` live input. [cmEditor.ts:getSelectedOrActiveText] [cmEditor.ts:setText] [cmEditor.ts:replaceDocDiscrete] [cmEditor.ts:wrapLongLines] [cmEditor.ts:replaceActiveRangeLive]
- Expand and shrink act on the editor's `selectionStack`. `setReadOnly` locks both CodeMirror (`EditorState.readOnly`) and programmatic write methods during `DIFF_PREVIEW` or AI loading. [cmEditor.ts:expandSelection] [cmEditor.ts:shrinkSelection] [cmEditor.ts:setReadOnly]
- Appearance updates reconfigure view extensions and refresh duplicate-tag decorations or translation alignment when layout-affecting settings change. Translation setters render at most one line-end (`line.to`, `side: 1`) widget per logical line (supporting aligned tags, merged multi-sentence lines, and dual-segment mixed lines) or a single trimmed block at document end. [cmEditor.ts:setAppearance] [cmEditor.ts:setInterleavedSpanTranslations] [cmEditor.ts:setBlockTranslation]

## Invariants

- CodeMirror `EditorState` is the single source of truth for document text, undo/redo history (`Mod-z` / `Mod-y` / `Mod-Shift-z`), `activeRangeField`, `duplicateRangesField`, and read-only state.
- Leaving `activeRange`, Escape, external blur, discrete commands, and undo/redo (300 ms debounced for external translation) drive `CommitTracker.commitIfDirty`. IME composition suppresses commits. Internal toolbar focus bypasses blur commits; call `commitPendingEdit` before closing from the toolbar. [stateMachine.ts:commitIfDirty] [cmEditor.ts:commitPendingEdit]
- Tab completion (`applyAutocompleteItem` / `applyFavoriteItem`) attaches `skipActiveRangeSyncAnnotation` and clears `activeRange` to `null` while keeping editor focus so the following tag is not activated.
- `interleavedTranslationsField` preserves real `\n` anchor remapping (`preNewlineAnchors` and `deletedNewlineBoundaryAnchors` with merged-line deduplication) so pressing Enter keeps the upper line's translation above the new line.
- Cursor-on-tag duplicate highlights (`computeDuplicateTagRanges`, capped at 100) are rendered atomically inside `decorationsField` when `selection.main.empty` and `highlight_selection_matches` is enabled.

## Side Effects

- A slash at a line start or after whitespace or a comma ranks favorites locally. Dictionary search requests up to 20 results after 75 ms, or immediately for explicit completion. Sequence and abort checks reject stale results. Applying a favorite calls `onFavoriteUsed` when supplied. [cmEditor.ts:scheduleAutocompleteQuery] [cmEditor.ts:runAutocompleteSearch] [cmEditor.ts:applyFavoriteItem]
- The view installs a minimal capture `mousedown` listener (protecting `.vpe-cm-trans-wrap` native text selection with `stopPropagation()` only, plus triple-click active-range selection), syncs `--vpe-viewport-width` via `ResizeObserver` and `geometryChanged`, and lazily measures newly visible lines via `requestMeasure`. Destruction clears timers, aborts search, removes listeners, disconnects the observer, and destroys the view. [cmEditor.ts:VisualPromptCmEditor] [cmEditor.ts:destroy]

## Verification

From `web_src`, run `npm test`, `npm run typecheck`, and `npm run build`. Verify single-line horizontal scroll, one-shot `wrapLongLines` with single-step `Ctrl+Z`, Tab completion exiting active state, cursor-on-tag duplicate highlight, and `DIFF_PREVIEW` read-only locking.
