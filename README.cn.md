# ComfyUI Visual Prompt Editor

<p align="center">
  <a href="./README.md">English</a> | <b>简体中文</b>
</p>

<p align="center">
  在一个 ComfyUI 节点里对照参考图写提示词，混排 Danbooru 标签与自然语言，边写边看译文。完成后，将提示词和当前选中的原图分别接到工作流下游。
</p>

<p align="center">
  <img src="./docs/images/feature-tour-dark/02-editor-translation.png" alt="提示词编辑器与交错翻译" width="960" />
</p>

---

## 从参考图到提示词

1. **选图**。拖入或粘贴最多 8 张参考图，点缩略图切换。将 `text` 接到文本编码节点，将 `image` 接到 VAE 编码等需要图片的节点。只写提示词时可以不接图片输出。
2. **起草**。用[本地 Tagger](#反推tagger) 提取按置信度排序的标签，或让视觉模型描述画面。先看 Diff，再决定是否应用。
3. **精修**。遇到陌生标签，在左侧 Danbooru Wiki 面板点击「拉取并保存」查看释义。输入 `/` 插入收藏片段，或选中一句话让 AI 只改这一句。

[安装方式](#安装方式) · [AI 接入与预设](#ai-接入与预设) · [节点输入与输出](#节点输入与输出) · [常用快捷键](#常用快捷键)

## 界面预览

以下截图使用演示参考图、提示词、收藏、译文和 AI 回复，展示编辑器的浅色与深色主题。

### ComfyUI 节点卡片

点击缩略图选择要输出的参考图。节点卡片同时显示当前图片和提示词。

| 浅色模式 | 深色模式 |
| --- | --- |
| <img src="./docs/images/feature-tour/01-node-card.png" alt="ComfyUI 节点卡片 — 浅色模式" width="460" /> | <img src="./docs/images/feature-tour-dark/01-node-card.png" alt="ComfyUI 节点卡片 — 深色模式" width="460" /> |

### 提示词编辑与同步翻译

混排标签与自然语言，调节权重，通过 `/* ... */` 临时禁用片段，并在原文下方阅读译文。

| 浅色模式 | 深色模式 |
| --- | --- |
| <img src="./docs/images/feature-tour/02-editor-translation.png" alt="提示词编辑与同步翻译 — 浅色模式" width="460" /> | <img src="./docs/images/feature-tour-dark/02-editor-translation.png" alt="提示词编辑与同步翻译 — 深色模式" width="460" /> |

### 多参考图画廊

打开高清原图，通过左右箭头或底部缩略图切换参考图。

| 浅色模式 | 深色模式 |
| --- | --- |
| <img src="./docs/images/feature-tour/03-reference-gallery.png" alt="多参考图画廊 — 浅色模式" width="460" /> | <img src="./docs/images/feature-tour-dark/03-reference-gallery.png" alt="多参考图画廊 — 深色模式" width="460" /> |

### Danbooru 标签补全

支持中英文匹配、高亮和热度标记，按 `Tab` 或单击插入标签并追加 `, `。

| 浅色模式 | 深色模式 |
| --- | --- |
| <img src="./docs/images/feature-tour/04-tag-autocomplete.png" alt="Danbooru 标签补全 — 浅色模式" width="460" /> | <img src="./docs/images/feature-tour-dark/04-tag-autocomplete.png" alt="Danbooru 标签补全 — 深色模式" width="460" /> |

### 收藏夹快捷插入

在空白位置输入 `/`，搜索并插入已保存的提示词片段。

| 浅色模式 | 深色模式 |
| --- | --- |
| <img src="./docs/images/feature-tour/05-favorites-autocomplete.png" alt="收藏夹快捷插入 — 浅色模式" width="460" /> | <img src="./docs/images/feature-tour-dark/05-favorites-autocomplete.png" alt="收藏夹快捷插入 — 深色模式" width="460" /> |

### 收藏夹管理

管理收藏内容、别名、备注、预览图与使用记录。

| 浅色模式 | 深色模式 |
| --- | --- |
| <img src="./docs/images/feature-tour/06-favorites-manager.png" alt="收藏夹管理 — 浅色模式" width="460" /> | <img src="./docs/images/feature-tour-dark/06-favorites-manager.png" alt="收藏夹管理 — 深色模式" width="460" /> |

### AI 辅助与 Diff 预览

改写选中内容或根据参考图反推提示词，在应用前查看差异。

| 浅色模式 | 深色模式 |
| --- | --- |
| <img src="./docs/images/feature-tour/07-ai-diff.png" alt="AI 辅助与 Diff 预览 — 浅色模式" width="460" /> | <img src="./docs/images/feature-tour-dark/07-ai-diff.png" alt="AI 辅助与 Diff 预览 — 深色模式" width="460" /> |

### 外观设置

调整行号、换行、当前行高亮、编辑器颜色、文字尺寸和间距。

| 浅色模式 | 深色模式 |
| --- | --- |
| <img src="./docs/images/feature-tour/08-appearance-settings.png" alt="外观设置 — 浅色模式" width="460" /> | <img src="./docs/images/feature-tour-dark/08-appearance-settings.png" alt="外观设置 — 深色模式" width="460" /> |

## 自定义编辑器样式

打开「**设置 → 外观**」即可自定义编辑器。以「**编辑态区域边框样式**」为例，可以选择「**虚线**」「**实线**」或「**无边框**」，还可让边框高度适应文字或与行高一致。

在「**编辑器颜色配置**」中选择「**浅色主题**」或「**深色主题**」，再调整「**编辑态区域边框色**」和「**编辑态区域背景色**」。两种主题独立保存颜色。使用「**无边框**」时，可搭配明显的背景色及透明度，让当前编辑范围更容易辨认。调整会实时预览，点击「**保存设置**」后保留。

下图从上到下依次为虚线、实线，以及隐藏边框并使用蓝色背景。

![深色模式下编辑态虚线、实线与无边框背景对照](./docs/images/feature-tour-dark/10-editing-styles-comparison.png)

完整截图 · [虚线边框](./docs/images/feature-tour-dark/09-editing-dashed.png) · [实线边框](./docs/images/feature-tour-dark/09-editing-solid.png) · [隐藏边框与蓝色背景](./docs/images/feature-tour-dark/09-editing-hidden.png)

---

## 核心特性

- **标签与自然语言统一纯文本编辑器（CodeMirror 6）**
  - 在同一纯文本视图中自然混排逗号分隔的 Danbooru 标签与自然语言段落，自动识别语义区块。
  - 支持快捷权重调节（`(tag:1.1)`，步进 `±0.1`，`1.0` 自动解包）与行内静音注释（`/* ... */`，节点执行时自动剔除并清理多余逗号）。
  - 统一原生撤销/重做（`Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z`）：连续输入与离散命令（补全、调权、静音、格式化、自动换行、AI Diff 应用）统一由 CodeMirror 原生历史栈管理并按独立撤销步回退。
- **本地词典高速自动补全**
  - 基于 SQLite FTS5 与 `ffdkj` Danbooru 词典（支持自定义词典地址并在设置中一键同步更新）。
  - 支持多词标签补全、中英文模糊匹配高亮、`_` 自动转空格开关；`Tab` 键或单击插入后自动追加 `, `（`Enter` 保持正常换行）。
- **同步增量翻译视图**
  - 提供三种显示模式：**关闭**、**交错行翻译**（精准对齐在每个标签/段落下方）、**分栏整段翻译**。
  - 词典已知标签毫秒级本地译出；未知标签与自然语言句子结合内容哈希缓存，通过 Bing / 阿里 / 有道 / LLM / 第三方接口增量翻译。
- **VS Code 风格外观与一键格式化**
  - 按一次 `Alt+Shift+F` 自动整理格式并刷新翻译；连续按两次 `Alt+Shift+F` 弹出确认框，可将自然语言部分格式化为每句话独占一行。
  - 单行横向滚动布局配合顶部一次性**自动换行**按钮（按逗号折超长 Tag 行、按句末标点拆多句行，插入真实换行且不切断单句）；参照 VS Code 默认主题提供多项视觉特性，且在「设置 → 外观」支持独立开关与浅色/深色主题独立自定义配色：光标所在行轻微上下边框、当前行号高亮、左侧行号显示、括号配对高亮（`()` `[]` `{}`）、落光标同名 Tag 与选中文本全文同词高亮、默认柔和背景活动高亮（可切换 `dashed` / `solid` 边框）、VS Code 风格滚动条/选区/光标。
- **多参考图预览（最多 8 张）**
  - 支持粘贴、拖拽、本地上传与 URL 导入，提供缩略图切换与灯箱大图查看。
  - 当前选择会同步到 `preview_hash`，`image` 只输出所选原图，不会把整组参考图打包输出。
- **多模态 AI 助手**
  - 支持 OpenAI 兼容接口、Gemini (agy) 和 Codex。可在多轮图文对话中讨论构图，再用修改或反推预设生成可对比的提示词。
- **双前端兼容**
  - 同时兼容 ComfyUI Vue Frontend（Nodes 2.0）与经典 LiteGraph 节点界面。

---

## 安装方式

1. 将本仓库克隆到 `ComfyUI/custom_nodes/` 目录：
   ```bash
   cd ComfyUI/custom_nodes
   git clone https://github.com/cpuopt/ComfyUI-Visual-Prompt-Editor.git
   ```
2. 安装极简 Python 依赖（标准 ComfyUI 环境通常已内置）：
   ```bash
   pip install -r ComfyUI-Visual-Prompt-Editor/requirements.txt
   ```
3. 重启 ComfyUI，在节点菜单中搜索 **Visual Prompt Editor**（分类：`Visual Prompt Editor`）。

> 仓库已附带预构建的前端产物 `web/dist/`，日常使用无需安装 Node.js。

插件跟随 ComfyUI「设置 → Comfy → 语言」的选择，内置简体中文和英文。升级插件后需重启 ComfyUI，以加载节点翻译。

---

## AI 接入与预设

在「设置 → LLM接入」中选择提供商。使用 OpenAI 兼容接口时，添加提供商并填写接口地址和密钥，获取模型列表或手动填写模型 ID。图片反推需要支持视觉输入的模型。

**Gemini (agy)** 和 **Codex** 已固定在列表顶部。先在运行 ComfyUI 的机器上安装相应 CLI，用启动 ComfyUI 的账号登录，再打开对应条目，点击「检测并获取模型」并勾选模型。详见 [Gemini 接入指南](./docs/antigravity.md) 和 [Codex 接入指南](./docs/codex.md)。

### 把常用改写要求保存为预设

在「设置 → 预设」中按修改或反推模式筛选，也可以搜索名称或提示词，复制已有预设后再调整。在系统提示词或用户提示词模板中输入 `/`，用方向键选择，按 `Enter` 或 `Tab` 插入占位符。

| 占位符 | 内容 | 示例指令 |
| --- | --- | --- |
| `{tags}` | 仅标签 | 将 `{tags}` 按主体、服饰、背景分组，去掉重复项。 |
| `{prompts}` | 完整提示词 | 保留 `{prompts}` 中的人物和构图，把光线改为日落时的暖色逆光。 |

主编辑区的 `/` 用于插入收藏，预设里的 `/` 用于插入变量。只想复用一段固定的画风描述时，把它存进收藏夹即可。

### 多轮图文对话

每条消息最多附 8 张图片，每张不超过 10 MB（PNG、JPEG、WebP）。各节点可从「历史对话」继续之前的讨论。恢复检查点会永久删除该点之后的消息。

## 反推Tagger

在节点或编辑器中，悬停预览图并点击右上角的标签图标，或右键选择「反推Tagger」。在 Diff 面板中选择「追加」（默认，另起一行）或「替换」（替换整段提示词），点击「应用」确认，也可以丢弃结果。标签跟随插件的下划线和逗号空格设置。

本地推理无需配置 LLM。请在 ComfyUI 的 Python 环境中安装 NumPy 和 ONNX Runtime。已有 `onnxruntime-gpu` 时无需另装 CPU 包。将 `SmilingWolf/wd-eva02-large-tagger-v3` 的 `model.onnx` 和 `selected_tags.csv` 放入 `ComfyUI/models/tagger/wd-eva02-large-tagger-v3/`。可用环境变量 `VPE_TAGGER_DIR` 指定替代 `models/tagger` 的目录。

点击「反推Tagger」后，先设置普通标签阈值（默认 0.35）、角色标签阈值（默认 0.85）和最大标签数（默认 50）。点击「开始反推」后，当前浏览器会记住这三个值。取消不会覆盖上次设置。标签按置信度降序排列。

模型按需加载到 CPU，空闲两分钟后释放。反推在本地完成，后续翻译按插件的翻译设置执行。

## 节点输入与输出

**节点名称**：`Visual Prompt Editor`（`VisualPromptEditorNode`）

| 端口 | 方向 | 类型 | 说明 |
| --- | --- | --- | --- |
| `text` | 可选输入 | `STRING` | 上游传入的前置提示词文本（仅连线输入） |
| `separator` | 必填参数 | `STRING` | 拼接分隔符（默认 `, `，支持 `\n`、`\t`、`\\`）；任意一侧为空时自动省略 |
| `self_text` | 必填参数 | `STRING` | 当前节点编辑的提示词内容（执行时自动移除 `/* ... */` 静音块） |
| `preview_hash` | 可选输入 | `STRING` | 由参考图选择自动更新，通常无需手填 |
| `text` | 输出 | `STRING` | 拼接清理后的最终提示词文本 |
| `image` | 输出 | `IMAGE` | 当前选中的单张原图，按 EXIF 方向校正并转为 RGB |

未选图时，依赖图片的分支不会执行，文本仍可输出。迁移工作流后，如果缩略图还在但提示原图不可用，请在新主机上重新上传原图。

---

## 常用快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Tab` / 单击 | 插入自动补全候选项并自动追加 `, ` |
| `Ctrl + Space` | 手动呼出自动补全列表 |
| `Alt + Shift + F`（按一次） | 自动整理提示词格式并刷新翻译 |
| `Alt + Shift + F`（连按两次） | 弹出确认：将自然语言部分格式化为每句话独占一行 |
| `Alt + ↑` / `Ctrl + +` | 扩展语义选区（单个标签 → 连续标签块） |
| `Alt + ↓` / `Ctrl + -` | 收缩语义选区 |
| `Ctrl + Z` / `Ctrl + Y` | 撤销 / 重做 |
| `Esc` | 关闭补全弹窗或退出当前编辑区块 |

---

## 数据存储与隐私

工作流保存节点元数据，浏览器记录部分界面偏好。ComfyUI 主机在 `<comfyui_user_dir>/visual_prompt_editor/` 下保存以下数据。

- `config.json` — 词典链接、外观与格式化开关、翻译与 LLM 接口配置及自定义预设。
- `secrets.json` — 仅存放 API Key（绝不写入工作流 JSON，也不会向浏览器返回明文）。
- `dict.db` — 本地 SQLite FTS5 Danbooru 词典索引与增量翻译缓存。
- `assets/` — 基于 SHA-256 去重的参考图本地缓存（LRU 容量上限控制）。
- `favorites.sqlite`、`favorites_images/` — 收藏片段及预览图。
- `chat.sqlite` — 各节点共享的对话历史和检查点。

仅复制工作流 JSON 不会迁移上述文件。在线翻译可能发送文本，AI 请求可能包含提示词、图片和历史消息。通过 CLI 调用模型也会使用主机登录账号的额度，请仅在可信环境启用。

---

## 本地开发与构建

[架构指南](./DESIGN.zh.md) 介绍节点执行、前后端通信和数据存储。

```bash
# 前端（Vue 3 + TypeScript + Tailwind CSS v4 + CodeMirror 6）
cd web_src
npm ci
npm run typecheck
npm test
npm run build
```

---

## 许可证

MIT
