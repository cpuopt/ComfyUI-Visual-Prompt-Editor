# 模型传输与会话续接

[English](./DESIGN.md) · [Backend](../DESIGN.zh.md)

## 概述

聊天消费异步事件流，编辑和大模型翻译只需要一个字符串。三者共用模型查找和传输适配器，会话存储层无需处理上游协议细节。[base.py:Provider] [__init__.py:connection_for]

## 接口

- `connection_for(llm, secrets, ref)` 返回提供商实例与上游模型名。目录未命中时抛出不可重试的 `LLM_NOT_CONFIGURED`（400）。旧引用直接使用模型名，其他引用格式为 `@providerId:model`。[__init__.py:connection_for] [../llm_providers.py:catalog]
- `list_models()` 提供模型发现信息。`stream(request, timeout)` 产生 `Event`，可携带正文、推理内容、推理开始标记、用量、结束原因和上下文计数。`generate` 仅拼接正文并去除首尾空白，空结果触发 `EMPTY_RESPONSE`（502）。[base.py:Event] [base.py:Provider.generate]

| 适配器 | 发现与生成 | 续接方式 |
|---|---|---|
| [openai.py:OpenAIProvider] | `GET /models`（15 秒）、`POST /chat/completions`。按响应类型解析 SSE 或 JSON，从首个候选读取增量或消息。 | 每次发送完整请求。 |
| [antigravity.py:AntigravityProvider] [acp.py:Client.start] | ACP v1 协商图像能力和模型选项。发现阶段逐个选择模型以获取 `thought_level` 选项。 | 支持时尝试 `session/resume`。成功后仅发最新消息，否则在新会话重放历史。 |
| [codex.py:CodexProvider] [codex_app_server.py:Server.events] | 分页读取 `model/list` 并跳过隐藏项。以系统指令创建线程。按线程和轮次过滤通知，缓存提前到达的事件，避免重复输出已流式发送的消息。 | 聊天复用存活线程，空闲计时为 300 秒。`generate` 总是请求 `one_shot`。 |

## 不变量

- 仅当规范化后的请求基址等于配置基址时才复用保存的 HTTP 密钥，显式密钥优先。只有 OpenAI 兼容项在未报告推理强度能力时允许手工值，显式空列表表示均不支持。[__init__.py:create_provider] [../llm_providers.py:supports_effort]
- 两个 CLI 适配器都要求内嵌图片，ACP 还检查协商出的图像能力。ACP 需收到正文及认可的停止原因。Codex 要求轮次完成且有回答正文。[antigravity.py:prompt_blocks] [antigravity.py:AntigravityProvider.stream] [codex.py:inputs] [codex.py:CodexProvider.stream] [codex_app_server.py:Server.events]
- Codex 检查临时只读线程和 MCP 服务禁用状态。ACP 取消权限请求。两者均拒绝工具活动。[codex_app_server.py:Server.new_thread] [codex_app_server.py:Server.read] [acp.py:Client.request] [antigravity.py:AntigravityProvider.stream]

## 副作用

HTTP 使用启用 `trust_env=True` 的 aiohttp。上游 HTTP 错误中，429 和 5xx 可重试。流错误和超时通过 `LLMError` 上报。[openai.py:OpenAIProvider.stream] [base.py:LLMError]

宿主通过 `VPE_AGY_PATH`、`VPE_CODEX_PATH` 或本地查找选择 CLI。两者都在临时目录启动子进程。ACP 写入临时代理定义，超时尝试取消。Codex 关闭时中断活动轮次。两者在等待退出 1.5 秒后均可强制结束进程。[acp.py:command] [acp.py:session] [acp.py:Client.prompt] [codex_app_server.py:executable] [codex_app_server.py:Server.close]

## 验证

在仓库根目录运行 `pytest`。修改适配器时核对 JSON 与多行 SSE 结果、空回答、续接失败、取消轮次及空闲线程到期行为。[openai.py:sse_json] [codex.py:IDLE_SECONDS]
