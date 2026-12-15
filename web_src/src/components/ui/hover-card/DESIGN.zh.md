# 悬浮卡片

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

通过 Reka Portal 展示预览。

## 接口

- `HoverCard`、`HoverCardTrigger` 和 `HoverCardContent` 封装 Reka 组件。根组件透传作用域插槽参数。 [index.ts:HoverCard] [HoverCard.vue:slotProps]

## 不变量

- 内容的 `sideOffset` 默认 4。转发属性时排除 `class`，通过 `cn` 合并样式，先绑定 `$attrs`，再绑定其余属性。 [HoverCardContent.vue:delegatedProps] [HoverCardContent.vue:forwardedProps]

## 副作用

- 根组件转发 Reka 事件。弹层由 `HoverCardPortal` 渲染，过渡效果取决于状态和方向。 [HoverCard.vue:forwarded] [HoverCardContent.vue:HoverCardPortal]

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 悬停在触发器上，检查自定义样式是否应用到弹层。
