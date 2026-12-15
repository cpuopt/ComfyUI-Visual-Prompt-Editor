# 上下文菜单

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

在触发器子树之外显示上下文操作列表。

## 接口

- 从各自的 Vue 文件导入 `ContextMenu`、`ContextMenuTrigger`、`ContextMenuContent`、`ContextMenuItem`。内容和菜单项分别在 Reka 属性上扩展 `dark` 和 `destructive`。 [ContextMenu.vue:ContextMenuRoot] [ContextMenuTrigger.vue:ContextMenuTriggerProps] [ContextMenuContent.vue:dark] [ContextMenuItem.vue:destructive]

## 不变量

- 内容使用 `vpe-root` 和 `z-[10060]`，按需添加 `dark`。`destructive` 只改变菜单项配色。 [ContextMenuContent.vue:cn] [ContextMenuItem.vue:cn]

## 副作用

- `ContextMenuPortal` 渲染弹层。根组件、内容和菜单项通过 `useForwardPropsEmits` 转发事件。具体操作由调用方实现。 [ContextMenuContent.vue:ContextMenuPortal] [ContextMenu.vue:forwarded] [ContextMenuItem.vue:forwarded]

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 在深色模式下打开菜单，检查危险操作的焦点样式和禁用项。
