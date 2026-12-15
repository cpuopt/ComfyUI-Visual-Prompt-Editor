# 共享聊天与提示词修订

[English](./DESIGN.md)

## 概述

各编辑器入口共享一个响应式聊天控制器。预设编辑使用独立控制器，返回可供审阅的词级差异。

## 接口

- `chat` 提供会话列表、当前对话、草稿、状态和操作。`/api/v1/vpe/chat` 客户端管理对话、上传图片，并从生成流中解码 `conversation`、`delta`、`usage` 和 `done` 事件。 [chat.ts:chat] [chatApi.ts:chatApi] [chatApi.ts:readChatEvents]
- `runPreset` 有范围时将结果与选中文本比较，否则与全文比较。应用时默认替换。追加模式忽略范围，去除建议文本首尾空白后加到文末。 [copilot.ts:runPreset] [copilot.ts:applyDiffToFullText]
- 旧版模型直接使用名称，其他模型引用使用 `@providerId:model`。显式推理强度列表优先。已识别的 CLI 提供方缺少列表时不提供手动选项。 [providers.ts:providersFor] [providers.ts:modelGroups] [providers.ts:modelLabel] [providers.ts:effortOptions]

## 不变量

- 变更依次排队。生成只在取得请求快照时占用队列，本地同时仅允许一次生成。忽略当前对话的旧版本。发生 HTTP 409 冲突时尝试重新读取当前对话，并保留本地草稿。 [chat.ts:serial] [chat.ts:generate] [chat.ts:apply] [chat.ts:recover]
- 增量解码 UTF-8，按空行分帧。流结束前未收到 `done` 视为中断。任意消息处于等待、推理或流式输出状态时，会话均视为忙碌。 [chatApi.ts:readChatEvents] [chat.ts:generate] [chatApi.ts:isChatBusy]
- 聊天草稿最多接受八张 PNG、JPEG 或 WebP 图片，每张不超过 10 MiB。执行预设时，若有临时图片则不发送节点资源哈希值。 [chat.ts:upload] [copilot.ts:runPreset]

## 副作用

- 使用者共享两秒一次的轮询。释放时保存草稿，最后一位释放时停止轮询。输入后延迟 450 毫秒保存。可用时将 `vpe_chat_active_id` 写入本地存储。 [chat.ts:acquire] [chat.ts:setDraft] [chat.ts:selected]
- 停止操作先请求服务端停止，再取消对应的流。生成中断后也会尝试请求服务端清理。启动预设会取消同一控制器的上一次请求。 [chat.ts:stop] [chat.ts:generate] [copilot.ts:runPreset]

## 验证

在 `web_src` 运行 `npm test` 和 `npm run typecheck`。检查被拆分的 UTF-8 帧、生成时切换会话以及将基于选区生成的建议追加到文末。
