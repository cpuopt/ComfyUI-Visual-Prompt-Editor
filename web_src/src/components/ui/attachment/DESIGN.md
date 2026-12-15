# Attachment

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Displays file state and actions supplied by the caller.

## Interface

- Compose `AttachmentGroup`, `Attachment`, `AttachmentMedia`, `AttachmentContent`, `AttachmentTitle`, `AttachmentDescription`, `AttachmentTrigger`, `AttachmentActions` and `AttachmentAction`. [index.ts:Attachment]
- `attachmentVariants` and `attachmentMediaVariants` expose `AttachmentVariants` and `AttachmentMediaVariants`. Media styles default to `icon` and also accept `image`. [index.ts:attachmentMediaVariants]

## Invariants

- `state` accepts `idle`, `uploading`, `processing`, `error` or `done` (default). Size defaults to `default`, orientation to `horizontal`. Descendants style against the root data attributes. [Attachment.vue:Props]
- `AttachmentAction` passes `variant` and `size` to Button, defaulting to `ghost` and `icon-xs`. It leaves the declared `class` and primitive options unused. [AttachmentAction.vue:Button]
- The full-area trigger references `Primitive` without importing its runtime value. Check component registration when integrating it. [AttachmentTrigger.vue:Primitive]

## Side Effects

- None

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Switch from uploading to error and inspect the title and description styles.
