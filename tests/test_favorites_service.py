from __future__ import annotations

from pathlib import Path

from backend.favorites_service import FavoritesService, compute_favorite_id

# Minimal valid 1x1 PNG bytes
_TINY_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc\x00\x01"
    b"\x00\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
)


def test_favorites_crud_and_hash_idempotency(tmp_path: Path) -> None:
    svc = FavoritesService(tmp_path)
    assert (tmp_path / "favorites.sqlite").is_file()
    assert (tmp_path / "favorites_images").is_dir()

    item, created = svc.create_favorite("  masterpiece, best quality \r\n")
    assert created is True
    assert item["id"] == compute_favorite_id("masterpiece, best quality")
    assert item["alias"] == ""
    assert item["note"] == ""
    assert item["preview_image_ids"] == []
    assert item["use_count"] == 0
    assert item["last_used_at"] is None

    # Idempotent create on same normalized content
    item2, created2 = svc.create_favorite("masterpiece, best quality")
    assert created2 is False
    assert item2["id"] == item["id"]

    # Update alias & note
    updated = svc.update_favorite(item["id"], alias="质量词", note="通用起手质量标签")
    assert updated["alias"] == "质量词"
    assert updated["note"] == "通用起手质量标签"

    # Record use
    used = svc.record_use(item["id"])
    assert used["use_count"] == 1
    assert used["last_used_at"] is not None


def test_favorites_preview_images_and_orphan_cleanup(tmp_path: Path) -> None:
    svc = FavoritesService(tmp_path)
    item, _ = svc.create_favorite("cyberpunk neon city")
    fav_id = item["id"]

    img_id_1, updated1 = svc.add_preview_image(fav_id, _TINY_PNG, "image/png")
    img_id_2, updated2 = svc.add_preview_image(fav_id, _TINY_PNG, "image/png")
    assert updated2["preview_image_ids"] == [img_id_1, img_id_2]
    assert (tmp_path / "favorites_images" / f"{img_id_1}.png").is_file()
    assert (tmp_path / "favorites_images" / f"{img_id_2}.png").is_file()

    raw, mime = svc.read_preview_image(img_id_1)
    assert raw == _TINY_PNG
    assert mime == "image/png"

    # Remove one image -> file cleaned up
    updated3 = svc.remove_preview_image(fav_id, img_id_1)
    assert updated3["preview_image_ids"] == [img_id_2]
    assert not (tmp_path / "favorites_images" / f"{img_id_1}.png").exists()
    assert (tmp_path / "favorites_images" / f"{img_id_2}.png").is_file()

    # Delete favorite -> remaining image file cleaned up
    assert svc.delete_favorite(fav_id) is True
    assert not (tmp_path / "favorites_images" / f"{img_id_2}.png").exists()
