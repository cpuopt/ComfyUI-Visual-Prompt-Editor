# UI 组件

[English](./DESIGN.md)

## 概览

本目录按组件拆分 Vue 界面。带 `index.ts` 的目录提供命名导出，其他目录直接导入 Vue 文件。消息布局与滚动状态分别由不同组件管理。 [message/index.ts:Message] [message-scroller/index.ts:MessageScrollerProvider]

## 子目录与边界

- [附件](./attachment/DESIGN.zh.md) — 展示调用方提供的文件状态和操作。
- [徽标](./badge/DESIGN.zh.md) — 行内显示短标签。
- [消息气泡](./bubble/DESIGN.zh.md) — 在气泡内排布消息内容和回应。
- [按钮](./button/DESIGN.zh.md) — 提供原生按钮和独立的样式生成函数。
- [卡片](./card/DESIGN.zh.md) — 为调用方内容提供主题容器。
- [折叠面板](./collapsible/DESIGN.zh.md) — 封装 Reka 折叠组件，支持通过插槽组合。
- [上下文菜单](./context-menu/DESIGN.zh.md) — 在触发器子树之外显示上下文操作列表。
- [悬浮卡片](./hover-card/DESIGN.zh.md) — 通过 Reka Portal 展示预览。
- [单行输入框](./input/DESIGN.zh.md) — 将原生输入框接入 Vue 双向绑定。
- [输入框组合](./input-group/DESIGN.zh.md) — 将输入框与相邻操作组合，共用边框和焦点样式。
- [标记](./marker/DESIGN.zh.md) — 用可选文字和装饰图标分隔内容。
- [消息布局](./message/DESIGN.zh.md) — 排列头像、消息正文和元信息。
- [消息滚动容器](./message-scroller/DESIGN.zh.md) — 协调初始定位、历史消息浏览和持续增长的回复。
- [进度条](./progress/DESIGN.zh.md) — 通过裁剪指示条显示百分比。
- [可调整面板](./resizable/DESIGN.zh.md) — 由 Reka 分隔器管理面板布局和尺寸调整。
- [下拉选择](./select/DESIGN.zh.md) — 以 Reka 组件构建可滚动的选择菜单。
- [选项卡](./tabs/DESIGN.zh.md) — 通过 Reka 将标签列表与内容面板关联。
- [多行文本框](./textarea/DESIGN.zh.md) — 支持多行编辑，可按内容自动调整高度。
- [文字提示](./tooltip/DESIGN.zh.md) — 为插槽中的触发元素提供文字提示。
- [过程记录](./trace/DESIGN.zh.md) — 展示带可折叠详情的状态行。

## 验证

在 `web_src` 运行 `npm run typecheck` 和 `npm test`。各组件文档另列手动检查步骤。 [../../../package.json:scripts]
