# 消息布局

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

排列头像、消息正文和元信息。

## 接口

- 通过默认插槽组合 `MessageGroup`、`Message`、`MessageAvatar`、`MessageContent`、`MessageHeader` 和 `MessageFooter`。各组件支持 `as`、`asChild` 和 `class`。 [index.ts:Message] [Message.vue:Primitive]

## 不变量

- `align` 默认 `start`，`end` 将行布局反向并让页脚靠末端对齐。存在页脚时头像上移。 [Message.vue:align] [MessageFooter.vue:cn] [MessageAvatar.vue:cn]
- 消息包含 `data-variant="ghost"` 后代时，页眉和页脚去掉水平内边距。 [MessageHeader.vue:cn] [MessageFooter.vue:cn]

## 副作用

- 无。

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 分别在有无页脚时对比两种对齐方式。
