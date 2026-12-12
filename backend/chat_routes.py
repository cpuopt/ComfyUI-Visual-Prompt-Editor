"""Conversation HTTP API. Mutations use optimistic revisions across all node entry points."""
from __future__ import annotations

import asyncio
import json
from urllib.parse import unquote

from .chat_store import ChatError, MAX_ATTACHMENT_BYTES


def register_chat_routes(routes, services, wrap, web):
    prefix = "/api/v1/vpe/chat"
    store, service = services.chat_store, services.chat_service

    def result(request_id, value):
        return web.json_response({"ok": True, "request_id": request_id, "data": value},
                                 headers={"Cache-Control": "no-store"})

    async def body(request):
        value = await request.json()
        if not isinstance(value, dict):
            raise ChatError("CHAT_BODY_INVALID", "Expected a JSON object.")
        return value

    async def list_conversations(request, request_id):
        return result(request_id, store.list())

    async def create(request, request_id):
        return result(request_id, store.create())

    async def get(request, request_id):
        return result(request_id, store.get(request.match_info["id"]))

    async def update(request, request_id):
        return result(request_id, service.update(request.match_info["id"], await body(request)))

    async def delete(request, request_id):
        data = await body(request)
        service.delete(request.match_info["id"], data.get("revision"))
        return result(request_id, {"deleted": True})

    async def stop(request, request_id):
        return result(request_id, await service.stop(request.match_info["id"]))

    async def upload(request, request_id):
        raw = bytearray()
        async for chunk in request.content.iter_chunked(64 * 1024):
            raw.extend(chunk)
            if len(raw) > MAX_ATTACHMENT_BYTES:
                raise ChatError("CHAT_IMAGE_SIZE", "Each image must be at most 10 MB.", 413)
        try:
            revision = int(request.query.get("revision", ""))
        except ValueError as exc:
            raise ChatError("CHAT_CONFLICT", "A conversation revision is required.", 409) from exc
        name = unquote(request.headers.get("X-File-Name", "image"))
        return result(request_id, service.add_image(request.match_info["id"], revision, bytes(raw), name))

    async def image(request, request_id):
        attachment = store.image(request.match_info["image_id"])
        return web.Response(body=attachment["data"], content_type=attachment["mime"],
                            headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})

    async def generate(request, request_id):
        conversation_id = request.match_info["id"]
        run = service.begin(conversation_id, await body(request))
        response = web.StreamResponse(headers={"Content-Type": "text/event-stream; charset=utf-8",
                                               "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"})
        try:
            await response.prepare(request)
            while True:
                if request.transport is None or request.transport.is_closing():
                    break
                try:
                    event = await asyncio.wait_for(run.queue.get(), timeout=5)
                except asyncio.TimeoutError:
                    await response.write(b": heartbeat\n\n")
                    continue
                if event is None:
                    break
                await response.write(("data: " + json.dumps(event, ensure_ascii=False) + "\n\n").encode("utf-8"))
        except (ConnectionError, asyncio.CancelledError):
            pass
        finally:
            # Refresh/disconnect must cancel an upstream request even while no tokens arrive.
            if service.runs.get(conversation_id) is run:
                await service.stop(conversation_id)
        try:
            await response.write_eof()
        except ConnectionError:
            pass
        return response

    routes.get(prefix)(wrap("chat_list", list_conversations))
    routes.post(prefix)(wrap("chat_create", create))
    routes.get(prefix + "/images/{image_id}")(wrap("chat_image", image))
    routes.get(prefix + "/{id}")(wrap("chat_get", get))
    routes.patch(prefix + "/{id}")(wrap("chat_update", update))
    routes.delete(prefix + "/{id}")(wrap("chat_delete", delete))
    routes.post(prefix + "/{id}/images")(wrap("chat_upload", upload))
    routes.post(prefix + "/{id}/generate")(wrap("chat_generate", generate))
    routes.post(prefix + "/{id}/stop")(wrap("chat_stop", stop))
