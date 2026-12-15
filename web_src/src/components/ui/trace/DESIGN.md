# Trace

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Presents status lines with optional expandable details.

## Interface

- Use `Trace`, `TraceLine`, `TraceTitle`, `TraceDescription` and `TraceIcon` for rows. `TraceCollapsible`, `TraceCollapsibleTrigger` and `TraceCollapsibleContent` wrap the local collapsible components. [index.ts:Trace] [TraceCollapsible.vue:Collapsible]

## Invariants

- Optional `status` accepts `running`, `pending` or `error`. Running styles a direct child title, pending dims the row and error changes its color. Icons are decorative. [TraceLine.vue:status] [TraceIcon.vue:aria-hidden]
- The trigger rotates its chevron on expansion. Content applies `class` to the inner detail container while the outer component handles open and closed animations. [TraceCollapsibleTrigger.vue:TraceIcon] [TraceCollapsibleContent.vue:trace-collapsible-content-inner]

## Side Effects

- The collapsible root forwards Reka events and scoped slot values. The caller supplies status updates. [TraceCollapsible.vue:forwarded] [TraceLine.vue:status]

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Toggle an error row and inspect both trigger color and detail layout.
