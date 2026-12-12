# 使用 Codex CLI

插件通过 ComfyUI 主机上的 Codex App Server 调用模型。实测版本为 Windows codex-cli 0.177.1。

1. 使用启动 ComfyUI 的系统账号登录 Codex。可在主机终端执行 `codex login`。
2. 重启 ComfyUI 并刷新页面。进入「插件设置 → LLM接入 → 添加提供商」，选择「Codex CLI (codex)」。
3. 点击「检测并获取模型」。检查登录方式、版本和图文标记，勾选要使用的模型。设置自动保存。
4. 在修改、反推、对话的模型菜单选择 Codex 分组中的模型。推理强度以该模型实际返回的选项为准。切换账号后请重新获取模型。

## 主机配置

- 插件检查 PATH、用户目录下的 `.local/bin` 和 Windows 的 Codex 桌面应用包。也可以在启动 ComfyUI 前设置环境变量 `VPE_CODEX_PATH` 指向原生 codex 或 codex.exe 的绝对路径。Windows 的 cmd 包装脚本不能用作该路径。
- 该接入使用主机账号的额度。能调用插件接口的用户也可能消耗这个额度。仅在可信环境启用。插件不向浏览器提供 Codex 登录凭据。
- CLI 子进程运行在临时目录，使用只读沙箱并关闭 Shell、插件、Hooks 和联网搜索等功能。插件逐项禁用 MCP，检查线程模式和 MCP 运行状态，遇到权限或工具请求时中断。若核验失败，请检查 CLI 版本及受管策略。
- 这些限制不能提供独立系统账号级别的隔离。Codex 仍可能加载主机的全局指令并产生额外输入用量。输入文字及图片会发送到 Codex 模型服务。
- 协议和配置参考 [App Server](https://learn.chatgpt.com/docs/app-server) 和 [Codex 配置](https://learn.chatgpt.com/docs/config-file/config-reference)。

## 对话与历史

每个活跃对话单独使用一个临时线程。连续发送仅提交最新一轮。空闲 5 分钟后释放进程，下次根据插件 SQLite 中的历史重建上下文。历史内的图片也会重新发送。重试、编辑重发、恢复检查点及切换模型均会放弃原线程。修改、翻译和反推使用独立的一次性线程。

用量按 Codex 最近一次模型调用的 last 字段显示，窗口大小取 modelContextWindow。推理摘要仅在模型提供时展示。高推理强度可能需要更长的请求超时时间。停止生成会请求 turn/interrupt 并关闭对应进程。
