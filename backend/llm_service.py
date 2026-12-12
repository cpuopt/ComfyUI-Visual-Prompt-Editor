"""Multimodal prompt editing and model discovery."""

from __future__ import annotations

from typing import Any

from .asset_service import AssetService, decode_data_uri_bytes
from .llm_providers import providers, supports_effort
from .providers import LLMError, connection_for, create_provider
from .storage import DEFAULT_LLM_SYSTEM_PROMPTS, LEGACY_PRESET_ALIASES, ConfigStore

PRESET_SYSTEM_PROMPTS: dict[str, str] = DEFAULT_LLM_SYSTEM_PROMPTS


class LLMService:
    """Proxies all 4 AI editing presets through the selected provider."""

    def __init__(self, config_store: ConfigStore, asset_service: AssetService) -> None:
        self.config_store = config_store
        self.asset_service = asset_service

    async def list_models(
        self, base_url: str | None = None, api_key: str | None = None, provider_id: str = "legacy"
    ) -> dict[str, Any]:
        llm = self.config_store.load_config().get("llm", {})
        row = next((p for p in providers(llm) if p["id"] == provider_id), {"id": provider_id})
        provider = create_provider(row, self.config_store.load_secrets(), base_url, api_key)
        return await provider.list_models()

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
        ref = str(payload.get("model") or ((temp_image_base64 or asset_hash) and llm_cfg.get("vision_model"))
                  or llm_cfg.get("model") or "")
        provider, model = connection_for(llm_cfg, secrets, ref)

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

        if instruction and "{prompt}" in instruction:
            rendered_instruction = instruction.replace("{prompt}", full_text)
            user_text_parts: list[str] = [rendered_instruction]
            if selected_text and selected_text != full_text:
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
            user_text = "\n\n".join(user_text_parts) or "Please refine the prompt."

        user_content: Any
        if image_data_uri:
            user_content = [
                {"type": "text", "text": user_text},
                {"type": "image_url", "image_url": {"url": image_data_uri}},
            ]
        else:
            user_content = user_text

        system_prompt_override = str(payload.get("system_prompt_override") or "").strip()
        configured_prompts = llm_cfg.get("system_prompts") if isinstance(llm_cfg.get("system_prompts"), dict) else {}
        configured_prompt = str(configured_prompts.get(preset_id) or "").strip()
        resolved_system_prompt = (
            system_prompt_override or configured_prompt or PRESET_SYSTEM_PROMPTS[preset_id]
        )

        use_stream = bool(llm_cfg.get("stream", True))
        try:
            timeout_seconds = max(5, int(llm_cfg.get("timeout_seconds", 180)))
        except (TypeError, ValueError):
            timeout_seconds = 180

        request_body = {
            "model": model,
            "stream": use_stream,
            "messages": [
                {"role": "system", "content": resolved_system_prompt},
                {"role": "user", "content": user_content},
            ],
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
