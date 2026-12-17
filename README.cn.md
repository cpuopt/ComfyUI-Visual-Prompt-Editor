# ComfyUI Visual Prompt Editor

<p align="center">
  <a href="./README.md">English</a> | <b>简体中文</b>
</p>

<p align="center">
  一款独立的 ComfyUI 自定义提示词节点插件：集多参考图预览、VS Code 风格纯文本 Danbooru 标签与自然语言混合编辑器（CodeMirror 6）、同步增量翻译及 OpenAI 兼容多模态 AI 助手于一体。
</p>

<p align="center">
  <img src="./docs/images/feature-tour-dark/02-editor-translation.png" alt="提示词编辑器与交错翻译" width="960" />
</p>

---

## 界面预览

以下截图使用演示参考图、提示词、收藏、译文和 AI 回复，展示编辑器的浅色与深色主题。

### ComfyUI 节点卡片

单节点支持最多 **8 张参考图**，提供缩略图切换与提示词输入。更换参考图不会使 ComfyUI 执行缓存失效。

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

插件跟随 ComfyUI「设置 → Comfy → 语言」的选择，内置简体中文和英文。升级插件后需重启 ComfyUI，以加载节点翻译。

---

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
