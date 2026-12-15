# 标记

[English](./DESIGN.md) · [UI 目录](../DESIGN.zh.md)

## 概览

用可选文字和装饰图标分隔内容。

## 接口

- 导出 `Marker`、`MarkerContent`、`MarkerIcon`、`markerVariants` 和 `MarkerVariants`。根组件向 Reka 传递 `as` 和 `asChild`，默认渲染 `div`。 [index.ts:markerVariants] [Marker.vue:Props]

## 不变量

- `default` 不添加线条。`separator` 在居中文字两侧绘制线条，`border` 添加底边。图标设置了 `aria-hidden`，有意义的文字应放入内容区。 [index.ts:markerVariants] [MarkerContent.vue:data-slot] [MarkerIcon.vue:aria-hidden]

## 副作用

- 无。

## 验证

- 在 `web_src` 运行 `npm run typecheck` 和 `npm test`。 [../../../../package.json:scripts]
- 添加图标后检查分隔线对齐和可访问文本。
