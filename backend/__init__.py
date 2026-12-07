"""Backend package for ComfyUI Visual Prompt Editor."""

from __future__ import annotations

import logging
from typing import Any

LOGGER_NAME = "comfyui.visual_prompt_editor"


def get_logger() -> logging.Logger:
    """Return structured logger for this plugin."""
    logger = logging.getLogger(LOGGER_NAME)
    if not logger.handlers:
        handler = logging.StreamHandler()
        formatter = logging.Formatter(
            "[%(asctime)s] [%(levelname)s] [%(name)s] %(message)s"
        )
        handler.setFormatter(formatter)
        logger.addHandler(handler)
        logger.setLevel(logging.INFO)
    return logger


def redact_value(value: Any) -> str:
    """Redact API keys and large base64 payloads before logging."""
    if not value:
        return ""
    text = str(value)
    if text.startswith("data:image/"):
        return f"<data_uri len={len(text)}>"
    if len(text) <= 8:
        return "****"
    return f"{text[:3]}****{text[-3:]}"
