# 收藏排序与预览标识

[English](./DESIGN.md)

## 概述

这些函数将收藏转换为补全建议，并将已保存的图片元数据与当前工作流对照。

## 接口

- 内容规范化将 CRLF 和 CR 转为 LF 并去除首尾空白。排序结果包含条目、得分和可选的近期标记。默认各保留一项最近使用和最近添加的收藏，总上限为 20。 [favoritesSort.ts:normalizeFavoriteContent] [favoritesSort.ts:rankFavoritesForAutocomplete]
- 规范化时先限制输入数量，再过滤空项、补齐 ID 并限制活动索引范围。仅当列表缺失或长度为零时才使用旧版单图。空集合没有活动项。 [previewHelper.ts:normalizePreviewCollection] [previewHelper.ts:getActivePreviewItem]

## 不变量

- 查询为空时先填近期分组，剩余项按使用次数、最后使用时间和创建时间降序排列。有查询时按空白切词，每个词都必须命中，依次检查别名、内容、备注。结果按平均分、使用次数、创建时间和最后使用时间降序排列。 [favoritesSort.ts:rankFavoritesForAutocomplete] [favoritesSort.ts:scoreSingleToken]
- 当前集合为空时直接采用已保存的集合。否则只有 ID、资源哈希和来源 URL 全部一致才恢复选择。 [previewHelper.ts:restorePreviewSelection]
- 原图和缩略图依次使用资源地址、内联数据和空字符串。只有来源 URL 时无法显示图片。缩略图默认宽度为 384。 [previewHelper.ts:resolvePreviewFullSrc] [previewHelper.ts:resolvePreviewThumbSrc]

## 副作用

- 生成 ID 会递增模块计数器，并读取当前时间和随机值。 [previewHelper.ts:createPreviewId]
- 排序操作作用于派生数组，结果保留对原收藏对象的引用。 [favoritesSort.ts:rankFavoritesForAutocomplete]

## 验证

在 `web_src` 运行 `npm test` 和 `npm run typecheck`。检查同分排序，以及 ID 相同但哈希不同的预览选择。
