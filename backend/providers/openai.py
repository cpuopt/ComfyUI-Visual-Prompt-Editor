"""HTTP adapter for OpenAI-compatible providers."""
from __future__ import annotations

import json
from typing import Any

from ..llm_providers import effort_levels
from .base import Event, LLMError, Provider


async def sse_json(content):
    """Parse SSE across arbitrary HTTP chunks, including multiline data events."""
    data: list[str] = []
    async for raw in content:
        line = raw.decode("utf-8").rstrip("\r\n")
        if line.startswith("data:"):
            data.append(line[5:].lstrip(" "))
        elif not line and data:
            payload = "\n".join(data)
            data.clear()
            if payload == "[DONE]":
                return
            yield json.loads(payload)
    if data:
        payload = "\n".join(data)
        if payload != "[DONE]":
            yield json.loads(payload)


def normalize_usage(raw: Any):
    if not isinstance(raw, dict):
        return None
    def number(value):
        return value if isinstance(value, int) and not isinstance(value, bool) and value >= 0 else None
    details = raw.get("completion_tokens_details") or raw.get("output_tokens_details") or {}
    cached = raw.get("prompt_tokens_details") or raw.get("input_tokens_details") or {}
    details = details if isinstance(details, dict) else {}
    cached = cached if isinstance(cached, dict) else {}
    return {"input": number(raw.get("prompt_tokens", raw.get("input_tokens"))),
            "output": number(raw.get("completion_tokens", raw.get("output_tokens"))),
            "reasoning": number(details.get("reasoning_tokens")),
            "cached": number(cached.get("cached_tokens")), "total": number(raw.get("total_tokens"))}


class OpenAIProvider(Provider):
    def __init__(self, base_url, key):
        self.base_url = base_url
        self.key = key

    async def list_models(self):
        resolved_base, resolved_key = self.base_url, self.key
        if not resolved_base:
            raise LLMError(
                "LLM_NOT_CONFIGURED",
                "LLM Base URL is required to fetch available models.",
                status=400,
                retryable=False,
            )

        headers = {"Accept": "application/json"}
        if resolved_key:
            headers["Authorization"] = f"Bearer {resolved_key}"

        import aiohttp

        timeout = aiohttp.ClientTimeout(total=15)
        try:
            async with aiohttp.ClientSession(timeout=timeout, trust_env=True) as session:
                async with session.get(f"{resolved_base}/models", headers=headers) as resp:
                    if resp.status >= 400:
                        raise LLMError(
                            "LLM_MODELS_HTTP_ERROR",
                            f"GET /models returned HTTP {resp.status}.",
                            status=502,
                            retryable=resp.status >= 500 or resp.status == 429,
                        )
                    payload = await resp.json()
        except LLMError:
            raise
        except TimeoutError as exc:
            raise LLMError("LLM_TIMEOUT", "Fetching models timed out.", status=504, retryable=True) from exc
        except Exception as exc:
            raise LLMError(
                "LLM_MODELS_FAILED",
                f"Failed to fetch available models: {exc}",
                status=502,
                retryable=True,
            ) from exc

        raw_list = payload.get("data") if isinstance(payload, dict) else payload
        if not isinstance(raw_list, list):
            raise LLMError(
                "INVALID_MODELS_RESPONSE",
                "Unexpected /models response format (expected 'data' array).",
                status=502,
                retryable=False,
            )

        models = sorted(
            {
                str(item["id"]).strip()
                for item in raw_list
                if isinstance(item, dict) and item.get("id")
            }
        )
        efforts = {}
        for row in raw_list:
            if isinstance(row, dict) and row.get("id"):
                levels = effort_levels(row)
                if levels is not None:
                    efforts[str(row["id"]).strip()] = levels
        return {"models": models, "efforts": efforts}

    async def stream(self, request, timeout):
        import aiohttp

        headers = {"Accept": "text/event-stream" if request.get("stream") else "application/json"}
        if self.key:
            headers["Authorization"] = f"Bearer {self.key}"
        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=timeout), trust_env=True) as session:
                async with session.post(self.base_url + "/chat/completions", json=request, headers=headers) as response:
                    if response.status >= 400:
                        # Do not log upstream response bodies: proxies can echo credentials or user content.
                        message = f"Model endpoint returned HTTP {response.status}."
                        if response.status in (401, 403):
                            message += " Check the API key and Base URL in AI settings."
                        raise LLMError("LLM_HTTP_ERROR", message, 502,
                                        response.status == 429 or response.status >= 500)
                    if "text/event-stream" in response.headers.get("Content-Type", "").lower():
                        events = sse_json(response.content)
                    else:
                        async def single():
                            yield await response.json()
                        events = single()
                    async for event in events:
                        if event.get("error"):
                            raise LLMError("LLM_STREAM_ERROR", "Model endpoint returned a streaming error.", 502, True)
                        usage = normalize_usage(event.get("usage"))
                        choices = event.get("choices") or []
                        choice = choices[0] if choices else {}
                        delta = choice.get("delta") or choice.get("message") or {}
                        reasoning = delta.get("reasoning_content") or delta.get("reasoning")
                        text = delta.get("content")
                        finish = choice.get("finish_reason") or ("stop" if "message" in choice else None)
                        yield Event(text=text if isinstance(text, str) else "",
                                    reasoning=reasoning if isinstance(reasoning, str) else "",
                                    usage=usage, finish=finish)
        except LLMError:
            raise
        except TimeoutError as exc:
            raise LLMError("LLM_TIMEOUT", "LLM request timed out.", 504) from exc
        except Exception as exc:
            raise LLMError("LLM_REQUEST_FAILED", "Model request failed. Check the connection and AI settings.", 502) from exc
