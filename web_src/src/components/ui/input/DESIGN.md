# Input

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Connects a native input to Vue model binding.

## Interface

- `Input` accepts string or number `modelValue`, `class`, `type`, `placeholder` and `disabled`. [index.ts:Input] [Input.vue:defineProps]

## Invariants

- `type` falls back to `text` when nullish. The component binds `modelValue` directly to the native value. [Input.vue:props]

## Side Effects

- Each native input event emits `update:modelValue` with a string, including for numeric fields. [Input.vue:emit]

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Type and clear a number and check both payload types.
