# ComfyUI Visual Prompt Editor

<p align="center">
  <b>English</b> | <a href="./README.cn.md">简体中文</a>
</p>

<p align="center">
  A standalone ComfyUI custom node with multi-image reference previews, a VS Code-inspired plain-text Danbooru tag &amp; natural-language prompt editor (CodeMirror 6), synchronized incremental translation, and an OpenAI-compatible multimodal AI copilot.
</p>

<p align="center">
  <img src="./docs/images/modal-editor.png" alt="Visual Prompt Editor Modal" width="960" />
</p>

---

## Screenshots

### ComfyUI Node (`Visual Prompt Editor`)

<p align="center">
  <img src="./docs/images/node-card.png" alt="Visual Prompt Editor Node Card" width="440" />
</p>

- Supports up to **8 reference images** per node (paste, drag-and-drop, local upload, or URL) with thumbnail switching and lightbox zoom.
- Changing reference images never invalidates ComfyUI execution caching.

### Smart Danbooru Autocomplete

<p align="center">
  <img src="./docs/images/modal-autocomplete.png" alt="Danbooru Autocomplete Dropdown" width="900" />
</p>

- Fuzzy English/Chinese match highlighting, post-count badges, and `Tab` / click insertion with automatic `, ` suffix (`Enter` keeps normal newline behavior).

### VS Code-Style Appearance Settings & AI Copilot

<p align="center">
  <img src="./docs/images/modal-settings-ai.png" alt="VS Code Appearance Settings and AI Copilot Dock" width="900" />
</p>

- Every VS Code-style visual option (active-line top/bottom hairline border, active line-number highlight, line numbers, word wrap, bracket matching, selection match highlights, and chrome style) plus per-theme custom editor colors has an individual toggle in **Settings → Appearance**, alongside the expandable multimodal **AI Copilot** dock.

---

## Highlights

- **Unified Tag & Natural-Language Editor (CodeMirror 6)**
  - Seamlessly mixes comma-separated Danbooru tags and natural-language prose in a single plain-text view.
  - Inline weight adjustment (`(tag:1.1)`, step `±0.1`, auto-unwrap at `1.0`) and inline mute comments (`/* ... */`, automatically stripped with delimiter cleanup during node execution).
  - Dual-tier undo: fine-grained `Ctrl+Z` while editing, squashed into a single atomic document history entry on commit.
- **Fast Local Danbooru Autocomplete**
  - Backed by SQLite FTS5 and a synced `ffdkj` Danbooru dictionary (one-click sync in Settings, customizable URL).
  - Supports multi-word tags, English/Chinese fuzzy match highlighting, optional `_` → space conversion, and `Tab` / click insertion with automatic `, ` suffix (`Enter` inserts a normal newline).
- **Synchronized Hybrid Translation**
  - Three display modes: **Off**, **Interleaved** (aligned under each visual row/tag), and **Split Paragraph**.
  - Known tags translate instantaneously from the local dictionary; unknown tags and sentences translate incrementally with content-hash caching via Bing, Alibaba, Youdao, LLM, or custom endpoints.
- **VS Code-Style Editor Appearance & Quick Formatting**
  - `Alt+Shift+F` once formats tags/whitespace and refreshes translation; pressing `Alt+Shift+F` twice quickly prompts to split natural-language prose into one sentence per line.
  - Configurable VS Code-style visuals & per-theme custom colors (each with an independent toggle in **Settings → Appearance**): active-line top/bottom hairline border, active line-number highlight, line numbers, word wrap, bracket matching (`()` `[]` `{}`), selection occurrence highlights, VS Code-style scrollbar/selection/caret, and custom editor/text/translation/gutter/selection colors.
- **Multi-Image Reference Preview (Up to 8 Images)**
  - Attach reference images via paste, drag-and-drop, local upload, or URL with thumbnail switching and lightbox zoom.
  - Preview metadata is stored in `node.properties.vpe_meta`, so swapping reference images never invalidates ComfyUI execution caching.
- **Multimodal AI Copilot**
  - OpenAI-compatible chat & vision API support for local selection rewrite, image-to-prompt reverse inference, custom presets, and inline diff preview before applying.
- **Dual-Frontend Compatible**
  - Works with both ComfyUI Vue Frontend (Nodes 2.0) and LiteGraph fallback.

---

## Installation

1. Clone this repository into your `ComfyUI/custom_nodes/` directory:
   ```bash
   cd ComfyUI/custom_nodes
   git clone https://github.com/cpuopt/ComfyUI-Visual-Prompt-Editor.git
   ```
2. Install minimal Python dependencies (usually already present in ComfyUI):
   ```bash
   pip install -r ComfyUI-Visual-Prompt-Editor/requirements.txt
   ```
3. Restart ComfyUI and search for **Visual Prompt Editor** (`Category: Visual Prompt Editor`).

> Prebuilt frontend assets are included in `web/dist/`. No Node.js installation is required for regular use.

---

## Node Reference

**Node Name**: `Visual Prompt Editor` (`VisualPromptEditorNode`)

| Port | Direction | Type | Description |
| --- | --- | --- | --- |
| `text` | Optional Input | `STRING` | Upstream prompt text to prepend (force input) |
| `separator` | Required Widget | `STRING` | Join separator (default `, `, supports `\n`, `\t`, `\\`); omitted automatically if either side is empty |
| `self_text` | Required Widget | `STRING` | Prompt edited in the visual modal (`/* ... */` mute blocks are stripped on execution) |
| `text` | Output | `STRING` | Final concatenated prompt string |

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Tab` / Click | Accept autocomplete suggestion and append `, ` |
| `Ctrl + Space` | Manually open autocomplete |
| `Alt + Shift + F` (×1) | Auto-format prompt and refresh translation |
| `Alt + Shift + F` (×2) | Prompt to format natural-language prose into one sentence per line |
| `Alt + ↑` / `Ctrl + +` | Expand semantic selection (tag → contiguous tag block) |
| `Alt + ↓` / `Ctrl + -` | Shrink semantic selection |
| `Ctrl + Z` / `Ctrl + Y` | Undo / Redo |
| `Esc` | Close autocomplete or exit current editing range |

---

## Configuration & Privacy

All persistent runtime files are stored outside the git repository under `<comfyui_user_dir>/visual_prompt_editor/`:

- `config.json` — Dictionary URL, formatting/appearance toggles, translation & LLM endpoints/presets.
- `secrets.json` — API keys only (never written to workflow JSON and never returned in full to the browser).
- `dict.db` — Local SQLite FTS5 Danbooru dictionary and incremental translation cache.
- `assets/` — SHA-256 deduplicated preview image cache (LRU capped).

---

## Development

```bash
# Frontend (Vue 3 + TypeScript + Tailwind CSS v4 + CodeMirror 6)
cd web_src
npm ci
npm run typecheck
npm test
npm run build
```

---

## License

MIT
