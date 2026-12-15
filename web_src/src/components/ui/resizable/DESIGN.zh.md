# 可调整面板

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

由 Reka 分隔器管理面板布局和尺寸调整。

## 接口

- `ResizablePanelGroup`、`ResizablePanel` 和 `ResizableHandle` 分别封装 `SplitterGroup`、`SplitterPanel` 和 `SplitterResizeHandle`。直接从对应 Vue 文件导入。 [ResizablePanelGroup.vue:SplitterGroup] [ResizablePanel.vue:SplitterPanel] [ResizableHandle.vue:SplitterResizeHandle]

## 不变量

- 纵向时面板组采用列布局。手柄样式指定列宽调整光标。`withHandle` 仅控制 `GripVertical` 装饰图标及其容器。 [ResizablePanelGroup.vue:cn] [ResizableHandle.vue:withHandle]

## 副作用

- 三个包装组件均通过 `useForwardPropsEmits` 转发 Reka 事件。底层分隔器处理布局变化。 [ResizablePanelGroup.vue:forwarded] [ResizablePanel.vue:forwarded] [ResizableHandle.vue:forwarded]

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 关闭和开启 `withHandle`，分别拖动两个面板间的分隔条。
