# Tabs

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Connects a tab list to content panels through Reka.

## Interface

- Import `Tabs`, `TabsList`, `TabsTrigger` and `TabsContent` directly. Each accepts a default slot and `class`. The root forwards `TabsRootProps`. [Tabs.vue:TabsRootProps] [TabsList.vue:TabsListProps] [TabsTrigger.vue:TabsTriggerProps] [TabsContent.vue:TabsContentProps]

## Invariants

- Use matching `value` props for trigger and panel. The list binds `loop`, trigger binds `disabled`, and panel binds `forceMount`. Other declared Reka options on these children are not explicitly forwarded. [TabsList.vue:loop] [TabsTrigger.vue:disabled] [TabsContent.vue:forceMount]

## Side Effects

- The root forwards Reka events with `useForwardPropsEmits`. The trigger styles its active state from `data-state`. [Tabs.vue:forwarded] [TabsTrigger.vue:TabsTrigger]

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Switch tabs by keyboard and inspect the mounted panels with `forceMount` set.
