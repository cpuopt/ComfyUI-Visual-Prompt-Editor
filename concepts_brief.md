# Phase 1 提示词编辑器核心交互与布局重构

* **Author:** cpufan
* **Date:** 2026-12-16

## Overview

面向 `ComfyUI-Visual-Prompt-Editor` 的提示词编辑区域（`cmEditor.ts`、`stateMachine.ts`、`EditorModal.vue`、`formatter.ts`、`styles.css`、`SettingsDrawer.vue`），本阶段重构目标是用标准代码编辑器的单行布局、原生光标与原生撤销模型，取代当前围绕“软折行交错译文”堆砌的鼠标拦截、临时换行与双层撤销补丁。

核心变化：
1. 关闭全局软折行（`EditorView.lineWrapping`），每条真实逻辑行完整横向展开，超宽时横向滚动；新增一次性“自动换行（Wrap Long Lines）”按钮，在超长行中插入真实 `\n`（非虚拟换行）。所有行内交错译文严格锚定在真实行尾（`line.to`），不再切碎 `.cm-line`。
2. 撤销/重做统一交回 CodeMirror 6 原生 `history()`，废除 `EditStateMachine` 双层撤销栈，同时保留 `translateOnCommit` 与节点同步的清晰触发边界。
3. 空白区域点击保持编辑器聚焦并由 CodeMirror 原生定位光标（行尾/文末），同时不破坏译文文本的选中复制。
4. 修复 Tab 补全插入候选 Tag 后光标落入下一个 Tag 开头并立即激活下一个 Tag 的问题，改为插入后清除活动 Tag 状态。
5. 将当前 `1.5px dashed` 活动范围虚线框改为柔和背景高亮，并增加“落光标即高亮全文同名 Tag”（基于 CST 归一化匹配，无需手动拖选），保持现有悬浮工具栏触发方式不变。

## Analysis

### 1. 多视角评审发现的核心问题与代码雷区

* **关闭软折行后，仍存在两处行中切裂 `.cm-line` 的路径（`cmEditor.ts:2487-2532`）**：即使移除 `EditorView.lineWrapping`，当同一逻辑行混排 Tag 与自然语言句子（如 `1girl, solo, A dramatic scene.`），或同一行存在多个句子时，`refineSoftWrappedTagLines()` 仍会在行中 `sp.to` 处插入 block widget。要彻底杜绝 `.cm-line` 切裂，每条逻辑行必须最多只产出一个锚定在 `doc.line(lineNum).to`（`side: 1`）的译文 widget。
* **可同步清除的连锁冗余代码**：一旦译文严格锚定在真实 `line.to`，除约 350 行鼠标捕获/重放、`tempNewlinePos`、`transactionFilter` Case A/B/C 和 `Delete` 拦截外，以下模块也会变为死代码并应一并清理：`activeLineSlicesPlugin`（`cmEditor.ts:668-757`）、`TrailingBlankLineWidget`（`cmEditor.ts:172-214`）、`tailHoverEl` / `onScrollerMouseMove`（`cmEditor.ts:1680-1811`）、`decorationsField` 行中截断逻辑（`cmEditor.ts:341-371`）以及 `interleavedTranslationsField` 自定义锚点重映射（`cmEditor.ts:421-505`）。
* **自然语言长句在关闭软折行后的可读性与折行风险**：如果“自动换行”按钮对超长自然语言句子在句中插入真实 `\n`，`parsePromptCst`（`cst.ts:422-488`）会按 `\n` 拆行，把一句完整英文拆成多个残缺片段，破坏外部翻译质量并增加 API 请求次数。另外，`.vpe-cm-trans-line` 使用 `max-width: 100%`，当某条未折行 Tag 拉宽 `.cm-content` 时，句子译文也会被拉出视口宽度。
* **`EditStateMachine` 承担了 4 种正交职责，不能简单一删了之**：
  1. 双层撤销/重做栈 → 替换为 CM6 `history()` + `undoDepth`/`redoDepth`，并补齐 `Mod-Shift-z` 重做绑定。
  2. 语义 `activeRange` 与扩选/缩选栈 → 统一以 CM6 `activeRangeField` 为唯一真相源，向 `EditorModal.vue` 只读投影。
  3. 翻译与节点同步的提交边界 → 拆分为轻量 `CommitTracker`（保留 `range_exit` / `esc` / `blur` / `discrete_command` / `undo` / `redo` / `isComposing` 门控）。`LeftRail.vue` 的 `@token-input`（`replaceActiveRangeLive`）和 IME `compositionstart/end` 保护必须保留。
  4. `DIFF_PREVIEW` 状态保护 → 当前仅屏蔽 FSM 回调、CM6 实际仍可编辑；应改为 CM6 `EditorState.readOnly` compartment，在 Diff 预览期间锁定编辑。
* **`replaceDocSilently` 会损害统一后的 CM6 撤销体验**：当前 `toggleMuteActive`、`adjustWeightActive`、`deleteActive` 均全量替换 `0..doc.length`。切到原生 `history()` 后，这些局部命令应改为只替换 `[from, to]` 并附带 `isolateHistory.of("full")`，避免光标/滚动跳动，并保证每次离散操作是独立撤销步。
* **Tab 补全修复后的连锁边界**：`applyAutocompleteItem` / `applyFavoriteItem` 插入 `${baseTag}, ` 后，因为 `findActiveSpanAtPos` 采用闭区间 `pos >= from && pos <= to`，光标落在下一个 Tag 开头会立刻激活它。将 `activeRange` 置为 `null` 可解决误激活；同时移除 `transactionFilter` Case C 后，若用户在 `1girl, |solo` 位置紧接着手动输入非词典新词，需遵循标准文本编辑器习惯手动输入逗号（若继续使用 Tab 补全则自动插入 `, `，需确保 `trailingDelimMatch` 不误吞 `solo`）。
* **同名 Tag 高亮必须基于 CST，而非子串匹配**：现有 `selectionMatchPlugin` 使用原始 `indexOf`，用于落光标自动高亮时会把 `red` 误高亮到 `red eyes`、`tired` 中，且无法匹配 `(1girl:1.2)` 与 `1girl`。落光标（`sel.empty`）应基于 CST span 的 `normalizeTagKey(unwrapWeightShell(rawText).inner)` 匹配；手动拖选（`!sel.empty`）沿用原有子串匹配。
* **活动高亮与同名高亮的视觉区分 & 存量配置兼容**：去掉 `1.5px dashed` 边框后，活动 Tag（悬浮工具栏当前作用目标）与被动重复 Tag 的背景色必须有清晰层级差异。此外，老用户 `config.json` 中已持久化的 `word_wrap: true` 和 `active_inline_border_style: "dashed"` 需要在加载时做好平滑兼容/降级处理，避免设置页出现失效开关或老用户看不到新样式。
* **水平滚动下的视口对齐测量**：`measureTransTextWidth` 硬编码了 `11.5px`（未跟随 `trans_tag_font_size`）；另外长文档垂直滚动时，滚入视口的新行需要在 `viewportChanged` 时补测 `coordsAtPos` 以对齐 Tag 译文。

### 2. 核心矛盾、发明模式与理想最终结果（IFR）

| 矛盾 | 改善项 vs. 恶化项 | 采用的解决模式 | 次级权衡 |
| :--- | :--- | :--- | :--- |
| **Tag 译文对齐稳定性 vs. 长自然语言可读性** | 关闭软折行实现 1:1 行尾译文与零 `.cm-line` 切裂，但超长单句需横向滚动 | **局部质量分离（按内容类型区分）**：Wrap Long Lines 仅在 Tag 行的逗号边界折行、在多句段落的句末标点（`. ! ? 。 ！ ？`）折行，**永不从句子中间硬切** | 单条超长英文句保持单行横向滚动，换取 100% 确定性的解析、翻译质量与零布局抖动 |
| **原生按键级撤销 vs. 翻译 API 成本** | 统一 CM6 原生 `history()` 消除双栈割裂，但不能每次按键都发外部翻译请求 | **解耦历史与提交边界**：CM6 `history()` 负责所有撤销/重做（离散命令加 `isolateHistory.of("full")`）；独立 `CommitTracker` 仅在离散命令、撤销/重做、离开范围、Esc、失焦时触发 `translateOnCommit` | 连续在单词内打字期间外部翻译等待提交边界，与现有成本模型一致且撤销体验标准 |
| **Tab 补全退出编辑态 vs. 行中连续插入** | Tab 补全后清除 `activeRange` 避免误激活后一个 Tag，但删掉 Case C 后行中手打新词不会自动补尾逗号 | **回归标准编辑器契约**：Tab 补全后光标停在 `, ` 后保持聚焦且 `activeRange = null`；继续 Tab 补全自动带 `, `，手打自定义词按常规自行输入 `,` | 取消隐式改写用户输入的黑魔法，换取完全可预期的键盘行为 |

**理想最终结果（IFR）**：CodeMirror 6 原生接管 100% 的光标移动、选区、聚焦、滚动与撤销/重做，零鼠标拦截/重放与临时换行补丁；每条逻辑行对应唯一 `.cm-line` 且行尾最多挂载一个译文 widget；“自动换行”作为纯函数工具按视口宽度安全折行（Tag 按逗号、段落按句末、不拆单句）；`activeRange` 由单一 CM6 `StateField` 驱动，采用柔和背景高亮并与 CST 同名 Tag 高亮清晰分层。

## Goals vs. Non-Goals

* **In-Scope Goals:**
  1. 移除全局 `EditorView.lineWrapping` 及软折行补偿代码（鼠标捕获/重放、`tempNewlinePos`、`transactionFilter` Case A/B/C、`Delete` 拦截、`activeLineSlicesPlugin`、`TrailingBlankLineWidget`、`tailHoverEl`、行中 widget 截断与自定义锚点重映射）。
  2. 所有行内交错译文严格锚定在真实逻辑行尾（`line.to`, `side: 1`），同一逻辑行内的混排内容合并为单个行尾译文 widget。
  3. 在编辑器顶部工具栏新增一次性“自动换行（Wrap Long Lines）”按钮，在超长行中插入真实 `\n`（纯函数位于 `formatter.ts`，幂等、不拆单句、作为单次独立撤销步）。
  4. 废除 `EditStateMachine` 双层撤销栈，统一使用 CM6 原生 `history()`（含 `Mod-z` / `Mod-y` / `Mod-Shift-z`、`undoDepth` / `redoDepth`、局部命令使用最小范围变更 + `isolateHistory.of("full")`），并保留独立的 `CommitTracker` 驱动 `translateOnCommit` 与 `onTextSync`，`DIFF_PREVIEW` 改用 `EditorState.readOnly` compartment。
  5. 空白区域点击不再调用 `blur()`，恢复 CM6 原生行尾/文末定位并保持聚焦（`.cm-content` 撑满可视高度），同时保留译文区域文本选中复制能力。
  6. 修复 `applyAutocompleteItem` / `applyFavoriteItem`：Tab 补全插入后保持聚焦、光标位于 `, ` 后，清除 `activeRange`（不激活后方 Tag）。
  7. 将活动 Tag 样式从 `1.5px dashed` 虚线框改为柔和背景高亮，并新增基于 CST 归一化的落光标同名 Tag 自动高亮，保持现有悬浮工具栏触发方式不变。

* **Out-of-Scope Non-Goals:**
  * 迁移或重写自动补全引擎与排序算法（Phase 2/3）。
  * 新增编辑快捷键（如跳 Tag、换位、快捷键调权/静音、多光标）（Phase 2/3）。
  * 完整 Prompt 语法着色、波浪线诊断、Ghost Text 或底部状态栏（Phase 2/3）。
  * 修改后端 ComfyUI 节点对提示词的执行或序列化协议。

## Alternatives Weighed

1. **虚拟软换行（在 CM 内部插虚拟 `\n`、导出时还原）**：
   * Rejected by author：引入动态重排与撤销栈冲突、复制/导出双态映射复杂度以及自然语言拆句风险；改为完全关闭软折行 + 横向滚动 + 显式插入真实 `\n` 的“自动换行”按钮更直接、行为与代码编辑器一致。
2. **仅对自然语言行启用局部 CSS `white-space: pre-wrap`**：
   * 暂不采纳：当同行存在未折行的超长 Tag 拉宽 `.cm-content` 时，局部 CSS 折行与 CM6 高度表/水平滚动宽度交互存在不确定风险；Phase 1 优先采用纯确定性的全局不折行 + 句末安全折行，后续如有强烈长句阅读诉求再单独评估。
3. **沿用 `selectionMatchPlugin` 子串 `indexOf` 实现落光标同名高亮**：
   * 拒绝：会产生 `red` 命中 `tired` / `red eyes` 的误高亮，且漏掉 `(1girl:1.2)` 与 `1girl` 的等价匹配；落光标时必须走 CST 归一化匹配。
4. **保留 `EditStateMachine` 双栈仅修补部分同步 bug**：
   * 拒绝：双栈本身是 `Ctrl+Z` 行为割裂和 `suppressDocEvent` 泛滥的根因，必须统一到 CM6 原生 `history()`。

## Key Decisions & Staging for Next Steps

以下关键决策已在头脑风暴阶段全部拍板，直接作为 `/egm-draft` 的输入规格：

1. **严格行尾译文锚定（不强制拆分同行多句）**：
   * 同一真实逻辑行内存在多个句子或 Tag + 句子混排时，**不自动插入换行**（保持原文结构），而是在译文渲染层将该逻辑行内的所有译文合并为**唯一一个锚定在真实 `line.to`（`side: 1`）的块级译文 widget**。由此 100% 保证 `.cm-line` 永不被行中切裂，约 650~800 行软折行与鼠标补丁可彻底删除。
2. **“自动换行（Wrap Long Lines）”按钮规则**：
   * 宽度基准按当前编辑器可视宽度换算字符列宽（夹紧在 `[40, 140]` 列）；Tag 行按逗号边界插入真实 `\n`，多句行仅按句末标点（`. ! ? 。 ！ ？`）折行，**永不从单句中间切断**（单条超长句保持横向滚动）。
   * 作为纯函数实现于 `formatter.ts`，点击后作为单次独立撤销步（`isolateHistory.of("full")`）并触发 `translateOnCommit`。
3. **外观配置与视觉层级**：
   * 从 `SettingsDrawer.vue` 移除 `word_wrap` 开关，类型层保留 `word_wrap?: boolean` 可选字段并在加载旧 `config.json` 时静默忽略。
   * 保留 `active_inline_border_style` 中的 `dashed` 作为可选项，将默认值切换为新的柔和背景高亮风格（无虚线边框），并确保“当前活动 Tag”与“落光标同名重复 Tag”在填充/描边层级上清晰可辨。
4. **提交边界与 `DIFF_PREVIEW` 锁定**：
   * 废除 `EditStateMachine` 双层撤销栈，全部回归 CM6 原生 `history()`（含 `Mod-Shift-z`、`undoDepth`/`redoDepth`、局部命令最小范围变更 + `isolateHistory.of("full")`）。
   * `onTextSync` 改为在 `docChanged` 时短防抖（约 150ms）同步到 ComfyUI 节点；`translateOnCommit` 由独立 `CommitTracker` 在提交边界（离开范围 / Esc / 失焦 / 离散命令 / 撤销重做）触发。
   * `DIFF_PREVIEW` 期间通过 CM6 `EditorState.readOnly` compartment 锁定编辑器，防止预览过程中误改原文导致 Diff 失效。
