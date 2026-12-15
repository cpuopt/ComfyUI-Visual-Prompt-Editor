# Prompt editor window

[简体中文](./DESIGN.zh.md)

## Overview

`EditorModal` connects CodeMirror to the edit state machine, translation controller, AI copilot and host callbacks. The command dock switches between prompt edits and a chat panel backed by the shared `chat` object. [EditorModal.vue:onMounted] [EditorModal.vue:fsm] [AiCommandDock.vue:chatMode] [ChatPanel.vue:chat]

## Interface

- Mount with `api`, `initialText`, `previewCollection`, `dictKeys`, `config` and callbacks `onTextSync`, `onConfigUpdated`, `onDictSynced`, `onClose`. Set initial bounds and translation mode if available. Optional callbacks report bounds, translation mode and preview collection changes. The ref exposes `setDictKeys`, `setPreviewCollection`, `setConfig` and `emitCurrentBounds`. [EditorModal.vue:defineProps] [EditorModal.vue:defineExpose]
- `LeftRail` forwards live token input, IME composition boundaries, preview operations and `cancel-llm`. `PromptAutocomplete` emits `hover`, `select` for dictionary entries and `select-favorite` for favorites. Highlighting tries contiguous matches, then words, then ordered characters, treating underscores as spaces. [LeftRail.vue:defineEmits] [PromptAutocomplete.vue:defineEmits] [PromptAutocomplete.vue:splitHighlightSegments]
- `FavoritesManager` emits `favorites-changed` with the updated list and `insert-favorite` with the selected saved item. `SettingsDrawer` binds `open` and `activeTab`, emits appearance previews, saved config, dictionary sync and status. `ProviderSettings` edits the provider array via `v-model` and receives a key map and `flushSettings`. [FavoritesManager.vue:defineEmits] [SettingsDrawer.vue:defineEmits] [ProviderSettings.vue:defineModel]
- `AiCommandDock` exposes `dockWrapEl` and `focusInput`. It forwards preset, model, effort, image and instruction changes, plus `run-llm`, `apply-diff`, `discard-diff` and `translate-append-preview`. `ChatPanel` exposes `focusInput`, `historyOpen` and `newChat` and emits `open-settings`. [AiCommandDock.vue:defineExpose] [AiCommandDock.vue:defineEmits] [ChatPanel.vue:defineExpose] [ChatPanel.vue:defineEmits]

## Invariants

- A commit refreshes history buttons, calls `onTextSync` and passes the parsed document and translation preference to the controller. Undo and redo silently replace the document and explicitly sync the returned text. With focus inside the active window and composition inactive, Alt+Shift+F formats and refreshes translation, enabling `interleaved` if previously `off`. A second press within two seconds requests confirmation before splitting sentences. [EditorModal.vue:onCommit] [EditorModal.vue:onUndo] [EditorModal.vue:onRedo] [EditorModal.vue:keyCaptureHandler] [EditorModal.vue:applyFormattedTextAndTranslate]
- `local_rewrite` requires an instruction, selected text or document content. `image_reverse_infer` needs the active asset hash or a temporary image according to `useNodePreview`. Cancel increments the request sequence, so stale completions cannot install a diff. Apply merges the proposal with current text in the selected mode and exits preview with the result. Discard exits without a replacement. [EditorModal.vue:onRunLlm] [EditorModal.vue:onCancelLlm] [EditorModal.vue:onApplyDiff] [EditorModal.vue:onDiscardDiff]
- A preview replacement retains the old ID. Reordering follows the active ID. Local commits normalize the collection and notify the host. Incoming `setPreviewCollection` normalizes without calling back. [EditorModal.vue:onUploadNodePreviewFile] [EditorModal.vue:onReorderNodePreviews] [EditorModal.vue:commitPreviewCollection] [EditorModal.vue:setPreviewCollection]
- Sending a chat draft requires text or images and no pending save, loading, active generation or background generation. Retry, restore and edit confirmations compare the conversation ID and serialized messages with the original snapshot. Deletion uses the chosen session ID and revision instead. [ChatPanel.vue:canSend] [ChatPanel.vue:locked] [ChatPanel.vue:confirm] [ChatPanel.vue:remove]
- Model discovery waits for a successful settings flush. A provider ID, URL or type change invalidates older results. The settings patch includes only nonblank secret inputs and only effort lists for included models. [ProviderSettings.vue:fetchModels] [ProviderSettings.vue:generation] [SettingsDrawer.vue:buildSettingsPatch]

## Side Effects

- Settings changes debounce for 350 ms. Closing and unmounting request an immediate flush. Saves run serially, preserving pending work on failure. Each response emits `config-updated`, but only the current draft version refreshes key masks and reports success. Dictionary sync calls `syncDictionary` separately. [SettingsDrawer.vue:flushAutoSave] [SettingsDrawer.vue:savePendingSettings] [SettingsDrawer.vue:onSyncDict]
- The modal uploads preview blobs and caches pasted URLs. Favorites use separate create, update, delete and image calls. Insertion replaces the selection, adds a comma and space when needed and optimistically records usage even if the subsequent request fails. [EditorModal.vue:onPasteNodePreview] [FavoritesManager.vue:onSave] [FavoritesManager.vue:onConfirmDelete] [FavoritesManager.vue:uploadImageBlob] [FavoritesManager.vue:onRemoveImage] [EditorModal.vue:onInsertFavoriteFromManager] [EditorModal.vue:onFavoriteUsed]
- Chat acquires shared state on mount and releases it on unmount. Saving chat settings updates the conversation first and configures window limits and usage reporting separately. Copy tries the clipboard API then a temporary textarea. [ChatPanel.vue:onMounted] [ChatPanel.vue:onBeforeUnmount] [ChatPanel.vue:saveSettings] [ChatPanel.vue:copy]
- Theme, dock layout, chat mode and panel dimensions use local storage where available. Before destruction the modal commits pending edits, reports bounds, releases listeners and the dock observer, cancels translation and copilot work and destroys the editor. [EditorModal.vue:toggleTheme] [EditorModal.vue:aiDockLayout] [AiCommandDock.vue:chatMode] [AiCommandDock.vue:onDockResizeMouseDown] [SettingsDrawer.vue:onDrawerResizeMouseDown] [EditorModal.vue:onBeforeUnmount]

## Verification

Try IME input in the inspector, reorder the active image and undo an applied edit. With delayed responses, cancel a model request and change provider while listing models. Verify neither stale result replaces current state.

From `web_src`, run `npm run typecheck` and `npm test`. [../../../package.json:scripts]
