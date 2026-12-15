# 徽标

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

行内显示短标签。

## 接口

- `Badge.vue` 接收 `variant`、`class` 和默认插槽内容。 [Badge.vue:defineProps]

## 不变量

- `span` 默认采用 `secondary`，还可选 `default`、`destructive`、`outline`。`cn` 合并调用方样式。 [Badge.vue:badgeVariants]

## 副作用

- 无。

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 对比省略 `variant` 和显式设置 `secondary` 时的样式。
