# Shared selectors and overlays

[简体中文](./DESIGN.zh.md)

## Overview

Vue controls share model selection, confirmation and preview navigation between editor and node views.

## Interface

- `PluginSelect<T extends string>` accepts flat `options`, `groups`, an optional `displayLabel` and an `icon` slot. `ModelSelect` derives groups from `providers`. `EffortSelect` resolves levels for `providers` and `model`. All emit `update:modelValue`. [PluginSelect.vue:sections] [ModelSelect.vue:groups] [EffortSelect.vue:options]
- `ConfirmDialog` takes `open`, `title` and optional labels, description, theme and destructive styling. `ImageLightbox` takes `open`, `items`, `initialIndex` and optional `isDark`, and emits `select-index` on navigation. [ConfirmDialog.vue:defineProps] [ImageLightbox.vue:goTo]

## Invariants

- Reka receives `v:` before every value, including the empty choice. Only a matched item can emit its original value. A defined `emptyLabel` adds a blank model choice. Missing effort levels disable the selector. [PluginSelect.vue:select] [ModelSelect.vue:emptyLabel] [EffortSelect.vue:options]
- Confirmation and cancellation first emit `update:open(false)`, then `confirm` or `cancel`. The lightbox clamps the initial index when open with items, wraps arrow navigation and renders only with a resolved source. [ConfirmDialog.vue:handleConfirm] [ConfirmDialog.vue:close] [ImageLightbox.vue:currentIndex] [ImageLightbox.vue:currentSrc]

## Side Effects

- Both overlays teleport to `body`, tag their owner and register capture-phase window key listeners until unmount. Escape closes an open overlay. Select triggers and content stop pointer and mouse event propagation. [ConfirmDialog.vue:onKeydown] [ImageLightbox.vue:onKeydown] [PluginSelect.vue:SelectTrigger]

## Verification

Check blank model selection, cancellation event order and moving left from the first of two images.

From `web_src`, run `npm run typecheck` and `npm test`. [../../../package.json:scripts]
