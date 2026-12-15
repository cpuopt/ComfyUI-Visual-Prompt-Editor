# 浏览器扩展与共享类型

[English](./DESIGN.md)

## 概述

模块加载时先引入样式，再查找 ComfyUI 并注册 `ComfyUI.VisualPromptEditor`。依次尝试 `window.comfyAPI.app.app`、`window.app`、动态导入 `../../scripts/app.js`。查找失败时初始化函数直接返回，没有重试。[main.ts:resolveComfyApp] [main.ts:EXTENSION_NAME]

## 接口

| 模块边界 | 职责 |
|---|---|
| [宿主适配](./host/DESIGN.zh.md) | 在原创建回调结束后挂载节点视图。[main.ts:beforeRegisterNodeDef] |
| [弹窗](./modal/DESIGN.zh.md) · [组件](./components/DESIGN.zh.md) | 节点与编辑器视图共用预览元数据、窗口边界与外观配置。[types.ts:VpeMetaV1] [types.ts:EditorAppearanceConfig] |
| [解析器](./parser/DESIGN.zh.md) · [编辑器](./editor/DESIGN.zh.md) | 原文、片段和标签块组成语法树。片段携带源范围、原文、清理后文本、行号和可选块 ID。[types.ts:PromptCst] [types.ts:PromptSpan] |
| [翻译](./translation/DESIGN.zh.md) | 结果包含 `zh`、`source`、`cached`。显示模式为 `off`、`interleaved`、`split`。[types.ts:SegmentTranslation] [types.ts:TranslationDisplayMode] |
| [AI](./ai/DESIGN.zh.md) · [HTTP](./api/DESIGN.zh.md) | 预设分为 `local_rewrite` 和 `image_reverse_infer`。公开配置包含提供商元数据和脱敏密钥状态。[types.ts:LLMPresetId] [types.ts:PublicConfig] |
| [工具函数](./utils/DESIGN.zh.md) | 浏览器功能共用的辅助函数。 |

## 不变量

- 仅包装 `VisualPromptEditorNode`。以节点为 `this` 调用原处理函数，挂载后返回原结果。[main.ts:TARGET_NODE_NAME] [main.ts:beforeRegisterNodeDef]
- 元数据接受版本 1 或 2。`preview` 保留当前项的兼容副本。`previews`、`active_preview_index`、`modal_bounds` 和 `translation_mode` 均可选。预览数量上限常量为 8。[types.ts:VpeMetaV1] [types.ts:MAX_PREVIEW_IMAGES]
- `VpeApiError` 分别保留 HTTP 状态和应用错误码。缺失的请求 ID 和错误码分别回退为 `unknown` 和 `HTTP_ERROR`。[types.ts:VpeApiError]

## 副作用

入口按 `vpe-bundled-stylesheet` ID 去重并插入样式链接。初始化依次读取新版设置、旧版设置和 HTML 语言，遇空值再回退。DOM 观察器直接跟随 `lang`，旧版事件则触发重新读取设置。[main.ts:ensureStylesheetLoaded] [main.ts:syncLocale] [main.ts:setup]

`setLocale` 将语言标记转为小写。`zh`、`zh-cn`、`zh-sg`、`zh-hans` 匹配中文，最后一种还可带字母地区后缀。其他标记选择英文。`t` 按键回退到英文，找不到对应参数时保留数字占位符。[i18n.ts:setLocale] [i18n.ts:t]

## 验证

在 `web_src/` 运行 `npm test` 和 `npm run typecheck`。在 ComfyUI 创建目标节点和另一种节点，切换 `zh-CN` 与 `en` 并检查样式链接数量。[../package.json:scripts]
