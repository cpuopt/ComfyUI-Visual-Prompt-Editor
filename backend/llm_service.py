"""Multimodal prompt editing and model discovery."""

from __future__ import annotations

from typing import Any

from .asset_service import AssetService, decode_data_uri_bytes
from .llm_providers import BUILTIN_CLI_TYPES, providers, supports_effort
from .providers import LLMError, connection_for, create_provider
from .prompt_template import PLACEHOLDER, render_prompt
from .storage import LLM_MODES, LEGACY_PRESET_ALIASES, ConfigStore


class LLMService:
    """Proxies AI editing requests through the selected provider."""

    def __init__(self, config_store: ConfigStore, asset_service: AssetService) -> None:
        self.config_store = config_store
        self.asset_service = asset_service

    async def list_models(
        self, base_url: str | None = None, api_key: str | None = None, provider_id: str = "legacy"
    ) -> dict[str, Any]:
        llm = self.config_store.load_config().get("llm", {})
        fallback_type = BUILTIN_CLI_TYPES.get(provider_id, "openai")
        row = next(
            (p for p in providers(llm) if p["id"] == provider_id),
            {"id": provider_id, "type": fallback_type},
        )
        provider = create_provider(row, self.config_store.load_secrets(), base_url, api_key)
        return await provider.list_models()

    async def run(self, payload: dict[str, Any]) -> dict[str, Any]:
        raw_preset = str(payload.get("preset_id", "")).strip()
        preset_id = LEGACY_PRESET_ALIASES.get(raw_preset, raw_preset)
        if preset_id not in LLM_MODES:
            raise LLMError(
                "INVALID_PRESET",
                f"Unknown LLM preset '{preset_id}'. Supported: {', '.join(LLM_MODES)}.",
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
        ref = str(payload.get("model") or "")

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

        provider, model = connection_for(llm_cfg, secrets, ref)
        system_prompt_override = str(payload.get("system_prompt_override") or "").strip()
        tags = str(payload.get("tags") or "")
        template = instruction + "\n" + system_prompt_override
        if PLACEHOLDER.search(template):
            try:
                system_prompt_override = render_prompt(system_prompt_override, full_text, tags)
                rendered_instruction = render_prompt(instruction, full_text, tags)
            except ValueError as exc:
                raise LLMError("PROMPT_TOO_LONG", str(exc), status=400, retryable=False) from exc
            user_text_parts: list[str] = [rendered_instruction] if rendered_instruction else []
            # A tags-only template must not pull prose back in via the active range.
            if selected_text and selected_text != full_text and ("{prompt}" in template or "{prompts}" in template):
                user_text_parts.append(f"Selected text:\n{selected_text}")
            user_text = "\n\n".join(user_text_parts)
        else:
            user_text_parts = []
            if instruction:
                user_text_parts.append(f"Instruction:\n{instruction}")
            if selected_text:
                user_text_parts.append(f"Selected text:\n{selected_text}")
            if full_text and full_text != selected_text:
                user_text_parts.append(f"Full prompt context:\n{full_text}")
            user_text = "\n\n".join(user_text_parts)

        user_content: Any
        if image_data_uri:
            user_content = [{"type": "text", "text": user_text}] if user_text else []
            user_content.append({"type": "image_url", "image_url": {"url": image_data_uri}})
        else:
            user_content = user_text

        messages = []
        if system_prompt_override:
            messages.append({"role": "system", "content": system_prompt_override})
        messages.append({"role": "user", "content": user_content})

        use_stream = bool(llm_cfg.get("stream", True))
        try:
            timeout_seconds = max(5, int(llm_cfg.get("timeout_seconds", 180)))
        except (TypeError, ValueError):
            timeout_seconds = 180

        request_body = {
            "model": model,
            "stream": use_stream,
            "messages": messages,
        }

        effort = payload.get("reasoning_effort")
        if effort:
            if not supports_effort(llm_cfg, ref, effort):
                raise LLMError("INVALID_EFFORT", "Unsupported reasoning effort.", 400, False)
            request_body["reasoning_effort"] = effort
        output_text = await provider.generate(request_body, timeout_seconds)

        return {
            "preset_id": preset_id,
            "model": model,
            "result_text": output_text,
        }
