import asyncio
import sqlite3
from io import BytesIO
from unittest.mock import Mock
from contextlib import closing

import pytest

from backend.dict_service import DictError, DictionaryService


def test_tag_details_migration_and_refresh(tmp_path):
    service = DictionaryService(tmp_path)
    assert service.get_description("blue hair") is None
    service.build_from_csv_text("tag,zh\nblue_hair,蓝发\nred,红\n")
    assert service.get_description("blue hair") is None
    with closing(service._connect()) as db:
        db.execute("DROP TABLE tag_details")
        db.execute("DROP INDEX idx_tags_raw_tag")

    service = DictionaryService(tmp_path)
    with closing(service._connect()) as db, db:
        db.execute("INSERT INTO tag_details VALUES ('blue_hair', 'Blue hair', '蓝色的头发'), ('red', 'Red', '红色')")
        for invalid in ("blue_hair", "blue hair", "missing"):
            with pytest.raises(sqlite3.IntegrityError):
                db.execute("INSERT INTO tag_details(raw_tag, description) VALUES (?, 'test')", (invalid,))

    service.build_from_csv_text("tag,zh\nblue_hair,蓝色头发\ngreen,绿\n")
    with closing(DictionaryService(tmp_path)._connect()) as db:
        assert [tuple(row) for row in db.execute("SELECT * FROM tag_details")] == [
            ("blue_hair", "Blue hair", "蓝色的头发")
        ]
        db.execute("UPDATE tags SET raw_tag = 'blue hair' WHERE raw_tag = 'blue_hair'")
        assert db.execute("SELECT raw_tag FROM tag_details").fetchone()[0] == "blue hair"
        db.execute("DELETE FROM tags WHERE raw_tag = 'blue hair'")
        assert not db.execute("SELECT * FROM tag_details").fetchall()


def test_wiki_refresh_migrates_and_preserves_local_data(tmp_path, monkeypatch):
    service = DictionaryService(tmp_path)
    service.build_from_csv_text("tag,zh\nblue_hair,蓝发\n")
    with closing(service._connect()) as db, db:
        db.execute("ALTER TABLE tag_details DROP COLUMN description_zh")
        db.execute("INSERT INTO tag_details VALUES ('blue_hair', 'Old')")
    service = DictionaryService(tmp_path)
    with closing(service._connect()) as db, db:
        assert tuple(db.execute("SELECT * FROM tag_details").fetchone()) == ("blue_hair", "Old", None)
        db.execute("UPDATE tag_details SET description_zh = '蓝发'")
    opener = Mock()
    monkeypatch.setattr("backend.dict_service.build_opener", lambda *_: opener)
    opener.open.return_value = BytesIO(b'[{"title":"blue_hair","body":"New"}]')
    result = asyncio.run(service.fetch_description("Blue Hair"))
    assert result == {"raw_tag": "blue_hair", "description": "New", "description_zh": "蓝发"}
    assert DictionaryService(tmp_path).get_description("Blue Hair") == result
    assert service.get_description("other") is None
    for payload in (b'[]', b'[{"title":"other","body":"Wrong"}]', b'not json'):
        opener.open.return_value = BytesIO(payload)
        with pytest.raises(DictError):
            asyncio.run(service.fetch_description("blue_hair"))
    with closing(service._connect()) as db:
        assert dict(db.execute("SELECT * FROM tag_details").fetchone()) == result
