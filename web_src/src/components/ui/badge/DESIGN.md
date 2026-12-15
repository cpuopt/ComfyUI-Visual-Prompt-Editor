# Badge

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Shows a short label inline.

## Interface

- `Badge.vue` takes `variant`, `class` and default slot content. [Badge.vue:defineProps]

## Invariants

- The `span` uses `secondary` when omitted. Other variants are `default`, `destructive` and `outline`. `cn` merges caller classes. [Badge.vue:badgeVariants]

## Side Effects

- None

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Compare omitted `variant` with explicit `secondary`.
