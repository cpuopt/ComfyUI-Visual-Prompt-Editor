# 进度条

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

通过裁剪指示条显示百分比。

## 接口

- `Progress` 接收 Reka 的 `ProgressRootProps` 和可选 `class`。包装层单独处理样式并转发其他属性。 [index.ts:Progress] [Progress.vue:delegatedProps]

## 不变量

- 变换将缺失或为 null 的 `modelValue` 视为 0，向左平移 `100 - modelValue` 个百分点。代码不限制范围，也不按 `max` 换算，按比例填充时应传入 0 至 100。 [Progress.vue:ProgressIndicator]

## 副作用

- 无。

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 检查 0、50 和 100 三个值的填充宽度。
