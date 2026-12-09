<script setup lang="ts">
import { t } from "@/i18n";
import { computed, ref, watch } from "vue";
import { X, RefreshCw, RotateCcw } from "@lucide/vue";
import type { VpeApiClient } from "@/api/client";
import {
  DEFAULT_DARK_COLOR_PREVIEW,
  DEFAULT_EDITOR_APPEARANCE,
  DEFAULT_LIGHT_COLOR_PREVIEW,
  EMPTY_EDITOR_COLOR_PALETTE,
  type CustomLLMPreset,
  type EditorAppearanceConfig,
  type EditorColorPalette,
  type LLMPresetId,
  type PublicConfig,
} from "@/types";
import Button from "@/components/ui/button/Button.vue";
import Input from "@/components/ui/input/Input.vue";
import Textarea from "@/components/ui/textarea/Textarea.vue";
import Badge from "@/components/ui/badge/Badge.vue";
import Tabs from "@/components/ui/tabs/Tabs.vue";
import TabsList from "@/components/ui/tabs/TabsList.vue";
import TabsTrigger from "@/components/ui/tabs/TabsTrigger.vue";
import TabsContent from "@/components/ui/tabs/TabsContent.vue";

const MODE_KEYS: LLMPresetId[] = ["local_rewrite", "image_reverse_infer"];

const MODE_LABELS = computed<Record<LLMPresetId, string>>(() => ({
  local_rewrite: t('edit'),
  image_reverse_infer: t('reverse_prompt'),
}));

function normalizeMode(raw: string | undefined): LLMPresetId {
  return raw === "image_reverse_infer" ? "image_reverse_infer" : "local_rewrite";
}

const props = defineProps<{
  open: boolean;
  activeTab: string;
  config: PublicConfig;
  api: VpeApiClient;
  dictCount: number;
  isDark?: boolean;
}>();

const emit = defineEmits<{
  (e: "update:open", value: boolean): void;
  (e: "update:activeTab", value: string): void;
  (e: "preview-appearance", value: EditorAppearanceConfig): void;
  (e: "config-updated", cfg: PublicConfig): void;
  (e: "dict-synced"): Promise<void> | void;
  (e: "status", message: string): void;
}>();

type ColorFieldKey = keyof EditorColorPalette;

const COLOR_FIELDS = computed<Array<{ key: ColorFieldKey; label: string }>>(() => [
  { key: "editor_bg", label: t('editor_background') },
  { key: "text_color", label: t('source_text') },
  { key: "translation_text", label: t('translation_text') },
  { key: "gutter_text", label: t('line_number_text') },
  { key: "active_gutter_text", label: t('active_line_number') },
  { key: "active_line_border", label: t('active_line_border') },
  { key: "selection_bg", label: t('selection_background') },
  { key: "accent_color", label: t('highlight_and_caret') },
  { key: "active_inline_border", label: t('editing_range_border') },
  { key: "active_inline_bg", label: t('editing_range_background') },
]);

const ACTIVE_INLINE_BORDER_OPTIONS = computed<Array<{
  value: "dashed" | "solid" | "none";
  label: string;
}>>(() => [
  { value: "dashed", label: t('dashed') },
  { value: "solid", label: t('solid') },
  { value: "none", label: t('no_border') },
]);

const ACTIVE_INLINE_HEIGHT_OPTIONS = computed<Array<{
  value: "fit_text" | "line_height";
  label: string;
}>>(() => [
  { value: "fit_text", label: t('fit_text') },
  { value: "line_height", label: t('match_line_height') },
]);

type SizeFieldKey =
  | "editor_font_size"
  | "editor_line_height"
  | "gutter_font_size"
  | "trans_tag_font_size"
  | "trans_sentence_font_size"
  | "editor_padding_top"
  | "editor_padding_right"
  | "editor_padding_left"
  | "gutter_gap"
  | "trans_bottom_gap"
  | "active_inline_padding_x";

const SIZE_FIELDS = computed<Array<{
  key: SizeFieldKey;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  defaultVal: number;
}>>(() => [
  { key: "editor_font_size", label: t('source_font_size'), unit: "px", min: 10, max: 32, step: 0.5, defaultVal: 14.5 },
  { key: "editor_line_height", label: t('source_line_height'), unit: t('multiplier'), min: 1.0, max: 3.0, step: 0.02, defaultVal: 1.78 },
  { key: "gutter_font_size", label: t('line_number_font_size'), unit: "px", min: 8, max: 24, step: 0.5, defaultVal: 11.5 },
  { key: "trans_tag_font_size", label: t('tag_translation_font_size'), unit: "px", min: 8, max: 24, step: 0.5, defaultVal: 11.5 },
  { key: "trans_sentence_font_size", label: t('sentence_translation_font_size'), unit: "px", min: 8, max: 24, step: 0.5, defaultVal: 12 },
  { key: "editor_padding_top", label: t('editor_top_padding'), unit: "px", min: 0, max: 64, step: 1, defaultVal: 18 },
  { key: "editor_padding_right", label: t('editor_right_padding'), unit: "px", min: 0, max: 64, step: 1, defaultVal: 24 },
  { key: "editor_padding_left", label: t('editor_left_padding'), unit: "px", min: 0, max: 64, step: 1, defaultVal: 8 },
  { key: "gutter_gap", label: t('gutter_spacing'), unit: "px", min: 0, max: 40, step: 1, defaultVal: 12 },
  { key: "trans_bottom_gap", label: t('spacing_below_translation'), unit: "px", min: 0, max: 32, step: 1, defaultVal: 8 },
  { key: "active_inline_padding_x", label: t('editing_range_horizontal_padding'), unit: "px", min: 0, max: 16, step: 1, defaultVal: 0 },
]);

// Draft fields synced from props.config
const dictUrl = ref("");
const replaceUnderscore = ref(true);
const autoSpaceAfterComma = ref(true);
const embedBase64 = ref(false);
const favRecentUsedCount = ref(1);
const favRecentAddedCount = ref(1);
const appearance = ref<EditorAppearanceConfig>({
  ...DEFAULT_EDITOR_APPEARANCE,
  colors: {
    light: { ...EMPTY_EDITOR_COLOR_PALETTE },
    dark: { ...EMPTY_EDITOR_COLOR_PALETTE },
  },
});
const editingColorTheme = ref<"light" | "dark">(props.isDark ? "dark" : "light");
let syncingFromConfig = false;

const activeColorPalette = computed<EditorColorPalette>(() => {
  if (!appearance.value.colors) {
    appearance.value.colors = {
      light: { ...EMPTY_EDITOR_COLOR_PALETTE },
      dark: { ...EMPTY_EDITOR_COLOR_PALETTE },
    };
  }
  const bucket = appearance.value.colors[editingColorTheme.value];
  if (!bucket) {
    const fresh = { ...EMPTY_EDITOR_COLOR_PALETTE };
    appearance.value.colors[editingColorTheme.value] = fresh;
    return fresh;
  }
  return bucket as EditorColorPalette;
});

const defaultColorPreview = computed<EditorColorPalette>(() =>
  editingColorTheme.value === "dark" ? DEFAULT_DARK_COLOR_PREVIEW : DEFAULT_LIGHT_COLOR_PREVIEW
);

const hasCustomColorsInActiveTheme = computed(() =>
  COLOR_FIELDS.value.some((f) => Boolean(activeColorPalette.value[f.key]))
);

function parseCssColor(raw: string | undefined, fallbackHex: string): { hex: string; alpha: number } {
  const s = (raw || "").trim();
  if (s.toLowerCase() === "transparent") {
    return { hex: fallbackHex, alpha: 0 };
  }
  if (/^#[0-9a-fA-F]{6}$/.test(s)) {
    return { hex: s.toLowerCase(), alpha: 1 };
  }
  if (/^#[0-9a-fA-F]{8}$/.test(s)) {
    const a = parseInt(s.slice(7, 9), 16) / 255;
    return { hex: s.slice(0, 7).toLowerCase(), alpha: Math.round(a * 100) / 100 };
  }
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    const hex = `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toLowerCase();
    return { hex, alpha: 1 };
  }
  const rgbaMatch = s.match(
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(0|1|0?\.\d+))?\s*\)$/i
  );
  if (rgbaMatch) {
    const toHex = (n: string) =>
      Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, "0");
    const hex = `#${toHex(rgbaMatch[1])}${toHex(rgbaMatch[2])}${toHex(rgbaMatch[3])}`;
    const alpha = rgbaMatch[4] !== undefined ? Math.max(0, Math.min(1, Number(rgbaMatch[4]))) : 1;
    return { hex, alpha: Math.round(alpha * 100) / 100 };
  }
  return { hex: fallbackHex, alpha: 1 };
}

function formatCssColor(hex: string, alpha: number): string {
  const cleanHex = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.toLowerCase() : "#000000";
  const a = Math.max(0, Math.min(1, Math.round(alpha * 100) / 100));
  if (a <= 0) return "transparent";
  if (a >= 1) return cleanHex;
  const r = parseInt(cleanHex.slice(1, 3), 16);
  const g = parseInt(cleanHex.slice(3, 5), 16);
  const b = parseInt(cleanHex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function getColorPickerHex(key: ColorFieldKey): string {
  return parseCssColor(activeColorPalette.value[key], defaultColorPreview.value[key]).hex;
}

function getColorAlphaPercent(key: ColorFieldKey): number {
  return Math.round(
    parseCssColor(activeColorPalette.value[key], defaultColorPreview.value[key]).alpha * 100
  );
}

function setColorFieldHex(key: ColorFieldKey, hex: string) {
  const { alpha } = parseCssColor(activeColorPalette.value[key], defaultColorPreview.value[key]);
  activeColorPalette.value[key] = formatCssColor(hex, alpha <= 0 ? 1 : alpha);
}

function setColorFieldTransparent(key: ColorFieldKey) {
  activeColorPalette.value[key] = "transparent";
}

function setColorFieldAlpha(key: ColorFieldKey, alphaPercent: number) {
  const { hex } = parseCssColor(activeColorPalette.value[key], defaultColorPreview.value[key]);
  activeColorPalette.value[key] = formatCssColor(hex, alphaPercent / 100);
}

function setColorFieldText(key: ColorFieldKey, raw: string) {
  activeColorPalette.value[key] = raw.trim();
}

function resetColorField(key: ColorFieldKey) {
  activeColorPalette.value[key] = "";
}

function resetActiveThemeColors() {
  for (const field of COLOR_FIELDS.value) {
    activeColorPalette.value[field.key] = "";
  }
  emit(
    "status",
    t('reset_editor_colors_save_settings_to_keep', t(editingColorTheme.value))
  );
}

const hasCustomSizes = computed(() =>
  SIZE_FIELDS.value.some((f) => Number(appearance.value[f.key] ?? f.defaultVal) !== f.defaultVal)
);

function resetEditorSizes() {
  for (const field of SIZE_FIELDS.value) {
    appearance.value[field.key] = field.defaultVal;
  }
  emit("status", t('reset_editor_sizes_and_spacing_save_settings'));
}

const transProvider = ref<PublicConfig["translation"]["provider"]>("bing");
const autoTranslateOnExit = ref(true);
const thirdPartyUrl = ref("");
const transApiKey = ref("");

const llmBaseUrl = ref("");
const llmApiKey = ref("");
const llmModel = ref("");
const llmVisionModel = ref("");
const availableModels = ref<string[]>([]);
const fetchingModels = ref(false);
const fetchModelsHint = ref(t('fetch_list_from_base_url'));

const activeSysMode = ref<LLMPresetId>("local_rewrite");
const defaultSysPrompts = ref<Record<LLMPresetId, string>>({
  local_rewrite: "",
  image_reverse_infer: "",
});
const draftSysPrompts = ref<Record<LLMPresetId, string>>({
  local_rewrite: "",
  image_reverse_infer: "",
});

const draftCustomPresets = ref<CustomLLMPreset[]>([]);
const editingPresetId = ref<string | null>(null);
const presetName = ref("");
const presetMode = ref<LLMPresetId>("local_rewrite");
const presetSysPrompt = ref("");
const presetInstruction = ref("");

function normalizePalette(raw?: Partial<EditorColorPalette>): EditorColorPalette {
  return {
    editor_bg: raw?.editor_bg ?? "",
    text_color: raw?.text_color ?? "",
    translation_text: raw?.translation_text ?? "",
    gutter_text: raw?.gutter_text ?? "",
    active_gutter_text: raw?.active_gutter_text ?? "",
    active_line_border: raw?.active_line_border ?? "",
    selection_bg: raw?.selection_bg ?? "",
    accent_color: raw?.accent_color ?? "",
    active_inline_border: raw?.active_inline_border ?? "",
    active_inline_bg: raw?.active_inline_bg ?? "",
  };
}

function syncFromConfig(cfg: PublicConfig) {
  syncingFromConfig = true;
  dictUrl.value = cfg.dict_url;
  replaceUnderscore.value = cfg.replace_underscore_with_space;
  autoSpaceAfterComma.value = cfg.auto_space_after_comma ?? true;
  embedBase64.value = cfg.embed_base64_in_workflow;
  favRecentUsedCount.value = Math.max(0, Number(cfg.favorites?.recent_used_count ?? 1) || 0);
  favRecentAddedCount.value = Math.max(0, Number(cfg.favorites?.recent_added_count ?? 1) || 0);
  appearance.value = {
    highlight_active_line:
      cfg.editor_appearance?.highlight_active_line ??
      DEFAULT_EDITOR_APPEARANCE.highlight_active_line,
    highlight_active_line_gutter:
      cfg.editor_appearance?.highlight_active_line_gutter ??
      DEFAULT_EDITOR_APPEARANCE.highlight_active_line_gutter,
    show_line_numbers:
      cfg.editor_appearance?.show_line_numbers ?? DEFAULT_EDITOR_APPEARANCE.show_line_numbers,
    word_wrap: cfg.editor_appearance?.word_wrap ?? DEFAULT_EDITOR_APPEARANCE.word_wrap,
    bracket_matching:
      cfg.editor_appearance?.bracket_matching ?? DEFAULT_EDITOR_APPEARANCE.bracket_matching,
    highlight_selection_matches:
      cfg.editor_appearance?.highlight_selection_matches ??
      DEFAULT_EDITOR_APPEARANCE.highlight_selection_matches,
    vscode_chrome_style:
      cfg.editor_appearance?.vscode_chrome_style ?? DEFAULT_EDITOR_APPEARANCE.vscode_chrome_style,
    active_inline_border_style:
      cfg.editor_appearance?.active_inline_border_style ??
      DEFAULT_EDITOR_APPEARANCE.active_inline_border_style,
    active_inline_height_mode:
      cfg.editor_appearance?.active_inline_height_mode ??
      DEFAULT_EDITOR_APPEARANCE.active_inline_height_mode,
    active_inline_padding_x:
      cfg.editor_appearance?.active_inline_padding_x ??
      DEFAULT_EDITOR_APPEARANCE.active_inline_padding_x,
    editor_font_size:
      cfg.editor_appearance?.editor_font_size ?? DEFAULT_EDITOR_APPEARANCE.editor_font_size,
    editor_line_height:
      cfg.editor_appearance?.editor_line_height ?? DEFAULT_EDITOR_APPEARANCE.editor_line_height,
    gutter_font_size:
      cfg.editor_appearance?.gutter_font_size ?? DEFAULT_EDITOR_APPEARANCE.gutter_font_size,
    trans_tag_font_size:
      cfg.editor_appearance?.trans_tag_font_size ?? DEFAULT_EDITOR_APPEARANCE.trans_tag_font_size,
    trans_sentence_font_size:
      cfg.editor_appearance?.trans_sentence_font_size ??
      DEFAULT_EDITOR_APPEARANCE.trans_sentence_font_size,
    editor_padding_top:
      cfg.editor_appearance?.editor_padding_top ?? DEFAULT_EDITOR_APPEARANCE.editor_padding_top,
    editor_padding_right:
      cfg.editor_appearance?.editor_padding_right ??
      DEFAULT_EDITOR_APPEARANCE.editor_padding_right,
    editor_padding_left:
      cfg.editor_appearance?.editor_padding_left ?? DEFAULT_EDITOR_APPEARANCE.editor_padding_left,
    gutter_gap: cfg.editor_appearance?.gutter_gap ?? DEFAULT_EDITOR_APPEARANCE.gutter_gap,
    trans_bottom_gap:
      cfg.editor_appearance?.trans_bottom_gap ?? DEFAULT_EDITOR_APPEARANCE.trans_bottom_gap,
    colors: {
      light: normalizePalette(cfg.editor_appearance?.colors?.light),
      dark: normalizePalette(cfg.editor_appearance?.colors?.dark),
    },
  };

  transProvider.value = cfg.translation.provider;
  autoTranslateOnExit.value = cfg.translation.auto_translate_on_exit;
  thirdPartyUrl.value = cfg.translation.third_party_url || "";

  llmBaseUrl.value = cfg.llm.base_url;
  llmModel.value = cfg.llm.model;
  llmVisionModel.value = cfg.llm.vision_model;
  if (availableModels.value.length === 0 && cfg.llm.model) {
    availableModels.value = [cfg.llm.model];
  }

  defaultSysPrompts.value = {
    local_rewrite: cfg.llm.default_system_prompts?.local_rewrite || "",
    image_reverse_infer: cfg.llm.default_system_prompts?.image_reverse_infer || "",
  };
  draftSysPrompts.value = {
    local_rewrite:
      cfg.llm.system_prompts?.local_rewrite || defaultSysPrompts.value.local_rewrite,
    image_reverse_infer:
      cfg.llm.system_prompts?.image_reverse_infer || defaultSysPrompts.value.image_reverse_infer,
  };
  draftCustomPresets.value = (cfg.llm.custom_presets ?? []).map((p) => ({
    ...p,
    preset_id: normalizeMode(p.preset_id),
  }));
  syncingFromConfig = false;
}

watch(
  () => props.config,
  (cfg) => syncFromConfig(cfg),
  { immediate: true, deep: true }
);

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      syncFromConfig(props.config);
      editingColorTheme.value = props.isDark ? "dark" : "light";
    }
  }
);

watch(
  () => props.isDark,
  (dark) => {
    editingColorTheme.value = dark ? "dark" : "light";
  }
);

watch(
  appearance,
  (val) => {
    if (!props.open || syncingFromConfig) return;
    emit("preview-appearance", {
      ...val,
      colors: {
        light: { ...normalizePalette(val.colors?.light) },
        dark: { ...normalizePalette(val.colors?.dark) },
      },
    });
  },
  { deep: true }
);

async function onSyncDict() {
  emit("status", t('downloading_and_indexing_the_dictionary'));
  try {
    const res = await props.api.syncDictionary(dictUrl.value.trim());
    await emit("dict-synced");
    emit("status", t('synced_dictionary_entries', res.entry_count.toLocaleString()));
  } catch (err: unknown) {
    emit("status", err instanceof Error ? t('dictionary_sync_failed', err.message) : t('dictionary_sync_failed_204'));
  }
}

async function onFetchModels() {
  fetchingModels.value = true;
  fetchModelsHint.value = t('fetching');
  try {
    const models = await props.api.fetchLlmModels(
      llmBaseUrl.value.trim(),
      llmApiKey.value.trim() || undefined
    );
    availableModels.value = models;
    fetchModelsHint.value = t('fetched_models', models.length);
    emit("status", t('fetched_available_models', models.length));
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : t('could_not_fetch_models');
    fetchModelsHint.value = t('fetch_failed');
    emit("status", t('could_not_fetch_models_210', msg));
  } finally {
    fetchingModels.value = false;
  }
}

function onResetSysPrompt() {
  draftSysPrompts.value[activeSysMode.value] = defaultSysPrompts.value[activeSysMode.value] || "";
  emit("status", t('restored_default_system_prompt_for_save_settings', MODE_LABELS.value[activeSysMode.value]));
}

function resetPresetForm() {
  editingPresetId.value = null;
  presetName.value = "";
  presetMode.value = "local_rewrite";
  presetSysPrompt.value = "";
  presetInstruction.value = "";
}

function onEditPreset(p: CustomLLMPreset) {
  editingPresetId.value = p.id;
  presetName.value = p.name;
  presetMode.value = p.preset_id;
  presetSysPrompt.value = p.system_prompt;
  presetInstruction.value = p.instruction;
}

async function persistCustomPresets(statusMsg: string) {
  try {
    const updated = await props.api.updateConfig({
      llm: { custom_presets: draftCustomPresets.value },
    });
    emit("config-updated", updated);
    emit("status", statusMsg);
  } catch (err: unknown) {
    emit("status", err instanceof Error ? t('could_not_save_preset', err.message) : t('could_not_save_preset_213'));
  }
}

function onDeletePreset(p: CustomLLMPreset) {
  draftCustomPresets.value = draftCustomPresets.value.filter((item) => item.id !== p.id);
  if (editingPresetId.value === p.id) {
    resetPresetForm();
  }
  void persistCustomPresets(t('deleted_preset', p.name));
}

function onSaveCustomPreset() {
  const name = presetName.value.trim();
  if (!name) {
    emit("status", t('enter_a_preset_name'));
    return;
  }
  const mode = presetMode.value;
  const sysPrompt = presetSysPrompt.value.trim();
  const instr = presetInstruction.value.trim();

  if (editingPresetId.value) {
    draftCustomPresets.value = draftCustomPresets.value.map((item) =>
      item.id === editingPresetId.value
        ? { ...item, name, preset_id: mode, system_prompt: sysPrompt, instruction: instr }
        : item
    );
    resetPresetForm();
    void persistCustomPresets(t('updated_preset', name));
  } else {
    const newPreset: CustomLLMPreset = {
      id: `preset_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      preset_id: mode,
      system_prompt: sysPrompt,
      instruction: instr,
    };
    draftCustomPresets.value = [...draftCustomPresets.value, newPreset];
    resetPresetForm();
    void persistCustomPresets(t('added_preset', name));
  }
}

async function onSaveAll() {
  try {
    const patch: Record<string, unknown> = {
      dict_url: dictUrl.value.trim(),
      replace_underscore_with_space: replaceUnderscore.value,
      auto_space_after_comma: autoSpaceAfterComma.value,
      embed_base64_in_workflow: embedBase64.value,
      favorites: {
        recent_used_count: Math.max(0, Math.floor(Number(favRecentUsedCount.value) || 0)),
        recent_added_count: Math.max(0, Math.floor(Number(favRecentAddedCount.value) || 0)),
      },
      editor_appearance: {
        ...appearance.value,
        colors: {
          light: normalizePalette(appearance.value.colors?.light),
          dark: normalizePalette(appearance.value.colors?.dark),
        },
      },
      translation: {
        provider: transProvider.value,
        auto_translate_on_exit: autoTranslateOnExit.value,
        third_party_url: thirdPartyUrl.value.trim(),
      },
      llm: {
        base_url: llmBaseUrl.value.trim(),
        model: llmModel.value.trim(),
        vision_model: llmVisionModel.value.trim(),
        system_prompts: { ...draftSysPrompts.value },
        custom_presets: draftCustomPresets.value,
      },
    };
    const secretsPatch: Record<string, string> = {};
    if (llmApiKey.value.trim()) {
      secretsPatch.llm_api_key = llmApiKey.value.trim();
    }
    if (transApiKey.value.trim()) {
      secretsPatch.translation_api_key = transApiKey.value.trim();
    }
    if (Object.keys(secretsPatch).length > 0) {
      patch.secrets = secretsPatch;
    }
    const updated = await props.api.updateConfig(patch);
    emit("config-updated", updated);
    llmApiKey.value = "";
    transApiKey.value = "";
    emit("status", t('settings_saved'));
    emit("update:open", false);
  } catch (err: unknown) {
    emit("status", err instanceof Error ? t('could_not_save', err.message) : t('could_not_save_220'));
  }
}
</script>

<template>
  <section
    v-if="open"
    class="absolute top-0 right-0 bottom-0 w-[390px] max-w-[92%] bg-background border-l border-border shadow-2xl z-30 flex flex-col p-4 gap-3"
  >
    <!-- Header -->
    <div class="flex items-center justify-between shrink-0">
      <span class="text-sm font-semibold text-foreground">{{ t('plugin_settings') }}</span>
      <Button variant="ghost" size="icon-sm" :title="t('close_settings')" @click="emit('update:open', false)">
        <X />
      </Button>
    </div>

    <!-- 5-Tab shadcn Tabs -->
    <Tabs
      :model-value="activeTab"
      class="flex-1 min-h-0 flex flex-col gap-3"
      @update:model-value="emit('update:activeTab', String($event))"
    >
      <TabsList class="grid grid-cols-5 w-full shrink-0">
        <TabsTrigger value="general">{{ t('general') }}</TabsTrigger>
        <TabsTrigger value="appearance">{{ t('appearance') }}</TabsTrigger>
        <TabsTrigger value="translation">{{ t('translation') }}</TabsTrigger>
        <TabsTrigger value="llm">{{ t('models') }}</TabsTrigger>
        <TabsTrigger value="presets">{{ t('presets') }}</TabsTrigger>
      </TabsList>

      <div class="flex-1 min-h-0 overflow-y-auto pr-0.5">
        <!-- Tab 1: General & Dict -->
        <TabsContent value="general" class="flex flex-col gap-3">
          <div class="flex flex-col gap-1.5">
            <div class="flex items-center justify-between gap-2">
              <label class="text-xs font-medium text-muted-foreground">
                {{ t('ffdkj_danbooru_dictionary_url_tag_sqlite_or') }}
              </label>
              <Badge variant="secondary" class="shrink-0 font-normal">
                {{ t('dictionary') }} {{ dictCount.toLocaleString() }} {{ t('entries') }}
              </Badge>
            </div>
            <Input v-model="dictUrl" />
          </div>

          <Button variant="default" class="w-full" @click="onSyncDict">
            {{ t('download_and_update_the_local_dictionary') }}
          </Button>

          <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
            <input v-model="replaceUnderscore" type="checkbox" class="accent-primary cursor-pointer" />
            <span>{{ t('replace_underscores_with_spaces_when_inserting_suggestions') }}</span>
          </label>

          <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
            <input v-model="autoSpaceAfterComma" type="checkbox" class="accent-primary cursor-pointer" />
            <span>{{ t('add_a_space_after_a_lone_comma') }}</span>
          </label>

          <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
            <input v-model="embedBase64" type="checkbox" class="accent-primary cursor-pointer" />
            <span>{{ t('save_a_compressed_base64_thumbnail_in_workflow') }}</span>
          </label>

          <div class="pt-2 mt-1 border-t border-border flex flex-col gap-2">
            <span class="text-xs font-medium text-muted-foreground">
              {{ t('default_favorites_order') }}
            </span>
            <div class="grid grid-cols-2 gap-2.5">
              <div class="flex flex-col gap-1">
                <label class="text-[11px] text-muted-foreground">{{ t('pin_recently_used_favorites_n') }}</label>
                <Input
                  v-model.number="favRecentUsedCount"
                  type="number"
                  min="0"
                  max="20"
                  class="h-8 text-xs font-mono"
                />
              </div>
              <div class="flex flex-col gap-1">
                <label class="text-[11px] text-muted-foreground">{{ t('pin_recently_added_favorites_m') }}</label>
                <Input
                  v-model.number="favRecentAddedCount"
                  type="number"
                  min="0"
                  max="20"
                  class="h-8 text-xs font-mono"
                />
              </div>
            </div>
          </div>
        </TabsContent>

        <!-- Tab 2: Appearance & Colors -->
        <TabsContent value="appearance" class="flex flex-col gap-3">
          <div class="flex flex-col gap-2.5">
            <span class="text-xs font-medium text-muted-foreground">
              {{ t('editor_appearance_vs_code_style') }}
            </span>

            <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
              <input
                v-model="appearance.highlight_active_line"
                type="checkbox"
                class="accent-primary cursor-pointer"
              />
              <span>{{ t('show_subtle_borders_above_and_below_the') }}</span>
            </label>

            <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
              <input
                v-model="appearance.highlight_active_line_gutter"
                type="checkbox"
                class="accent-primary cursor-pointer"
              />
              <span>{{ t('highlight_the_active_line_number') }}</span>
            </label>

            <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
              <input
                v-model="appearance.show_line_numbers"
                type="checkbox"
                class="accent-primary cursor-pointer"
              />
              <span>{{ t('show_line_numbers') }}</span>
            </label>

            <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
              <input
                v-model="appearance.word_wrap"
                type="checkbox"
                class="accent-primary cursor-pointer"
              />
              <span>{{ t('wrap_long_lines') }}</span>
            </label>

            <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
              <input
                v-model="appearance.bracket_matching"
                type="checkbox"
                class="accent-primary cursor-pointer"
              />
              <span>{{ t('highlight_matching_brackets') }}</span>
            </label>

            <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
              <input
                v-model="appearance.highlight_selection_matches"
                type="checkbox"
                class="accent-primary cursor-pointer"
              />
              <span>{{ t('highlight_other_occurrences_of_the_selected_text') }}</span>
            </label>

            <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
              <input
                v-model="appearance.vscode_chrome_style"
                type="checkbox"
                class="accent-primary cursor-pointer"
              />
              <span>{{ t('vs_code_style_scrollbar_selection_and_caret') }}</span>
            </label>

            <div class="flex items-center justify-between gap-2 pt-1">
              <span class="text-xs text-foreground">{{ t('editing_range_border_style') }}</span>
              <div class="inline-flex items-center rounded-md border border-border bg-muted p-0.5 text-[11px]">
                <button
                  v-for="opt in ACTIVE_INLINE_BORDER_OPTIONS"
                  :key="opt.value"
                  type="button"
                  :class="[
                    'px-2 py-0.5 rounded-sm transition-colors cursor-pointer',
                    (appearance.active_inline_border_style || 'dashed') === opt.value
                      ? 'bg-background text-foreground shadow-xs font-medium'
                      : 'text-muted-foreground hover:text-foreground',
                  ]"
                  @click="appearance.active_inline_border_style = opt.value"
                >
                  {{ opt.label }}
                </button>
              </div>
            </div>

            <div class="flex items-center justify-between gap-2">
              <span class="text-xs text-foreground">{{ t('editing_range_border_height') }}</span>
              <div class="inline-flex items-center rounded-md border border-border bg-muted p-0.5 text-[11px]">
                <button
                  v-for="opt in ACTIVE_INLINE_HEIGHT_OPTIONS"
                  :key="opt.value"
                  type="button"
                  :class="[
                    'px-2 py-0.5 rounded-sm transition-colors cursor-pointer',
                    (appearance.active_inline_height_mode || 'fit_text') === opt.value
                      ? 'bg-background text-foreground shadow-xs font-medium'
                      : 'text-muted-foreground hover:text-foreground',
                  ]"
                  @click="appearance.active_inline_height_mode = opt.value"
                >
                  {{ opt.label }}
                </button>
              </div>
            </div>
          </div>

          <div class="pt-3 mt-0.5 border-t border-border flex flex-col gap-2.5">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-medium text-muted-foreground">
                {{ t('text_size_and_spacing_live_preview') }}
              </span>
              <Button
                variant="ghost"
                size="sm"
                class="h-6 px-2 text-[11px]"
                :disabled="!hasCustomSizes"
                @click="resetEditorSizes"
              >
                <RotateCcw class="size-3" />
                <span>{{ t('reset_defaults') }}</span>
              </Button>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <div
                v-for="field in SIZE_FIELDS"
                :key="field.key"
                class="flex flex-col gap-1"
              >
                <label class="text-[11px] text-muted-foreground flex items-center justify-between">
                  <span>{{ field.label }}</span>
                  <span class="text-[10px] opacity-70">{{ field.unit }}</span>
                </label>
                <Input
                  v-model.number="appearance[field.key]"
                  type="number"
                  :min="field.min"
                  :max="field.max"
                  :step="field.step"
                  class="h-7 text-xs font-mono"
                />
              </div>
            </div>
          </div>

          <div class="pt-3 mt-0.5 border-t border-border flex flex-col gap-2.5">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-medium text-muted-foreground">
                {{ t('editor_colors') }}
              </span>
              <div class="inline-flex items-center rounded-md border border-border bg-muted p-0.5 text-[11px]">
                <button
                  type="button"
                  :class="[
                    'px-2 py-0.5 rounded-sm transition-colors cursor-pointer',
                    editingColorTheme === 'light'
                      ? 'bg-background text-foreground shadow-xs font-medium'
                      : 'text-muted-foreground hover:text-foreground',
                  ]"
                  @click="editingColorTheme = 'light'"
                >
                  {{ t('light_theme') }}
                </button>
                <button
                  type="button"
                  :class="[
                    'px-2 py-0.5 rounded-sm transition-colors cursor-pointer',
                    editingColorTheme === 'dark'
                      ? 'bg-background text-foreground shadow-xs font-medium'
                      : 'text-muted-foreground hover:text-foreground',
                  ]"
                  @click="editingColorTheme = 'dark'"
                >
                  {{ t('dark_theme') }}
                </button>
              </div>
            </div>

            <p class="text-[11px] text-muted-foreground leading-relaxed m-0">
              <template v-if="(editingColorTheme === 'dark') === Boolean(isDark)">
                {{ t('light_and_dark_colors_are_saved_separately') }}
              </template>
              <template v-else>
                {{ t('editing_theme_colors', t(editingColorTheme)) }}
              </template>
            </p>

            <div class="flex flex-col gap-2">
              <div
                v-for="field in COLOR_FIELDS"
                :key="field.key"
                class="flex flex-col gap-1.5 py-1.5 px-2 rounded-md border border-border/70 bg-muted/25"
              >
                <div class="flex items-center justify-between gap-2">
                  <span class="text-xs text-foreground truncate">{{ field.label }}</span>
                  <div class="flex items-center gap-1.5 shrink-0">
                    <input
                      type="text"
                      :value="activeColorPalette[field.key]"
                      :placeholder="t('default')"
                      class="w-[138px] h-6 px-1.5 rounded border border-input bg-background text-[11px] font-mono text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      @input="setColorFieldText(field.key, ($event.target as HTMLInputElement).value)"
                    />
                    <label
                      class="relative inline-flex items-center justify-center w-6 h-6 rounded border border-border overflow-hidden cursor-pointer shadow-xs shrink-0"
                      :title="t('select', field.label)"
                      :style="{
                        backgroundColor:
                          activeColorPalette[field.key] || defaultColorPreview[field.key],
                      }"
                    >
                      <input
                        type="color"
                        class="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
                        :value="getColorPickerHex(field.key)"
                        @input="setColorFieldHex(field.key, ($event.target as HTMLInputElement).value)"
                      />
                    </label>
                    <Button
                      variant="ghost"
                      size="sm"
                      class="h-6 px-1.5 text-[10px]"
                      :class="
                        activeColorPalette[field.key]?.toLowerCase() === 'transparent'
                          ? 'bg-accent text-accent-foreground font-medium'
                          : 'text-muted-foreground'
                      "
                      :title="t('set_transparent')"
                      @click="setColorFieldTransparent(field.key)"
                    >
                      {{ t('transparent') }}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      class="h-6 w-6"
                      :disabled="!activeColorPalette[field.key]"
                      :title="t('reset_defaults')"
                      @click="resetColorField(field.key)"
                    >
                      <RotateCcw class="size-3" />
                    </Button>
                  </div>
                </div>
                <div class="flex items-center gap-2">
                  <span class="text-[10px] text-muted-foreground shrink-0">{{ t('opacity') }}</span>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    :value="getColorAlphaPercent(field.key)"
                    class="flex-1 h-1.5 accent-primary cursor-pointer"
                    @input="setColorFieldAlpha(field.key, Number(($event.target as HTMLInputElement).value))"
                  />
                  <span class="text-[10px] font-mono tabular-nums text-muted-foreground w-7 text-right shrink-0">
                    {{ getColorAlphaPercent(field.key) }}%
                  </span>
                </div>
              </div>
            </div>

            <Button
              variant="outline"
              size="sm"
              class="w-full"
              :disabled="!hasCustomColorsInActiveTheme"
              @click="resetActiveThemeColors"
            >
              <RotateCcw class="size-3.5" />
              <span>{{ t('restore') }}{{ editingColorTheme === "dark" ? t('dark') : t('light') }}{{ t('theme_default_color') }}</span>
            </Button>
          </div>
        </TabsContent>

        <!-- Tab 2: Translation -->
        <TabsContent value="translation" class="flex flex-col gap-3">
          <div class="flex flex-col gap-1.5">
            <label class="text-xs font-medium text-muted-foreground">
              {{ t('translation_provider_for_unknown_tags_and_sentences') }}
            </label>
            <select
              v-model="transProvider"
              class="flex h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <option value="bing">{{ t('bing_translator_default_no_setup') }}</option>
              <option value="alibaba">{{ t('alibaba_translate_no_setup') }}</option>
              <option value="youdao">{{ t('youdao_translate_no_setup') }}</option>
              <option value="llm">{{ t('llm_translation_configure_in_models') }}</option>
              <option value="third_party">{{ t('custom_translation_api') }}</option>
            </select>
          </div>

          <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
            <input v-model="autoTranslateOnExit" type="checkbox" class="accent-primary cursor-pointer" />
            <span>{{ t('translate_unknown_tags_and_sentences_when_leaving') }}</span>
          </label>

          <div class="flex flex-col gap-1.5">
            <label class="text-xs font-medium text-muted-foreground">
              {{ t('custom_translation_api_url_used_only_with') }}
            </label>
            <Input v-model="thirdPartyUrl" placeholder="https://example.com/translate" />
          </div>

          <div class="flex flex-col gap-1.5">
            <label class="text-xs font-medium text-muted-foreground">
              {{ t('custom_translation_api_key',
                config.secrets_status?.translation_api_key_set
                  ? t('configured') + config.secrets_status.translation_api_key_masked
                  : t('not_configured')
              ) }}
            </label>
            <Input v-model="transApiKey" type="password" :placeholder="t('leave_blank_to_keep_the_current_key')" />
          </div>
        </TabsContent>

        <!-- Tab 3: LLM Models -->
        <TabsContent value="llm" class="flex flex-col gap-3">
          <div class="flex flex-col gap-1.5">
            <label class="text-xs font-medium text-muted-foreground">
              {{ t('llm_base_url_openai_compatible') }}
            </label>
            <Input v-model="llmBaseUrl" />
          </div>

          <div class="flex flex-col gap-1.5">
            <label class="text-xs font-medium text-muted-foreground">
              {{ t('llm_api_key',
                config.secrets_status?.llm_api_key_set
                  ? t('configured') + config.secrets_status.llm_api_key_masked
                  : t('not_configured')
              ) }}
            </label>
            <Input v-model="llmApiKey" type="password" :placeholder="t('leave_blank_to_keep_the_current_key')" />
          </div>

          <div class="flex items-center gap-2">
            <Button variant="outline" size="sm" :disabled="fetchingModels" @click="onFetchModels">
              <RefreshCw :class="fetchingModels && 'animate-spin'" />
              <span>{{ t('fetch_available_models') }}</span>
            </Button>
            <span class="text-[11.5px] text-muted-foreground truncate">{{ fetchModelsHint }}</span>
          </div>

          <div class="flex flex-col gap-1.5">
            <label class="text-xs font-medium text-muted-foreground">
              {{ t('text_model_type_or_pick_a_model') }}
            </label>
            <div class="flex items-center gap-1.5">
              <Input v-model="llmModel" class="flex-1" :placeholder="t('e_g_gpt_4o_mini_deepseek_chat')" />
              <select
                class="h-8 w-[88px] shrink-0 rounded-md border border-input bg-background px-1.5 text-xs text-foreground shadow-xs outline-none"
                :title="t('choose_from_the_fetched_models')"
                @change="
                  const v = ($event.target as HTMLSelectElement).value;
                  if (v) llmModel = v;
                "
              >
                <option value="">{{ availableModels.length > 0 ? t('choose') : t('no_models') }}</option>
                <option v-for="m in availableModels" :key="m" :value="m" :selected="m === llmModel">
                  {{ m }}
                </option>
              </select>
            </div>
          </div>

          <div class="flex flex-col gap-1.5">
            <label class="text-xs font-medium text-muted-foreground">
              {{ t('vision_model_leave_blank_to_use_the') }}
            </label>
            <div class="flex items-center gap-1.5">
              <Input v-model="llmVisionModel" class="flex-1" :placeholder="t('e_g_gpt_4o_qwen_vl_max')" />
              <select
                class="h-8 w-[88px] shrink-0 rounded-md border border-input bg-background px-1.5 text-xs text-foreground shadow-xs outline-none"
                :title="t('choose_from_the_fetched_models')"
                @change="
                  const v = ($event.target as HTMLSelectElement).value;
                  if (v) llmVisionModel = v;
                "
              >
                <option value="">{{ availableModels.length > 0 ? t('choose') : t('no_models') }}</option>
                <option v-for="m in availableModels" :key="m" :value="m" :selected="m === llmVisionModel">
                  {{ m }}
                </option>
              </select>
            </div>
          </div>
        </TabsContent>

        <!-- Tab 4: System Prompts & Custom Presets -->
        <TabsContent value="presets" class="flex flex-col gap-3">
          <!-- Built-in 4 System Prompts -->
          <div class="flex flex-col gap-2 pb-3 border-b border-border">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-medium text-muted-foreground">{{ t('built_in_system_prompts') }}</span>
              <Button variant="outline" size="xs" @click="onResetSysPrompt">{{ t('restore_default_prompt') }}</Button>
            </div>

            <div class="grid grid-cols-2 gap-1 rounded-md bg-muted p-0.5">
              <button
                v-for="m in MODE_KEYS"
                :key="m"
                type="button"
                :class="[
                  'h-6 rounded-sm text-[11.5px] transition-all cursor-pointer border-0',
                  activeSysMode === m
                    ? 'bg-background text-foreground font-medium shadow-xs'
                    : 'bg-transparent text-muted-foreground hover:text-foreground',
                ]"
                @click="activeSysMode = m"
              >
                {{ MODE_LABELS[m] }}
              </button>
            </div>

            <Textarea
              v-model="draftSysPrompts[activeSysMode]"
              :rows="4"
              class="font-mono text-[11.5px] leading-relaxed"
              :placeholder="t('enter_a_system_prompt_for_this_action')"
            />
          </div>

          <!-- Custom Presets Manager -->
          <div class="flex flex-col gap-2">
            <span class="text-xs font-medium text-muted-foreground">{{ t('manage_custom_presets') }}</span>

            <div class="flex flex-col gap-1.5 max-h-[140px] overflow-y-auto">
              <div
                v-if="draftCustomPresets.length === 0"
                class="text-xs text-muted-foreground text-center py-2.5 border border-dashed border-border rounded-md"
              >
                {{ t('no_custom_presets_create_one_below') }}
              </div>
              <div
                v-for="p in draftCustomPresets"
                :key="p.id"
                class="flex items-center gap-1.5 px-2 py-1.5 rounded-md border border-border bg-muted/40 text-xs"
              >
                <Badge variant="secondary">{{ MODE_LABELS[p.preset_id] || t('edit') }}</Badge>
                <span class="flex-1 truncate text-foreground">{{ p.name }}</span>
                <Button variant="outline" size="xs" @click="onEditPreset(p)">{{ t('edit_details') }}</Button>
                <Button variant="ghost" size="xs" class="text-destructive hover:text-destructive" @click="onDeletePreset(p)">
                  {{ t('delete') }}
                </Button>
              </div>
            </div>

            <div class="flex flex-col gap-2 p-2.5 rounded-md border border-border bg-muted/30">
              <div class="flex items-center gap-1.5">
                <Input
                  v-model="presetName"
                  class="flex-1"
                  :placeholder="t('preset_name_e_g_anime_prompt_refinement')"
                />
                <select
                  v-model="presetMode"
                  class="h-8 w-[84px] shrink-0 rounded-md border border-input bg-background px-1.5 text-xs text-foreground shadow-xs outline-none"
                >
                  <option v-for="m in MODE_KEYS" :key="m" :value="m">{{ MODE_LABELS[m] }}</option>
                </select>
              </div>

              <Textarea
                v-model="presetSysPrompt"
                :rows="3"
                class="font-mono text-[11.5px]"
                :placeholder="t('custom_system_prompt_optional_uses_the_corresponding')"
              />

              <Input
                v-model="presetInstruction"
                :placeholder="t('default_instructions_optional_filled_in_when_loading')"
              />

              <div class="flex items-center justify-end gap-1.5">
                <Button v-if="editingPresetId" variant="outline" size="xs" @click="resetPresetForm">
                  {{ t('cancel_editing') }}
                </Button>
                <Button variant="default" size="xs" @click="onSaveCustomPreset">
                  {{ editingPresetId ? t('update_preset') : t('add_preset') }}
                </Button>
              </div>
            </div>
          </div>
        </TabsContent>
      </div>
    </Tabs>

    <!-- Footer Save Button -->
    <Button variant="default" class="w-full shrink-0" @click="onSaveAll">
      {{ t('save_settings') }}
    </Button>
  </section>
</template>
