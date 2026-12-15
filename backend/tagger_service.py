"""Local preview tagging. Each registered factory owns its model's preprocessing."""
from __future__ import annotations

import asyncio
import csv
import os
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from PIL import Image, ImageOps

from .asset_service import AssetError, AssetService

DEFAULT_MODEL = "wd-eva02-large-tagger-v3"


@dataclass(frozen=True)
class TaggerOptions:
    general_threshold: float = 0.35
    character_threshold: float = 0.85
    max_tags: int = 50

    def __post_init__(self):
        for value in (self.general_threshold, self.character_threshold):
            if type(value) not in (float, int) or not 0 <= value <= 1:
                raise AssetError("INVALID_THRESHOLD", "Thresholds must be numbers between 0 and 1.")
        if type(self.max_tags) is not int or self.max_tags < 1:
            raise AssetError("INVALID_MAX_TAGS", "max_tags must be a positive integer.")


Predict = Callable[[Path, TaggerOptions], list[str]]


def model_root() -> Path:
    if override := os.environ.get("VPE_TAGGER_DIR"):
        return Path(override)
    try:
        import folder_paths
        return Path(folder_paths.models_dir) / "tagger"
    except ImportError:
        return Path(__file__).resolve().parents[3] / "models" / "tagger"


def select_tags(labels, scores, options: TaggerOptions = TaggerOptions()) -> list[str]:
    thresholds = {0: options.general_threshold, 4: options.character_threshold}
    matches = [(float(score), name) for (name, category), score in zip(labels, scores)
               if category in thresholds and float(score) >= thresholds[category]]
    matches.sort(key=lambda item: item[0], reverse=True)
    return [name for _, name in matches[:options.max_tags]]


def load_wd14(directory: Path) -> Predict:
    model = directory / "model.onnx"
    tags = directory / "selected_tags.csv"
    if not model.is_file() or not tags.is_file():
        raise AssetError("TAGGER_FILES", f"Missing model.onnx or selected_tags.csv in tagger/{directory.name}", 503)
    try:
        import numpy as np
        import onnxruntime as ort
    except (ImportError, OSError) as exc:
        raise AssetError("TAGGER_RUNTIME", "Tagger requires numpy and ONNX Runtime in ComfyUI.", 503) from exc
    with tags.open(encoding="utf-8-sig", newline="") as stream:
        labels = [(row["name"], int(row["category"])) for row in csv.DictReader(stream)]
    options = ort.SessionOptions()
    options.intra_op_num_threads = min(8, os.cpu_count() or 1)
    session = ort.InferenceSession(str(model), sess_options=options, providers=["CPUExecutionProvider"])
    source = session.get_inputs()[0]
    size = source.shape[1]
    if (not isinstance(size, int) or size <= 0 or source.shape[2:] != [size, 3]
            or session.get_outputs()[0].shape[-1] != len(labels)):
        raise AssetError("TAGGER_SHAPE", "WD14 input shape or selected_tags.csv does not match the model.", 503)

    def predict(path: Path, settings: TaggerOptions) -> list[str]:
        with Image.open(path) as original:
            rgba = ImageOps.exif_transpose(original).convert("RGBA")
            edge = max(rgba.size)
            # Pad in the output coordinate space to avoid allocating an edge²
            # canvas for extreme panoramas.
            rgb = Image.new("RGB", rgba.size, "white")
            rgb.paste(rgba, mask=rgba.getchannel("A"))
            if edge * edge <= 16_777_216:
                square = Image.new("RGB", (edge, edge), "white")
                square.paste(rgb, ((edge - rgb.width) // 2, (edge - rgb.height) // 2))
                square = square.resize((size, size), Image.Resampling.BICUBIC)
            else:
                square = ImageOps.pad(rgb, (size, size), method=Image.Resampling.BICUBIC, color="white")
            pixels = np.asarray(square, dtype=np.float32)[None, :, :, ::-1].copy()
        return select_tags(labels, session.run(None, {source.name: pixels})[0][0], settings)

    return predict


MODELS: dict[str, Callable[[Path], Predict]] = {DEFAULT_MODEL: load_wd14}


class TaggerService:
    def __init__(self, assets: AssetService):
        self.assets = assets
        self._lock = threading.Lock()
        self._loaded: tuple[str, Predict] | None = None
        self._timer: threading.Timer | None = None

    def _unload(self):
        with self._lock:
            if self._timer is threading.current_thread():
                self._loaded = self._timer = None

    def _infer(self, model: str, path: Path, settings: TaggerOptions) -> list[str]:
        with self._lock:
            if self._timer:
                self._timer.cancel()
            try:
                if not self._loaded or self._loaded[0] != model:
                    self._loaded = (model, MODELS[model](model_root() / model))
                return self._loaded[1](path, settings)
            finally:
                self._timer = threading.Timer(120, self._unload)
                self._timer.daemon = True
                self._timer.start()

    async def run(self, payload: dict) -> dict:
        model = payload.get("model", DEFAULT_MODEL)
        if not isinstance(model, str) or model not in MODELS:
            raise AssetError("INVALID_TAGGER", "Unknown tagger model.")
        key = payload.get("asset_hash")
        if not isinstance(key, str) or len(key) != 64:
            raise AssetError("INVALID_ASSET", "Expected a preview asset hash.")
        record = self.assets.find_by_hash(key)
        if not record:
            raise AssetError("TAGGER_IMAGE", "Preview image unavailable. Please upload it again.", 404)
        settings = TaggerOptions(
            payload.get("general_threshold", TaggerOptions.general_threshold),
            payload.get("character_threshold", TaggerOptions.character_threshold),
            payload.get("max_tags", TaggerOptions.max_tags),
        )
        tags = await asyncio.to_thread(self._infer, model, record.path, settings)
        return {"model": model, "tags": tags}
