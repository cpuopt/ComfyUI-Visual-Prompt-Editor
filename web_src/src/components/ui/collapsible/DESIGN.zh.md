# 折叠面板

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

封装 Reka 折叠组件，支持通过插槽组合。

## 接口

- `Collapsible`、`CollapsibleTrigger` 和 `CollapsibleContent` 接收对应的 Reka 属性。 [index.ts:Collapsible] [CollapsibleTrigger.vue:CollapsibleTriggerProps] [CollapsibleContent.vue:CollapsibleContentProps]

## 不变量

- 根组件通过默认插槽传递 `slotProps`。触发器和内容分别带 `collapsible-trigger` 和 `collapsible-content` 数据标记。 [Collapsible.vue:slotProps] [CollapsibleTrigger.vue:data-slot] [CollapsibleContent.vue:data-slot]

## 副作用

- `useForwardPropsEmits` 将 Reka 根组件事件转发给调用方。展开和收起由 Reka 处理。 [Collapsible.vue:useForwardPropsEmits]

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 切换触发器，核对根插槽状态和内容可见性。
