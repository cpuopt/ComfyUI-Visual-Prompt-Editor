# 卡片

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

为调用方内容提供主题容器。

## 接口

- `Card.vue` 接收可选的 `class` 和默认插槽。 [Card.vue:defineProps]

## 不变量

- 唯一的 `div` 通过 `cn` 合并圆角、边框、卡片配色、阴影和外部样式。内容间距由调用方提供。 [Card.vue:cn]

## 副作用

- 无。

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 传入内边距样式，检查插槽布局。
