"""Unit tests for VisualPromptEditorNode execution, inline mute stripping, and concatenation."""

from __future__ import annotations

import io
import sys
from types import SimpleNamespace

import pytest

from backend.nodes import (
    VisualPromptEditorNode,
    concat_prompts,
    strip_inline_mutes,
    unescape_separator,
)


def test_strip_inline_mutes_single_and_multiline() -> None:
    assert strip_inline_mutes("1girl, /* solo, */ blue eyes") == "1girl, blue eyes"
    assert strip_inline_mutes("/* 1girl, */ solo") == "solo"
    assert strip_inline_mutes("1girl, /* solo */") == "1girl"
    multi = "1girl, /* muted\nacross lines */\nA sunlit rooftop."
    assert strip_inline_mutes(multi) == "1girl\nA sunlit rooftop."


def test_preserve_line_end_commas_in_node_output() -> None:
    prompt = "1girl, kanamihsnightingale, ,\n,white pupils, bright pupils, \nheart-shaped pupils, long hair,......"
    assert concat_prompts(None, ", ", prompt) == (
        "1girl, kanamihsnightingale,\nwhite pupils, bright pupils,\nheart-shaped pupils, long hair,......"
    )
    assert strip_inline_mutes("solo，\r\nblue eyes,\t\r\nlong hair,") == "solo，\nblue eyes,\nlong hair,"
    assert strip_inline_mutes("solo, /* muted */,\nblue eyes, /* muted */ ") == "solo,\nblue eyes"
    assert strip_inline_mutes("solo,\\\nblue eyes, \\\nlong hair") == "solo,\\\nblue eyes, \\\nlong hair"


def test_strip_inline_mutes_all_muted_returns_empty() -> None:
    assert strip_inline_mutes("/* 1girl, solo */") == ""
    assert strip_inline_mutes("/* a */, /* b */") == ""


def test_unescape_separator() -> None:
    assert unescape_separator(r"\n") == "\n"
    assert unescape_separator(r"\t") == "\t"
    assert unescape_separator(r"\\n") == r"\n"
    assert unescape_separator(", ") == ", "
    assert unescape_separator(r",\n") == ",\n"


@pytest.mark.parametrize(
    ("input_text", "sep", "self_text", "expected"),
    [
        ("masterpiece", ", ", "1girl, solo", "masterpiece, 1girl, solo"),
        ("masterpiece", r"\n", "1girl", "masterpiece\n1girl"),
        ("", ", ", "1girl", "1girl"),
        (None, r"\n", "1girl", "1girl"),
        ("   ", ", ", "1girl", "1girl"),
        ("masterpiece", ", ", "", "masterpiece"),
        ("masterpiece", ", ", "/* all muted */", "masterpiece"),
        ("   ", ", ", "/* all muted */", ""),
    ],
)
def test_concat_prompts(input_text: str | None, sep: str, self_text: str, expected: str) -> None:
    assert concat_prompts(input_text, sep, self_text) == expected


def test_node_outputs_without_preview(monkeypatch) -> None:
    blocker = object()
    monkeypatch.setitem(sys.modules, "comfy_execution.graph", SimpleNamespace(ExecutionBlocker=lambda message: blocker))
    inputs = VisualPromptEditorNode.INPUT_TYPES()
    required = inputs["required"]
    optional = inputs["optional"]
    assert set(required.keys()) == {"self_text", "separator"}
    assert set(optional.keys()) == {"text", "preview_hash"}
    assert VisualPromptEditorNode.RETURN_TYPES == ("STRING", "IMAGE")
    assert optional["text"][1]["forceInput"] is True

    node = VisualPromptEditorNode()
    assert node.execute(self_text="1girl, /* solo, */ smile", separator=r"\n", text="best quality") == (
        "best quality\n1girl, smile",
        blocker,
    )


def test_selected_original_image(tmp_path, monkeypatch) -> None:
    torch = pytest.importorskip("torch")
    pytest.importorskip("numpy")
    from PIL import Image
    from backend import asset_service

    monkeypatch.setitem(sys.modules, "comfy_execution.graph", SimpleNamespace(ExecutionBlocker=lambda message: message))
    monkeypatch.setattr(asset_service, "resolve_user_data_dir", lambda: tmp_path)
    assets = asset_service.AssetService()
    node = VisualPromptEditorNode()
    for size, color in [((801, 413), (255, 128, 0)), ((497, 620), (0, 64, 255))]:
        buf = io.BytesIO()
        Image.new("RGB", size, color).save(buf, "PNG")
        record = assets.save_bytes(buf.getvalue())
        assets.get_or_create_thumbnail(record.asset_hash)
        text, image = node.execute(self_text="test", preview_hash=record.asset_hash)
        assert text == "test"
        assert image.shape == (1, size[1], size[0], 3)
        assert image.dtype == torch.float32
        torch.testing.assert_close(image[0, -1, -1], torch.tensor(color) / 255)
    record.path.unlink()
    assert "unavailable" in node.execute(preview_hash=record.asset_hash)[1]
