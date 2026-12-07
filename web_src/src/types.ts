export const MAX_PREVIEW_IMAGES = 8;

export interface VpePreviewMeta {
  source_url: string;
  asset_hash: string | null;
  inline_base64: string | null;
}

export interface VpePreviewItem extends VpePreviewMeta {
  id: string;
}

export interface VpePreviewCollection {
  items: VpePreviewItem[];
  active_index: number;
}

export interface VpeModalBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface VpeMetaV1 {
  schema_version: 1 | 2;
  /** Legacy mirror of the currently active preview item */
  preview: VpePreviewMeta;
  /** Multi-image reference collection */
  previews?: VpePreviewItem[];
  active_preview_index?: number;
  modal_bounds?: VpeModalBounds | null;
  translation_mode?: TranslationDisplayMode | null;
}

export type SpanKind = "DICT_TAG" | "UNKNOWN_TAG" | "SENTENCE" | "MUTE_BLOCK";

export interface TextRange {
  from: number;
  to: number;
}

export interface PromptSpan extends TextRange {
  id: string;
  kind: SpanKind;
  rawText: string;
  cleanText: string;
  lineIndex: number;
  blockId?: string;
}

export interface TagBlock extends TextRange {
  id: string;
  lineIndex: number;
  spanIds: string[];
}

export interface PromptCst {
  rawText: string;
  spans: PromptSpan[];
  tagBlocks: TagBlock[];
}

export type EditorMode = "IDLE_SELECT" | "RANGE_EDITING" | "DIFF_PREVIEW" | "COMMITTING";

export type TranslationDisplayMode = "off" | "interleaved" | "split";

export type LLMPresetId = "local_rewrite" | "image_reverse_infer";

export interface DictSearchItem {
  norm_key: string;
  raw_tag: string;
  zh_text: string;
  category: number;
  post_count: number;
}

export interface CustomLLMPreset {
  id: string;
  name: string;
  preset_id: LLMPresetId;
  system_prompt: string;
  instruction: string;
}

export interface EditorColorPalette {
  editor_bg: string;
  text_color: string;
  translation_text: string;
  gutter_text: string;
  active_gutter_text: string;
  active_line_border: string;
  selection_bg: string;
  accent_color: string;
}

export interface EditorThemeColors {
  light: EditorColorPalette;
  dark: EditorColorPalette;
}

export const EMPTY_EDITOR_COLOR_PALETTE: EditorColorPalette = {
  editor_bg: "",
  text_color: "",
  translation_text: "",
  gutter_text: "",
  active_gutter_text: "",
  active_line_border: "",
  selection_bg: "",
  accent_color: "",
};

/** Reference fallback hex values shown in color pickers when a color is set to theme default (""). */
export const DEFAULT_LIGHT_COLOR_PREVIEW: EditorColorPalette = {
  editor_bg: "#ffffff",
  text_color: "#0a0a0a",
  translation_text: "#8b8f99",
  gutter_text: "#737373",
  active_gutter_text: "#237893",
  active_line_border: "#d4d4d8",
  selection_bg: "#add6ff",
  accent_color: "#2563eb",
};

export const DEFAULT_DARK_COLOR_PREVIEW: EditorColorPalette = {
  editor_bg: "#0a0a0a",
  text_color: "#fafafa",
  translation_text: "#6e7482",
  gutter_text: "#a1a1aa",
  active_gutter_text: "#c6c6c6",
  active_line_border: "#3f3f46",
  selection_bg: "#264f78",
  accent_color: "#60a5fa",
};

export interface EditorAppearanceConfig {
  highlight_active_line: boolean;
  highlight_active_line_gutter: boolean;
  show_line_numbers: boolean;
  word_wrap: boolean;
  bracket_matching: boolean;
  highlight_selection_matches: boolean;
  vscode_chrome_style: boolean;
  colors?: {
    light?: Partial<EditorColorPalette>;
    dark?: Partial<EditorColorPalette>;
  };
}

export const DEFAULT_EDITOR_APPEARANCE: EditorAppearanceConfig = {
  highlight_active_line: true,
  highlight_active_line_gutter: true,
  show_line_numbers: true,
  word_wrap: true,
  bracket_matching: true,
  highlight_selection_matches: true,
  vscode_chrome_style: true,
  colors: {
    light: { ...EMPTY_EDITOR_COLOR_PALETTE },
    dark: { ...EMPTY_EDITOR_COLOR_PALETTE },
  },
};

export interface PublicConfig {
  dict_url: string;
  replace_underscore_with_space: boolean;
  auto_space_after_comma?: boolean;
  embed_base64_in_workflow: boolean;
  auto_cache_preview_url: boolean;
  asset_cache_max_mb: number;
  expand_shortcut: string;
  shrink_shortcut: string;
  editor_appearance?: Partial<EditorAppearanceConfig>;
  translation: {
    provider: "bing" | "alibaba" | "youdao" | "llm" | "third_party";
    auto_translate_on_exit: boolean;
    target_lang: string;
    third_party_url: string;
    third_party_model: string;
  };
  llm: {
    base_url: string;
    model: string;
    vision_model: string;
    timeout_seconds: number;
    system_prompts?: Record<LLMPresetId, string>;
    default_system_prompts?: Record<LLMPresetId, string>;
    custom_presets?: CustomLLMPreset[];
  };
  secrets_status?: {
    llm_api_key_set: boolean;
    llm_api_key_masked: string;
    translation_api_key_set: boolean;
    translation_api_key_masked: string;
  };
}

export interface ApiErrorPayload {
  ok: false;
  request_id: string;
  code: string;
  message: string;
  retryable: boolean;
}

export class VpeApiError extends Error {
  readonly requestId: string;
  readonly code: string;
  readonly retryable: boolean;
  readonly status: number;

  constructor(payload: Partial<ApiErrorPayload>, status: number) {
    super(payload.message || `API request failed (HTTP ${status})`);
    this.name = "VpeApiError";
    this.requestId = payload.request_id || "unknown";
    this.code = payload.code || "HTTP_ERROR";
    this.retryable = Boolean(payload.retryable);
    this.status = status;
  }
}

export interface SegmentTranslation {
  zh: string;
  source: string;
  cached: boolean;
}
