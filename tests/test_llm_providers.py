import asyncio
import json
from types import SimpleNamespace

import pytest
from aiohttp import web
from aiohttp.test_utils import TestServer

from backend.chat_service import ChatService
from backend.chat_store import ChatStore, ChatError
from backend.llm_providers import effort_levels, resolve_model
from backend.llm_service import LLMError, LLMService
from backend.storage import ConfigStore


def test_migration_and_key_isolation(tmp_path):
    store = ConfigStore(tmp_path)
    public = store.update({"llm": {"model": "same", "vision_model": "photo"},
                           "secrets": {"llm_api_key": "secret-legacy-12345"}})
    rows = public["llm"]["providers"]
    assert rows[0]["models"] == ["same", "photo"]
    rows.append({"id": "second", "name": "Other", "models": ["same", "same"],
                 "base_url": "https://other.invalid/v1/", "api_key": "not-allowed"})
    public = store.update({"llm": {"providers": rows},
                           "secrets": {"provider_keys": {"second": "secret-second-12345"}}})
    assert "secret-second-12345" not in json.dumps(public)
    assert "secret-" not in store.config_path.read_text(encoding="utf-8")
    assert "not-allowed" not in json.dumps(public)
    store = ConfigStore(tmp_path)
    llm = store.load_config()["llm"]
    assert resolve_model(llm, store.load_secrets(), "same")[2] == "secret-legacy-12345"
    assert resolve_model(llm, store.load_secrets(), "@second:same") == (
        "https://other.invalid/v1", "same", "secret-second-12345")
    rows[1]["base_url"] = ""
    store.update({"llm": {"providers": rows}})
    rows[1]["base_url"] = "https://changed.invalid/v1"
    store.update({"llm": {"providers": rows[1:]}})
    store = ConfigStore(tmp_path)
    assert store.load_secrets()["llm_api_key"] == ""
    assert resolve_model(store.load_config()["llm"], store.load_secrets(), "@second:same") == (
        "https://changed.invalid/v1", "same", "secret-second-12345")
    assert store.load_config()["llm"]["model"] == ""
    assert store.update({"llm": {"providers": []}})["llm"]["model"] == ""
    assert "secret-" not in store.secrets_path.read_text(encoding="utf-8")


def test_capabilities():
    assert effort_levels({"id": "a"}) is None
    assert effort_levels({"capabilities": {"reasoning": False}}) == []
    assert effort_levels({"reasoning_effort": {"enum": ["low", "high"]}}) == ["low", "high"]
    assert effort_levels({"supported_reasoning_levels": [{"effort": "high"}]}) == ["high"]


def test_real_provider_requests(tmp_path):
    async def run():
        calls = []

        async def endpoint(request):
            body = await request.json() if request.method == "POST" else {}
            calls.append((request.path, request.headers.get("Authorization"), body))
            if request.method == "GET":
                return web.json_response({"data": [{"id": "same", "reasoning_efforts": ["low", "high"]},
                                                   {"id": "excluded", "supports_reasoning": False}]})
            return web.json_response({"choices": [{"message": {"content": "answer"}, "finish_reason": "stop"}]})

        app = web.Application()
        app.router.add_route("*", "/{path:.*}", endpoint)
        async with TestServer(app) as server:
            store = ConfigStore(tmp_path)
            rows = [{"id": name, "name": name, "base_url": str(server.make_url("/" + name)),
                     "models": ["same"], "efforts": {"same": ["low", "high"]}} for name in ("one", "two")]
            store.update({"llm": {"providers": rows, "model": "@one:same", "vision_model": "@two:same",
                                  "stream": False}, "secrets": {"provider_keys": {"one": "aaa", "two": "bbb"}}})
            assets = SimpleNamespace(encode_vision_base64=lambda **kwargs: "data:image/png;base64,AAAA")
            service = LLMService(store, assets)
            result = await service.list_models(provider_id="two")
            assert result["efforts"] == {"same": ["low", "high"], "excluded": []}
            assert calls[-1][:2] == ("/two/models", "Bearer bbb")
            await service.list_models(provider_id="two", base_url=rows[0]["base_url"])
            assert calls[-1][1] is None
            original = rows[1]["base_url"]
            rows[1]["base_url"] = str(server.make_url("/new"))
            store.update({"llm": {"providers": rows}})
            await service.list_models(provider_id="two", base_url=rows[1]["base_url"])
            assert calls[-1][:2] == ("/new/models", "Bearer bbb")
            rows[1]["base_url"] = original
            store.update({"llm": {"providers": rows}})
            with pytest.raises(LLMError) as missing:
                await service.run({"preset_id": "local_rewrite", "full_text": "test"})
            assert missing.value.code == "LLM_NOT_CONFIGURED"
            await service.run({"model": "@one:same", "preset_id": "local_rewrite", "full_text": "test"})
            assert calls[-1][:2] == ("/one/chat/completions", "Bearer aaa")
            assert "reasoning_effort" not in calls[-1][2]
            assert [m["role"] for m in calls[-1][2]["messages"]] == ["user"]
            await service.run({"model": "@one:same", "preset_id": "local_rewrite", "full_text": "test",
                               "system_prompt_override": "manual", "instruction": "edit {prompt}"})
            assert calls[-1][2]["messages"] == [
                {"role": "system", "content": "manual"},
                {"role": "user", "content": "edit test"},
            ]
            await service.run({"model": "@one:same", "preset_id": "local_rewrite", "full_text": "literal {tag}", "tags": "blue",
                               "system_prompt_override": "{prompts} {tag}", "instruction": "{tags}/{prompt}"})
            assert calls[-1][2]["messages"] == [
                {"role": "system", "content": "literal {tag} blue"},
                {"role": "user", "content": "blue/literal {tag}"},
            ]
            await service.run({"model": "@two:same", "preset_id": "image_reverse_infer", "asset_hash": "stub",
                               "full_text": "blue, prose", "tags": "blue", "selected_text": "prose",
                               "system_prompt_override": "{tags}", "instruction": "describe {tag}"})
            messages = calls[-1][2]["messages"]
            assert messages[0]["content"] == "blue"
            assert messages[1]["content"][0]["text"] == "describe blue"
            assert messages[1]["content"][1]["type"] == "image_url"
            await service.run({"preset_id": "image_reverse_infer", "asset_hash": "stub",
                               "model": "@two:same", "reasoning_effort": "low"})
            assert calls[-1][:2] == ("/two/chat/completions", "Bearer bbb")
            assert calls[-1][2]["model"] == "same" and calls[-1][2]["reasoning_effort"] == "low"
            assert [part["type"] for part in calls[-1][2]["messages"][0]["content"]] == ["image_url"]
            with pytest.raises(LLMError):
                await service.run({"preset_id": "local_rewrite", "model": "@two:excluded"})
            with pytest.raises(LLMError):
                await service.run({"preset_id": "local_rewrite", "model": "@two:same", "reasoning_effort": "max"})
            history = ChatStore(tmp_path)
            chat = ChatService(store, assets, history)
            item = history.create()
            cid = item["id"]
            item = chat.update(cid, {"revision": item["revision"], "action": "settings", "model": "@two:same",
                                     "model_ref": "@two:same", "reasoning_effort": "high"})
            await chat.begin(cid, {"revision": item["revision"], "text": "hello"}).task
            assert calls[-1][:2] == ("/two/chat/completions", "Bearer bbb")
            assert calls[-1][2]["reasoning_effort"] == "high" and calls[-1][2]["model"] == "same"
            saved = history.get(cid)
            assert saved["efforts"]["@two:same"] == "high"
            assert "bbb" not in json.dumps(saved)
            store.update({"llm": {"providers": rows[:1]}})
            with pytest.raises(ChatError):
                chat.begin(cid, {"revision": saved["revision"], "text": "do not reroute"})
    asyncio.run(run())
