<script setup lang="ts">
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

const MODE_LABELS: Record<LLMPresetId, string> = {
  local_rewrite: "修改",
  image_reverse_infer: "反推",
};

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

const COLOR_FIELDS: Array<{ key: ColorFieldKey; label: string }> = [
  { key: "editor_bg", label: "编辑器背景色" },
  { key: "text_color", label: "原文文字色" },
  { key: "translation_text", label: "翻译文字色" },
  { key: "gutter_text", label: "行号文字色" },
  { key: "active_gutter_text", label: "当前行号高亮色" },
  { key: "active_line_border", label: "当前行边框色" },
  { key: "selection_bg", label: "选区背景色" },
  { key: "accent_color", label: "高亮与光标色" },
];

// Draft fields synced from props.config
const dictUrl = ref("");
const replaceUnderscore = ref(true);
const autoSpaceAfterComma = ref(true);
const embedBase64 = ref(false);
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
  COLOR_FIELDS.some((f) => Boolean(activeColorPalette.value[f.key]))
);

function setColorField(key: ColorFieldKey, value: string) {
  activeColorPalette.value[key] = value;
}

function resetColorField(key: ColorFieldKey) {
  activeColorPalette.value[key] = "";
}

function resetActiveThemeColors() {
  for (const field of COLOR_FIELDS) {
    activeColorPalette.value[field.key] = "";
  }
  emit(
    "status",
    `已重置${editingColorTheme.value === "dark" ? "深色" : "浅色"}主题编辑器颜色为默认（保存设置后生效）`
  );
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
const fetchModelsHint = ref("从 Base URL 拉取列表");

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
  };
}

function syncFromConfig(cfg: PublicConfig) {
  syncingFromConfig = true;
  dictUrl.value = cfg.dict_url;
  replaceUnderscore.value = cfg.replace_underscore_with_space;
  autoSpaceAfterComma.value = cfg.auto_space_after_comma ?? true;
  embedBase64.value = cfg.embed_base64_in_workflow;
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
  emit("status", "正在下载并构建本地词典索引...");
  try {
    const res = await props.api.syncDictionary(dictUrl.value.trim());
    await emit("dict-synced");
    emit("status", `词典同步完成：${res.entry_count.toLocaleString()} 条`);
  } catch (err: unknown) {
    emit("status", err instanceof Error ? `词典同步失败：${err.message}` : "词典同步失败");
  }
}

async function onFetchModels() {
  fetchingModels.value = true;
  fetchModelsHint.value = "正在获取...";
  try {
    const models = await props.api.fetchLlmModels(
      llmBaseUrl.value.trim(),
      llmApiKey.value.trim() || undefined
    );
    availableModels.value = models;
    fetchModelsHint.value = `已获取 ${models.length} 个模型`;
    emit("status", `已获取 ${models.length} 个可用 LLM 模型`);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "获取模型失败";
    fetchModelsHint.value = "获取失败";
    emit("status", `获取模型失败：${msg}`);
  } finally {
    fetchingModels.value = false;
  }
}

function onResetSysPrompt() {
  draftSysPrompts.value[activeSysMode.value] = defaultSysPrompts.value[activeSysMode.value] || "";
  emit("status", `已重置「${MODE_LABELS[activeSysMode.value]}」为默认系统提示词（保存设置后生效）`);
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
    emit("status", err instanceof Error ? `保存预设失败：${err.message}` : "保存预设失败");
  }
}

function onDeletePreset(p: CustomLLMPreset) {
  draftCustomPresets.value = draftCustomPresets.value.filter((item) => item.id !== p.id);
  if (editingPresetId.value === p.id) {
    resetPresetForm();
  }
  void persistCustomPresets(`已删除预设：${p.name}`);
}

function onSaveCustomPreset() {
  const name = presetName.value.trim();
  if (!name) {
    emit("status", "请填写预设名称");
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
    void persistCustomPresets(`已更新预设：${name}`);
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
    void persistCustomPresets(`已新增预设：${name}`);
  }
}

async function onSaveAll() {
  try {
    const patch: Record<string, unknown> = {
      dict_url: dictUrl.value.trim(),
      replace_underscore_with_space: replaceUnderscore.value,
      auto_space_after_comma: autoSpaceAfterComma.value,
      embed_base64_in_workflow: embedBase64.value,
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
    emit("status", "设置已保存");
    emit("update:open", false);
  } catch (err: unknown) {
    emit("status", err instanceof Error ? `保存失败：${err.message}` : "保存失败");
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
      <span class="text-sm font-semibold text-foreground">插件设置</span>
      <Button variant="ghost" size="icon-sm" title="关闭设置" @click="emit('update:open', false)">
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
        <TabsTrigger value="general">常规</TabsTrigger>
        <TabsTrigger value="appearance">外观</TabsTrigger>
        <TabsTrigger value="translation">翻译</TabsTrigger>
        <TabsTrigger value="llm">模型</TabsTrigger>
        <TabsTrigger value="presets">预设</TabsTrigger>
      </TabsList>

      <div class="flex-1 min-h-0 overflow-y-auto pr-0.5">
        <!-- Tab 1: General & Dict -->
        <TabsContent value="general" class="flex flex-col gap-3">
          <div class="flex flex-col gap-1.5">
            <div class="flex items-center justify-between gap-2">
              <label class="text-xs font-medium text-muted-foreground">
                ffdkj Danbooru 词典链接（支持 tag.sqlite / CSV）
              </label>
              <Badge variant="secondary" class="shrink-0 font-normal">
                词典 {{ dictCount.toLocaleString() }} 词
              </Badge>
            </div>
            <Input v-model="dictUrl" />
          </div>

          <Button variant="default" class="w-full" @click="onSyncDict">
            拉取并更新本地词典
          </Button>

          <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
            <input v-model="replaceUnderscore" type="checkbox" class="accent-primary cursor-pointer" />
            <span>自动补全插入时将下划线 _ 转为空格</span>
          </label>

          <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
            <input v-model="autoSpaceAfterComma" type="checkbox" class="accent-primary cursor-pointer" />
            <span>仅输入逗号并失焦时自动补全逗号后空格</span>
          </label>

          <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
            <input v-model="embedBase64" type="checkbox" class="accent-primary cursor-pointer" />
            <span>工作流 JSON 同时保存压缩 base64 缩略图</span>
          </label>
        </TabsContent>

        <!-- Tab 2: Appearance & Colors -->
        <TabsContent value="appearance" class="flex flex-col gap-3">
          <div class="flex flex-col gap-2.5">
            <span class="text-xs font-medium text-muted-foreground">
              编辑器外观（VS Code 风格）
            </span>

            <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
              <input
                v-model="appearance.highlight_active_line"
                type="checkbox"
                class="accent-primary cursor-pointer"
              />
              <span>光标所在行显示轻微上下边框</span>
            </label>

            <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
              <input
                v-model="appearance.highlight_active_line_gutter"
                type="checkbox"
                class="accent-primary cursor-pointer"
              />
              <span>高亮当前行行号</span>
            </label>

            <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
              <input
                v-model="appearance.show_line_numbers"
                type="checkbox"
                class="accent-primary cursor-pointer"
              />
              <span>显示左侧行号</span>
            </label>

            <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
              <input
                v-model="appearance.word_wrap"
                type="checkbox"
                class="accent-primary cursor-pointer"
              />
              <span>启用自动换行</span>
            </label>

            <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
              <input
                v-model="appearance.bracket_matching"
                type="checkbox"
                class="accent-primary cursor-pointer"
              />
              <span>括号配对高亮（() / [] / {}）</span>
            </label>

            <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
              <input
                v-model="appearance.highlight_selection_matches"
                type="checkbox"
                class="accent-primary cursor-pointer"
              />
              <span>选中文本时高亮全文相同词</span>
            </label>

            <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
              <input
                v-model="appearance.vscode_chrome_style"
                type="checkbox"
                class="accent-primary cursor-pointer"
              />
              <span>VS Code 风格滚动条、选区与光标样式</span>
            </label>
          </div>

          <div class="pt-3 mt-0.5 border-t border-border flex flex-col gap-2.5">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-medium text-muted-foreground">
                编辑器颜色配置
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
                  浅色主题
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
                  深色主题
                </button>
              </div>
            </div>

            <p class="text-[11px] text-muted-foreground leading-relaxed m-0">
              <template v-if="(editingColorTheme === 'dark') === Boolean(isDark)">
                浅色与深色主题独立保存；调整颜色时左侧编辑器实时预览。
              </template>
              <template v-else>
                当前正在编辑{{ editingColorTheme === "dark" ? "深色" : "浅色" }}主题颜色，切换弹窗日/夜间模式即可预览效果。
              </template>
            </p>

            <div class="flex flex-col gap-2">
              <div
                v-for="field in COLOR_FIELDS"
                :key="field.key"
                class="flex items-center justify-between gap-2 py-1 px-2 rounded-md border border-border/70 bg-muted/25"
              >
                <span class="text-xs text-foreground truncate">{{ field.label }}</span>
                <div class="flex items-center gap-1.5 shrink-0">
                  <span
                    class="text-[11px] font-mono tabular-nums"
                    :class="activeColorPalette[field.key] ? 'text-foreground' : 'text-muted-foreground'"
                  >
                    {{ activeColorPalette[field.key] ? activeColorPalette[field.key].toUpperCase() : "默认" }}
                  </span>
                  <label
                    class="relative inline-flex items-center justify-center w-6 h-6 rounded border border-border overflow-hidden cursor-pointer shadow-xs"
                    :title="`选择${field.label}`"
                    :style="{
                      backgroundColor:
                        activeColorPalette[field.key] || defaultColorPreview[field.key],
                    }"
                  >
                    <input
                      type="color"
                      class="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
                      :value="activeColorPalette[field.key] || defaultColorPreview[field.key]"
                      @input="setColorField(field.key, ($event.target as HTMLInputElement).value)"
                    />
                  </label>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    class="h-6 w-6"
                    :disabled="!activeColorPalette[field.key]"
                    title="恢复默认"
                    @click="resetColorField(field.key)"
                  >
                    <RotateCcw class="size-3" />
                  </Button>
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
              <span>恢复{{ editingColorTheme === "dark" ? "深色" : "浅色" }}主题默认颜色</span>
            </Button>
          </div>
        </TabsContent>

        <!-- Tab 2: Translation -->
        <TabsContent value="translation" class="flex flex-col gap-3">
          <div class="flex flex-col gap-1.5">
            <label class="text-xs font-medium text-muted-foreground">
              翻译模式（词典未命中词与句子）
            </label>
            <select
              v-model="transProvider"
              class="flex h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <option value="bing">Bing 翻译（免配置 · 默认）</option>
              <option value="alibaba">阿里翻译（免配置）</option>
              <option value="youdao">有道翻译（免配置）</option>
              <option value="llm">LLM 翻译（需配置模型标签页）</option>
              <option value="third_party">自定义第三方翻译 API</option>
            </select>
          </div>

          <label class="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
            <input v-model="autoTranslateOnExit" type="checkbox" class="accent-primary cursor-pointer" />
            <span>退出编辑态时自动调用翻译引擎翻译未知词/句子</span>
          </label>

          <div class="flex flex-col gap-1.5">
            <label class="text-xs font-medium text-muted-foreground">
              自定义第三方翻译 API URL（仅第三方模式使用）
            </label>
            <Input v-model="thirdPartyUrl" placeholder="https://example.com/translate" />
          </div>

          <div class="flex flex-col gap-1.5">
            <label class="text-xs font-medium text-muted-foreground">
              第三方翻译 API Key（{{
                config.secrets_status?.translation_api_key_set
                  ? "已配置 " + config.secrets_status.translation_api_key_masked
                  : "未配置"
              }}）
            </label>
            <Input v-model="transApiKey" type="password" placeholder="留空保持不变，输入新 Key 覆盖" />
          </div>
        </TabsContent>

        <!-- Tab 3: LLM Models -->
        <TabsContent value="llm" class="flex flex-col gap-3">
          <div class="flex flex-col gap-1.5">
            <label class="text-xs font-medium text-muted-foreground">
              LLM Base URL（OpenAI 兼容）
            </label>
            <Input v-model="llmBaseUrl" />
          </div>

          <div class="flex flex-col gap-1.5">
            <label class="text-xs font-medium text-muted-foreground">
              LLM API Key（{{
                config.secrets_status?.llm_api_key_set
                  ? "已配置 " + config.secrets_status.llm_api_key_masked
                  : "未配置"
              }}）
            </label>
            <Input v-model="llmApiKey" type="password" placeholder="留空保持不变，输入新 Key 覆盖" />
          </div>

          <div class="flex items-center gap-2">
            <Button variant="outline" size="sm" :disabled="fetchingModels" @click="onFetchModels">
              <RefreshCw :class="fetchingModels && 'animate-spin'" />
              <span>获取可用模型</span>
            </Button>
            <span class="text-[11.5px] text-muted-foreground truncate">{{ fetchModelsHint }}</span>
          </div>

          <div class="flex flex-col gap-1.5">
            <label class="text-xs font-medium text-muted-foreground">
              LLM 文本模型（可输入或下拉选择）
            </label>
            <div class="flex items-center gap-1.5">
              <Input v-model="llmModel" class="flex-1" placeholder="如 gpt-4o-mini / deepseek-chat" />
              <select
                class="h-8 w-[88px] shrink-0 rounded-md border border-input bg-background px-1.5 text-xs text-foreground shadow-xs outline-none"
                title="从已获取的模型列表中选择"
                @change="
                  const v = ($event.target as HTMLSelectElement).value;
                  if (v) llmModel = v;
                "
              >
                <option value="">{{ availableModels.length > 0 ? "▾ 选择" : "▾ 无列表" }}</option>
                <option v-for="m in availableModels" :key="m" :value="m" :selected="m === llmModel">
                  {{ m }}
                </option>
              </select>
            </div>
          </div>

          <div class="flex flex-col gap-1.5">
            <label class="text-xs font-medium text-muted-foreground">
              LLM 视觉模型（留空复用文本模型）
            </label>
            <div class="flex items-center gap-1.5">
              <Input v-model="llmVisionModel" class="flex-1" placeholder="如 gpt-4o / qwen-vl-max" />
              <select
                class="h-8 w-[88px] shrink-0 rounded-md border border-input bg-background px-1.5 text-xs text-foreground shadow-xs outline-none"
                title="从已获取的模型列表中选择"
                @change="
                  const v = ($event.target as HTMLSelectElement).value;
                  if (v) llmVisionModel = v;
                "
              >
                <option value="">{{ availableModels.length > 0 ? "▾ 选择" : "▾ 无列表" }}</option>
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
              <span class="text-xs font-medium text-muted-foreground">基础功能系统提示词</span>
              <Button variant="outline" size="xs" @click="onResetSysPrompt">重置当前默认</Button>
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
              placeholder="输入该功能的系统提示词..."
            />
          </div>

          <!-- Custom Presets Manager -->
          <div class="flex flex-col gap-2">
            <span class="text-xs font-medium text-muted-foreground">自定义预设管理</span>

            <div class="flex flex-col gap-1.5 max-h-[140px] overflow-y-auto">
              <div
                v-if="draftCustomPresets.length === 0"
                class="text-xs text-muted-foreground text-center py-2.5 border border-dashed border-border rounded-md"
              >
                暂无自定义预设，可在下方创建
              </div>
              <div
                v-for="p in draftCustomPresets"
                :key="p.id"
                class="flex items-center gap-1.5 px-2 py-1.5 rounded-md border border-border bg-muted/40 text-xs"
              >
                <Badge variant="secondary">{{ MODE_LABELS[p.preset_id] || "修改" }}</Badge>
                <span class="flex-1 truncate text-foreground">{{ p.name }}</span>
                <Button variant="outline" size="xs" @click="onEditPreset(p)">编辑</Button>
                <Button variant="ghost" size="xs" class="text-destructive hover:text-destructive" @click="onDeletePreset(p)">
                  删除
                </Button>
              </div>
            </div>

            <div class="flex flex-col gap-2 p-2.5 rounded-md border border-border bg-muted/30">
              <div class="flex items-center gap-1.5">
                <Input
                  v-model="presetName"
                  class="flex-1"
                  placeholder="预设名称（如：二次元精修反推）"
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
                placeholder="自定义系统提示词（可选，留空则沿用上方对应功能的系统提示词）"
              />

              <Input
                v-model="presetInstruction"
                placeholder="默认指令（可选，加载预设时自动填入输入框）"
              />

              <div class="flex items-center justify-end gap-1.5">
                <Button v-if="editingPresetId" variant="outline" size="xs" @click="resetPresetForm">
                  取消编辑
                </Button>
                <Button variant="default" size="xs" @click="onSaveCustomPreset">
                  {{ editingPresetId ? "更新预设" : "新增预设" }}
                </Button>
              </div>
            </div>
          </div>
        </TabsContent>
      </div>
    </Tabs>

    <!-- Footer Save Button -->
    <Button variant="default" class="w-full shrink-0" @click="onSaveAll">
      保存设置
    </Button>
  </section>
</template>
