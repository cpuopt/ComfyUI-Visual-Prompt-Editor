# 在 Visual Prompt Editor 中使用 Antigravity CLI

## 连接

1. 在运行 ComfyUI 的机器上安装 [Google Antigravity CLI](https://antigravity.google/docs/ide-getting-started/)。用运行 ComfyUI 的同一系统账号执行 `agy acp --help`，确认版本支持 ACP。需要登录时，在终端运行 `agy acp --login`。
2. 重启 ComfyUI 并刷新浏览器。打开「插件设置 → LLM接入 → 添加提供商」，接入类型选「Antigravity CLI (agy)」。有模型或凭据的提供商会锁定接入类型，新增一条即可保留原配置。
3. 点击「检测并获取模型」，勾选需要引入的模型。检测会创建 ACP 会话并读取各模型支持的推理档位，不会发送生成请求。选择默认文本或视觉模型，或在修改、反推、对话中单独选择模型和强度。
4. 若菜单可用但生成失败，检查账号额度、模型权限和 CLI 登录状态。ACP 支持图文输入时，具体模型仍需具备视觉能力。

后端依次检查服务端环境变量 `VPE_AGY_PATH`、PATH 中的绝对目录、Windows 的 `%LOCALAPPDATA%\agy\bin\agy.exe` 和用户目录下的 `.local/bin`。覆盖路径应为名为 `agy.exe` 或 `agy` 的可执行文件绝对路径。设置环境变量后重启 ComfyUI。Windows 下如果 CLI 目录没有加入 PATH，可在 PowerShell 中运行：

```powershell
& "$env:LOCALAPPDATA\agy\bin\agy.exe" acp --login
```

## 数据和权限

- 只在可信的 ComfyUI 实例启用。能操作插件的用户可以使用主机登录账号的模型额度。插件沿用 CLI 登录，不需要向浏览器提供 Google 凭据。输入文字、所附图片和需要重建的历史会交给所选提供商处理。
- 每次调用从临时目录启动 [agy acp](https://antigravity.google/docs/ide/extensions/acp/)，指定受限的自定义 Agent 和终端沙箱。插件不提供文件、终端或 MCP 工具，拒绝 ACP 授权请求。CLI 还会使用主机的个人配置与权限规则。请检查全局 MCP、钩子和自动许可，避免在不受信任的共享服务上使用。
- 本地 SQLite 继续管理所有节点共享的历史。正常追问使用 ACP 会话恢复。重启、会话失效、切换模型或修改系统提示词后，可用保留的消息和图片重建上下文。重试、编辑和恢复检查点不会沿用被截断的后续内容。重建会重新消耗输入额度。插件删除历史不会清理 CLI 独立保存的记录。
- 取消或超时时，后端在生成阶段发送 `session/cancel` 并回收子进程。上下文占用、思考内容与 Token 用量按 CLI 返回数据展示。部分模型只报告思考 Token 数。
