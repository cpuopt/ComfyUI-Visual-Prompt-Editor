from __future__ import annotations

import asyncio
import io
import json
import sqlite3
from contextlib import closing
from types import SimpleNamespace

import pytest
from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from PIL import Image

from backend.asset_service import AssetService
from backend.chat_routes import register_chat_routes
from backend.chat_service import ChatService, normalize_usage
from backend.chat_store import ChatError, ChatStore
from backend.storage import ConfigStore


def png():
    output = io.BytesIO()
    Image.new("RGB", (8, 8), "blue").save(output, format="PNG")
    return output.getvalue()


def test_history_recovery_and_images_are_durable(tmp_path):
    store = ChatStore(tmp_path)
    item = store.create()
    item = store.add_image(item["id"], 0, png(), "图片.png")
    image_id = item["draft_images"][0]["id"]
    def streaming(value):
        value["messages"].append({"id": "partial", "role": "assistant", "text": "保留部分内容", "reasoning": "摘要",
                                  "images": [], "status": "streaming"})
    item = store.mutate(item["id"], item["revision"], streaming)
    recovered = ChatStore(tmp_path).get(item["id"])
    assert recovered["messages"][0]["status"] == "interrupted"
    assert recovered["messages"][0]["text"] == "保留部分内容"
    assert store.image(image_id)["data"] == png()
    with pytest.raises(ChatError, match="changed"):
        store.mutate(item["id"], 0, lambda _: None)
    store.delete(item["id"], recovered["revision"])
    with pytest.raises(ChatError):
        store.image(image_id)


def test_usage_does_not_double_count_reasoning():
    value = normalize_usage({"prompt_tokens": 10, "completion_tokens": 20, "total_tokens": 30,
                             "completion_tokens_details": {"reasoning_tokens": 8}})
    assert value == {"input": 10, "output": 20, "reasoning": 8, "cached": None, "total": 30}
    assert normalize_usage(None) is None


def test_store_closes_sqlite_handles_and_preserves_other_drafts(tmp_path):
    store = ChatStore(tmp_path)
    item = store.create()
    service = ChatService(ConfigStore(tmp_path), AssetService(tmp_path), store)
    item = service.update(item["id"], {"revision": 0, "action": "draft", "text": "未发送的草稿"})
    assert ChatStore(tmp_path).get(item["id"])["draft"] == "未发送的草稿"
    # Windows refuses this rename if a SQLite handle is left open.
    renamed = tmp_path / "chat-renamed.sqlite"
    store.path.rename(renamed)
    renamed.rename(store.path)
    assert store.get(item["id"])["draft"] == "未发送的草稿"


def test_summary_metadata_migration_preserves_history_and_order(tmp_path):
    item = {"id": "legacy", "title": "旧对话", "updated_at": 1234, "revision": 3,
            "messages": [{"id": "u", "role": "user", "text": "保留", "images": [], "status": "complete"}],
            "draft": "草稿", "draft_images": [], "model": "", "system_prompt": ""}
    with closing(sqlite3.connect(tmp_path / "chat.sqlite")) as db:
        db.execute("CREATE TABLE conversations (id TEXT PRIMARY KEY, updated REAL, revision INTEGER, body TEXT)")
        db.execute("INSERT INTO conversations VALUES (?,?,?,?)", (item["id"], 1234, 3, json.dumps(item)))
        db.commit()
    store = ChatStore(tmp_path)
    assert store.get("legacy") == item
    assert store.list() == [{"id": "legacy", "title": "旧对话", "updated_at": 1234, "revision": 3, "message_count": 1, "busy": False}]


def test_real_http_stream_multiturn_edit_retry_checkpoint_and_cancel(tmp_path):
    async def run():
        requests = []
        waiting = asyncio.Event()
        release = asyncio.Event()
        mode = "normal"

        async def model(request):
            value = await request.json()
            requests.append(value)
            if mode == "http-error":
                return web.json_response({"error": "private upstream text"}, status=503)
            if mode == "json":
                return web.json_response({"choices": [{"message": {"content": "非流式回复", "reasoning_content": "公开摘要"},
                                                       "finish_reason": "stop"}], "usage": {"prompt_tokens": 12, "completion_tokens": 6}})
            response = web.StreamResponse(headers={"Content-Type": "text/event-stream"})
            await response.prepare(request)
            async def event(data):
                data = ("data: " + json.dumps(data, ensure_ascii=False) + "\r\n\r\n").encode()
                # Split UTF-8 and SSE boundaries into separate writes.
                for offset in range(0, len(data), 7):
                    await response.write(data[offset:offset + 7])
            if mode == "wait":
                waiting.set()
                await release.wait()
                return response
            await event({"choices": [{"delta": {"reasoning_content": "可公开的推理摘要"}}]})
            await event({"choices": [{"delta": {"content": "你好，"}}]})
            await event({"choices": [{"delta": {"content": "世界"}}]})
            if mode != "incomplete":
                await event({"choices": [{"delta": {}, "finish_reason": "stop"}]})
            await event({"choices": [], "usage": {"prompt_tokens": 100, "completion_tokens": 30, "total_tokens": 130,
                                                    "completion_tokens_details": {"reasoning_tokens": 12}}})
            await response.write(b"data: [DONE]\n\n")
            return response

        upstream = web.Application()
        upstream.router.add_post("/v1/chat/completions", model)
        async with TestServer(upstream) as server:
            config = ConfigStore(tmp_path)
            config.update({"llm": {"base_url": str(server.make_url("/v1")), "model": "text-model", "vision_model": "vision-model"}})
            store = ChatStore(tmp_path)
            service = ChatService(config, AssetService(tmp_path), store)
            app = web.Application()
            routes = web.RouteTableDef()
            def wrap(name, fn):
                async def handler(request):
                    try:
                        return await fn(request, "test")
                    except ChatError as exc:
                        return web.json_response({"ok": False, "code": exc.code, "message": exc.message}, status=exc.status)
                return handler
            register_chat_routes(routes, SimpleNamespace(chat_store=store, chat_service=service), wrap, web)
            app.add_routes(routes)
            async with TestClient(TestServer(app)) as client:
                prefix = "/api/v1/vpe/chat"
                async def request(method, path, **kwargs):
                    response = await client.request(method, prefix + path, **kwargs)
                    data = await response.json()
                    assert response.status < 400, data
                    return data["data"]
                item = await request("POST", "")
                path = "/" + item["id"]
                item = await request("POST", path + f"/images?revision={item['revision']}", data=png(),
                                     headers={"X-File-Name": "%E5%9B%BE%E7%89%87.png"})
                image_id = item["draft_images"][0]["id"]
                async def generate(action="send", **values):
                    nonlocal item
                    response = await client.post(prefix + path + "/generate", json={"revision": item["revision"], "action": action, **values})
                    assert response.status == 200
                    frames = await response.text()
                    events = [json.loads(frame[6:]) for frame in frames.split("\n\n") if frame.startswith("data: ")]
                    assert events[-1]["type"] == "done"
                    item = events[-1]["conversation"]
                    return events
                item = await request("PATCH", path, json={"revision": item["revision"], "action": "settings", "model": "vision-model",
                                                         "system_prompt": "分析 {tags} {prompt}"})
                events = await generate(text="看这张图 {tag} {prompts}", tags="blue", full_text="first")
                assert requests[-1]["messages"][0]["content"] == "分析 blue first"
                assert item["system_prompt"] == "分析 {tags} {prompt}"
                assert item["messages"][0]["text"] == "看这张图 blue first"
                assert item["messages"][-1]["text"] == "你好，世界"
                assert item["messages"][-1]["reasoning"] == "可公开的推理摘要"
                assert item["messages"][-1]["usage"]["input"] == 100
                assert requests[-1]["model"] == "vision-model"
                assert requests[-1]["messages"][1]["content"][1]["image_url"]["url"].startswith("data:image/")
                assert any(e["type"] == "usage" for e in events)
                reply_id = item["messages"][-1]["id"]
                item = await request("PATCH", path, json={"revision": item["revision"], "action": "checkpoint", "message_id": reply_id})
                await generate(text="继续讨论", tags="red", full_text="second")
                assert requests[-1]["messages"][0]["content"] == "分析 red second"
                assert requests[-1]["messages"][1]["content"][0]["text"] == "看这张图 blue first"
                assert len(requests[-1]["messages"]) == 4  # system + first image user + assistant + new user
                assert requests[-1]["messages"][2]["content"] == "你好，世界"
                item = await request("PATCH", path, json={"revision": item["revision"], "action": "restore", "message_id": reply_id})
                assert len(item["messages"]) == 2
                await generate("edit", message_id=item["messages"][0]["id"], text="修改问题")
                assert len(item["messages"]) == 2
                assert requests[-1]["messages"][1]["content"][0]["text"] == "修改问题"
                await generate("retry", message_id=item["messages"][-1]["id"])
                assert len(item["messages"]) == 2
                assert store.image(image_id)["data"] == png()
                stale = await client.patch(prefix + path, json={"revision": 0, "action": "draft", "text": "旧草稿"})
                assert stale.status == 409
                mode = "json"
                await generate(text="非流式")
                assert item["messages"][-1]["text"] == "非流式回复"
                mode = "http-error"
                await generate(text="失败")
                assert item["messages"][-1]["status"] == "error"
                assert "private" not in json.dumps(item)
                mode = "incomplete"
                await generate(text="中断")
                assert item["messages"][-1]["status"] == "error"
                assert item["messages"][-1]["text"] == "你好，世界"
                mode = "wait"
                response = await client.post(prefix + path + "/generate", json={"revision": item["revision"], "text": "停止"})
                await waiting.wait()
                busy = await client.post(prefix + path + "/generate", json={"revision": item["revision"], "text": "重复"})
                assert busy.status == 409
                item = await request("POST", path + "/stop")
                assert item["messages"][-1]["status"] == "interrupted"
                await response.text()
                release.set()
                assert not service.runs
                listed = await request("GET", "")
                assert len(listed) == 1
                assert (await request("GET", path))["messages"] == item["messages"]
                await request("DELETE", path, json={"revision": item["revision"]})
                missing = await client.get(prefix + "/images/" + image_id)
                assert missing.status == 404
    asyncio.run(run())
