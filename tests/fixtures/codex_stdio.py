"""Local App Server peer used by tests. Never connects to Codex."""
import json
import sys
from pathlib import Path

log = Path(sys.argv[1])


def send(**msg):
    print(json.dumps(msg), flush=True)


def event(method, **kw):
    send(method=method, params=dict(threadId="thread", turnId="turn", **kw))


for line in sys.stdin:
    with log.open("a", encoding="utf-8") as out:
        out.write(line)
    msg = json.loads(line)
    method = msg.get("method")
    p = msg.get("params", {})
    result = {}
    if method == "initialize":
        result = {"userAgent": "codex/0.177.1"}
    elif method == "initialized":
        continue
    elif method == "account/read":
        result = {"account": None if (log.parent / "logout").exists() else {"type": "chatgpt"}}
    elif method == "model/list":
        image = bool(p.get("cursor"))
        result = {"data": [{"model": "vision" if image else "text",
                            "supportedReasoningEfforts": [{"reasoningEffort": "ultra"}] if image else [],
                            "inputModalities": ["text", "image"] if image else ["text"]}],
                  "nextCursor": None if image else "page2"}
    elif method == "config/read":
        result = {"config": {"mcp_servers": {"test": {}}}}
    elif method == "thread/start":
        assert p["ephemeral"] and p["sandbox"] == "read-only" and p["approvalPolicy"] == "never"
        assert p["config"]["mcp_servers"]["test"]["enabled"] is False
        result = {"thread": {"id": "thread", "ephemeral": True}, "sandbox": {"type": "readOnly"}}
    elif method == "mcpServerStatus/list":
        result = {"data": [{"runtimeStatus": "ready" if (log.parent / "unsafe").exists() else "disabled"}]}
    elif method == "turn/start":
        assert p["summary"] == "auto"
        text = p["input"][-1].get("text")
        event("item/started", item={"type": "reasoning", "id": "thinking"})
        event("item/reasoning/summaryTextDelta", delta="summary")
        send(id=msg["id"], result={"turn": {"id": "turn"}})
        if text == "wait":
            continue
        if text == "tool":
            send(method="item/commandExecution/requestApproval", id=43, params={})
            continue
        send(method="item/agentMessage/delta", params=dict(threadId="another", turnId="turn", delta="wrong"))
        event("item/agentMessage/delta", itemId="out", delta="OK")
        event("item/completed", item={"type": "agentMessage", "id": "out", "text": "OK"})
        event("thread/tokenUsage/updated", tokenUsage={"modelContextWindow": 1000,
              "last": {"inputTokens": 25, "outputTokens": 5, "totalTokens": 30}, "total": {"totalTokens": 90}})
        event("turn/completed", turn={"id": "turn", "status": "completed"})
        continue
    elif method is None:
        continue
    send(id=msg["id"], result=result)
