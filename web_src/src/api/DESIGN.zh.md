# VPE HTTP 客户端

[English](./DESIGN.md)

## 概述

`VpeApiClient` 将编辑器操作转换为 `/api/v1/vpe` 下的同源 fetch 请求。调用方可传入取消信号。

## 接口

- 通过 GET 或 POST `/config` 读取或更新公开配置。POST `/dict/sync` 可传入 URL。GET `/dict/search` 使用 `q` 和 `limit`（默认 20），客户端向调用方返回条目数组。 [client.ts:getConfig] [client.ts:updateConfig] [client.ts:syncDictionary] [client.ts:searchDictionary]
- POST `/translate/batch` 发送片段和 `revision_id`，响应可同时包含结果及 `external_error`。POST `/llm/run` 返回预设、模型及结果文本。POST `/llm/models` 获取模型名称与可选能力信息。 [client.ts:translateBatch] [client.ts:runLlm] [client.ts:fetchLlmModels]
- GET `/node-preview/{id}` 解包可为空的预览。POST 发送 `{ preview }`，完成后无返回数据。两者均支持旧版字段及 `items` 和 `active_index`。 [client.ts:getNodePreview] [client.ts:saveNodePreview]

## 不变量

- 通用解码器在 HTTP 失败、缺失 JSON 或 `ok === false` 时抛出含 HTTP 状态码的 `VpeApiError`，成功时返回 `data`。GET `/dict/keys` 单独检查 HTTP 状态，直接读取 JSON 中的 `dict_version` 和 `keys`。 [client.ts:parseJsonOrThrow] [client.ts:fetchDictionaryKeys]
- POST `/assets/upload` 可接收带 `thumb=1` 或 `0` 的二进制数据，或含 `image_base64` 和 `include_thumbnail` 的 JSON。收藏图片使用 multipart 的 `file` 字段，文件名为 `preview.png`。 [client.ts:uploadImageBlob] [client.ts:uploadImageBase64] [client.ts:uploadFavoriteImage]

## 副作用

- POST `/assets/cache-url` 将来源 URL 发给后端。获取模型时可发送 API 密钥及基础地址，执行预设时会发送选中内容和全文，也可能包含图片数据。 [client.ts:cacheImageUrl] [client.ts:fetchLlmModels] [client.ts:runLlm]
- `/favorites` 系列请求负责列出和新建条目、按编码后的 ID 更新或删除条目、记录使用和修改附图。`getFavoriteImageUrl` 仅构造地址，宽度为正时附加 `w`。 [client.ts:listFavorites] [client.ts:createFavorite] [client.ts:updateFavorite] [client.ts:deleteFavorite] [client.ts:recordFavoriteUse] [client.ts:deleteFavoriteImage] [client.ts:getFavoriteImageUrl]

## 验证

在 `web_src` 运行 `npm test` 和 `npm run typecheck`。检查词典原始 JSON、失败响应以及三种上传请求体格式。
