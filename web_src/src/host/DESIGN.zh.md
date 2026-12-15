# ComfyUI 节点适配器

[English](./DESIGN.md)

## 概述

`ComfyHostAdapter` 将原生控件和工作流属性连接到 Vue 节点卡片及编辑器。每次挂接分别维护弹窗、预览版本和保存队列。

## 接口

- `attachToNode(node)` 隐藏已有的 `self_text`、`separator` 和 `preview_hash`。挂载 `NodeCard` 后，若宿主支持则注册不参与序列化的 DOM 面板控件。隐藏的哈希控件在序列化时从元数据读取当前资源哈希，缺失时返回空字符串。 [adapter.ts:attachToNode] [adapter.ts:hideNativeWidget]
- 每个挂接实例只允许打开一个编辑器。窗口使用缓存配置或默认配置及现有词典键立即打开。适配器复用加载中的请求，词典同步后可强制刷新。 [adapter.ts:openEditorModal] [adapter.ts:ensureConfig] [adapter.ts:ensureDictKeys]

## 不变量

- 接受第 1 和第 2 版 `vpe_meta` 并统一为第 2 版。旧字段 `preview` 与 `previews[active_preview_index]` 保持一致。禁用内嵌时写入的内联数据为 null。 [adapter.ts:readMeta] [adapter.ts:writeMeta]
- 后端回退要求有效节点 ID，只有一张本地图片时跳过，读取前会等待排队的保存操作。版本检查丢弃过期渲染。保存失败仍保留工作流属性。ID `-1` 视为缺失。 [adapter.ts:renderPreview] [adapter.ts:persistMeta] [adapter.ts:getNodeIdString]
- 追加图片受 `MAX_PREVIEW_IMAGES` 限制，成功后选中新项。替换已有图片时保留其 ID。 [adapter.ts:uploadBlob] [adapter.ts:fetchUrlImage]

## 副作用

- 文本及分隔符变更会写回原生值、调用可用回调并使画布重绘。元数据写入会通知图。配置与序列化保留原处理器。移除节点时先销毁编辑器、卸载卡片，再调用原处理器。 [adapter.ts:attachToNode] [adapter.ts:writeMeta]
- 窗口位置尺寸和翻译模式写入元数据，并以按节点存储的本地记录作为后备。默认模式为 `interleaved`。 [adapter.ts:readStoredNodeBounds] [adapter.ts:readStoredNodeTranslationMode] [adapter.ts:saveStoredNodeBounds] [adapter.ts:saveStoredNodeTranslationMode]
- 粘贴时优先取图片文件，其次取 HTML 中的图片地址或纯文本 HTTP(S) 地址。启用自动缓存后，选中缺少资源哈希的 URL 图片可触发后端缓存。 [adapter.ts:onPaste] [adapter.ts:renderPreview]

## 验证

在 `web_src` 运行 `npm test` 和 `npm run typecheck`。恢复工作流，切换预览并检查序列化的哈希值，再在编辑器打开时移除节点。
