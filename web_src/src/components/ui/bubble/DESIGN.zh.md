# 消息气泡

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

在气泡内排布消息内容和回应。

## 接口

- `BubbleGroup`、`Bubble`、`BubbleContent` 和 `BubbleReactions` 封装 Reka 基础组件。`bubbleVariants` 和 `bubbleReactionsVariants` 对应 `BubbleVariants` 和 `BubbleReactionsVariants` 类型。 [index.ts:bubbleVariants]

## 不变量

- `Bubble` 默认使用 `div`、`start` 和 `default`。`bubble-content` 应为直接子元素，以便应用变体样式。`ghost` 将最大宽度从 80% 调整到 100%。 [Bubble.vue:Props] [index.ts:bubbleVariants]
- 回应可单独设置 `side` 和 `align`，默认分别为 `bottom` 和 `end`。 [BubbleReactions.vue:Props]

## 副作用

- 无。

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 对比长消息在 `ghost` 和默认气泡中的宽度，将回应位置切至 `top`。
