"""PromptServer HTTP route registration (/api/v1/vpe/*) with structured error envelopes."""

from __future__ import annotations

import time
import uuid
from collections.abc import Awaitable, Callable
from typing import Any

from . import get_logger
from .asset_service import AssetError, AssetService, decode_data_uri_bytes
from .dict_service import DictError, DictionaryService
from .favorites_service import FavoritesError, FavoritesService
from .llm_service import LLMError, LLMService
from .tagger_service import TaggerService
from .chat_store import ChatError, ChatStore
from .chat_service import ChatService
from .chat_routes import register_chat_routes
from .security import SecurityError
from .storage import ConfigStore, NodePreviewStore, resolve_user_data_dir
from .translation_service import TranslationError, TranslationService

API_PREFIX = "/api/v1/vpe"
_REGISTERED = False


class ServiceContainer:
    """Lazy singleton container for backend services."""

    def __init__(self) -> None:
        self.data_dir = resolve_user_data_dir()
        self.config_store = ConfigStore(self.data_dir)
        self.node_preview_store = NodePreviewStore(self.data_dir)
        cfg = self.config_store.load_config()
        self.asset_service = AssetService(
            self.data_dir,
            max_cache_mb=int(cfg.get("asset_cache_max_mb", 500)),
        )
        self.dict_service = DictionaryService(self.data_dir)
        self.translation_service = TranslationService(
            self.dict_service, self.config_store, self.data_dir
        )
        self.llm_service = LLMService(self.config_store, self.asset_service)
        self.tagger_service = TaggerService(self.asset_service)
        self.favorites_service = FavoritesService(self.data_dir)
        self.chat_store = ChatStore(self.data_dir)
        self.chat_service = ChatService(self.config_store, self.asset_service, self.chat_store)


def _error_response(
    web_mod: Any,
    request_id: str,
    code: str,
    message: str,
    status: int = 500,
    retryable: bool = False,
) -> Any:
    return web_mod.json_response(
        {
            "ok": False,
            "request_id": request_id,
            "code": code,
            "message": message,
            "retryable": retryable,
        },
        status=status,
    )


def register_routes() -> bool:
    """Register all /api/v1/vpe/* routes on ComfyUI's PromptServer if available."""
    global _REGISTERED
    if _REGISTERED:
        return True

    try:
        from aiohttp import web
        from server import PromptServer  # type: ignore[import-not-found]
    except Exception:
        return False

    if PromptServer.instance is None:
        return False

    logger = get_logger()
    services = ServiceContainer()
    routes = PromptServer.instance.routes

    def wrap_handler(
        op_name: str,
        fn: Callable[[Any, str], Awaitable[Any]],
    ) -> Callable[[Any], Awaitable[Any]]:
        async def _handler(request: Any) -> Any:
            request_id = uuid.uuid4().hex[:12]
            start = time.perf_counter()
            try:
                resp = await fn(request, request_id)
                latency_ms = int((time.perf_counter() - start) * 1000)
                logger.info("op=%s request_id=%s status=ok latency_ms=%d", op_name, request_id, latency_ms)
                return resp
            except (AssetError, DictError, FavoritesError, TranslationError, LLMError, ChatError) as exc:
                latency_ms = int((time.perf_counter() - start) * 1000)
                logger.warning(
                    "op=%s request_id=%s code=%s latency_ms=%d msg=%s",
                    op_name,
                    request_id,
                    exc.code,
                    latency_ms,
                    exc.message,
                )
                return _error_response(
                    web, request_id, exc.code, exc.message, status=exc.status, retryable=exc.retryable
                )
            except SecurityError as exc:
                latency_ms = int((time.perf_counter() - start) * 1000)
                logger.warning(
                    "op=%s request_id=%s code=%s latency_ms=%d msg=%s",
                    op_name,
                    request_id,
                    exc.code,
                    latency_ms,
                    exc.message,
                )
                return _error_response(web, request_id, exc.code, exc.message, status=400, retryable=False)
            except Exception as exc:
                latency_ms = int((time.perf_counter() - start) * 1000)
                logger.exception(
                    "op=%s request_id=%s code=INTERNAL_ERROR latency_ms=%d err=%s",
                    op_name,
                    request_id,
                    latency_ms,
                    exc,
                )
                return _error_response(
                    web,
                    request_id,
                    "INTERNAL_ERROR",
                    "Internal server error.",
                    status=500,
                    retryable=False,
                )

        return _handler

    async def handle_get_config(request: Any, request_id: str) -> Any:
        return web.json_response({"ok": True, "request_id": request_id, "data": services.config_store.get_public_config()})

    async def handle_post_config(request: Any, request_id: str) -> Any:
        body = await request.json()
        updated = services.config_store.update(body if isinstance(body, dict) else {})
        services.asset_service.max_cache_bytes = max(1, int(updated.get("asset_cache_max_mb", 500))) * 1024 * 1024
        return web.json_response({"ok": True, "request_id": request_id, "data": updated})

    async def handle_dict_sync(request: Any, request_id: str) -> Any:
        body = await request.json() if request.can_read_body else {}
        url = str((body or {}).get("url") or services.config_store.load_config().get("dict_url", "")).strip()
        result = await services.dict_service.sync_from_url(url)
        return web.json_response(
            {
                "ok": True,
                "request_id": request_id,
                "data": {"dict_version": result.dict_version, "entry_count": result.entry_count},
            }
        )

    async def handle_dict_description(request: Any, request_id: str) -> Any:
        if request.method == "GET":
            data = services.dict_service.get_description(request.query.get("tag", ""))
            return web.json_response({"ok": True, "request_id": request_id, "data": data},
                                     headers={"Cache-Control": "no-store"})
        body = await request.json()
        tag = body.get("tag") if isinstance(body, dict) else None
        if not isinstance(tag, str) or not tag.strip():
            raise DictError("INVALID_TAG", "A tag is required.")
        data = await services.dict_service.fetch_description(tag)
        return web.json_response({"ok": True, "request_id": request_id, "data": data})

    async def handle_dict_keys(request: Any, request_id: str) -> Any:
        version, gz_payload = services.dict_service.get_normalized_keys_gzip()
        return web.Response(
            body=gz_payload,
            headers={
                "Content-Type": "application/json; charset=utf-8",
                "Content-Encoding": "gzip",
                "X-VPE-Dict-Version": version,
                "X-VPE-Request-Id": request_id,
            },
        )

    async def handle_dict_search(request: Any, request_id: str) -> Any:
        q = request.query.get("q", "")
        limit = int(request.query.get("limit", "20"))
        items = services.dict_service.search(q, limit=limit)
        return web.json_response({"ok": True, "request_id": request_id, "data": {"items": items}})

    async def handle_translate_batch(request: Any, request_id: str) -> Any:
        body = await request.json()
        segments = body.get("segments", []) if isinstance(body, dict) else []
        revision_id = body.get("revision_id") if isinstance(body, dict) else None
        translations, external_error = await services.translation_service.translate_batch(segments)
        return web.json_response(
            {
                "ok": True,
                "request_id": request_id,
                "data": {
                    "revision_id": revision_id,
                    "translations": translations,
                    "external_error": external_error,
                },
            }
        )

    async def handle_tagger_run(request: Any, request_id: str) -> Any:
        body = await request.json()
        result = await services.tagger_service.run(body if isinstance(body, dict) else {})
        return web.json_response({"ok": True, "request_id": request_id, "data": result})

    async def handle_llm_run(request: Any, request_id: str) -> Any:
        body = await request.json()
        result = await services.llm_service.run(body if isinstance(body, dict) else {})
        return web.json_response({"ok": True, "request_id": request_id, "data": result})

    async def handle_llm_models(request: Any, request_id: str) -> Any:
        body = await request.json() if request.can_read_body else {}
        base_url = str((body or {}).get("base_url") or "").strip() or None
        api_key = str((body or {}).get("api_key") or "").strip() or None
        models = await services.llm_service.list_models(base_url=base_url, api_key=api_key,
                                                       provider_id=str((body or {}).get("provider_id") or "legacy"))
        return web.json_response({"ok": True, "request_id": request_id, "data": models})

    async def handle_asset_upload(request: Any, request_id: str) -> Any:
        include_thumb = request.query.get("thumb", "0") == "1"
        if request.content_type.startswith("application/json"):
            body = await request.json()
            raw = decode_data_uri_bytes(str(body.get("image_base64", "")))
            include_thumb = include_thumb or bool(body.get("include_thumbnail", False))
        else:
            raw = await request.read()
        record = services.asset_service.save_bytes(raw)
        resp_data: dict[str, Any] = {
            "asset_hash": record.asset_hash,
            "filename": record.filename,
            "mime_type": record.mime_type,
            "size_bytes": record.size_bytes,
            "url": f"{API_PREFIX}/assets/{record.asset_hash}",
        }
        if include_thumb:
            resp_data["inline_base64"] = services.asset_service.encode_thumbnail_base64(record.asset_hash)
        return web.json_response({"ok": True, "request_id": request_id, "data": resp_data})

    async def handle_asset_cache_url(request: Any, request_id: str) -> Any:
        body = await request.json()
        url = str(body.get("url", ""))
        include_thumb = bool(body.get("include_thumbnail", False))
        record = await services.asset_service.cache_remote_url(url)
        resp_data: dict[str, Any] = {
            "asset_hash": record.asset_hash,
            "filename": record.filename,
            "mime_type": record.mime_type,
            "size_bytes": record.size_bytes,
            "source_url": url,
            "url": f"{API_PREFIX}/assets/{record.asset_hash}",
        }
        if include_thumb:
            resp_data["inline_base64"] = services.asset_service.encode_thumbnail_base64(record.asset_hash)
        return web.json_response({"ok": True, "request_id": request_id, "data": resp_data})

    async def handle_asset_get(request: Any, request_id: str) -> Any:
        asset_id = request.match_info.get("hash", "")
        raw_w = request.query.get("w", "").strip()
        if raw_w.isdigit():
            target_w = int(raw_w)
            if target_w > 0:
                record = services.asset_service.get_or_create_thumbnail(asset_id, max_dim=target_w)
                return web.FileResponse(
                    path=record.path,
                    headers={
                        "Content-Type": record.mime_type,
                        "Cache-Control": "public, max-age=31536000, immutable",
                    },
                )
        record = services.asset_service.resolve_asset_file(asset_id)
        return web.FileResponse(
            path=record.path,
            headers={
                "Content-Type": record.mime_type,
                "Cache-Control": "public, max-age=31536000, immutable",
            },
        )

    async def handle_node_preview_get(request: Any, request_id: str) -> Any:
        node_id = request.match_info.get("node_id", "")
        preview = services.node_preview_store.get(node_id)
        return web.json_response({"ok": True, "request_id": request_id, "data": {"preview": preview}})

    async def handle_node_preview_post(request: Any, request_id: str) -> Any:
        node_id = request.match_info.get("node_id", "")
        body = await request.json()
        preview = body.get("preview", body) if isinstance(body, dict) else {}
        saved = services.node_preview_store.set(node_id, preview if isinstance(preview, dict) else {})
        return web.json_response({"ok": True, "request_id": request_id, "data": {"preview": saved}})

    async def handle_favorites_list(request: Any, request_id: str) -> Any:
        items = services.favorites_service.list_favorites()
        return web.json_response({"ok": True, "request_id": request_id, "data": {"items": items}})

    async def handle_favorites_create(request: Any, request_id: str) -> Any:
        body = await request.json()
        if not isinstance(body, dict):
            raise FavoritesError("INVALID_BODY", "Request body must be JSON object", status=400)
        item, created = services.favorites_service.create_favorite(
            content=str(body.get("content", "")),
            alias=str(body.get("alias", "")),
            note=str(body.get("note", "")),
            preview_image_ids=body.get("preview_image_ids") if isinstance(body.get("preview_image_ids"), list) else None,
        )
        return web.json_response({"ok": True, "request_id": request_id, "data": {"item": item, "created": created}})

    async def handle_favorites_update(request: Any, request_id: str) -> Any:
        fav_id = request.match_info.get("fav_id", "")
        body = await request.json()
        if not isinstance(body, dict):
            raise FavoritesError("INVALID_BODY", "Request body must be JSON object", status=400)
        item = services.favorites_service.update_favorite(
            fav_id,
            alias=body.get("alias") if "alias" in body else None,
            note=body.get("note") if "note" in body else None,
            content=body.get("content") if "content" in body else None,
            preview_image_ids=body.get("preview_image_ids") if "preview_image_ids" in body else None,
        )
        return web.json_response({"ok": True, "request_id": request_id, "data": {"item": item}})

    async def handle_favorites_delete(request: Any, request_id: str) -> Any:
        fav_id = request.match_info.get("fav_id", "")
        deleted = services.favorites_service.delete_favorite(fav_id)
        return web.json_response({"ok": True, "request_id": request_id, "data": {"deleted": deleted}})

    async def handle_favorites_use(request: Any, request_id: str) -> Any:
        fav_id = request.match_info.get("fav_id", "")
        item = services.favorites_service.record_use(fav_id)
        return web.json_response({"ok": True, "request_id": request_id, "data": {"item": item}})

    async def handle_favorites_image_upload(request: Any, request_id: str) -> Any:
        fav_id = request.match_info.get("fav_id", "")
        ct = request.content_type or ""
        raw_bytes = b""
        mime = ""
        if ct.startswith("multipart/"):
            reader = await request.multipart()
            while True:
                part = await reader.next()
                if part is None:
                    break
                if part.name == "file":
                    mime = part.headers.get("Content-Type", "")
                    raw_bytes = await part.read(decode=False)
                    break
        else:
            body = await request.json()
            if isinstance(body, dict) and isinstance(body.get("data_uri"), str):
                raw_bytes, mime = decode_data_uri_bytes(body["data_uri"])
        image_id, item = services.favorites_service.add_preview_image(fav_id, raw_bytes, mime)
        return web.json_response(
            {"ok": True, "request_id": request_id, "data": {"image_id": image_id, "item": item}}
        )

    async def handle_favorites_image_delete(request: Any, request_id: str) -> Any:
        fav_id = request.match_info.get("fav_id", "")
        image_id = request.match_info.get("image_id", "")
        item = services.favorites_service.remove_preview_image(fav_id, image_id)
        return web.json_response({"ok": True, "request_id": request_id, "data": {"item": item}})

    async def handle_favorites_image_get(request: Any, request_id: str) -> Any:
        image_id = request.match_info.get("image_id", "")
        raw_w = request.query.get("w", "").strip()
        max_w = int(raw_w) if raw_w.isdigit() and int(raw_w) > 0 else None
        raw_bytes, mime = services.favorites_service.read_preview_image(image_id, max_width=max_w)
        return web.Response(
            body=raw_bytes,
            headers={
                "Content-Type": mime,
                "Cache-Control": "public, max-age=31536000, immutable",
            },
        )

    register_chat_routes(routes, services, wrap_handler, web)
    routes.get(f"{API_PREFIX}/config")(wrap_handler("get_config", handle_get_config))
    routes.post(f"{API_PREFIX}/config")(wrap_handler("post_config", handle_post_config))
    routes.post(f"{API_PREFIX}/dict/sync")(wrap_handler("dict_sync", handle_dict_sync))
    routes.post(f"{API_PREFIX}/dict/description")(wrap_handler("dict_description", handle_dict_description))
    routes.get(f"{API_PREFIX}/dict/description")(wrap_handler("dict_description_local", handle_dict_description))
    routes.get(f"{API_PREFIX}/dict/keys")(wrap_handler("dict_keys", handle_dict_keys))
    routes.get(f"{API_PREFIX}/dict/search")(wrap_handler("dict_search", handle_dict_search))
    routes.post(f"{API_PREFIX}/translate/batch")(wrap_handler("translate_batch", handle_translate_batch))
    routes.post(f"{API_PREFIX}/llm/run")(wrap_handler("llm_run", handle_llm_run))
    routes.post(f"{API_PREFIX}/tagger/run")(wrap_handler("tagger_run", handle_tagger_run))
    routes.post(f"{API_PREFIX}/llm/models")(wrap_handler("llm_models", handle_llm_models))
    routes.post(f"{API_PREFIX}/assets/upload")(wrap_handler("asset_upload", handle_asset_upload))
    routes.post(f"{API_PREFIX}/assets/cache-url")(wrap_handler("asset_cache_url", handle_asset_cache_url))
    routes.get(f"{API_PREFIX}/assets/{{hash}}")(wrap_handler("asset_get", handle_asset_get))
    routes.get(f"{API_PREFIX}/node-preview/{{node_id}}")(wrap_handler("node_preview_get", handle_node_preview_get))
    routes.post(f"{API_PREFIX}/node-preview/{{node_id}}")(wrap_handler("node_preview_post", handle_node_preview_post))
    routes.get(f"{API_PREFIX}/favorites")(wrap_handler("favorites_list", handle_favorites_list))
    routes.post(f"{API_PREFIX}/favorites")(wrap_handler("favorites_create", handle_favorites_create))
    routes.get(f"{API_PREFIX}/favorites/images/{{image_id}}")(wrap_handler("favorites_image_get", handle_favorites_image_get))
    routes.patch(f"{API_PREFIX}/favorites/{{fav_id}}")(wrap_handler("favorites_update", handle_favorites_update))
    routes.delete(f"{API_PREFIX}/favorites/{{fav_id}}")(wrap_handler("favorites_delete", handle_favorites_delete))
    routes.post(f"{API_PREFIX}/favorites/{{fav_id}}/use")(wrap_handler("favorites_use", handle_favorites_use))
    routes.post(f"{API_PREFIX}/favorites/{{fav_id}}/images")(wrap_handler("favorites_image_upload", handle_favorites_image_upload))
    routes.delete(f"{API_PREFIX}/favorites/{{fav_id}}/images/{{image_id}}")(wrap_handler("favorites_image_delete", handle_favorites_image_delete))

    _REGISTERED = True
    return True
