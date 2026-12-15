# Context menu

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Displays a contextual action list outside the trigger subtree.

## Interface

- Import `ContextMenu`, `ContextMenuTrigger`, `ContextMenuContent` and `ContextMenuItem` from their Vue files. Content adds `dark` and items add `destructive` to Reka props. [ContextMenu.vue:ContextMenuRoot] [ContextMenuTrigger.vue:ContextMenuTriggerProps] [ContextMenuContent.vue:dark] [ContextMenuItem.vue:destructive]

## Invariants

- Content applies `vpe-root` and `z-[10060]` plus `dark` when requested. `destructive` changes item colors only. [ContextMenuContent.vue:cn] [ContextMenuItem.vue:cn]

## Side Effects

- `ContextMenuPortal` renders the popup. Root, content and item relay events through `useForwardPropsEmits`. The caller implements each action. [ContextMenuContent.vue:ContextMenuPortal] [ContextMenu.vue:forwarded] [ContextMenuItem.vue:forwarded]

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Open in dark mode and compare focused destructive and disabled items.
