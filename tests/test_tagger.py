import asyncio
from types import SimpleNamespace

import pytest

from backend.asset_service import AssetError
from backend.tagger_service import DEFAULT_MODEL, MODELS, TaggerOptions, TaggerService, select_tags


def test_thresholds_categories_and_limit():
    labels = [("rating", 9), ("general", 0), ("character", 4), ("low", 4), ("below", 0)]
    assert select_tags(labels, [1, .35, .85, .849, .349]) == ["character", "general"]
    assert select_tags(labels, [1, .35, .85, .849, .349], TaggerOptions(.5, .8, 2)) == ["character", "low"]
    assert select_tags(labels, [1, .35, .85, .849, .349], TaggerOptions(0, 1, 1)) == ["general"]
    assert select_tags([(str(i), 0) for i in range(60)], [.4 + i / 100 for i in range(60)]) == [
        str(i) for i in range(59, 9, -1)
    ]


def test_model_dispatch_and_cache(tmp_path, monkeypatch):
    key = "a" * 64
    image = tmp_path / "preview.png"
    record = SimpleNamespace(path=image)
    service = TaggerService(SimpleNamespace(find_by_hash={key: record}.get))
    loaded = []

    def factory(directory):
        loaded.append(directory)
        return lambda path, settings: [path.name, str(settings.max_tags)]

    monkeypatch.setenv("VPE_TAGGER_DIR", str(tmp_path))
    monkeypatch.setitem(MODELS, DEFAULT_MODEL, factory)
    monkeypatch.setitem(MODELS, "other", factory)

    async def run():
        for model in [None, DEFAULT_MODEL, "other"]:
            payload = {"asset_hash": key}
            if model:
                payload["model"] = model
            assert await service.run(payload) == {"model": model or DEFAULT_MODEL, "tags": [image.name, "50"]}
            assert (await service.run(dict(payload, max_tags=3)))["tags"] == [image.name, "3"]
        for invalid in [dict(general_threshold=-.01), dict(character_threshold=1.1),
                        dict(max_tags=0), dict(max_tags=True), dict(max_tags=2.1)]:
            with pytest.raises(AssetError):
                await service.run(dict(invalid, asset_hash=key))
        for invalid in [{"asset_hash": "b" * 64}, {"asset_hash": "../file"}, {"asset_hash": key, "model": "unknown"}]:
            with pytest.raises(AssetError):
                await service.run(invalid)

    asyncio.run(run())
    assert loaded == [tmp_path / DEFAULT_MODEL, tmp_path / "other"]
    service._timer.cancel()
