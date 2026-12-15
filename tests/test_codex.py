import asyncio
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from backend.chat_service import ChatService
from backend.chat_store import ChatStore
from backend.llm_service import LLMService, LLMError
from backend.providers import codex, codex_app_server
from backend.storage import ConfigStore


@pytest.fixture
def host(tmp_path, monkeypatch):
    log = tmp_path / "calls"
    peer = Path(__file__).parent / "fixtures" / "codex_stdio.py"
    monkeypatch.setattr(codex_app_server, "command", lambda: [sys.executable, "-X", "utf8", str(peer), str(log)])
    config = ConfigStore(tmp_path)
    row = {"id": "local", "type": "codex", "models": ["vision"], "efforts": {"vision": ["ultra"]}}
    config.update({"llm": {"providers": [row], "model": "@local:vision"}})
    assets = SimpleNamespace(encode_vision_base64=lambda **kw: "data:image/png;base64,YWJj")
    return config, assets, log


def calls(log, method):
    return [m["params"] for m in map(json.loads, log.read_text(encoding="utf-8").splitlines()) if m.get("method") == method]


def test_discovery_images_and_login(host, tmp_path):
    config, assets, log = host
    service = LLMService(config, assets)

    async def run():
        result = await service.list_models(provider_id="local", api_key="do-not-forward")
        assert result["models"] == ["text", "vision"]
        assert result["vision_models"] == ["vision"] and result["efforts"]["vision"] == ["ultra"]
        assert result["auth"] == "chatgpt"
        for preset in ("local_rewrite", "image_reverse_infer"):
            result = await service.run({"model": "@local:vision", "preset_id": preset, "reasoning_effort": "ultra",
                                        "asset_hash": "preview" if preset == "image_reverse_infer" else None})
            assert result["result_text"] == "OK"
        turn = calls(log, "turn/start")[-1]
        assert turn["effort"] == "ultra"
        assert turn["input"][-1] == {"type": "image", "url": "data:image/png;base64,YWJj"}
        assert "do-not-forward" not in log.read_text(encoding="utf-8")
        (tmp_path / "unsafe").touch()
        with pytest.raises(LLMError, match="MCP disabled"):
            await service.run({"model": "@local:vision", "preset_id": "local_rewrite"})
        assert len(calls(log, "turn/start")) == 2
        (tmp_path / "logout").touch()
        with pytest.raises(LLMError, match="codex login"):
            await service.list_models(provider_id="local")
    asyncio.run(run())


def test_chat_lifecycle(host, tmp_path, monkeypatch):
    config, assets, log = host
    store = ChatStore(tmp_path)
    chat = ChatService(config, assets, store)
    cid = store.create()["id"]
    chat.update(cid, {"action": "settings", "revision": 0, "model": "@local:vision"})

    def begin(**kw):
        return chat.begin(cid, {"revision": store.get(cid)["revision"], **kw})

    def last_input():
        return json.dumps(calls(log, "turn/start")[-1]["input"])

    async def run():
        await begin(text="first").task
        reply = store.get(cid)["messages"][-1]
        assert reply["status"] == "complete", reply
        assert reply["text"] == "OK" and reply["reasoning"] == "summary"
        assert reply["context_used"] == 30 and reply["context_limit"] == 1000
        for action in ("checkpoint", "restore"):
            chat.update(cid, {"action": action, "message_id": reply["id"], "revision": store.get(cid)["revision"]})
            if action == "checkpoint":
                await begin(text="discard").task
                assert "first" not in last_input() and len(calls(log, "thread/start")) == 1
        await begin(text="next").task
        assert "first" in last_input() and "discard" not in last_input()
        await begin(action="edit", text="replacement", message_id=store.get(cid)["messages"][0]["id"]).task
        assert "first" not in last_input() and "replacement" in last_input()
        monkeypatch.setattr(codex, "IDLE_SECONDS", 0.03)
        await begin(action="retry", message_id=store.get(cid)["messages"][-1]["id"]).task
        assert "next" not in last_input() and "replacement" in last_input()
        await asyncio.sleep(0.12)
        assert chat.sessions[cid][1].server is None
        active = begin(text="wait")
        while (await asyncio.wait_for(active.queue.get(), 5))["type"] != "delta":
            pass
        stopped = await chat.stop(cid)
        assert "replacement" in last_input()
        assert stopped["messages"][-1]["status"] == "interrupted"
        assert calls(log, "turn/interrupt")[-1] == {"threadId": "thread", "turnId": "turn"}
        await begin(text="tool").task
        assert store.get(cid)["messages"][-1]["error"]["code"] == "CODEX_TOOL"
        with pytest.raises(LLMError, match="timed out"):
            await codex.CodexProvider().generate({"model": "vision", "messages": [{"role": "user", "content": "wait"}]}, 1)
    asyncio.run(run())
