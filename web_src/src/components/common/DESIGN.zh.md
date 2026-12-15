# 共用选择器与浮层

[English](./DESIGN.md)

## 概述

这组 Vue 控件为编辑器和节点视图提供模型选择、操作确认和预览导航。

## 接口

- `PluginSelect<T extends string>` 接收平铺的 `options`、分组 `groups`、可选的 `displayLabel` 和 `icon` 插槽。`ModelSelect` 按 `providers` 分组，`EffortSelect` 按 `providers` 和 `model` 计算可选强度。三者均发出 `update:modelValue`。 [PluginSelect.vue:sections] [ModelSelect.vue:groups] [EffortSelect.vue:options]
- `ConfirmDialog` 接收 `open`、`title`，可选设置按钮文字、说明、主题和危险操作样式。`ImageLightbox` 接收 `open`、`items`、`initialIndex` 和可选的 `isDark`，导航时发出 `select-index`。 [ConfirmDialog.vue:defineProps] [ImageLightbox.vue:goTo]

## 不变量

- 传给 Reka 的每个值都带 `v:` 前缀，包括空选项。只有匹配已有选项才会发出原值。提供 `emptyLabel` 时模型列表增加空选项。没有可用强度时禁用强度选择器。 [PluginSelect.vue:select] [ModelSelect.vue:emptyLabel] [EffortSelect.vue:options]
- 确认或取消时先发出 `update:open(false)`，再发出 `confirm` 或 `cancel`。灯箱打开且列表非空时校正初始索引，方向键循环切换，有图片地址才渲染。 [ConfirmDialog.vue:handleConfirm] [ConfirmDialog.vue:close] [ImageLightbox.vue:currentIndex] [ImageLightbox.vue:currentSrc]

## 副作用

- 两种浮层均挂到 `body`，标记所属窗口，从挂载到卸载在窗口捕获阶段监听按键。Escape 关闭已打开的浮层。选择器触发区和菜单阻止指针和鼠标事件冒泡。 [ConfirmDialog.vue:onKeydown] [ImageLightbox.vue:onKeydown] [PluginSelect.vue:SelectTrigger]

## 验证方法

手动检查空模型选项、取消时的事件顺序，以及从两张图片中的第一张向左切换。

在 `web_src` 下运行 `npm run typecheck` 和 `npm test`。[../../../package.json:scripts]
