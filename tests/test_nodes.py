"""Unit tests for VisualPromptEditorNode execution, inline mute stripping, and concatenation."""

from __future__ import annotations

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


def test_node_input_types_excludes_preview_metadata() -> None:
    inputs = VisualPromptEditorNode.INPUT_TYPES()
    required = inputs["required"]
    optional = inputs["optional"]
    assert set(required.keys()) == {"self_text", "separator"}
    assert set(optional.keys()) == {"text"}
    assert optional["text"][1]["forceInput"] is True

    node = VisualPromptEditorNode()
    assert node.execute(self_text="1girl, /* solo, */ smile", separator=r"\n", text="best quality") == (
        "best quality\n1girl, smile",
    )
