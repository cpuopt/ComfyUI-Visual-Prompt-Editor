# 节点执行与后端服务

[English](./DESIGN.md) · [VPE](../DESIGN.zh.md)

## 概述

后端有两个入口。工作流执行同步调用 `VisualPromptEditorNode.execute`。交互请求经过 PromptServer。服务器就绪后，`register_routes` 创建共享的 `ServiceContainer` 并绑定处理函数，后续调用通过 `_REGISTERED` 提前返回。[nodes.py:VisualPromptEditorNode.execute] [routes.py:register_routes] [routes.py:ServiceContainer]

## 接口

节点必填项为 `self_text`、`separator`，可选项为 `text`、`preview_hash`，依次返回 `text: STRING` 和 `image: IMAGE`。参见[系统示例](../DESIGN.zh.md)与[模型适配器](./providers/DESIGN.zh.md)。[nodes.py:VisualPromptEditorNode.INPUT_TYPES] [nodes.py:VisualPromptEditorNode.RETURN_TYPES]

### HTTP 接口清单

下表路径均相对 `/api/v1/vpe`。常规 JSON 成功响应含 `ok`、`request_id`、`data`。失败响应含 `ok=false`、`request_id`、`code`、`message`、`retryable`。业务异常提供 HTTP 状态，安全异常转为 400，意外异常转为 500 `INTERNAL_ERROR`。包装器记录操作名、请求 ID 与耗时。[routes.py:API_PREFIX] [routes.py:wrap_handler] [routes.py:_error_response]

| 方法与路径 | 输入与结果 |
|---|---|
| `GET /config` · `POST /config` | 读取公开配置，或合并修改并刷新运行中的图片缓存预算。[routes.py:handle_post_config] |
| `POST /dict/sync` | 可用 `url` 覆盖配置源，返回 `dict_version`、`entry_count`。[routes.py:handle_dict_sync] |
| `GET /dict/keys` · `GET /dict/search` | 键表为 gzip JSON，含 `keys`、`dict_version` 及版本和请求响应头。搜索接收 `q`、`limit`（默认 20），返回 `items`。[routes.py:handle_dict_keys] [routes.py:handle_dict_search] |
| `POST /translate/batch` | `segments` 各项含 `id`、`kind`、`text`。回传 `revision_id`、按 ID 索引的 `translations` 及 `external_error`。[routes.py:handle_translate_batch] |
| `POST /llm/models` · `POST /llm/run` | 用 `provider_id` 及可选基址、密钥发现模型。即使上游使用流式输出，编辑仍一次返回 `preset_id`、上游 `model` 和 `result_text`。[routes.py:handle_llm_models] [llm_service.py:LLMService.run] |
| `POST /assets/upload` · `POST /assets/cache-url` | 上传原始字节或 JSON `image_base64`，远程缓存传 JSON `url`。返回哈希、文件名、MIME、大小、URL 及可选缩略图。[routes.py:handle_asset_upload] [routes.py:handle_asset_cache_url] |
| `GET /assets/{hash}` | 返回文件。正整数 `w` 请求缩略图。[routes.py:handle_asset_get] |
| `GET /node-preview/{node_id}` · `POST /node-preview/{node_id}` | 读取或替换 `preview`。POST 可直接提交记录或包装在同名字段下。[routes.py:handle_node_preview_post] |
| `GET /favorites` · `POST /favorites` | 按创建时间倒序列出，或用 `content`、`alias`、`note`、`preview_image_ids` 创建，返回 `item`、`created`。[routes.py:handle_favorites_create] [favorites_service.py:FavoritesService.list_favorites] |
| `PATCH /favorites/{fav_id}` · `DELETE /favorites/{fav_id}` · `POST /favorites/{fav_id}/use` | 更新、删除或增加使用次数并记录最后使用时间。[routes.py:register_routes] [favorites_service.py:FavoritesService.record_use] |
| `POST /favorites/{fav_id}/images` · `DELETE /favorites/{fav_id}/images/{image_id}` · `GET /favorites/images/{image_id}` | 使用 multipart `file` 添加、移除或按可选 `w` 读取。JSON 限制见下文。[routes.py:handle_favorites_image_upload] [routes.py:register_routes] |
| `GET /chat` · `POST /chat` · `GET /chat/{id}` | 按最近更新时间列出摘要，以版本 0 创建会话或读取完整记录。[chat_routes.py:register_chat_routes] [chat_store.py:ChatStore.create] |
| `PATCH /chat/{id}` · `DELETE /chat/{id}` | 传入 `revision`。PATCH 操作为 `draft`、`settings`、`checkpoint`、`restore`。[chat_routes.py:register_chat_routes] [chat_service.py:ChatService.update] |
| `POST /chat/{id}/images` · `GET /chat/images/{image_id}` | 上传原始字节，查询参数 `revision`，可选请求头 `X-File-Name`。读取响应标记为私有且不缓存。[chat_routes.py:upload] [chat_routes.py:image] |
| `POST /chat/{id}/generate` · `POST /chat/{id}/stop` | 携带版本号，以 `send`、`edit` 或 `retry` 生成并收取 SSE。停止按会话 ID 取消并返回快照。[chat_routes.py:generate] [chat_service.py:ChatService.begin] [chat_service.py:ChatService.stop] |

## 不变量

### 线性会话历史

1. `BEGIN IMMEDIATE` 保护读取、版本比较与写入。过期修改返回 `CHAT_CONFLICT`（409）。生成中再次生成或修改非草稿信息返回 `CHAT_BUSY`（409）。此时仍可修改草稿文字。[chat_store.py:ChatStore.mutate] [chat_service.py:ChatService._idle] [chat_service.py:ChatService.update]
2. 发送消耗草稿图片和提交的文字。编辑保留修改后的用户消息并截断后文。重试删除选中的助手消息及后文。提交前解析模型。显式选择优先，用户历史含图片时其次选择视觉默认模型，最后回退到文本默认模型。[chat_service.py:ChatService.begin] [chat_service.py:ChatService._model]
3. 事务追加 `waiting` 状态的助手消息。队列先发 `conversation`，随后用 `delta` 传输 `reasoning` 或 `text`，可另发 `usage`。静默 5 秒后路由发送心跳。事件到达且距上次保存至少 0.25 秒时只更新活动消息。收尾时递增版本，发送含会话的 `done`。[chat_routes.py:generate] [chat_service.py:ChatService._generate] [chat_store.py:ChatStore.progress]
4. 收到结束信号后可进入 `complete`。流提前结束会产生 `error` 和 `LLM_INCOMPLETE_STREAM`。停止或断开连接会中断当前生成。启动时将遗留的 `waiting`、`reasoning`、`streaming` 消息改为 `interrupted`。重放时跳过错误及空的助手回答。[chat_service.py:ChatService._generate] [chat_service.py:ChatService.stop] [chat_routes.py:generate] [chat_store.py:ChatStore.__init__]
5. 只有 `complete` 或 `interrupted` 的助手消息能切换检查点。恢复时保留标记消息并删除后文。恢复、修改模型或系统提示或推理强度、删除会话均丢弃续接状态。仅新发送且提供商类型、前一回答 ID 和模型引用一致时才可复用支持续接的会话。[chat_service.py:ChatService.update] [chat_service.py:ChatService.delete] [chat_service.py:ChatService.begin]

### 词典、翻译与编辑

- 词典支持 SQLite 和 CSV（先尝试带可选 BOM 的 UTF-8，再尝试 GB18030）。键转小写、还原括号转义、替换下划线并合并空白。冲突时若新项使用量更高或补齐空译文，则替换旧项。前缀搜索不足时依次补充 FTS5 和子串匹配，最后按使用量排序，限制 1–50 条。[dict_service.py:DictionaryService.sync_from_url] [dict_service.py:normalize_tag_key] [dict_service.py:parse_ffdkj_csv] [dict_service.py:DictionaryService.search]
- 两种标签都先查词典。句子和未命中项使用由提供商标识、目标语言、去除首尾空白的文本构成的 SHA-256 键。未缓存文本去重后送外部翻译，再分配给所有对应片段 ID。部分成功时，本地命中结果可与 `external_error` 同时返回。[translation_service.py:segment_content_hash] [translation_service.py:TranslationService.translate_batch]
- Bing 批量提交数组。阿里和有道逐条请求，有道截取前 1,000 个字符。第三方和大模型响应必须包含等长的 `translations` 数组。[translation_service.py:TranslationService._translate_via_external] [translation_service.py:TranslationService._translate_youdao]
- `full_polish` 和 `cn_to_prompt` 映射到 `local_rewrite`。`image_reverse_infer` 要求图片，临时图片优先于资源哈希。系统提示依次采用请求覆盖值、配置值、内置默认值。`{prompt}` 替换为全文，内容不同的选区单独附加。[storage.py:LEGACY_PRESET_ALIASES] [llm_service.py:LLMService.run]

## 副作用

优先直接使用 `VPE_DATA_DIR`，其次是 ComfyUI 用户目录下的 `visual_prompt_editor/`，最后使用用户主目录下的 `.comfyui_visual_prompt_editor/`。[storage.py:resolve_user_data_dir]

| 存储 | 写入与保留规则 |
|---|---|
| `config.json`、`secrets.json` | 递归合并字典，密钥单独写入明文文件，公开响应对已存密钥脱敏。同目录临时文件、fsync 与替换只保证单文件原子性。[storage.py:ConfigStore.update] [storage.py:ConfigStore.get_public_config] [storage.py:atomic_write_bytes] |
| `node_previews.json` | 以去除首尾空白的节点 ID 为键。检查前 16 项，丢弃空项、限制索引并同步当前图片字段。兼容单图。[storage.py:NodePreviewStore.set] |
| `assets/`、`assets/thumbs/`、`url_cache_index.json` | 检查 PNG/JPEG/WebP/GIF 签名，限制 50 MiB。按 SHA-256 命名并维护 URL 哈希映射。保存时按修改时间淘汰目录直属旧文件，保护新哈希。缩略图不计入该预算。[asset_service.py:AssetService.save_bytes] [asset_service.py:AssetService.evict_lru_if_needed] [asset_service.py:AssetService.cache_remote_url] |
| `dict.db` | 在临时数据库建立 `meta`、`tags`、`tags_fts`。提交后替换，再清除 gzip 键表缓存。[dict_service.py:DictionaryService._init_schema] [dict_service.py:DictionaryService.build_from_entries] |
| `translation_cache.db` | `translation_cache` 保存哈希、提供商键、译文与更新时间。[translation_service.py:TranslationService._init_cache_db] |
| `favorites.sqlite`、`favorites_images/` | `favorites.id` 取统一 LF 换行并去除首尾空白后的内容哈希。重复创建返回 `created=false`。修改内容可能改变 ID 或返回 409。图片使用 UUID，限制 15 MiB，按引用清理。[favorites_service.py:compute_favorite_id] [favorites_service.py:FavoritesService.update_favorite] [favorites_service.py:FavoritesService.add_preview_image] [favorites_service.py:FavoritesService._cleanup_orphan_images] |
| `chat.sqlite` | 使用 WAL。`conversations` 存 JSON 正文及摘要列，`chat_images` 存二进制并级联删除。每份草稿最多 8 张 PNG/JPEG/WebP，每张不超过 10 MiB、4,000 万像素。清理时同时检查草稿和保留消息。[chat_store.py:ChatStore.__init__] [chat_store.py:ChatStore.add_image] [chat_store.py:ChatStore.mutate] |

远程图片与词典下载校验初始 URL，并在自动重定向后校验最终响应 URL。两者的超时分别为 15 秒与 60 秒。词典下载限制 150 MiB。文件解析限制文件名并核对解析后的目录边界。[security.py:validate_remote_url] [security.py:safe_resolve_under] [asset_service.py:AssetService.cache_remote_url] [dict_service.py:DictionaryService.sync_from_url]

## 验证

在根目录运行 `pytest`。检查两个客户端的版本冲突、恢复产生的孤立图片、词典刷新失败、翻译部分成功与原图缺失。[../pyproject.toml:tool.pytest.ini_options]

**已知实现差异。** 收藏图片 JSON 上传分支将 `decode_data_uri_bytes` 解包为两个值，但解码函数返回单个 bytes 对象。验证正常上传时使用 multipart `file` 分支。此发现来自源码检查。[routes.py:handle_favorites_image_upload] [asset_service.py:decode_data_uri_bytes]
