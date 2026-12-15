# Vue 组件

[English](./DESIGN.md)

## 概述

排查工作流画布内的编辑行为时，从节点卡片入手。排查独立窗口内的操作时，从编辑器窗口入手。卡片向宿主发出事件，编辑器窗口通过回调同步已提交的文本和预览图集合。[node/NodeCard.vue:defineEmits] [editor/EditorModal.vue:defineProps]

## 子目录与职责边界

- [节点卡片](./node/DESIGN.zh.md) 处理内嵌文本、分隔符和预览图操作，向宿主请求打开编辑器。[node/NodeCard.vue:defineEmits]
- [编辑器](./editor/DESIGN.zh.md) 协调 CodeMirror、翻译、收藏、设置、预览图上传、AI 编辑和聊天会话。[editor/EditorModal.vue:onMounted] [editor/ChatPanel.vue:chat]
- [聊天内容展示](./ai-elements/DESIGN.zh.md) 渲染助手回复中的 Markdown、推理内容、用量和弹窗。聊天面板负责写入剪贴板。[ai-elements/ChatMarkdown.vue:click] [editor/ChatPanel.vue:copy]
- [共用控件](./common/DESIGN.zh.md) 适配模型和推理强度选项，提供操作确认弹窗和图片导航。[common/PluginSelect.vue:select] [common/ImageLightbox.vue:goTo]
- [UI 组件](./ui/DESIGN.zh.md) 为各视图提供选择器、消息滚动容器和可折叠的推理记录等控件。[common/PluginSelect.vue:Select] [editor/ChatPanel.vue:MessageScrollerProvider] [ai-elements/Reasoning.vue:TraceCollapsible]

## 验证方法

在 `web_src` 下运行 `npm run typecheck` 和 `npm test`。在宿主内分别从两处修改文本，关闭编辑器后检查卡片是否显示已提交的内容。[../../package.json:scripts] [editor/EditorModal.vue:onBeforeUnmount]
