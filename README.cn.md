# ComfyUI Visual Prompt Editor

<p align="center">
  <a href="./README.md">English</a> | <b>简体中文</b>
</p>

<p align="center">
  一款独立的 ComfyUI 自定义提示词节点插件：集多参考图预览、VS Code 风格纯文本 Danbooru 标签与自然语言混合编辑器（CodeMirror 6）、同步增量翻译及 OpenAI 兼容多模态 AI 助手于一体。
</p>

<p align="center">
  <img src="./docs/images/modal-editor.png" alt="Visual Prompt Editor 主编辑弹窗" width="960" />
</p>

---

## 界面预览

### ComfyUI 节点外观（`Visual Prompt Editor`）

<p align="center">
  <img src="./docs/images/node-card.png" alt="Visual Prompt Editor 节点外观" width="440" />
</p>

- 单节点支持最多 **8 张参考图**（粘贴、拖拽、本地上传或链接导入），支持缩略图切换与灯箱大图查看。
- 参考图元数据独立保存，更换预览图不会触发 ComfyUI 重新采样缓存失效。

### 本地 Danbooru 词典自动补全

<p align="center">
  <img src="./docs/images/modal-autocomplete.png" alt="Danbooru 词典自动补全" width="900" />
</p>

- 支持多词标签、中英文匹配高亮与热度标记，按 `Tab` 或单击插入后自动追加 `, `（按 `Enter` 正常换行）。

### VS Code 风格外观设置与 AI 助手

<p align="center">
  <img src="./docs/images/modal-settings-ai.png" alt="VS Code 外观设置与 AI 助手面板" width="900" />
</p>

- 在「**设置 → 外观**」中为每一项 VS Code 风格视觉特性（当前行上下微边框、当前行号高亮、左侧行号、自动换行、括号配对高亮、选中同词高亮、滚动条/选区/光标样式）提供独立开关，并支持浅色 / 深色主题独立自定义编辑器颜色，底部可随时展开多模态 **AI 辅助编辑**面板。

---

## 核心特性

- **标签与自然语言统一纯文本编辑器（CodeMirror 6）**
  - 在同一纯文本视图中自然混排逗号分隔的 Danbooru 标签与自然语言段落，自动识别语义区块。
  - 支持快捷权重调节（`(tag:1.1)`，步进 `±0.1`，`1.0` 自动解包）与行内静音注释（`/* ... */`，节点执行时自动剔除并清理多余逗号）。
  - 双层原子撤销：编辑区内细粒度 `Ctrl+Z`，退出编辑区后自动合并为单条文档级撤销记录。
- **本地词典高速自动补全**
  - 基于 SQLite FTS5 与 `ffdkj` Danbooru 词典（支持自定义词典地址并在设置中一键同步更新）。
  - 支持多词标签补全、中英文模糊匹配高亮、`_` 自动转空格开关；`Tab` 键或单击插入后自动追加 `, `（`Enter` 保持正常换行）。
- **同步增量翻译视图**
  - 提供三种显示模式：**关闭**、**交错行翻译**（精准对齐在每个标签/段落下方）、**分栏整段翻译**。
  - 词典已知标签毫秒级本地译出；未知标签与自然语言句子结合内容哈希缓存，通过 Bing / 阿里 / 有道 / LLM / 第三方接口增量翻译。
- **VS Code 风格外观与一键格式化**
  - 按一次 `Alt+Shift+F` 自动整理格式并刷新翻译；连续按两次 `Alt+Shift+F` 弹出确认框，可将自然语言部分格式化为每句话独占一行。
  - 参照 VS Code 默认主题提供多项视觉特性，且**每一项均在「设置 → 外观」提供独立开关**（并支持浅色 / 深色主题独立自定义编辑器背景、原文、翻译、行号、边框与选区颜色）：光标所在行轻微上下边框、当前行号高亮、左侧行号显示、自动换行、括号配对高亮（`()` `[]` `{}`）、选中文本全文同词高亮、VS Code 风格滚动条/选区/光标。
- **多参考图预览（最多 8 张）**
  - 支持粘贴、拖拽、本地上传与 URL 导入，提供缩略图切换与灯箱大图查看。
  - 参考图元数据保存在 `node.properties.vpe_meta`，更换参考图不会触发 ComfyUI 节点缓存失效。
- **多模态 AI 助手**
  - 兼容 OpenAI Chat / Vision API，支持选中片段改写、参考图反推提示词、自定义预设，以及应用前的 Diff 对比预览。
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

---

## 节点输入与输出

**节点名称**：`Visual Prompt Editor`（`VisualPromptEditorNode`）

| 端口 | 方向 | 类型 | 说明 |
| --- | --- | --- | --- |
| `text` | 可选输入 | `STRING` | 上游传入的前置提示词文本（仅连线输入） |
| `separator` | 必填参数 | `STRING` | 拼接分隔符（默认 `, `，支持 `\n`、`\t`、`\\`）；任意一侧为空时自动省略 |
| `self_text` | 必填参数 | `STRING` | 当前节点编辑的提示词内容（执行时自动移除 `/* ... */` 静音块） |
| `text` | 输出 | `STRING` | 拼接清理后的最终提示词文本 |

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

所有运行期持久化数据均保存在 git 仓库之外的 `<comfyui_user_dir>/visual_prompt_editor/` 目录中：

- `config.json` — 词典链接、外观与格式化开关、翻译与 LLM 接口配置及自定义预设。
- `secrets.json` — 仅存放 API Key（绝不写入工作流 JSON，也不会向浏览器返回明文）。
- `dict.db` — 本地 SQLite FTS5 Danbooru 词典索引与增量翻译缓存。
- `assets/` — 基于 SHA-256 去重的参考图本地缓存（LRU 容量上限控制）。

---

## 本地开发与构建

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
