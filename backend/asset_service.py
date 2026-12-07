"""Preview image storage, SSRF-safe URL auto-caching, thumbnail/vision transcoding, and LRU eviction."""

from __future__ import annotations

import base64
import hashlib
import io
import json
import os
import time
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse

from .security import SecurityError, detect_image_mime, safe_resolve_under, validate_remote_url
from .storage import atomic_write_bytes, atomic_write_json, resolve_user_data_dir

MAX_IMAGE_BYTES = 50 * 1024 * 1024  # 50 MB (handles uncompressed high-res clipboard PNGs)
REMOTE_FETCH_TIMEOUT_SEC = 15.0
THUMB_MAX_DIM = 512
THUMB_MAX_BYTES = 100 * 1024  # 100 KB
VISION_MAX_DIM = 1024

DEFAULT_BROWSER_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)

# Suffix -> canonical Referer for common illustration / image CDNs with hotlink protection.
_CDN_REFERER_RULES: tuple[tuple[str, str], ...] = (
    ("donmai.us", "https://danbooru.donmai.us/"),
    ("pximg.net", "https://www.pixiv.net/"),
    ("pixiv.net", "https://www.pixiv.net/"),
    ("gelbooru.com", "https://gelbooru.com/"),
    ("yande.re", "https://yande.re/"),
    ("konachan.com", "https://konachan.com/"),
    ("konachan.net", "https://konachan.net/"),
    ("zerochan.net", "https://www.zerochan.net/"),
    ("sankakucomplex.com", "https://chan.sankakucomplex.com/"),
    ("hdslb.com", "https://www.bilibili.com/"),
    ("sinaimg.cn", "https://weibo.com/"),
    ("lofter.com", "https://www.lofter.com/"),
    ("miyoushe.com", "https://www.miyoushe.com/"),
    ("mihoyo.com", "https://www.miyoushe.com/"),
    ("twimg.com", "https://x.com/"),
)


def build_remote_image_headers(url: str, *, include_referer: bool = True) -> dict[str, str]:
    """Build browser-like HTTP headers and domain-appropriate Referer for remote image fetches."""
    headers: dict[str, str] = {
        "User-Agent": DEFAULT_BROWSER_UA,
        "Accept": "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9,zh-CN;q=0.8,zh;q=0.7",
        "Sec-Fetch-Dest": "image",
        "Sec-Fetch-Mode": "no-cors",
        "Sec-Fetch-Site": "cross-site",
    }
    if not include_referer:
        return headers

    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    matched_referer: str | None = None
    for suffix, referer in _CDN_REFERER_RULES:
        if host == suffix or host.endswith(f".{suffix}"):
            matched_referer = referer
            break

    if matched_referer:
        headers["Referer"] = matched_referer
        if urlparse(matched_referer).hostname == host:
            headers["Sec-Fetch-Site"] = "same-origin"
    elif parsed.scheme and parsed.netloc:
        headers["Referer"] = f"{parsed.scheme}://{parsed.netloc}/"
        headers["Sec-Fetch-Site"] = "same-origin"
    return headers


class AssetError(ValueError):
    """Structured error for asset operations."""

    def __init__(self, code: str, message: str, status: int = 400, retryable: bool = False) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.retryable = retryable


@dataclass(frozen=True)
class AssetRecord:
    asset_hash: str
    filename: str
    mime_type: str
    size_bytes: int
    path: Path


class AssetService:
    """Content-addressed preview image cache with LRU eviction and Pillow transcoding."""

    def __init__(self, data_dir: Path | None = None, max_cache_mb: int = 500) -> None:
        self.data_dir = data_dir or resolve_user_data_dir()
        self.assets_dir = self.data_dir / "assets"
        self.assets_dir.mkdir(parents=True, exist_ok=True)
        self.thumbs_dir = self.assets_dir / "thumbs"
        self.thumbs_dir.mkdir(parents=True, exist_ok=True)
        self.url_index_path = self.data_dir / "url_cache_index.json"
        self.max_cache_bytes = max(1, max_cache_mb) * 1024 * 1024

    def _load_url_index(self) -> dict[str, str]:
        if not self.url_index_path.exists():
            return {}
        try:
            data = json.loads(self.url_index_path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return {str(k): str(v) for k, v in data.items()}
        except Exception:
            pass
        return {}

    def _save_url_index(self, index: dict[str, str]) -> None:
        atomic_write_json(self.url_index_path, index)

    def save_bytes(self, data: bytes) -> AssetRecord:
        """Validate image magic bytes & size cap, deduplicate by SHA-256, store, and enforce LRU."""
        if not data:
            raise AssetError("EMPTY_IMAGE", "Image payload is empty.", status=400)
        if len(data) > MAX_IMAGE_BYTES:
            raise AssetError(
                "IMAGE_TOO_LARGE",
                f"Image exceeds {MAX_IMAGE_BYTES // (1024 * 1024)} MB limit.",
                status=413,
            )

        detected = detect_image_mime(data[:32])
        if detected is None:
            raise AssetError(
                "UNSUPPORTED_IMAGE",
                "Payload failed image magic-byte validation (supported: PNG, JPEG, WebP, GIF).",
                status=400,
            )
        mime_type, ext = detected
        asset_hash = hashlib.sha256(data).hexdigest()
        filename = f"{asset_hash}{ext}"
        target = safe_resolve_under(self.assets_dir, filename)

        if not target.exists():
            atomic_write_bytes(target, data)
        else:
            os.utime(target, None)

        self.evict_lru_if_needed(protected_hash=asset_hash)
        return AssetRecord(
            asset_hash=asset_hash,
            filename=filename,
            mime_type=mime_type,
            size_bytes=len(data),
            path=target,
        )

    def find_by_hash(self, asset_hash: str) -> AssetRecord | None:
        """Locate a cached asset by its SHA-256 hex hash."""
        if not asset_hash or not all(c in "0123456789abcdef" for c in asset_hash.lower()):
            return None
        clean_hash = asset_hash.lower()
        for ext, mime in (
            (".png", "image/png"),
            (".jpg", "image/jpeg"),
            (".jpeg", "image/jpeg"),
            (".webp", "image/webp"),
            (".gif", "image/gif"),
        ):
            try:
                candidate = safe_resolve_under(self.assets_dir, f"{clean_hash}{ext}")
            except SecurityError:
                continue
            if candidate.exists():
                os.utime(candidate, None)
                return AssetRecord(
                    asset_hash=clean_hash,
                    filename=candidate.name,
                    mime_type=mime,
                    size_bytes=candidate.stat().st_size,
                    path=candidate,
                )
        return None

    def resolve_asset_file(self, hash_or_filename: str) -> AssetRecord:
        """Safely resolve a cached asset by hash or exact filename under assets_dir."""
        if "." in hash_or_filename:
            try:
                candidate = safe_resolve_under(self.assets_dir, hash_or_filename)
            except SecurityError as exc:
                raise AssetError(exc.code, exc.message, status=400) from exc
            if not candidate.exists():
                raise AssetError("ASSET_NOT_FOUND", "Requested preview asset does not exist.", status=404)
            detected = detect_image_mime(candidate.read_bytes()[:32])
            mime_type = detected[0] if detected else "application/octet-stream"
            os.utime(candidate, None)
            return AssetRecord(
                asset_hash=candidate.stem,
                filename=candidate.name,
                mime_type=mime_type,
                size_bytes=candidate.stat().st_size,
                path=candidate,
            )

        record = self.find_by_hash(hash_or_filename)
        if record is None:
            raise AssetError("ASSET_NOT_FOUND", "Requested preview asset does not exist.", status=404)
        return record

    async def cache_remote_url(self, url: str) -> AssetRecord:
        """Validate URL against SSRF, fetch with strict timeout & byte cap, and cache locally."""
        try:
            clean_url = validate_remote_url(url)
        except SecurityError as exc:
            raise AssetError(exc.code, exc.message, status=400) from exc

        url_key = hashlib.sha256(clean_url.encode("utf-8")).hexdigest()
        index = self._load_url_index()
        cached_hash = index.get(url_key)
        if cached_hash:
            existing = self.find_by_hash(cached_hash)
            if existing is not None:
                return existing

        import aiohttp

        timeout = aiohttp.ClientTimeout(total=REMOTE_FETCH_TIMEOUT_SEC)
        chunks: list[bytes] = []
        total = 0

        try:
            async with aiohttp.ClientSession(timeout=timeout, trust_env=True) as session:
                header_variants = [
                    build_remote_image_headers(clean_url, include_referer=True),
                    build_remote_image_headers(clean_url, include_referer=False),
                ]
                last_status = 0
                fetched = False
                for idx, req_headers in enumerate(header_variants):
                    chunks = []
                    total = 0
                    async with session.get(clean_url, headers=req_headers, allow_redirects=True) as resp:
                        # Re-validate final redirect URL to prevent redirect-based SSRF
                        validate_remote_url(str(resp.url))
                        last_status = resp.status
                        if resp.status == 403 and idx + 1 < len(header_variants):
                            continue
                        if resp.status >= 400:
                            raise AssetError(
                                "REMOTE_HTTP_ERROR",
                                f"Remote image server returned HTTP {resp.status}.",
                                status=502,
                                retryable=resp.status >= 500,
                            )
                        async for chunk in resp.content.iter_chunked(65536):
                            total += len(chunk)
                            if total > MAX_IMAGE_BYTES:
                                raise AssetError(
                                    "IMAGE_TOO_LARGE",
                                    f"Remote image exceeds {MAX_IMAGE_BYTES // (1024 * 1024)} MB limit.",
                                    status=413,
                                )
                            chunks.append(chunk)
                        fetched = True
                        break
                if not fetched:
                    raise AssetError(
                        "REMOTE_HTTP_ERROR",
                        f"Remote image server returned HTTP {last_status}.",
                        status=502,
                        retryable=False,
                    )
        except (AssetError, SecurityError) as exc:
            if isinstance(exc, SecurityError):
                raise AssetError(exc.code, exc.message, status=400) from exc
            raise
        except TimeoutError as exc:
            raise AssetError("REMOTE_TIMEOUT", "Fetching remote image timed out.", status=504, retryable=True) from exc
        except Exception as exc:
            raise AssetError("REMOTE_FETCH_FAILED", f"Failed to fetch remote image: {exc}", status=502, retryable=True) from exc

        record = self.save_bytes(b"".join(chunks))
        index[url_key] = record.asset_hash
        self._save_url_index(index)
        return record

    def _transcode_image(
        self,
        raw_bytes: bytes,
        max_dim: int,
        max_bytes: int | None = None,
        preferred_formats: tuple[tuple[str, str], ...] = (("WEBP", "image/webp"), ("JPEG", "image/jpeg")),
    ) -> tuple[bytes, str]:
        from PIL import Image

        with Image.open(io.BytesIO(raw_bytes)) as img:
            if img.mode not in ("RGB", "RGBA"):
                img = img.convert("RGB")
            elif img.mode == "RGBA":
                bg = Image.new("RGB", img.size, (255, 255, 255))
                bg.paste(img, mask=img.split()[3])
                img = bg

            img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)

            for fmt, mime in preferred_formats:
                for quality in (82, 70, 58, 45, 32):
                    buf = io.BytesIO()
                    try:
                        img.save(buf, format=fmt, quality=quality, optimize=True)
                    except Exception:
                        break
                    encoded = buf.getvalue()
                    if max_bytes is None or len(encoded) <= max_bytes:
                        return encoded, mime

            # Final downscale pass if still over max_bytes
            if max_bytes is not None:
                for scale in (0.75, 0.5, 0.35):
                    resized = img.resize(
                        (max(1, int(img.width * scale)), max(1, int(img.height * scale))),
                        Image.Resampling.LANCZOS,
                    )
                    buf = io.BytesIO()
                    resized.save(buf, format="JPEG", quality=45, optimize=True)
                    encoded = buf.getvalue()
                    if len(encoded) <= max_bytes:
                        return encoded, "image/jpeg"

            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=35, optimize=True)
            return buf.getvalue(), "image/jpeg"

    def get_or_create_thumbnail(self, asset_hash: str, max_dim: int = 384) -> AssetRecord:
        """Return a disk-cached compressed thumbnail (<= max_dim px) for lightweight node-card DOM rendering."""
        record = self.resolve_asset_file(asset_hash)
        clamped_dim = max(64, min(1024, int(max_dim)))
        for ext, mime in ((".webp", "image/webp"), (".jpg", "image/jpeg")):
            candidate = safe_resolve_under(self.thumbs_dir, f"{record.asset_hash}_{clamped_dim}{ext}")
            if candidate.exists():
                os.utime(candidate, None)
                return AssetRecord(
                    asset_hash=record.asset_hash,
                    filename=candidate.name,
                    mime_type=mime,
                    size_bytes=candidate.stat().st_size,
                    path=candidate,
                )

        compressed, mime = self._transcode_image(
            record.path.read_bytes(),
            clamped_dim,
            max_bytes=96 * 1024,
            preferred_formats=(("WEBP", "image/webp"), ("JPEG", "image/jpeg")),
        )
        ext = ".webp" if mime == "image/webp" else ".jpg"
        target = safe_resolve_under(self.thumbs_dir, f"{record.asset_hash}_{clamped_dim}{ext}")
        atomic_write_bytes(target, compressed)
        return AssetRecord(
            asset_hash=record.asset_hash,
            filename=target.name,
            mime_type=mime,
            size_bytes=len(compressed),
            path=target,
        )

    def encode_thumbnail_base64(self, asset_hash: str) -> str:
        """Encode cached asset as <=512px, <=100KB data URI for optional workflow JSON embedding."""
        record = self.resolve_asset_file(asset_hash)
        # Base64 expands bytes by ~4/3, so cap raw bytes to ~72KB to guarantee data URI <= 100KB
        raw_cap = int(THUMB_MAX_BYTES * 0.72)
        compressed, mime = self._transcode_image(record.path.read_bytes(), THUMB_MAX_DIM, max_bytes=raw_cap)
        b64 = base64.b64encode(compressed).decode("ascii")
        return f"data:{mime};base64,{b64}"

    def encode_vision_base64(self, asset_hash: str | None = None, raw_bytes: bytes | None = None) -> str:
        """Encode cached or temporary uploaded image as <=1024px data URI for multimodal LLM requests."""
        if raw_bytes is None:
            if not asset_hash:
                raise AssetError("MISSING_IMAGE", "Either asset_hash or image bytes must be provided.", status=400)
            record = self.resolve_asset_file(asset_hash)
            raw_bytes = record.path.read_bytes()
        else:
            if len(raw_bytes) > MAX_IMAGE_BYTES:
                raise AssetError(
                    "IMAGE_TOO_LARGE",
                    f"Temporary image exceeds {MAX_IMAGE_BYTES // (1024 * 1024)} MB limit.",
                    status=413,
                )
            if detect_image_mime(raw_bytes[:32]) is None:
                raise AssetError("UNSUPPORTED_IMAGE", "Temporary image failed magic-byte validation.", status=400)

        # Always encode vision payloads as JPEG for universal compatibility across OpenAI-compatible
        # backends (e.g. LM Studio, llama.cpp, vLLM, and cloud relays that reject image/webp).
        compressed, mime = self._transcode_image(
            raw_bytes,
            VISION_MAX_DIM,
            max_bytes=None,
            preferred_formats=(("JPEG", "image/jpeg"),),
        )
        b64 = base64.b64encode(compressed).decode("ascii")
        return f"data:{mime};base64,{b64}"

    def evict_lru_if_needed(self, protected_hash: str | None = None) -> int:
        """Evict oldest cached images by mtime until total size <= max_cache_bytes."""
        files: list[tuple[float, int, Path]] = []
        total_size = 0
        for entry in self.assets_dir.iterdir():
            if not entry.is_file():
                continue
            stat = entry.stat()
            total_size += stat.st_size
            files.append((stat.st_mtime, stat.st_size, entry))

        if total_size <= self.max_cache_bytes:
            return 0

        files.sort(key=lambda item: item[0])
        removed = 0
        for _mtime, size, path in files:
            if total_size <= self.max_cache_bytes:
                break
            if protected_hash and path.stem == protected_hash:
                continue
            try:
                path.unlink()
                total_size -= size
                removed += 1
            except OSError:
                continue
        return removed


def decode_data_uri_bytes(data_uri_or_b64: str) -> bytes:
    """Decode a data URI or raw base64 string into bytes."""
    if "," in data_uri_or_b64 and data_uri_or_b64.startswith("data:"):
        _, b64_part = data_uri_or_b64.split(",", 1)
    else:
        b64_part = data_uri_or_b64
    try:
        return base64.b64decode(b64_part, validate=True)
    except Exception as exc:
        raise AssetError("INVALID_BASE64", f"Invalid base64 image payload: {exc}", status=400) from exc


def now_timestamp() -> int:
    return int(time.time())
