# 过程记录

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

展示带可折叠详情的状态行。

## 接口

- 用 `Trace`、`TraceLine`、`TraceTitle`、`TraceDescription` 和 `TraceIcon` 排列记录。`TraceCollapsible`、`TraceCollapsibleTrigger` 和 `TraceCollapsibleContent` 封装本地折叠组件。 [index.ts:Trace] [TraceCollapsible.vue:Collapsible]

## 不变量

- 可选 `status` 接收 `running`、`pending` 或 `error`。运行中为直接子标题添加动效，等待时降低不透明度，错误时改变颜色。图标仅作装饰。 [TraceLine.vue:status] [TraceIcon.vue:aria-hidden]
- 展开时触发器旋转箭头。内容将 `class` 应用于内层详情容器，外层组件负责展开和收起动画。 [TraceCollapsibleTrigger.vue:TraceIcon] [TraceCollapsibleContent.vue:trace-collapsible-content-inner]

## 副作用

- 折叠根组件转发 Reka 事件和作用域插槽参数。状态由调用方更新。 [TraceCollapsible.vue:forwarded] [TraceLine.vue:status]

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 展开和收起错误行，检查触发器配色和详情布局。
