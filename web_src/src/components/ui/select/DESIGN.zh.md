# 下拉选择

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

以 Reka 组件构建可滚动的选择菜单。

## 接口

- 用 `Select`、`SelectTrigger`、`SelectValue` 和 `SelectContent` 组合 `SelectGroup`、`SelectLabel`、`SelectSeparator`、`SelectItem` 和 `SelectItemText`。内容区内置 `SelectScrollUpButton` 和 `SelectScrollDownButton`。 [index.ts:Select] [SelectContent.vue:SelectViewport]

## 不变量

- 触发器尺寸可选 `default` 或 `sm`。内容区默认采用 `popper` 定位，视口使用 Reka 提供的触发器尺寸。 [SelectTrigger.vue:size] [SelectContent.vue:position]
- 选项通过 Reka 的 `SelectItemText` 包裹默认插槽。`indicator-icon` 插槽可替换勾选图标。`SelectLabel` 声明了 Reka 标签属性，但仅显式绑定合并后的样式。 [SelectItem.vue:indicator-icon] [SelectLabel.vue:props]

## 副作用

- `SelectPortal` 渲染弹层。根组件和内容区转发 Reka 事件，根组件还透传插槽参数。 [SelectContent.vue:SelectPortal] [Select.vue:forwarded] [Select.vue:slotProps]

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 打开长列表，滚动后选择一项，核对选中图标与触发器显示的值。
