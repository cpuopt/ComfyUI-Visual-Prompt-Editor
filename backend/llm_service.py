"""Unified OpenAI-compatible multimodal LLM copilot proxy."""

from __future__ import annotations

from typing import Any

from .asset_service import AssetService, decode_data_uri_bytes
from .storage import DEFAULT_LLM_SYSTEM_PROMPTS, LEGACY_PRESET_ALIASES, ConfigStore

PRESET_SYSTEM_PROMPTS: dict[str, str] = DEFAULT_LLM_SYSTEM_PROMPTS


class LLMError(ValueError):
    """Structured error for LLM proxy calls."""

    def __init__(self, code: str, message: str, status: int = 500, retryable: bool = True) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.retryable = retryable


class LLMService:
    """Proxies all 4 AI editing presets through a single OpenAI-compatible API client."""

    def __init__(self, config_store: ConfigStore, asset_service: AssetService) -> None:
        self.config_store = config_store
        self.asset_service = asset_service

    async def list_models(
        self, base_url: str | None = None, api_key: str | None = None
    ) -> list[str]:
        """Fetch available model IDs from OpenAI-compatible GET {base_url}/models."""
        cfg = self.config_store.load_config()
        secrets = self.config_store.load_secrets()
        llm_cfg = cfg.get("llm", {})

        resolved_base = (base_url or str(llm_cfg.get("base_url", ""))).strip().rstrip("/")
        resolved_key = (api_key or secrets.get("llm_api_key", "")).strip()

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
                        detail = await resp.text()
                        raise LLMError(
                            "LLM_MODELS_HTTP_ERROR",
                            f"GET /models returned HTTP {resp.status}: {detail[:200]}",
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
        return models

    async def run(self, payload: dict[str, Any]) -> dict[str, Any]:
        raw_preset = str(payload.get("preset_id", "")).strip()
        preset_id = LEGACY_PRESET_ALIASES.get(raw_preset, raw_preset)
        if preset_id not in PRESET_SYSTEM_PROMPTS:
            raise LLMError(
                "INVALID_PRESET",
                f"Unknown LLM preset '{preset_id}'. Supported: {', '.join(PRESET_SYSTEM_PROMPTS)}.",
                status=400,
                retryable=False,
            )

        selected_text = str(payload.get("selected_text", ""))
        full_text = str(payload.get("full_text", ""))
        instruction = str(payload.get("instruction", "")).strip()
        asset_hash = payload.get("asset_hash")
        temp_image_base64 = payload.get("temp_image_base64")

        cfg = self.config_store.load_config()
        secrets = self.config_store.load_secrets()
        llm_cfg = cfg.get("llm", {})
        base_url = str(llm_cfg.get("base_url", "")).rstrip("/")
        model = str(llm_cfg.get("model", "")).strip()
        vision_model = str(llm_cfg.get("vision_model", "")).strip() or model
        api_key = secrets.get("llm_api_key", "")

        if not base_url or not model:
            raise LLMError(
                "LLM_NOT_CONFIGURED",
                "LLM base_url or model is not configured.",
                status=400,
                retryable=False,
            )

        image_data_uri: str | None = None
        if temp_image_base64:
            raw_bytes = decode_data_uri_bytes(str(temp_image_base64))
            image_data_uri = self.asset_service.encode_vision_base64(raw_bytes=raw_bytes)
        elif asset_hash:
            image_data_uri = self.asset_service.encode_vision_base64(asset_hash=str(asset_hash))

        if preset_id == "image_reverse_infer" and not image_data_uri:
            raise LLMError(
                "IMAGE_REQUIRED",
                "Multimodal reverse-inference requires a node preview image or temporary uploaded image.",
                status=400,
                retryable=False,
            )

        user_text_parts: list[str] = []
        if instruction:
            user_text_parts.append(f"Instruction:\n{instruction}")
        if selected_text:
            user_text_parts.append(f"Selected text:\n{selected_text}")
        if full_text and full_text != selected_text:
            user_text_parts.append(f"Full prompt context:\n{full_text}")
        user_text = "\n\n".join(user_text_parts) or "Please refine the prompt."

        user_content: Any
        if image_data_uri:
            user_content = [
                {"type": "text", "text": user_text},
                {"type": "image_url", "image_url": {"url": image_data_uri}},
            ]
            chosen_model = vision_model
        else:
            user_content = user_text
            chosen_model = model

        system_prompt_override = str(payload.get("system_prompt_override") or "").strip()
        configured_prompts = llm_cfg.get("system_prompts") if isinstance(llm_cfg.get("system_prompts"), dict) else {}
        configured_prompt = str(configured_prompts.get(preset_id) or "").strip()
        resolved_system_prompt = (
            system_prompt_override or configured_prompt or PRESET_SYSTEM_PROMPTS[preset_id]
        )

        request_body = {
            "model": chosen_model,
            "temperature": 0.4,
            "messages": [
                {"role": "system", "content": resolved_system_prompt},
                {"role": "user", "content": user_content},
            ],
        }

        headers = {"Content-Type": "application/json"}
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"

        import aiohttp

        timeout = aiohttp.ClientTimeout(total=int(llm_cfg.get("timeout_seconds", 60)))
        try:
            async with aiohttp.ClientSession(timeout=timeout, trust_env=True) as session:
                async with session.post(
                    f"{base_url}/chat/completions",
                    json=request_body,
                    headers=headers,
                ) as resp:
                    if resp.status >= 400:
                        detail = await resp.text()
                        raise LLMError(
                            "LLM_HTTP_ERROR",
                            f"LLM endpoint returned HTTP {resp.status}: {detail[:200]}",
                            status=502,
                            retryable=resp.status >= 500 or resp.status == 429,
                        )
                    data = await resp.json()
        except LLMError:
            raise
        except TimeoutError as exc:
            raise LLMError("LLM_TIMEOUT", "LLM request timed out.", status=504, retryable=True) from exc
        except Exception as exc:
            raise LLMError("LLM_REQUEST_FAILED", f"LLM request failed: {exc}", status=502, retryable=True) from exc

        try:
            output_text = str(data["choices"][0]["message"]["content"]).strip()
        except Exception as exc:
            raise LLMError(
                "INVALID_LLM_RESPONSE",
                f"Unexpected OpenAI-compatible response payload: {exc}",
                status=502,
                retryable=False,
            ) from exc

        return {
            "preset_id": preset_id,
            "model": chosen_model,
            "result_text": output_text,
        }
