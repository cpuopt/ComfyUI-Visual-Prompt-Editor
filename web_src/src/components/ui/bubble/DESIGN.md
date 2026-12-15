# Bubble

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Places message content and reactions inside a bubble.

## Interface

- `BubbleGroup`, `Bubble`, `BubbleContent` and `BubbleReactions` wrap Reka primitives. `bubbleVariants` and `bubbleReactionsVariants` expose `BubbleVariants` and `BubbleReactionsVariants`. [index.ts:bubbleVariants]

## Invariants

- `Bubble` defaults to `div`, `start` and `default`. Keep `bubble-content` a direct child for variant styles. `ghost` lifts the 80% width cap to full width. [Bubble.vue:Props] [index.ts:bubbleVariants]
- Reactions have independent `side` and `align` settings, defaulting to `bottom` and `end`. [BubbleReactions.vue:Props]

## Side Effects

- None

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Compare a long `ghost` message with a default bubble and move reactions to `top`.
