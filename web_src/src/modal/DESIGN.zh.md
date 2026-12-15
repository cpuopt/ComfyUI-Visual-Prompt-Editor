# 编辑窗口生命周期

[English](./DESIGN.md)

## 概述

宿主向调用方提供可直接操作的 Vue 编辑器实例。即使 Vue 将控件传送到外壳之外，每个窗口也独立跟踪焦点。

## 接口

- 构造时传入 API、文本、预览集、词典键、配置和回调，可选传入窗口位置尺寸及翻译模式。后续用 `setDictKeys`、`setPreviewCollection` 和 `setConfig` 更新。 [modalHost.ts:ModalHostParams] [modalHost.ts:VisualPromptModalHost]
- 外壳提供所有者 ID，子组件可注入该值，为外部控件标记 `data-vpe-owner`。 [focus.ts:useModalFocus] [focus.ts:useModalOwner]

## 不变量

- Escape 仅关闭当前聚焦的窗口。输入法组字、键码 229、重复按键、事件已阻止默认行为或同一所有者存在 `data-vpe-overlay` 时均跳过。 [focus.ts:useModalFocus]
- 关闭时先标记销毁，再上报位置和尺寸。之后调用更新方法或再次销毁均无效。 [modalHost.ts:destroy]

## 副作用

- 挂载时向页面主体添加 `.vpe-vue-mount`。销毁时上报位置和尺寸，随后卸载 Vue、移除容器并调用 `onClose`。 [modalHost.ts:VisualPromptModalHost] [modalHost.ts:destroy]
- 挂载和卸载时成对注册及移除窗口捕获监听器 `pointerdown`、`focusin` 和 `keydown`。窗口处理 Escape 后立即阻止事件继续传播。 [focus.ts:useModalFocus]

## 验证

在 `web_src` 运行 `npm test` 和 `npm run typecheck`。同时打开两个窗口，先在带所有者标记的浮层内按 Escape，再在所属窗口内验证。
