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

export type ActiveInlineBorderStyle = "dashed" | "solid" | "none";
export type ActiveInlineHeightMode = "fit_text" | "line_height";

export interface EditorColorPalette {
  editor_bg: string;
  text_color: string;
  tag_text_color: string;
  unknown_tag_text_color: string;
  sentence_text_color: string;
  translation_text: string;
  dict_translation_text: string;
  api_translation_text: string;
  gutter_text: string;
  active_gutter_text: string;
  active_line_border: string;
  selection_bg: string;
  accent_color: string;
  active_inline_border: string;
  active_inline_bg: string;
}

export interface EditorThemeColors {
  light: EditorColorPalette;
  dark: EditorColorPalette;
}

export const EMPTY_EDITOR_COLOR_PALETTE: EditorColorPalette = {
  editor_bg: "",
  text_color: "",
  tag_text_color: "",
  unknown_tag_text_color: "",
  sentence_text_color: "",
  translation_text: "",
  dict_translation_text: "",
  api_translation_text: "",
  gutter_text: "",
  active_gutter_text: "",
  active_line_border: "",
  selection_bg: "",
  accent_color: "",
  active_inline_border: "",
  active_inline_bg: "",
};

/** Reference fallback hex values shown in color pickers when a color is set to theme default (""). */
export const DEFAULT_LIGHT_COLOR_PREVIEW: EditorColorPalette = {
  editor_bg: "#ffffff",
  text_color: "#0a0a0a",
  tag_text_color: "#0a0a0a",
  unknown_tag_text_color: "#52525b",
  sentence_text_color: "#0a0a0a",
  translation_text: "#8b8f99",
  dict_translation_text: "#8b8f99",
  api_translation_text: "#8b8f99",
  gutter_text: "#737373",
  active_gutter_text: "#237893",
  active_line_border: "#d4d4d8",
  selection_bg: "#add6ff",
  accent_color: "#2563eb",
  active_inline_border: "#2563eb",
  active_inline_bg: "#2563eb",
};

export const DEFAULT_DARK_COLOR_PREVIEW: EditorColorPalette = {
  editor_bg: "#0a0a0a",
  text_color: "#fafafa",
  tag_text_color: "#fafafa",
  unknown_tag_text_color: "#a1a1aa",
  sentence_text_color: "#fafafa",
  translation_text: "#6e7482",
  dict_translation_text: "#6e7482",
  api_translation_text: "#6e7482",
  gutter_text: "#a1a1aa",
  active_gutter_text: "#c6c6c6",
  active_line_border: "#3f3f46",
  selection_bg: "#264f78",
  accent_color: "#60a5fa",
  active_inline_border: "#60a5fa",
  active_inline_bg: "#60a5fa",
};

export interface EditorAppearanceConfig {
  highlight_active_line: boolean;
  highlight_active_line_gutter: boolean;
  show_line_numbers: boolean;
  /** @deprecated Soft word-wrap has been removed in favor of horizontal scrolling + one-shot Wrap Lines. Kept optional for legacy config.json compatibility. */
  word_wrap?: boolean;
  bracket_matching: boolean;
  highlight_selection_matches: boolean;
  vscode_chrome_style: boolean;
  active_inline_border_style?: ActiveInlineBorderStyle;
  active_inline_height_mode?: ActiveInlineHeightMode;
  active_inline_padding_x?: number;
  focus_glow_color?: string;
  focus_glow_strength?: number;
  focus_glow_radius?: number;
  editor_font_size?: number;
  editor_line_height?: number;
  gutter_font_size?: number;
  trans_tag_font_size?: number;
  trans_sentence_font_size?: number;
  editor_padding_top?: number;
  editor_padding_right?: number;
  editor_padding_left?: number;
  gutter_gap?: number;
  trans_bottom_gap?: number;
  colors?: {
    light?: Partial<EditorColorPalette>;
    dark?: Partial<EditorColorPalette>;
  };
}

export const DEFAULT_EDITOR_APPEARANCE: EditorAppearanceConfig = {
  highlight_active_line: true,
  highlight_active_line_gutter: true,
  show_line_numbers: true,
  word_wrap: false,
  bracket_matching: true,
  highlight_selection_matches: true,
  vscode_chrome_style: true,
  active_inline_border_style: "none",
  active_inline_height_mode: "fit_text",
  active_inline_padding_x: 0,
  focus_glow_color: "#60a5fa",
  focus_glow_strength: 35,
  focus_glow_radius: 16,
  editor_font_size: 14.5,
  editor_line_height: 1.78,
  gutter_font_size: 11.5,
  trans_tag_font_size: 11.5,
  trans_sentence_font_size: 12,
  editor_padding_top: 18,
  editor_padding_right: 24,
  editor_padding_left: 8,
  gutter_gap: 12,
  trans_bottom_gap: 8,
  colors: {
    light: { ...EMPTY_EDITOR_COLOR_PALETTE },
    dark: { ...EMPTY_EDITOR_COLOR_PALETTE },
  },
};

export interface FavoriteItem {
  id: string;
  content: string;
  alias: string;
  note: string;
  preview_image_ids: string[];
  use_count: number;
  created_at: number;
  last_used_at: number | null;
}

export interface FavoritesConfig {
  recent_used_count: number;
  recent_added_count: number;
}

export interface LlmProvider {
  type?: "openai" | "agy" | "codex";
  id: string;
  name: string;
  base_url: string;
  models: string[];
  key_masked?: string;
  efforts?: Record<string, string[]>;
}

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
    llm_model?: string;
  };
  llm: {
    providers?: LlmProvider[];
    base_url: string;
    model: string;
    vision_model: string;
    timeout_seconds: number;
    stream?: boolean;
    chat_context_windows?: Record<string, number>;
    chat_include_usage?: boolean;
    custom_presets?: CustomLLMPreset[];
  };
  secrets_status?: {
    llm_api_key_set: boolean;
    llm_api_key_masked: string;
    translation_api_key_set: boolean;
    translation_api_key_masked: string;
  };
  favorites?: FavoritesConfig;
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
