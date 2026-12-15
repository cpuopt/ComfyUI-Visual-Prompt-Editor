# Message

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Arranges an avatar, message body and metadata.

## Interface

- Compose `MessageGroup`, `Message`, `MessageAvatar`, `MessageContent`, `MessageHeader` and `MessageFooter` with default slots. Each supports `as`, `asChild` and `class`. [index.ts:Message] [Message.vue:Primitive]

## Invariants

- `align` defaults to `start`. `end` reverses the flex row and aligns the footer to the end. A footer shifts the avatar upward. [Message.vue:align] [MessageFooter.vue:cn] [MessageAvatar.vue:cn]
- Header and footer remove horizontal padding when the message contains a `data-variant="ghost"` descendant. [MessageHeader.vue:cn] [MessageFooter.vue:cn]

## Side Effects

- None

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Compare both alignments with and without a footer.
