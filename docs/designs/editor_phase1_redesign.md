# Phase 1 提示词编辑器核心交互与布局重构

*   **Author:** cpufan
*   **Status:** Proposed
*   **Date:** 2026-12-16

--------------------------------------------------------------------------------

## Overview

本设计针对 `ComfyUI-Visual-Prompt-Editor` 的提示词编辑区域（CodeMirror 6 编辑器宿主及关联状态层），解决软折行、行末输入、光标落点、撤销历史与活动高亮中的结构性缺陷。

核心方案将编辑器从“软折行 + 行中插入译文块 + 鼠标/输入拦截补丁 + 双层撤销栈”的实现模式，重构为接近标准代码编辑器的单行横向滚动模型。每条真实逻辑行横向完整排开，超长行由用户手动回车或点击一次性“自动换行（Wrap Lines）”按钮插入真实换行符；交错译文严格锚定在真实行尾；撤销与重做统一由 CodeMirror 6 原生 `history()` 管理；落光标高亮默认改为柔和背景色并新增同名 Tag 自动高亮。

## The Problem

当前编辑器为了在没有 `\n` 的长串 Tag 软折行（soft-wrap）下逐视觉行对齐显示译文，在逻辑行中间插入了多个 `Decoration.widget({ block: true, side: -1 })`，由此引发以下结构性问题：

1. **行末点击与输入行为反直觉**：软折行视觉行 1 末尾与视觉行 2 第一个 Tag 开头共用同一个字符偏移 `pos`（仅靠光标亲和力 `assoc` 区分）。在软折行行末点击时，光标经常跳到下一行第一个 Tag 的开头并立刻激活该 Tag 的编辑态；行末输入或删除时容易将下一行内容合并至当前行。为此新增的鼠标捕获/重放、临时换行、事务拦截及 `Delete` 拦截代码进一步增加了状态分支与边界故障。
2. **空白区点击失焦**：点击编辑区空白或行尾外侧空白会主动触发 `blur()` 退出编辑态，违背代码编辑器点击空白即就近落光标并保持聚焦随时输入的预期。
3. **Tab 补全误激活后方 Tag**：在已有 Tag 之前通过 Tab 插入候选 Tag 或收藏时，光标落到 `, ` 之后恰好紧贴下一个 Tag 的起始偏移，导致下一个 Tag 立刻进入活动编辑态并弹出悬浮工具栏（编辑器聚焦且 `activeRange != null` 时显示）。
4. **双层撤销栈割裂**：`EditStateMachine` 维护了一套独立于 CodeMirror `history()` 的文档快照撤销栈，离开当前活动范围即强制压缩成整篇快照，导致 `Ctrl+Z` 行为分裂且丢失光标位置。
5. **落光标反馈噪点高且缺少重复词提示**：活动范围默认使用 `1.5px dashed` 蓝色虚线框，视觉干扰强；同名 Tag 高亮仅在手动拖选 ≥2 字符时触发，纯落光标时无法识别文档中重复出现的 Tag。

## Goals

*   **G1 — 零行中切裂的单行布局与行尾译文**：关闭全局软折行，超宽行横向滚动；无论单行包含纯 Tag、多句自然语言还是混排内容，每条逻辑行最多只在真实行尾（`line.to`）挂载 1 个译文 widget，移除软折行与鼠标拦截补丁。
*   **G2 — 安全、可撤销的一键“自动换行”**：提供一次性“自动换行（Wrap Lines）”按钮，按当前编辑器可视列宽在超长 Tag 行的逗号边界折行，并将多句自然语言行按 CST 句子边界拆为每句一行，不从单条自然语言句子中间切断，且作为单次独立撤销步。
*   **G3 — 统一原生撤销栈、清晰提交边界与完整只读锁**：废除 `EditStateMachine` 双层撤销栈，所有编辑、补全、权重调整、静音（包裹 `/* ... */` 注释）、格式化、自动换行与收藏插入统一走 CodeMirror 原生 `history()`（支持 `Mod-z` / `Mod-y` / `Mod-Shift-z`）；节点同步与外部翻译各自拥有独立且可控的触发边界；`DIFF_PREVIEW`（AI 改写差异预览模式）及 AI 改写加载期间编辑器与写按钮均锁定为只读。
*   **G4 — 标准代码编辑器光标与补全后状态**：空白区点击由 CodeMirror 原生定位光标并保持聚焦（同时不破坏译文文本拖选复制）；Tab 补全插入后保持聚焦且清除活动范围，不误激活后方 Tag。
*   **G5 — 低视觉干扰的落光标语义反馈**：保留 `dashed` 作为设置可选项，将默认活动范围样式改为柔和背景高亮；新增基于 CST 归一化的落光标同名 Tag 自动高亮（区分活动 Tag 与被动重复 Tag 的视觉层级），保持现有悬浮工具栏触发方式不变。

## Non-Goals

*   **NG1**：不重写自动补全引擎、不改变词典/收藏排序算法，也不新增补全弹窗的详情面板或 Ghost Text（归属 Phase 2/3）。
*   **NG2**：不新增 Tag 级编辑快捷键（如跳 Tag、换位、快捷键调权/静音、多光标）（归属 Phase 2/3）。
*   **NG3**：不引入完整 Prompt 语法着色、波浪线诊断或底部状态栏（归属 Phase 2/3）。
*   **NG4**：不改变后端 ComfyUI 节点对提示词文本的解析、执行或序列化格式。

## Open Questions

当前无未决阻塞问题。

--------------------------------------------------------------------------------

## Critical User Journeys (CUJs)

### CUJ 1: 超长单行 Tag 的阅读、行末输入与一键自动换行

*   **Given**：用户打开编辑器，文档包含一条无 `\n` 的超长 Tag 提示词（宽度超过当前编辑区视口），且已开启行内交错译文。
*   **When**：
    1. 用户点击该行右侧空白或拖动横向滚动条到行尾并继续输入新 Tag；
    2. 用户点击工具栏的“自动换行”按钮；
    3. 用户在折行后的第一行末尾点击空白区域并输入新 Tag；
    4. 用户按一次 `Ctrl+Z`。
*   **Then**：
    1. 超长行横向完整排开并对齐显示译文，点击行尾空白光标落在该行末尾且保持聚焦，输入不影响其他行；
    2. 点击“自动换行”后，超长 Tag 行按逗号边界拆分为多条真实逻辑行，每条逻辑行下方对齐显示对应译文；
    3. 在第一行末尾点击与输入完全留在第一行，光标不跳到第二行第一个 Tag 开头，也不会将第二行内容合并至第一行；
    4. 按一次 `Ctrl+Z` 可将整次自动换行作为单次原子操作撤回。

### CUJ 2: 多句自然语言与单条超长句的自动换行安全

*   **Given**：文档包含一行两句英文（`Sentence A. Sentence B.`）以及一行单条超长英文句（220 字符，仅末尾一个句号）。
*   **When**：用户处于普通编辑态查看译文，随后点击一次“自动换行”按钮。
*   **Then**：
    *   点击前：两句在同一行时不自动拆行，该行行尾下方显示合并后的完整译文；横向滚动阅读 220 字符单句时，其行尾译文贴附视口左侧保持可读；
    *   点击后：含多个句子的行按 CST 句子边界拆为每句一行；单条超长句不从句中切断，保持单行横向滚动，译文解析保持完整句子。

### CUJ 3: 行中 Tab 补全后不误激活下一个 Tag

*   **Given**：文档为 `1girl, bl|solo`，补全列表高亮 `blue eyes`。
*   **When**：用户按下 `Tab` 键采纳 `blue eyes`。
*   **Then**：文本变为 `1girl, blue eyes, |solo`，编辑器保持聚焦，光标停在 `, ` 之后，当前活动范围清空（`activeRange = null`），`solo` 不进入活动高亮态，悬浮工具栏不跳到 `solo` 上方。

### CUJ 4: 统一撤销栈与落光标同名 Tag 高亮

*   **Given**：文档包含 `(1girl:1.2), blue eyes, solo, 1girl`，用户使用默认外观设置打开编辑器。
*   **When**：
    1. 用户将光标点入 `1girl` 内部（不拖选文字）；
    2. 用户通过悬浮工具栏将权重调高，再手动输入几个字符，然后连续按 `Ctrl+Z` / `Ctrl+Shift+Z`。
*   **Then**：
    1. `1girl` 显示无边框柔和背景高亮，同时文档中的 `(1girl:1.2)` 以次级重复 Tag 样式自动高亮，悬浮工具栏按既有逻辑（聚焦且 `activeRange != null`）出现；
    2. 连续撤销按真实操作顺序逐次退回（离散调权为独立撤销步）并恢复光标位置，重算有效活动范围；撤销/重做后本地缓存译文即时刷新，外部翻译经防抖后更新，节点文本同步刷新。

### CUJ 5: 只读锁定、未失焦节点同步与译文拖选复制

*   **Given**：编辑器处于打开状态，文档包含已翻译的 Tag 行与句子行。
*   **When**：
    1. 用户在编辑器内输入新字符后，不点击失焦、等待 200ms 直接触发运行或关闭弹窗；
    2. 用户用鼠标在译文行内拖选文字并按 `Ctrl+C`；
    3. 用户触发 AI 改写进入加载态或 `DIFF_PREVIEW` 差异预览态。
*   **Then**：
    1. 节点文本在停止输入 150ms 后（或关闭弹窗瞬间）同步最新内容，且未失焦输入期间不提前触发外部翻译 API；
    2. 译文文本可正常拖选复制，编辑器光标位置不发生移动；
    3. AI 改写加载态与 `DIFF_PREVIEW` 期间编辑器与顶部写按钮、左侧快捷编辑栏（`LeftRail`）全部只读锁定，无法修改底层文档。

--------------------------------------------------------------------------------

## Technical Plan (Architecture)

### 1. 整体数据流与职责边界

新架构将编辑器拆为四个职责单一的层次：**CodeMirror 6 权威状态层**（文档、选区、原生撤销栈、`activeRangeField`、`decorationsField`、只读锁）、**极简 `CommitTracker`**（仅管理外部翻译提交边界与 IME 组字状态）、**纯函数格式化层**（`formatter.ts`）以及 **Vue 宿主壳层**（`EditorModal.vue`、设置抽屉与 `LeftRail` 左侧单 Tag 快捷编辑栏）。

```text
+-----------------------------------------------------------------------+
|                         EditorModal.vue (Vue Shell)                   |
|  Header [Undo/Redo] [Wrap Lines]  |  Floating Toolbar  |  LeftRail    |
+-------------------+---------------+--------------------+--------------+
                    | unified editor commands            | live edit
                    v                                    v
+-----------------------------------------------------------------------+
|                  VisualPromptCmEditor (cmEditor.ts)                   |
|                                                                       |
|  [CM6 EditorState - Single Source of Truth]                           |
|   - doc & selection (horizontal scroll, NO lineWrapping)              |
|   - history() + isolateHistory("full") + addToHistory(false)          |
|   - readOnlyComp (DIFF_PREVIEW & AI loading lock)                     |
|   - activeRangeField (sole source of truth for active range)          |
|   - decorationsField (active highlight + CST duplicate tag matches)   |
|   - interleavedTranslationsField (max 1 widget per line.to + \n map)  |
|   - selectionMatchPlugin (substring match on !sel.empty)              |
|   - Annotations: commitReasonAnnotation, skipActiveRangeSyncAnnotation|
|                                                                       |
|  [Single updateListener Observer]                                     |
|   - syncs history availability, debounced doc sync, activeRange,      |
|     and drives CommitTracker (committedText, isComposing)             |
+-------------------+-----------------------------------+---------------+
                    | docChanged (150ms debounce/flush) | onCommit(...)
                    v                                   v
         ComfyUI Node onTextSync             TranslationController
```

### 2. 单行横向布局与行尾合并译文

*   **移除全局软折行与行中切裂补丁**：禁用全局 `lineWrapping`，编辑区采用横向滚动；文末下方空白点击由 CodeMirror 原生落光标并保焦。移除软折行衍生的鼠标捕获重放、空白区主动 `blur()`、临时换行与 `transactionFilter` 软折行拦截（保留三击选中当前活动范围逻辑、译文区域不移动光标的拖选复制保护，以及防止中文输入法确认时吞掉行尾真实 `\n` 的底层保护）。
*   **每条逻辑行最多 1 个行尾译文 Widget**：每条逻辑行的译文统一锚定在真实行尾 `line.to`（`side: 1`）：
    *   **纯 Tag 行**：按逻辑行实际内容宽度坐标系对齐每个 Tag 译文；单个 span 离屏测量返回 `null` 时跳过或延后测量，不使整行降级。
    *   **纯句子行（含同行多句）**：同行多个句子的译文按顺序合并为单块渲染，不在行中切裂 `.cm-line`。
    *   **混排行（Tag + 句子同行）**：通过双段式行尾 widget 先渲染对齐 Tag 译文条、再紧接句子译文块。
    *   **横向滚动可见性与视口补测**：句子译文块采用纯 CSS `position: sticky; left: 0` 配合可视宽度约束，横向滚动超长句时保持贴附视口左侧；垂直滚动新进入视口的未测量行通过 `requestMeasure` 异步批量补测；保留针对真实 `\n` 插入与删除的行尾锚点重映射（防止行尾按 Enter 时上一行译文跳到新空行下方，或删 `\n` 合并行时译文堆叠）。
    *   **外部翻译加载态**：等待外部翻译返回期间（`pending === true`），译文占位直接渲染与目标行高一致的轻量 CSS Skeleton 呼吸条（仅动画 `opacity`），避免布局跳动与重绘回流。

### 3. 一次性“自动换行（Wrap Lines）”能力

*   **复用现有格式化骨架**：与 `formatPromptText` 共用 `formatter.ts` 的 CST 逻辑行分组与注释/静音保护逻辑，避免维护两套易漂移的排版管线。
*   **视觉列宽与边界不变量**：内置视觉列宽计算（CJK 与全角字符计 2 列，ASCII 计 1 列），调用方按当前编辑区可视宽度与默认字符宽度估算目标列宽上限：
    *   **空行与跨行 `/* ... */` 注释**：原样保留不拆行。
    *   **纯 Tag 行**：视觉列宽未超上限时原样保留（不改动内部空格与逗号）；超宽时按逗号边界折行，中间折出行保留尾逗号，末行保持原行尾逗号状态；单个超宽 Tag 独占一行不截断。
    *   **多句自然语言行**：点击“自动换行”时，同一行含 2 个及以上 CST `SENTENCE` 节点即按句子边界拆为每句一行；**单条句子无论长度不从句中切断**。
    *   **混排行（Tag + 句子）**：仅在超宽或含多句时拆为 Tag 段行（补尾逗号防粘连）与句子段行，再分别应用上述规则。
    *   **幂等与原子撤销**：已满足规则的文本再次点击输出不变且不产生多余撤销记录；有变更时以单次独立历史事务提交。

### 4. 统一原生撤销栈、`CommitTracker` 与只读锁

*   **单一撤销栈与统一写入口**：废除 `EditStateMachine` 双层快照撤销栈，全部交互编辑、离散命令（补全、收藏插入、调权、静音、删除、格式化、自动换行、Diff 应用）统一经 `VisualPromptCmEditor` 封装派发，离散命令标记为独立历史分组；非用户显式编辑（外部重载 `setText`、失焦自动补逗号后空格）标记为不入撤销历史。`LeftRail` 实时编辑派发局部变更，与连续键入自然合并历史。
*   **Annotation 驱动的极简 `CommitTracker`**：移除 `suppressDocEvent` 与 `CommitTracker` 中镜像的 `activeRange`/`selectionStack`；`activeRangeField` 成为唯一权威源，`selectionStack` 归属编辑器自身。`CommitTracker` 仅追踪 `committedText` 与 `isComposing`，由唯一的 `updateListener` 结合事务 `Annotation` 与 `activeRange` 变化统一驱动。
*   **同步与翻译边界分离**：节点文本同步（`onTextSync`）由文档变更 150ms 防抖触发（关闭/卸载前立即 flush）；外部翻译（`translateOnCommit`）仅在 `CommitTracker` 提交边界触发，其中 `undo`/`redo` 路径本地缓存命中即时刷新、外部翻译请求增加 300ms 防抖，并在撤销/重做后基于新 CST 重算有效 `activeRange`。
*   **双层只读锁定**：在 `DIFF_PREVIEW` 或 AI 改写加载（`llmLoading && !ai.tagger`）期间，同时通过 CM6 `EditorState.readOnly`、编辑器命令入口门控与 Vue 工具栏/`LeftRail` 禁用态拦截全部写操作。

### 5. Tab 补全退出活动态与落光标双层高亮

*   **Tab 补全防重激活**：采纳补全或收藏后，编辑器保持聚焦、光标置于插入文本末尾，同时事务附带跳过活动范围重算的 `Annotation` 并显式清空 `activeRange`（同步关闭悬浮工具栏）；后续输入或再次补全从当前光标位置直接开始，不保留旧的 `transactionFilter` 字符拦截补丁。
*   **默认柔和背景与 CST 同名 Tag 高亮**：默认活动范围无边框（`"none"`）并采用柔和圆角背景与极淡内描边（切回 `"dashed"` / `"solid"` 时隐藏内描边避免双描边）。当纯落光标（无拖选）命中 `DICT_TAG` 或 `UNKNOWN_TAG`（排除 `SENTENCE` 与 `MUTE_BLOCK` 静音注释）时，在既有 `decorationsField` 中同批次渲染文档内其他等价归一化键的 Tag（上限 100 条，受“选中高亮相同词”开关控制）；手动拖选 ≥2 字符时保持现有子串匹配高亮。
*   **存量配置兼容**：`word_wrap` 字段改为可选并静默忽略，从设置抽屉移除旧设置项“启用自动换行”勾选框；前后端 `active_inline_border_style` 默认值同步为 `"none"`，已显式保存 `"dashed"` 的用户配置不被覆盖。

--------------------------------------------------------------------------------

## Alternatives Considered

### Alternative A: 在 CodeMirror 内部插入虚拟软换行 `\n`，导出/复制时还原

*   **Pros**：保留软折行的视觉习惯，同时每个视觉行在 CodeMirror 内部都是独立 `.cm-line`，可以避免行中切裂与共用 `pos` 的问题。
*   **Cons**：
    *   窗口缩放或行末继续输入超宽时必须动态重排虚拟 `\n`，容易污染 `Ctrl+Z` 撤销历史或引发光标跳动；
    *   需要在编辑器内部文本、剪贴板 `Ctrl+C` 和 ComfyUI 节点同步之间维护双向映射；
    *   对自然语言长句插入虚拟 `\n` 仍存在拆句风险。
*   **Reason for Rejection**：动态重排与双态文本映射复杂度过高且存在撤销与拆句隐患；关闭软折行 + 横向滚动 + 显式插入真实 `\n` 的“自动换行”按钮更贴近标准代码编辑器的行末光标落点与编辑行为。

### Alternative B: 全局关闭软折行，但对纯自然语言行单独启用 CSS `white-space: pre-wrap`

*   **Pros**：单条超长自然语言句子无需横向滚动即可在视口内完整阅读。
*   **Cons**：当同一文档中存在其他未折行的超长 Tag 行将 `.cm-content` 拉宽时，局部 CSS `pre-wrap` 需要额外的视口宽度约束，且可能与 CodeMirror 的行高表（HeightMap）和水平滚动坐标测量产生边界异常。
*   **Reason for Rejection**：Phase 1 优先消除软折行与局部 `pre-wrap` 引入的行高表和坐标测量边界问题，保持单一布局模型。

### Alternative C: 复用 `selectionMatchPlugin` 的原始子串 `indexOf` 实现落光标同名高亮

*   **Pros**：改动量最小，只需去掉 `if (sel.empty) return Decoration.none` 并在落光标时提取当前词文本即可。
*   **Cons**：子串匹配会把 `red` 误高亮到 `red eyes`、`tired`、`colored` 中，且无法识别 `(1girl:1.2)` 与 `1girl`、`blue_eyes` 与 `blue eyes` 属于同一个等价 Tag。
*   **Reason for Rejection**：按 CST Tag 边界与归一化键匹配（`normalizeTagKey(unwrapWeightShell(...))`）已存在于 `cst.ts`，实现成本低，可避免子串匹配对 `red`/`tired` 的误命中并识别权重壳及下划线/空格变体。

### Alternative D: 保留 `EditStateMachine` 双层撤销栈，仅局部修补同步与光标 bug

*   **Pros**：不需要改造 `EditorModal.vue` 的撤销/重做按钮绑定和 `stateMachine.ts` 现有测试。
*   **Cons**：双层撤销栈是 `Ctrl+Z` 行为分裂（有时撤一字、有时撤整段且丢光标）以及代码中 `suppressDocEvent` 蔓延的根源，继续打补丁只会增加状态机耦合度。
*   **Reason for Rejection**：将撤销/重做交回 CodeMirror 原生 `history()` 并把翻译提交边界拆成极简 `CommitTracker`，能从根源消除双栈不一致。

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **渲染与计算开销**：
    *   移除 `mousemove` 中的 `coordsAtPos` 像素探测与鼠标捕获重放后，鼠标移动不再触发额外布局读取；
    *   落光标同名 Tag 高亮复用已解析的 `lastCst.spans` 执行单次线性扫描（上限 100 条），不触发额外 DOM 测量。
*   **向后兼容与配置安全**：
    *   旧版 `config.json` 中已持久化的 `editor_appearance.word_wrap` 字段保持类型可选并静默忽略，不触发配置反序列化错误；
    *   `active_inline_border_style` 保留 `"dashed"` / `"solid"` / `"none"` 全部枚举值，仅变更默认值为 `"none"`，老用户显式保存的样式不会被覆盖。
*   **外部翻译 API 成本保护**：`translateOnCommit` 严格受 `CommitTracker` 门控，不因 `onTextSync` 改为 150ms 防抖而增加外部翻译 API 调用次数；快速连续 `undo`/`redo` 的外部翻译请求经 300ms 防抖合并并取消过期在途请求。

--------------------------------------------------------------------------------

## Risks & Limits

1. **超长提示词的装饰与测量上限**：千级 Tag 文档若全量生成同名高亮或全量测量离屏行会拖慢渲染。**缓解**：同名 Tag 装饰硬上限 100 条；`viewportChanged` 仅对尚未测量的新进入视口行通过 `requestMeasure` 异步批量补测，外观或容器宽度变更时统一清空行缓存。
2. **外部翻译耗时与快速撤销引发的 API 突发 / 界面跳动**：连续按 `Ctrl+Z` 可能密集触发未命中缓存的外部翻译，且网络等待期间译文区域可能出现空白或闪烁。**缓解**：本地词典与已缓存译文即时刷新不防抖；未命中缓存的 `undo`/`redo` 外部请求增加 300ms 防抖并取消过期在途请求；真正处于网络等待态（`pending === true`）的条目在原位置显示固定行高的轻量 CSS Skeleton 占位条（仅动画 `opacity`、响应 `prefers-reduced-motion`），降低视觉跳动且零重排开销（多行长句译文返回折行时允许一次高度重算）。
3. **横向滚动下 `position: sticky` 的容器约束与超长单句体验**：单条 200+ 字符自然语言句子不切断仍需横向滚动阅读；若 `.cm-scroller` 与 `.vpe-cm-trans-line` 之间存在 `overflow: hidden` 祖先节点，会导致 `position: sticky; left: 0` 失效。**缓解**：在 `styles.css` 显式核对祖先容器不为 `overflow: hidden`，并通过 `--vpe-viewport-width` 约束句子译文宽度，确保横向滚动时译文贴附视口左侧。
4. **离屏 `coordsAtPos === null` 导致对齐失效**：超宽行中部分远端 Tag 处于视口外时 `coordsAtPos` 可能返回 `null`。**缓解**：单项返回 `null` 时跳过该项或延后测量，不再使整行退化为无对齐拼接文本。
5. **只读态编程式写入泄漏与历史污染**：`EditorState.readOnly.of(true)` 仅阻止用户输入，不阻止编程式 `view.dispatch`；外部重载 `setText` 或失焦自动补逗号后空格若进入 `history()` 会污染撤销栈。**缓解**：只读态在命令入口与 Vue UI 层同步拦截；非用户显式变更统一附带 `Transaction.addToHistory.of(false)`。

--------------------------------------------------------------------------------

## Future Improvements

*   **Phase 2（输入提示与键盘流）**：迁移至 `@codemirror/autocomplete` 实现上下文感知补全（词中整词替换、括号内不加逗号、`<lora:...>` Snippet 补全），新增 Tag 级快捷键（`Alt+←/→` 跳 Tag、`Alt+↑/↓` 换位、`Ctrl+↑/↓` 调权、`Ctrl+/` 静音、多光标 `Ctrl+D`）及底部状态栏。
*   **Phase 3（Prompt 语言服务）**：完整 Prompt 语法着色、实时诊断波浪线（未闭合括号、重复词 Quick Fix）、行内 Ghost Text 与 CLIP 75-Token 分段指示。

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### Incremental Phases & Checkpoints

*   **Phase 1（配置默认值与 `wrapLongLines` 纯函数）**：修改 `web_src/src/types.ts`、`backend/storage.py`、`web_src/src/parser/formatter.ts`、`web_src/tests/formatter.test.ts`。
    *   **Checkpoint 1**：`cd web_src; npx vitest run tests/formatter.test.ts` 全绿；根目录执行 `python -m py_compile backend/storage.py` 无报错。
*   **Phase 2（`CommitTracker` 精简与 CM6 原生撤销栈/只读锁）**：修改 `web_src/src/editor/stateMachine.ts`、`web_src/src/editor/cmEditor.ts`（撤销栈、Annotation、只读锁、统一写入口）、`web_src/tests/stateMachine.test.ts`。
    *   **Checkpoint 2**：`cd web_src; npm run typecheck` 通过；`npx vitest run tests/stateMachine.test.ts` 全绿。
*   **Phase 3（单行布局、行尾合并译文、Tab 修复、同名高亮与单测）**：修改 `web_src/src/editor/cmEditor.ts`（移除软折行补丁、行尾合并译文、Tab 退出活动态、`decorationsField` 同名高亮）、新增 `web_src/tests/editorPhase1.test.ts`。
    *   **Checkpoint 3**：`cd web_src; npm run typecheck` 通过；`npm test` 全绿。
*   **Phase 4（Vue 宿主、样式、多语言与文档同步）**：修改 `web_src/src/components/editor/EditorModal.vue`、`web_src/src/components/editor/SettingsDrawer.vue`、`web_src/src/styles.css`、`locales/en/main.json`、`locales/zh/main.json` 及模块 `DESIGN.md`/`DESIGN.zh.md`、`README.md`/`README.cn.md`。
    *   **Checkpoint 4**：`cd web_src; npm run build`、`npm run typecheck`、`npm test` 全绿；完成手动 E2E 验证（CUJ 1–5）。

### Target Files to Create/Modify

#### 1. `web_src/src/types.ts` (Modify)
*   **Type / Scope**: TypeScript 共享类型与默认配置
*   **Proposed Changes**:
    *   将 `EditorAppearanceConfig.word_wrap` 改为可选字段 `word_wrap?: boolean`（注释标注已弃用、加载时静默忽略）。
    *   将 `DEFAULT_EDITOR_APPEARANCE.active_inline_border_style` 从 `"dashed"` 更新为 `"none"`；将 `DEFAULT_EDITOR_APPEARANCE.word_wrap` 设为 `false`。
    *   保留 `ActiveInlineBorderStyle = "dashed" | "solid" | "none"`。

#### 2. `backend/storage.py` (Modify)
*   **Type / Scope**: Python 后端默认配置
*   **Proposed Changes**:
    *   将 `DEFAULT_CONFIG["editor_appearance"]["active_inline_border_style"]` 从 `"dashed"` 改为 `"none"`。
    *   将 `DEFAULT_CONFIG["editor_appearance"]["word_wrap"]`（L40）从 `True` 改为 `False`，保持前后端默认值一致；读取旧 `config.json` 时忽略 `word_wrap` 键且不抛异常。

#### 3. `web_src/src/parser/formatter.ts` (Modify)
*   **Type / Scope**: 提示词格式化与自动换行纯函数模块
*   **Proposed Changes**:
    *   抽取内部共享的 CST 逻辑行分组 helper（复用 `formatPromptText` 的逐行遍历、空行保留、Tag/句子连续段分组及 `MUTE_BLOCK` / `/* ... */` 注释保护），由 `formatPromptText` 与 `wrapLongLines` 共用。
    *   新增内部纯函数 `visualColWidth(text: string): number`（CJK 与全角字符计 2 列，其余 ASCII 计 1 列）。
    *   新增导出接口 `WrapLongLinesOptions { maxChars: number; autoSpaceAfterComma?: boolean }`（`autoSpaceAfterComma` 默认 `true`）与导出函数 `wrapLongLines(text: string, dictKeys: Set<string>, options: WrapLongLinesOptions): string`：
        *   保留原有空行与跨行 `/* ... */` 注释块不拆行；
        *   纯 Tag 行：若 `visualColWidth(line) <= maxChars` 原样返回；超宽时按逗号边界累积拆行，中间折出行保留尾逗号，末行保持原行尾逗号状态，单个超宽 Tag 独占一行不截断；
        *   多句自然语言行（同行含 ≥2 个 `SENTENCE` span）：按 `parsePromptCst` 解析出的句子边界拆为每句一行；单条句子无论长度不从句中切断；
        *   混排行（Tag + 句子）：仅在 `visualColWidth(line) > maxChars` 或含 ≥2 个 `SENTENCE` 时拆分为 Tag 段行（补尾逗号防粘连）与句子段行，再分别应用上述规则；
        *   保证幂等性：已满足规则的文本返回与输入一致的字符串。

#### 4. `web_src/src/editor/stateMachine.ts` (Modify)
*   **Type / Scope**: 外部翻译提交边界追踪器
*   **Proposed Changes**:
    *   将导出类 `EditStateMachine` 重命名为 `CommitTracker`（同步更新 `cmEditor.ts`、`EditorModal.vue`、`stateMachine.test.ts` 导入）。
    *   移除 `undoStack`、`redoStack`、`maxHistory`、`canUndoDocument()`、`canRedoDocument()`、`undoDocument()`、`redoDocument()`、`activeRange`、`selectionStack`、`enterDiffPreview()`、`exitDiffPreview()`、`applyDiscreteCommand()`。
    *   保留并钉死极简接口：
        *   `constructor(initialText: string, dictKeys: Set<string>)`
        *   `onCommit(listener: CommitListener): () => void`
        *   `setDictKeys(keys: Set<string>): void`
        *   `setComposing(composing: boolean): void`
        *   `resetBaseline(text: string): void`
        *   `commitIfDirty(text: string, cst: PromptCst, reason: CommitReason): boolean`（追踪 `committedText` 与 `isComposing`，文本未变或正在 IME 组字时不触发）。

#### 5. `web_src/src/editor/cmEditor.ts` (Modify)
*   **Type / Scope**: CodeMirror 6 核心编辑器封装
*   **Proposed Changes**:
    *   **导入补充**：从 `@codemirror/commands` 补充导入 `isolateHistory`、`undoDepth`、`redoDepth`；从 `../parser/cst` 补充导入 `normalizeTagKey`；从 `./stateMachine` 导入 `CommitTracker`。
    *   **关闭软折行与清理补偿代码**：
        *   移除 `wordWrapComp`、`EditorView.lineWrapping`、`activeLineSlicesPlugin`、`TrailingBlankLineWidget`、`blankLineField` 中的尾部虚拟空行逻辑、`tailHoverEl` / `onScrollerMouseMove` / `onScrollerMouseLeave`、`tempNewlinePos` / `cleanupUnusedTrailingNewline`、`replayingMouseClick`。
        *   移除 `onEditorMouseDownCapture` 中的软折行行尾重放与空白区 `blur()`；明确保留三击选中当前活动范围逻辑（`event.detail === 3`）以及 `.vpe-cm-trans-wrap` 的 `mousedown` 保护（**仅调用 `event.stopPropagation()`，不调用 `event.preventDefault()`**，以允许 Tag 与句子译文均支持原生拖选复制且不移动光标）。
        *   移除 `EditorView.domEventHandlers.focus`（L1192–1222）与 `updateListener` `else if (update.selectionSet)`（L1285–1312）中对 `tailHoverEl`、`replayingMouseClick`、`tempNewlinePos` 和 `atMidLineInterleavedBreak` 的残留引用。
        *   移除 `EditorState.transactionFilter` 中的 Case A/B/C 与 `Delete` 拦截逻辑；保留防止中文 IME 组合确认时误删行尾真实 `\n` 的底层保护并补充注释说明触发条件。
        *   移除 `decorationsField` 中的行中 widget 截断逻辑；精简 `interleavedTranslationsField` 自定义锚点重映射——移除软折行 `nonNewlineChangeEnds` 分支，保留真实 `\n` 插入时的 `preNewlineAnchors` 固定逻辑与删除 `\n` 时的 `deletedNewlineBoundaryAnchors` 合并行去重逻辑。
    *   **行尾合并译文与横向滚动测量**：
        *   重写 `refineSoftWrappedTagLines` 为 `buildLineEndTranslations`：每条逻辑行最多产出 1 个锚定在 `doc.line(lineNum).to`（`side: 1`）的 `InterleavedTranslationWidget`。
        *   扩展 `InterleavedTranslationPlacement` 与 `InterleavedTranslationWidget`：新增 `sentenceText?: string`、`sentencePending?: boolean`，使混排行可在同一 widget 内先渲染 `.vpe-cm-trans-aligned` 再渲染 `.vpe-cm-trans-line`；同步更新 `eq()`、`estimatedHeight` 与 `dispatchPlacementsIfChanged` 签名；同行多句译文按语言自然拼接。
        *   扩展 `normalizeAppearance()`（L534–549）保留 `trans_tag_font_size`，在 `setAppearance()` 的 `layoutChanged` 中纳入 `trans_tag_font_size`；`measureTransTextWidth` 改用 `this.appearance.trans_tag_font_size ?? 11.5`。
        *   `computeAlignedTagItems` 以逻辑行实际内容宽度为坐标系，单项 `coordsAtPos === null` 时跳过/延后测量而非整行降级；维护 `measuredLines: Set<number>`，在 `update.viewportChanged` 时通过 `view.requestMeasure` 异步批量补测未测量行（外观或宽度变更时清空缓存）。
        *   在初始化、既有 `ResizeObserver` 回调及 `update.geometryChanged` 中将 `scrollDOM.clientWidth` 写入容器 CSS 变量 `--vpe-viewport-width`。
    *   **统一原生撤销栈、Annotation 与只读锁**：
        *   移除 `suppressDocEvent` 标志位；定义 `commitReasonAnnotation = Annotation.define<CommitReason>()` 与 `skipActiveRangeSyncAnnotation = Annotation.define<boolean>()`。
        *   Keymap 绑定 `Mod-z` → `undo`、`Mod-y` 与 `Mod-Shift-z` → `redo`；暴露 `undo()` / `redo()`，在 `updateListener` 中通过 `undoDepth(state) > 0` / `redoDepth(state) > 0` 触发 `onHistoryChange(canUndo, canRedo)`。
        *   新增 `readOnlyComp = new Compartment()` 与 `setReadOnly(readOnly: boolean)`，并在所有写命令入口检查只读态以拦截编程式写入。
        *   将 `replaceDocSilently` 重构为 `replaceDocDiscrete(text: string, reason: CommitReason)`（附带 `isolateHistory.of("full")` + `commitReasonAnnotation.of(reason)`）；新增 `insertFavoriteText(text: string)` 收口收藏管理器插入；`toggleMuteActive`、`adjustWeightActive`、`deleteActive` 改为最小范围变更 `{ from: active.from, to: active.to, insert }` 并附带 `isolateHistory.of("full")` + `commitReasonAnnotation`。
        *   外部初始化/切换节点调用 `setText` 以及 `maybeInsertSpaceAfterBareComma()` 附带 `Transaction.addToHistory.of(false)`（`setText` 同步调用 `commitTracker.resetBaseline(text)`）；`replaceActiveRangeLive` 派发局部变更不加 `isolateHistory`。
        *   新增 `onDocChange?: (text: string) => void` 回调；`updateListener` 检测 `tr.isUserEvent("undo") || tr.isUserEvent("redo")` 时重解析 CST 重算 `activeRange`（无合法 span 则置 `null`），本地缓存译文即时刷新，外部翻译请求经 300ms 防抖后通知 `CommitTracker`。
        *   将语义选区扩缩栈 `selectionStack` 归属至 `VisualPromptCmEditor` 实例。
        *   新增 `wrapLongLines(autoSpaceAfterComma = true): boolean`，使用 `Math.max(40, Math.min(140, Math.floor((scrollDOM.clientWidth - gutterWidth - 24) / (this.view.defaultCharacterWidth || 8.5))))` 计算 `maxChars`，调用 `formatter.ts` 的 `wrapLongLines`，有变化时以单次 `replaceDocDiscrete(next, "discrete_command")` 应用。
    *   **Tab 补全修复**：
        *   `applyAutocompleteItem` 与 `applyFavoriteItem` 插入文本后保持聚焦并将光标置于 `from + insertText.length`，事务附带 `skipActiveRangeSyncAnnotation.of(true)`、`isolateHistory.of("full")` 与 `commitReasonAnnotation.of("discrete_command")`，显式派发 `setActiveRangeEffect.of(null)`；`updateListener` 检测到 `skipActiveRangeSyncAnnotation` 时跳过 `findActiveSpanAtPos` 并保持 `activeRange = null`。
    *   **`decorationsField` 扩展 CST 同名 Tag 自动高亮**：
        *   新增 `setDuplicateRangesEffect` 与 `duplicateRangesField`，在 `syncDecorations()` 中当 `selection.main.empty`、启用 `appearance.highlight_selection_matches` 且 `activeRange` 命中 `DICT_TAG` 或 `UNKNOWN_TAG` 时，利用已解析的 `this.lastCst.spans` 按 `normalizeTagKey(unwrapWeightShell(span.rawText).inner)` 收集等价 Tag 范围（上限 100 条），与 `setActiveRangeEffect` 同批次派发并在 `decorationsField` 中施加 `.vpe-cm-duplicate-tag` 装饰；`!selection.main.empty` 时沿用 `selectionMatchPlugin` 子串高亮。
    *   **导出纯辅助函数供 Node 单测**：导出 `computeDuplicateTagRanges`、`remapInterleavedAnchors`、`estimateMaxCols`、`buildLineEndTranslations`（或核心纯函数）。

#### 6. `web_src/src/components/editor/EditorModal.vue` (Modify)
*   **Type / Scope**: 编辑器模态框 Vue 宿主
*   **Proposed Changes**:
    *   更新 `CommitTracker` 导入；在顶部 Header 工具栏格式化按钮旁新增“自动换行”按钮（使用 `@lucide/vue` 的 `WrapText` 图标，文案键 `wrap_long_lines_btn`，tooltip 键 `wrap_long_lines_tooltip`，只读态置为 `disabled`），点击调用 `editor.wrapLongLines(...)`。
    *   Undo/Redo 按钮状态由 `onHistoryChange(canUndo, canRedo)` 驱动，点击调用 `editor.undo()` / `editor.redo()`，只读态置为 `disabled`。
    *   监听 `() => Boolean(activeDiff.value) || (llmLoading.value && !ai.tagger)` 调用 `editor.setReadOnly(...)`，并同步禁用顶部写按钮与 `LeftRail` 实时编辑入口。
    *   改造 `applyFormattedTextAndTranslate`、`onApplyDiff` 改调 `editor.replaceDocDiscrete(...)`；改造 `onInsertFavoriteFromManager` 改调 `editor.insertFavoriteText(...)`（移除直接调用 `editor.view.dispatch`）。
    *   将 `onTextSync` 改为在 `onDocChange` 时 150ms 防抖同步（弹窗关闭与组件卸载前立即 flush），`translateOnCommit` 保持由 `CommitTracker.onCommit` 触发。
    *   将 `active_inline_border_style` 未配置时的兜底默认值改为 `"none"`；保留 `LeftRail` 的 `@token-input` 与 `@composition-start/end` 绑定。

#### 7. `web_src/src/components/editor/SettingsDrawer.vue` (Modify)
*   **Type / Scope**: 编辑器外观设置面板
*   **Proposed Changes**:
    *   移除 `word_wrap` 勾选框 UI，并清理 `syncFromConfig`（L311）与 `buildSettingsPatch`（L438）中对 `word_wrap` 的读写，避免写回弃用键。
    *   保留 `ACTIVE_INLINE_BORDER_OPTIONS` 中的 `"dashed"` / `"solid"` / `"none"` 三选项，将兜底默认值从 `"dashed"` 改为 `"none"`。

#### 8. `web_src/src/styles.css` (Modify)
*   **Type / Scope**: CodeMirror 编辑器与装饰样式
*   **Proposed Changes**:
    *   为 `.vpe-cm-host .cm-content` 增加 `min-height: 100%; box-sizing: border-box;`。
    *   移除 `.vpe-cm-trailing-blank`、`.vpe-cm-tail-hover`、`.vpe-cm-active-line-slice` 死样式（拆分 L292–293 与 L385–395 合并选择器时**保留 `.cm-activeLine` 与 `.cm-blank-line`**）。
    *   将 `.vpe-cm-active-inline`（L371）的 `--vpe-active-inline-border-style` 兜底值从 `dashed` 改为 `none`；默认无边框态复用 `--vpe-active-inline-bg`（默认浅色 `rgba(37, 99, 235, 0.14)`、深色 `rgba(96, 165, 250, 0.18)`）并通过 `[data-active-border="none"]` 施加内描边 `box-shadow: inset 0 0 0 1px rgba(37, 99, 235, 0.22)`（深色 `rgba(96, 165, 250, 0.26)`），切回 `dashed` / `solid` 时关闭内描边避免双描边。
    *   新增 `.vpe-cm-duplicate-tag` 样式 token：浅色底 `rgba(37, 99, 235, 0.08)` + `1px solid rgba(37, 99, 235, 0.18)`，深色底 `rgba(96, 165, 250, 0.10)` + `1px solid rgba(96, 165, 250, 0.22)`。
    *   为 `.vpe-cm-trans-line` 增加 `position: sticky; left: 0; max-width: calc(var(--vpe-viewport-width, 100%) - 24px);` 并核对 `.cm-scroller` 至 `.vpe-cm-trans-line` 间无 `overflow: hidden`。
    *   升级 `.vpe-cm-trans-tag.is-pending` 与 `.vpe-cm-trans-line.is-pending` 为固定行高（Tag 行 `calc(var(--vpe-trans-tag-font-size, 11.5px) + 6.5px)`，句子行 `min-height: 22px`）的轻量 CSS Skeleton 占位条，使用纯 `opacity` 脉冲动画（`0.45 ↔ 0.85`）并支持 `@media (prefers-reduced-motion: reduce)` 禁用动画。

#### 9. `locales/en/main.json` & `locales/zh/main.json` (Modify)
*   **Type / Scope**: 中英文国际化文案（`web_src/src/i18n.ts` 仅加载器，无需修改）
*   **Proposed Changes**:
    *   新增 `"wrap_long_lines_btn"`：EN `"Wrap Lines"` / ZH `"自动换行"`。
    *   新增 `"wrap_long_lines_tooltip"`：EN `"Wrap long tag lines at commas and split multi-sentence lines (real newlines)"` / ZH `"按逗号折超长 Tag 行，按句末标点拆多句行（插入真实换行，不切断单句）"`。

#### 10. `web_src/tests/formatter.test.ts` (Modify)
*   **Type / Scope**: 单元测试
*   **Proposed Changes**:
    *   新增 `wrapLongLines` 单测套件，覆盖：
        *   纯 Tag 超长行按逗号折行（中间行保留尾逗号、末行保持原尾逗号状态）；
        *   未超宽纯 Tag 行原样保留、单个超宽 Tag 独占一行不截断；
        *   多句自然语言行按 CST 句子边界拆为每句一行；
        *   单条 220+ 字符超长句不从句中切断；
        *   CJK 视觉列宽折行验证；
        *   Tag+句子混排行（短行保留 vs 超宽/多句拆分补尾逗号）；
        *   空行与跨行 `/* ... */` 注释保留；
        *   多次调用幂等性验证。

#### 11. `web_src/tests/stateMachine.test.ts` (Modify)
*   **Type / Scope**: 单元测试
*   **Proposed Changes**:
    *   移除已废除的双层 `undoDocument`/`redoDocument` 与 `activeRange`/`selectionStack` 用例，更新为验证 `CommitTracker` 的 `commitIfDirty`、`resetBaseline`、`setComposing`（IME 抑制）、空变化不触发与 `range_exit`/`esc`/`blur`/`discrete_command`/`undo`/`redo` 边界。

#### 12. `web_src/tests/editorPhase1.test.ts` (Create)
*   **Type / Scope**: 纯 Node 环境 Vitest 单元测试（不新增 `jsdom`/`happy-dom` 依赖）
*   **Proposed Changes**:
    *   基于 CM6 `EditorState` 与 `cmEditor.ts` 导出的纯辅助函数，分项覆盖：
        *   CM6 统一原生撤销栈（连续打字 + 离散命令 `isolateHistory.of("full")` + `addToHistory.of(false)` + `undoDepth`/`redoDepth`）；
        *   Tab 补全事务附带 `skipActiveRangeSyncAnnotation` 后保持 `activeRange === null`；
        *   `computeDuplicateTagRanges`（`(1girl:1.2)` 与 `1girl` 等价、排除 `red` 误中 `tired`、排除 `SENTENCE` 与 `MUTE_BLOCK`、上限 100 条）；
        *   `remapInterleavedAnchors`（行尾插入真实 `\n` 时原行尾译文留在 `\n` 前、删除 `\n` 合并行时去重）；
        *   `buildLineEndTranslations`（多句同行与 Tag+句子混排仅产出 1 个行尾 placement）；
        *   `EditorState.readOnly` 锁定行为验证。

#### 13. `web_src/src/editor/DESIGN.md`, `web_src/src/editor/DESIGN.zh.md`, `web_src/src/parser/DESIGN.md`, `web_src/src/parser/DESIGN.zh.md`, `README.md`, `README.cn.md` (Modify)
*   **Type / Scope**: 模块设计文档与对外文档同步
*   **Proposed Changes**:
    *   更新编辑器与解析器目录的 `DESIGN.md` / `DESIGN.zh.md`，反映无软折行单行布局、行尾合并译文、CM6 原生 `history()` + `CommitTracker`、`wrapLongLines` 接口及新不变量。
    *   更新根目录 `README.md` / `README.cn.md`，移除旧版“Word Wrap 开关”和“Dual-tier undo”说明，补充“自动换行”按钮与统一原生撤销说明。

### Verification Plan

*   **Compilation/Build**: 在 `web_src` 目录执行 `npm run build`（退出码 0，无构建错误）。
*   **Static Analysis & Typecheck**:
    *   在 `web_src` 目录执行 `npm run typecheck`（`vue-tsc --noEmit` 退出码 0，零类型错误）；
    *   在仓库根目录执行 `python -m py_compile backend/storage.py`（退出码 0，无语法错误）。
*   **Unit Tests**: 在 `web_src` 目录执行 `npm test`（`vitest run` 全部通过，包括 `formatter.test.ts`、`stateMachine.test.ts`、`cst.test.ts` 与新增的 `editorPhase1.test.ts`）。
*   **Manual E2E Verification (CUJ 1–5)**:
    1. 输入无 `\n` 的 30+ Tag 长串：验证出现横向滚动条且不发生软折行、行尾空白点击光标留在行末且保持聚焦；点击“自动换行”按钮后按逗号折行并每行下方对齐显示译文；按一次 `Ctrl+Z` 整次折行作为单步完整撤回。
    2. 输入同行两句英文（`Sentence A. Sentence B.`）与一条 220 字符单句：验证未点击前同行两句在行尾合并显示译文、横向滚动 220 字符单句时译文贴附视口左侧可读；点击“自动换行”后两句拆为两行、220 字符单句保持单行不被切断。
    3. 在 `1girl, bl|solo` 处按 Tab 补全 `blue eyes`：验证光标停在 `, ` 后、编辑器保持聚焦、`solo` 无活动高亮且不弹出悬浮工具栏。
    4. 在 `(1girl:1.2), blue eyes, solo, 1girl` 中落光标到 `1girl`：验证默认无边框浅蓝柔和背景高亮 + `(1girl:1.2)` 次级同名高亮；验证设置面板切回 `dashed` 渲染 1.5px 虚线框且无双层描边；验证每次 `Ctrl+Z` / `Ctrl+Shift+Z` 按真实顺序回退单次离散调权或单次连续输入段，且外部翻译等待期间显示固定高度 Skeleton 占位条。
    5. 验证未失焦输入 200ms 后节点文本自动同步、译文区域可拖选复制且不移动光标、AI 改写加载与 `DIFF_PREVIEW` 期间编辑器与顶部写按钮/`LeftRail` 均处于只读态。

--------------------------------------------------------------------------------

*Drafted with EGM*
