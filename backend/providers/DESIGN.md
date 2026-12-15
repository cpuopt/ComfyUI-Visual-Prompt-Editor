# Model transports and continuation

[简体中文](./DESIGN.zh.md) · [Backend](../DESIGN.md)

## Overview

Chat consumes an asynchronous event stream. Editing and LLM translation need a single string. All three share model lookup and a transport adapter, so upstream protocol details stay out of conversation storage. [base.py:Provider] [__init__.py:connection_for]

## Interface

- `connection_for(llm, secrets, ref)` returns a provider and the upstream model name. A missing catalog entry raises non-retryable `LLM_NOT_CONFIGURED` (400). Legacy references are bare names. Others use `@providerId:model`. [__init__.py:connection_for] [../llm_providers.py:catalog]
- `list_models()` supplies discovery metadata. `stream(request, timeout)` yields `Event` with text, reasoning, a reasoning-start flag, usage, finish reason and optional context counts. `generate` joins only text, strips whitespace and rejects empty output with `EMPTY_RESPONSE` (502). [base.py:Event] [base.py:Provider.generate]

| Adapter | Discovery and generation | Continuation |
|---|---|---|
| [openai.py:OpenAIProvider] | `GET /models` (15 s), `POST /chat/completions`. Response content type selects SSE or JSON. The first choice supplies delta or message fields. | Full request each time. |
| [antigravity.py:AntigravityProvider] [acp.py:Client.start] | ACP v1 negotiates image support and model options. Discovery selects each model to collect `thought_level` choices. | Attempt `session/resume` when advertised. Send only the latest message on successful resume, otherwise replay history in a new session. |
| [codex.py:CodexProvider] [codex_app_server.py:Server.events] | Paginate `model/list`, omit hidden entries. Start a thread with system instructions. Filter notifications by thread and turn, buffer early events and avoid duplicating streamed messages. | Reuse a live thread for chat, with a 300 s idle timer. `generate` always requests `one_shot`. |

## Invariants

- A saved HTTP key is reused only when the normalized requested base equals the configured base. A supplied key takes precedence. Unreported effort capabilities permit manual values only for OpenAI-compatible entries. An explicit empty list permits none. [__init__.py:create_provider] [../llm_providers.py:supports_effort]
- Both CLI adapters require embedded image data. ACP also checks the negotiated capability. ACP needs message text and an accepted stop reason. Codex requires a completed turn with answer text. [antigravity.py:prompt_blocks] [antigravity.py:AntigravityProvider.stream] [codex.py:inputs] [codex.py:CodexProvider.stream] [codex_app_server.py:Server.events]
- Codex checks ephemeral, read-only thread settings and disabled MCP servers. ACP cancels permission requests. Both reject tool activity. [codex_app_server.py:Server.new_thread] [codex_app_server.py:Server.read] [acp.py:Client.request] [antigravity.py:AntigravityProvider.stream]

## Side Effects

HTTP uses aiohttp with `trust_env=True`. For upstream HTTP errors, 429 and 5xx are retryable. Streaming errors and timeouts surface through `LLMError`. [openai.py:OpenAIProvider.stream] [base.py:LLMError]

The host selects CLI binaries via `VPE_AGY_PATH` or `VPE_CODEX_PATH` or local discovery. Both launch subprocesses in temporary directories. ACP writes a temporary agent definition and attempts cancellation on timeout. Codex interrupts an active turn on close. Both can kill a process after a 1.5 s shutdown wait. [acp.py:command] [acp.py:session] [acp.py:Client.prompt] [codex_app_server.py:executable] [codex_app_server.py:Server.close]

## Verification

Run `pytest` at repository root. For adapter changes check JSON and multiline SSE parity, an empty answer, a failed resume, a cancelled turn and expiry of an idle thread. [openai.py:sse_json] [codex.py:IDLE_SECONDS]
