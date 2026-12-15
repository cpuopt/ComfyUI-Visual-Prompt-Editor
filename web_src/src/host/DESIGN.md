# ComfyUI node adapter

[简体中文](./DESIGN.zh.md)

## Overview

`ComfyHostAdapter` connects native widgets and workflow properties to a Vue node card and its editor. Each attachment owns its modal, preview revision and save queue.

## Interface

- `attachToNode(node)` hides `self_text`, `separator` and `preview_hash` if present. It mounts `NodeCard` and registers the panel as a nonserialized DOM widget when supported. The hidden hash serializer reads the active asset from metadata or returns an empty string. [adapter.ts:attachToNode] [adapter.ts:hideNativeWidget]
- The attachment allows one open editor. Cached or default configuration and current keys support immediate opening. The adapter shares in-flight loads and can force a dictionary refresh after synchronization. [adapter.ts:openEditorModal] [adapter.ts:ensureConfig] [adapter.ts:ensureDictKeys]

## Invariants

- Accept `vpe_meta` schemas 1 and 2 and normalize to version 2. Keep legacy `preview` synchronized with `previews[active_preview_index]`. Writes set inline data to null when embedding is disabled. [adapter.ts:readMeta] [adapter.ts:writeMeta]
- Backend fallback requires a usable node ID, skips a single local image and awaits queued saves. Revision checks discard stale renders. Save failures leave workflow properties in place. ID `-1` is treated as absent. [adapter.ts:renderPreview] [adapter.ts:persistMeta] [adapter.ts:getNodeIdString]
- Appending respects `MAX_PREVIEW_IMAGES` and selects the new item. Replacing an existing item preserves its ID. [adapter.ts:uploadBlob] [adapter.ts:fetchUrlImage]

## Side Effects

- Text and separator changes update native values, call available callbacks and invalidate the canvas. Metadata writes notify the graph. Configure and serialize wrap the original handlers. Removal destroys the editor and unmounts the card before calling the original handler. [adapter.ts:attachToNode] [adapter.ts:writeMeta]
- Window bounds and translation mode persist in metadata with per-node local storage as a fallback. The default mode is `interleaved`. [adapter.ts:readStoredNodeBounds] [adapter.ts:readStoredNodeTranslationMode] [adapter.ts:saveStoredNodeBounds] [adapter.ts:saveStoredNodeTranslationMode]
- Paste prefers an image file over HTML or plain HTTP(S) URLs. A selected URL without an asset hash may trigger backend caching when enabled. [adapter.ts:onPaste] [adapter.ts:renderPreview]

## Verification

From `web_src`, run `npm test` and `npm run typecheck`. Restore a workflow, switch the preview, inspect the serialized hash and remove the node with its editor open.
