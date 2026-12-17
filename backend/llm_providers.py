"""Shared model catalog. Model references never go upstream."""
from __future__ import annotations

import re


MANUAL_EFFORTS = ("none", "minimal", "low", "medium", "high", "xhigh", "max")
BUILTIN_CLI_TYPES = {"builtin_agy": "agy", "builtin_codex": "codex"}


def effort_levels(item):
    """None means unreported, [] means explicitly unsupported."""
    for source in (item, item.get("capabilities"), item.get("metadata"), item.get("reasoning")):
        if not isinstance(source, dict):
            continue
        for field in ("supported_reasoning_efforts", "supported_reasoning_levels", "reasoning_efforts",
                      "reasoning_effort_levels", "reasoning_effort", "effort_levels", "efforts"):
            raw = source.get(field)
            if isinstance(raw, dict):
                raw = raw.get("enum", raw.get("values", raw.get("options")))
            if isinstance(raw, list):
                values = [v.get("effort", v.get("value")) if isinstance(v, dict) else v for v in raw]
                levels = list(dict.fromkeys(v for v in values if isinstance(v, str) and re.fullmatch(r"[\w.-]{1,32}", v)))
                if levels or not raw:
                    return levels
        if any(source.get(k) is False for k in ("reasoning", "reasoning_effort", "supports_reasoning", "supports_reasoning_effort")):
            return []
    return None


def providers(llm):
    rows = llm.get("providers")
    if not isinstance(rows, list):
        rows = [{"id": "legacy", "base_url": llm.get("base_url", ""),
                 "models": [llm.get("model"), llm.get("vision_model")]}]
    result = []
    seen = set()
    for row in rows:
        if not isinstance(row, dict):
            continue
        pid = row.get("id")
        if not isinstance(pid, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", pid) or pid in seen:
            continue
        seen.add(pid)
        models = row.get("models")
        models = models if isinstance(models, list) else []
        models = list(dict.fromkeys(m.strip() for m in models if isinstance(m, str) and m.strip()))
        reported = row.get("efforts")
        efforts = {}
        if isinstance(reported, dict):
            for name in models:
                levels = effort_levels({"reasoning_effort": reported.get(name)})
                if levels is not None:
                    efforts[name] = levels
        kind = row.get("type", "openai")
        if kind not in ("openai", "agy", "codex"):
            continue
        result.append({"id": pid, "type": kind, "name": str(row.get("name") or "").strip(),
                       "base_url": "" if kind != "openai" else str(row.get("base_url") or "").strip().rstrip("/"),
                       "models": models, "efforts": efforts})
    return result


def secret_name(pid):
    return "llm_api_key" if pid == "legacy" else "llm_provider_" + pid


def catalog(llm):
    return {(model if p["id"] == "legacy" else f"@{p['id']}:{model}"): (p, model)
            for p in providers(llm) if p["base_url"] or p["type"] != "openai" for model in p["models"]}


def resolve_model(llm, secrets, selection="", vision=False):
    ref = selection
    provider, model = catalog(llm).get(ref, ({}, ""))
    if not provider or provider["type"] != "openai":
        return "", "", ""
    return provider["base_url"], model, secrets.get(secret_name(provider["id"]), "")


def supports_effort(llm, ref, effort):
    provider, model = catalog(llm).get(ref, (None, None))
    return bool(provider and effort in provider["efforts"].get(model, () if provider["type"] != "openai" else MANUAL_EFFORTS))
