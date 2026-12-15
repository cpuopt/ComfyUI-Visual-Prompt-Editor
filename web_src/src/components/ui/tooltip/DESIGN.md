# Simple tooltip

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Displays a short text hint for a slotted trigger.

## Interface

- `SimpleTooltip.vue` requires `text` and accepts `dark`, `class` and `side` (`top`, `bottom`, `left`, `right`). The default slot supplies the trigger via `as-child`. [SimpleTooltip.vue:defineProps] [SimpleTooltip.vue:TooltipTrigger]

## Invariants

- Provider delay is 150 ms. The preferred side defaults to `top` with offset 6. Vue interpolates the text and the popup ignores pointer events. [SimpleTooltip.vue:TooltipProvider] [SimpleTooltip.vue:TooltipContent]

## Side Effects

- `TooltipPortal` renders content with `vpe-root`, `z-[10080]` and optional `dark`. Caller classes apply to the popup. [SimpleTooltip.vue:TooltipPortal]

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Hover the trigger and inspect the popup colors and literal text.
