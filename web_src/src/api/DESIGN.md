# VPE HTTP client

[简体中文](./DESIGN.zh.md)

## Overview

`VpeApiClient` translates editor operations into same-origin fetch requests under `/api/v1/vpe`. Callers provide optional abort signals.

## Interface

- Read or patch public configuration with GET or POST `/config`. POST `/dict/sync` takes an optional URL. GET `/dict/search` takes `q` and `limit` (default 20) and returns the items array to callers. [client.ts:getConfig] [client.ts:updateConfig] [client.ts:syncDictionary] [client.ts:searchDictionary]
- POST `/translate/batch` sends segments and `revision_id` and can return `external_error` alongside results. POST `/llm/run` returns preset, model and result text. POST `/llm/models` retrieves model names and optional capability metadata. [client.ts:translateBatch] [client.ts:runLlm] [client.ts:fetchLlmModels]
- GET `/node-preview/{id}` unwraps a nullable preview. POST wraps the preview in `{ preview }` and resolves without data. Both support legacy fields plus `items` and `active_index`. [client.ts:getNodePreview] [client.ts:saveNodePreview]

## Invariants

- The common decoder throws `VpeApiError` with HTTP status for failed HTTP responses, missing JSON or `ok === false`. Otherwise it returns `data`. GET `/dict/keys` checks HTTP status separately and reads `dict_version` and `keys` directly from JSON. [client.ts:parseJsonOrThrow] [client.ts:fetchDictionaryKeys]
- POST `/assets/upload` distinguishes binary data with `thumb=1` or `0` from JSON with `image_base64` and `include_thumbnail`. Favorite images use a multipart `file` field named `preview.png`. [client.ts:uploadImageBlob] [client.ts:uploadImageBase64] [client.ts:uploadFavoriteImage]

## Side Effects

- POST `/assets/cache-url` sends a source URL to the backend. Model discovery can send an API key and base URL. Preset execution sends selected and full text and may include image data. [client.ts:cacheImageUrl] [client.ts:fetchLlmModels] [client.ts:runLlm]
- The `/favorites` family lists and creates items, patches or deletes by encoded ID, records use and changes attached images. `getFavoriteImageUrl` only builds a URL and adds `w` for positive widths. [client.ts:listFavorites] [client.ts:createFavorite] [client.ts:updateFavorite] [client.ts:deleteFavorite] [client.ts:recordFavoriteUse] [client.ts:deleteFavoriteImage] [client.ts:getFavoriteImageUrl]

## Verification

From `web_src`, run `npm test` and `npm run typecheck`. Check raw dictionary JSON, a failed envelope and the three upload body formats.
