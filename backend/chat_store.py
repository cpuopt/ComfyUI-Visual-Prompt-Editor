"""Durable, node-independent conversations. Chat images are not an evictable cache."""
from __future__ import annotations

import io
import json
import sqlite3
import threading
import time
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Callable


class ChatError(ValueError):
    def __init__(self, code: str, message: str, status: int = 400, retryable: bool = False):
        super().__init__(message)
        self.code, self.message, self.status, self.retryable = code, message, status, retryable


MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
MAX_IMAGES = 8
MAX_TEXT = 200_000


class ChatStore:
    def __init__(self, data_dir: Path):
        self.path = data_dir / "chat.sqlite"
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        with self._connect() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS conversations (
                    id TEXT PRIMARY KEY, updated REAL NOT NULL, revision INTEGER NOT NULL, body TEXT NOT NULL,
                    title TEXT NOT NULL DEFAULT '', message_count INTEGER NOT NULL DEFAULT 0, busy INTEGER NOT NULL DEFAULT 0
                );
                CREATE TABLE IF NOT EXISTS chat_images (
                    id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
                    name TEXT NOT NULL, mime TEXT NOT NULL, data BLOB NOT NULL
                );
                CREATE INDEX IF NOT EXISTS chat_images_conversation ON chat_images(conversation_id);
            """)
            db.execute("BEGIN IMMEDIATE")
            columns = {row[1] for row in db.execute("PRAGMA table_info(conversations)")}
            migrated = False
            for name, definition in (("title", "TEXT NOT NULL DEFAULT ''"), ("message_count", "INTEGER NOT NULL DEFAULT 0"), ("busy", "INTEGER NOT NULL DEFAULT 0")):
                if name not in columns:
                    db.execute(f"ALTER TABLE conversations ADD COLUMN {name} {definition}")
                    migrated = True
            # Only run at service startup, never on GET or browser reconnection.
            for row in db.execute("SELECT * FROM conversations").fetchall():
                item = json.loads(row["body"])
                changed = False
                for message in item["messages"]:
                    if message["status"] in ("waiting", "streaming", "reasoning"):
                        message["status"] = "interrupted"
                        changed = True
                if changed:
                    item["revision"] += 1
                if changed or migrated:
                    self._write(db, item, touch=changed)

    @contextmanager
    def _connect(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("PRAGMA foreign_keys=ON")
        try:
            with db:
                yield db
        finally:
            db.close()

    def _read(self, db, conversation_id: str) -> dict[str, Any]:
        row = db.execute("SELECT body FROM conversations WHERE id=?", (conversation_id,)).fetchone()
        if row is None:
            raise ChatError("CHAT_NOT_FOUND", "Conversation no longer exists.", 404)
        return json.loads(row[0])

    def _write(self, db, item, *, touch=True):
        if touch:
            item["updated_at"] = time.time()
        busy = any(m["status"] in ("waiting", "streaming", "reasoning") for m in item["messages"])
        db.execute("UPDATE conversations SET updated=?, revision=?, body=?, title=?, message_count=?, busy=? WHERE id=?",
                   (item["updated_at"], item["revision"], json.dumps(item, ensure_ascii=False), item["title"],
                    len(item["messages"]), int(busy), item["id"]))

    def create(self):
        item = {"id": uuid.uuid4().hex, "title": "", "updated_at": time.time(), "revision": 0,
                "draft": "", "draft_images": [], "model": "", "system_prompt": "", "messages": []}
        with self._lock, self._connect() as db:
            db.execute("INSERT INTO conversations (id,updated,revision,body) VALUES (?,?,?,?)",
                       (item["id"], item["updated_at"], 0, json.dumps(item)))
        return item

    def get(self, conversation_id: str):
        with self._lock, self._connect() as db:
            return self._read(db, conversation_id)

    def list(self):
        with self._lock, self._connect() as db:
            result = []
            for row in db.execute("SELECT id,title,updated,revision,message_count,busy FROM conversations ORDER BY updated DESC"):
                result.append({"id": row["id"], "title": row["title"], "updated_at": row["updated"],
                               "revision": row["revision"], "message_count": row["message_count"], "busy": bool(row["busy"])})
            return result

    def mutate(self, conversation_id: str, revision: Any, fn: Callable, *, cleanup=False):
        with self._lock, self._connect() as db:
            db.execute("BEGIN IMMEDIATE")
            item = self._read(db, conversation_id)
            if not isinstance(revision, int) or isinstance(revision, bool) or revision != item["revision"]:
                raise ChatError("CHAT_CONFLICT", "Conversation changed in another window. Reload and try again.", 409)
            fn(item)
            item["revision"] += 1
            self._write(db, item)
            if cleanup:
                used = {a["id"] for m in item["messages"] for a in m["images"]}
                used.update(a["id"] for a in item["draft_images"])
                for row in db.execute("SELECT id FROM chat_images WHERE conversation_id=?", (conversation_id,)).fetchall():
                    if row[0] not in used:
                        db.execute("DELETE FROM chat_images WHERE id=?", (row[0],))
            return item

    def delete(self, conversation_id: str, revision: Any):
        # Check revisions in the same transaction as the delete.
        with self._lock, self._connect() as db:
            db.execute("BEGIN IMMEDIATE")
            item = self._read(db, conversation_id)
            if revision != item["revision"]:
                raise ChatError("CHAT_CONFLICT", "Conversation changed. Reload before deleting.", 409)
            db.execute("DELETE FROM conversations WHERE id=?", (conversation_id,))

    def image(self, image_id: str):
        with self._lock, self._connect() as db:
            row = db.execute("SELECT * FROM chat_images WHERE id=?", (image_id,)).fetchone()
            if row is None:
                raise ChatError("CHAT_IMAGE_NOT_FOUND", "Image no longer exists.", 404)
            return dict(row)

    def add_image(self, conversation_id: str, revision: int, raw: bytes, name: str):
        if not raw or len(raw) > MAX_ATTACHMENT_BYTES:
            raise ChatError("CHAT_IMAGE_SIZE", "Each image must be at most 10 MB.", 413)
        try:
            from PIL import Image
            with Image.open(io.BytesIO(raw)) as image:
                mime = {"PNG": "image/png", "JPEG": "image/jpeg", "WEBP": "image/webp"}.get(image.format)
                if not mime or image.width * image.height > 40_000_000:
                    raise ValueError("Unsupported image or dimensions")
                image.verify()
        except Exception as exc:
            raise ChatError("CHAT_IMAGE_INVALID", "Use a valid PNG, JPEG or WebP image (at most 40 megapixels).") from exc
        attachment = {"id": uuid.uuid4().hex, "name": str(name or "image")[:160], "mime": mime, "size": len(raw)}
        with self._lock, self._connect() as db:
            db.execute("BEGIN IMMEDIATE")
            item = self._read(db, conversation_id)
            if revision != item["revision"]:
                raise ChatError("CHAT_CONFLICT", "Conversation changed. Please try again.", 409)
            if len(item["draft_images"]) >= MAX_IMAGES:
                raise ChatError("CHAT_IMAGE_COUNT", "At most 8 images per message.")
            db.execute("INSERT INTO chat_images VALUES (?,?,?,?,?)",
                       (attachment["id"], conversation_id, attachment["name"], mime, raw))
            item["draft_images"].append(attachment)
            item["revision"] += 1
            self._write(db, item)
        return item

    def progress(self, conversation_id: str, message: dict[str, Any], *, finished=False):
        """Only update the active assistant; never resurrect a truncated message."""
        with self._lock, self._connect() as db:
            db.execute("BEGIN IMMEDIATE")
            item = self._read(db, conversation_id)
            target = next((m for m in item["messages"] if m["id"] == message["id"]), None)
            if target is None or target["status"] not in ("waiting", "streaming", "reasoning"):
                raise ChatError("CHAT_STALE_RUN", "This response is no longer active.", 409)
            target.update(message)
            if finished:
                item["revision"] += 1
            self._write(db, item)
            return item


def checked_text(value: Any, limit=MAX_TEXT) -> str:
    if not isinstance(value, str) or len(value) > limit:
        raise ChatError("CHAT_TEXT_INVALID", f"Text must be a string with at most {limit} characters.")
    return value
