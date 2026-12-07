"""Security guards: SSRF URL validation, path-traversal protection, and image magic bytes."""

from __future__ import annotations

import ipaddress
import socket
from pathlib import Path
from urllib.parse import urlparse

ALLOWED_SCHEMES = {"http", "https"}
ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif"}


class SecurityError(ValueError):
    """Raised when a URL, path, or binary payload violates security policy."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


_FAKE_IP_NET = ipaddress.ip_network("198.18.0.0/15")


def _is_blocked_ip(
    ip_obj: ipaddress.IPv4Address | ipaddress.IPv6Address,
    allow_fake_ip_proxy: bool = False,
) -> bool:
    if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped is not None:
        ip_obj = ip_obj.ipv4_mapped
    if allow_fake_ip_proxy and isinstance(ip_obj, ipaddress.IPv4Address) and ip_obj in _FAKE_IP_NET:
        return False
    return (
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    )


def validate_remote_url(url: str) -> str:
    """Validate http/https scheme and block loopback/private/link-local/metadata IPs post-DNS."""
    if not url or not isinstance(url, str):
        raise SecurityError("INVALID_URL", "URL must be a non-empty string.")

    trimmed = url.strip()
    parsed = urlparse(trimmed)
    if parsed.scheme.lower() not in ALLOWED_SCHEMES:
        raise SecurityError("BLOCKED_SCHEME", f"URL scheme '{parsed.scheme}' is not allowed.")

    hostname = parsed.hostname
    if not hostname:
        raise SecurityError("INVALID_URL", "URL must contain a valid hostname.")

    lower_host = hostname.lower()
    if lower_host in {"localhost", "localhost.localdomain"} or lower_host.endswith(".local"):
        raise SecurityError("SSRF_BLOCKED", f"Hostname '{hostname}' is blocked.")

    # Direct IP literal check
    try:
        ip_literal = ipaddress.ip_address(hostname)
    except ValueError:
        ip_literal = None

    if ip_literal is not None:
        if _is_blocked_ip(ip_literal):
            raise SecurityError("SSRF_BLOCKED", f"IP address '{hostname}' is blocked.")
        return trimmed

    # Post-DNS resolution check
    port = parsed.port or (443 if parsed.scheme.lower() == "https" else 80)
    try:
        addr_infos = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise SecurityError("DNS_FAILED", f"Failed to resolve hostname '{hostname}': {exc}") from exc

    if not addr_infos:
        raise SecurityError("DNS_FAILED", f"Hostname '{hostname}' resolved to no addresses.")

    for info in addr_infos:
        raw_ip = info[4][0]
        try:
            ip_obj = ipaddress.ip_address(raw_ip)
        except ValueError as exc:
            raise SecurityError("SSRF_BLOCKED", f"Invalid resolved IP '{raw_ip}'.") from exc
        if _is_blocked_ip(ip_obj, allow_fake_ip_proxy=True):
            raise SecurityError("SSRF_BLOCKED", f"Resolved IP '{raw_ip}' for '{hostname}' is blocked.")

    return trimmed


def safe_resolve_under(base_dir: Path, relative_name: str, check_image_ext: bool = True) -> Path:
    """Resolve a path strictly inside base_dir and optionally enforce image extension allowlist."""
    if not relative_name or "/" in relative_name or "\\" in relative_name or ".." in relative_name:
        raise SecurityError("PATH_TRAVERSAL", "Invalid filename.")

    base_resolved = base_dir.resolve()
    candidate = (base_resolved / relative_name).resolve()
    if not candidate.is_relative_to(base_resolved):
        raise SecurityError("PATH_TRAVERSAL", "Resolved path escapes allowed directory.")

    if check_image_ext and candidate.suffix.lower() not in ALLOWED_IMAGE_EXTS:
        raise SecurityError("INVALID_EXTENSION", f"Extension '{candidate.suffix}' is not allowed.")

    return candidate


def detect_image_mime(header_bytes: bytes) -> tuple[str, str] | None:
    """Validate image magic bytes and return (mime_type, extension) or None."""
    if len(header_bytes) < 12:
        return None
    if header_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        return ("image/png", ".png")
    if header_bytes.startswith(b"\xff\xd8\xff"):
        return ("image/jpeg", ".jpg")
    if header_bytes[:4] == b"RIFF" and header_bytes[8:12] == b"WEBP":
        return ("image/webp", ".webp")
    if header_bytes.startswith((b"GIF87a", b"GIF89a")):
        return ("image/gif", ".gif")
    return None
