# 单行输入框

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

将原生输入框接入 Vue 双向绑定。

## 接口

- `Input` 接收字符串或数字类型的 `modelValue`，以及 `class`、`type`、`placeholder` 和 `disabled`。 [index.ts:Input] [Input.vue:defineProps]

## 不变量

- `type` 为空值时回退为 `text`。组件将 `modelValue` 直接绑定到原生值。 [Input.vue:props]

## 副作用

- 每次原生输入事件都以字符串发出 `update:modelValue`，数字输入框也遵循此规则。 [Input.vue:emit]

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 输入数字再清空，核对两次事件的值类型。
