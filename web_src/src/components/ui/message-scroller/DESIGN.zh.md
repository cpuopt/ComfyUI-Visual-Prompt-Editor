# 消息滚动容器

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

协调初始定位、历史消息浏览和持续增长的回复。

## 接口

- 在 `MessageScrollerProvider` 下嵌套 `MessageScroller`、`MessageScrollerViewport`、`MessageScrollerContent` 和 `MessageScrollerItem`。`MessageScrollerButton` 默认平滑滚动到 `end`。入口还导出方向、位置、提供器、对齐方式、滚动选项和状态类型。 [index.ts:MessageScrollerProvider] [MessageScrollerButton.vue:direction]
- `useMessageScroller()` 提供 `scrollToStart`、`scrollToEnd` 和 `scrollToMessage(id, options)`。选项包含 `behavior`、`scrollMargin` 和 `align`（`start`、`center`、`end`、`nearest`）。缺少视口时首尾跳转返回 false。消息跳转被接受时返回 true，包括列表尚空时暂存的请求。列表非空且找不到 ID 时返回 false。 [useMessageScroller.ts:useMessageScroller] [useMessageScroller.ts:scrollToMessage] [useMessageScroller.ts:MessageScrollerScrollOptions]
- `useMessageScrollerScrollable()` 返回包含 `start` 和 `end` 标志的引用。`useMessageScrollerVisibility()` 返回包含 `currentAnchorId` 和有序 `visibleMessageIds` 的引用。 [useMessageScroller.ts:useMessageScrollerScrollable] [useMessageScroller.ts:useMessageScrollerVisibility]

## 不变量

- 缺少提供器时，上下文和注册函数抛出异常。要支持可见性统计和跳转，应让消息成为内容区的直接子元素并使用唯一的非空 `messageId`。注册表每个 ID 保存一个元素，测量时排除末尾占位元素。 [useMessageScroller.ts:useMessageScrollerContext] [useMessageScroller.ts:useMessageScrollerRegister] [useMessageScroller.ts:registerMessage] [useMessageScroller.ts:getMessageChildren]
- 初始位置默认 `end`，`autoScroll` 默认关闭。`last-anchor` 在没有锚点或剩余内容可完全显示时回退到末尾。边缘阈值默认 8 像素，前一项预留高度默认 64 像素，边距默认 0。 [useMessageScroller.ts:createEngine] [useMessageScroller.ts:applyDefaultScrollPosition]
- 即使关闭自动滚动，追加带 `scrollAnchor` 的消息也可能触发定位。锚定状态下，尺寸变化时仅当自动滚动已启用且占位高度从正数变为零，才转入跟随底部模式。滚轮、触摸移动和指定滚动键可解除锚定。 [useMessageScroller.ts:applyContentChange] [useMessageScroller.ts:handleResize] [MessageScrollerViewport.vue:userScrollIntent]

## 副作用

- 引擎写入视口滚动位置和占位元素样式。`preserveScrollOnPrepend` 默认开启，前插历史记录时按已保存的可见元素位移修正 `scrollTop`。 [useMessageScroller.ts:setSpacerHeight] [useMessageScroller.ts:applyPrependRestore] [MessageScrollerViewport.vue:preserveScrollOnPrepend]
- 内容区监听子节点和尺寸变化，视口监听尺寸变化。按需启动可见性观察，必要时回退到几何测量。组件卸载及作用域销毁时断开观察器、取消动画帧并清除自动滚动计时器。 [MessageScrollerContent.vue:onBeforeUnmount] [MessageScrollerViewport.vue:onBeforeUnmount] [useMessageScroller.ts:observeVisibility] [useMessageScroller.ts:destroy]

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 阅读时前插历史消息，按 ID 跳转，再让锚定回复增长并用滚轮打断。检查可见 ID 和末尾按钮。
