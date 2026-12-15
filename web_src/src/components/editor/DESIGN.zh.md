# 提示词编辑窗口

[English](./DESIGN.md)

## 概述

`EditorModal` 将 CodeMirror 与编辑状态机、翻译控制器、AI 助手及宿主回调连接起来。命令面板可在提示词编辑和使用共享 `chat` 对象的聊天面板之间切换。 [EditorModal.vue:onMounted] [EditorModal.vue:fsm] [AiCommandDock.vue:chatMode] [ChatPanel.vue:chat]

## 接口

- 挂载时提供 `api`、`initialText`、`previewCollection`、`dictKeys`、`config`，以及 `onTextSync`、`onConfigUpdated`、`onDictSynced`、`onClose` 回调。可指定初始窗口位置、尺寸和翻译模式，并通过可选回调接收窗口、翻译模式和预览集合变更。组件引用提供 `setDictKeys`、`setPreviewCollection`、`setConfig` 和 `emitCurrentBounds`。 [EditorModal.vue:defineProps] [EditorModal.vue:defineExpose]
- `LeftRail` 转发实时文本输入、输入法组合起止事件、预览图操作及 `cancel-llm`。`PromptAutocomplete` 发出 `hover`，选中词典条目时发出 `select`，选中收藏时发出 `select-favorite`。高亮匹配把下划线视为空格，依次尝试连续文本、分词和有序字符。 [LeftRail.vue:defineEmits] [PromptAutocomplete.vue:defineEmits] [PromptAutocomplete.vue:splitHighlightSegments]
- `FavoritesManager` 通过 `favorites-changed` 传出更新后的列表，通过 `insert-favorite` 传出选中的已保存条目。`SettingsDrawer` 双向绑定 `open` 和 `activeTab`，通知外观预览、配置保存、词典同步和状态变化。`ProviderSettings` 通过 `v-model` 编辑服务商数组，接收密钥映射和 `flushSettings`。 [FavoritesManager.vue:defineEmits] [SettingsDrawer.vue:defineEmits] [ProviderSettings.vue:defineModel]
- `AiCommandDock` 暴露 `dockWrapEl` 和 `focusInput`，转发预设、模型、推理强度、图片及指令变化，以及 `run-llm`、`apply-diff`、`discard-diff` 和 `translate-append-preview`。`ChatPanel` 暴露 `focusInput`、`historyOpen` 和 `newChat`，发出 `open-settings`。 [AiCommandDock.vue:defineExpose] [AiCommandDock.vue:defineEmits] [ChatPanel.vue:defineExpose] [ChatPanel.vue:defineEmits]

## 不变量

- 每次提交刷新历史按钮，调用 `onTextSync`，向翻译控制器传入解析结果和翻译偏好。撤销和重做静默替换文档，再显式同步返回的文本。焦点在活动窗口内且输入法未处于组合状态时，Alt+Shift+F 格式化并刷新翻译，原来为 `off` 时切换到 `interleaved`。两秒内再按一次会先要求确认分句。 [EditorModal.vue:onCommit] [EditorModal.vue:onUndo] [EditorModal.vue:onRedo] [EditorModal.vue:keyCaptureHandler] [EditorModal.vue:applyFormattedTextAndTranslate]
- `local_rewrite` 要求指令、选中文本或文档内容至少一项非空。`image_reverse_infer` 依据 `useNodePreview` 要求当前资源哈希或临时图片。取消请求会递增序号，过期结果无法成为新差异预览。应用时按当前模式将提案合入当前文本，携结果退出预览。丢弃时退出预览并保留原文。 [EditorModal.vue:onRunLlm] [EditorModal.vue:onCancelLlm] [EditorModal.vue:onApplyDiff] [EditorModal.vue:onDiscardDiff]
- 替换预览图保留原 ID，排序后按 ID 找回当前图片。本地提交先规范化集合再通知宿主。外部调用 `setPreviewCollection` 时只规范化并更新本地集合，避免触发回调。 [EditorModal.vue:onUploadNodePreviewFile] [EditorModal.vue:onReorderNodePreviews] [EditorModal.vue:commitPreviewCollection] [EditorModal.vue:setPreviewCollection]
- 发送聊天草稿需要文字或图片，且没有待保存、加载、当前生成或后台生成任务。重试、恢复和编辑确认时对比会话 ID 和序列化消息快照。删除按选中会话的 ID 和版本执行。 [ChatPanel.vue:canSend] [ChatPanel.vue:locked] [ChatPanel.vue:confirm] [ChatPanel.vue:remove]
- 获取模型前需成功保存待处理设置。服务商 ID、网址或类型变更会使旧结果失效。配置更新仅包含非空密钥输入及已选模型的推理强度列表。 [ProviderSettings.vue:fetchModels] [ProviderSettings.vue:generation] [SettingsDrawer.vue:buildSettingsPatch]

## 副作用

- 设置变更防抖 350 毫秒。关闭或卸载时立即尝试保存。保存串行执行，失败时保留待保存标记。每次成功响应均发出 `config-updated`，仅当草稿版本仍匹配时刷新密钥掩码并提示保存成功。词典同步单独调用 `syncDictionary`。 [SettingsDrawer.vue:flushAutoSave] [SettingsDrawer.vue:savePendingSettings] [SettingsDrawer.vue:onSyncDict]
- 窗口上传预览图片并缓存粘贴的网址。收藏使用独立的创建、更新、删除和图片接口。插入收藏会替换选区，必要时补逗号和空格，并先更新使用统计，后续请求失败时仍保留本地统计。 [EditorModal.vue:onPasteNodePreview] [FavoritesManager.vue:onSave] [FavoritesManager.vue:onConfirmDelete] [FavoritesManager.vue:uploadImageBlob] [FavoritesManager.vue:onRemoveImage] [EditorModal.vue:onInsertFavoriteFromManager] [EditorModal.vue:onFavoriteUsed]
- 聊天面板挂载时获取共享状态，卸载时释放。保存聊天设置先更新会话，再单独配置上下文窗口上限及用量报告。复制优先使用剪贴板 API，失败后尝试临时文本框。 [ChatPanel.vue:onMounted] [ChatPanel.vue:onBeforeUnmount] [ChatPanel.vue:saveSettings] [ChatPanel.vue:copy]
- 本地存储可用时保存主题、面板布局、聊天模式和面板尺寸。卸载前提交未完成编辑、报告窗口位置和尺寸、移除监听器和面板观察器、取消翻译和助手请求，并销毁编辑器。 [EditorModal.vue:toggleTheme] [EditorModal.vue:aiDockLayout] [AiCommandDock.vue:chatMode] [AiCommandDock.vue:onDockResizeMouseDown] [SettingsDrawer.vue:onDrawerResizeMouseDown] [EditorModal.vue:onBeforeUnmount]

## 验证方法

在检查器中测试输入法组合输入，移动当前图片并撤销一次已应用的编辑。模拟延迟响应，取消模型请求并在获取模型列表时切换服务商。确认两种过期结果都不会覆盖当前状态。

在 `web_src` 下运行 `npm run typecheck` 和 `npm test`。[../../../package.json:scripts]
