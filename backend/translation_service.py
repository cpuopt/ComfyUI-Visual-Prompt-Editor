"""Hybrid incremental translation service (local dict + content-hash cached API/LLM)."""

from __future__ import annotations

import hashlib
import json
import sqlite3
import time
from pathlib import Path
from typing import Any

from .dict_service import DictionaryService, normalize_tag_key
from .security import SecurityError, validate_remote_url
from .storage import ConfigStore, resolve_user_data_dir


class TranslationError(ValueError):
    """Structured error for translation operations."""

    def __init__(self, code: str, message: str, status: int = 500, retryable: bool = True) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.retryable = retryable


def segment_content_hash(text: str, provider_key: str, target_lang: str) -> str:
    raw = f"{provider_key}|{target_lang}|{text.strip()}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


class TranslationService:
    """Translates known tags locally and unknown tags/sentences incrementally with SQLite hash cache."""

    def __init__(
        self,
        dict_service: DictionaryService,
        config_store: ConfigStore,
        data_dir: Path | None = None,
    ) -> None:
        self.dict_service = dict_service
        self.config_store = config_store
        self.data_dir = data_dir or resolve_user_data_dir()
        self.cache_db_path = self.data_dir / "translation_cache.db"
        self._bing_token: str | None = None
        self._bing_token_ts: float = 0.0
        self._init_cache_db()

    def _init_cache_db(self) -> None:
        conn = sqlite3.connect(str(self.cache_db_path))
        try:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS translation_cache (
                    content_hash TEXT PRIMARY KEY,
                    provider_key TEXT NOT NULL,
                    zh_text TEXT NOT NULL,
                    updated_at INTEGER NOT NULL
                )
                """
            )
            conn.commit()
        finally:
            conn.close()

    def _get_cached(self, hashes: list[str]) -> dict[str, str]:
        if not hashes:
            return {}
        conn = sqlite3.connect(str(self.cache_db_path))
        try:
            placeholders = ",".join("?" for _ in hashes)
            rows = conn.execute(
                f"SELECT content_hash, zh_text FROM translation_cache WHERE content_hash IN ({placeholders})",
                hashes,
            ).fetchall()
            return {str(r[0]): str(r[1]) for r in rows}
        finally:
            conn.close()

    def _put_cached(self, entries: list[tuple[str, str, str]]) -> None:
        if not entries:
            return
        now = int(time.time())
        conn = sqlite3.connect(str(self.cache_db_path))
        try:
            conn.executemany(
                """
                INSERT OR REPLACE INTO translation_cache(content_hash, provider_key, zh_text, updated_at)
                VALUES (?, ?, ?, ?)
                """,
                [(h, provider_key, zh, now) for h, provider_key, zh in entries],
            )
            conn.commit()
        finally:
            conn.close()

    async def _translate_bing(self, texts: list[str], target_lang: str) -> list[str]:
        """Zero-config Edge Microsoft Translator (native batch array)."""
        import aiohttp

        to_lang = "zh-Hans" if target_lang.lower().startswith("zh") else target_lang
        timeout = aiohttp.ClientTimeout(total=20)
        ua = (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
        )

        async with aiohttp.ClientSession(timeout=timeout, trust_env=True) as session:
            now = time.time()
            if not self._bing_token or (now - self._bing_token_ts) > 2.5 * 3600:
                async with session.get(
                    "https://edge.microsoft.com/translate/auth",
                    headers={"User-Agent": ua, "Accept": "*/*"},
                ) as token_resp:
                    if token_resp.status >= 400:
                        raise TranslationError(
                            "BING_AUTH_ERROR",
                            f"Bing auth endpoint returned HTTP {token_resp.status}.",
                            status=502,
                            retryable=True,
                        )
                    self._bing_token = (await token_resp.text()).strip()
                    self._bing_token_ts = now

            url = (
                f"https://api-edge.cognitive.microsofttranslator.com/translate"
                f"?from=en&to={to_lang}&api-version=3.0"
            )
            headers = {
                "Authorization": f"Bearer {self._bing_token}",
                "Content-Type": "application/json",
                "User-Agent": ua,
            }
            body = [{"Text": t} for t in texts]
            async with session.post(url, json=body, headers=headers) as resp:
                if resp.status == 401:
                    self._bing_token = None
                if resp.status >= 400:
                    raise TranslationError(
                        "BING_HTTP_ERROR",
                        f"Bing translate returned HTTP {resp.status}.",
                        status=502,
                        retryable=True,
                    )
                data = await resp.json()
                if not isinstance(data, list) or len(data) != len(texts):
                    raise TranslationError(
                        "BING_INVALID_RESPONSE",
                        "Unexpected Bing translate response structure.",
                        status=502,
                        retryable=True,
                    )
                return [str(item["translations"][0]["text"]) for item in data]

    async def _translate_alibaba(self, texts: list[str], target_lang: str) -> list[str]:
        """Zero-config Alibaba Translate (CSRF token + multipart form)."""
        import aiohttp

        tgt = "zh" if target_lang.lower().startswith("zh") else target_lang
        timeout = aiohttp.ClientTimeout(total=20)
        ua = (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
        )
        host_headers = {"Referer": "https://translate.alibaba.com", "User-Agent": ua}

        async with aiohttp.ClientSession(timeout=timeout, trust_env=True) as session:
            async with session.get(
                "https://translate.alibaba.com/api/translate/csrftoken",
                headers=host_headers,
            ) as csrf_resp:
                if csrf_resp.status >= 400:
                    raise TranslationError(
                        "ALIBABA_CSRF_ERROR",
                        f"Alibaba CSRF endpoint returned HTTP {csrf_resp.status}.",
                        status=502,
                        retryable=True,
                    )
                csrf_data = await csrf_resp.json()

            token = str(csrf_data.get("token", ""))
            header_name = str(csrf_data.get("headerName", "X-CSRF-TOKEN"))
            api_headers = {
                "Origin": "https://translate.alibaba.com",
                "Referer": "https://translate.alibaba.com",
                "User-Agent": ua,
                header_name: token,
            }

            results: list[str] = []
            for text in texts:
                form = aiohttp.FormData()
                form.add_field("query", text)
                form.add_field("srcLang", "auto")
                form.add_field("tgtLang", tgt)
                form.add_field("_csrf", token)
                form.add_field("domain", "general")
                async with session.post(
                    "https://translate.alibaba.com/api/translate/text",
                    data=form,
                    headers=api_headers,
                ) as resp:
                    if resp.status >= 400:
                        raise TranslationError(
                            "ALIBABA_HTTP_ERROR",
                            f"Alibaba translate returned HTTP {resp.status}.",
                            status=502,
                            retryable=True,
                        )
                    payload = await resp.json()
                    translated = (payload.get("data") or {}).get("translateText")
                    if translated is None:
                        raise TranslationError(
                            "ALIBABA_INVALID_RESPONSE",
                            "Alibaba translate response missing translateText.",
                            status=502,
                            retryable=True,
                        )
                    results.append(str(translated))
            return results

    async def _translate_youdao(self, texts: list[str], target_lang: str) -> list[str]:
        """Zero-config Youdao Translate (aidemo.youdao.com/trans)."""
        import aiohttp

        to_lang = "zh-CHS" if target_lang.lower().startswith("zh") else target_lang
        timeout = aiohttp.ClientTimeout(total=20)
        results: list[str] = []

        async with aiohttp.ClientSession(timeout=timeout, trust_env=True) as session:
            for text in texts:
                data = {"q": text[:1000], "from": "Auto", "to": to_lang}
                async with session.post(
                    "https://aidemo.youdao.com/trans",
                    data=data,
                ) as resp:
                    if resp.status >= 400:
                        raise TranslationError(
                            "YOUDAO_HTTP_ERROR",
                            f"Youdao translate returned HTTP {resp.status}.",
                            status=502,
                            retryable=True,
                        )
                    payload = await resp.json()
                    if str(payload.get("errorCode")) != "0":
                        raise TranslationError(
                            "YOUDAO_API_ERROR",
                            f"Youdao translate returned errorCode={payload.get('errorCode')}.",
                            status=502,
                            retryable=True,
                        )
                    trans_list = payload.get("translation") or []
                    results.append(str(trans_list[0]) if trans_list else text)
        return results

    async def _translate_via_external(
        self,
        texts: list[str],
        cfg: dict[str, Any],
        secrets: dict[str, str],
    ) -> list[str]:
        """Dispatch cache-missed segments to zero-config translators, third-party API, or LLM."""
        trans_cfg = cfg.get("translation", {})
        provider = str(trans_cfg.get("provider", "bing")).lower()
        target_lang = str(trans_cfg.get("target_lang", "zh-CN"))

        if provider == "bing":
            return await self._translate_bing(texts, target_lang)
        if provider == "alibaba":
            return await self._translate_alibaba(texts, target_lang)
        if provider == "youdao":
            return await self._translate_youdao(texts, target_lang)

        import aiohttp

        if provider == "third_party":
            endpoint = str(trans_cfg.get("third_party_url", "")).strip()
            if not endpoint:
                raise TranslationError(
                    "TRANSLATION_NOT_CONFIGURED",
                    "Third-party translation API URL is not configured.",
                    status=400,
                    retryable=False,
                )
            try:
                validate_remote_url(endpoint)
            except SecurityError as exc:
                raise TranslationError(exc.code, exc.message, status=400, retryable=False) from exc

            api_key = secrets.get("translation_api_key", "")
            headers = {"Content-Type": "application/json"}
            if api_key:
                headers["Authorization"] = f"Bearer {api_key}"
            body = {"texts": texts, "target_lang": target_lang}
            timeout = aiohttp.ClientTimeout(total=30)
            async with aiohttp.ClientSession(timeout=timeout, trust_env=True) as session:
                async with session.post(endpoint, json=body, headers=headers) as resp:
                    if resp.status >= 400:
                        raise TranslationError(
                            "TRANSLATION_HTTP_ERROR",
                            f"Translation API returned HTTP {resp.status}.",
                            status=502,
                            retryable=resp.status >= 500 or resp.status == 429,
                        )
                    data = await resp.json()
                    translated = data.get("translations")
                    if not isinstance(translated, list) or len(translated) != len(texts):
                        raise TranslationError(
                            "INVALID_TRANSLATION_RESPONSE",
                            "Translation API response missing matching 'translations' array.",
                            status=502,
                            retryable=False,
                        )
                    return [str(item) for item in translated]

        # Default: OpenAI-compatible LLM batch translation
        llm_cfg = cfg.get("llm", {})
        base_url = str(llm_cfg.get("base_url", "")).rstrip("/")
        model = str(llm_cfg.get("model", "")).strip()
        api_key = secrets.get("llm_api_key", "")
        if not base_url or not model:
            raise TranslationError(
                "LLM_NOT_CONFIGURED",
                "LLM base_url or model is not configured for translation.",
                status=400,
                retryable=False,
            )

        url = f"{base_url}/chat/completions"
        headers = {"Content-Type": "application/json"}
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"

        system_prompt = (
            f"Translate each English Stable Diffusion / Danbooru prompt segment into natural {target_lang}. "
            "Return ONLY a JSON object of the form {\"translations\": [\"...\"]} with the exact same array length and order."
        )
        payload = {
            "model": model,
            "temperature": 0.1,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": json.dumps({"texts": texts}, ensure_ascii=False)},
            ],
        }
        timeout = aiohttp.ClientTimeout(total=int(llm_cfg.get("timeout_seconds", 60)))
        async with aiohttp.ClientSession(timeout=timeout, trust_env=True) as session:
            async with session.post(url, json=payload, headers=headers) as resp:
                if resp.status >= 400:
                    raise TranslationError(
                        "LLM_TRANSLATION_HTTP_ERROR",
                        f"LLM translation endpoint returned HTTP {resp.status}.",
                        status=502,
                        retryable=resp.status >= 500 or resp.status == 429,
                    )
                data = await resp.json()
                try:
                    content = data["choices"][0]["message"]["content"]
                    parsed = json.loads(content)
                    translated = parsed["translations"]
                    if not isinstance(translated, list) or len(translated) != len(texts):
                        raise ValueError("Mismatched translations array length")
                    return [str(item) for item in translated]
                except Exception as exc:
                    raise TranslationError(
                        "INVALID_LLM_TRANSLATION_OUTPUT",
                        f"Failed to parse JSON translations from LLM: {exc}",
                        status=502,
                        retryable=True,
                    ) from exc

    async def translate_batch(
        self, segments: list[dict[str, str]]
    ) -> tuple[dict[str, dict[str, Any]], str | None]:
        """Translate a batch of segments: {id, kind, text} -> ({id: {zh, source, cached}}, external_error)."""
        cfg = self.config_store.load_config()
        secrets = self.config_store.load_secrets()
        trans_cfg = cfg.get("translation", {})
        provider = str(trans_cfg.get("provider", "bing")).lower()
        target_lang = str(trans_cfg.get("target_lang", "zh-CN"))
        if provider == "third_party":
            provider_key = f"third_party:{trans_cfg.get('third_party_url', '')}"
        elif provider == "llm":
            provider_key = f"llm:{cfg.get('llm', {}).get('model', '')}"
        else:
            provider_key = f"free:{provider}"

        results: dict[str, dict[str, Any]] = {}
        dict_candidates: list[dict[str, str]] = []
        external_candidates: list[dict[str, str]] = []
        external_error: str | None = None

        for seg in segments:
            seg_id = str(seg.get("id", ""))
            kind = str(seg.get("kind", "SENTENCE"))
            text = str(seg.get("text", "")).strip()
            if not seg_id or not text:
                continue
            # Always try local dictionary first for both DICT_TAG and UNKNOWN_TAG
            if kind in ("DICT_TAG", "UNKNOWN_TAG"):
                dict_candidates.append({"id": seg_id, "text": text})
            else:
                external_candidates.append({"id": seg_id, "text": text})

        # 1. Local dictionary resolution
        if dict_candidates:
            dict_hits = self.dict_service.lookup_batch([c["text"] for c in dict_candidates])
            for cand in dict_candidates:
                norm_k = normalize_tag_key(cand["text"])
                zh = dict_hits.get(norm_k)
                if zh:
                    results[cand["id"]] = {"zh": zh, "source": "dict", "cached": True}
                else:
                    external_candidates.append(cand)

        # 2. Content-hash cache lookup for unknown tags & sentences
        if external_candidates:
            hashed_items: list[tuple[str, str, str]] = []
            for cand in external_candidates:
                h = segment_content_hash(cand["text"], provider_key, target_lang)
                hashed_items.append((cand["id"], cand["text"], h))

            cached_map = self._get_cached([h for _, _, h in hashed_items])
            missed: list[tuple[str, str, str]] = []
            for seg_id, text, h in hashed_items:
                if h in cached_map:
                    results[seg_id] = {"zh": cached_map[h], "source": provider, "cached": True}
                else:
                    missed.append((seg_id, text, h))

            # 3. Delta-only external translation for cache misses (never discard local dict hits on failure)
            if missed:
                unique_texts: list[str] = []
                text_to_hash: dict[str, str] = {}
                for _seg_id, text, h in missed:
                    if text not in text_to_hash:
                        text_to_hash[text] = h
                        unique_texts.append(text)

                try:
                    translated_list = await self._translate_via_external(unique_texts, cfg, secrets)
                    text_to_zh = dict(zip(unique_texts, translated_list, strict=True))
                    self._put_cached(
                        [(text_to_hash[t], provider_key, zh) for t, zh in text_to_zh.items()]
                    )
                    for seg_id, text, _h in missed:
                        results[seg_id] = {"zh": text_to_zh[text], "source": provider, "cached": False}
                except TranslationError as exc:
                    external_error = exc.message
                except Exception as exc:
                    external_error = f"External translation failed: {exc}"

        return results, external_error
