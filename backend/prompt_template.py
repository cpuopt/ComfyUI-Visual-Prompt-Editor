"""Single-pass expansion. Editor text is data, never another template."""
import re

PLACEHOLDER = re.compile(r"\{(prompt|tag)s?\}")


def render_prompt(template: str, full_text: str, tags: str, limit: int = 4_000_000) -> str:
    size = len(template)

    def replace(match):
        nonlocal size
        value = full_text if match[1] == "prompt" else tags
        size += len(value) - len(match[0])
        if size > limit:
            raise ValueError("Expanded prompt is too long.")
        return value

    return PLACEHOLDER.sub(replace, template)
