"""Independent SQLite-backed favorites service with dedicated preview image storage."""

from __future__ import annotations

import hashlib
import io
import json
import re
import sqlite3
import threading
import time
import uuid
from pathlib import Path
from typing import Any

from .storage import atomic_write_bytes

_IMAGE_ID_RE = re.compile(r"^[a-f0-9]{16,64}$")
_ALLOWED_EXTS = (".png", ".jpg", ".jpeg", ".webp", ".gif")


class FavoritesError(Exception):
    """Structured error raised by FavoritesService."""

    def __init__(
        self,
        code: str,
        message: str,
        status: int = 400,
        retryable: bool = False,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.retryable = retryable


def normalize_favorite_content(text: str) -> str:
    """Normalize prompt/tag content for stable hashing and storage."""
    return text.replace("\r\n", "\n").replace("\r", "\n").strip()


def compute_favorite_id(content: str) -> str:
    """Compute SHA-256 hex digest of normalized content as primary key."""
    normalized = normalize_favorite_content(content)
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def _detect_image_ext_and_mime(raw: bytes, content_type: str = "") -> tuple[str, str]:
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png", "image/png"
    if raw.startswith(b"\xff\xd8\xff"):
        return ".jpg", "image/jpeg"
    if raw.startswith(b"RIFF") and raw[8:12] == b"WEBP":
        return ".webp", "image/webp"
    if raw.startswith((b"GIF87a", b"GIF89a")):
        return ".gif", "image/gif"
    ct = (content_type or "").lower()
    if "png" in ct:
        return ".png", "image/png"
    if "jpeg" in ct or "jpg" in ct:
        return ".jpg", "image/jpeg"
    if "webp" in ct:
        return ".webp", "image/webp"
    if "gif" in ct:
        return ".gif", "image/gif"
    raise FavoritesError("INVALID_IMAGE", "Unsupported or invalid image format", status=400)


def _mime_for_ext(ext: str) -> str:
    ext_l = ext.lower()
    if ext_l == ".png":
        return "image/png"
    if ext_l in (".jpg", ".jpeg"):
        return "image/jpeg"
    if ext_l == ".webp":
        return "image/webp"
    if ext_l == ".gif":
        return "image/gif"
    return "application/octet-stream"


class FavoritesService:
    """Manages prompt/tag favorites in `<data_dir>/favorites.sqlite` and `<data_dir>/favorites_images/`."""

    def __init__(self, data_dir: Path) -> None:
        self.data_dir = data_dir
        self.db_path = data_dir / "favorites.sqlite"
        self.images_dir = data_dir / "favorites_images"
        self.images_dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=10.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        return conn

    def _init_db(self) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS favorites (
                    id TEXT PRIMARY KEY,
                    content TEXT NOT NULL,
                    alias TEXT NOT NULL DEFAULT '',
                    note TEXT NOT NULL DEFAULT '',
                    preview_image_ids TEXT NOT NULL DEFAULT '[]',
                    use_count INTEGER NOT NULL DEFAULT 0,
                    created_at INTEGER NOT NULL,
                    last_used_at INTEGER
                )
                """
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_favorites_last_used ON favorites(last_used_at DESC)"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_favorites_created_at ON favorites(created_at DESC)"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_favorites_use_count ON favorites(use_count DESC)"
            )

    @staticmethod
    def _row_to_dict(row: sqlite3.Row) -> dict[str, Any]:
        try:
            img_ids = json.loads(row["preview_image_ids"] or "[]")
            if not isinstance(img_ids, list):
                img_ids = []
            img_ids = [str(x) for x in img_ids if isinstance(x, str) and _IMAGE_ID_RE.match(x)]
        except Exception:
            img_ids = []
        return {
            "id": str(row["id"]),
            "content": str(row["content"]),
            "alias": str(row["alias"] or ""),
            "note": str(row["note"] or ""),
            "preview_image_ids": img_ids,
            "use_count": int(row["use_count"] or 0),
            "created_at": int(row["created_at"]),
            "last_used_at": int(row["last_used_at"]) if row["last_used_at"] is not None else None,
        }

    def list_favorites(self) -> list[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM favorites ORDER BY created_at DESC"
            ).fetchall()
            return [self._row_to_dict(r) for r in rows]

    def get_favorite(self, fav_id: str) -> dict[str, Any] | None:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM favorites WHERE id = ?", (fav_id,)
            ).fetchone()
            return self._row_to_dict(row) if row is not None else None

    def create_favorite(
        self,
        content: str,
        alias: str = "",
        note: str = "",
        preview_image_ids: list[str] | None = None,
    ) -> tuple[dict[str, Any], bool]:
        normalized = normalize_favorite_content(content)
        if not normalized:
            raise FavoritesError("EMPTY_CONTENT", "Favorite content cannot be empty", status=400)
        fav_id = compute_favorite_id(normalized)
        now_ms = int(time.time() * 1000)
        clean_imgs = [
            x for x in (preview_image_ids or []) if isinstance(x, str) and _IMAGE_ID_RE.match(x)
        ]

        with self._lock, self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM favorites WHERE id = ?", (fav_id,)
            ).fetchone()
            if existing is not None:
                return self._row_to_dict(existing), False

            conn.execute(
                """
                INSERT INTO favorites (id, content, alias, note, preview_image_ids, use_count, created_at, last_used_at)
                VALUES (?, ?, ?, ?, ?, 0, ?, NULL)
                """,
                (
                    fav_id,
                    normalized,
                    str(alias or "").strip(),
                    str(note or ""),
                    json.dumps(clean_imgs, ensure_ascii=False),
                    now_ms,
                ),
            )
            row = conn.execute("SELECT * FROM favorites WHERE id = ?", (fav_id,)).fetchone()
            assert row is not None
            return self._row_to_dict(row), True

    def update_favorite(
        self,
        fav_id: str,
        *,
        alias: str | None = None,
        note: str | None = None,
        content: str | None = None,
        preview_image_ids: list[str] | None = None,
    ) -> dict[str, Any]:
        with self._lock, self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM favorites WHERE id = ?", (fav_id,)
            ).fetchone()
            if existing is None:
                raise FavoritesError("NOT_FOUND", "Favorite not found", status=404)

            cur = self._row_to_dict(existing)
            new_content = cur["content"]
            new_id = fav_id
            if content is not None:
                normalized = normalize_favorite_content(content)
                if not normalized:
                    raise FavoritesError("EMPTY_CONTENT", "Favorite content cannot be empty", status=400)
                new_content = normalized
                new_id = compute_favorite_id(normalized)

            new_alias = cur["alias"] if alias is None else str(alias).strip()
            new_note = cur["note"] if note is None else str(note)
            if preview_image_ids is None:
                new_imgs = cur["preview_image_ids"]
            else:
                new_imgs = [
                    x for x in preview_image_ids if isinstance(x, str) and _IMAGE_ID_RE.match(x)
                ]

            removed_imgs = set(cur["preview_image_ids"]) - set(new_imgs)

            if new_id != fav_id:
                conflict = conn.execute(
                    "SELECT id FROM favorites WHERE id = ?", (new_id,)
                ).fetchone()
                if conflict is not None:
                    raise FavoritesError(
                        "DUPLICATE_CONTENT",
                        "Another favorite with the exact same content already exists",
                        status=409,
                    )
                conn.execute(
                    """
                    UPDATE favorites
                    SET id = ?, content = ?, alias = ?, note = ?, preview_image_ids = ?
                    WHERE id = ?
                    """,
                    (
                        new_id,
                        new_content,
                        new_alias,
                        new_note,
                        json.dumps(new_imgs, ensure_ascii=False),
                        fav_id,
                    ),
                )
            else:
                conn.execute(
                    """
                    UPDATE favorites
                    SET content = ?, alias = ?, note = ?, preview_image_ids = ?
                    WHERE id = ?
                    """,
                    (
                        new_content,
                        new_alias,
                        new_note,
                        json.dumps(new_imgs, ensure_ascii=False),
                        fav_id,
                    ),
                )

            if removed_imgs:
                self._cleanup_orphan_images(conn, removed_imgs)

            row = conn.execute("SELECT * FROM favorites WHERE id = ?", (new_id,)).fetchone()
            assert row is not None
            return self._row_to_dict(row)

    def delete_favorite(self, fav_id: str) -> bool:
        with self._lock, self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM favorites WHERE id = ?", (fav_id,)
            ).fetchone()
            if existing is None:
                return False
            cur = self._row_to_dict(existing)
            conn.execute("DELETE FROM favorites WHERE id = ?", (fav_id,))
            if cur["preview_image_ids"]:
                self._cleanup_orphan_images(conn, set(cur["preview_image_ids"]))
            return True

    def record_use(self, fav_id: str) -> dict[str, Any]:
        now_ms = int(time.time() * 1000)
        with self._lock, self._connect() as conn:
            existing = conn.execute(
                "SELECT id FROM favorites WHERE id = ?", (fav_id,)
            ).fetchone()
            if existing is None:
                raise FavoritesError("NOT_FOUND", "Favorite not found", status=404)
            conn.execute(
                "UPDATE favorites SET use_count = use_count + 1, last_used_at = ? WHERE id = ?",
                (now_ms, fav_id),
            )
            row = conn.execute("SELECT * FROM favorites WHERE id = ?", (fav_id,)).fetchone()
            assert row is not None
            return self._row_to_dict(row)

    def add_preview_image(
        self,
        fav_id: str,
        raw_bytes: bytes,
        content_type: str = "",
    ) -> tuple[str, dict[str, Any]]:
        if not raw_bytes:
            raise FavoritesError("EMPTY_IMAGE", "Uploaded image is empty", status=400)
        if len(raw_bytes) > 15 * 1024 * 1024:
            raise FavoritesError("IMAGE_TOO_LARGE", "Image exceeds 15MB limit", status=400)
        ext, _ = _detect_image_ext_and_mime(raw_bytes, content_type)
        image_id = uuid.uuid4().hex

        with self._lock, self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM favorites WHERE id = ?", (fav_id,)
            ).fetchone()
            if existing is None:
                raise FavoritesError("NOT_FOUND", "Favorite not found", status=404)

            target = self.images_dir / f"{image_id}{ext}"
            atomic_write_bytes(target, raw_bytes)

            cur = self._row_to_dict(existing)
            next_imgs = [*cur["preview_image_ids"], image_id]
            conn.execute(
                "UPDATE favorites SET preview_image_ids = ? WHERE id = ?",
                (json.dumps(next_imgs, ensure_ascii=False), fav_id),
            )
            row = conn.execute("SELECT * FROM favorites WHERE id = ?", (fav_id,)).fetchone()
            assert row is not None
            return image_id, self._row_to_dict(row)

    def remove_preview_image(self, fav_id: str, image_id: str) -> dict[str, Any]:
        with self._lock, self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM favorites WHERE id = ?", (fav_id,)
            ).fetchone()
            if existing is None:
                raise FavoritesError("NOT_FOUND", "Favorite not found", status=404)
            cur = self._row_to_dict(existing)
            next_imgs = [x for x in cur["preview_image_ids"] if x != image_id]
            conn.execute(
                "UPDATE favorites SET preview_image_ids = ? WHERE id = ?",
                (json.dumps(next_imgs, ensure_ascii=False), fav_id),
            )
            self._cleanup_orphan_images(conn, {image_id})
            row = conn.execute("SELECT * FROM favorites WHERE id = ?", (fav_id,)).fetchone()
            assert row is not None
            return self._row_to_dict(row)

    def _find_image_file(self, image_id: str) -> Path | None:
        if not _IMAGE_ID_RE.match(image_id):
            return None
        for ext in _ALLOWED_EXTS:
            candidate = self.images_dir / f"{image_id}{ext}"
            if candidate.is_file():
                return candidate
        return None

    def read_preview_image(
        self, image_id: str, max_width: int | None = None
    ) -> tuple[bytes, str]:
        path = self._find_image_file(image_id)
        if path is None:
            raise FavoritesError("IMAGE_NOT_FOUND", "Favorite preview image not found", status=404)
        raw = path.read_bytes()
        mime = _mime_for_ext(path.suffix)
        if max_width and max_width > 0:
            try:
                from PIL import Image

                with Image.open(io.BytesIO(raw)) as img:
                    if img.width > max_width:
                        ratio = max_width / float(img.width)
                        new_h = max(1, int(img.height * ratio))
                        resized = img.resize((max_width, new_h), Image.Resampling.LANCZOS)
                        buf = io.BytesIO()
                        if resized.mode in ("RGBA", "LA", "P"):
                            resized.save(buf, format="WEBP", quality=82)
                        else:
                            resized.convert("RGB").save(buf, format="WEBP", quality=82)
                        return buf.getvalue(), "image/webp"
            except Exception:
                pass
        return raw, mime

    def _cleanup_orphan_images(self, conn: sqlite3.Connection, candidate_ids: set[str]) -> None:
        if not candidate_ids:
            return
        rows = conn.execute("SELECT preview_image_ids FROM favorites").fetchall()
        referenced: set[str] = set()
        for r in rows:
            try:
                ids = json.loads(r["preview_image_ids"] or "[]")
                if isinstance(ids, list):
                    referenced.update(str(x) for x in ids)
            except Exception:
                continue
        for img_id in candidate_ids - referenced:
            p = self._find_image_file(img_id)
            if p is not None:
                try:
                    p.unlink()
                except OSError:
                    pass
