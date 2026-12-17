# ComfyUI Visual Prompt Editor

<p align="center">
  <b>English</b> | <a href="./README.cn.md">简体中文</a>
</p>

<p align="center">
  Write prompts alongside reference images in a single ComfyUI node. Mix Danbooru tags with prose, read translations as you type, and pass the prompt and selected original image to separate parts of your workflow.
</p>

<p align="center">
  <img src="./docs/images/feature-tour-dark/02-editor-translation.png" alt="Visual Prompt Editor with interleaved translation" width="960" />
</p>

---

## From reference image to prompt

1. **Pick an image.** Paste or drop up to eight references and click a thumbnail to select one. Connect `text` to a text encoder and `image` to a node such as VAE Encode. For text-only workflows, leave `image` disconnected.
2. **Draft a prompt.** Extract tags ranked by confidence with the [local Image Tagger](#image-tagger), or ask a vision model to describe the scene. Review the diff before applying changes.
3. **Refine the details.** For an unfamiliar tag, click **Fetch and save** in the Danbooru Wiki panel on the left. Type `/` to insert a favorite snippet, or select a sentence for a targeted AI rewrite.

[Installation](#installation) · [AI setup and presets](#ai-setup-and-presets) · [Node reference](#node-reference) · [Keyboard shortcuts](#keyboard-shortcuts)

## Screenshots

The screenshots use sample reference images, prompts, favorites, translations, and AI responses. The editor supports light and dark themes.

### ComfyUI node

Click a thumbnail to select the output image. The node shows the current reference alongside your prompt.

| Light | Dark |
| --- | --- |
| <img src="./docs/images/feature-tour/01-node-card.png" alt="ComfyUI node — Light" width="460" /> | <img src="./docs/images/feature-tour-dark/01-node-card.png" alt="ComfyUI node — Dark" width="460" /> |

### Prompt editing & translation

Mix tags and prose, adjust weights, mute snippets with `/* ... */`, and read translations below the source text.

| Light | Dark |
| --- | --- |
| <img src="./docs/images/feature-tour/02-editor-translation.png" alt="Prompt editing & translation — Light" width="460" /> | <img src="./docs/images/feature-tour-dark/02-editor-translation.png" alt="Prompt editing & translation — Dark" width="460" /> |

### Reference image gallery

Open the full image and browse references with the arrows or thumbnail strip.

| Light | Dark |
| --- | --- |
| <img src="./docs/images/feature-tour/03-reference-gallery.png" alt="Reference image gallery — Light" width="460" /> | <img src="./docs/images/feature-tour-dark/03-reference-gallery.png" alt="Reference image gallery — Dark" width="460" /> |

### Danbooru autocomplete

English/Chinese matching, highlighted matches, and post counts. Press `Tab` or click to insert a tag with `, `.

| Light | Dark |
| --- | --- |
| <img src="./docs/images/feature-tour/04-tag-autocomplete.png" alt="Danbooru autocomplete — Light" width="460" /> | <img src="./docs/images/feature-tour-dark/04-tag-autocomplete.png" alt="Danbooru autocomplete — Dark" width="460" /> |

### Favorites quick insert

Type `/` at a blank position to find and insert saved prompt snippets.

| Light | Dark |
| --- | --- |
| <img src="./docs/images/feature-tour/05-favorites-autocomplete.png" alt="Favorites quick insert — Light" width="460" /> | <img src="./docs/images/feature-tour-dark/05-favorites-autocomplete.png" alt="Favorites quick insert — Dark" width="460" /> |

### Favorites manager

Manage snippet content, aliases, notes, preview images, and usage history.

| Light | Dark |
| --- | --- |
| <img src="./docs/images/feature-tour/06-favorites-manager.png" alt="Favorites manager — Light" width="460" /> | <img src="./docs/images/feature-tour-dark/06-favorites-manager.png" alt="Favorites manager — Dark" width="460" /> |

### AI copilot & diff preview

Rewrite a selection or infer prompts from reference images, then review the diff before applying.

| Light | Dark |
| --- | --- |
| <img src="./docs/images/feature-tour/07-ai-diff.png" alt="AI copilot & diff preview — Light" width="460" /> | <img src="./docs/images/feature-tour-dark/07-ai-diff.png" alt="AI copilot & diff preview — Dark" width="460" /> |

### Appearance settings

Configure line numbers, wrapping, active line highlights, editor colors, text sizes, and spacing.

| Light | Dark |
| --- | --- |
| <img src="./docs/images/feature-tour/08-appearance-settings.png" alt="Appearance settings — Light" width="460" /> | <img src="./docs/images/feature-tour-dark/08-appearance-settings.png" alt="Appearance settings — Dark" width="460" /> |

## Custom editor styles

Open **Settings → Appearance** to customize the editor. For example, **Editing range border style** offers **Dashed**, **Solid**, and **No border**. You can also choose whether the border fits the text or matches the line height.

In **Editor colors**, select **Light theme** or **Dark theme**, then change **Editing range border** and **Editing range background**. Each theme keeps its own colors. For a visible editing range with **No border**, choose a distinct background color and opacity. Changes preview in the editor; click **Save settings** to keep them.

From top to bottom, dashed border, solid border, and no border with a blue background.

![Editing range styles compared in dark mode](./docs/images/feature-tour-dark/10-editing-styles-comparison.png)

Full screenshots · [Dashed border](./docs/images/feature-tour-dark/09-editing-dashed.png) · [Solid border](./docs/images/feature-tour-dark/09-editing-solid.png) · [No border with a blue background](./docs/images/feature-tour-dark/09-editing-hidden.png)

---

## Highlights

- **Unified Tag & Natural-Language Editor (CodeMirror 6)**
  - Seamlessly mixes comma-separated Danbooru tags and natural-language prose in a single plain-text view.
  - Inline weight adjustment (`(tag:1.1)`, step `±0.1`, auto-unwrap at `1.0`) and inline mute comments (`/* ... */`, automatically stripped with delimiter cleanup during node execution).
  - Unified native CodeMirror undo/redo (`Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z`) with isolated atomic steps for discrete commands (autocomplete, weight adjustment, mute, format, wrap lines, AI diff).
- **Fast Local Danbooru Autocomplete**
  - Backed by SQLite FTS5 and a synced `ffdkj` Danbooru dictionary (one-click sync in Settings, customizable URL).
  - Supports multi-word tags, English/Chinese fuzzy match highlighting, optional `_` → space conversion, and `Tab` / click insertion with automatic `, ` suffix (`Enter` inserts a normal newline).
- **Synchronized Hybrid Translation**
  - Three display modes: **Off**, **Interleaved** (aligned under each visual row/tag), and **Split Paragraph**.
  - Known tags translate instantaneously from the local dictionary; unknown tags and sentences translate incrementally with content-hash caching via Bing, Alibaba, Youdao, LLM, or custom endpoints.
- **VS Code-Style Editor Appearance & Quick Formatting**
  - `Alt+Shift+F` once formats tags/whitespace and refreshes translation; pressing `Alt+Shift+F` twice quickly prompts to split natural-language prose into one sentence per line.
  - Single-line horizontal scroll layout with a one-shot **Wrap Lines** toolbar button (wraps long tag lines at commas and splits multi-sentence lines with real newlines without splitting single sentences), configurable VS Code-style visuals & per-theme custom colors (**Settings → Appearance**): active-line top/bottom hairline border, active line-number highlight, line numbers, bracket matching (`()` `[]` `{}`), cursor-on-tag duplicate highlights & selection occurrence highlights, VS Code-style scrollbar/selection/caret, soft-background active range highlight (with optional `dashed`/`solid` borders), and custom editor/text/translation/gutter/selection colors.
- **Multi-Image Reference Preview (Up to 8 Images)**
  - Attach reference images via paste, drag-and-drop, local upload, or URL with thumbnail switching and lightbox zoom.
  - Selecting a thumbnail updates `preview_hash`. The `image` output sends just the selected original.
- **Multimodal AI Copilot**
  - Discuss composition in a multi-turn chat, then use a rewrite or image-to-prompt preset and review the diff. Choose an OpenAI-compatible API, Gemini (agy), or Codex.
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

The plugin follows the language selected in ComfyUI's **Settings → Comfy → Locale**. English and Simplified Chinese are included. After upgrading the plugin, restart ComfyUI to load the node translations.

---

## AI setup and presets

Open **Settings → LLM access**. To use an OpenAI-compatible API, add a provider, enter its base URL and key, then fetch the model list or enter a model ID manually. Image-to-prompt requests require a vision model.

**Gemini (agy)** and **Codex** are pinned at the top of the provider list. Install the corresponding CLI on the ComfyUI host and sign in as the account that runs ComfyUI. Open the provider, click **Connect and fetch models**, then select the models to enable. The [Gemini](./docs/antigravity.md) and [Codex](./docs/codex.md) setup guides are in Chinese.

### Save recurring instructions as presets

In **Settings → Presets**, filter by edit or image-to-prompt mode, search by name or prompt text, or duplicate a preset to make a variation. Type `/` in the system prompt or user prompt template, choose a placeholder with the arrow keys, and press `Enter` or `Tab` to insert it.

| Placeholder | Content | Example instruction |
| --- | --- | --- |
| `{tags}` | Tags only | Group `{tags}` by subject, clothing, and background. Remove duplicates. |
| `{prompts}` | Full prompt | Keep the characters and composition in `{prompts}` and change the lighting to warm sunset backlighting. |

In the main editor, `/` inserts a favorite. In a preset, `/` inserts a variable. Save fixed text such as a favorite style description as a snippet.

### Multimodal chat

Attach up to eight images per message (PNG, JPEG, or WebP, up to 10 MB each). Open chat history from any node to resume a conversation. Restoring a checkpoint permanently deletes all messages after it.

## Image Tagger

Hover over the node or editor preview and click the tag icon in the upper right, or right-click and choose **Image Tagger**. Review the diff, choose **Append** (a new line, the default) or **Replace** (the entire prompt), then apply or discard. Tags follow the editor's underscore and comma spacing preferences.

Local inference requires NumPy and ONNX Runtime in ComfyUI's Python environment. An existing `onnxruntime-gpu` installation also works. Place `model.onnx` and `selected_tags.csv` from `SmilingWolf/wd-eva02-large-tagger-v3` in `ComfyUI/models/tagger/wd-eva02-large-tagger-v3/`. Set `VPE_TAGGER_DIR` to override the `models/tagger` directory.

Open Image Tagger to set the general threshold (default 0.35), character threshold (default 0.85), and maximum tag count (default 50). Select Start tagging to remember these values in this browser. Cancel keeps the previous settings. Tags appear in descending confidence order.

The CPU model loads on demand and unloads after two idle minutes. Tagging runs locally without an LLM. Subsequent translations follow your translation settings.

## Node Reference

**Node Name**: `Visual Prompt Editor` (`VisualPromptEditorNode`)

| Port | Direction | Type | Description |
| --- | --- | --- | --- |
| `text` | Optional Input | `STRING` | Upstream prompt text to prepend (force input) |
| `separator` | Required Widget | `STRING` | Join separator (default `, `, supports `\n`, `\t`, `\\`); omitted automatically if either side is empty |
| `self_text` | Required Widget | `STRING` | Prompt edited in the visual modal (`/* ... */` mute blocks are stripped on execution) |
| `preview_hash` | Optional Input | `STRING` | Updated automatically when you select a reference |
| `text` | Output | `STRING` | Final concatenated prompt string |
| `image` | Output | `IMAGE` | One selected original image, oriented according to EXIF and converted to RGB |

With no image selected, branches that depend on the image are blocked. The text output still works. If a thumbnail survives a workflow transfer but the original is unavailable, upload the original again on the new host.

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

The workflow stores node metadata and the browser remembers some interface preferences. The ComfyUI host stores the following data under `<comfyui_user_dir>/visual_prompt_editor/`.

- `config.json` — Dictionary URL, formatting/appearance toggles, translation & LLM endpoints/presets.
- `secrets.json` — API keys only (never written to workflow JSON and never returned in full to the browser).
- `dict.db` — Local SQLite FTS5 Danbooru dictionary and incremental translation cache.
- `assets/` — SHA-256 deduplicated preview image cache (LRU capped).
- `favorites.sqlite` and `favorites_images/` — Saved snippets and their previews.
- `chat.sqlite` — Chat history and checkpoints shared across nodes.

Copying a workflow JSON file does not transfer these files. Online translation may send text to a provider. AI requests may include prompts, images, and prior messages. CLI providers use the host account’s quota. Enable them only on trusted instances.

---

## Development

The [architecture guide](./DESIGN.md) covers node execution, client-server communication, and storage.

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
