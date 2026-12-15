# Browser extension and shared types

[简体中文](./DESIGN.zh.md)

## Overview

Module evaluation loads the stylesheet, resolves ComfyUI and registers `ComfyUI.VisualPromptEditor`. It tries `window.comfyAPI.app.app`, then `window.app`, then a dynamic import of `../../scripts/app.js`. If resolution fails the initializer returns without retry. [main.ts:resolveComfyApp] [main.ts:EXTENSION_NAME]

## Interface

| Boundary | Responsibility |
|---|---|
| [Host](./host/DESIGN.md) | Attach the node view after the original creation callback. [main.ts:beforeRegisterNodeDef] |
| [Modal](./modal/DESIGN.md) · [Components](./components/DESIGN.md) | Node and editor surfaces share preview metadata, bounds and appearance settings. [types.ts:VpeMetaV1] [types.ts:EditorAppearanceConfig] |
| [Parser](./parser/DESIGN.md) · [Editor](./editor/DESIGN.md) | Raw text, spans and tag blocks form the syntax tree. Each span carries its source range, raw and clean text, line and optional block ID. [types.ts:PromptCst] [types.ts:PromptSpan] |
| [Translation](./translation/DESIGN.md) | A result carries `zh`, `source` and `cached`. Display modes are `off`, `interleaved` and `split`. [types.ts:SegmentTranslation] [types.ts:TranslationDisplayMode] |
| [AI](./ai/DESIGN.md) · [HTTP](./api/DESIGN.md) | Presets distinguish `local_rewrite` and `image_reverse_infer`. Public configuration includes provider metadata and masked key status. [types.ts:LLMPresetId] [types.ts:PublicConfig] |
| [Utilities](./utils/DESIGN.md) | Shared helpers used by browser features. |

## Invariants

- Only `VisualPromptEditorNode` receives the wrapper. It calls the original handler with the node as `this` and returns its result after attachment. [main.ts:TARGET_NODE_NAME] [main.ts:beforeRegisterNodeDef]
- Metadata accepts schema 1 or 2. Keep `preview` as the legacy mirror of the active item. `previews`, `active_preview_index`, `modal_bounds` and `translation_mode` are optional. The declared preview limit is eight. [types.ts:VpeMetaV1] [types.ts:MAX_PREVIEW_IMAGES]
- `VpeApiError` retains HTTP status separately from the application code. Missing request ID and code default to `unknown` and `HTTP_ERROR`. [types.ts:VpeApiError]

## Side Effects

The entry adds one link per `vpe-bundled-stylesheet` ID. Setup reads modern settings, legacy settings, then HTML language in nullish order. A DOM observer follows `lang` directly and a legacy event re-reads settings. [main.ts:ensureStylesheetLoaded] [main.ts:syncLocale] [main.ts:setup]

`setLocale` lowercases the tag. Chinese matches `zh`, `zh-cn`, `zh-sg` and `zh-hans` with an optional alphabetic suffix on the last form. Other tags select English. `t` falls back by key to English and preserves numbered placeholders without a corresponding argument. [i18n.ts:setLocale] [i18n.ts:t]

## Verification

Run `npm test` and `npm run typecheck` in `web_src/`. In ComfyUI create a target and unrelated node, switch between `zh-CN` and `en`, and inspect the stylesheet link count. [../package.json:scripts]
