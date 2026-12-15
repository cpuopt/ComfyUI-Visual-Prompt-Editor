# Shared chat and prompt revisions

[简体中文](./DESIGN.zh.md)

## Overview

All editor entry points share one reactive chat controller. Preset edits use a separate controller that returns a reviewable word diff.

## Interface

- `chat` exposes sessions, the active conversation, drafts, status and actions. The `/api/v1/vpe/chat` client manages conversations, uploads images and decodes `conversation`, `delta`, `usage` and `done` events from the generation stream. [chat.ts:chat] [chatApi.ts:chatApi] [chatApi.ts:readChatEvents]
- `runPreset` compares the result against selected text when a range exists, otherwise against the document. Applying defaults to replacement. Append trims the proposal and adds it at the document end, ignoring the range. [copilot.ts:runPreset] [copilot.ts:applyDiffToFullText]
- Legacy models use bare labels. Other references use `@providerId:model`. Explicit effort lists take priority. Recognized CLI providers without lists expose no manual options. [providers.ts:providersFor] [providers.ts:modelGroups] [providers.ts:modelLabel] [providers.ts:effortOptions]

## Invariants

- Mutations queue in order. Generation locks only its request snapshot and permits one local run. Older revisions of the active conversation are ignored. Conflict recovery on HTTP 409 attempts to refetch the active conversation while preserving local drafts. [chat.ts:serial] [chat.ts:generate] [chat.ts:apply] [chat.ts:recover]
- Decode UTF-8 incrementally and split frames on blank lines. End of stream without `done` counts as interruption. Any waiting, reasoning or streaming message marks a conversation busy. [chatApi.ts:readChatEvents] [chat.ts:generate] [chatApi.ts:isChatBusy]
- Chat drafts accept up to eight PNG, JPEG or WebP images, each at most 10 MiB. For presets a temporary image suppresses the node asset hash. [chat.ts:upload] [copilot.ts:runPreset]

## Side Effects

- Viewers share a two-second poll. Release saves the draft and the last release stops polling. Typing delays saves by 450 ms. Local storage remembers `vpe_chat_active_id` when available. [chat.ts:acquire] [chat.ts:setDraft] [chat.ts:selected]
- Stopping asks the server to stop before aborting a matching stream. Interrupted generation also attempts server cleanup. Starting a preset cancels its controller’s preceding request. [chat.ts:stop] [chat.ts:generate] [copilot.ts:runPreset]

## Verification

From `web_src`, run `npm test` and `npm run typecheck`. Check split UTF-8 frames, switching chats mid-stream and appending a selection-based proposal.
