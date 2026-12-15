"""Resolve a model reference once, before mutating any chat history."""
from ..llm_providers import catalog, secret_name
from .base import LLMError, Provider
from .openai import OpenAIProvider


def create_provider(row, secrets, base_url=None, api_key=None) -> Provider:
    if row.get("type") == "codex":
        from .codex import CodexProvider
        return CodexProvider()
    if row.get("type") == "agy":
        from .antigravity import AntigravityProvider
        return AntigravityProvider()
    base = (base_url or row.get("base_url", "")).strip().rstrip("/")
    saved = secrets.get(secret_name(row["id"]), "") if base == row.get("base_url") else ""
    return OpenAIProvider(base, (api_key or saved).strip())


def connection_for(llm, secrets, ref):
    row, model = catalog(llm).get(ref, (None, ""))
    if not row:
        raise LLMError("LLM_NOT_CONFIGURED", "Select an available model before continuing.", 400, False)
    return create_provider(row, secrets), model
