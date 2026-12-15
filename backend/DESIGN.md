# Node execution and backend services

[简体中文](./DESIGN.zh.md) · [VPE](../DESIGN.md)

## Overview

There are two entry points. Graph execution calls `VisualPromptEditorNode.execute` synchronously. Interactive requests go through PromptServer. Once the server is available, `register_routes` creates a shared `ServiceContainer` and binds handlers. Later calls return early via `_REGISTERED`. [nodes.py:VisualPromptEditorNode.execute] [routes.py:register_routes] [routes.py:ServiceContainer]

## Interface

The node consumes required `self_text` and `separator` plus optional `text` and `preview_hash`. It returns `text: STRING` and `image: IMAGE` in that order. See the [system examples](../DESIGN.md) and [model adapters](./providers/DESIGN.md). [nodes.py:VisualPromptEditorNode.INPUT_TYPES] [nodes.py:VisualPromptEditorNode.RETURN_TYPES]

### HTTP surface

All paths below are relative to `/api/v1/vpe`. Normal JSON replies carry `ok`, `request_id` and `data`. Errors carry `ok=false`, `request_id`, `code`, `message` and `retryable`. Domain exceptions supply HTTP status. Security errors become 400 and unexpected exceptions become 500 `INTERNAL_ERROR`. The wrapper logs operation, request ID and latency. [routes.py:API_PREFIX] [routes.py:wrap_handler] [routes.py:_error_response]

| Method and path | Input and result |
|---|---|
| `GET /config` · `POST /config` | Read public configuration or merge changes and refresh the live asset budget. [routes.py:handle_post_config] |
| `POST /dict/sync` | Optional `url` overrides the configured source. Returns `dict_version` and `entry_count`. [routes.py:handle_dict_sync] |
| `GET /dict/keys` · `GET /dict/search` | Gzip JSON with `keys`, `dict_version` and version/request headers. Search accepts `q`, `limit` (default 20) and returns `items`. [routes.py:handle_dict_keys] [routes.py:handle_dict_search] |
| `POST /translate/batch` | Send `segments` with `id`, `kind`, `text`. Response echoes `revision_id` and supplies `translations` keyed by ID plus `external_error`. [routes.py:handle_translate_batch] |
| `POST /llm/models` · `POST /llm/run` | Discover via `provider_id` and optional base/key overrides. Editing returns `preset_id`, upstream `model` and `result_text` even with upstream streaming. [routes.py:handle_llm_models] [llm_service.py:LLMService.run] |
| `POST /assets/upload` · `POST /assets/cache-url` | Raw bytes or JSON `image_base64` for uploads, JSON `url` for remote fetches. Returns hash, filename, MIME, size, URL and optional thumbnail. [routes.py:handle_asset_upload] [routes.py:handle_asset_cache_url] |
| `GET /assets/{hash}` | File response. Positive numeric `w` selects a thumbnail. [routes.py:handle_asset_get] |
| `GET /node-preview/{node_id}` · `POST /node-preview/{node_id}` | Read or replace `preview`. POST accepts the record directly or wrapped. [routes.py:handle_node_preview_post] |
| `GET /favorites` · `POST /favorites` | List newest first or create from `content`, `alias`, `note`, `preview_image_ids`. Creation returns `item` and `created`. [routes.py:handle_favorites_create] [favorites_service.py:FavoritesService.list_favorites] |
| `PATCH /favorites/{fav_id}` · `DELETE /favorites/{fav_id}` · `POST /favorites/{fav_id}/use` | Update, delete or increment usage and set the last-use timestamp. [routes.py:register_routes] [favorites_service.py:FavoritesService.record_use] |
| `POST /favorites/{fav_id}/images` · `DELETE /favorites/{fav_id}/images/{image_id}` · `GET /favorites/images/{image_id}` | Attach multipart `file`, detach or read with optional `w`. See the JSON limitation below. [routes.py:handle_favorites_image_upload] [routes.py:register_routes] |
| `GET /chat` · `POST /chat` · `GET /chat/{id}` | List summaries by latest update, create at revision zero or fetch the full body. [chat_routes.py:register_chat_routes] [chat_store.py:ChatStore.create] |
| `PATCH /chat/{id}` · `DELETE /chat/{id}` | Include `revision`. PATCH actions are `draft`, `settings`, `checkpoint`, `restore`. [chat_routes.py:register_chat_routes] [chat_service.py:ChatService.update] |
| `POST /chat/{id}/images` · `GET /chat/images/{image_id}` | Raw bytes, query `revision` and optional `X-File-Name`. Reads are private and uncached. [chat_routes.py:upload] [chat_routes.py:image] |
| `POST /chat/{id}/generate` · `POST /chat/{id}/stop` | Generate via `send`, `edit` or `retry` with revision and receive SSE. Stop cancels by conversation ID and returns a snapshot. [chat_routes.py:generate] [chat_service.py:ChatService.begin] [chat_service.py:ChatService.stop] |

## Invariants

### Linear conversation history

1. `BEGIN IMMEDIATE` protects read, revision comparison and write. Stale mutations yield `CHAT_CONFLICT` (409). A second generation or a non-draft update during a run yields `CHAT_BUSY` (409). Draft text can still change. [chat_store.py:ChatStore.mutate] [chat_service.py:ChatService._idle] [chat_service.py:ChatService.update]
2. Send consumes draft images and the submitted text. Edit retains the edited user message and truncates everything after it. Retry removes the selected assistant message and all later messages. Model resolution happens before commit. Explicit selection wins, then the vision default for user history containing images, then the text default. [chat_service.py:ChatService.begin] [chat_service.py:ChatService._model]
3. The transaction appends a `waiting` assistant. The queue opens with `conversation`, then emits `delta` for `reasoning` or `text` and optional `usage`. The route writes a heartbeat after five quiet seconds. Progress saves on events at least 0.25 s apart update only the active message. Finalization advances the revision and emits `done` with the conversation. [chat_routes.py:generate] [chat_service.py:ChatService._generate] [chat_store.py:ChatStore.progress]
4. A finish signal allows `complete`. A premature stream end yields `error` with `LLM_INCOMPLETE_STREAM`. Stop or disconnect interrupts the active run. Startup converts stranded `waiting`, `reasoning` or `streaming` messages to `interrupted`. Replay skips failed and empty assistant answers. [chat_service.py:ChatService._generate] [chat_service.py:ChatService.stop] [chat_routes.py:generate] [chat_store.py:ChatStore.__init__]
5. Only `complete` or `interrupted` assistant messages can toggle a checkpoint. Restore retains the marked message and drops the suffix. Restore, model/system/effort changes and deletion discard continuation. Only a new send with matching provider type, previous answer ID and model reference can reuse a resumable session. [chat_service.py:ChatService.update] [chat_service.py:ChatService.delete] [chat_service.py:ChatService.begin]

### Dictionary, translation and editing

- Dictionary import accepts SQLite or CSV (UTF-8 with optional BOM, then GB18030). It lowercases tags, unescapes brackets, replaces underscores and collapses spaces. A higher post count or a translation filling an empty value wins on collision. Search supplements prefix hits with FTS5 and substring matches as needed, then orders by post count with a 1–50 limit. [dict_service.py:DictionaryService.sync_from_url] [dict_service.py:normalize_tag_key] [dict_service.py:parse_ffdkj_csv] [dict_service.py:DictionaryService.search]
- Both tag kinds try the dictionary first. Sentences and misses use a SHA-256 key over provider identity, target language and trimmed text. The service deduplicates uncached texts before external translation, then distributes results to all segment IDs. Partial success can contain `external_error` alongside local hits. [translation_service.py:segment_content_hash] [translation_service.py:TranslationService.translate_batch]
- Bing sends an array. Alibaba and Youdao send individual requests, with Youdao taking the first 1,000 characters. Third-party and LLM responses must contain a matching-length `translations` array. [translation_service.py:TranslationService._translate_via_external] [translation_service.py:TranslationService._translate_youdao]
- `full_polish` and `cn_to_prompt` map to `local_rewrite`. `image_reverse_infer` requires an image, with temporary content preferred over an asset hash. A system override wins over configuration and built-in defaults. `{prompt}` is replaced with full text, with a distinct selection supplied separately. [storage.py:LEGACY_PRESET_ALIASES] [llm_service.py:LLMService.run]

## Side Effects

Storage uses `VPE_DATA_DIR` directly, otherwise the ComfyUI user directory plus `visual_prompt_editor/`, then `.comfyui_visual_prompt_editor` under the home directory. [storage.py:resolve_user_data_dir]

| Store | Write and retention rules |
|---|---|
| `config.json`, `secrets.json` | Recursive merge for dictionaries. Key changes use a separate plaintext file. Public responses mask saved credentials. Same-directory temp files, fsync and replacement give per-file atomicity only. [storage.py:ConfigStore.update] [storage.py:ConfigStore.get_public_config] [storage.py:atomic_write_bytes] |
| `node_previews.json` | Keyed by trimmed node ID. Examines the first 16 entries, removes empty items, clamps the index and mirrors the active fields. Also accepts a single preview. [storage.py:NodePreviewStore.set] |
| `assets/`, `assets/thumbs/`, `url_cache_index.json` | PNG/JPEG/WebP/GIF signatures, 50 MiB cap. SHA-256 names and URL hash mapping. Saving evicts older direct files by mtime, protecting the new hash. Thumbnails sit outside that budget. [asset_service.py:AssetService.save_bytes] [asset_service.py:AssetService.evict_lru_if_needed] [asset_service.py:AssetService.cache_remote_url] |
| `dict.db` | Build `meta`, `tags` and `tags_fts` in a temporary database. Replace after commit, then invalidate the gzip key cache. [dict_service.py:DictionaryService._init_schema] [dict_service.py:DictionaryService.build_from_entries] |
| `translation_cache.db` | `translation_cache` stores hash, provider key, translation and update time. [translation_service.py:TranslationService._init_cache_db] |
| `favorites.sqlite`, `favorites_images/` | `favorites.id` hashes trimmed content with LF line endings. Duplicates return `created=false`. Editing content can change the ID or fail with 409. Images use UUIDs, a 15 MiB cap and reference-based cleanup. [favorites_service.py:compute_favorite_id] [favorites_service.py:FavoritesService.update_favorite] [favorites_service.py:FavoritesService.add_preview_image] [favorites_service.py:FavoritesService._cleanup_orphan_images] |
| `chat.sqlite` | WAL, `conversations` JSON body and summary columns, `chat_images` BLOBs with cascading delete. Up to eight PNG/JPEG/WebP images per draft, each ≤10 MiB and ≤40 megapixels. Cleanup checks both draft and retained messages. [chat_store.py:ChatStore.__init__] [chat_store.py:ChatStore.add_image] [chat_store.py:ChatStore.mutate] |

Remote image and dictionary downloads validate the initial URL and the final response URL after automatic redirects. They use 15 s and 60 s timeouts respectively. Dictionary downloads are capped at 150 MiB. File resolution restricts names and checks the resolved base directory. [security.py:validate_remote_url] [security.py:safe_resolve_under] [asset_service.py:AssetService.cache_remote_url] [dict_service.py:DictionaryService.sync_from_url]

## Verification

Run `pytest` from the root. Check stale revisions across two clients, restore with orphan images, a failed dictionary refresh, partial translation and a missing original. [../pyproject.toml:tool.pytest.ini_options]

**Known implementation mismatch.** The favorite upload JSON branch unpacks `decode_data_uri_bytes` into two values, but the decoder returns one bytes object. Use the multipart `file` path for a working example. This finding comes from source inspection. [routes.py:handle_favorites_image_upload] [asset_service.py:decode_data_uri_bytes]
