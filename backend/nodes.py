"""ComfyUI node definition and prompt concatenation logic."""

from __future__ import annotations

import re

_BLOCK_COMMENT_RE = re.compile(r"/\*.*?\*/", re.DOTALL)
_MULTI_COMMA_RE = re.compile(r"(?:[ \t]*[,，][ \t]*){2,}")
_LEADING_COMMA_RE = re.compile(r"^[ \t]*[,，]+[ \t]*")
_TRAILING_COMMA_RE = re.compile(r"[ \t]*[,，]+[ \t]*$")
_INLINE_SPACES_RE = re.compile(r"[ \t]{2,}")


def strip_inline_mutes(text: str) -> str:
    """Strip C-style /* ... */ inline mute comments and clean orphaned delimiters."""
    if not text:
        return ""

    # Collapse multiline mutes before splitting. Keep their position until we
    # know whether a trailing comma belonged to a muted final tag.
    muted = _BLOCK_COMMENT_RE.sub("/**/", text)
    cleaned_lines: list[str] = []

    for raw_line in muted.splitlines():
        line = _MULTI_COMMA_RE.sub(", ", raw_line.replace("/**/", ""))
        line = _LEADING_COMMA_RE.sub("", line)
        if raw_line.rstrip().endswith("/**/"):
            line = _TRAILING_COMMA_RE.sub("", line)
        line = _INLINE_SPACES_RE.sub(" ", line).strip()
        if line:
            cleaned_lines.append(line)

    return "\n".join(cleaned_lines)


def unescape_separator(separator: str) -> str:
    """Decode controlled escape sequences (\\n, \\t, \\\\) in node separator."""
    if not separator:
        return ""

    out: list[str] = []
    i = 0
    length = len(separator)
    while i < length:
        ch = separator[i]
        if ch == "\\" and i + 1 < length:
            nxt = separator[i + 1]
            if nxt == "n":
                out.append("\n")
                i += 2
                continue
            if nxt == "t":
                out.append("\t")
                i += 2
                continue
            if nxt == "\\":
                out.append("\\")
                i += 2
                continue
        out.append(ch)
        i += 1
    return "".join(out)


def concat_prompts(
    input_text: str | None,
    separator: str,
    self_text: str,
) -> str:
    """Concatenate input_text + separator + stripped self_text, omitting separator if either side is empty."""
    left = input_text if input_text is not None else ""
    right = strip_inline_mutes(self_text or "")

    left_has_content = left.strip() != ""
    right_has_content = right.strip() != ""

    if left_has_content and right_has_content:
        return f"{left}{unescape_separator(separator)}{right}"
    if left_has_content:
        return left
    if right_has_content:
        return right
    return ""


def load_preview_image(asset_hash: str):
    """Read the selected original. Embedded workflow previews are thumbnails."""
    from comfy_execution.graph import ExecutionBlocker

    if not asset_hash:
        return ExecutionBlocker(None)

    from .asset_service import AssetService

    record = AssetService().find_by_hash(asset_hash)
    if record is None:
        return ExecutionBlocker("Preview original unavailable. Re-upload the image to the node.")

    import numpy as np
    import torch
    from PIL import Image, ImageOps

    with Image.open(record.path) as original:
        rgb = ImageOps.exif_transpose(original).convert("RGB")
        pixels = np.array(rgb, dtype=np.float32)
    return torch.from_numpy(pixels).div_(255.0).unsqueeze(0)


class VisualPromptEditorNode:
    """ComfyUI node with visual preview, plain-text semantic editor modal, and text concatenation."""

    @classmethod
    def INPUT_TYPES(cls) -> dict:
        return {
            "required": {
                "self_text": (
                    "STRING",
                    {
                        "multiline": True,
                        "default": "",
                        "placeholder": "Enter tags or natural language sentences...",
                    },
                ),
                "separator": (
                    "STRING",
                    {
                        "multiline": False,
                        "default": ", ",
                    },
                ),
            },
            "optional": {
                "text": (
                    "STRING",
                    {
                        "forceInput": True,
                    },
                ),
                "preview_hash": ("STRING", {"default": ""}),
            },
        }

    RETURN_TYPES = ("STRING", "IMAGE")
    RETURN_NAMES = ("text", "image")
    FUNCTION = "execute"
    CATEGORY = "Visual Prompt Editor"

    def execute(
        self,
        self_text: str = "",
        separator: str = ", ",
        text: str | None = None,
        preview_hash: str = "",
    ) -> tuple[str, object]:
        return concat_prompts(text, separator, self_text), load_preview_image(preview_hash)
