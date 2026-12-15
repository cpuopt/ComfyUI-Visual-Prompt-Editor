# Chat presentation

[简体中文](./DESIGN.zh.md)

## Overview

These Vue components display messages and usage supplied by the chat panel. The parent handles copy requests and dialog state. [ChatMarkdown.vue:defineEmits] [ChatDialog.vue:defineEmits]

## Interface

- `ChatContext` takes `messages`, optional `windows` by model and `isDark`. It separates the latest assistant reply’s context from cumulative token use. [ChatContext.vue:last] [ChatContext.vue:total]
- `ChatMarkdown` renders `text`. `Reasoning` accepts `text`, `running` and optional `seconds`. `ChatDialog` wraps a default slot, requires `open` and `title`, and forwards `update:open`. [ChatMarkdown.vue:html] [Reasoning.vue:defineProps] [ChatDialog.vue:DialogRoot]

## Invariants

- Prefer `context_used` over input plus output and `context_limit` over the model window. Only a positive limit and known usage yield a percentage, capped at 100. The total sums reported totals or complete input/output pairs and stays unknown if none qualify. [ChatContext.vue:used] [ChatContext.vue:limit] [ChatContext.vue:percent] [ChatContext.vue:total]
- Markdown disables raw HTML, renders image descriptions as escaped text and sets links to `_blank` with `noopener noreferrer`. Reasoning expansion follows `running` until the user toggles it. [ChatMarkdown.vue:md] [Reasoning.vue:touched]

## Side Effects

- A code button emits `copy` with the code’s text content. The dialog portal marks overlay and content with the modal owner and stops keydown propagation inside the content. [ChatMarkdown.vue:click] [ChatDialog.vue:modalOwner]

## Verification

Check a reply with only an input count, a Markdown image and a fenced block. Verify that the image stays text and the copy event contains only code.

From `web_src`, run `npm run typecheck` and `npm test`. [../../../package.json:scripts]
