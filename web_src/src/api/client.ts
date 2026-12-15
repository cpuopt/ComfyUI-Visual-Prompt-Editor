import {
  DictSearchItem,
  FavoriteItem,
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

export interface TagDescription {
  raw_tag: string;
  description: string;
  description_zh: string | null;
}

export interface TaggerOptions {
  general_threshold: number;
  character_threshold: number;
  max_tags: number;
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

  async getTagDescription(tag: string, signal?: AbortSignal): Promise<TagDescription | null> {
    const qs = new URLSearchParams({ tag });
    return parseJsonOrThrow(await fetch(`${API_PREFIX}/dict/description?${qs}`, { signal }));
  }

  async fetchTagDescription(tag: string): Promise<TagDescription> {
    const resp = await fetch(`${API_PREFIX}/dict/description`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tag }),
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

  async runTagger(assetHash: string, signal: AbortSignal, options: TaggerOptions, model?: string) {
    const resp = await fetch(`${API_PREFIX}/tagger/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ asset_hash: assetHash, model, ...options }),
      signal,
    });
    return parseJsonOrThrow<{ model: string; tags: string[] }>(resp);
  }

  async runLlm(
    payload: {
      preset_id: LLMPresetId;
      model?: string;
      reasoning_effort?: string;
      selected_text: string;
      full_text: string;
      tags?: string;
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
    providerId?: string,
    signal?: AbortSignal
  ): Promise<{ models: string[]; efforts?: Record<string, string[]>; images?: boolean; vision_models?: string[]; auth?: string; version?: string }> {
    const resp = await fetch(`${API_PREFIX}/llm/models`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        base_url: baseUrl || undefined,
        provider_id: providerId,
        api_key: apiKey || undefined,
      }),
      signal,
    });
    return parseJsonOrThrow<{ models: string[]; efforts?: Record<string, string[]>; images?: boolean; vision_models?: string[]; auth?: string; version?: string }>(resp);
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

  async listFavorites(signal?: AbortSignal): Promise<FavoriteItem[]> {
    const resp = await fetch(`${API_PREFIX}/favorites`, { signal });
    const data = await parseJsonOrThrow<{ items: FavoriteItem[] }>(resp);
    return data.items;
  }

  async createFavorite(
    payload: {
      content: string;
      alias?: string;
      note?: string;
      preview_image_ids?: string[];
    },
    signal?: AbortSignal
  ): Promise<{ item: FavoriteItem; created: boolean }> {
    const resp = await fetch(`${API_PREFIX}/favorites`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
    return parseJsonOrThrow<{ item: FavoriteItem; created: boolean }>(resp);
  }

  async updateFavorite(
    favId: string,
    payload: {
      alias?: string;
      note?: string;
      content?: string;
      preview_image_ids?: string[];
    },
    signal?: AbortSignal
  ): Promise<FavoriteItem> {
    const resp = await fetch(`${API_PREFIX}/favorites/${encodeURIComponent(favId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
    const data = await parseJsonOrThrow<{ item: FavoriteItem }>(resp);
    return data.item;
  }

  async deleteFavorite(favId: string, signal?: AbortSignal): Promise<boolean> {
    const resp = await fetch(`${API_PREFIX}/favorites/${encodeURIComponent(favId)}`, {
      method: "DELETE",
      signal,
    });
    const data = await parseJsonOrThrow<{ deleted: boolean }>(resp);
    return data.deleted;
  }

  async recordFavoriteUse(favId: string, signal?: AbortSignal): Promise<FavoriteItem> {
    const resp = await fetch(`${API_PREFIX}/favorites/${encodeURIComponent(favId)}/use`, {
      method: "POST",
      signal,
    });
    const data = await parseJsonOrThrow<{ item: FavoriteItem }>(resp);
    return data.item;
  }

  async uploadFavoriteImage(
    favId: string,
    file: Blob,
    signal?: AbortSignal
  ): Promise<{ image_id: string; item: FavoriteItem }> {
    const form = new FormData();
    form.append("file", file, "preview.png");
    const resp = await fetch(`${API_PREFIX}/favorites/${encodeURIComponent(favId)}/images`, {
      method: "POST",
      body: form,
      signal,
    });
    return parseJsonOrThrow<{ image_id: string; item: FavoriteItem }>(resp);
  }

  async deleteFavoriteImage(
    favId: string,
    imageId: string,
    signal?: AbortSignal
  ): Promise<FavoriteItem> {
    const resp = await fetch(
      `${API_PREFIX}/favorites/${encodeURIComponent(favId)}/images/${encodeURIComponent(imageId)}`,
      { method: "DELETE", signal }
    );
    const data = await parseJsonOrThrow<{ item: FavoriteItem }>(resp);
    return data.item;
  }

  getFavoriteImageUrl(imageId: string, width?: number): string {
    const base = `${API_PREFIX}/favorites/images/${encodeURIComponent(imageId)}`;
    return width && width > 0 ? `${base}?w=${width}` : base;
  }
}
