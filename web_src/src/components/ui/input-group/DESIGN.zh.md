# 输入框组合

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

将输入框与相邻操作组合，共用边框和焦点样式。

## 接口

- `InputGroup` 将 `InputGroupInput` 或 `InputGroupTextarea` 与 `InputGroupAddon`、`InputGroupText` 和 `InputGroupButton` 组合。`inputGroupAddonVariants` 和 `inputGroupButtonVariants` 定义 `InputGroupVariants` 和 `InputGroupButtonVariants`。 [index.ts:InputGroup] [index.ts:inputGroupAddonVariants] [index.ts:inputGroupButtonVariants]

## 不变量

- 保留 `data-slot="input-group-control"` 以应用焦点样式。附加区默认 `inline-start`。直接子元素使用 `block-start` 或 `block-end` 时改为纵向布局。 [InputGroup.vue:data-slot] [InputGroupAddon.vue:align]
- 按钮默认为 `ghost` 和 `xs`。尺寸控制样式与 `data-size`，不设置内部 Button 的尺寸属性。 [InputGroupButton.vue:props]

## 副作用

- 点击装饰区域时，在父元素下聚焦首个匹配的控件、文本域或非隐藏且非文件类型的输入框。已阻止默认行为的点击及按钮、组合框等交互元素上的点击会被跳过。 [InputGroupAddon.vue:handleInputGroupAddonClick]

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 依次点击附加区中的普通文字 span 和按钮，检查焦点归属。
