# 提交提示词后的翻译流程

[English](./DESIGN.md)

## 概述

`TranslationController` 将解析片段映射到逻辑行和带位置的译文。两种视图通过同一个缓存和回调输出。

## 接口

- 构造时传入 API 客户端和 `onUpdate`。提交后调用 `translateOnCommit(cst, allowExternalApi)`。`rows` 按行分组，`spanEntries` 保留源文本偏移、类型和原文。 [controller.ts:TranslationController] [controller.ts:TranslationViewState]
- 默认模式为 `interleaved`。切到 `off` 时取消请求并保留当前行和片段，关闭状态下再次提交则清空两者。 [controller.ts:setMode] [controller.ts:translateOnCommit]

## 不变量

- 请求排除静音块和空白片段，按 `kind|cleanText` 对缓存未命中项去重。关闭外部翻译时仍可查询词典标签。缓存命中项可在响应前显示。 [controller.ts:translateOnCommit]
- 没有待处理键时，未译句子显示为空，其他未命中项显示清理后的文本。纯句子行以换行符连接，其他行用 `，`。译文为空可省略整行并保留片段。当前调用方传入的待处理集合均为空。 [controller.ts:emitRows]

## 副作用

- 所有控制器共享模块级缓存，关闭窗口后仍可复用。启用翻译时新提交会取消上一批请求并递增本地版本。过期版本的响应不会写入缓存。 [controller.ts:SHARED_TRANSLATION_CACHE] [controller.ts:translateOnCommit]
- 回调可同时收到可用译文与 `external_error`，请求失败时收到错误消息。已取消或过期的失败会被忽略。 [controller.ts:translateOnCommit] [controller.ts:emitRows]

## 验证

在 `web_src` 运行 `npm test` 和 `npm run typecheck`。检查重复片段、两次重叠提交以及切换至 `off` 后的行为。
