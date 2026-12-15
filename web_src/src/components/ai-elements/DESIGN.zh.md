# 聊天内容展示

[English](./DESIGN.md)

## 概述

这组 Vue 组件展示聊天面板传来的消息和用量。父组件处理复制请求并控制弹窗。 [ChatMarkdown.vue:defineEmits] [ChatDialog.vue:defineEmits]

## 接口

- `ChatContext` 接收 `messages`、可选的模型窗口表 `windows` 和 `isDark`，分别显示最近一次助手回复的上下文和累计用量。 [ChatContext.vue:last] [ChatContext.vue:total]
- `ChatMarkdown` 渲染 `text`。`Reasoning` 接收 `text`、`running` 和可选的 `seconds`。`ChatDialog` 包含默认插槽，要求传入 `open` 和 `title`，转发 `update:open`。 [ChatMarkdown.vue:html] [Reasoning.vue:defineProps] [ChatDialog.vue:DialogRoot]

## 不变量

- 优先取 `context_used` 和 `context_limit`，缺失时分别尝试输入输出之和及模型窗口。仅在用量已知且上限为正时显示百分比，最高为 100%。累计值只计入已报告的总数或完整的输入输出对，无可用数据时显示未知。 [ChatContext.vue:used] [ChatContext.vue:limit] [ChatContext.vue:percent] [ChatContext.vue:total]
- Markdown 禁用原始 HTML，把图片说明转义为文本，链接使用 `_blank` 和 `noopener noreferrer`。用户手动切换前，推理区域随 `running` 自动展开或折叠。 [ChatMarkdown.vue:md] [Reasoning.vue:touched]

## 副作用

- 代码按钮通过 `copy` 传出代码文本。弹窗通过 Portal 渲染，为遮罩和内容标记所属窗口，并阻止内容区的键盘按下事件冒泡。 [ChatMarkdown.vue:click] [ChatDialog.vue:modalOwner]

## 验证方法

手动检查只有输入用量的回复、Markdown 图片和围栏代码块。确认图片显示为文字，复制事件只包含代码。

在 `web_src` 下运行 `npm run typecheck` 和 `npm test`。[../../../package.json:scripts]
