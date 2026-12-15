# Select

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Builds a Reka selection menu with a scrollable viewport.

## Interface

- Use `Select`, `SelectTrigger`, `SelectValue` and `SelectContent` with `SelectGroup`, `SelectLabel`, `SelectSeparator`, `SelectItem` and `SelectItemText`. Content includes `SelectScrollUpButton` and `SelectScrollDownButton`. [index.ts:Select] [SelectContent.vue:SelectViewport]

## Invariants

- Trigger size accepts `default` or `sm`. Content defaults to `popper` and uses Reka trigger dimensions for the viewport. [SelectTrigger.vue:size] [SelectContent.vue:position]
- Items wrap the default slot in Reka `SelectItemText`. The `indicator-icon` slot replaces the checkmark. `SelectLabel` declares Reka label props but only explicitly binds the merged class. [SelectItem.vue:indicator-icon] [SelectLabel.vue:props]

## Side Effects

- `SelectPortal` renders the popup. Root and content forward Reka events. The root passes through slot values. [SelectContent.vue:SelectPortal] [Select.vue:forwarded] [Select.vue:slotProps]

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Open a long list, scroll, select an item and compare the indicator with the trigger value.
