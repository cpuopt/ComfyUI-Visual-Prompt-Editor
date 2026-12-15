# 多行文本框

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

支持多行编辑，可按内容自动调整高度。

## 接口

- `Textarea` 接收字符串 `modelValue`、`class`、`placeholder`、`rows`、`disabled` 和 `autoResize`。通过组件引用可以调用 `adjustHeight()`。 [Textarea.vue:defineProps] [Textarea.vue:defineExpose]

## 不变量

- `adjustHeight` 仅在启用 `autoResize` 且存在元素时生效。先将高度重置为 `auto`，再将正数 `scrollHeight` 设为像素高度。模型变化后在下一次 Vue 更新完成时调整。 [Textarea.vue:adjustHeight] [Textarea.vue:watch]

## 副作用

- 原生输入事件通过 `update:modelValue` 发出文本并请求调整高度。 [Textarea.vue:emit]
- 挂载时已启用自动调整且浏览器支持 `ResizeObserver` 时，组件监听正宽度超过 0.5 像素的变化，卸载前断开监听。挂载后才启用不会安装观察器。 [Textarea.vue:onMounted] [Textarea.vue:onBeforeUnmount]

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 粘贴多行文本，缩窄容器，再清空模型并检查高度。
