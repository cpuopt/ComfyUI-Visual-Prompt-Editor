# 节点内的提示词卡片

[English](./DESIGN.md)

## 概述

`NodeCard` 展示提示词与参考图。宿主提供当前值，通过事件处理变更。 [NodeCard.vue:defineProps] [NodeCard.vue:defineEmits]

## 接口

- 传入 `selfText`、`separator`、`previews`、`activeIndex`、`previewStatus` 及可选的 `urlLoading`、`editorOpen`。宿主处理 `update:selfText`、`update:separator`、`open-editor` 和 `request-height`。组件引用提供 `clearLocalUrl()` 与 `showToast(msg)`。 [NodeCard.vue:defineProps] [NodeCard.vue:defineEmits] [NodeCard.vue:defineExpose]
- `select-preview`、`remove-preview` 和 `set-cover-preview` 携带索引，`clear-all-previews` 无参数。图片输入通过 `append-file` 或 `replace-file` 传出 Blob，通过 `url-append` 或 `url-replace` 传出字符串，或通过 `paste-event` 转发原生剪贴板事件。 [NodeCard.vue:defineEmits]

## 不变量

- 显示时将当前索引限制在有效范围，多图时循环切换。单图删除会保留请求时的索引，确认后再发出。只有索引大于零的图片可设为封面。 [NodeCard.vue:safeActiveIndex] [NodeCard.vue:stepPreview] [NodeCard.vue:confirmRemovePreview] [NodeCard.vue:set-cover-preview]
- 网址栏仅用于追加，忽略空值和加载中的提交。文件选择器、网址栏和菜单追加前检查 `MAX_PREVIEW_IMAGES`。原生粘贴直接转发，接收方需自行检查容量。 [NodeCard.vue:onFetchUrl] [NodeCard.vue:triggerFilePick] [NodeCard.vue:readClipboardAndEmit] [NodeCard.vue:paste-event]

## 副作用

- 打开菜单时如已有授权，组件可能读取剪贴板。菜单粘贴依次检查每个条目的图片数据和 HTML 图片网址，最后尝试纯文本。复制图片时请求预览源，必要时转为 PNG，失败时可尝试使用已显示的图片。复制链接写入 `source_url`。 [NodeCard.vue:probeClipboardOnMenuOpen] [NodeCard.vue:readClipboardAndEmit] [NodeCard.vue:buildPreviewPngBlob] [NodeCard.vue:onCopyImage] [NodeCard.vue:onCopySourceUrl]
- 尺寸观察器和缩略图宽高决定布局，横排进入和退出阈值相差 24 像素。拖大区域时请求增加高度。松开鼠标后移除拖动监听，卸载时断开观察器并清除提示计时器。 [NodeCard.vue:evaluateLayoutOrientation] [NodeCard.vue:startResizePrompt] [NodeCard.vue:startResizePreview] [NodeCard.vue:onBeforeUnmount]

## 验证方法

预览图满额时尝试替换、取消删除，再调整节点尺寸切换两种布局。确认取消时宿主未收到删除事件。

在 `web_src` 下运行 `npm run typecheck` 和 `npm test`。[../../../package.json:scripts]
