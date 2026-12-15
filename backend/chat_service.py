"""Real multimodal chat streaming, cancellation and durable linear histories."""
from __future__ import annotations

import asyncio
import time
import uuid
from dataclasses import dataclass, field
from typing import Any

from .chat_store import MAX_TEXT, ChatError, ChatStore, checked_text
from .prompt_template import PLACEHOLDER, render_prompt
from .llm_providers import supports_effort
from .providers import LLMError, connection_for
from .providers.base import Provider
from .providers.openai import normalize_usage

ACTIVE = ("waiting", "reasoning", "streaming")


@dataclass
class ChatRun:
    queue: asyncio.Queue = field(default_factory=asyncio.Queue)
    task: asyncio.Task | None = None


class ChatService:
    def __init__(self, config_store, asset_service, store: ChatStore):
        self.config = config_store
        self.assets = asset_service
        self.store = store
        self.runs: dict[str, ChatRun] = {}
        self.sessions: dict[str, tuple[str, Provider]] = {}

    def _discard(self, conversation_id):
        previous = self.sessions.pop(conversation_id, None)
        if previous:
            previous[1].discard()

    def _idle(self, conversation_id):
        if conversation_id in self.runs:
            raise ChatError("CHAT_BUSY", "Stop the current response before changing this conversation.", 409)

    def update(self, conversation_id, payload):
        action = payload.get("action")
        if action != "draft":
            self._idle(conversation_id)
        def change(item):
            if action == "draft":
                item["draft"] = checked_text(payload.get("text", ""))
                if "image_ids" in payload:
                    ids = payload["image_ids"]
                    if not isinstance(ids, list) or any(not isinstance(i, str) for i in ids):
                        raise ChatError("CHAT_IMAGES_INVALID", "Invalid image list.")
                    existing = {a["id"]: a for a in item["draft_images"]}
                    if any(i not in existing for i in ids):
                        raise ChatError("CHAT_IMAGES_INVALID", "Only attached draft images can be retained.")
                    item["draft_images"] = [existing[i] for i in dict.fromkeys(ids)]
            elif action == "settings":
                if "reasoning_effort" in payload:
                    ref = checked_text(payload.get("model_ref", ""), 2048)
                    effort = checked_text(payload["reasoning_effort"], 32)
                    if effort and not supports_effort(self.config.load_config()["llm"], ref, effort):
                        raise ChatError("INVALID_EFFORT", "Unsupported reasoning effort.")
                    item.setdefault("efforts", {})[ref] = effort
                for key, limit in (("model", 2048), ("system_prompt", 20_000), ("title", 160)):
                    if key in payload:
                        item[key] = checked_text(payload[key], limit)
            elif action in ("checkpoint", "restore"):
                index = self._message_index(item, payload.get("message_id"))
                message = item["messages"][index]
                if action == "checkpoint":
                    if message["role"] != "assistant" or message["status"] not in ("complete", "interrupted"):
                        raise ChatError("CHAT_CHECKPOINT_INVALID", "Only a finished assistant turn can be a checkpoint.")
                    message["checkpoint"] = not message.get("checkpoint", False)
                else:
                    if not message.get("checkpoint"):
                        raise ChatError("CHAT_CHECKPOINT_INVALID", "Checkpoint no longer exists.")
                    item["messages"] = item["messages"][:index + 1]
            else:
                raise ChatError("CHAT_ACTION_INVALID", "Unknown conversation operation.")
        updated = self.store.mutate(conversation_id, payload.get("revision"), change, cleanup=action in ("draft", "restore"))
        if action == "restore" or (action == "settings" and {"system_prompt", "model", "reasoning_effort"}.intersection(payload)):
            self._discard(conversation_id)
        return updated

    @staticmethod
    def _message_index(item, message_id):
        for index, message in enumerate(item["messages"]):
            if message["id"] == message_id:
                return index
        raise ChatError("CHAT_MESSAGE_NOT_FOUND", "Message no longer exists.", 404)

    def delete(self, conversation_id, revision):
        self._idle(conversation_id)
        self.store.delete(conversation_id, revision)
        self._discard(conversation_id)

    def add_image(self, conversation_id, revision, raw, name):
        self._idle(conversation_id)
        return self.store.add_image(conversation_id, revision, raw, name)

    def _model(self, item):
        cfg = self.config.load_config().get("llm", {})
        model = item["model"]
        try:
            provider, upstream = connection_for(cfg, self.config.load_secrets(), model)
        except LLMError as exc:
            code = "CHAT_MODEL_INVALID" if model else exc.code
            raise ChatError(code, exc.message, exc.status, exc.retryable) from exc
        return model, cfg, upstream, provider

    def begin(self, conversation_id, payload):
        self._idle(conversation_id)
        action = payload.get("action", "send")
        full_text = checked_text(payload.get("full_text", ""))
        tags = checked_text(payload.get("tags", ""))
        def expand(template):
            try:
                return checked_text(render_prompt(template, full_text, tags, MAX_TEXT))
            except ValueError as exc:
                raise ChatError("CHAT_TEXT_INVALID", str(exc)) from exc

        connection = None
        system = ""
        def prepare(item):
            nonlocal connection, system
            system = expand(item["system_prompt"])
            if not item["model"]:
                item["model"] = next((m["model_ref"] for m in reversed(item["messages"])
                                      if m.get("model_ref")), "")
            # Store what was actually sent. Retry and history replay keep this snapshot.
            if action == "send":
                text = expand(checked_text(payload.get("text", "")).strip())
                if not text and not item["draft_images"]:
                    raise ChatError("CHAT_EMPTY", "Enter a message or attach an image.")
                item["messages"].append({"id": uuid.uuid4().hex, "role": "user", "text": text,
                                         "images": item["draft_images"], "status": "complete", "created_at": time.time()})
                item["draft"], item["draft_images"] = "", []
            elif action in ("edit", "retry"):
                index = self._message_index(item, payload.get("message_id"))
                message = item["messages"][index]
                if action == "edit":
                    if message["role"] != "user":
                        raise ChatError("CHAT_EDIT_INVALID", "Only user messages can be edited.")
                    text = expand(checked_text(payload.get("text", "")).strip())
                    if not text and not message["images"]:
                        raise ChatError("CHAT_EMPTY", "Message cannot be empty.")
                    message["text"] = text
                    item["messages"] = item["messages"][:index + 1]
                else:
                    if message["role"] != "assistant" or index == 0:
                        raise ChatError("CHAT_RETRY_INVALID", "Choose an assistant reply to retry.")
                    item["messages"] = item["messages"][:index]
            else:
                raise ChatError("CHAT_ACTION_INVALID", "Unknown generation operation.")
            connection = self._model(item)  # Pin the route before committing a destructive edit.
            model, cfg, upstream, _ = connection
            effort = item.get("efforts", {}).get(model)
            if effort and not supports_effort(cfg, model, effort):
                effort = None
            if not item["title"]:
                item["title"] = next((m["text"][:60] for m in item["messages"] if m["role"] == "user" and m["text"]), "")
            windows = cfg.get("chat_context_windows", {})
            limit = windows.get(model) if isinstance(windows, dict) else None
            item["messages"].append({"id": uuid.uuid4().hex, "role": "assistant", "text": "", "reasoning": "",
                                     "images": [], "status": "waiting", "created_at": time.time(), "model": upstream,
                                     "model_ref": model,
                                     "reasoning_effort": effort,
                                     "usage": None, "context_limit": limit if isinstance(limit, int) and limit > 0 else None})
        item = self.store.mutate(conversation_id, payload.get("revision"), prepare, cleanup=True)
        # Never resume a discarded future. After restart or a destructive edit
        # the provider receives the retained SQLite history in a new session.
        continuation = self.sessions.pop(conversation_id, None)
        model_ref, _, _, provider = connection
        if continuation:
            prior = item["messages"][-3] if len(item["messages"]) >= 3 else {}
            previous = continuation[1]
            if (action == "send" and provider.supports_resume and type(previous) is type(provider)
                    and not PLACEHOLDER.search(item["system_prompt"])
                    and prior.get("id") == continuation[0] and prior.get("model_ref") == model_ref):
                connection = (*connection[:3], previous)
            else:
                previous.discard()
        run = ChatRun()
        run.queue.put_nowait({"type": "conversation", "conversation": item})
        self.runs[conversation_id] = run
        run.task = asyncio.create_task(self._generate(item, run, connection, system))
        return run

    async def stop(self, conversation_id):
        run = self.runs.get(conversation_id)
        if run and run.task:
            run.task.cancel()
            try:
                await run.task
            except asyncio.CancelledError:
                # Cancellation before the task first runs still needs durable finalization.
                item = self.store.get(conversation_id)
                message = item["messages"][-1]
                if message["status"] in ACTIVE:
                    message["status"] = "interrupted"
                    item = self.store.progress(conversation_id, message, finished=True)
                self.runs.pop(conversation_id, None)
                run.queue.put_nowait({"type": "done", "conversation": item})
                run.queue.put_nowait(None)
        return self.store.get(conversation_id)

    async def _generate(self, item, run, connection, system):
        conversation_id = item["id"]
        reply = item["messages"][-1]
        started = time.monotonic()
        saved = started
        reasoning_started = None
        async def emit(kind, **values):
            await run.queue.put({"type": kind, **values})
        try:
            _, cfg, model, provider = connection
            messages: list[dict[str, Any]] = [{"role": "system", "content": system or "You are a helpful assistant."}]
            for m in item["messages"][:-1]:
                if m["role"] == "assistant" and m["status"] == "error":
                    continue
                if m["role"] == "assistant" and not m["text"]:
                    continue
                content: Any = m["text"]
                if m["images"]:
                    content = [{"type": "text", "text": m["text"] or "Please describe these images."}]
                    for attachment in m["images"]:
                        image = self.store.image(attachment["id"])
                        uri = await asyncio.to_thread(self.assets.encode_vision_base64, raw_bytes=image["data"])
                        content.append({"type": "image_url", "image_url": {"url": uri}})
                messages.append({"role": m["role"], "content": content})
            body = {"model": model, "messages": messages, "stream": bool(cfg.get("stream", True))}
            if reply.get("reasoning_effort"):
                body["reasoning_effort"] = reply["reasoning_effort"]
            if body["stream"] and cfg.get("chat_include_usage", True):
                body["stream_options"] = {"include_usage": True}
            completed = False
            async for event in provider.stream(body, max(5, int(cfg.get("timeout_seconds", 180)))):
                if event.context_limit:
                    reply["context_limit"] = event.context_limit
                if event.context_used is not None:
                    reply["context_used"] = event.context_used
                if event.usage:
                    reply["usage"] = event.usage
                    await emit("usage", usage=event.usage)
                if event.finish:
                    completed = True
                    reply["finish_reason"] = event.finish
                for kind, text in (("reasoning", event.reasoning), ("text", event.text)):
                    if not text and not (kind == "reasoning" and event.reasoning_started):
                        continue
                    if kind == "reasoning":
                        if reasoning_started is None:
                            reasoning_started = time.monotonic()
                        reply["reasoning"] += text
                        reply["status"] = "reasoning"
                    else:
                        reply["text"] += text
                        reply["status"] = "streaming"
                        if reasoning_started is not None and "reasoning_seconds" not in reply:
                            reply["reasoning_seconds"] = round(time.monotonic() - reasoning_started, 2)
                    await emit("delta", field=kind, text=text)
                if time.monotonic() - saved >= 0.25:
                    self.store.progress(conversation_id, reply)
                    saved = time.monotonic()
            if not completed:
                raise ChatError("LLM_INCOMPLETE_STREAM", "Connection ended before the model finished. Partial output was preserved.", 502, True)
            reply["status"] = "complete"
            if provider.session_id:
                self.sessions[conversation_id] = (reply["id"], provider)
        except asyncio.CancelledError:
            reply["status"] = "interrupted"
        except Exception as exc:
            reply["status"] = "error"
            reply["error"] = {"code": exc.code if isinstance(exc, (ChatError, LLMError)) else "LLM_REQUEST_FAILED",
                              "message": exc.message if isinstance(exc, (ChatError, LLMError)) else "Model request failed. Check the connection and AI settings.",
                              "retryable": exc.retryable if isinstance(exc, (ChatError, LLMError)) else True}
        finally:
            if conversation_id not in self.sessions:
                connection[3].discard()
            reply["duration_seconds"] = round(time.monotonic() - started, 2)
            if reasoning_started is not None and "reasoning_seconds" not in reply:
                reply["reasoning_seconds"] = round(time.monotonic() - reasoning_started, 2)
            try:
                final = self.store.progress(conversation_id, reply, finished=True)
                await emit("done", conversation=final)
            finally:
                self.runs.pop(conversation_id, None)
                await run.queue.put(None)
