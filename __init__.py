"""ComfyUI Visual Prompt Editor custom node entrypoint."""

from __future__ import annotations

import os

WEB_DIRECTORY = "./web/dist"

try:
    import nodes  # type: ignore[import-not-found]

    if hasattr(nodes, "EXTENSION_WEB_DIRS"):
        nodes.EXTENSION_WEB_DIRS["ComfyUI-Visual-Prompt-Editor"] = os.path.join(
            os.path.dirname(os.path.realpath(__file__)), "web", "dist"
        )
except Exception:
    # Running outside ComfyUI runtime (e.g., unit tests)
    pass

if __package__:
    from .backend.nodes import VisualPromptEditorNode
    from .backend.routes import register_routes
else:
    from backend.nodes import VisualPromptEditorNode
    from backend.routes import register_routes

NODE_CLASS_MAPPINGS = {
    "VisualPromptEditorNode": VisualPromptEditorNode,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "VisualPromptEditorNode": "Visual Prompt Editor",
}

register_routes()

__all__ = [
    "NODE_CLASS_MAPPINGS",
    "NODE_DISPLAY_NAME_MAPPINGS",
    "WEB_DIRECTORY",
]
