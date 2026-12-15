# ComfyUI Visual Prompt Editor · System design

[简体中文](./DESIGN.zh.md)

## System Overview

The plugin has two paths that meet at the node's native widget values. The browser edits plain text, renders semantic annotations and selects an image. Graph execution reads the committed text, separator and active image hash. It can compose a prompt without contacting a translator or a model. Chat has its own server-side history shared across node entry points. [web_src/src/host/adapter.ts:attachToNode] [backend/nodes.py:VisualPromptEditorNode.execute] [backend/chat_store.py:ChatStore]

```mermaid
flowchart LR
  Card[Vue node card] <--> Host[ComfyHostAdapter]
  Editor[CodeMirror + Vue] -->|commit| Host
  Host -->|widgets| Graph[ComfyUI graph]
  Graph --> Execute[VisualPromptEditorNode.execute]
  Execute -->|STRING + IMAGE| Next[Downstream nodes]
  Host -->|preview metadata| API[PromptServer]
  Editor -->|HTTP| API
  API -->|chat SSE| Editor
  API --> Store[(JSON + SQLite)]
  API --> Assets[(assets)]
  Assets -->|original by hash| Execute
  API -->|cache misses| Trans[Translation services]
  API --> Providers[HTTP or CLI models]
```

The diagram separates graph execution from asynchronous HTTP work. The Python entry point publishes assets and registers routes. The JavaScript entry point attaches the card when ComfyUI creates a matching node. [__init__.py:WEB_DIRECTORY] [__init__.py:register_routes] [web_src/src/main.ts:beforeRegisterNodeDef] [backend/routes.py:ServiceContainer]

## Local Interface & Invariants

- `NODE_CLASS_MAPPINGS` binds `VisualPromptEditorNode`. `NODE_DISPLAY_NAME_MAPPINGS` supplies “Visual Prompt Editor”. The browser matches the class key and registers the extension as `ComfyUI.VisualPromptEditor`. Changing the label alone does not change that key. [__init__.py:NODE_CLASS_MAPPINGS] [__init__.py:NODE_DISPLAY_NAME_MAPPINGS] [web_src/src/main.ts:TARGET_NODE_NAME] [web_src/src/main.ts:EXTENSION_NAME]
- `WEB_DIRECTORY` points to `./web/dist`. When available, `nodes.EXTENSION_WEB_DIRS` also receives the absolute directory. Import uses package-relative or top-level backend imports according to `__package__`. Route registration returns false if imports fail or PromptServer has no instance. [__init__.py:WEB_DIRECTORY] [__init__.py:__package__] [backend/routes.py:register_routes]

### Graph contract and examples

`self_text` and `separator` are required strings with defaults of empty text and a comma followed by a space. `text` is an optional linked input. `preview_hash` selects the image independently. Output order is `STRING`, `IMAGE`. [backend/nodes.py:VisualPromptEditorNode.INPUT_TYPES] [backend/nodes.py:VisualPromptEditorNode.execute]

| Upstream `text` | Local `self_text` | Separator | Result |
|---|---|---|---|
| `sky` | `blue, /*fog*/, clouds` | `, ` | `sky, blue, clouds` |
| `sky` | `/*fog*/` | `, ` | `sky` |
| `/*sky*/` | `clouds` | `\n` | Two lines, `/*sky*/` then `clouds` |
| — | `， blue，， clouds,` | `, ` | `blue, clouds` |

Only local text passes through block-comment removal, comma cleanup, whitespace contraction and empty-line removal. Whitespace-only sides count as empty. Both sides must contain text for separator decoding to matter. The decoder recognizes `\n`, `\t` and `\\` and preserves other escapes. [backend/nodes.py:strip_inline_mutes] [backend/nodes.py:concat_prompts] [backend/nodes.py:unescape_separator]

## Subdirectories & System Boundaries

| Design guide | Where to start |
|---|---|
| [Backend](./backend/DESIGN.md) · [Providers](./backend/providers/DESIGN.md) | HTTP contracts, SQLite and JSON stores, lifecycle of a model request |
| [Build](./web_src/DESIGN.md) · [Browser entry](./web_src/src/DESIGN.md) | Packaging, host discovery, shared types and locale selection |
| [Host](./web_src/src/host/DESIGN.md) · [Modal](./web_src/src/modal/DESIGN.md) · [Components](./web_src/src/components/DESIGN.md) | Node attachment, window ownership, Vue events and UI primitives |
| [Parser](./web_src/src/parser/DESIGN.md) · [Editor](./web_src/src/editor/DESIGN.md) · [Translation](./web_src/src/translation/DESIGN.md) | Source ranges, undo boundaries, rendering and request ordering |
| [AI](./web_src/src/ai/DESIGN.md) · [Client](./web_src/src/api/DESIGN.md) · [Utilities](./web_src/src/utils/DESIGN.md) | Diff proposals, conversation state, transport and preview identity |

## Global Invariants

### Editing and translation

1. Parsing keeps raw text and source ranges. Commas inside grouped or escaped content do not split a top-level tag. Only adjacent dictionary tags form a common block. [web_src/src/parser/cst.ts:parsePromptCst] [web_src/src/parser/cst.ts:splitTopLevelCommas]
2. Range editing keeps pending changes. Leaving the range, Escape or external blur can commit them outside IME composition. A changed commit creates a history snapshot and synchronizes the host. Entering diff preview commits pending edits. Applying a changed proposal creates a discrete edit. Discarding leaves the committed text intact. [web_src/src/editor/stateMachine.ts:commit] [web_src/src/editor/stateMachine.ts:enterDiffPreview] [web_src/src/components/editor/EditorModal.vue:onCommit] [web_src/src/components/editor/EditorModal.vue:onApplyDiff]
3. Translation skips muted spans. Each enabled commit supersedes the previous request. The browser cache identifies kind and clean text, while the server cache also distinguishes provider and language. The server echoes `revision_id` for correlation. The client ignores stale results. [web_src/src/translation/controller.ts:translateOnCommit] [backend/routes.py:handle_translate_batch] [backend/translation_service.py:segment_content_hash]

### Image identity and portability

The browser maintains up to eight previews. The server sanitizes the first sixteen input entries. The host writes version 2 `vpe_meta` and mirrors the active item in `preview` for older workflows. The serialized `preview_hash` points to the original. Embedding a thumbnail helps display a moved workflow but cannot recreate a missing original. [web_src/src/types.ts:MAX_PREVIEW_IMAGES] [web_src/src/host/adapter.ts:writeMeta] [backend/storage.py:NodePreviewStore.set] [backend/nodes.py:load_preview_image]

An empty hash returns `ExecutionBlocker(None)` for the image. A missing referenced file returns a blocker asking for re-upload. A valid original is EXIF-oriented, converted to RGB and normalized to float32 in `[0,1]` with shape `[1,H,W,3]`. [backend/nodes.py:load_preview_image]

### Conversation consistency

```mermaid
sequenceDiagram
    participant UI as ChatPanel
    participant API as PromptServer
    participant DB as ChatStore
    participant P as Provider
    UI->>API: POST generate (revision)
    API->>DB: Validate revision, resolve model, append waiting reply
    alt Conflict
        API-->>UI: HTTP 409
    else Accepted
        API-->>UI: SSE conversation
        API->>P: Stream retained messages or resume
        loop Provider events
            P-->>API: Text, reasoning, usage or finish
            API-->>UI: SSE delta or usage when available
            API->>DB: Save progress when due
        end
        API->>DB: Finalize reply and advance revision
        API-->>UI: SSE done if connected
    end
```

The diagram shows the logical exchange. A background task and queue decouple provider reads from HTTP writes. The durable revision protects conversation mutations across windows. The editor’s translation revision only orders transient requests. Neither a node ID nor a provider thread ID replaces the conversation ID. [backend/chat_service.py:ChatService.begin] [backend/chat_routes.py:generate] [backend/chat_store.py:ChatStore.mutate] [web_src/src/translation/controller.ts:translateOnCommit]

## Global Side Effects

- Workflow properties carry node metadata. Browser storage retains layout preferences. The host owns configuration, credentials, favorites, dictionary, caches and chat. Copying workflow JSON alone does not migrate those stores. [web_src/src/host/adapter.ts:writeMeta] [backend/storage.py:resolve_user_data_dir] [backend/routes.py:ServiceContainer]
- Remote preview and dictionary downloads originate on the host. Translation misses can send text externally. AI operations can send selected text, full context and JPEG image data through configured services. CLI transports start local processes. [backend/asset_service.py:AssetService.cache_remote_url] [backend/dict_service.py:DictionaryService.sync_from_url] [backend/translation_service.py:TranslationService.translate_batch] [backend/llm_service.py:LLMService.run] [backend/providers/__init__.py:create_provider]

## System Verification

These are suggested checks for maintainers. [pyproject.toml:tool.pytest.ini_options] [web_src/package.json:scripts]

```sh
pytest
cd web_src
npm test
npm run typecheck
```

| Scenario | Expected observation |
|---|---|
| Commit two edits while translation is delayed | The later text remains authoritative. Muted fragments disappear from graph output. |
| Select another preview, save and reload | The active hash tracks the selection. A missing original yields a blocker even if the thumbnail renders. |
| Open the same conversation twice and submit an older revision | The server returns 409. Reload before repeating the edit. |
| Interrupt a reply and restore an earlier checkpoint | Partial text can survive interruption. Restoration removes later turns and invalidates continuation. |
