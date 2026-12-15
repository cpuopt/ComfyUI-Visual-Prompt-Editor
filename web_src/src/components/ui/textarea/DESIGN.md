# Textarea

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Supports multiline editing and optional content-based height.

## Interface

- `Textarea` accepts string `modelValue`, `class`, `placeholder`, `rows`, `disabled` and `autoResize`. A component ref exposes `adjustHeight()`. [Textarea.vue:defineProps] [Textarea.vue:defineExpose]

## Invariants

- `adjustHeight` requires `autoResize` and a mounted element. It resets height to `auto` and applies a positive `scrollHeight` in pixels. A model change schedules this after the next Vue update. [Textarea.vue:adjustHeight] [Textarea.vue:watch]

## Side Effects

- Native input emits `update:modelValue` with text and requests height adjustment. [Textarea.vue:emit]
- With auto-resize enabled at mount, a supported `ResizeObserver` tracks positive widths changing by more than 0.5 px. It disconnects before unmount. Enabling later does not install the observer. [Textarea.vue:onMounted] [Textarea.vue:onBeforeUnmount]

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Paste several lines, narrow the container, then clear the model and inspect height.
