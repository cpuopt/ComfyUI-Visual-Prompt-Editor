# Button

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Provides a native button and a separate class generator.

## Interface

- `Button` accepts `variant`, `size`, `type`, `disabled`, `title`, `class` and a default slot. The package also exports `buttonVariants` and `ButtonVariants`. [Button.vue:Props] [index.ts:ButtonVariants]

## Invariants

- Both definitions use `default` for size and variant. The component uses its own `buttonVariants` (`h-8` by default). The exported helper uses `h-9`. Update each definition separately. [Button.vue:buttonVariants] [index.ts:buttonVariants]

## Side Effects

- Native `type` defaults to `button` and `disabled` to false. Choosing `submit` or `reset` delegates form actions to the browser. [Button.vue:props]

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Check the rendered height and disabled click behavior inside a form.
