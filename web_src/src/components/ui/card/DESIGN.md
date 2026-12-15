# Card

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Provides a themed container for caller content.

## Interface

- `Card.vue` accepts an optional `class` and the default slot. [Card.vue:defineProps]

## Invariants

- The single `div` merges rounded corners, border, card colors and shadow with caller classes. Content supplies its own spacing. [Card.vue:cn]

## Side Effects

- None

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Supply a padding class and inspect the slot layout.
