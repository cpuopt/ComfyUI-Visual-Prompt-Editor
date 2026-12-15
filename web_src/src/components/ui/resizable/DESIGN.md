# Resizable panels

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Delegates panel layout and resizing to Reka splitters.

## Interface

- `ResizablePanelGroup`, `ResizablePanel` and `ResizableHandle` wrap `SplitterGroup`, `SplitterPanel` and `SplitterResizeHandle`. Import the Vue files directly. [ResizablePanelGroup.vue:SplitterGroup] [ResizablePanel.vue:SplitterPanel] [ResizableHandle.vue:SplitterResizeHandle]

## Invariants

- Vertical orientation sets the group to a column. Handle styles specify a column-resize cursor. `withHandle` controls only the `GripVertical` decoration and its container. [ResizablePanelGroup.vue:cn] [ResizableHandle.vue:withHandle]

## Side Effects

- All three wrappers relay Reka events through `useForwardPropsEmits`. Layout changes occur in the underlying splitter. [ResizablePanelGroup.vue:forwarded] [ResizablePanel.vue:forwarded] [ResizableHandle.vue:forwarded]

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Drag between two panels with `withHandle` off and on.
