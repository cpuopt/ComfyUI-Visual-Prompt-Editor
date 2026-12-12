# AI 对话模式实现与验证

日期：2026-12-11。用户选择 A：「选择A延续当前面板。」

## 使用

1. 重启 ComfyUI 以注册新的聊天后端路由，刷新浏览器加载更新后的构建。
2. 在现有 AI 面板选择“对话”。编辑、反推及原有 Diff 流程仍独立使用。
3. 使用 AI 设置中的 Base URL、API Key、文本模型和视觉模型。自动模式只要保留历史包含图片，就选择配置的视觉模型；未配置独立视觉模型时使用文本模型，并由服务商校验视觉能力。也可手动选择已配置模型。
4. 输入文字，粘贴、拖入或上传图片。每条消息最多 8 张 PNG/JPEG/WebP，每张 10MB，最多 4000 万像素。历史图片会在后续轮次继续发送。
5. 使用消息下的复制、重试、编辑重发及检查点。回退、编辑重发和重试均采用线性历史，删除相应后续消息，不保留分支；操作前有确认。
6. 从任何节点打开，都可新建、搜索、继续、删除同一组历史对话。正文、推理、附件、检查点、未发送草稿和会话设置由后端保存，不写进 ComfyUI 工作流。

对话不读取编辑器当前图片、选区或提示词，也不自动应用输出。用户自行复制内容；代码块支持单独复制。

## AI Elements 来源

使用官方 shadcn-vue CLI 从当前官方 registry 加入 Message Scroller、Message、Bubble、Input Group、Attachment、Trace、Marker、Hover Card、Progress 及依赖组件，保留项目已有 Button/Input/Textarea。`components.json` 记录 registry 风格和别名。

业务组合位于 `web_src/src/components/ai-elements`：

- `Reasoning.vue`：Trace + Collapsible，只呈现供应商实际公开返回的推理内容。
- `ChatContext.vue`：Hover Card + Progress，展示实际用量和明确配置的模型窗口。
- `ChatMarkdown.vue`：Markdown 正文和代码复制，禁止原始 HTML 和自动加载模型提供的远程图片。
- `ChatDialog.vue`：基于 Reka Dialog 的焦点管理和确认/编辑/设置弹层。

参考：[Chat](https://www.shadcn-vue.com/docs/ai-elements/chat)、[Reasoning](https://www.shadcn-vue.com/docs/ai-elements/reasoning)、[Context](https://www.shadcn-vue.com/docs/ai-elements/context)、[Checkpoint](https://www.shadcn-vue.com/docs/ai-elements/checkpoint)。

## 本地持久化

数据库为 `<ComfyUI 用户目录>/visual_prompt_editor/chat.sqlite`。若设置了 `VPE_DATA_DIR`，遵循项目原有的数据目录覆盖规则。SQLite WAL 保证原子提交，所有连接均在操作后关闭。

图片存储在独立数据库 BLOB 中，不进入可被 LRU 清理的节点预览缓存。删除会话时级联删除图片；截断历史时清理不再被保留消息或草稿引用的附件。没有按时间自动删除历史。

生成中至少每 250ms 有增量落盘，结束和停止时立即提交。服务启动时把上次残留的运行状态改为“已中断”，保留已落盘内容。浏览器刷新/断开通过心跳检查取消上游请求，不自动重发；关闭编辑器时，同一页面的共享控制器可继续接收并保存回复。

每次变更带 revision，服务端在同一事务内校验；生成中的会话阻止历史、模型、系统提示词修改，允许独立保存下一条文字草稿。同页所有节点共享单例控制器；其他浏览器窗口约每2秒同步列表和当前会话，并用 revision 冲突阻止覆盖。一次浏览器前端只保持一条主动生成流，切换会话不会丢弃旧会话的结果。

## 模型协议和用量

复用现有 OpenAI-compatible `/chat/completions` 协议与服务端密钥。支持 SSE 和服务商返回完整 JSON 的情况；按边界解析 UTF-8/SSE，处理只含 usage 的结尾事件、`reasoning_content`/`reasoning`、取消、HTTP 错误、未正常结束的连接及输出上限。

没有推理事件时显示“等待模型”或“生成回复”，不会编造思考过程。用量缺失显示未知，不用字符数冒充 tokens。输入+输出可用于窗口占用，推理是输出的子集，不重复相加。累计统计指当前保留路径中接口实际返回的用量。

在对话设置中可按准确模型 ID 填写服务商明确给出的窗口上限；未知时留空，不显示伪精确占比。该配置写入现有 `config.json` 的 `llm.chat_context_windows`。如果兼容服务不支持 `stream_options`，可关闭“请求流式用量”，对应 `llm.chat_include_usage`。

## 接口

- `GET/POST /api/v1/vpe/chat`：历史列表、新建。
- `GET/PATCH/DELETE /api/v1/vpe/chat/{id}`：加载、草稿/设置/检查点/回退、删除。
- `POST /api/v1/vpe/chat/{id}/images`：二进制图片上传；`GET /chat/images/{image_id}` 读取。
- `POST /api/v1/vpe/chat/{id}/generate`：send/edit/retry，返回真实 SSE。
- `POST /api/v1/vpe/chat/{id}/stop`：停止上游并提交部分回复。

## 验证与限制

- Python 测试覆盖真实 loopback HTTP/SSE：多轮图文上下文、推理、usage、非流式返回、重试/编辑/检查点截断、冲突、错误、断流、取消、恢复与附件删除。
- 浏览器集成使用实际 Vue 面板 + 独立测试数据目录 + 本地兼容模型 HTTP 服务，检查发送图片、流式输出、多轮、复制、编辑、检查点、停止、刷新和第二窗口共享。截图位于 `design-demos/ai-chat/screenshots/production-integration`。
- Vite 生产构建输出已更新至 `web/dist`。
- 外部服务探测使用现有配置和一次性历史，当前返回 HTTP 401，未完成有效凭据下的外部模型验收。未修改用户的模型配置或密钥。
- `npm audit` 报告的4项来自原有 diff/Vitest 依赖链；本次新增的 Markdown/AI UI 依赖未出现在报告中。没有在本次功能中强制升级测试框架或 Diff 主版本。

可复跑单元测试：`.venv/Scripts/python.exe -m pytest -q`；前端 `npm run typecheck`、`npm test`、`npm run build`。

可选浏览器集成：使用独立临时目录运行 `tests/chat_smoke_server.py`，启动5178端口的 Vite，再用带 Playwright 的 Python 运行 `tests/chat_browser_smoke.py`。该服务只绑定 loopback，不读取真实密钥。`tests/chat_live_probe.py` 是会消耗真实模型配额的显式探测脚本，不属于自动测试。
