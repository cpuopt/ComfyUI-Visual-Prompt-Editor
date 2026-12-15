# Frontend build and distribution

[简体中文](./DESIGN.zh.md)

## Overview

ComfyUI serves a prebuilt ES module. The private npm package compiles Vue, CodeMirror and Tailwind into the directory Python advertises. The browser supplies the host application at runtime. [package.json:dependencies] [vite.config.ts:build] [../__init__.py:WEB_DIRECTORY]

## Interface

- [Runtime and module map](./src/DESIGN.md) starts at `src/main.ts`. The library name is `ComfyUIVisualPromptEditor`. The output pair is `visual_prompt_editor.js` and `visual_prompt_editor.css`. [vite.config.ts:lib] [vite.config.ts:assetFileNames]
- Both Vite and TypeScript resolve `@/` under `src/`. Strict ES2022 type checking covers Vue files, declarations and TypeScript tests. Both `lint` and `typecheck` call `vue-tsc --noEmit`. [tsconfig.json:compilerOptions] [vite.config.ts:resolve] [package.json:scripts]

## Invariants

Keep the CSS basename synchronized with the URL constructed relative to the JS module. CSS splitting is disabled. Rollup inlines dynamic imports and treats paths ending in `/scripts/app.js` as external. The runtime fallback import uses a variable and `@vite-ignore`. [vite.config.ts:cssCodeSplit] [vite.config.ts:rollupOptions] [src/main.ts:ensureStylesheetLoaded] [src/main.ts:resolveComfyApp]

## Side Effects

A build empties `../web/dist` before writing. Keep hand-authored files outside this directory. Changes to imported locale JSON also need a rebuild. [vite.config.ts:emptyOutDir] [src/i18n.ts:messages]

## Verification

From `web_src/` with dependencies installed, run `npm test` and `npm run typecheck`. For release checks run `npm run build` and verify both filenames and stylesheet loading in ComfyUI. [package.json:scripts]
