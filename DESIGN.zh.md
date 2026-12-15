# ComfyUI Visual Prompt Editor · 系统设计

[English](./DESIGN.md)

## 系统概述

插件的两条路径通过节点原生控件值衔接。浏览器负责编辑纯文本、渲染语义标注和选择图片。工作流执行时读取已提交的文本、分隔符与当前图片哈希，拼接提示词无需请求翻译或模型。聊天记录由服务端独立保存，各节点入口共享。[web_src/src/host/adapter.ts:attachToNode] [backend/nodes.py:VisualPromptEditorNode.execute] [backend/chat_store.py:ChatStore]

```mermaid
flowchart LR
  Card[Vue 节点卡片] <--> Host[ComfyHostAdapter]
  Editor[CodeMirror + Vue] -->|提交| Host
  Host -->|控件值| Graph[ComfyUI 工作流]
  Graph --> Execute[VisualPromptEditorNode.execute]
  Execute -->|STRING + IMAGE| Next[下游节点]
  Host -->|预览元数据| API[PromptServer]
  Editor -->|HTTP| API
  API -->|聊天 SSE| Editor
  API --> Store[(JSON + SQLite)]
  API --> Assets[(assets)]
  Assets -->|按哈希读取原图| Execute
  API -->|缓存未命中| Trans[翻译服务]
  API --> Providers[HTTP 或 CLI 模型]
```

图中区分工作流执行和异步 HTTP 请求。Python 入口公布静态资源目录并注册路由。ComfyUI 创建匹配的节点时，JavaScript 入口挂载卡片。[__init__.py:WEB_DIRECTORY] [__init__.py:register_routes] [web_src/src/main.ts:beforeRegisterNodeDef] [backend/routes.py:ServiceContainer]

## 本地接口与不变量

- `NODE_CLASS_MAPPINGS` 绑定 `VisualPromptEditorNode`，`NODE_DISPLAY_NAME_MAPPINGS` 提供显示名“Visual Prompt Editor”。浏览器匹配类键，扩展注册名为 `ComfyUI.VisualPromptEditor`。仅更改显示名不会改变类键。[__init__.py:NODE_CLASS_MAPPINGS] [__init__.py:NODE_DISPLAY_NAME_MAPPINGS] [web_src/src/main.ts:TARGET_NODE_NAME] [web_src/src/main.ts:EXTENSION_NAME]
- `WEB_DIRECTORY` 指向 `./web/dist`。若存在 `nodes.EXTENSION_WEB_DIRS`，入口还会写入绝对目录。根据 `__package__` 选择相对导入或顶层导入。路由依赖导入失败或 PromptServer 尚无实例时，注册返回 false。[__init__.py:WEB_DIRECTORY] [__init__.py:__package__] [backend/routes.py:register_routes]

### 工作流接口与示例

`self_text` 和 `separator` 为必填字符串，默认分别为空文本和逗号加空格。`text` 是可选连线输入。`preview_hash` 单独选择图片。输出顺序为 `STRING`、`IMAGE`。[backend/nodes.py:VisualPromptEditorNode.INPUT_TYPES] [backend/nodes.py:VisualPromptEditorNode.execute]

| 上游 `text` | 本地 `self_text` | 分隔符 | 结果 |
|---|---|---|---|
| `sky` | `blue, /*fog*/, clouds` | `, ` | `sky, blue, clouds` |
| `sky` | `/*fog*/` | `, ` | `sky` |
| `/*sky*/` | `clouds` | `\n` | 两行，首行 `/*sky*/`，次行 `clouds` |
| — | `， blue，， clouds,` | `, ` | `blue, clouds` |

仅本地文本会去除块注释、整理逗号、合并连续空白并移除空行。仅含空白的一侧视为空。两侧均有内容时才解码并插入分隔符。解码器识别 `\n`、`\t`、`\\`，保留其他转义。[backend/nodes.py:strip_inline_mutes] [backend/nodes.py:concat_prompts] [backend/nodes.py:unescape_separator]

## 子目录与系统边界

| 设计文档 | 查阅内容 |
|---|---|
| [后端](./backend/DESIGN.zh.md) · [模型提供商](./backend/providers/DESIGN.zh.md) | HTTP 接口、SQLite 与 JSON 存储、模型请求生命周期 |
| [构建](./web_src/DESIGN.zh.md) · [浏览器入口](./web_src/src/DESIGN.zh.md) | 打包、宿主发现、共享类型与语言选择 |
| [宿主适配](./web_src/src/host/DESIGN.zh.md) · [弹窗](./web_src/src/modal/DESIGN.zh.md) · [组件](./web_src/src/components/DESIGN.zh.md) | 节点挂载、窗口归属、Vue 事件和基础组件 |
| [解析器](./web_src/src/parser/DESIGN.zh.md) · [编辑器](./web_src/src/editor/DESIGN.zh.md) · [翻译](./web_src/src/translation/DESIGN.zh.md) | 原文范围、撤销边界、渲染与请求顺序 |
| [AI](./web_src/src/ai/DESIGN.zh.md) · [客户端](./web_src/src/api/DESIGN.zh.md) · [工具](./web_src/src/utils/DESIGN.zh.md) | 差异提案、会话状态、通信与预览标识 |

## 全局不变量

### 编辑与翻译

1. 解析保留原文与源范围。括号分组内或被转义的逗号不会切分顶层标签。只有相邻的词典标签组成同一标签块。[web_src/src/parser/cst.ts:parsePromptCst] [web_src/src/parser/cst.ts:splitTopLevelCommas]
2. 范围编辑保留待提交修改。输入法组合结束后，移出范围、Escape 或外部失焦可触发提交。有变化的提交生成历史快照并同步宿主。进入差异预览前先提交待处理修改。接受有变化的提案形成独立编辑，放弃提案保留已提交文本。[web_src/src/editor/stateMachine.ts:commit] [web_src/src/editor/stateMachine.ts:enterDiffPreview] [web_src/src/components/editor/EditorModal.vue:onCommit] [web_src/src/components/editor/EditorModal.vue:onApplyDiff]
3. 翻译跳过静音片段。启用翻译时，新提交取代上次请求。浏览器缓存使用片段类型和清理后文本，服务端缓存还区分提供商与语言。服务端回传 `revision_id` 供关联，客户端忽略过期结果。[web_src/src/translation/controller.ts:translateOnCommit] [backend/routes.py:handle_translate_batch] [backend/translation_service.py:segment_content_hash]

### 图片标识与工作流迁移

浏览器最多维护 8 张预览图，服务端清理输入列表的前 16 项。宿主写入版本 2 的 `vpe_meta`，并在 `preview` 中保留当前项供旧工作流使用。序列化的 `preview_hash` 指向原图。内嵌缩略图方便迁移后显示，但无法还原丢失的原件。[web_src/src/types.ts:MAX_PREVIEW_IMAGES] [web_src/src/host/adapter.ts:writeMeta] [backend/storage.py:NodePreviewStore.set] [backend/nodes.py:load_preview_image]

哈希为空时，图片输出为 `ExecutionBlocker(None)`。有哈希但找不到原件时，阻断对象提示重新上传。有效原图按 EXIF 方向校正，转为 RGB 并归一化成 `[0,1]` 的 float32 张量，形状为 `[1,H,W,3]`。[backend/nodes.py:load_preview_image]

### 会话一致性

```mermaid
sequenceDiagram
    participant UI as ChatPanel
    participant API as PromptServer
    participant DB as ChatStore
    participant P as Provider
    UI->>API: POST generate (revision)
    API->>DB: 检查版本，在事务内解析模型并追加待回复消息
    alt 版本冲突
        API-->>UI: HTTP 409
    else 接受请求
        API-->>UI: SSE conversation
        API->>P: 传入保留的历史或续接会话
        loop 模型事件
            P-->>API: 正文、推理、用量或结束信号
            API-->>UI: 按需发送 SSE delta 或 usage
            API->>DB: 到达保存间隔后写入进度
        end
        API->>DB: 保存最终回复并递增版本
        API-->>UI: 连接有效时发送 SSE done
    end
```

图示为逻辑交互。后台任务与队列将读取模型事件和写入 HTTP 响应分开。持久化的会话版本用于防止多个窗口互相覆盖。编辑器翻译版本仅用于判断临时请求的先后。节点 ID 和提供商线程 ID 均不能代替会话 ID。[backend/chat_service.py:ChatService.begin] [backend/chat_routes.py:generate] [backend/chat_store.py:ChatStore.mutate] [web_src/src/translation/controller.ts:translateOnCommit]

## 全局副作用

- 工作流属性携带节点元数据，浏览器存储布局偏好。宿主保存配置、密钥、收藏、词典、缓存与聊天。单独复制工作流 JSON 不会迁移这些存储。[web_src/src/host/adapter.ts:writeMeta] [backend/storage.py:resolve_user_data_dir] [backend/routes.py:ServiceContainer]
- 远程预览和词典下载由宿主发起。翻译未命中时可能对外发送文本。AI 操作可通过所选服务发送选区、全文上下文及 JPEG 图片数据。CLI 传输会启动本地进程。[backend/asset_service.py:AssetService.cache_remote_url] [backend/dict_service.py:DictionaryService.sync_from_url] [backend/translation_service.py:TranslationService.translate_batch] [backend/llm_service.py:LLMService.run] [backend/providers/__init__.py:create_provider]

## 系统验证

以下为维护者可执行的检查。[pyproject.toml:tool.pytest.ini_options] [web_src/package.json:scripts]

```sh
pytest
cd web_src
npm test
npm run typecheck
```

| 场景 | 预期现象 |
|---|---|
| 翻译响应延迟时连续提交两次 | 以后一次文本为准。静音片段不进入工作流输出。 |
| 切换预览后保存并重新加载 | 当前哈希跟随选择。即使缩略图能显示，缺失原图仍会阻断图片输出。 |
| 在两处打开同一会话并提交旧版本 | 服务端返回 409。重新加载后再编辑。 |
| 中断回答后恢复早期检查点 | 中断可保留部分正文。恢复会移除后续轮次并使旧续接状态失效。 |
