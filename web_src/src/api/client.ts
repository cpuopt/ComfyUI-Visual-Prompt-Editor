import {
  DictSearchItem,
  LLMPresetId,
  PublicConfig,
  SegmentTranslation,
  VpeApiError,
} from "../types";

export const API_PREFIX = "/api/v1/vpe";

async function parseJsonOrThrow<T>(resp: Response): Promise<T> {
  const json = await resp.json().catch(() => null);
  if (!resp.ok || !json || json.ok === false) {
    throw new VpeApiError(json || {}, resp.status);
  }
  return json.data as T;
}

export class VpeApiClient {
  async getConfig(signal?: AbortSignal): Promise<PublicConfig> {
    const resp = await fetch(`${API_PREFIX}/config`, { signal });
    return parseJsonOrThrow<PublicConfig>(resp);
  }

  async updateConfig(
    patch: Record<string, unknown>,
    signal?: AbortSignal
  ): Promise<PublicConfig> {
    const resp = await fetch(`${API_PREFIX}/config`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
      signal,
    });
    return parseJsonOrThrow<PublicConfig>(resp);
  }

  async syncDictionary(
    url?: string,
    signal?: AbortSignal
  ): Promise<{ dict_version: string; entry_count: number }> {
    const resp = await fetch(`${API_PREFIX}/dict/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(url ? { url } : {}),
      signal,
    });
    return parseJsonOrThrow(resp);
  }

  async fetchDictionaryKeys(
    signal?: AbortSignal
  ): Promise<{ dict_version: string; keys: string[] }> {
    const resp = await fetch(`${API_PREFIX}/dict/keys`, { signal });
    if (!resp.ok) {
      throw new VpeApiError({ message: "Failed to fetch dictionary keys" }, resp.status);
    }
    return (await resp.json()) as { dict_version: string; keys: string[] };
  }

  async searchDictionary(
    query: string,
    limit = 20,
    signal?: AbortSignal
  ): Promise<DictSearchItem[]> {
    const qs = new URLSearchParams({ q: query, limit: String(limit) });
    const resp = await fetch(`${API_PREFIX}/dict/search?${qs.toString()}`, { signal });
    const data = await parseJsonOrThrow<{ items: DictSearchItem[] }>(resp);
    return data.items;
  }

  async translateBatch(
    segments: Array<{ id: string; kind: string; text: string }>,
    revisionId: number,
    signal?: AbortSignal
  ): Promise<{
    revision_id: number;
    translations: Record<string, SegmentTranslation>;
    external_error?: string | null;
  }> {
    const resp = await fetch(`${API_PREFIX}/translate/batch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ segments, revision_id: revisionId }),
      signal,
    });
    return parseJsonOrThrow(resp);
  }

  async runLlm(
    payload: {
      preset_id: LLMPresetId;
      selected_text: string;
      full_text: string;
      instruction?: string;
      system_prompt_override?: string;
      asset_hash?: string | null;
      temp_image_base64?: string | null;
    },
    signal?: AbortSignal
  ): Promise<{ preset_id: LLMPresetId; model: string; result_text: string }> {
    const resp = await fetch(`${API_PREFIX}/llm/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
    return parseJsonOrThrow(resp);
  }

  async fetchLlmModels(
    baseUrl?: string,
    apiKey?: string,
    signal?: AbortSignal
  ): Promise<string[]> {
    const resp = await fetch(`${API_PREFIX}/llm/models`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        base_url: baseUrl || undefined,
        api_key: apiKey || undefined,
      }),
      signal,
    });
    const data = await parseJsonOrThrow<{ models: string[] }>(resp);
    return data.models;
  }

  async uploadImageBlob(
    blob: Blob,
    includeThumbnail: boolean,
    signal?: AbortSignal
  ): Promise<{
    asset_hash: string;
    filename: string;
    url: string;
    inline_base64?: string;
  }> {
    const thumb = includeThumbnail ? "1" : "0";
    const resp = await fetch(`${API_PREFIX}/assets/upload?thumb=${thumb}`, {
      method: "POST",
      headers: { "Content-Type": blob.type || "application/octet-stream" },
      body: blob,
      signal,
    });
    return parseJsonOrThrow(resp);
  }

  async uploadImageBase64(
    imageBase64: string,
    includeThumbnail: boolean,
    signal?: AbortSignal
  ): Promise<{
    asset_hash: string;
    filename: string;
    url: string;
    inline_base64?: string;
  }> {
    const resp = await fetch(`${API_PREFIX}/assets/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        image_base64: imageBase64,
        include_thumbnail: includeThumbnail,
      }),
      signal,
    });
    return parseJsonOrThrow(resp);
  }

  async cacheImageUrl(
    url: string,
    includeThumbnail: boolean,
    signal?: AbortSignal
  ): Promise<{
    asset_hash: string;
    filename: string;
    source_url: string;
    url: string;
    inline_base64?: string;
  }> {
    const resp = await fetch(`${API_PREFIX}/assets/cache-url`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, include_thumbnail: includeThumbnail }),
      signal,
    });
    return parseJsonOrThrow(resp);
  }

  async getNodePreview(
    nodeId: string,
    signal?: AbortSignal
  ): Promise<{
    source_url?: string;
    asset_hash?: string | null;
    inline_base64?: string | null;
    items?: Array<{
      id?: string;
      source_url: string;
      asset_hash: string | null;
      inline_base64: string | null;
    }>;
    active_index?: number;
  } | null> {
    const resp = await fetch(
      `${API_PREFIX}/node-preview/${encodeURIComponent(nodeId)}`,
      { signal }
    );
    const data = await parseJsonOrThrow<{
      preview: {
        source_url?: string;
        asset_hash?: string | null;
        inline_base64?: string | null;
        items?: Array<{
          id?: string;
          source_url: string;
          asset_hash: string | null;
          inline_base64: string | null;
        }>;
        active_index?: number;
      } | null;
    }>(resp);
    return data.preview;
  }

  async saveNodePreview(
    nodeId: string,
    preview: {
      source_url: string;
      asset_hash: string | null;
      inline_base64: string | null;
      items?: Array<{
        id: string;
        source_url: string;
        asset_hash: string | null;
        inline_base64: string | null;
      }>;
      active_index?: number;
    },
    signal?: AbortSignal
  ): Promise<void> {
    const resp = await fetch(
      `${API_PREFIX}/node-preview/${encodeURIComponent(nodeId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preview }),
        signal,
      }
    );
    await parseJsonOrThrow(resp);
  }
}
