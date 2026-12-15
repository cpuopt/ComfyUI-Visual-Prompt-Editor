# 前端构建与分发

[English](./DESIGN.md)

## 概述

ComfyUI 提供预构建的 ES 模块。私有 npm 包将 Vue、CodeMirror 和 Tailwind 编译到 Python 声明的目录中。浏览器在运行时提供宿主应用。[package.json:dependencies] [vite.config.ts:build] [../__init__.py:WEB_DIRECTORY]

## 接口

- [运行时与模块索引](./src/DESIGN.zh.md) 从 `src/main.ts` 启动。库名为 `ComfyUIVisualPromptEditor`，输出文件为 `visual_prompt_editor.js` 和 `visual_prompt_editor.css`。[vite.config.ts:lib] [vite.config.ts:assetFileNames]
- Vite 和 TypeScript 都把 `@/` 解析到 `src/`。严格的 ES2022 类型检查覆盖 Vue 文件、声明和 TypeScript 测试。`lint` 和 `typecheck` 均调用 `vue-tsc --noEmit`。[tsconfig.json:compilerOptions] [vite.config.ts:resolve] [package.json:scripts]

## 不变量

CSS 文件名必须与 JS 模块按相对路径构造的 URL 一致。构建关闭 CSS 拆分。Rollup 内联动态导入，将以 `/scripts/app.js` 结尾的路径视为外部依赖。运行时回退导入使用变量和 `@vite-ignore`。[vite.config.ts:cssCodeSplit] [vite.config.ts:rollupOptions] [src/main.ts:ensureStylesheetLoaded] [src/main.ts:resolveComfyApp]

## 副作用

构建前会清空 `../web/dist`。手写文件应放在该目录之外。修改导入的语言 JSON 后也要重新构建。[vite.config.ts:emptyOutDir] [src/i18n.ts:messages]

## 验证

在已安装依赖的 `web_src/` 中运行 `npm test` 和 `npm run typecheck`。发布检查时运行 `npm run build`，核对两个输出文件名及 ComfyUI 内的样式加载情况。[package.json:scripts]
