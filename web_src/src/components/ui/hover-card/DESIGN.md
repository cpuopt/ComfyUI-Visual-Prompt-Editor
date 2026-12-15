# Hover card

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Presents a preview in a Reka portal.

## Interface

- `HoverCard`, `HoverCardTrigger` and `HoverCardContent` wrap Reka primitives. The root exposes scoped slot values. [index.ts:HoverCard] [HoverCard.vue:slotProps]

## Invariants

- Content defaults `sideOffset` to 4. It excludes `class` from forwarded props, merges classes through `cn` and binds `$attrs` before forwarded props. [HoverCardContent.vue:delegatedProps] [HoverCardContent.vue:forwardedProps]

## Side Effects

- The root relays Reka events. The popup renders via `HoverCardPortal`, with state and side controlling transitions. [HoverCard.vue:forwarded] [HoverCardContent.vue:HoverCardPortal]

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Hover the trigger and check that a custom class reaches the popup.
