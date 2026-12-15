import asyncio
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from backend.chat_service import ChatService
from backend.chat_store import ChatStore
from backend.llm_service import LLMError, LLMService
from backend.providers import acp
from backend.providers.antigravity import AntigravityProvider, prompt_blocks
from backend.storage import ConfigStore


@pytest.fixture
def host(tmp_path, monkeypatch):
    log = tmp_path / "calls"
    peer = Path(__file__).parent / "fixtures" / "agy_acp.py"
    monkeypatch.setattr(acp, "command", lambda: [sys.executable, str(peer), str(log)])
    config = ConfigStore(tmp_path)
    row = {"type": "agy", "id": "local", "base_url": "https://ignored.invalid",
           "models": ["vision"], "efforts": {"vision": ["Low", "Extra"]}}
    config.update({"llm": {"providers": [row], "model": "@local:vision"}})
    assets = SimpleNamespace(encode_vision_base64=lambda **kwargs: "data:image/png;base64,YWJj")
    return config, assets, log


def requests(log, method):
    return [row["params"] for row in map(json.loads, log.read_text().splitlines()) if row["method"] == method]


def test_models_edit_and_reverse(host):
    config, assets, log = host
    service = LLMService(config, assets)
    assert config.load_config()["llm"]["providers"][0]["base_url"] == ""

    async def run():
        listing = await service.list_models(provider_id="local", api_key="never-send")
        assert listing == {"models": ["text", "vision"], "efforts": {"text": [], "vision": ["Low", "Extra"]}, "images": True}
        result = await service.run({"model": "@local:vision", "preset_id": "local_rewrite", "full_text": "星空"})
        assert result["result_text"] == "vision:Low"
        result = await service.run({"model": "@local:vision", "preset_id": "image_reverse_infer", "asset_hash": "image", "reasoning_effort": "Extra"})
        assert result["result_text"] == "vision:Extra"
        assert requests(log, "session/prompt")[-1]["prompt"][-1] == {"type": "image", "mimeType": "image/png", "data": "YWJj"}
        assert "never-send" not in log.read_text()
        with pytest.raises(LLMError, match="Unsupported reasoning"):
            await service.run({"model": "@local:vision", "preset_id": "local_rewrite", "reasoning_effort": "max"})
    asyncio.run(run())


def test_replay_and_cancellation(host, tmp_path):
    config, assets, log = host
    store = ChatStore(tmp_path)
    chat = ChatService(config, assets, store)
    cid = store.create()["id"]
    chat.update(cid, {"action": "settings", "revision": 0, "model": "@local:vision"})

    def begin(**kw):
        return chat.begin(cid, {"revision": store.get(cid)["revision"], **kw})

    def change(action, mid):
        chat.update(cid, {"revision": store.get(cid)["revision"], "action": action, "message_id": mid})

    async def run():
        await begin(text="first").task
        first = store.get(cid)["messages"][-1]
        assert first["status"] == "complete", first
        assert first["reasoning"] == "thinking" and first["text"] == "vision:Low"
        assert first["usage"]["total"] == 30
        assert first["context_used"] == 120 and first["context_limit"] == 8000
        change("checkpoint", first["id"])
        await begin(text="discard").task
        assert len(requests(log, "session/resume")) == 1
        assert "first" not in json.dumps(requests(log, "session/prompt")[-1])
        change("restore", first["id"])
        await begin(text="next").task
        prompt = json.dumps(requests(log, "session/prompt")[-1])
        assert "discard" not in prompt and "first" in prompt and "vision:Low" in prompt
        await begin(action="edit", message_id=store.get(cid)["messages"][0]["id"], text="replacement").task
        prompt = json.dumps(requests(log, "session/prompt")[-1])
        assert "replacement" in prompt and "first" not in prompt and "next" not in prompt
        await begin(action="retry", message_id=store.get(cid)["messages"][-1]["id"]).task
        assert json.dumps(requests(log, "session/prompt")[-1]) == prompt
        (tmp_path / "expired").touch()
        await begin(text="after expiry").task
        assert "replacement" in json.dumps(requests(log, "session/prompt")[-1])
        active = begin(text="wait")
        while (await asyncio.wait_for(active.queue.get(), 5))["type"] != "delta":
            pass
        stopped = await chat.stop(cid)
        assert stopped["messages"][-1]["status"] == "interrupted"
        assert requests(log, "session/cancel") == [{"sessionId": "s"}]
        await begin(text="tool").task
        assert store.get(cid)["messages"][-1]["error"]["code"] == "AGY_TOOL"
    asyncio.run(run())


def test_missing_executable_and_unsupported_image(tmp_path, monkeypatch):
    monkeypatch.setenv("VPE_AGY_PATH", str(tmp_path / "missing"))
    with pytest.raises(LLMError, match="VPE_AGY_PATH"):
        asyncio.run(AntigravityProvider().list_models())
    with pytest.raises(LLMError, match="image prompts"):
        prompt_blocks([{"role": "user", "content": [{"type": "image_url"}]}], False)


def test_timeout_cancels_active_prompt(host):
    _, _, log = host
    request = {"model": "vision", "messages": [{"role": "user", "content": "wait"}]}
    with pytest.raises(LLMError) as error:
        asyncio.run(AntigravityProvider().generate(request, 1))
    assert error.value.code == "AGY_TIMEOUT"
    assert requests(log, "session/cancel") == [{"sessionId": "s"}]
