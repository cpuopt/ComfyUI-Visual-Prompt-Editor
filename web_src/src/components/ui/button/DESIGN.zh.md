# 按钮

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

提供原生按钮和独立的样式生成函数。

## 接口

- `Button` 接收 `variant`、`size`、`type`、`disabled`、`title`、`class` 和默认插槽。模块还导出 `buttonVariants` 和 `ButtonVariants`。 [Button.vue:Props] [index.ts:ButtonVariants]

## 不变量

- 两处的尺寸和样式变体都默认为 `default`。组件使用内部 `buttonVariants`，默认高度 `h-8`。导出函数的默认高度为 `h-9`，修改时要分别处理。 [Button.vue:buttonVariants] [index.ts:buttonVariants]

## 副作用

- 原生 `type` 默认 `button`，`disabled` 默认 false。选用 `submit` 或 `reset` 后由浏览器处理表单操作。 [Button.vue:props]

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 在表单中检查按钮高度和禁用时的点击行为。
