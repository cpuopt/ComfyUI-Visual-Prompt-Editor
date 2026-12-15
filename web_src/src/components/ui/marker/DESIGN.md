# Marker

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Separates content with optional text and a decorative icon.

## Interface

- Exports `Marker`, `MarkerContent`, `MarkerIcon`, `markerVariants` and `MarkerVariants`. The root forwards `as` and `asChild` to Reka and defaults to `div`. [index.ts:markerVariants] [Marker.vue:Props]

## Invariants

- `default` adds no line. `separator` draws lines around centered content and `border` draws a bottom rule. The icon is `aria-hidden`, so keep meaningful text in the content. [index.ts:markerVariants] [MarkerContent.vue:data-slot] [MarkerIcon.vue:aria-hidden]

## Side Effects

- None

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Check separator alignment and the accessible text with an icon present.
