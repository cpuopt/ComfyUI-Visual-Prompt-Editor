# UI components

[简体中文](./DESIGN.zh.md)

## Overview

Each directory groups Vue components. Packages with `index.ts` provide named exports. Import Vue files directly elsewhere. Message layout and scroll state have separate owners. [message/index.ts:Message] [message-scroller/index.ts:MessageScrollerProvider]

## Subdirectories & Boundaries

- [Attachment](./attachment/DESIGN.md) — Displays file state and actions supplied by the caller.
- [Badge](./badge/DESIGN.md) — Shows a short label inline.
- [Bubble](./bubble/DESIGN.md) — Places message content and reactions inside a bubble.
- [Button](./button/DESIGN.md) — Provides a native button and a separate class generator.
- [Card](./card/DESIGN.md) — Provides a themed container for caller content.
- [Collapsible](./collapsible/DESIGN.md) — Adapts Reka disclosure components for slot composition.
- [Context menu](./context-menu/DESIGN.md) — Displays a contextual action list outside the trigger subtree.
- [Hover card](./hover-card/DESIGN.md) — Presents a preview in a Reka portal.
- [Input](./input/DESIGN.md) — Connects a native input to Vue model binding.
- [Input group](./input-group/DESIGN.md) — Shares a border, focus styling and controls across an input and adjacent actions.
- [Marker](./marker/DESIGN.md) — Separates content with optional text and a decorative icon.
- [Message](./message/DESIGN.md) — Arranges an avatar, message body and metadata.
- [Message scroller](./message-scroller/DESIGN.md) — Coordinates initial position, reading history and following a growing reply.
- [Progress](./progress/DESIGN.md) — Visualizes a percentage with a clipped indicator.
- [Resizable panels](./resizable/DESIGN.md) — Delegates panel layout and resizing to Reka splitters.
- [Select](./select/DESIGN.md) — Builds a Reka selection menu with a scrollable viewport.
- [Tabs](./tabs/DESIGN.md) — Connects a tab list to content panels through Reka.
- [Textarea](./textarea/DESIGN.md) — Supports multiline editing and optional content-based height.
- [Simple tooltip](./tooltip/DESIGN.md) — Displays a short text hint for a slotted trigger.
- [Trace](./trace/DESIGN.md) — Presents status lines with optional expandable details.

## Verification

From `web_src`, run `npm run typecheck` and `npm test`. Each contract also lists a manual check. [../../../package.json:scripts]
