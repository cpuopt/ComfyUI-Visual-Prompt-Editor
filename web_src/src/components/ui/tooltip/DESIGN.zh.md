# 文字提示

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

为插槽中的触发元素提供文字提示。

## 接口

- `SimpleTooltip.vue` 必须传入 `text`，可选 `dark`、`class` 和 `side`（`top`、`bottom`、`left`、`right`）。默认插槽通过 `as-child` 提供触发器。 [SimpleTooltip.vue:defineProps] [SimpleTooltip.vue:TooltipTrigger]

## 不变量

- 提供器延迟为 150 毫秒。首选方向默认 `top`，偏移量为 6。提示文案通过 Vue 文本插值显示，弹层忽略指针事件。 [SimpleTooltip.vue:TooltipProvider] [SimpleTooltip.vue:TooltipContent]

## 副作用

- `TooltipPortal` 渲染带 `vpe-root`、`z-[10080]` 和可选 `dark` 的内容。外部样式作用于弹层。 [SimpleTooltip.vue:TooltipPortal]

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 悬停在触发器上，检查弹层配色和原样显示的文案。
