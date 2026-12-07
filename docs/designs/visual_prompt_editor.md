# ComfyUI 视觉提示词与 AI 辅助编辑节点插件（Visual Prompt & AI Editor Node）

*   **Author:** cpuopt
*   **Status:** Proposed
*   **Date:** 2026-12-06

--------------------------------------------------------------------------------

## Overview

本项目在 `C:\Users\rby20\Desktop\comfyui-dev` 下新建一个独立的 ComfyUI 自定义节点插件仓库，同时兼容 ComfyUI 新版 Vue 前端（Frontend v1.x+）以及关闭 Nodes 2.0 时的 LiteGraph 回退模式。插件提供一个以“视觉参考 + 纯文本语义提示词编辑 + AI 辅助”为核心的单节点：节点表面展示手动设置的预览图、基础提示词输入框与弹窗入口按钮，并将可选上游 `text` 输入与自身编辑内容按可配置连接符拼接后输出 `text`；主要编辑、自动补全、双层原子撤销、只读增量翻译对照与多模态 LLM 辅助能力集中在弹窗内完成。

## The Problem

在 ComfyUI 中编写与迭代混合提示词（Danbooru 英文 tags 与自然语言句子混排）时，现有节点和插件存在四类核心痛点：

1. **视觉与文本割裂**：标准提示词节点仅显示纯文本，工作流中存在多个提示词片段节点时，用户无法在画布上直观对应每段提示词所指代的画面构图、风格或主体参考图。
2. **标签胶囊化破坏纯文本书写体验**：类似 `WeiLin` 等提示词插件常将提示词拆分为独立的标签胶囊（chips），适合纯 tag 拼接，但在混合编写 Danbooru tags 与自然语言长句时，会打断连续阅读、选区复制、换行组织以及中文输入法流畅度；而直接用原生 `<textarea>` 又缺失 tag 边界识别、自动补全、权重调节和临时禁用能力。
3. **翻译与 AI 改写缺少受控边界**：高频实时翻译会造成外部 API/LLM 费用失控与界面跳动；现有 AI 辅助通常直接覆盖原文或缺少基于参考图的反推与 diff 审核步骤，用户难以安全地局部改写或回退。
4. **插件功能臃肿与跨前端兼容脆弱**：现有综合型提示词工具往往捆绑 LoRA 管理、随机模板、CLIP 编码等非必需功能，且依赖脆弱的隐藏控件 hack，在 ComfyUI Vue 前端与旧版 LiteGraph 之间容易失配。

**拟议解法**：构建一个职责单一的独立节点插件，将节点表面保持精简（预览图 + 基础文本框 + 弹窗按钮 + 文本拼接输出），在弹窗中基于 CodeMirror 6 提供保持纯文本样式的统一 tag/句子编辑器、基于内容哈希的只读增量对照翻译，以及带 diff 确认的统一 LLM 辅助管线。

## Goals

*   **独立的纯文本拼接节点**：提供单个可选 `text`（`STRING`）输入与单个 `text`（`STRING`）输出，按固定顺序 `input_text + separator + self_text` 拼接，任一侧有效内容为空时自动省略连接符；连接符可在节点设置中配置并支持换行符（如 `\n`）。
*   **双前端兼容**：在 ComfyUI 新版 Vue 前端（Nodes 2.0 开启）与 LiteGraph 回退模式（Nodes 2.0 关闭）下均可正常渲染节点表面、读写序列化数据并弹出编辑器，且修改预览图等非文本元数据不触发 ComfyUI 下游执行缓存失效。
*   **便携且可控的预览图管理**：支持通过粘贴图片或填入图片链接设置节点预览图；粘贴图片与外链缓存统一落盘在 ComfyUI `user/` 插件专用目录；工作流 JSON 在存在链接时优先仅存链接，并提供默认关闭的压缩 base64 嵌入开关以兼顾离线分享与文件体积。
*   **纯文本样式的统一 Tag / 句子编辑**：基于 CodeMirror 6 保持连续纯文本排版，自动识别词典 tag 与自然语言句子并绘制虚线范围边框；支持无冲突快捷键扩缩框选（tag 扩选至整段相连 tags）、ComfyUI 权重调节、显式内联临时禁用语法（输出时自动剥离），以及基于 `ffdkj` Danbooru 词表（可配置 URL 与手动拉取更新）的自动补全与 `_` 转空格插入选项。
*   **可预测的双层原子撤销**：编辑态内部保留细粒度 `Ctrl+Z` 防止长编辑误删丢稿；退出编辑态时将净变更合并为 1 条文档级原子历史记录，不采用基于停顿或空格的自动防抖切分。
*   **低开销的只读增量翻译对照**：提供独立只读对照视图，支持“按逻辑行 / 语义段交错显示”与“整段分开对照”两种模式；已知 tag 直接命中本地词典，未知 tag 与自然语言句子仅在退出编辑态时对发生变化的片段调用第三方翻译 API 或 LLM。
*   **受控的多模态 LLM 辅助编辑**：通过统一 LLM 管线提供局部改写、全文润色、中文描述转 tag/自然语言、携带图像（默认取当前节点预览图，支持弹窗内临时拖入/粘贴其他图片）+ 选中提示词反推，且所有 AI 输出均经 diff 预览确认后再写入编辑器。

## Non-Goals

*   **暂不设计具体 UI 排布与视觉布局**：弹窗内各面板的位置、分栏比例与视觉主题留待后续统一 UI 设计阶段处理。
*   **不支持翻译区反向编辑**：翻译视图严格只读，不提供在中文译文区直接编辑并回译写入英文原文的能力。
*   **不复刻 `WeiLin` 的其他功能**：不包含 LoRA 加载/堆叠、随机 tag 模板生成、CLIP 编码输出及多节点联动。
*   **不采用视觉软折行对齐翻译**：明确放弃依赖窗口宽度和字体的视觉软折行交错方案，改按逻辑行/语义段对齐。
*   **不采用基于停顿/空格的撤销防抖**：原子撤销边界严格绑定在进入/退出编辑态与离散语义命令上。

## Open Questions

当前无未决架构问题（原 4 项问题已全部拍板并收敛至下方 Technical Plan：显式内联禁用采用 `/* ... */`、编辑态采用“单击落光标 + 离开当前框即提交”、词典采用“后端 SQLite FTS5 + 前端轻量 Key 集合”、剥离禁用后为空或纯空白时自动省略连接符）。

## Critical User Journeys (CUJs)

### CUJ 1: 节点表面配置预览图与串联文本拼接

*   **Given**: 用户在 ComfyUI 画布中放置了本插件节点，并可选连接了上游 `STRING` 文本输出节点；节点当前预览图为空。
*   **When**: 用户在节点上粘贴一张参考图（或填入图片 URL），在基础文本框中输入提示词并在节点设置中将连接符设为 `\n`，然后运行工作流。
*   **Then**: 预览图落盘至 ComfyUI `user/` 插件专用目录并在节点上显示（若为 URL 则由后端校验安全后自动缓存）；节点输出按 `input_text + "\n" + self_text` 拼接（若上游未连接或任一侧剥离禁用项后为空，则不产生多余换行）；更换预览图不触发 ComfyUI 下游采样器缓存失效。

### CUJ 2: 弹窗内混合编辑 Tag 与自然语言句子并执行双层撤销

*   **Given**: 用户点击节点弹窗按钮打开编辑器，当前提示词包含一行逗号分隔的 Danbooru tags 与下一行以 `.` 结尾的自然语言英文句子，本地已加载 `ffdkj` 词表。
*   **When**: 用户点击某个词典 tag 查看虚线框，按下扩选快捷键将虚线框扩大至整段相连 tags 并批量调节权重或临时禁用；随后进入自然语言句子的编辑态，连续修改多个词（期间按 `Ctrl+Z` 撤回一次误删），再退出编辑态，最后在文档级执行一次撤销。
*   **Then**: 单行 tag 与跨多行句子/扩选块均呈现完整虚线边框且不破坏纯文本排版；临时禁用以显式内联语法写入文本且在节点最终输出中被剥离；编辑态内 `Ctrl+Z` 仅撤回该次会话中的误删，退出编辑态后文档级撤销一步回滚整次编辑会话的净变更。

### CUJ 3: 退出编辑态触发只读增量混合翻译

*   **Given**: 用户在插件设置中配置了第三方翻译 API 或 LLM，并在弹窗中开启了独立只读翻译视图（切换“按逻辑行/语义段交错显示”或“整段分开对照”）。
*   **When**: 用户进入编辑态修改了其中一句话，同时保留其余 20 个已知 tags 与 2 句未改动的句子，然后退出编辑态。
*   **Then**: 编辑过程中不触发外部翻译请求；退出编辑态瞬间，已知 tags 直接显示本地词典译文，未改动的句子复用内容哈希缓存，仅将发生变化的 1 句话发送至外部翻译 API/LLM，并在对应逻辑行/语义段下方或对照区更新只读译文。

### CUJ 4: 携带图像与选中范围的 LLM 辅助反推与 Diff 应用

*   **Given**: 用户在插件设置中配置了 OpenAI 兼容的 LLM 接口（API Key 仅保存于后端本地忽略文件），当前节点已设置预览图。
*   **When**: 用户框选一段提示词（或全选），触发“携带图像 + 选中提示词反推”（使用默认节点预览图，或在弹窗内临时拖入另一张参考图），并在返回后查看 diff 预览并点击应用。
*   **Then**: 后端自动将图像压缩至安全尺寸并代理请求 LLM；前端以 diff 对比展示变更，用户确认应用后将该次 AI 修改作为 1 条独立的文档级原子记录写入编辑器，并按退出编辑规则增量刷新翻译对照视图。


## Technical Plan (Architecture)

### 1. 系统总体架构与前后端边界

系统严格遵循**客户端-服务端单向边界**：Python 后端统一负责所有外部网络 I/O（外链图片缓存、词表拉取、第三方翻译 API 与 LLM 代理）、本地磁盘持久化、SQLite 词典索引以及密钥保管；前端负责极薄的 ComfyUI 双前端节点适配（`HostAdapter`）、纯内存 CST 词法解析、CodeMirror 6 编辑器、状态机与只读翻译视图渲染。前端使用 Vite 打包为自包含 JS/CSS，无运行时外部 CDN 依赖；后端复用 ComfyUI 内置的 `aiohttp`、`Pillow` 与 Python 标准库 `sqlite3`，禁止运行时自动执行 `pip install`。

```mermaid
flowchart TD
    subgraph ComfyUI_Host["ComfyUI Frontend (Vue v1.x+ / LiteGraph Fallback)"]
        NodeSurface["HostAdapter (On-Node Preview + Basic Text + Modal Trigger)"]
        NodeProps["node.properties.vpe_meta (schema_version: 1)"]
        NodeSurface <--> NodeProps
    end

    subgraph Modal_Runtime["Modal Host (Mounted on document.body)"]
        FSM["Edit-State FSM & Dual-Tier Undo Store"]
        CM6["CodeMirror 6 Editor + Dashed-Box ViewPlugin"]
        Parser["Lossless Prompt CST Parser + Lightweight Dict Key Set"]
        TransView["Read-Only Translation View (Interleaved / Split)"]
        AICopilot["Unified LLM Copilot + Diff Preview"]

        FSM <--> CM6
        CM6 <--> Parser
        FSM -- "onCommit(deltaSegments)" --> TransView
        FSM <--> AICopilot
    end

    subgraph Python_Backend["ComfyUI Python Backend (/api/v1/vpe/...)"]
        NodeExec["VisualPromptEditorNode (Strip /*...*/ + Concat)"]
        AssetSvc["AssetService (SSRF Guard + SHA-256 Cache + Thumb)"]
        DictSvc["DictionaryService (SQLite FTS5 + Atomic Sync)"]
        TransSvc["TranslationService (Dict + Hash-Cached API/LLM)"]
        LLMSvc["LLMService (OpenAI-Compatible Vision/Text Proxy)"]
        UserDir["<comfyui_user_dir>/visual_prompt_editor/ (assets, dict.db, secrets.json)"]

        AssetSvc --> UserDir
        DictSvc --> UserDir
        LLMSvc --> UserDir
    end

    NodeSurface <--> FSM
    CM6 -- "/dict/search, /dict/keys" --> DictSvc
    TransView -- "/translate/batch" --> TransSvc
    AICopilot -- "/llm/run" --> LLMSvc
    NodeSurface -- "/assets/upload, /assets/cache-url" --> AssetSvc
```

### 2. ComfyUI 节点定义与执行契约（Python 端）

*   **节点类名**：`VisualPromptEditorNode`
*   **`INPUT_TYPES` 契约**：
    *   `required`：
        *   `self_text` (`STRING`, `multiline: True`, `default: ""`)：节点自身提示词，支持内联 `/* ... */` 禁用语法。
        *   `separator` (`STRING`, `multiline: False`, `default: ", "`)：拼接连接符，支持转义解析（`\n` -> 换行，`\t` -> 制表符，`\\n` -> 字面量 `\n`）。
    *   `optional`：
        *   `text` (`STRING`, `forceInput: True`)：上游可选文本输入（`forceInput: True` 避免节点表面渲染多余的输入文本框）。
*   **`RETURN_TYPES` / `RETURN_NAMES`**：`("STRING",)` / `("text",)`。
*   **执行与拼接逻辑**：
    1. 对 `self_text` 执行确定性块注释剥离：移除所有 `/* ... */` 片段，清理因剥离产生的孤立连续逗号（如 `a, /* b, */ c` -> `a, c`）以及首尾多余逗号/纯空白行。
    2. 对 `separator` 执行受控转义解码（仅解码 `\n`、`\t`、`\\`）。
    3. 分别判定 `input_text` 与剥离后的 `clean_self_text` 是否有效（`strip() != ""`）：
       * 两者均有效：输出 `input_text + decoded_separator + clean_self_text`（固定顺序）。
       * 仅一侧有效：直接输出有效侧原文，省略 `separator`。
       * 两者均为空：输出 `""`。
*   **执行缓存隔离**：预览图元数据、翻译缓存与编辑器 UI 状态全部保存在前端 `node.properties.vpe_meta` 中，不作为 `INPUT_TYPES` 传入 Python 节点，确保更换预览图绝不触发 ComfyUI 下游采样器缓存失效。

### 3. 双前端节点适配与工作流序列化（Frontend HostAdapter）

*   **双入口注册**：Python `__init__.py` 同时导出 `WEB_DIRECTORY` 并在模块顶部注册 `nodes.EXTENSION_WEB_DIRS["visual_prompt_editor"]`；前端防御性解析 `app`（`import { app } from "../../scripts/app.js"` 回退至 `window.comfyAPI?.app?.app || window.app`）。
*   **Nodes 2.0 与 LiteGraph 兼容隔离**：
    *   不覆盖 `LGraphNode.prototype` 上的 `id`/`title` 访问器；不使用 `MutationObserver` 强行隐藏控件，也不使用 `window.postMessage('*', ...)` 广播。
    *   节点表面仅保留标准 `self_text` 文本框、精简预览图展示区与弹窗触发按钮；在 Nodes 2.0 下对自定义 `.dom-widget` 容器设置外层 `pointer-events: none`、交互子元素 `pointer-events: auto`，避免遮挡画布缩放与拖拽。
    *   弹窗主体通过独立根节点挂载至 `document.body`，在弹窗激活时于捕获阶段拦截键盘事件，彻底脱离画布缩放与快捷键干扰；节点销毁时在 `onRemoved` 中清理事件监听与实例引用。
*   **版本化元数据契约（`node.properties.vpe_meta`）**：
    ```json
    {
      "schema_version": 1,
      "preview": {
        "source_url": "https://example.com/ref.png",
        "asset_hash": "sha256_hex_or_null",
        "inline_base64": "data:image/webp;base64,... (only when toggle ON, <=512px, <=100KB)"
      }
    }
    ```
    *   **分享与加载回退顺序**：工作流 JSON 在存在 `source_url` 时默认只写入 `source_url`（关闭 base64 开关时不写 `inline_base64`）。加载工作流时按 `本地 asset_hash 缓存 -> 重新安全拉取 source_url（若开启自动缓存） -> inline_base64 缩略图 -> 占位图` 顺序解析显示。

### 4. 纯文本统一编辑器、词法解析与虚线范围边框

*   **无损 CST / Span 解析器（纯函数模块）**：
    *   输入 `raw_text` 与前端轻量词典键集合 `dictKeys: Set<string>`，输出覆盖全文偏移 `[from, to)` 的无损有序 Span 列表，解析优先级：
        1. **内联禁用块**：先识别 `/* ... */` 标记为 `MUTE_BLOCK`（内部仍保留子文本以便渲染删除线灰显，且外层再次禁用时自动展平内部 `/* */` 避免嵌套）。
        2. **ComfyUI 语法保护**：识别转义括号 `\(`/`\)`、权重分组 `(content:1.2)` / `((content))`、`<lora:...>`、`BREAK`，其中小数点（如 `:1.2`、`v1.5`、`...`）不参与句末句号判定。
        3. **逻辑行与句/Tag 判定**：按 `\n` 切分逻辑行。若某行存在真实句末 `.`（排除小数/省略号/权重内部）或不包含逗号且命中句子启发式（首字母大写/多词非词典匹配），整句标记为 `SENTENCE`；其余按逗号（兼容中英文 `,`/`，`）切分候选片段，去除权重壳与首尾空白后做 `_` <-> 空格双向归一化：命中 `dictKeys` 的标记为 `DICT_TAG`，相邻连续的 `DICT_TAG` 归属同一 `TAG_BLOCK`；未命中词典的片段若处于句中则归并入 `SENTENCE`，若处于 tag 行中则标记为 `UNKNOWN_TAG`（点击时按用户约定框选其所在句/段范围）。
*   **CodeMirror 6 渲染与交互**：
    *   **虚线范围边框**：单行激活范围通过 `Decoration.mark({ class: "vpe-active-range" })` 渲染虚线边框；跨多行范围（长句或扩选后的 `TAG_BLOCK`）由自定义 `ViewPlugin` 读取 `view.coordsAtPos(from)` 与 `view.coordsAtPos(to)` 在滚动层叠加绝对定位的无交互虚线矩形框，确保跨行不断裂且不干扰 IME。
    *   **扩缩框选**：默认采用无浏览器冲突快捷键 `Alt + ArrowUp`（将单个 `DICT_TAG` 扩选至整段相连 `TAG_BLOCK`）与 `Alt + ArrowDown`（按选区历史栈逐级缩小）；支持在设置中自定义键位，并在弹窗焦点内捕获阶段调用 `preventDefault()` + `stopPropagation()`。
    *   **权重调节与内联禁用**：对当前虚线框范围提供权重步进（默认 `±0.1`，区间 `[0.1, 3.0]`，格式化为 1 位小数，等于 `1.0` 时自动剥离权重壳）以及一键切换 `/* ... */` 禁用状态。
    *   **自动补全**：接入 `@codemirror/autocomplete`，调用后端 `/api/v1/vpe/dict/search`；根据配置项在插入时自动将 `_` 替换为空格。

### 5. 编辑态状态机与双层原子撤销

*   **有限状态机（FSM）**：`IDLE_SELECT` <-> `RANGE_EDITING` -> `COMMITTING`（以及模态子状态 `DIFF_PREVIEW`）。
    *   **进入编辑态**：用户在编辑器内单击即定位光标并画出当前范围虚线框（`IDLE_SELECT`）；首次发生文本变更自动进入 `RANGE_EDITING`，记录进入前的 `baseSnapshot` 与锁定范围锚点。
    *   **会话内细粒度撤销**：处于 `RANGE_EDITING` 期间，`Ctrl+Z` / `Ctrl+Y` 由 CodeMirror 6 内置历史处理，仅撤回当前编辑会话内的键入误删。
    *   **退出与提交（按范围自动提交）**：当出现以下任一事件时进入 `COMMITTING`（排除正在进行的中文 IME `isComposing` 状态以及点击弹窗内部工具栏按钮）：
        1. 光标移动到当前编辑范围之外（如点击另一 tag 或句子）；
        2. 用户按下 `Esc`；
        3. 焦点移出弹窗编辑器区域。
    *   **原子合并与事件分发**：`COMMITTING` 将 `baseSnapshot -> currentText` 的净变更作为 **1 条不可变记录** 压入外层 `DocumentUndoStack`（清空当前会话微历史），同步更新节点 `self_text` 控件，并向 `TranslationController` 发射唯一的 `onCommit(parsedSegments)` 事件。
    *   **离散命令直通**：自动补全插入、删除框选范围、权重调节、切换 `/* ... */` 禁用以及应用 LLM diff 均直接走 `COMMITTING`，各自独立生成 1 条外层原子撤销记录并触发增量翻译。

### 6. 词典索引、增量混合翻译与统一 LLM 管线（后端 API）

所有后端接口挂载于 `PromptServer.instance.routes`，统一前缀 `/api/v1/vpe`，异常时返回结构化 JSON `{ "ok": false, "request_id": "...", "code": "...", "message": "...", "retryable": bool }`。

| 端点 | 方法 | 职责与核心机制 |
| :--- | :--- | :--- |
| `/api/v1/vpe/dict/sync` | `POST` | 从设置的 `ffdkj` URL 安全下载词表至临时文件，校验列结构后构建 SQLite FTS5 数据库并原子替换 `dict.db`；失败时保留旧快照。 |
| `/api/v1/vpe/dict/keys` | `GET` | 返回当前 `dict_version` 与 gzip 压缩的归一化英文 tag key 列表（供前端 `Set` 0ms 判定）。 |
| `/api/v1/vpe/dict/search` | `GET` | 查询 SQLite 前缀 + FTS5 索引（支持中英文匹配与热度排序），返回前 N 条补全候选。 |
| `/api/v1/vpe/translate/batch` | `POST` | 接收 `segments[]` 与 `revision_id`：已知 `DICT_TAG` 直接查 `dict.db`；未知 tag 与 `SENTENCE` 先命中内容哈希缓存，仅将未命中项批量转发至第三方翻译 API 或 LLM。 |
| `/api/v1/vpe/llm/run` | `POST` | 统一 LLM 动作接口，接收 `{ preset_id, selected_text, full_text, instruction, image_ref / temp_image_base64 }`，支持 4 种内置预设（局部改写、全文润色、中文转提示词、带图反推）；图像在后端统一压缩至 ≤1024px JPEG/WebP 后转发 OpenAI 兼容接口。 |
| `/api/v1/vpe/assets/upload` | `POST` | 接收粘贴/拖入的图片，按 SHA-256 去重存入 `<comfyui_user_dir>/visual_prompt_editor/assets/`，返回 `asset_hash` 与可选 ≤512px/≤100KB 缩略图 base64。 |
| `/api/v1/vpe/assets/cache-url` | `POST` | 对外链执行 SSRF 校验（仅 `http/https`、DNS 解析后屏蔽回环/私网/链路本地 IP、超时 ≤5s、上限 ≤10MB、图片魔数校验），缓存后返回 `asset_hash`。 |
| `/api/v1/vpe/assets/{hash}` | `GET` | 校验 `Path.resolve().is_relative_to(assets_dir)` 后返回本地缓存图片。 |
| `/api/v1/vpe/config` | `GET/POST` | 读写插件设置（词典 URL、`_` 转空格、翻译/LLM 端点与模型、base64 开关）；API Key 单独写入 `secrets.json`，`GET` 仅返回脱敏掩码状态。 |

*   **前端只读翻译对照视图**：订阅 `onCommit`，通过 `AbortController` + 递增 `revisionId` 取消/丢弃过期的异步翻译结果；按逻辑行/语义段渲染两种只读模式（逻辑行/语义段交错显示 vs. 整段分开对照），未变动片段即时复用本地与服务端哈希缓存。
*   **LLM Diff 预览**：前端使用 `@codemirror/merge`（或轻量子集 `diffWords`）展示原文范围与 LLM 返回结果的差异对比；用户点击应用后通过 `COMMITTING` 写入编辑器并记为 1 条原子撤销，点击取消则无副作用丢弃。

---

## Alternatives Considered

### Alternative A: 自研 `contenteditable` 纯文本编辑器

*   **Pros**: 零第三方编辑器打包体积，可完全自定义 DOM 结构。
*   **Cons**: 在中文输入法（IME）组合输入、跨行选区偏移、剪贴板粘贴纯文本清洗以及撤回栈一致性上极易出现浏览器差异 bug，长期维护成本高。
*   **Reason for Rejection**: Rejected by author: 复用 CodeMirror 6（`Decoration.mark` + 跨行 `ViewPlugin` 虚线框 + `@codemirror/autocomplete`）可在保持纯文本缓冲区的同时规避 `contenteditable` 的 IME 与选区缺陷。

### Alternative B: 按视觉软折行对齐交错翻译

*   **Pros**: 理论上可在长段无换行的文本中实现逐视觉行紧贴对照。
*   **Cons**: 高度依赖窗口宽度、字体度量和浏览器折行行为；中英文词序差异导致一句英文拆行后无法与中文译文逐行一一对应，窗口缩放会触发频繁重排和对齐错位。
*   **Reason for Rejection**: Rejected by author: 改按逻辑行/语义段对齐交错翻译，布局稳定且不受窗口宽度与跨语言词序干扰。

### Alternative C: 严格单层会话撤销（不保留编辑态内细粒度撤销）

*   **Pros**: 只需维护一套外层文档快照栈，状态机更简单。
*   **Cons**: 用户在单次编辑会话中连续修改多个词或整句时，若发生误删按 `Ctrl+Z` 会一次性回滚整次会话的改动。
*   **Reason for Rejection**: Rejected by author: 采用双层撤销（编辑态内细粒度 `Ctrl+Z`，退出编辑态时合并为 1 条文档级原子历史），兼顾误操作恢复与原子撤销语义。

### Alternative D: 显式内联禁用采用 Markdown 删除线 `~~...~~` 或行首注释 `//`（或外部偏移元数据）

*   **Pros**: `~~...~~` 对非程序用户直观；`//` 解析无嵌套风险；外部偏移元数据不在文本框中暴露任何注释符号。
*   **Cons**: `~~...~~` 与含波浪号的二次元颜文字/拟声词存在冲突；`//` 无法在不拆行的前提下禁用逗号行中的单个 tag；外部偏移元数据在节点基础文本框直接改字后会立即失步错位。
*   **Reason for Rejection**: Rejected by author: 采用 C 风格块注释 `/* ... */`（编辑器层对外层禁用做展平防嵌套，Python 节点输出前剥离），同时支持行内单 tag 与跨行段落禁用且与节点基础文本框保持单一事实来源。

### Alternative E: 显式双击进入编辑态，或文档级显式退出编辑态

*   **Pros**: 双击进入模式（`SELECT` / `EDIT`）隔离彻底；文档级编辑会话允许跨多个句子连续修改而不中途提交。
*   **Cons**: 双击模式违背纯文本“单击即打字”的直觉，修改多个分散 tag 时操作繁琐；文档级编辑会话在用户未显式按 `Esc` 前只读翻译视图持续滞后，且单次原子回滚跨度过大。
*   **Reason for Rejection**: Rejected by author: 采用“单击即落光标 + 离开当前框即提交（按范围自动提交）”，兼顾纯文本打字直觉与逐段即时增量翻译。

### Alternative F: 前端全量 Web Worker + IndexedDB 词典索引，或纯后端零缓存词典查询

*   **Pros**: 前端全量索引在远程访问 ComfyUI 时自动补全零网络延迟；纯后端零缓存方案前端内存零开销且无版本同步问题。
*   **Cons**: 前端全量索引常驻 20–40 MB 浏览器内存且首次加载/更新需较长解析与建库时间；纯后端零缓存方案会使每次点击判定“是否为词典 tag”依赖异步 HTTP，导致虚线框闪烁延迟。
*   **Reason for Rejection**: Rejected by author: 采用后端 `sqlite3` FTS5 索引 + 前端按版本号懒加载轻量归一化英文 Key 集合，兼顾低浏览器内存占用与点击画虚线框 0ms 同步响应。

### Alternative G: 预览图原图直接 Base64 写入工作流 JSON

*   **Pros**: 分享工作流 JSON 时接收方无需联网即可看到原图分辨率的预览图。
*   **Cons**: Base64 编码带来约 33% 体积膨胀，极易撑爆工作流 JSON、突破 PNG 嵌入元数据限制或耗尽浏览器 `localStorage` 自动保存配额。
*   **Reason for Rejection**: Rejected by author: 采用双层策略——原图按内容哈希缓存于 ComfyUI `user/` 专用目录供本地显示与多模态 LLM 反推，开启 base64 开关时仅内联压缩缩略图（≤512px / ≤100 KB）。

### Alternative H: 为 4 种 LLM 辅助能力分别维护独立后端管线

*   **Pros**: 每种模式可自由定制完全不同的参数协议与 UI 流程。
*   **Cons**: 局部改写、全文润色、中文转提示词、带图反推在底层均是 OpenAI 兼容请求 + diff 审核，拆成 4 套前后端实现会造成大量重复代码与错误处理分叉。
*   **Reason for Rejection**: Rejected by author: 收口为单一 `/api/v1/vpe/llm/run` 统一动作管线 + 4 个内置提示词预设，降低长期维护成本。

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **安全与隐私（Security & Privacy）**
    *   **防 SSRF 与路径穿越**：外链缓存与词表拉取强制 `http/https`、DNS 解析后拒绝回环（`127.0.0.0/8`, `::1`）、私网（RFC1918）及云元数据地址（`169.254.169.254`）；静态资源路由强制 `is_relative_to(assets_dir)` 与图片扩展名白名单。
    *   **密钥隔离**：LLM 与第三方翻译 API Key 仅存放在 `<comfyui_user_dir>/visual_prompt_editor/secrets.json`，严禁序列化进工作流 JSON、`node.properties` 或 ComfyUI 前端配置，且日志中自动脱敏。
*   **性能、存储与 Token 经济性（Performance & Economics）**
    *   **磁盘配额治理**：预览图缓存目录实行内容哈希去重与 LRU 容量上限（默认 500 MB），避免孤儿图片无限增长。
    *   **视觉 Token 控制**：多模态 LLM 反推前后端统一缩放压缩至最大边 1024px；工作流可选 base64 缩略图强制限制 ≤512px 且 ≤100 KB。
    *   **翻译去重**：基于段内容哈希的增量翻译确保重复进出编辑态不产生冗余外部 API 调用。
*   **可观测性与排障（Observability）**
    *   后端使用 `logging.getLogger("comfyui.visual_prompt_editor")` 记录每次外部请求的 `request_id`、操作名、耗时（`latency_ms`）与脱敏错误码；前端将结构化错误映射为可读的弹窗内提示（含可重试标识）。
*   **兼容性与回滚（Compatibility）**
    *   元数据携带 `schema_version: 1`，为后续版本演进预留迁移钩子；工作流 JSON 仅依赖标准 `self_text` 与 `separator` 控件值即可保证文本拼接功能向前兼容。

--------------------------------------------------------------------------------

### Additional Resources

*   前置脑暴简报：[concepts_brief.md](file:///C:/Users/rby20/.gemini/antigravity/brain/2a347545-5c1e-427f-a4b2-b88c29d94529/concepts_brief.md)
*   参考实现（仅参考节点注册、弹窗入口与 ComfyUI 兼容性边界）：`C:\Users\rby20\Desktop\comfyui-dev\WeiLin-Comfyui-Tools-clone-8c966fa2`
*   Danbooru 词表来源：`https://github.com/ffdkj/ffdkj-Danbooru_Tag-Chinese-English-Translation-Table`

--------------------------------------------------------------------------------

## Detailed Implementation Plan

所有新文件创建于独立仓库根目录：`C:\Users\rby20\Desktop\comfyui-dev\ComfyUI-Visual-Prompt-Editor\`（下文使用相对该根目录的路径）。本计划覆盖全部生产文件、构建配置、文档与测试文件，不遗留架构级待决事项。

### Target Files to Create/Modify

#### 1. `__init__.py` (Create)

*   **Type / Scope**: Python ComfyUI Plugin Entrypoint
*   **Proposed Changes**: 在模块顶部注册 `WEB_DIRECTORY = "./web/dist"` 与 `nodes.EXTENSION_WEB_DIRS["ComfyUI-Visual-Prompt-Editor"]`（兼容 ComfyUI Vue 前端与 Nodes 2.0）；导出 `NODE_CLASS_MAPPINGS = {"VisualPromptEditorNode": VisualPromptEditorNode}` 与 `NODE_DISPLAY_NAME_MAPPINGS`；调用 `backend.routes.register_routes()` 挂载 `/api/v1/vpe/*` 路由。

#### 2. `pyproject.toml` (Create)

*   **Type / Scope**: Python Project & Linter/Test Configuration
*   **Proposed Changes**: 定义 ComfyUI Registry 元数据（项目名、版本、许可证），配置 `ruff` 规则与 `pytest` 测试根目录 `tests/`。

#### 3. `requirements.txt` (Create)

*   **Type / Scope**: Dependency Manifest
*   **Proposed Changes**: 声明最小运行时依赖（直接复用 ComfyUI 自带 `aiohttp`、`Pillow` 与标准库 `sqlite3`，不引入重型第三方包，不编写自动 `pip install` 脚本）。

#### 4. `.gitignore` (Create)

*   **Type / Scope**: Git Configuration
*   **Proposed Changes**: 忽略 `web_src/node_modules/`、`__pycache__/`、`.pytest_cache/`、`.env` 与本地临时产物，确保构建产物 `web/dist/` 可按发布策略决定是否提交或通过发布流生成。

#### 5. `README.md` (Create)

*   **Type / Scope**: Documentation
*   **Proposed Changes**: 说明安装步骤、插件设置项（`ffdkj` 词表 URL 与拉取按钮、`_` 转空格、翻译/LLM 端点与本地密钥路径、base64 缩略图开关）、快捷键约定及 Nodes 2.0 开启/关闭双模式兼容说明。

#### 6. `backend/__init__.py` (Create)

*   **Type / Scope**: Python Package & Structured Logging
*   **Proposed Changes**: 提供 `get_logger()`（返回 `comfyui.visual_prompt_editor` logger）及日志脱敏辅助函数（自动屏蔽 API Key 与 base64 负载）。

#### 7. `backend/nodes.py` (Create)

*   **Type / Scope**: ComfyUI Node Execution Module
*   **Proposed Changes**:
    *   实现 `strip_inline_mutes(text: str) -> str`：剥离全部 `/* ... */` 块注释，清理因剥离产生的连续孤立逗号、行首尾多余逗号与纯空白行。
    *   实现 `unescape_separator(separator: str) -> str`：仅解码 `\n`、`\t`、`\\`。
    *   实现 `concat_prompts(input_text: str | None, separator: str, self_text: str) -> str`：按固定顺序 `input_text + decoded_sep + clean_self_text` 拼接；任一侧 `strip()` 为空时省略连接符。
    *   实现 `VisualPromptEditorNode`：`INPUT_TYPES` 仅包含 `self_text`、`separator` 与可选 `text`（`forceInput: True`），不接收预览图元数据，保证更换预览图不触发 ComfyUI 执行缓存失效。

#### 8. `backend/storage.py` (Create)

*   **Type / Scope**: Local Data & Secret Persistence
*   **Proposed Changes**:
    *   解析 `<comfyui_user_dir>/visual_prompt_editor/` 目录（优先 `folder_paths.get_user_directory()`，测试环境支持环境变量覆写），自动创建 `assets/` 子目录。
    *   实现原子文件写入工具（写临时文件 -> `os.replace`）。
    *   实现 `ConfigStore`：将常规配置写入 `config.json`（词典 URL、`_` 转空格、翻译服务商、LLM BaseURL/Model、base64 开关与缓存上限），将 API Key 独立写入 `secrets.json`；提供 `get_public_config()` 仅返回脱敏掩码状态。

#### 9. `backend/security.py` (Create)

*   **Type / Scope**: Network & Filesystem Security Guards
*   **Proposed Changes**:
    *   实现 `validate_remote_url(url: str) -> str`：仅允许 `http`/`https` 协议，执行 DNS 解析并校验全部返回 IP，拒绝回环（`127.0.0.0/8`, `::1`）、私网（RFC1918/ULA）与链路本地/云元数据地址（`169.254.0.0/16`, `fe80::/10`）。
    *   实现 `safe_resolve_under(base_dir: Path, relative_name: str) -> Path`：强制校验 `resolved.is_relative_to(base_dir.resolve())` 并限制允许的图片扩展名。
    *   实现 `detect_image_mime(header_bytes: bytes) -> str | None`：通过文件头魔数验证 PNG/JPEG/WebP/GIF。

#### 10. `backend/asset_service.py` (Create)

*   **Type / Scope**: Preview Image Cache & Transcoding Service
*   **Proposed Changes**:
    *   实现 `AssetService`：
        *   `save_bytes(data: bytes) -> AssetRecord`：校验魔数与 ≤10 MB 上限，按 SHA-256 去重写入 `assets/<hash>.<ext>` 并触发 LRU 容量清理（默认上限 500 MB）。
        *   `cache_remote_url(url: str) -> AssetRecord`：经 `validate_remote_url` 校验后使用 `aiohttp` 拉取（超时 ≤5s，流式读取上限 ≤10 MB），落盘并建立 `url_hash -> asset_hash` 索引。
        *   `encode_thumbnail_base64(asset_hash: str) -> str`：用 `Pillow` 缩放至最大边 ≤512px 并压缩为 WebP/JPEG，确保编码后 ≤100 KB，用于可选工作流内联。
        *   `encode_vision_base64(asset_hash_or_bytes) -> str`：缩放至最大边 ≤1024px JPEG/WebP，用于多模态 LLM 反推请求。

#### 11. `backend/dict_service.py` (Create)

*   **Type / Scope**: Danbooru Dictionary Sync & SQLite FTS5 Service
*   **Proposed Changes**:
    *   实现 `DictionaryService`：
        *   `sync_from_url(url: str) -> SyncResult`：经 `validate_remote_url` 下载 `ffdkj` CSV 至临时文件，校验列结构后在临时数据库构建 `tags(norm_key PRIMARY KEY, raw_tag, zh_text, category, post_count)` 与 `tags_fts`（SQLite FTS5 虚表），建库成功后再原子替换 `dict.db`；任何失败均保留旧快照。
        *   `get_normalized_keys_gzip() -> tuple[str, bytes]`：返回 `(dict_version, gzipped_json_keys)` 供前端 0ms 同步判定。
        *   `search(query: str, limit: int = 20) -> list[dict]`：结合前缀匹配与 FTS5 中英文查询并按 `post_count` 排序。
        *   `lookup_batch(tags: list[str]) -> dict[str, str]`：执行 `_` <-> 空格双向归一化后批量返回本地中文译文。

#### 12. `backend/translation_service.py` (Create)

*   **Type / Scope**: Hybrid Incremental Translation Service
*   **Proposed Changes**:
    *   实现 `TranslationService.translate_batch(segments: list[SegmentInput]) -> dict[str, SegmentTranslation]`：
        *   `DICT_TAG` 片段直接调用 `DictionaryService.lookup_batch`。
        *   `UNKNOWN_TAG` 与 `SENTENCE` 片段先查询 SQLite `translation_cache(content_hash PRIMARY KEY, provider_key, zh_text, updated_at)`；仅将缓存未命中的增量片段批量路由至配置的第三方翻译 API 或 OpenAI 兼容 LLM，并将结果回写缓存。

#### 13. `backend/llm_service.py` (Create)

*   **Type / Scope**: Unified OpenAI-Compatible Multimodal LLM Proxy
*   **Proposed Changes**:
    *   定义 4 套内置提示词预设常量：`local_rewrite`（局部改写）、`full_polish`（全文润色）、`cn_to_prompt`（中文描述转 tag/自然语言）、`image_reverse_infer`（带图 + 选中提示词反推）。
    *   实现 `LLMService.run(payload: LLMRunRequest) -> LLMRunResult`：从 `ConfigStore` 读取端点/模型与 `secrets.json` API Key；若附带 `asset_hash` 或临时上传图片，经 `AssetService.encode_vision_base64` 压缩后拼装标准 OpenAI Chat Completions 消息体，执行超时控制与统一错误码映射。

#### 14. `backend/routes.py` (Create)

*   **Type / Scope**: HTTP API Router (`PromptServer.instance.routes`)
*   **Proposed Changes**: 挂载 `/api/v1/vpe/dict/{sync,keys,search}`、`/api/v1/vpe/translate/batch`、`/api/v1/vpe/llm/run`、`/api/v1/vpe/assets/{upload,cache-url,{hash}}` 与 `/api/v1/vpe/config`；统一生成 `request_id`、记录操作耗时与脱敏错误，返回一致的结构化 JSON 响应体。

#### 15. `web_src/package.json` (Create)

*   **Type / Scope**: Frontend Package Manifest
*   **Proposed Changes**: 声明 CodeMirror 6 核心包（`@codemirror/state`、`@codemirror/view`、`@codemirror/commands`、`@codemirror/autocomplete`、`@codemirror/merge`）、`diff`，以及开发依赖（`vite`、`typescript`、`vitest`、`eslint`）与 `build`/`test`/`lint` 脚本。

#### 16. `web_src/vite.config.ts` (Create)

*   **Type / Scope**: Frontend Build Configuration
*   **Proposed Changes**: 配置库模式打包输出至 `../web/dist/`，将 ComfyUI 运行时模块 `../../scripts/app.js` 标为 external，其余前端依赖与样式全部内联打包，确保零外部 CDN 请求。

#### 17. `web_src/tsconfig.json` (Create)

*   **Type / Scope**: TypeScript Configuration
*   **Proposed Changes**: 启用 `strict: true`、ESNext 模块与 DOM 类型定义。

#### 18. `web_src/src/types.ts` (Create)

*   **Type / Scope**: Shared Frontend Type Contracts
*   **Proposed Changes**: 定义 `VpeMetaV1`、`PromptSpan`（`DICT_TAG` / `UNKNOWN_TAG` / `TAG_BLOCK` / `SENTENCE` / `MUTE_BLOCK`）、`EditorMode`、`TranslationDisplayMode`（`interleaved` / `split`）、`LLMPresetId` 与 `ApiError`。

#### 19. `web_src/src/api/client.ts` (Create)

*   **Type / Scope**: Frontend API Client
*   **Proposed Changes**: 封装 `/api/v1/vpe/*` 全部请求方法，支持传入 `AbortSignal`，解析结构化错误并向 UI 抛出包含 `request_id` 与 `retryable` 的错误对象。

#### 20. `web_src/src/parser/cst.ts` (Create)

*   **Type / Scope**: Pure Lossless Prompt CST Parser & Syntax Transforms
*   **Proposed Changes**:
    *   实现 `parsePromptCst(text: string, dictKeys: Set<string>): PromptCst`：严格按 `/* ... */` -> 权重/转义/特殊标签保护 -> 逻辑行分类 -> 逗号切分与 `_`<->空格归一化匹配词典的优先级输出无损偏移 Span 与 `TAG_BLOCK` 分组。
    *   实现 `findSpanAtPos(cst, pos)` 与 `expandSelectionRange(cst, currentRange)`（从 `DICT_TAG` 扩选至整段相连 `TAG_BLOCK`）。
    *   实现纯函数变换：`toggleInlineMute(text, range)`（包裹 `/* ... */` 并在外层禁用时展平内部注释）与 `adjustWeight(text, range, delta)`（步进 `±0.1`，区间 `[0.1, 3.0]`，`1.0` 时剥离权重壳）。

#### 21. `web_src/src/editor/stateMachine.ts` (Create)

*   **Type / Scope**: Edit-State FSM & Dual-Tier Undo Store
*   **Proposed Changes**: 实现 `IDLE_SELECT <-> RANGE_EDITING -> COMMITTING` 与 `DIFF_PREVIEW` 状态流转；实现范围离开检测、中文 IME（`isComposing`）与内部工具栏点击守卫；维护外层 `DocumentUndoStack`（每次 `COMMITTING` 压入 1 条不可变文档快照并触发 `onCommit(changedSegments)`）。

#### 22. `web_src/src/editor/cmEditor.ts` (Create)

*   **Type / Scope**: CodeMirror 6 Editor Wrapper & Dashed-Box Plugin
*   **Proposed Changes**:
    *   挂载 CodeMirror 6 实例，保持纯文本样式；
    *   单行激活 Span 使用 `Decoration.mark` 渲染虚线边框；跨多行 Span 使用 `ViewPlugin` 读取 `coordsAtPos(from/to)` 在滚动层绘制外接虚线矩形；
    *   绑定 `Alt+ArrowUp`/`Alt+ArrowDown`（可配置）扩缩选区栈，在弹窗焦点内捕获阶段拦截冲突快捷键；
    *   接入 `@codemirror/autocomplete` 查询 `/api/v1/vpe/dict/search`，按配置将插入词中的 `_` 替换为空格；
    *   在 `RANGE_EDITING` 内路由 `Ctrl+Z` 至 CodeMirror 原生细粒度撤销，在 `IDLE_SELECT` 下路由 `Ctrl+Z` 至外层 `DocumentUndoStack`。

#### 23. `web_src/src/translation/controller.ts` (Create)

*   **Type / Scope**: Read-Only Incremental Translation View Controller
*   **Proposed Changes**: 订阅 `onCommit`，维护 `AbortController` 与递增 `revisionId`（丢弃过期异步结果），本地缓存未变动片段译文，仅请求变更片段，提供“逻辑行/语义段交错显示”与“整段分开对照”两种只读视图渲染数据与切换状态。

#### 24. `web_src/src/ai/copilot.ts` (Create)

*   **Type / Scope**: Unified LLM Copilot & Diff Preview Controller
*   **Proposed Changes**: 管理 4 种预设动作触发、默认节点预览图与弹窗内临时拖入/粘贴参考图切换、调用 `/api/v1/vpe/llm/run`，并通过 `@codemirror/merge`（或 `diffWords`）呈现原文与生成文本 diff；用户点击应用时经 `COMMITTING` 提交为 1 条原子撤销记录。

#### 25. `web_src/src/modal/modalHost.ts` (Create)

*   **Type / Scope**: Root-Mounted Modal Host & Settings Panel
*   **Proposed Changes**: 将弹窗挂载至 `document.body`，组合 `cmEditor`、`TranslationController`、`AICopilotController` 与设置面板（词表 URL + 拉取按钮、`_` 转空格、base64 开关、LLM/翻译配置）；具体视觉排布保持解耦的容器结构以便后续统一 UI 设计。

#### 26. `web_src/src/host/adapter.ts` (Create)

*   **Type / Scope**: ComfyUI Dual-Frontend Host Adapter
*   **Proposed Changes**: 兼容 Vue Frontend v1.x+（Nodes 2.0 `.dom-widget` `pointer-events` 隔离）与 LiteGraph 回退模式；不覆盖 `LGraphNode.prototype` 访问器；渲染节点表面预览图（支持粘贴与 URL 输入）、同步标准 `self_text` 控件、读写版本化 `node.properties.vpe_meta`（`schema_version: 1`），实现按 `local cache -> URL -> inline_base64 -> placeholder` 的预览图回退加载，并在 `onRemoved` 清理实例与事件监听。

#### 27. `web_src/src/main.ts` (Create)

*   **Type / Scope**: Frontend Extension Entrypoint
*   **Proposed Changes**: 防御性解析 `app` 并调用 `app.registerExtension` 挂接 `HostAdapter` 至 `VisualPromptEditorNode`。

#### 28. `tests/test_nodes.py` (Create)

*   **Type / Scope**: Python Unit Tests (Node Execution)
*   **Proposed Changes**: 覆盖 `/* ... */` 行内/跨行剥离、孤立逗号清理、连接符 `\n`/`\t`/`\\` 转义、上游为空/自身全禁用时省略连接符，以及修改非 `INPUT_TYPES` 元数据不影响节点输出。

#### 29. `tests/test_security_and_assets.py` (Create)

*   **Type / Scope**: Python Unit Tests (Security & Asset Cache)
*   **Proposed Changes**: 覆盖 SSRF 拦截（`127.0.0.1`、`10.0.0.1`、`169.254.169.254`、`file://`）、路径穿越拦截（`../secrets.json`）、非图片魔数拒绝、SHA-256 去重、≤512px/≤100KB 缩略图压缩及 LRU 清理。

#### 30. `tests/test_dict_and_translation.py` (Create)

*   **Type / Scope**: Python Unit Tests (Dictionary, Translation & LLM Proxy)
*   **Proposed Changes**: 覆盖 `ffdkj` CSV 导入、建库失败时保留旧快照、`_`<->空格双向查词、增量哈希缓存跳过未变动片段、API Key 脱敏返回及结构化错误响应。

#### 31. `web_src/tests/cst.test.ts` (Create)

*   **Type / Scope**: Frontend Unit Tests (CST Parser & Transforms)
*   **Proposed Changes**: 覆盖无损往返拼接、`(masterpiece:1.2)`/`v1.5`/`...`/`\(x\)` 不误判为句子、外层 `/* ... */` 展平防嵌套、权重步进与 `1.0` 剥离、单 tag 扩选至 `TAG_BLOCK`。

#### 32. `web_src/tests/stateMachine.test.ts` (Create)

*   **Type / Scope**: Frontend Unit Tests (Edit FSM, Dual-Tier Undo & Translation Race)
*   **Proposed Changes**: 覆盖单击落光标进入 `RANGE_EDITING`、离开范围自动 `COMMITTING`、IME 组合态与内部工具栏点击不误提交、会话内细粒度撤销与退出后外层原子合并、过期 `revisionId` 翻译响应丢弃。

### Verification Plan

*   **Compilation/Build**:
    *   前端构建：`cd web_src && npm ci && npm run build`（验证 `web/dist/` 无报错生成且无外部 CDN 引用）。
    *   后端语法检查：`python -m compileall __init__.py backend/`。
*   **Unit Tests**:
    *   Python 后端：`pytest -q tests/`。
    *   前端逻辑与解析器：`cd web_src && npm test`（Vitest）。
*   **Static Analysis & Linting**:
    *   Python：`ruff check __init__.py backend/ tests/`。
    *   TypeScript：`cd web_src && npx tsc --noEmit && npm run lint`。
*   **Test Coverage Requirement**: 核心解析模块（`cst.ts`、`nodes.py`、`security.py`、`stateMachine.ts`）分支覆盖率 ≥ 85%。
*   **E2E/Integration（ComfyUI 双模式手工验收清单）**:
    1. 分别在 ComfyUI **Nodes 2.0 开启**与 **Nodes 2.0 关闭** 环境下加载插件，确认节点表面预览图、基础文本框、弹窗按钮渲染正常且不遮挡画布缩放/拖拽。
    2. 执行 CUJ 1–4 全链路：验证工作流保存/重开时 URL 与压缩 base64 回退逻辑、更换预览图不触发下游重跑、单行与跨行虚线框及中文 IME 输入稳定、双层撤销与退出编辑增量翻译正确、带图反推 diff 预览后应用成功。

--------------------------------------------------------------------------------

<!-- Provenance: Indicates initial structural drafting via EGM. -->

*Drafted with EGM*
