# Progress

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Visualizes a percentage with a clipped indicator.

## Interface

- `Progress` accepts Reka `ProgressRootProps` and an optional `class`. The wrapper separates classes before forwarding other props. [index.ts:Progress] [Progress.vue:delegatedProps]

## Invariants

- The transform treats a missing or null `modelValue` as 0. It shifts left by `100 - modelValue` percent without clamping or scaling by `max`. Pass values between 0 and 100 for proportional fill. [Progress.vue:ProgressIndicator]

## Side Effects

- None

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Inspect fills at 0, 50 and 100.
