# CodeMirror editing and commit history

[简体中文](./DESIGN.zh.md)

## Overview

`VisualPromptCmEditor` owns the live document, selection and decorations. `EditStateMachine` tracks pending text, semantic ranges and document snapshots. A live text change and a commit have distinct callbacks.

## Interface

- Provide a parent element, initial text, API client, state machine, dictionary keys and input policies. Optional callbacks report the parse tree, selection, suggestions and layout. `onCommit` returns an unsubscribe function and emits text, tree and reason to listeners. [cmEditor.ts:CmEditorOptions] [cmEditor.ts:VisualPromptCmEditor] [stateMachine.ts:onCommit]
- Read the explicit selection first, then the active range, then the whole document with a null range. Live replacement updates pending text. Silent document replacement refreshes spans and decorations without committing the state machine’s text. [cmEditor.ts:getSelectedOrActiveText] [cmEditor.ts:replaceActiveRangeLive] [cmEditor.ts:replaceDocSilently]
- Expand and shrink act on the semantic range stack. Mute, weight and delete require a nonempty active range and apply discrete commands. [cmEditor.ts:expandSelection] [cmEditor.ts:shrinkSelection] [cmEditor.ts:toggleMuteActive] [cmEditor.ts:adjustWeightActive] [cmEditor.ts:deleteActive]
- Appearance updates reconfigure view extensions. Translation setters display positioned span entries or a single trimmed block at document end. [cmEditor.ts:setAppearance] [cmEditor.ts:setInterleavedSpanTranslations] [cmEditor.ts:setBlockTranslation]

## Invariants

- Leaving the inclusive active range, Escape or external blur can commit pending edits. IME composition suppresses these triggers. Internal toolbar focus bypasses blur commits. Call `commitPendingEdit` before closing from the toolbar. [stateMachine.ts:onCursorMove] [stateMachine.ts:onEscape] [stateMachine.ts:onBlur] [cmEditor.ts:commitPendingEdit]
- Only a net change records an undo snapshot, clears redo and emits a normal commit. History defaults to 100 snapshots. `Mod-z` and `Mod-y` use CodeMirror while `RANGE_EDITING` and otherwise use document history. [stateMachine.ts:commit] [stateMachine.ts:undoDocument] [stateMachine.ts:redoDocument] [cmEditor.ts:VisualPromptCmEditor]
- Entering `DIFF_PREVIEW` commits pending range edits first. The state machine ignores text input in preview and applies changed accepted text as a discrete command on exit. [stateMachine.ts:enterDiffPreview] [stateMachine.ts:onTextInput] [stateMachine.ts:exitDiffPreview]
- Tag translations group by visual row and sentences get individual widgets. At an ordinary widget anchor, inserted text moves the widget after the insertion, while an inserted newline keeps it above the break. [cmEditor.ts:interleavedTranslationsField] [cmEditor.ts:refineSoftWrappedTagLines]

## Side Effects

- A slash at a line start or after whitespace or a comma ranks favorites locally. Dictionary search requests up to 20 results after 75 ms, or immediately for explicit completion. Sequence and abort checks reject stale results. Applying a favorite calls `onFavoriteUsed` when supplied. [cmEditor.ts:scheduleAutocompleteQuery] [cmEditor.ts:runAutocompleteSearch] [cmEditor.ts:applyFavoriteItem]
- The view installs mouse listeners, measures layout and can observe parent width. Destruction cancels the current gesture, clears timers, aborts search, removes listeners and hover UI, disconnects the observer and destroys the view. [cmEditor.ts:VisualPromptCmEditor] [cmEditor.ts:destroy]

## Verification

From `web_src`, run `npm test` and `npm run typecheck`. Check undo before and after leaving a range, IME input, toolbar close and typing beside a wrapped translation.
