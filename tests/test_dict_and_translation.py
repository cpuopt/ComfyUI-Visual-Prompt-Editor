"""Unit tests for DictionaryService, TranslationService, ConfigStore, and LLMService."""

from __future__ import annotations

import gzip
import json
from pathlib import Path

import pytest

from backend.asset_service import AssetService
from backend.dict_service import DictError, DictionaryService, normalize_tag_key
from backend.llm_service import LLMError, LLMService
from backend.storage import ConfigStore
from backend.translation_service import TranslationService

SAMPLE_CSV = """tag,category,post_count,zh
1girl,0,5000000,1个女孩
blue_eyes,0,1200000,蓝眼睛
long_hair,0,3000000,长发
standing_on_rooftop,0,8500,站在屋顶上
violet_(persona_5),4,15000,Violet（女神异闻录5）
"""


def test_dict_build_lookup_search_and_atomic_failure_preservation(tmp_path: Path) -> None:
    svc = DictionaryService(data_dir=tmp_path)
    res = svc.build_from_csv_text(SAMPLE_CSV)
    assert res.entry_count == 5
    first_version = res.dict_version

    # Bidirectional _ <-> space and escaped \( \) <-> unescaped ( ) normalization
    hits = svc.lookup_batch(
        ["blue eyes", "long_hair", "1girl", r"violet \(persona 5\)", "violet (persona 5)"]
    )
    assert hits[normalize_tag_key("blue eyes")] == "蓝眼睛"
    assert hits[normalize_tag_key("long_hair")] == "长发"
    assert hits["1girl"] == "1个女孩"
    assert hits[normalize_tag_key(r"violet \(persona 5\)")] == "Violet（女神异闻录5）"
    assert hits[normalize_tag_key("violet (persona 5)")] == "Violet（女神异闻录5）"

    # Search by English prefix and Chinese substring
    en_items = svc.search("blue", limit=10)
    assert any(item["raw_tag"] == "blue_eyes" for item in en_items)
    zh_items = svc.search("屋顶", limit=10)
    assert any(item["raw_tag"] == "standing_on_rooftop" for item in zh_items)

    # Gzipped keys export
    version, gz = svc.get_normalized_keys_gzip()
    assert version == first_version
    payload = json.loads(gzip.decompress(gz).decode("utf-8"))
    assert "blue eyes" in payload["keys"]

    # Invalid CSV must fail without corrupting existing dict.db
    with pytest.raises(DictError):
        svc.build_from_csv_text("")
    assert svc.get_version() == first_version
    assert svc.lookup_batch(["1girl"])["1girl"] == "1个女孩"


def test_config_store_isolates_secrets(tmp_path: Path) -> None:
    store = ConfigStore(data_dir=tmp_path)
    pub = store.update(
        {
            "replace_underscore_with_space": False,
            "secrets": {"llm_api_key": "sk-test-secret-123456"},
        }
    )
    assert pub["replace_underscore_with_space"] is False
    assert pub["secrets_status"]["llm_api_key_set"] is True
    assert "sk-test-secret-123456" not in json.dumps(pub)
    assert "sk-test-secret-123456" not in (tmp_path / "config.json").read_text(encoding="utf-8")
    assert store.load_secrets()["llm_api_key"] == "sk-test-secret-123456"


@pytest.mark.asyncio
async def test_translation_service_hybrid_and_delta_cache(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    dict_svc = DictionaryService(data_dir=tmp_path)
    dict_svc.build_from_csv_text(SAMPLE_CSV)
    store = ConfigStore(data_dir=tmp_path)
    trans_svc = TranslationService(dict_svc, store, data_dir=tmp_path)

    external_calls: list[list[str]] = []

    async def fake_external(texts: list[str], cfg: dict, secrets: dict) -> list[str]:
        external_calls.append(list(texts))
        return [f"译:{t}" for t in texts]

    monkeypatch.setattr(trans_svc, "_translate_via_external", fake_external)

    segments = [
        {"id": "s1", "kind": "DICT_TAG", "text": "blue eyes"},
        {"id": "s2", "kind": "SENTENCE", "text": "A soft breeze blows across the rooftop."},
    ]
    first, err1 = await trans_svc.translate_batch(segments)
    assert err1 is None
    assert first["s1"] == {"zh": "蓝眼睛", "source": "dict", "cached": True}
    assert first["s2"]["zh"] == "译:A soft breeze blows across the rooftop."
    assert first["s2"]["cached"] is False
    assert len(external_calls) == 1

    # Second call with same sentence must hit SQLite hash cache and make zero external calls
    second, err2 = await trans_svc.translate_batch(segments)
    assert err2 is None
    assert second["s2"]["cached"] is True
    assert len(external_calls) == 1


@pytest.mark.asyncio
async def test_llm_service_validates_preset_and_image_requirement(tmp_path: Path) -> None:
    store = ConfigStore(data_dir=tmp_path)
    assets = AssetService(data_dir=tmp_path)
    llm = LLMService(store, assets)

    with pytest.raises(LLMError) as bad_preset:
        await llm.run({"preset_id": "unknown"})
    assert bad_preset.value.code == "INVALID_PRESET"

    with pytest.raises(LLMError) as missing_img:
        await llm.run({"preset_id": "image_reverse_infer", "selected_text": "1girl"})
    assert missing_img.value.code == "IMAGE_REQUIRED"
