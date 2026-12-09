## README.md

- `README.md:122` says `dict.db` holds the incremental translation cache, but `backend/translation_service.py:45` stores that cache in a separate `translation_cache.db`. Update the storage description.
- `README.md:118-123` says it lists all persistent runtime files but omits `favorites.sqlite`, `favorites_images/`, `node_previews.json`, and `translation_cache.db` (`backend/favorites_service.py:89-90`, `backend/storage.py:299`, `backend/translation_service.py:45`). Include them or narrow the claim.

## README.cn.md

- `README.cn.md:122` 将增量翻译缓存归于 `dict.db`，实际缓存位于独立的 `translation_cache.db`（`backend/translation_service.py:45`）。需更正存储说明。
- `README.cn.md:118-123` 声称列出全部运行期持久化数据，却遗漏 `favorites.sqlite`、`favorites_images/`、`node_previews.json` 和 `translation_cache.db`（`backend/favorites_service.py:89-90`、`backend/storage.py:299`、`backend/translation_service.py:45`）。需补全或收窄表述。

## concepts_brief.md

- `docs/designs/concepts_brief.md:46` 规定远程图片最多 10 MB；`backend/asset_service.py:18,263` 使用统一的 50 MB 上限，远程下载也接受至 50 MB。应恢复远程专用的 10 MB 上限，或更新设计并说明放宽后的资源风险。

## context_handoff.md

No drift detected.

## favorites_design.md

- `docs/designs/favorites_design.md:129-134` 规定 `/` 补全支持以空格分隔的多关键词；排序函数确实拆分空格（`web_src/src/utils/favoritesSort.ts:106`），但编辑器触发正则 `web_src/src/editor/cmEditor.ts:2023` 在第一个空格处终止查询，因此用户无法在编辑器中输入多关键词。需调整查询边界与替换范围。
- `docs/designs/favorites_design.md:80` 规定收藏图片上传可接受 multipart 或 URL；`backend/routes.py:318-337` 只处理 multipart 文件或 JSON `data_uri`，没有 URL 获取路径。需实现安全的 URL 导入，或从设计中移除该承诺。
- `docs/designs/favorites_design.md:63-66` 规定两个置顶数量范围为 0–20；`web_src/src/components/editor/SettingsDrawer.vue:522-524` 只限制下界，`web_src/src/utils/favoritesSort.ts:56-57` 也未限制上界。设置较大值会绕过设计上限；需在保存和使用处统一限制为 20。

## multi_image_design.md

- `docs/designs/multi_image_design.md:132-141` 规定 AI 请求可传 `asset_hashes`，并在多图时提供“当前图 / 全部 / 临时图”选择；`web_src/src/ai/copilot.ts:55` 仅提交单个 `asset_hash`，`backend/llm_service.py:113-137` 也只处理单图，`AiCommandDock.vue` 无多图来源选择。多图综合反推尚未实现。
- `docs/designs/multi_image_design.md:83` 规定画廊灯箱顶部有“复制原图”和“打开原链接”操作；`web_src/src/components/common/ImageLightbox.vue:67-156` 仅提供切图、缩略图导航与关闭。需补齐操作，或修订设计。

## visual_prompt_editor.md

- `docs/designs/visual_prompt_editor.md:196,347-348` 将本地与远程图片上限设为 10 MB；`backend/asset_service.py:18,131,263` 实际统一允许至 50 MB。需明确本地与远程各自的上限并使设计和代码一致。
- `docs/designs/visual_prompt_editor.md:168,426` 规定扩缩选区快捷键可在设置中自定义；`backend/storage.py:47-48` 和 `web_src/src/types.ts:219-220` 有配置字段，但 `web_src/src/editor/cmEditor.ts:871-881` 固定绑定 `Alt+ArrowUp/Down`，设置界面也没有对应控件。需接入配置并动态绑定，或删去可配置承诺。
- `docs/designs/visual_prompt_editor.md:146-157,269` 仍将元数据契约写为 `schema_version: 1`；当前 `web_src/src/host/adapter.ts:70-89` 写入版本 2，且 `docs/designs/multi_image_design.md:9-42` 已定义 v2 迁移。需将主设计更新为 v2 并链接多图设计，避免新开发继续按单图契约实现。

## direction-approved.md

No drift detected.
