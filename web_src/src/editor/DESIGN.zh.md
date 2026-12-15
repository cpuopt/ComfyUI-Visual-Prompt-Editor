# CodeMirror 编辑与提交历史

[English](./DESIGN.md)

## 概述

`VisualPromptCmEditor` 管理实时文档、选区和装饰。`EditStateMachine` 跟踪待提交文本、语义范围和文档快照。实时文本变更与提交分别触发不同回调。

## 接口

- 传入父元素、初始文本、API 客户端、状态机、词典键和输入策略。可选回调报告解析树、选区、补全建议和布局。`onCommit` 返回取消订阅函数，监听器收到文本、解析树和提交原因。 [cmEditor.ts:CmEditorOptions] [cmEditor.ts:VisualPromptCmEditor] [stateMachine.ts:onCommit]
- 读取内容时优先使用显式选区，其次是活动范围，最后返回全文并将范围设为 null。实时替换更新待提交文本。静默替换全文刷新片段和装饰，不提交状态机中的文本。 [cmEditor.ts:getSelectedOrActiveText] [cmEditor.ts:replaceActiveRangeLive] [cmEditor.ts:replaceDocSilently]
- 扩选和缩选使用语义范围栈。静音、调整权重和删除要求活动范围非空，均按独立命令提交。 [cmEditor.ts:expandSelection] [cmEditor.ts:shrinkSelection] [cmEditor.ts:toggleMuteActive] [cmEditor.ts:adjustWeightActive] [cmEditor.ts:deleteActive]
- 外观更新会重新配置视图扩展。译文可按片段定位显示，也可去除首尾空白后作为整块显示在文末。 [cmEditor.ts:setAppearance] [cmEditor.ts:setInterleavedSpanTranslations] [cmEditor.ts:setBlockTranslation]

## 不变量

- 离开含两端点的活动范围、按 Escape 或焦点移到外部都可提交待处理编辑。输入法组字期间抑制这些触发条件。内部工具栏获得焦点时跳过失焦提交，从工具栏关闭前应调用 `commitPendingEdit`。 [stateMachine.ts:onCursorMove] [stateMachine.ts:onEscape] [stateMachine.ts:onBlur] [cmEditor.ts:commitPendingEdit]
- 只有净变化才记录撤销快照、清空重做栈并发出常规提交事件。历史默认保留 100 个快照。`RANGE_EDITING` 期间 `Mod-z` 和 `Mod-y` 使用 CodeMirror 历史，其余时间使用文档历史。 [stateMachine.ts:commit] [stateMachine.ts:undoDocument] [stateMachine.ts:redoDocument] [cmEditor.ts:VisualPromptCmEditor]
- 进入 `DIFF_PREVIEW` 前先提交待处理的范围编辑。预览期间状态机忽略文本输入，退出时将采纳且发生变化的文本作为独立命令应用。 [stateMachine.ts:enterDiffPreview] [stateMachine.ts:onTextInput] [stateMachine.ts:exitDiffPreview]
- 标签译文按视觉行分组，句子译文单独显示。在普通译文锚点插入文本时，控件移到新增文本之后，插入换行时则保持在换行之前。 [cmEditor.ts:interleavedTranslationsField] [cmEditor.ts:refineSoftWrappedTagLines]

## 副作用

- 行首、空白或逗号后的斜杠触发本地收藏排序。词典补全延迟 75 毫秒请求最多 20 项，显式补全则立即调度。序号和取消信号用于丢弃旧结果。应用收藏后调用可选的 `onFavoriteUsed`。 [cmEditor.ts:scheduleAutocompleteQuery] [cmEditor.ts:runAutocompleteSearch] [cmEditor.ts:applyFavoriteItem]
- 视图注册鼠标监听器、测量布局，并可观察父元素宽度。销毁时取消当前手势、清除定时器、取消搜索、移除监听器与悬停元素、断开观察器并销毁视图。 [cmEditor.ts:VisualPromptCmEditor] [cmEditor.ts:destroy]

## 验证

在 `web_src` 运行 `npm test` 和 `npm run typecheck`。检查离开活动范围前后的撤销、输入法组字、从工具栏关闭和在折行译文旁输入。
