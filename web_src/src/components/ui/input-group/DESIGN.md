# Input group

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Shares a border, focus styling and controls across an input and adjacent actions.

## Interface

- `InputGroup` composes `InputGroupInput` or `InputGroupTextarea` with `InputGroupAddon`, `InputGroupText` and `InputGroupButton`. `inputGroupAddonVariants` and `inputGroupButtonVariants` define `InputGroupVariants` and `InputGroupButtonVariants`. [index.ts:InputGroup] [index.ts:inputGroupAddonVariants] [index.ts:inputGroupButtonVariants]

## Invariants

- Keep `data-slot="input-group-control"` for focus styling. Addons default to `inline-start`. Direct children with `block-start` or `block-end` switch the layout to a column. [InputGroup.vue:data-slot] [InputGroupAddon.vue:align]
- The button defaults to `ghost` and `xs`. Its size drives classes and `data-size` without setting the inner Button size prop. [InputGroupButton.vue:props]

## Side Effects

- A decoration click focuses the first matching control, textarea or non-hidden, non-file input in the parent. Prevented clicks and interactive descendants such as buttons and comboboxes are skipped. [InputGroupAddon.vue:handleInputGroupAddonClick]

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Click an addon label rendered as a span, then its button. Check which element receives focus.
