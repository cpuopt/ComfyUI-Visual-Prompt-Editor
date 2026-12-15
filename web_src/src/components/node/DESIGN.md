# Embedded prompt card

[简体中文](./DESIGN.zh.md)

## Overview

`NodeCard` presents a prompt and its reference images. The host supplies current values and handles changes through events. [NodeCard.vue:defineProps] [NodeCard.vue:defineEmits]

## Interface

- Supply `selfText`, `separator`, `previews`, `activeIndex`, `previewStatus` and optional `urlLoading` and `editorOpen`. Handle `update:selfText`, `update:separator`, `open-editor` and `request-height`. A component ref exposes `clearLocalUrl()` and `showToast(msg)`. [NodeCard.vue:defineProps] [NodeCard.vue:defineEmits] [NodeCard.vue:defineExpose]
- `select-preview`, `remove-preview` and `set-cover-preview` carry indices. `clear-all-previews` has no payload. Image inputs emit `append-file` or `replace-file` with a Blob, `url-append` or `url-replace` with a string, or `paste-event` with a native clipboard event. [NodeCard.vue:defineEmits]

## Invariants

- The active index is clamped for display and stepping wraps for multiple images. Single removal stores the requested index until confirmation. The cover action is available only after index zero. [NodeCard.vue:safeActiveIndex] [NodeCard.vue:stepPreview] [NodeCard.vue:confirmRemovePreview] [NodeCard.vue:set-cover-preview]
- The URL field only appends, rejecting blank or busy submissions. File picker, URL and menu append actions check `MAX_PREVIEW_IMAGES`. Native paste is forwarded directly, so its recipient must check capacity. [NodeCard.vue:onFetchUrl] [NodeCard.vue:triggerFilePick] [NodeCard.vue:readClipboardAndEmit] [NodeCard.vue:paste-event]

## Side Effects

- Opening the menu can read clipboard contents with permission. Menu paste checks each item for image data then HTML image URLs before trying plain text. Copy fetches the preview, converts to PNG if needed and can fall back to the displayed image. Link copy writes `source_url`. [NodeCard.vue:probeClipboardOnMenuOpen] [NodeCard.vue:readClipboardAndEmit] [NodeCard.vue:buildPreviewPngBlob] [NodeCard.vue:onCopyImage] [NodeCard.vue:onCopySourceUrl]
- A resize observer and thumbnail dimensions drive orientation with a 24 px gap between thresholds. Dragging for more space emits a height request. Mouseup removes drag listeners. Unmount disconnects the observer and clears the toast timer. [NodeCard.vue:evaluateLayoutOrientation] [NodeCard.vue:startResizePrompt] [NodeCard.vue:startResizePreview] [NodeCard.vue:onBeforeUnmount]

## Verification

At the preview limit, try replacement, cancel deletion and resize the node through both orientations. Check the host receives no removal on cancel.

From `web_src`, run `npm run typecheck` and `npm test`. [../../../package.json:scripts]
