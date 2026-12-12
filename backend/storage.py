"""Local data directory resolution, atomic file writes, and config/secrets storage."""

from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from typing import Any

from . import redact_value
from .llm_providers import catalog, providers, secret_name

DEFAULT_DICT_URL = (
    "https://raw.githubusercontent.com/ffdkj/"
    "ffdkj-Danbooru_Tag-Chinese-English-Translation-Table/main/tag.sqlite"
)

LEGACY_PRESET_ALIASES: dict[str, str] = {
    "full_polish": "local_rewrite",
    "cn_to_prompt": "local_rewrite",
}

DEFAULT_LLM_SYSTEM_PROMPTS: dict[str, str] = {
    "local_rewrite": (
        "You are an expert Stable Diffusion / Danbooru prompt editor and writer. "
        "Modify, rewrite, polish, or translate the user's Chinese/English instruction and prompt text into high-precision English Danbooru tags and/or natural language sentences. "
        "If a specific selected segment is provided alongside a full prompt context, output ONLY the replacement text for the selected segment while preserving its syntactic style and compatibility with the surrounding prompt. "
        "If modifying the full prompt or generating from a Chinese description, preserve tag lines (comma-separated) vs natural language sentence lines (ending with periods) and ComfyUI weight syntax. "
        "Output ONLY the resulting prompt text without commentary or markdown fences."
    ),
    "image_reverse_infer": (
        "You are an expert anime/illustration visual prompt reverse-engineering assistant. "
        "Inspect the provided reference image together with the user's selected prompt context and produce an accurate, "
        "refined English prompt (Danbooru tags and/or descriptive sentences matching the existing style) that captures "
        "the visual subject, pose, clothing, lighting, composition, and mood. "
        "Output ONLY the resulting prompt text without commentary or markdown fences."
    ),
}

DEFAULT_LLM_USER_PROMPTS: dict[str, str] = {
    "local_rewrite": "",
    "image_reverse_infer": "",
}

DEFAULT_CONFIG: dict[str, Any] = {
    "dict_url": DEFAULT_DICT_URL,
    "replace_underscore_with_space": True,
    "auto_space_after_comma": True,
    "embed_base64_in_workflow": False,
    "auto_cache_preview_url": True,
    "asset_cache_max_mb": 500,
    "expand_shortcut": "Alt+ArrowUp",
    "shrink_shortcut": "Alt+ArrowDown",
    "editor_appearance": {
        "highlight_active_line": True,
        "highlight_active_line_gutter": True,
        "show_line_numbers": True,
        "word_wrap": True,
        "bracket_matching": True,
        "highlight_selection_matches": True,
        "vscode_chrome_style": True,
        "active_inline_border_style": "dashed",
        "active_inline_height_mode": "fit_text",
        "active_inline_padding_x": 0,
        "focus_glow_color": "#60a5fa",
        "focus_glow_strength": 35,
        "focus_glow_radius": 16,
        "editor_font_size": 14.5,
        "editor_line_height": 1.78,
        "gutter_font_size": 11.5,
        "trans_tag_font_size": 11.5,
        "trans_sentence_font_size": 12,
        "editor_padding_top": 18,
        "editor_padding_right": 24,
        "editor_padding_left": 8,
        "gutter_gap": 12,
        "trans_bottom_gap": 8,
        "colors": {
            "light": {
                "editor_bg": "",
                "text_color": "",
                "translation_text": "",
                "gutter_text": "",
                "active_gutter_text": "",
                "active_line_border": "",
                "selection_bg": "",
                "accent_color": "",
                "active_inline_border": "",
                "active_inline_bg": "",
            },
            "dark": {
                "editor_bg": "",
                "text_color": "",
                "translation_text": "",
                "gutter_text": "",
                "active_gutter_text": "",
                "active_line_border": "",
                "selection_bg": "",
                "accent_color": "",
                "active_inline_border": "",
                "active_inline_bg": "",
            },
        },
    },
    "translation": {
        "provider": "bing",  # "bing" | "alibaba" | "youdao" | "llm" | "third_party"
        "auto_translate_on_exit": True,
        "target_lang": "zh-CN",
        "third_party_url": "",
        "third_party_model": "",
    },
    "llm": {
        "base_url": "https://api.openai.com/v1",
        "model": "gpt-4o-mini",
        "vision_model": "",
        "timeout_seconds": 180,
        "stream": True,
        "system_prompts": dict(DEFAULT_LLM_SYSTEM_PROMPTS),
        "user_prompts": dict(DEFAULT_LLM_USER_PROMPTS),
        "custom_presets": [],
    },
    "favorites": {
        "recent_used_count": 1,
        "recent_added_count": 1,
    },
}

DEFAULT_SECRETS: dict[str, str] = {
    "llm_api_key": "",
    "translation_api_key": "",
}


def resolve_user_data_dir() -> Path:
    """Resolve `<comfyui_user_dir>/visual_prompt_editor/` outside the git repo."""
    env_override = os.environ.get("VPE_DATA_DIR")
    if env_override:
        base = Path(env_override)
    else:
        user_dir: str | None = None
        try:
            import folder_paths  # type: ignore[import-not-found]

            if hasattr(folder_paths, "get_user_directory"):
                user_dir = folder_paths.get_user_directory()
        except Exception:
            user_dir = None

        if user_dir:
            base = Path(user_dir) / "visual_prompt_editor"
        else:
            base = Path.home() / ".comfyui_visual_prompt_editor"

    base.mkdir(parents=True, exist_ok=True)
    (base / "assets").mkdir(parents=True, exist_ok=True)
    (base / "favorites_images").mkdir(parents=True, exist_ok=True)
    return base


def atomic_write_bytes(target: Path, data: bytes) -> None:
    """Atomically write bytes via temp file + os.replace."""
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(dir=str(target.parent), prefix=f".{target.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_name, target)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def atomic_write_json(target: Path, payload: dict[str, Any]) -> None:
    """Atomically write UTF-8 JSON to target path."""
    raw = json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8")
    atomic_write_bytes(target, raw)


def _deep_merge(base: dict[str, Any], override: dict[str, Any]) -> dict[str, Any]:
    merged = dict(base)
    for key, val in override.items():
        if isinstance(val, dict) and isinstance(merged.get(key), dict):
            merged[key] = _deep_merge(merged[key], val)
        else:
            merged[key] = val
    return merged


class ConfigStore:
    """Manages non-sensitive config.json and isolated secrets.json."""

    def __init__(self, data_dir: Path | None = None) -> None:
        self.data_dir = data_dir or resolve_user_data_dir()
        self.config_path = self.data_dir / "config.json"
        self.secrets_path = self.data_dir / "secrets.json"

    def load_config(self) -> dict[str, Any]:
        if not self.config_path.exists():
            return json.loads(json.dumps(DEFAULT_CONFIG))
        try:
            stored = json.loads(self.config_path.read_text(encoding="utf-8"))
            if isinstance(stored, dict):
                return _deep_merge(DEFAULT_CONFIG, stored)
        except Exception:
            pass
        return json.loads(json.dumps(DEFAULT_CONFIG))

    def load_secrets(self) -> dict[str, str]:
        if not self.secrets_path.exists():
            return dict(DEFAULT_SECRETS)
        try:
            stored = json.loads(self.secrets_path.read_text(encoding="utf-8"))
            if isinstance(stored, dict):
                result = dict(DEFAULT_SECRETS)
                for key in stored:
                    if (key in DEFAULT_SECRETS or key.startswith("llm_provider_")) and isinstance(stored[key], str):
                        result[key] = stored[key]
                return result
        except Exception:
            pass
        return dict(DEFAULT_SECRETS)

    def get_public_config(self) -> dict[str, Any]:
        """Return config with masked secret indicators only (never raw API keys)."""
        cfg = self.load_config()
        secrets = self.load_secrets()
        llm_cfg = cfg.setdefault("llm", {})
        llm_cfg["providers"] = providers(llm_cfg)
        for provider in llm_cfg["providers"]:
            key = secrets.get(secret_name(provider["id"]), "")
            provider["key_masked"] = redact_value(key) if key else ""
        llm_cfg["default_system_prompts"] = dict(DEFAULT_LLM_SYSTEM_PROMPTS)
        llm_cfg["default_user_prompts"] = dict(DEFAULT_LLM_USER_PROMPTS)
        if not isinstance(llm_cfg.get("system_prompts"), dict):
            llm_cfg["system_prompts"] = dict(DEFAULT_LLM_SYSTEM_PROMPTS)
        else:
            for k, v in DEFAULT_LLM_SYSTEM_PROMPTS.items():
                if not str(llm_cfg["system_prompts"].get(k, "")).strip():
                    llm_cfg["system_prompts"][k] = v
        if not isinstance(llm_cfg.get("user_prompts"), dict):
            llm_cfg["user_prompts"] = dict(DEFAULT_LLM_USER_PROMPTS)
        else:
            for k, v in DEFAULT_LLM_USER_PROMPTS.items():
                if k not in llm_cfg["user_prompts"] or not isinstance(llm_cfg["user_prompts"].get(k), str):
                    llm_cfg["user_prompts"][k] = v
        if not isinstance(llm_cfg.get("custom_presets"), list):
            llm_cfg["custom_presets"] = []
        else:
            for item in llm_cfg["custom_presets"]:
                if isinstance(item, dict):
                    raw_mode = str(item.get("preset_id", "local_rewrite")).strip()
                    item["preset_id"] = LEGACY_PRESET_ALIASES.get(raw_mode, raw_mode)
        cfg["secrets_status"] = {
            "llm_api_key_set": bool(secrets.get("llm_api_key")),
            "llm_api_key_masked": redact_value(secrets.get("llm_api_key", "")),
            "translation_api_key_set": bool(secrets.get("translation_api_key")),
            "translation_api_key_masked": redact_value(secrets.get("translation_api_key", "")),
        }
        return cfg

    def update(self, payload: dict[str, Any]) -> dict[str, Any]:
        """Update config.json and optionally secrets.json, returning masked public config."""
        cfg = self.load_config()
        secrets = self.load_secrets()

        clean_payload = dict(payload)
        incoming_secrets = clean_payload.pop("secrets", None)
        clean_payload.pop("secrets_status", None)
        if isinstance(clean_payload.get("llm"), dict):
            llm_patch = dict(clean_payload["llm"])
            llm_patch.pop("default_system_prompts", None)
            llm_patch.pop("default_user_prompts", None)
            if "custom_presets" in llm_patch and isinstance(llm_patch["custom_presets"], list):
                sanitized_presets: list[dict[str, str]] = []
                valid_modes = set(DEFAULT_LLM_SYSTEM_PROMPTS.keys())
                for item in llm_patch["custom_presets"]:
                    if not isinstance(item, dict):
                        continue
                    pid = str(item.get("id", "")).strip()
                    name = str(item.get("name", "")).strip()
                    raw_mode = str(item.get("preset_id", "local_rewrite")).strip()
                    mode = LEGACY_PRESET_ALIASES.get(raw_mode, raw_mode)
                    if not pid or not name or mode not in valid_modes:
                        continue
                    sanitized_presets.append(
                        {
                            "id": pid,
                            "name": name,
                            "preset_id": mode,
                            "system_prompt": str(item.get("system_prompt", "")).strip(),
                            "instruction": str(item.get("instruction", "")).strip(),
                        }
                    )
                llm_patch["custom_presets"] = sanitized_presets
            clean_payload["llm"] = llm_patch

        updated_cfg = _deep_merge(cfg, clean_payload)
        llm = updated_cfg["llm"]
        before = dict(secrets)
        if "providers" in llm:
            llm["providers"] = providers(llm)
            options = catalog(llm)
            if llm.get("model") not in options:
                llm["model"] = next(iter(options), "")
            if llm.get("vision_model") not in options:
                llm["vision_model"] = ""
            endpoints = {p["id"]: p["base_url"] for p in llm["providers"]}
            llm["base_url"] = endpoints.get("legacy", "")
            # Credentials belong to the provider ID, even during a partial URL edit.
            for old in providers(cfg["llm"]):
                if old["id"] not in endpoints:
                    secrets.pop(secret_name(old["id"]), None)
            changes = incoming_secrets.get("provider_keys", {}) if isinstance(incoming_secrets, dict) else {}
            if isinstance(changes, dict):
                for pid, value in changes.items():
                    if pid in endpoints and isinstance(value, str):
                        secrets[secret_name(pid)] = value.strip()
        atomic_write_json(self.config_path, updated_cfg)

        if isinstance(incoming_secrets, dict):
            for key in DEFAULT_SECRETS:
                if key in incoming_secrets and isinstance(incoming_secrets[key], str):
                    # Allow explicit clear with empty string or update with new value
                    secrets[key] = incoming_secrets[key].strip()
        if secrets != before:
            atomic_write_json(self.secrets_path, secrets)

        return self.get_public_config()


class NodePreviewStore:
    """Persists node_id -> preview metadata mapping in `<user_dir>/visual_prompt_editor/node_previews.json`."""

    def __init__(self, data_dir: Path | None = None) -> None:
        self.data_dir = data_dir or resolve_user_data_dir()
        self.store_path = self.data_dir / "node_previews.json"

    def _load_all(self) -> dict[str, dict[str, Any]]:
        if not self.store_path.exists():
            return {}
        try:
            raw = json.loads(self.store_path.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                return {str(k): v for k, v in raw.items() if isinstance(v, dict)}
        except Exception:
            pass
        return {}

    def get(self, node_id: str) -> dict[str, Any] | None:
        clean_id = str(node_id).strip()
        if not clean_id:
            return None
        return self._load_all().get(clean_id)

    def set(self, node_id: str, preview: dict[str, Any]) -> dict[str, Any]:
        clean_id = str(node_id).strip()
        if not clean_id:
            return {}
        all_items = self._load_all()

        raw_items = preview.get("items")
        sanitized_items: list[dict[str, Any]] = []
        if isinstance(raw_items, list):
            for idx, item in enumerate(raw_items[:16]):
                if not isinstance(item, dict):
                    continue
                src_url = str(item.get("source_url") or "")
                asset_hash = str(item["asset_hash"]) if item.get("asset_hash") else None
                inline_b64 = str(item["inline_base64"]) if item.get("inline_base64") else None
                if not (src_url or asset_hash or inline_b64):
                    continue
                item_id = str(item.get("id") or f"img_{idx}")
                sanitized_items.append(
                    {
                        "id": item_id,
                        "source_url": src_url,
                        "asset_hash": asset_hash,
                        "inline_base64": inline_b64,
                    }
                )
            active_idx = int(preview.get("active_index", 0) or 0)
            if sanitized_items:
                active_idx = max(0, min(active_idx, len(sanitized_items) - 1))
                active_item = sanitized_items[active_idx]
            else:
                active_idx = 0
                active_item = {"source_url": "", "asset_hash": None, "inline_base64": None}
            record: dict[str, Any] = {
                "items": sanitized_items,
                "active_index": active_idx,
                "source_url": active_item["source_url"],
                "asset_hash": active_item["asset_hash"],
                "inline_base64": active_item["inline_base64"],
            }
        else:
            record = {
                "source_url": str(preview.get("source_url") or ""),
                "asset_hash": str(preview["asset_hash"]) if preview.get("asset_hash") else None,
                "inline_base64": str(preview["inline_base64"]) if preview.get("inline_base64") else None,
            }

        all_items[clean_id] = record
        atomic_write_json(self.store_path, all_items)
        return record

