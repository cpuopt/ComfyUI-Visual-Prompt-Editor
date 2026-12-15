"""Danbooru dictionary sync and SQLite FTS5 search/lookup service."""

from __future__ import annotations

import asyncio
import csv
import gzip
import hashlib
import io
import json
import os
import re
import sqlite3
import tempfile
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, build_opener

from .security import SecurityError, validate_remote_url
from .storage import resolve_user_data_dir

MAX_DICT_DOWNLOAD_BYTES = 150 * 1024 * 1024  # 150 MB (supports full ffdkj tag.sqlite)
DICT_FETCH_TIMEOUT_SEC = 60.0


class DictError(ValueError):
    """Structured error for dictionary operations."""

    def __init__(self, code: str, message: str, status: int = 400, retryable: bool = False) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.retryable = retryable


@dataclass(frozen=True)
class SyncResult:
    dict_version: str
    entry_count: int


_ESCAPED_BRACKET_RE = re.compile(r"\\([()\[\]{}])")


def normalize_tag_key(tag: str) -> str:
    """Normalize a tag bidirectionally across underscores/spaces and escaped/unescaped brackets."""
    unescaped = _ESCAPED_BRACKET_RE.sub(r"\1", tag.strip().lower())
    return " ".join(unescaped.replace("_", " ").split())


def _parse_int(value: str | None) -> int:
    if not value:
        return 0
    try:
        return int(float(value.strip()))
    except ValueError:
        return 0


def parse_ffdkj_csv(csv_text: str) -> list[tuple[str, str, str, int, int]]:
    """Parse ffdkj Danbooru translation CSV into (norm_key, raw_tag, zh_text, category, post_count).

    Supports both headerless Danbooru CSV (tag,category,count,zh/aliases...) and headered CSVs.
    """
    stream = io.StringIO(csv_text)
    reader = csv.reader(stream)
    rows_raw = [row for row in reader if row and any(cell.strip() for cell in row)]
    if not rows_raw:
        raise DictError("EMPTY_DICTIONARY", "Dictionary CSV contains no data rows.", status=400)

    first = [c.strip().lower() for c in rows_raw[0]]
    has_header = any(
        h in first
        for h in ("tag", "name", "en", "english", "zh", "cn", "chinese", "translation", "translate")
    )

    tag_idx = 0
    zh_idx = 1
    cat_idx: int | None = None
    count_idx: int | None = None
    data_rows = rows_raw

    if has_header:
        data_rows = rows_raw[1:]
        for idx, col in enumerate(first):
            if col in ("tag", "name", "en", "english"):
                tag_idx = idx
            elif col in ("zh", "cn", "cn_name", "chinese", "translation", "translate", "zh_cn", "zh-cn"):
                zh_idx = idx
            elif col in ("category", "type", "cat"):
                cat_idx = idx
            elif col in ("post_count", "count", "freq", "popularity"):
                count_idx = idx
    else:
        # Detect common ffdkj / danbooru layouts:
        # 2 cols: tag, zh
        # 3 cols: tag, category/count, zh  OR tag, zh, count
        # 4+ cols: tag, category, count, zh/aliases
        sample = rows_raw[0]
        if len(sample) == 2:
            tag_idx, zh_idx = 0, 1
        elif len(sample) == 3:
            if sample[1].strip().isdigit():
                tag_idx, count_idx, zh_idx = 0, 1, 2
            else:
                tag_idx, zh_idx, count_idx = 0, 1, 2
        elif len(sample) >= 4:
            if sample[1].strip().isdigit() and sample[2].strip().isdigit():
                tag_idx, cat_idx, count_idx, zh_idx = 0, 1, 2, 3
            else:
                tag_idx, zh_idx = 0, 1

    dedup: dict[str, tuple[str, str, str, int, int]] = {}
    for row in data_rows:
        if len(row) <= max(tag_idx, zh_idx):
            continue
        raw_tag = row[tag_idx].strip()
        zh_text = row[zh_idx].strip()
        if not raw_tag:
            continue
        norm_key = normalize_tag_key(raw_tag)
        if not norm_key:
            continue
        category = _parse_int(row[cat_idx]) if cat_idx is not None and cat_idx < len(row) else 0
        post_count = _parse_int(row[count_idx]) if count_idx is not None and count_idx < len(row) else 0
        existing = dedup.get(norm_key)
        if existing is None or post_count > existing[4] or (not existing[2] and zh_text):
            dedup[norm_key] = (norm_key, raw_tag, zh_text, category, post_count)

    if not dedup:
        raise DictError("INVALID_DICTIONARY_SCHEMA", "No valid tag rows parsed from CSV.", status=400)

    return list(dedup.values())


class DictionaryService:
    """Manages SQLite FTS5 Danbooru dictionary and lightweight normalized key export."""

    def __init__(self, data_dir: Path | None = None) -> None:
        self.data_dir = data_dir or resolve_user_data_dir()
        self.db_path = self.data_dir / "dict.db"
        self._keys_cache: tuple[str, bytes] | None = None
        if self.db_path.is_file():
            with closing(self._connect()) as conn, conn:
                if conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tags'").fetchone():
                    self._init_details(conn)

    def _connect(self, path: Path | None = None) -> sqlite3.Connection:
        conn = sqlite3.connect(str(path or self.db_path))
        conn.execute("PRAGMA foreign_keys = ON")
        conn.row_factory = sqlite3.Row
        return conn

    @staticmethod
    def _init_details(conn: sqlite3.Connection) -> None:
        conn.execute("BEGIN")
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_tags_raw_tag ON tags(raw_tag)")
        conn.execute("""
            CREATE TABLE IF NOT EXISTS tag_details (
                raw_tag TEXT NOT NULL PRIMARY KEY REFERENCES tags(raw_tag)
                    ON UPDATE CASCADE ON DELETE CASCADE,
                description TEXT NOT NULL,
                description_zh TEXT
            ) WITHOUT ROWID
        """)
        if "description_zh" not in {row[1] for row in conn.execute("PRAGMA table_info(tag_details)")}:
            conn.execute("ALTER TABLE tag_details ADD COLUMN description_zh TEXT")

    @staticmethod
    def _wiki_body(raw_tag: str) -> str:
        class NoRedirect(HTTPRedirectHandler):
            def redirect_request(self, *args):
                return None

        params = {"search[title_normalize]": raw_tag, "only": "title,body,is_deleted", "limit": "1"}
        url = "https://danbooru.donmai.us/wiki_pages.json?" + urlencode(params, safe=",")
        try:
            with build_opener(NoRedirect()).open(url, timeout=20) as response:
                pages = json.loads(response.read(2 * 1024 * 1024))
        except HTTPError as exc:
            exc.close()
            raise DictError("WIKI_HTTP_ERROR", f"Danbooru HTTP {exc.code}", status=502) from exc
        except (OSError, json.JSONDecodeError, UnicodeError) as exc:
            raise DictError("WIKI_UNAVAILABLE", "Danbooru Wiki unavailable.", status=502) from exc
        if not isinstance(pages, list):
            raise DictError("WIKI_INVALID", "Invalid Danbooru response.", status=502)
        for page in pages:
            if (isinstance(page, dict) and not page.get("is_deleted")
                    and normalize_tag_key(str(page.get("title", ""))) == normalize_tag_key(raw_tag)
                    and isinstance(page.get("body"), str) and page["body"].strip()):
                return page["body"]
        raise DictError("WIKI_MISSING", "No Danbooru Wiki description.", status=404)

    def get_description(self, tag: str) -> dict[str, str | None] | None:
        key = normalize_tag_key(tag)
        if not key or not self.db_path.is_file():
            return None
        with closing(self._connect()) as db:
            row = db.execute("""
                SELECT d.raw_tag, d.description, d.description_zh
                FROM tags AS t JOIN tag_details AS d ON d.raw_tag = t.raw_tag
                WHERE t.norm_key = ?
            """, (key,)).fetchone()
            return dict(row) if row else None

    async def fetch_description(self, tag: str) -> dict[str, str | None]:
        key = normalize_tag_key(tag)
        if not key or not self.db_path.is_file():
            raise DictError("TAG_MISSING", "Tag not found in local dictionary.", status=404)
        with closing(self._connect()) as db:
            row = db.execute("SELECT raw_tag FROM tags WHERE norm_key = ?", (key,)).fetchone()
        if not row:
            raise DictError("TAG_MISSING", "Tag not found in local dictionary.", status=404)
        raw_tag = row["raw_tag"]
        description = await asyncio.to_thread(self._wiki_body, raw_tag)
        with closing(self._connect()) as db, db:
            result = db.execute("""
                INSERT INTO tag_details(raw_tag, description)
                SELECT raw_tag, ? FROM tags WHERE raw_tag = ?
                ON CONFLICT(raw_tag) DO UPDATE SET description = excluded.description
            """, (description, raw_tag))
            if not result.rowcount:
                raise DictError("TAG_MISSING", "Tag removed during dictionary sync.", status=409)
            return dict(db.execute("SELECT * FROM tag_details WHERE raw_tag = ?", (raw_tag,)).fetchone())

    def _init_schema(self, conn: sqlite3.Connection) -> None:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS tags (
                norm_key TEXT PRIMARY KEY,
                raw_tag TEXT NOT NULL,
                zh_text TEXT NOT NULL,
                category INTEGER NOT NULL DEFAULT 0,
                post_count INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS idx_tags_count ON tags(post_count DESC);
            CREATE VIRTUAL TABLE IF NOT EXISTS tags_fts USING fts5(
                norm_key,
                raw_tag,
                zh_text,
                content='tags',
                content_rowid='rowid'
            );
            """
        )

        self._init_details(conn)

    def build_from_entries(
        self, entries: list[tuple[str, str, str, int, int]], dict_version: str
    ) -> SyncResult:
        """Build a temporary SQLite FTS5 database from normalized entries and atomically swap dict.db."""
        if not entries:
            raise DictError("EMPTY_DICTIONARY", "Dictionary contains no valid tag rows.", status=400)

        self.data_dir.mkdir(parents=True, exist_ok=True)
        fd, tmp_name = tempfile.mkstemp(dir=str(self.data_dir), prefix=".dict.", suffix=".db.tmp")
        os.close(fd)
        tmp_path = Path(tmp_name)

        try:
            conn = self._connect(tmp_path)
            try:
                self._init_schema(conn)
                conn.executemany(
                    "INSERT INTO tags(norm_key, raw_tag, zh_text, category, post_count) VALUES (?, ?, ?, ?, ?)",
                    entries,
                )
                conn.execute("INSERT INTO tags_fts(tags_fts) VALUES('rebuild')")
                # Refresh replaces the entire file. Keep descriptions only for exact raw tag matches.
                if self.db_path.is_file():
                    conn.execute("ATTACH DATABASE ? AS previous", (str(self.db_path),))
                    if conn.execute(
                        "SELECT 1 FROM previous.sqlite_master WHERE type='table' AND name='tag_details'"
                    ).fetchone():
                        conn.execute("""
                            INSERT INTO main.tag_details(raw_tag, description, description_zh)
                            SELECT d.raw_tag, d.description, d.description_zh FROM previous.tag_details AS d
                            JOIN main.tags AS t ON t.raw_tag = d.raw_tag
                        """)
                conn.execute(
                    "INSERT OR REPLACE INTO meta(key, value) VALUES ('dict_version', ?)",
                    (dict_version,),
                )
                conn.execute(
                    "INSERT OR REPLACE INTO meta(key, value) VALUES ('entry_count', ?)",
                    (str(len(entries)),),
                )
                conn.commit()
            finally:
                conn.close()

            os.replace(tmp_path, self.db_path)
            self._keys_cache = None
            return SyncResult(dict_version=dict_version, entry_count=len(entries))
        except Exception as exc:
            try:
                tmp_path.unlink(missing_ok=True)
            except OSError:
                pass
            if isinstance(exc, DictError):
                raise
            raise DictError("DICT_BUILD_FAILED", f"Failed to build dictionary index: {exc}", status=500) from exc

    def build_from_csv_text(self, csv_text: str) -> SyncResult:
        """Build a temporary SQLite FTS5 database from CSV text and atomically swap dict.db."""
        entries = parse_ffdkj_csv(csv_text)
        dict_version = hashlib.sha256(csv_text.encode("utf-8")).hexdigest()[:16]
        return self.build_from_entries(entries, dict_version)

    def build_from_sqlite_bytes(self, sqlite_bytes: bytes) -> SyncResult:
        """Extract tag translations from an upstream SQLite file (e.g., ffdkj tag.sqlite) and rebuild dict.db."""
        self.data_dir.mkdir(parents=True, exist_ok=True)
        fd, src_name = tempfile.mkstemp(dir=str(self.data_dir), prefix=".src_dict.", suffix=".sqlite.tmp")
        os.close(fd)
        src_path = Path(src_name)
        try:
            src_path.write_bytes(sqlite_bytes)
            conn = sqlite3.connect(str(src_path))
            try:
                tables = [
                    r[0]
                    for r in conn.execute(
                        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
                    ).fetchall()
                ]
                chosen_table: str | None = None
                col_map: dict[str, str] = {}
                for tbl in tables:
                    cols = [r[1] for r in conn.execute(f'PRAGMA table_info("{tbl}")').fetchall()]
                    lower_cols = {c.lower(): c for c in cols}
                    tag_col = next(
                        (lower_cols[k] for k in ("name", "tag", "en", "english", "raw_tag") if k in lower_cols),
                        None,
                    )
                    zh_col = next(
                        (
                            lower_cols[k]
                            for k in ("cn_name", "zh", "zh_text", "cn", "chinese", "translation", "translate", "zh_cn")
                            if k in lower_cols
                        ),
                        None,
                    )
                    if tag_col and zh_col:
                        chosen_table = tbl
                        col_map["tag"] = tag_col
                        col_map["zh"] = zh_col
                        col_map["cat"] = next(
                            (lower_cols[k] for k in ("category", "type", "cat") if k in lower_cols), ""
                        )
                        col_map["count"] = next(
                            (lower_cols[k] for k in ("post_count", "count", "freq", "popularity") if k in lower_cols),
                            "",
                        )
                        break

                if not chosen_table:
                    raise DictError(
                        "INVALID_SQLITE_SCHEMA",
                        "Could not find a table with English tag and Chinese translation columns in SQLite file.",
                        status=400,
                    )

                cat_expr = f'"{col_map["cat"]}"' if col_map["cat"] else "0"
                count_expr = f'"{col_map["count"]}"' if col_map["count"] else "0"
                query = f'SELECT "{col_map["tag"]}", "{col_map["zh"]}", {cat_expr}, {count_expr} FROM "{chosen_table}"'

                dedup: dict[str, tuple[str, str, str, int, int]] = {}
                for raw_tag_val, zh_val, cat_val, count_val in conn.execute(query):
                    raw_tag = str(raw_tag_val or "").strip()
                    zh_text = str(zh_val or "").strip()
                    if not raw_tag:
                        continue
                    norm_key = normalize_tag_key(raw_tag)
                    if not norm_key:
                        continue
                    category = _parse_int(str(cat_val)) if cat_val is not None else 0
                    post_count = _parse_int(str(count_val)) if count_val is not None else 0
                    existing = dedup.get(norm_key)
                    if existing is None or post_count > existing[4] or (not existing[2] and zh_text):
                        dedup[norm_key] = (norm_key, raw_tag, zh_text, category, post_count)
            finally:
                conn.close()

            dict_version = hashlib.sha256(sqlite_bytes).hexdigest()[:16]
            return self.build_from_entries(list(dedup.values()), dict_version)
        finally:
            src_path.unlink(missing_ok=True)

    async def sync_from_url(self, url: str) -> SyncResult:
        """Download ffdkj CSV safely from remote URL and atomically replace dict.db."""
        try:
            clean_url = validate_remote_url(url)
        except SecurityError as exc:
            raise DictError(exc.code, exc.message, status=400) from exc

        import aiohttp

        timeout = aiohttp.ClientTimeout(total=DICT_FETCH_TIMEOUT_SEC)
        chunks: list[bytes] = []
        total = 0

        try:
            async with aiohttp.ClientSession(timeout=timeout, trust_env=True) as session:
                async with session.get(clean_url, allow_redirects=True) as resp:
                    validate_remote_url(str(resp.url))
                    if resp.status >= 400:
                        raise DictError(
                            "DICT_HTTP_ERROR",
                            f"Dictionary URL returned HTTP {resp.status}.",
                            status=502,
                            retryable=resp.status >= 500,
                        )
                    async for chunk in resp.content.iter_chunked(65536):
                        total += len(chunk)
                        if total > MAX_DICT_DOWNLOAD_BYTES:
                            raise DictError(
                                "DICT_TOO_LARGE",
                                f"Dictionary exceeds {MAX_DICT_DOWNLOAD_BYTES // (1024 * 1024)} MB limit.",
                                status=413,
                            )
                        chunks.append(chunk)
        except (DictError, SecurityError) as exc:
            if isinstance(exc, SecurityError):
                raise DictError(exc.code, exc.message, status=400) from exc
            raise
        except TimeoutError as exc:
            raise DictError("DICT_TIMEOUT", "Downloading dictionary timed out.", status=504, retryable=True) from exc
        except Exception as exc:
            raise DictError("DICT_FETCH_FAILED", f"Failed to fetch dictionary: {exc}", status=502, retryable=True) from exc

        raw_bytes = b"".join(chunks)
        if raw_bytes.startswith(b"SQLite format 3\x00"):
            return self.build_from_sqlite_bytes(raw_bytes)

        try:
            csv_text = raw_bytes.decode("utf-8-sig")
        except UnicodeDecodeError:
            csv_text = raw_bytes.decode("gb18030", errors="replace")

        return self.build_from_csv_text(csv_text)

    def get_version(self) -> str:
        if not self.db_path.exists():
            return "empty"
        conn = self._connect()
        try:
            row = conn.execute("SELECT value FROM meta WHERE key = 'dict_version'").fetchone()
            return str(row["value"]) if row else "empty"
        finally:
            conn.close()

    def get_normalized_keys_gzip(self) -> tuple[str, bytes]:
        """Return (dict_version, gzipped JSON list of normalized English tag keys)."""
        version = self.get_version()
        if self._keys_cache is not None and self._keys_cache[0] == version:
            return self._keys_cache

        if not self.db_path.exists():
            payload = gzip.compress(json.dumps({"dict_version": "empty", "keys": []}).encode("utf-8"))
            self._keys_cache = ("empty", payload)
            return self._keys_cache

        conn = self._connect()
        try:
            keys = [row["norm_key"] for row in conn.execute("SELECT norm_key FROM tags")]
        finally:
            conn.close()

        payload = gzip.compress(
            json.dumps({"dict_version": version, "keys": keys}, ensure_ascii=False).encode("utf-8")
        )
        self._keys_cache = (version, payload)
        return self._keys_cache

    def search(self, query: str, limit: int = 20) -> list[dict]:
        """Prefix + FTS5 search over English tags and Chinese translations."""
        if not self.db_path.exists():
            return []
        clean_q = query.strip()
        if not clean_q:
            return []

        norm_q = normalize_tag_key(clean_q)
        safe_limit = max(1, min(limit, 50))
        conn = self._connect()
        try:
            results: dict[str, dict] = {}

            # 1. Fast prefix match on normalized English key
            prefix_rows = conn.execute(
                """
                SELECT norm_key, raw_tag, zh_text, category, post_count
                FROM tags
                WHERE norm_key LIKE ?
                ORDER BY post_count DESC
                LIMIT ?
                """,
                (f"{norm_q}%", safe_limit),
            ).fetchall()
            for r in prefix_rows:
                results[r["norm_key"]] = dict(r)

            # 2. FTS5 search for English word tokens or Chinese text
            if len(results) < safe_limit:
                escaped = clean_q.replace('"', '""')
                fts_query = f'"{escaped}"*'
                try:
                    fts_rows = conn.execute(
                        """
                        SELECT t.norm_key, t.raw_tag, t.zh_text, t.category, t.post_count
                        FROM tags_fts f
                        JOIN tags t ON t.rowid = f.rowid
                        WHERE tags_fts MATCH ?
                        ORDER BY t.post_count DESC
                        LIMIT ?
                        """,
                        (fts_query, safe_limit),
                    ).fetchall()
                    for r in fts_rows:
                        if r["norm_key"] not in results:
                            results[r["norm_key"]] = dict(r)
                except sqlite3.OperationalError:
                    pass

            # 3. Substring fallback for CJK characters (SQLite unicode61 tokenizer doesn't split CJK grams)
            if len(results) < safe_limit:
                like_rows = conn.execute(
                    """
                    SELECT norm_key, raw_tag, zh_text, category, post_count
                    FROM tags
                    WHERE zh_text LIKE ? OR norm_key LIKE ?
                    ORDER BY post_count DESC
                    LIMIT ?
                    """,
                    (f"%{clean_q}%", f"%{norm_q}%", safe_limit),
                ).fetchall()
                for r in like_rows:
                    if r["norm_key"] not in results:
                        results[r["norm_key"]] = dict(r)

            ordered = sorted(results.values(), key=lambda x: x["post_count"], reverse=True)
            return ordered[:safe_limit]
        finally:
            conn.close()

    def lookup_batch(self, tags: list[str]) -> dict[str, str]:
        """Batch lookup exact dictionary translations using bidirectional _ <-> space normalization."""
        if not self.db_path.exists() or not tags:
            return {}

        norm_map = {normalize_tag_key(t): t for t in tags if normalize_tag_key(t)}
        if not norm_map:
            return {}

        conn = self._connect()
        try:
            keys = list(norm_map.keys())
            found: dict[str, str] = {}
            # Chunk queries to stay below SQLite parameter limits
            for i in range(0, len(keys), 500):
                chunk = keys[i : i + 500]
                placeholders = ",".join("?" for _ in chunk)
                rows = conn.execute(
                    f"SELECT norm_key, zh_text FROM tags WHERE norm_key IN ({placeholders})",
                    chunk,
                ).fetchall()
                for row in rows:
                    if row["zh_text"]:
                        found[row["norm_key"]] = row["zh_text"]
            return found
        finally:
            conn.close()
