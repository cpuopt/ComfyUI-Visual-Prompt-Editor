# Collapsible

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Adapts Reka disclosure components for slot composition.

## Interface

- `Collapsible`, `CollapsibleTrigger` and `CollapsibleContent` expose the corresponding Reka props. [index.ts:Collapsible] [CollapsibleTrigger.vue:CollapsibleTriggerProps] [CollapsibleContent.vue:CollapsibleContentProps]

## Invariants

- The root passes `slotProps` through its default slot. Trigger and content supply `collapsible-trigger` and `collapsible-content` data slots. [Collapsible.vue:slotProps] [CollapsibleTrigger.vue:data-slot] [CollapsibleContent.vue:data-slot]

## Side Effects

- `useForwardPropsEmits` relays Reka root events to the caller. Reka controls disclosure behavior. [Collapsible.vue:useForwardPropsEmits]

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Toggle the trigger and compare the root slot state with content visibility.
