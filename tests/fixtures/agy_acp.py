"""Minimal ACP peer, run as a real stdio subprocess by test_agy.py."""
import json
import sys
from pathlib import Path

log = Path(sys.argv[1])
assert "tools: [send_message]" in Path(".agents/agents/vpe-chat.md").read_text()
model = "text"
level = "Low"


def send(**data):
    print(json.dumps({"jsonrpc": "2.0", **data}), flush=True)


def update(kind, **data):
    send(method="session/update", params={"sessionId": "s", "update": {"sessionUpdate": kind, **data}})


def option(key, current, values):
    return {"id": key, "currentValue": current, "type": "select",
            "options": [{"name": v, "value": v} for v in values]}


def config():
    opts = [option("model", model, ["text", "vision"]), option("mode", "default", ["default"])]
    if model == "vision":
        opts.append(option("thought_level", level, ["Low", "Extra"]))
    return opts


for raw in sys.stdin.buffer:
    packet = json.loads(raw)
    params = packet.get("params", {})
    method = packet.get("method")
    with log.open("a", encoding="utf8") as file:
        print(json.dumps(packet), file=file)
    if method == "initialize":
        result = {"protocolVersion": 1, "agentCapabilities": {"promptCapabilities": {"image": True},
                                                             "sessionCapabilities": {"resume": {}}}}
    elif method == "session/resume":
        assert params["sessionId"] == "s"
        if (log.parent / "expired").exists():
            send(id=packet["id"], error={"code": -32002, "message": "Session not found"})
            continue
        result = {"sessionId": "s", "configOptions": config()}
    elif method == "session/new":
        assert params["mcpServers"] == []
        result = {"sessionId": "s", "configOptions": config()}
    elif method == "session/set_config_option":
        if params["configId"] == "model":
            model = params["value"]
        elif params["configId"] == "thought_level":
            level = params["value"]
        result = {"configOptions": config()}
    elif method == "session/prompt":
        parts = params["prompt"]
        if parts[-1].get("text") == "wait":
            update("agent_message_chunk", content={"type": "text", "text": "partial"})
            continue
        if parts[-1].get("text") == "tool":
            send(id=123, method="session/request_permission", params={})
            assert json.loads(sys.stdin.buffer.readline())["result"]["outcome"]["outcome"] == "cancelled"
            update("tool_call", title="blocked")
            continue
        update("agent_thought_chunk", content={"type": "text", "text": "thinking"})
        update("agent_message_chunk", content={"type": "text", "text": model + ":"})
        update("agent_message_chunk", content={"type": "text", "text": level})
        update("usage_update", used=120, size=8000)
        result = {"stopReason": "end_turn", "usage": {"inputTokens": 20, "outputTokens": 10, "totalTokens": 30}}
    elif method == "session/cancel":
        break
    else:
        raise AssertionError(packet)
    send(id=packet["id"], result=result)
