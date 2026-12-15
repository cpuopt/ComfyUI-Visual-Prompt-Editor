# Favorite ranking and preview identity

[简体中文](./DESIGN.zh.md)

## Overview

These helpers turn favorites into autocomplete suggestions and reconcile stored image metadata with the current workflow.

## Interface

- Content normalization converts CRLF and CR to LF and trims both ends. Ranking returns items with scores and optional recency badges. Defaults reserve one recently used and one recently added slot with a total limit of 20. [favoritesSort.ts:normalizeFavoriteContent] [favoritesSort.ts:rankFavoritesForAutocomplete]
- Normalization caps the input before filtering empty entries, supplies missing IDs and clamps the active index. Only an absent or empty list permits a legacy preview. An empty collection has no active item. [previewHelper.ts:normalizePreviewCollection] [previewHelper.ts:getActivePreviewItem]

## Invariants

- An empty query fills the recent groups first, then orders remaining items by usage count, last use and creation time. With a query, each whitespace token must match alias, content or note, checked in that order. Mean score ranks first, then usage count, creation time and last use, all descending. [favoritesSort.ts:rankFavoritesForAutocomplete] [favoritesSort.ts:scoreSingleToken]
- An empty current collection accepts the saved collection. Otherwise only an exact match on ID, asset hash and source URL can move the selection. [previewHelper.ts:restorePreviewSelection]
- Both prefer an asset URL, then inline data, then an empty string. A source URL alone cannot supply a display image. Thumbnail width defaults to 384. [previewHelper.ts:resolvePreviewFullSrc] [previewHelper.ts:resolvePreviewThumbSrc]

## Side Effects

- ID generation increments a module counter and reads the clock and a random value. [previewHelper.ts:createPreviewId]
- Sorting uses derived arrays and retains references to the original favorite objects. [favoritesSort.ts:rankFavoritesForAutocomplete]

## Verification

From `web_src`, run `npm test` and `npm run typecheck`. Check tied scores and a saved selection with a reused ID but different hash.
