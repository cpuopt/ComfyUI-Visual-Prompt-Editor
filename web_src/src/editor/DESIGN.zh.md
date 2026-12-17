# CodeMirror 编辑与提交历史

[English](./DESIGN.md)

## 概述

`VisualPromptCmEditor` 采用无软折行的单行横向滚动布局，统一管理实时文档、选区、CodeMirror 原生 `history()` 撤销栈、只读锁与装饰。`CommitTracker` 精简为轻量提交边界门控，仅追踪 `committedText` 与 IME 组字状态以控制外部翻译提交；节点文本同步通过防抖 `onDocChange` 独立触发。

## 接口

- 传入父元素、初始文本、API 客户端、`CommitTracker`、词典键和输入策略。可选回调报告解析树、文档变更、撤销/重做可用态、活动选区、补全建议和布局更新。`onCommit` 返回取消订阅函数，监听器收到文本、解析树和提交原因。 [cmEditor.ts:CmEditorOptions] [cmEditor.ts:VisualPromptCmEditor] [stateMachine.ts:CommitTracker]
- 读取内容时优先使用显式选区，其次是活动范围，最后返回全文并将范围设为 null。`setText` 重载外部文本且不污染撤销栈；`replaceDocDiscrete`、`wrapLongLines`、`insertFavoriteText`、`toggleMuteActive`、`adjustWeightActive` 和 `deleteActive` 均附带 `isolateHistory.of("full")` 与 `commitReasonAnnotation` 作为独立撤销步。`replaceActiveRangeLive` 用于 `LeftRail` 局部实时编辑。 [cmEditor.ts:getSelectedOrActiveText] [cmEditor.ts:setText] [cmEditor.ts:replaceDocDiscrete] [cmEditor.ts:wrapLongLines] [cmEditor.ts:replaceActiveRangeLive]
- 扩选和缩选作用于编辑器内部的 `selectionStack`。`setReadOnly` 在 `DIFF_PREVIEW` 或 AI 改写加载期间同时锁定 CodeMirror 只读态与编程式写命令。 [cmEditor.ts:expandSelection] [cmEditor.ts:shrinkSelection] [cmEditor.ts:setReadOnly]
- 外观更新重新配置视图扩展并在字号或行号变化时刷新译文对齐。交错译文每条逻辑行最多在真实行尾（`line.to`，`side: 1`）渲染 1 个合并 widget（支持对齐 Tag、合并多句和 Tag+句子双段混排），整块模式则在文末渲染单个译文块。 [cmEditor.ts:setAppearance] [cmEditor.ts:setInterleavedSpanTranslations] [cmEditor.ts:setBlockTranslation]

## 不变量

- CodeMirror `EditorState` 是文档文本、原生撤销栈（`Mod-z` / `Mod-y` / `Mod-Shift-z`）、`activeRangeField`、`duplicateRangesField` 与只读态的唯一权威源。
- 离开活动范围、按 Escape、外部失焦、离散命令以及撤销/重做（外部翻译经 300ms 防抖）驱动 `CommitTracker.commitIfDirty`。IME 组字期间抑制提交；内部工具栏聚焦跳过失焦提交，关闭弹窗前调用 `commitPendingEdit`。 [stateMachine.ts:commitIfDirty] [cmEditor.ts:commitPendingEdit]
- Tab 补全（`applyAutocompleteItem` / `applyFavoriteItem`）附带 `skipActiveRangeSyncAnnotation` 并将 `activeRange` 置为 `null`，保持编辑器聚焦且不误激活后方 Tag。
- `interleavedTranslationsField` 保留真实 `\n` 锚点重映射（`preNewlineAnchors` 与 `deletedNewlineBoundaryAnchors` 合并行去重），行尾按回车时上一行译文留在新建空行上方。
- 落光标同名 Tag 高亮（`computeDuplicateTagRanges`，上限 100 条）在 `selection.main.empty` 且开启 `highlight_selection_matches` 时于 `decorationsField` 内原子更新。

## 副作用

- 行首、空白或逗号后的斜杠触发本地收藏排序。词典补全延迟 75 毫秒请求最多 20 项，显式补全则立即调度。序号和取消信号用于丢弃旧结果。应用收藏后调用可选的 `onFavoriteUsed`。 [cmEditor.ts:scheduleAutocompleteQuery] [cmEditor.ts:runAutocompleteSearch] [cmEditor.ts:applyFavoriteItem]
- 视图仅注册轻量 `mousedown` 捕获监听器（对 `.vpe-cm-trans-wrap` 仅 `stopPropagation()` 保护原生拖选复制，以及三击选中活动范围），通过 `ResizeObserver` 和 `geometryChanged` 同步 `--vpe-viewport-width`，并通过 `requestMeasure` 延迟补测新进入视口的行。销毁时清除定时器、取消搜索、移除监听器、断开观察器并销毁视图。 [cmEditor.ts:VisualPromptCmEditor] [cmEditor.ts:destroy]

## 验证

在 `web_src` 运行 `npm test`、`npm run typecheck` 和 `npm run build`。检查单行横向滚动、一次性 `wrapLongLines` 及单步 `Ctrl+Z` 撤回、Tab 补全退出活动态、落光标同名 Tag 高亮以及 `DIFF_PREVIEW` 只读锁定。
