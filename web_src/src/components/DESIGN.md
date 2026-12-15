# Vue components

[简体中文](./DESIGN.zh.md)

## Overview

Start with the node card for edits made directly in the graph. For changes inside a separate window, start with the editor modal. The card sends events to its host. The modal uses callbacks to synchronize committed text and preview collections. [node/NodeCard.vue:defineEmits] [editor/EditorModal.vue:defineProps]

## Subdirectories & Boundaries

- [Node card](./node/DESIGN.md) handles embedded text, separator, preview controls and requests to open the editor. [node/NodeCard.vue:defineEmits]
- [Editor](./editor/DESIGN.md) coordinates CodeMirror, translation, favorites, settings, preview uploads, AI changes and chat sessions. [editor/EditorModal.vue:onMounted] [editor/ChatPanel.vue:chat]
- [Chat presentation](./ai-elements/DESIGN.md) renders assistant Markdown, reasoning, usage and dialogs. The chat panel handles clipboard writes. [ai-elements/ChatMarkdown.vue:click] [editor/ChatPanel.vue:copy]
- [Common controls](./common/DESIGN.md) adapt model and effort choices and provide confirmation dialogs and image navigation. [common/PluginSelect.vue:select] [common/ImageLightbox.vue:goTo]
- [UI components](./ui/DESIGN.md) supply the controls used by these views, including selects, message scrolling and collapsible traces. [common/PluginSelect.vue:Select] [editor/ChatPanel.vue:MessageScrollerProvider] [ai-elements/Reasoning.vue:TraceCollapsible]

## Verification

From `web_src`, run `npm run typecheck` and `npm test`. In the host, change text in each view, close the editor and check that the card shows the committed text. [../../package.json:scripts] [editor/EditorModal.vue:onBeforeUnmount]
