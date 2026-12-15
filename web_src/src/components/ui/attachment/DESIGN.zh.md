# 附件

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

展示调用方提供的文件状态和操作。

## 接口

- 通过 `AttachmentGroup`、`Attachment`、`AttachmentMedia`、`AttachmentContent`、`AttachmentTitle`、`AttachmentDescription`、`AttachmentTrigger`、`AttachmentActions` 和 `AttachmentAction` 组合附件。 [index.ts:Attachment]
- `attachmentVariants` 和 `attachmentMediaVariants` 对应 `AttachmentVariants` 和 `AttachmentMediaVariants` 两种类型。媒体样式默认 `icon`，可选 `image`。 [index.ts:attachmentMediaVariants]

## 不变量

- `state` 可选 `idle`、`uploading`、`processing`、`error` 或默认的 `done`。尺寸默认 `default`，方向默认 `horizontal`。子组件根据根元素的数据属性设置样式。 [Attachment.vue:Props]
- `AttachmentAction` 只将声明的 `variant` 和 `size` 传给 Button，默认值为 `ghost` 和 `icon-xs`。声明的 `class` 和 Primitive 选项未使用。 [AttachmentAction.vue:Button]
- 覆盖整个附件的触发器引用了 `Primitive`，文件内没有导入运行时组件。接入时需检查组件注册。 [AttachmentTrigger.vue:Primitive]

## 副作用

- 无。

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 从上传中切到错误状态，检查标题和描述样式。
