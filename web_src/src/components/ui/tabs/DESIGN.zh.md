# 选项卡

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

通过 Reka 将标签列表与内容面板关联。

## 接口

- 直接导入 `Tabs`、`TabsList`、`TabsTrigger` 和 `TabsContent`。各组件接受默认插槽和 `class`，根组件转发 `TabsRootProps`。 [Tabs.vue:TabsRootProps] [TabsList.vue:TabsListProps] [TabsTrigger.vue:TabsTriggerProps] [TabsContent.vue:TabsContentProps]

## 不变量

- 使用相同的 `value` 配对触发器和面板。列表绑定 `loop`，触发器绑定 `disabled`，面板绑定 `forceMount`。这些子组件未显式转发其余声明的 Reka 选项。 [TabsList.vue:loop] [TabsTrigger.vue:disabled] [TabsContent.vue:forceMount]

## 副作用

- 根组件通过 `useForwardPropsEmits` 转发 Reka 事件。触发器根据 `data-state` 显示激活样式。 [Tabs.vue:forwarded] [TabsTrigger.vue:TabsTrigger]

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 通过键盘切换标签，检查设置 `forceMount` 后面板的挂载情况。
