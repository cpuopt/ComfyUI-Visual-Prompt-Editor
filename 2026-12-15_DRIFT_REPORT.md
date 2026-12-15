## docs/designs/ai_chat_implementation.md · backend/DESIGN.md · backend/DESIGN.zh.md

*   **[High] Unexplained deviation**: 含图片的对话不会自动切换视觉模型
    *   Design: `docs/designs/ai_chat_implementation.md:9`、`backend/DESIGN.md:40`、`backend/DESIGN.zh.md:40` 文档承诺按历史图片选择视觉或文本默认模型。
    *   Code: web_src/src/ai/chat.ts:10-22,156-158 优先沿用会话、最近选择或历史引用，空值阻止发送。backend/chat_service.py:102-110,128-130 只查选定引用或历史引用，backend/providers/__init__.py:19-23 拒绝空引用。
    *   Priority: 新会话可能无法发送，已有会话可能把图片交给纯文本模型。
    *   Proposed action: Design correction

## docs/designs/ai_chat_implementation.md

*   **[High] Intentional deviation**: 占位符会触发编辑器内容读取
    *   Design: `docs/designs/ai_chat_implementation.md:14` 对话不读取当前提示词。
    *   Code: web_src/src/components/editor/ChatPanel.vue:86-90 检测用户或系统模板，web_src/src/ai/promptContext.ts:4-9 同时返回全文和标签，backend/chat_service.py:115-137,145-148 展开模板并保存用户消息快照。仅用 {tags} 时全文仍到插件后端，模型接收展开结果。
    *   Record: backend/chat_service.py:131 明确要求保存实际发送的快照，tests/test_chat.py:156-160 覆盖系统模板。
    *   Priority: 依赖隔离承诺的用户可能把编辑器内容带入请求和历史。
    *   Proposed action: Design correction

## README.md · README.cn.md · docs/designs/concepts_brief.md · docs/designs/visual_prompt_editor.md

*   **[High] Intentional deviation**: 切换参考图会改变节点执行输入，README 也缺少图像端口
    *   Design: `README.md:23,116,157-162`、`README.cn.md:23,116,157-162`、`docs/designs/concepts_brief.md:10,48`、`docs/designs/visual_prompt_editor.md:137,324` 旧设计隔离预览与执行，README 保证换图不影响缓存，端口表只列文本输出。
    *   Code: web_src/src/host/adapter.ts:331-336,553 序列化活动哈希，backend/nodes.py:139-155 接收 preview_hash 并返回 text、image。不同哈希会改变输入，不能承诺缓存始终命中。
    *   Record: 74f21fa 引入预览图输出，DESIGN.md:35,66-68 记录新契约。
    *   Priority: 按旧契约接线会遗漏第二个输出，并错误假定换图不影响执行。
    *   Proposed action: Design correction

## docs/designs/visual_prompt_editor.md

*   **[High] Intentional deviation**: 保留失效哈希时不会自动重取原图
    *   Design: `docs/designs/visual_prompt_editor.md:157` 有来源时默认只存 URL，本地缓存未命中后再拉取。
    *   Code: web_src/src/host/adapter.ts:125-137 同时保留 URL 和哈希，web_src/src/host/adapter.ts:528-546 仅在没有哈希时自动下载。backend/nodes.py:95-97 找不到原图时要求重新上传。
    *   Record: web_src/src/host/adapter.ts:528 限定自动缓存场景，DESIGN.md:66-68 规定原图缺失时阻断。
    *   Priority: 迁移工作流后即使仍有 URL，也可能无法获得 IMAGE 输出。
    *   Proposed action: Design correction

## docs/designs/visual_prompt_editor.md · backend/DESIGN.md · backend/DESIGN.zh.md · web_src/src/components/editor/DESIGN.md · web_src/src/components/editor/DESIGN.zh.md · web_src/src/api/DESIGN.md · web_src/src/api/DESIGN.zh.md

*   **[High] Unexplained deviation**: 预设执行需要有效模型引用，旧请求示例缺参
    *   Design: `docs/designs/visual_prompt_editor.md:194,375`、`backend/DESIGN.md:23,50`、`backend/DESIGN.zh.md:23,50`、`web_src/src/components/editor/DESIGN.md:19`、`web_src/src/components/editor/DESIGN.zh.md:19`、`web_src/src/api/DESIGN.md:12`、`web_src/src/api/DESIGN.zh.md:12` 旧接口传 image_ref 并从配置选模型，现行接口说明遗漏必选模型。
    *   Code: web_src/src/api/client.ts:127-134 仍将 model 标为可选，web_src/src/components/editor/EditorModal.vue:854-855,894 先校验并传值。backend/llm_service.py:43-66 读取 asset_hash 或 temp_image_base64，按 model 查目录，backend/providers/__init__.py:19-23 无匹配返回 400。
    *   Priority: 照示例调用会得到 IMAGE_REQUIRED 或 LLM_NOT_CONFIGURED。
    *   Proposed action: Design correction

## docs/designs/favorites_design.md

*   **[High] Intentional deviation**: 收藏接口的前缀与成功响应层级不符
    *   Design: `docs/designs/favorites_design.md:75-82` 表格使用 /vpe/favorites 并在顶层返回 items、item 等字段。
    *   Code: backend/routes.py:23,305-317,331-341,403-410 注册 /api/v1/vpe/favorites，业务字段放在 data 下。
    *   Record: backend/DESIGN.md:15,27-29 统一了路径和响应格式。
    *   Priority: 直接按表格实现客户端会请求错误路径或读到空值。
    *   Proposed action: Design correction

## docs/designs/favorites_design.md

*   **[High] Missing implementation**: 收藏图片上传未实现 URL 输入
    *   Design: `docs/designs/favorites_design.md:80` 接口允许 multipart 或 URL。
    *   Code: backend/routes.py:346-362 只读取 multipart 的 file 或 JSON 的 data_uri，未读取 URL。此外 JSON 分支把 backend/asset_service.py:440 返回的 bytes 解包为两项。
    *   Priority: URL 调用无法上传，普通图片的 JSON 分支也不能作为替代。
    *   Proposed action: Code change

## docs/designs/multi_image_design.md

*   **[High] Missing implementation**: 第 5 阶段的全部参考图反推尚未实现
    *   Design: `docs/designs/multi_image_design.md:133-141,153` 预设支持 asset_hashes、数量限制和全部图片选项。
    *   Code: web_src/src/ai/copilot.ts:48,65 和 backend/llm_service.py:43-56,91-94 只处理一个节点哈希或临时图。检索 backend 与 web_src/src 未发现 asset_hashes。
    *   Priority: 按批量字段发起反推时没有有效单图就会触发 IMAGE_REQUIRED。
    *   Proposed action: Code change

## DESIGN.md · DESIGN.zh.md · docs/designs/visual_prompt_editor.md

*   **[Medium] Intentional deviation**: 普通行尾逗号保留
    *   Design: `DESIGN.md:42`、`DESIGN.zh.md:42`、`docs/designs/visual_prompt_editor.md:321` 示例要求得到 blue, clouds，旧设计要求清理行尾逗号。
    *   Code: backend/nodes.py:19-29 仅在原行以禁用块结束时清理尾逗号。直接执行示例得到“blue, clouds,”。
    *   Record: backend/nodes.py:19-20 说明处理意图，tests/test_nodes.py:27-32 固定保留行为。
    *   Priority: 按示例编写的输出断言会失败。
    *   Proposed action: Design correction

## README.md · README.cn.md

*   **[Medium] Unexplained deviation**: 存储清单遗漏独立数据库和浏览器数据
    *   Design: `README.md:183-188`、`README.cn.md:183-188` README 把翻译缓存归入 dict.db，并称持久数据统一存于用户目录。
    *   Code: backend/translation_service.py:46 使用 translation_cache.db，backend/chat_store.py:28 使用 chat.sqlite，backend/favorites_service.py:85-89 使用 favorites.sqlite 与 favorites_images/，backend/storage.py:309 使用 node_previews.json，web_src/src/ai/nodeSession.ts:34-40 在浏览器保存差异和译文。
    *   Priority: 照清单备份或清理会遗漏对话、附件、收藏和本地文本。
    *   Proposed action: Design correction

## README.md · README.cn.md

*   **[Medium] Intentional deviation**: 外观设置自动保存
    *   Design: `README.md:89`、`README.cn.md:89` 要求点击保存设置才会保留颜色。
    *   Code: web_src/src/components/editor/SettingsDrawer.vue:508-559 在修改后延迟 350 ms 保存，关闭和卸载也触发提交。
    *   Record: web_src/src/components/editor/DESIGN.md:26 明确记录自动保存。
    *   Priority: 用户可能误以为关闭就能放弃试调的颜色。
    *   Proposed action: Design correction

## DESIGN.md · DESIGN.zh.md · web_src/src/ai/DESIGN.md · web_src/src/ai/DESIGN.zh.md · web_src/src/host/DESIGN.md · web_src/src/host/DESIGN.zh.md · web_src/src/modal/DESIGN.md · web_src/src/modal/DESIGN.zh.md · web_src/src/components/editor/DESIGN.md · web_src/src/components/editor/DESIGN.zh.md

*   **[Medium] Intentional deviation**: 节点会话跨弹窗保留预设请求及差异
    *   Design: `DESIGN.md:99`、`DESIGN.zh.md:99`、`web_src/src/ai/DESIGN.md:7,23`、`web_src/src/ai/DESIGN.zh.md:7,23`、`web_src/src/host/DESIGN.md:7,12`、`web_src/src/host/DESIGN.zh.md:7,12`、`web_src/src/modal/DESIGN.md:11`、`web_src/src/modal/DESIGN.zh.md:11`、`web_src/src/components/editor/DESIGN.md:11,29`、`web_src/src/components/editor/DESIGN.zh.md:11,29` 系统仅提到浏览器布局偏好，编辑器说明卸载会取消助手，其他接口未列节点会话传递。
    *   Code: web_src/src/host/adapter.ts:407-419 按图和节点创建会话，web_src/src/modal/modalHost.ts:13,61 传入，web_src/src/ai/nodeSession.ts:7-40 保存模型、差异、译文，web_src/src/components/editor/EditorModal.vue:1327-1341 卸载时只取消翻译请求。
    *   Record: web_src/src/ai/nodeSession.ts:6,42-45 明确区分宿主会话和仅限当前页面的请求句柄。
    *   Priority: 关闭窗口后模型工作仍可继续，差异内容也可在重新打开时恢复。
    *   Proposed action: Design correction

## backend/DESIGN.md · backend/DESIGN.zh.md · web_src/src/ai/DESIGN.md · web_src/src/ai/DESIGN.zh.md · docs/designs/visual_prompt_editor.md · docs/designs/concepts_brief.md

*   **[Medium] Intentional deviation**: 旧的四预设及系统提示词回退规则已变化
    *   Design: `backend/DESIGN.md:50`、`backend/DESIGN.zh.md:50`、`web_src/src/ai/DESIGN.md:12`、`web_src/src/ai/DESIGN.zh.md:12`、`docs/designs/visual_prompt_editor.md:194,374`、`docs/designs/concepts_brief.md:99-100` 早期设计列四个内置动作，后端指南描述覆盖值、配置、内置值的优先级，未说明标签模板。
    *   Code: backend/storage.py:19-25,217-220 把两个旧动作映射到 local_rewrite 并移除旧模板键。backend/llm_service.py:67-89,98-101 仅在覆盖值非空时加入系统消息。backend/prompt_template.py:4-18 单次展开 {prompt}、{prompts}、{tag}、{tags}。
    *   Record: backend/storage.py:19-25 明列兼容映射与废弃键，backend/llm_service.py:77 明确限制标签模板。
    *   Priority: 依赖默认指令或旧动作语义会改变发给模型的内容。
    *   Proposed action: Design correction

## backend/DESIGN.md · backend/DESIGN.zh.md · DESIGN.md · DESIGN.zh.md · web_src/src/api/DESIGN.md · web_src/src/api/DESIGN.zh.md · web_src/src/components/editor/DESIGN.md · web_src/src/components/editor/DESIGN.zh.md

*   **[Medium] Unexplained deviation**: 文档缺少标签说明查询、外部刷新和缓存迁移
    *   Design: `backend/DESIGN.md:20-21,61`、`backend/DESIGN.zh.md:20-21,61`、`DESIGN.md:100`、`DESIGN.zh.md:100`、`web_src/src/api/DESIGN.md:11`、`web_src/src/api/DESIGN.zh.md:11`、`web_src/src/components/editor/DESIGN.md:12`、`web_src/src/components/editor/DESIGN.zh.md:12` 词典接口只列同步、键和搜索，未列标签详情的网络与存储行为。
    *   Code: backend/routes.py:390-391 注册 GET 和 POST /dict/description。web_src/src/components/editor/LeftRail.vue:90-117,531 区分本地读取和主动刷新，backend/dict_service.py:163-180,210-225,278-286 请求 Danbooru Wiki，重建时按原始标签保留 tag_details。
    *   Priority: 维护者可能漏掉外部请求，重建词典时也可能丢失详情。
    *   Proposed action: Design correction

## backend/DESIGN.md · backend/DESIGN.zh.md · web_src/src/api/DESIGN.md · web_src/src/api/DESIGN.zh.md · web_src/src/components/DESIGN.md · web_src/src/components/DESIGN.zh.md · web_src/src/components/editor/DESIGN.md · web_src/src/components/editor/DESIGN.zh.md · web_src/src/components/node/DESIGN.md · web_src/src/components/node/DESIGN.zh.md · DESIGN.md · DESIGN.zh.md

*   **[Medium] Unexplained deviation**: 架构与接口说明未覆盖本地 Tagger
    *   Design: `backend/DESIGN.md:23-25`、`backend/DESIGN.zh.md:23-25`、`web_src/src/api/DESIGN.md:12`、`web_src/src/api/DESIGN.zh.md:12`、`web_src/src/components/DESIGN.md:11-12`、`web_src/src/components/DESIGN.zh.md:11-12`、`web_src/src/components/editor/DESIGN.md:12,19`、`web_src/src/components/editor/DESIGN.zh.md:12,19`、`web_src/src/components/node/DESIGN.md:11-12`、`web_src/src/components/node/DESIGN.zh.md:11-12`、`DESIGN.md:100`、`DESIGN.zh.md:100` README 已列功能，模块指南未列节点事件、推理接口、模型生命周期和差异预览。
    *   Code: web_src/src/components/node/NodeCard.vue:54,485 发送 run-tagger，web_src/src/api/client.ts:117-124 调用 POST /tagger/run，backend/routes.py:396 注册。backend/tagger_service.py:61-68,119-136 加载 CPU 模型并定时释放。web_src/src/components/editor/EditorModal.vue:819-834 校验图片后默认追加。
    *   Priority: 仅按模块说明维护服务或客户端会漏掉独立于 LLM 的推理路径。
    *   Proposed action: Design correction

## docs/designs/ai_chat_implementation.md

*   **[Medium] Intentional deviation**: 250 ms 是写入间隔下限
    *   Design: `docs/designs/ai_chat_implementation.md:35` 生成期间至少每 250 ms 保存一次。
    *   Code: backend/chat_service.py:263-264,285 仅处理事件时判断距上次保存是否达到 0.25 秒，结束时另行提交。
    *   Record: backend/DESIGN.md:41 记载事件驱动的保存条件。
    *   Priority: 流停顿时未落盘内容的时间跨度可能超过 250 ms。
    *   Proposed action: Design correction

## docs/designs/ai_chat_implementation.md

*   **[Medium] Intentional deviation**: 停止生成不校验 revision
    *   Design: `docs/designs/ai_chat_implementation.md:37` 所有变更都带版本并在同一事务中校验。
    *   Code: backend/chat_routes.py:42-43 仅按会话 ID 调用 stop。
    *   Record: backend/DESIGN.md:33 单独规定按会话 ID 停止。
    *   Priority: 旧窗口也能停止同一会话当前正在进行的生成。
    *   Proposed action: Design correction

## docs/designs/concepts_brief.md · docs/designs/visual_prompt_editor.md

*   **[Medium] Intentional deviation**: 图片下载预算已扩大
    *   Design: `docs/designs/concepts_brief.md:46`、`docs/designs/visual_prompt_editor.md:196,347-348` 限制为 5 秒和 10 MB。
    *   Code: backend/asset_service.py:18-19,131-134,233,263-266 实际为 15 秒、50 MiB。
    *   Record: backend/asset_service.py:18 记录大尺寸剪贴板 PNG 的需求，backend/DESIGN.md:60,66 记录新上限。
    *   Priority: 按旧值设置客户端超时或容量测试会提前失败。
    *   Proposed action: Design correction

## backend/DESIGN.md · backend/DESIGN.zh.md · backend/providers/DESIGN.md · backend/providers/DESIGN.zh.md

*   **[Medium] Unexplained deviation**: 含占位符的系统模板禁止续接
    *   Design: `backend/DESIGN.md:43`、`backend/DESIGN.zh.md:43`、`backend/providers/DESIGN.md:17-18`、`backend/providers/DESIGN.zh.md:17-18` 续接规则列出供应商能力、上轮消息和模型条件，遗漏模板限制。
    *   Code: backend/chat_service.py:175-182 额外要求系统模板不能匹配 PLACEHOLDER。
    *   Priority: 即便标识全部相符，客户端仍可能重新发送历史。
    *   Proposed action: Design correction

## docs/designs/multi_image_design.md

*   **[Medium] Intentional deviation**: 旧单图记录由前端转换
    *   Design: `docs/designs/multi_image_design.md:40` 要求 NodePreviewStore 读取时自动补出 items 和 active_index。
    *   Code: backend/storage.py:322-326,368-373 直接读取旧格式，web_src/src/host/adapter.ts:495-504 在前端兼容。
    *   Record: web_src/src/api/DESIGN.md:13 明确允许两种返回结构。
    *   Priority: 只读取 items 的调用方会漏掉现有单图。
    *   Proposed action: Design correction

## docs/designs/multi_image_design.md

*   **[Medium] Unexplained deviation**: 一次粘贴仅处理第一张图片
    *   Design: `docs/designs/multi_image_design.md:117` 剪贴板内多张图应一次追加。
    *   Code: web_src/src/host/adapter.ts:634-644 与 web_src/src/components/editor/EditorModal.vue:1053-1062 在首个文件上传后立即返回。
    *   Priority: 批量粘贴会遗漏其余图片。
    *   Proposed action: Code change

## docs/designs/multi_image_design.md

*   **[Medium] Missing implementation**: 画廊没有复制原图和打开来源的入口
    *   Design: `docs/designs/multi_image_design.md:83` 要求在灯箱顶部提供两个动作。
    *   Code: web_src/src/components/common/ImageLightbox.vue:97-156 仅有关闭、切换和缩略图导航，检索该组件未发现 source_url、clipboard 或 window.open。
    *   Priority: 用户在放大查看时无法执行规定操作。
    *   Proposed action: Code change

## docs/designs/visual_prompt_editor.md

*   **[Medium] Unexplained deviation**: 扩缩选区快捷键无法在设置中改绑
    *   Design: `docs/designs/visual_prompt_editor.md:168` 设置应允许自定义扩缩键。
    *   Code: backend/storage.py:34-35 和 web_src/src/types.ts:248-249 有配置字段，但 web_src/src/editor/cmEditor.ts:877-884 固定绑定 Alt 加上下键。检索前端 expand_shortcut、shrink_shortcut 只命中类型和宿主初值。
    *   Priority: 发生键位冲突时更改配置也无效。
    *   Proposed action: Code change

## web_src/src/components/node/DESIGN.md · web_src/src/components/node/DESIGN.zh.md · docs/designs/multi_image_design.md

*   **[Medium] Unexplained deviation**: 节点横排由 CSS 容器条件控制
    *   Design: `web_src/src/components/node/DESIGN.md:22,26`、`web_src/src/components/node/DESIGN.zh.md:22,26`、`docs/designs/multi_image_design.md:58` 依据图片比例和 ResizeObserver 切换，阈值相差 24 px。
    *   Code: web_src/src/components/node/NodeCard.vue:782-804 使用容器宽度至少 360px 且宽高比至少 8/5 的条件。组件不存在 evaluateLayoutOrientation、imageAspect 或 ResizeObserver。
    *   Priority: 按旧阈值编写的尺寸测试无法预测横排切换。
    *   Proposed action: Design correction

## docs/designs/favorites_design.md

*   **[Medium] Unexplained deviation**: 收藏缓存属于各编辑器实例
    *   Design: `docs/designs/favorites_design.md:84` 宿主适配器负责列表和规范化内容映射。
    *   Code: web_src/src/components/editor/EditorModal.vue:143-148,159-163,1254 在挂载时加载实例列表并构建 Map，host/adapter.ts 无收藏缓存。
    *   Priority: 多窗口调用方不能假定另一窗口的收藏编辑会立即同步。
    *   Proposed action: Design correction

## docs/designs/favorites_design.md

*   **[Medium] Unexplained deviation**: 收藏匹配得分随命中位置改变
    *   Design: `docs/designs/favorites_design.md:132-134` 别名和正文子串分别固定为 65 和 50 分。
    *   Code: web_src/src/utils/favoritesSort.ts:19-32 对两种子串按位置最多扣 10 分，web_src/src/utils/favoritesSort.ts:110-121 对全部匹配词求均值。
    *   Priority: 同样的使用次数下，候选顺序可能与设计用例不同。
    *   Proposed action: Design correction

## docs/designs/multi_image_design.md

*   **[Low] Intentional deviation**: 单图删除需要确认
    *   Design: `docs/designs/multi_image_design.md:121` 规定移除当前图片不弹窗。
    *   Code: web_src/src/components/node/NodeCard.vue:72-76,752 和 web_src/src/components/editor/LeftRail.vue:209-213,482 确认后才发移除事件。
    *   Record: web_src/src/components/node/DESIGN.md:16,26 明确要求取消时不删除。
    *   Priority: 操作说明少了一步。
    *   Proposed action: Design correction

## docs/designs/visual_prompt_editor.md

*   **[Low] Intentional deviation**: 扩展注册键记载不一致
    *   Design: `docs/designs/visual_prompt_editor.md:141` 架构段使用 visual_prompt_editor。
    *   Code: __init__.py:12-15 使用 ComfyUI-Visual-Prompt-Editor。
    *   Record: docs/designs/visual_prompt_editor.md:290 实施段指定当前键。
    *   Priority: 按旧键查表会找不到扩展目录。
    *   Proposed action: Design correction

## docs/designs/visual_prompt_editor.md · docs/designs/concepts_brief.md

*   **[Low] Intentional deviation**: 补全由自有组件实现
    *   Design: `docs/designs/visual_prompt_editor.md:170,427`、`docs/designs/concepts_brief.md:27` 设计选择 @codemirror/autocomplete。
    *   Code: web_src/package.json:13 声明依赖，web_src/src 下无对应导入。web_src/src/editor/cmEditor.ts:2084-2197 自行调度搜索并维护候选状态。
    *   Record: web_src/src/components/editor/DESIGN.md:12 与 web_src/src/editor/DESIGN.md:25 记录实际组件和调度方式。
    *   Priority: 调试补全时会找错扩展入口。
    *   Proposed action: Design correction

## docs/designs/concepts_brief.md · docs/designs/visual_prompt_editor.md

*   **[Low] Intentional deviation**: 激活范围采用内联标记
    *   Design: `docs/designs/concepts_brief.md:114`、`docs/designs/visual_prompt_editor.md:167` 跨行范围由 ViewPlugin 绘制外接矩形。
    *   Code: web_src/src/editor/cmEditor.ts:323-326,373-375 限制跨换行范围并使用 vpe-cm-active-inline，web_src/src/styles.css:369 定义样式。
    *   Record: web_src/src/editor/cmEditor.ts:323-326 说明避免边框越过真实换行的原因。
    *   Priority: 改外接矩形插件不能改变当前边框。
    *   Proposed action: Design correction

## docs/designs/visual_prompt_editor.md

*   **[Low] Intentional deviation**: lint 脚本没有调用 ESLint
    *   Design: `docs/designs/visual_prompt_editor.md:385,490` 实施清单列出 eslint 作为开发依赖。
    *   Code: web_src/package.json:10 运行 vue-tsc --noEmit，依赖表未声明 eslint。
    *   Record: web_src/DESIGN.md:12 明确两个脚本使用相同命令。
    *   Priority: 运行 lint 只得到类型诊断。
    *   Proposed action: Design correction

## docs/designs/favorites_design.md

*   **[Low] Intentional deviation**: 收藏管理组件有两个名称
    *   Design: `docs/designs/favorites_design.md:107` 交互章节指向 FavoritesManagerDrawer.vue。
    *   Code: 组件位于 web_src/src/components/editor/FavoritesManager.vue:207，项目中没有 FavoritesManagerDrawer.vue。
    *   Record: docs/designs/favorites_design.md:156 文件清单使用实际名称。
    *   Priority: 按交互章节的文件名无法定位组件。
    *   Proposed action: Design correction

## web_src/DESIGN.md · web_src/DESIGN.zh.md

No drift detected.

## web_src/src/DESIGN.md · web_src/src/DESIGN.zh.md

No drift detected.

## web_src/src/components/ai-elements/DESIGN.md · web_src/src/components/ai-elements/DESIGN.zh.md

No drift detected.

## web_src/src/components/common/DESIGN.md · web_src/src/components/common/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/DESIGN.md · web_src/src/components/ui/DESIGN.zh.md

No drift detected.

## web_src/src/editor/DESIGN.md · web_src/src/editor/DESIGN.zh.md

No drift detected.

## web_src/src/parser/DESIGN.md · web_src/src/parser/DESIGN.zh.md

No drift detected.

## web_src/src/translation/DESIGN.md · web_src/src/translation/DESIGN.zh.md

No drift detected.

## web_src/src/utils/DESIGN.md · web_src/src/utils/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/attachment/DESIGN.md · web_src/src/components/ui/attachment/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/badge/DESIGN.md · web_src/src/components/ui/badge/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/bubble/DESIGN.md · web_src/src/components/ui/bubble/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/button/DESIGN.md · web_src/src/components/ui/button/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/card/DESIGN.md · web_src/src/components/ui/card/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/collapsible/DESIGN.md · web_src/src/components/ui/collapsible/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/context-menu/DESIGN.md · web_src/src/components/ui/context-menu/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/hover-card/DESIGN.md · web_src/src/components/ui/hover-card/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/input/DESIGN.md · web_src/src/components/ui/input/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/input-group/DESIGN.md · web_src/src/components/ui/input-group/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/marker/DESIGN.md · web_src/src/components/ui/marker/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/message/DESIGN.md · web_src/src/components/ui/message/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/message-scroller/DESIGN.md · web_src/src/components/ui/message-scroller/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/progress/DESIGN.md · web_src/src/components/ui/progress/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/resizable/DESIGN.md · web_src/src/components/ui/resizable/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/select/DESIGN.md · web_src/src/components/ui/select/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/tabs/DESIGN.md · web_src/src/components/ui/tabs/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/textarea/DESIGN.md · web_src/src/components/ui/textarea/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/tooltip/DESIGN.md · web_src/src/components/ui/tooltip/DESIGN.zh.md

No drift detected.

## web_src/src/components/ui/trace/DESIGN.md · web_src/src/components/ui/trace/DESIGN.zh.md

No drift detected.

## docs/designs/context_handoff.md

No drift detected.
