"""Unit tests for SSRF security guards, path traversal protection, and AssetService."""

from __future__ import annotations

import io
import os
import time
from pathlib import Path

import pytest
from PIL import Image

from backend.asset_service import THUMB_MAX_BYTES, AssetError, AssetService
from backend.security import (
    SecurityError,
    detect_image_mime,
    safe_resolve_under,
    validate_remote_url,
)


def _make_png_bytes(width: int = 800, height: int = 600, color: tuple[int, int, int] = (40, 120, 200)) -> bytes:
    img = Image.new("RGB", (width, height), color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


@pytest.mark.parametrize(
    "bad_url",
    [
        "file:///etc/passwd",
        "ftp://example.com/a.png",
        "http://127.0.0.1/img.png",
        "http://localhost:8188/view",
        "http://10.0.0.1/internal.png",
        "http://192.168.1.10/img.png",
        "http://169.254.169.254/latest/meta-data/",
        "http://[::1]/img.png",
    ],
)
def test_validate_remote_url_blocks_ssrf(bad_url: str) -> None:
    with pytest.raises(SecurityError):
        validate_remote_url(bad_url)


def test_validate_remote_url_allows_fake_ip_proxy_for_domain_but_blocks_literal(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import socket

    # Direct 198.18.x.x literal remains blocked
    with pytest.raises(SecurityError):
        validate_remote_url("https://198.18.1.206/test.png")

    # Domain resolving to 198.18.x.x (Clash/Mihomo Fake-IP TUN) is allowed
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda host, port, type=0: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("198.18.1.206", 443))],
    )
    assert validate_remote_url("https://cdn.donmai.us/sample.jpg") == "https://cdn.donmai.us/sample.jpg"


def test_safe_resolve_under_blocks_traversal_and_bad_ext(tmp_path: Path) -> None:
    with pytest.raises(SecurityError):
        safe_resolve_under(tmp_path, "../secrets.json")
    with pytest.raises(SecurityError):
        safe_resolve_under(tmp_path, "sub/image.png")
    with pytest.raises(SecurityError):
        safe_resolve_under(tmp_path, "notes.txt")
    resolved = safe_resolve_under(tmp_path, "abc123.png")
    assert resolved.parent == tmp_path.resolve()


def test_detect_image_mime_and_asset_service_dedup_and_thumbnail(tmp_path: Path) -> None:
    png_bytes = _make_png_bytes(1600, 1200)
    assert detect_image_mime(png_bytes[:32]) == ("image/png", ".png")
    assert detect_image_mime(b"not an image at all") is None

    svc = AssetService(data_dir=tmp_path, max_cache_mb=10)
    rec1 = svc.save_bytes(png_bytes)
    rec2 = svc.save_bytes(png_bytes)
    assert rec1.asset_hash == rec2.asset_hash
    assert rec1.path.exists()

    thumb_uri = svc.encode_thumbnail_base64(rec1.asset_hash)
    assert thumb_uri.startswith("data:image/")
    assert len(thumb_uri.encode("ascii")) <= THUMB_MAX_BYTES

    vision_uri = svc.encode_vision_base64(asset_hash=rec1.asset_hash)
    assert vision_uri.startswith("data:image/")

    with pytest.raises(AssetError) as exc_info:
        svc.save_bytes(b"<html>fake image</html>")
    assert exc_info.value.code == "UNSUPPORTED_IMAGE"


def test_asset_service_lru_eviction(tmp_path: Path) -> None:
    svc = AssetService(data_dir=tmp_path, max_cache_mb=1)
    # Override byte cap directly to test deterministic LRU eviction
    svc.max_cache_bytes = 5000

    img1 = _make_png_bytes(300, 300, (10, 20, 30))
    img2 = _make_png_bytes(300, 300, (40, 50, 60))
    img3 = _make_png_bytes(300, 300, (70, 80, 90))

    r1 = svc.save_bytes(img1)
    old_t = time.time() - 100
    os.utime(r1.path, (old_t, old_t))
    r2 = svc.save_bytes(img2)
    os.utime(r2.path, (old_t + 50, old_t + 50))
    r3 = svc.save_bytes(img3)

    # Newest protected image must remain; at least one older file should be evicted if total > cap
    assert r3.path.exists()
    total_remaining = sum(p.stat().st_size for p in svc.assets_dir.iterdir() if p.is_file())
    assert total_remaining <= svc.max_cache_bytes or len(list(svc.assets_dir.iterdir())) == 1


def test_build_remote_image_headers_sets_browser_and_referer() -> None:
    from backend.asset_service import build_remote_image_headers

    pixiv = build_remote_image_headers("https://i.pximg.net/img-original/img/123.png")
    assert "Mozilla/5.0" in pixiv["User-Agent"]
    assert pixiv["Referer"] == "https://www.pixiv.net/"
    assert "image/" in pixiv["Accept"]

    danbooru = build_remote_image_headers("https://cdn.donmai.us/original/10/0a/sample.jpg")
    assert danbooru["Referer"] == "https://danbooru.donmai.us/"

    generic = build_remote_image_headers("https://example.com/a/b.png")
    assert generic["Referer"] == "https://example.com/"

    no_ref = build_remote_image_headers("https://example.com/a/b.png", include_referer=False)
    assert "Referer" not in no_ref
