<script setup lang="ts">
import { t } from "@/i18n";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  Sparkles,
  PenLine,
  Image as ImageIcon,
  Upload,
  ChevronDown,
  ChevronUp,
  Send,
  Loader2,
  Languages,
  Settings,
  X,
  PanelRight,
  PanelBottom,
  MessageCircle,
} from "@lucide/vue";
import ChatPanel from "./ChatPanel.vue";
import ModelSelect from "@/components/common/ModelSelect.vue";
import EffortSelect from "@/components/common/EffortSelect.vue";
import PlaceholderAutocomplete from "@/components/common/PlaceholderAutocomplete.vue";
import { providersFor, modelGroups } from "@/ai/providers";
import type { PublicConfig } from "@/types";
import type { AIApplyMode, DiffPreviewSession } from "@/ai/copilot";
import type { CustomLLMPreset, LLMPresetId } from "@/types";
import Button from "@/components/ui/button/Button.vue";
import Badge from "@/components/ui/badge/Badge.vue";
import Card from "@/components/ui/card/Card.vue";

const PRESET_MODE_LABELS = computed<Record<LLMPresetId, string>>(() => ({
  local_rewrite: t('edit'),
  image_reverse_infer: t('reverse_prompt'),
}));

const PRESET_LIST = computed<Array<{ id: LLMPresetId; label: string; placeholder: string }>>(() => [
  {
    id: "local_rewrite",
    label: t('edit'),
    placeholder: t('describe_your_edits_or_the_scene_applies'),
  },
  {
    id: "image_reverse_infer",
    label: t('reverse_prompt'),
    placeholder: t('optionally_describe_what_to_focus_on_paste'),
  },
]);

const DOCK_HEIGHT_STORAGE_KEY = "vpe_ai_dock_height";
const MIN_DOCK_HEIGHT = 96;

const props = defineProps<{
  collapsed: boolean;
  layout?: "bottom" | "right";
  activePreset: LLMPresetId;
  llm: PublicConfig["llm"];
  selection: string;
  effort: string;
  applyMode: AIApplyMode;
  activeCustomPreset: CustomLLMPreset | null;
  customPresets: CustomLLMPreset[];
  systemPrompt: string;
  instruction: string;
  useNodePreview: boolean;
  tempImageUri: string | null;
  activeDiff: DiffPreviewSession | null;
  appendPreviewTranslation?: string | null;
  appendPreviewTranslating?: boolean;
  llmLoading?: boolean;
  isDark?: boolean;
}>();

const emit = defineEmits<{
  (e: "update:collapsed", value: boolean): void;
  (e: "toggle-layout"): void;
  (e: "update:applyMode", value: AIApplyMode): void;
  (e: "tagger-mode", value: AIApplyMode): void;
  (e: "update:instruction", value: string): void;
  (e: "update:systemPrompt", value: string): void;
  (e: "update:useNodePreview", value: boolean): void;
  (e: "select-mode", mode: LLMPresetId): void;
  (e: "load-custom-preset", preset: CustomLLMPreset): void;
  (e: "clear-custom-preset"): void;
  (e: "open-preset-settings"): void;
  (e: "open-llm-settings"): void;
  (e: "update:selection", value: string): void;
  (e: "update:effort", value: string): void;
  (e: "attach-vision-file", file: Blob, sourceLabel: string): void;
  (e: "clear-vision-image"): void;
  (e: "run-llm"): void;
  (e: "cancel-llm"): void;
  (e: "apply-diff"): void;
  (e: "discard-diff"): void;
  (e: "translate-append-preview"): void;
}>();

const dockWrapEl = ref<HTMLDivElement | null>(null);
const providers = computed(() => providersFor(props.llm));
const dockCardEl = ref<HTMLElement | null>(null);
const userPromptEl = ref<HTMLDivElement | null>(null);
const fileInputEl = ref<HTMLInputElement | null>(null);
const inputEl = ref<HTMLTextAreaElement | null>(null);
const dropdownOpen = ref(false);
const dropdownWrapEl = ref<HTMLDivElement | null>(null);
const isResizingDock = ref(false);
const dockHeight = ref<number | null>(null);
const chatPanelRef = ref<InstanceType<typeof ChatPanel> | null>(null);
const chatMode = defineModel<boolean>("chatMode", { default: false });
const tagging = computed(() => props.activeDiff?.presetId === "tagger");
const diffMode = computed(() => tagging.value ? props.activeDiff?.applyMode : props.applyMode);
let editDockHeight: number | null = null;
function defaultChatHeight() { return Math.max(300, Math.min(540, Math.floor(window.innerHeight * 0.55))); }
watch(chatMode, (value, previous) => {
  if (value) {
    editDockHeight = dockHeight.value;
    let saved = 0;
    try { saved = Number(localStorage.getItem("vpe_ai_chat_height")); } catch { /* Optional UI preference. */ }
    dockHeight.value = Number.isFinite(saved) && saved >= 300 ? Math.min(saved, getMaxDockHeight()) : defaultChatHeight();
  } else if (previous) { dockHeight.value = editDockHeight; }
});

try {
  const saved = Number(localStorage.getItem(DOCK_HEIGHT_STORAGE_KEY));
  if (Number.isFinite(saved) && saved >= MIN_DOCK_HEIGHT) {
    dockHeight.value = Math.round(saved);
  }
} catch {
  dockHeight.value = null;
}

if (chatMode.value) {
  editDockHeight = dockHeight.value;
  let saved = 0;
  try { saved = Number(localStorage.getItem("vpe_ai_chat_height")); } catch { /* Optional UI preference. */ }
  dockHeight.value = Number.isFinite(saved) && saved >= 300 ? saved : defaultChatHeight();
}
defineExpose({ dockWrapEl, focusInput: () => chatMode.value ? chatPanelRef.value?.focusInput() : inputEl.value?.focus() });

function currentPlaceholder(): string {
  return PRESET_LIST.value.find((p) => p.id === props.activePreset)?.placeholder ?? PRESET_LIST.value[0].placeholder;
}

function onFileChange() {
  const f = fileInputEl.value?.files?.[0];
  if (f) {
    emit("attach-vision-file", f, t('uploaded_image_for_reverse_prompting'));
  }
  if (fileInputEl.value) {
    fileInputEl.value.value = "";
  }
}

function onPaste(e: ClipboardEvent) {
  const cd = e.clipboardData;
  if (!cd) return;
  let imageFile: File | null = null;
  if (cd.items) {
    for (const item of Array.from(cd.items)) {
      if (item.type.startsWith("image/")) {
        imageFile = item.getAsFile();
        if (imageFile) break;
      }
    }
  }
  if (!imageFile && cd.files) {
    for (const f of Array.from(cd.files)) {
      if (f.type.startsWith("image/")) {
        imageFile = f;
        break;
      }
    }
  }
  if (imageFile) {
    e.preventDefault();
    e.stopPropagation();
    emit("attach-vision-file", imageFile, t('pasted_image_for_reverse_prompting'));
  }
}

function onInputKeydown(e: KeyboardEvent) {
  if (e.defaultPrevented) return;
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (!props.llmLoading) {
      emit("run-llm");
    }
  }
}

function getMaxDockHeight(): number {
  const stageHeight =
    dockWrapEl.value?.offsetParent?.clientHeight || Math.floor(window.innerHeight * 0.7);
  return Math.max(220, Math.floor(stageHeight * 0.65));
}

function getMinDockHeight(card: HTMLElement): number {
  if (chatMode.value) return 300;
  const style = getComputedStyle(card);
  const rows = Array.from(card.children).filter(
    (child) => getComputedStyle(child).position !== "absolute"
  );
  const rowsHeight = rows.reduce((height, row) => {
    if (row === userPromptEl.value) {
      const label = row.firstElementChild;
      const gap = parseFloat(getComputedStyle(row).rowGap) || 0;
      return height + Math.max(104, (label?.getBoundingClientRect().height ?? 0) + gap + 80);
    }
    return height + row.getBoundingClientRect().height;
  }, 0);
  return Math.ceil(rowsHeight + (parseFloat(style.rowGap) || 0) * Math.max(0, rows.length - 1)
    + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)
    + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth));
}

function onDockResizeMouseDown(e: MouseEvent) {
  if (e.button !== 0) return;
  const card = (dockCardEl.value as unknown as { $el?: HTMLElement } | HTMLElement | null);
  const cardEl = card instanceof HTMLElement ? card : card?.$el ?? null;
  if (!cardEl) return;

  e.preventDefault();
  e.stopPropagation();

  const startY = e.clientY;
  const startHeight = cardEl.getBoundingClientRect().height;
  const minH = getMinDockHeight(cardEl);
  const maxH = Math.max(minH, getMaxDockHeight());
  isResizingDock.value = true;

  const onMove = (ev: MouseEvent) => {
    const next = Math.round(Math.min(maxH, Math.max(minH, startHeight + (startY - ev.clientY))));
    dockHeight.value = next;
  };
  const onUp = () => {
    isResizingDock.value = false;
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
    if (dockHeight.value !== null) {
      try {
        localStorage.setItem(chatMode.value ? "vpe_ai_chat_height" : DOCK_HEIGHT_STORAGE_KEY, String(dockHeight.value));
      } catch {
        // ignore storage quota errors
      }
    }
  };
  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);
}

function onDockResizeReset() {
  dockHeight.value = chatMode.value ? defaultChatHeight() : null;
  try {
    localStorage.removeItem(chatMode.value ? "vpe_ai_chat_height" : DOCK_HEIGHT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

function handleOutsideClick(e: MouseEvent) {
  if (
    dropdownOpen.value &&
    dropdownWrapEl.value &&
    e.target instanceof Node &&
    !dropdownWrapEl.value.contains(e.target)
  ) {
    dropdownOpen.value = false;
  }
}

watch(
  () => props.llmLoading,
  (loading) => {
    if (loading) {
      dropdownOpen.value = false;
    }
  }
);

onMounted(() => window.addEventListener("mousedown", handleOutsideClick));
onBeforeUnmount(() => window.removeEventListener("mousedown", handleOutsideClick));
</script>

<template>
  <div
    ref="dockWrapEl"
    :class="[
      'vpe-dock-wrap flex flex-col gap-2',
      layout === 'right'
        ? 'h-full min-h-0 p-3 overflow-y-auto'
        : 'absolute left-5 right-5 bottom-3.5 items-center pointer-events-none z-20',
    ]"
  >
    <!-- Diff Preview Sheet -->
    <Card
      v-if="activeDiff && (tagging || !chatMode)"
      class="w-full shrink-0 pointer-events-auto border-primary/50 p-2.5 shadow-lg flex flex-wrap items-center justify-between gap-3 bg-card"
    >
      <div v-if="tagging" class="w-full flex items-center justify-between gap-2 text-xs">
        <strong>{{ t('tagger') }}</strong>
        <div class="flex gap-1 rounded-md bg-muted p-0.5">
          <Button v-for="mode in (['append', 'replace'] as const)" :key="mode" size="xs"
            :variant="diffMode === mode ? 'default' : 'ghost'" :aria-pressed="diffMode === mode"
            @click="emit('tagger-mode', mode)">
            {{ mode === 'append' ? t('append_mode') : t('replace_mode') }}
          </Button>
        </div>
      </div>
      <div class="font-mono text-xs leading-relaxed whitespace-pre-wrap max-h-[160px] overflow-y-auto flex-1 min-w-0 break-words"
        :class="tagging && 'basis-full'">
        <template v-if="diffMode === 'append'">
          <div
            v-if="appendPreviewTranslation"
            :class="layout === 'right' ? 'grid-cols-1' : 'grid-cols-2'"
            class="grid gap-3 items-start"
          >
            <div class="whitespace-pre-wrap break-words">{{ activeDiff.proposedText }}</div>
            <div class="whitespace-pre-wrap break-words border-l border-border pl-3 text-muted-foreground font-sans">
              {{ appendPreviewTranslation }}
            </div>
          </div>
          <span v-else>{{ activeDiff.proposedText }}</span>
        </template>
        <template v-else>
          <span
            v-for="(part, idx) in activeDiff.parts"
            :key="idx"
            :class="[
              part.added && 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 px-0.5 rounded-xs',
              part.removed && 'bg-destructive/15 text-destructive line-through px-0.5 rounded-xs',
            ]"
          >{{ part.value }}</span>
        </template>
      </div>
      <div class="flex flex-wrap items-center gap-1.5 ml-auto">
        <Button
          v-if="diffMode === 'append'"
          :variant="appendPreviewTranslation ? 'secondary' : 'outline'"
          size="sm"
          :disabled="appendPreviewTranslating"
          @click="emit('translate-append-preview')"
        >
          <Loader2 v-if="appendPreviewTranslating" class="size-3.5 animate-spin" />
          <Languages v-else class="size-3.5" />
          <span>{{ appendPreviewTranslation ? t('hide_translation') : t('preview_translate') }}</span>
        </Button>
        <Button variant="outline" size="sm" @click="emit('discard-diff')">{{ t('discard') }}</Button>
        <Button variant="default" size="sm" @click="emit('apply-diff')">
          {{ !tagging && diffMode === 'append' ? t('append_mode') : t('apply') }}
        </Button>
      </div>
    </Card>

    <!-- Expanded AI Command Dock -->
    <Card
      v-if="!collapsed"
      v-show="!tagging"
      ref="dockCardEl"
      :style="layout !== 'right' && dockHeight ? { height: `${dockHeight}px` } : undefined"
      :class="layout === 'right' ? 'flex-1 min-h-[320px] px-2.5 pb-2.5 pt-10' : (chatMode ? 'p-2.5 min-h-0 shrink-0 overflow-hidden' : 'p-2.5 min-h-min shrink-0')"
      class="relative w-full pointer-events-auto shadow-lg flex flex-col items-stretch gap-2 bg-card"
    >
      <!-- Top-edge vertical resize handle -->
      <div
        v-if="layout !== 'right'"
        class="group absolute inset-x-3 -top-1.5 h-3 cursor-ns-resize z-10 flex items-center justify-center select-none"
        :title="t('drag_to_resize_the_ai_panel_double')"
        @mousedown="onDockResizeMouseDown"
        @dblclick="onDockResizeReset"
      >
        <div
          :class="[
            'w-10 h-1 rounded-full transition-colors',
            isResizingDock ? 'bg-primary' : 'bg-border/80 group-hover:bg-primary/70',
          ]"
        />
      </div>

      <!-- Row 1: 4 Mode Buttons + Load Preset Dropdown + Inline Vision Controls + Collapse -->
      <div class="flex items-center gap-2 flex-wrap shrink-0">
        <div class="inline-flex items-center gap-0.5 rounded-md bg-muted p-0.5 shrink-0">
          <button
            v-for="p in PRESET_LIST"
            :key="p.id"
            type="button"
            :disabled="llmLoading"
            :class="[
              'h-7 px-2.5 rounded-sm text-xs inline-flex items-center gap-1.5 transition-all border-0',
              llmLoading ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer',
              !chatMode && activePreset === p.id
                ? 'bg-background text-foreground font-medium shadow-xs'
                : 'bg-transparent text-muted-foreground hover:text-foreground',
            ]"
            @click="!llmLoading && (chatMode = false, emit('select-mode', p.id))"
          >
            <PenLine v-if="p.id === 'local_rewrite'" class="size-3.5" />
            <ImageIcon v-else class="size-3.5" />
            <span>{{ p.label }}</span>
          </button>
          <button type="button" :disabled="llmLoading" :aria-pressed="chatMode"
            :class="['h-7 px-2.5 rounded-sm text-xs inline-flex items-center gap-1.5 transition-all border-0 cursor-pointer', chatMode ? 'bg-background text-foreground font-medium shadow-xs' : 'bg-transparent text-muted-foreground hover:text-foreground']"
            @click="chatMode = true"><MessageCircle class="size-3.5" /><span>{{ t('chat_mode') }}</span></button>
        </div>

        <template v-if="!chatMode">
        <!-- Replace / Append Mode Switch -->
        <div
          class="inline-flex items-center gap-0.5 rounded-md bg-muted p-0.5 shrink-0"
          role="group"
        >
          <button
            type="button"
            :disabled="llmLoading"
            :class="[
              'h-7 px-2 rounded-sm text-xs transition-all border-0',
              llmLoading ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer',
              applyMode === 'replace'
                ? 'bg-background text-foreground font-medium shadow-xs'
                : 'bg-transparent text-muted-foreground hover:text-foreground',
            ]"
            @click="!llmLoading && emit('update:applyMode', 'replace')"
          >
            {{ t('replace_mode') }}
          </button>
          <button
            type="button"
            :disabled="llmLoading"
            :class="[
              'h-7 px-2 rounded-sm text-xs transition-all border-0',
              llmLoading ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer',
              applyMode === 'append'
                ? 'bg-background text-foreground font-medium shadow-xs'
                : 'bg-transparent text-muted-foreground hover:text-foreground',
            ]"
            @click="!llmLoading && emit('update:applyMode', 'append')"
          >
            {{ t('append_mode') }}
          </button>
        </div>

        <!-- Load Preset Dropdown (opens upwards) -->
        <div ref="dropdownWrapEl" class="relative inline-flex items-center">
          <Button
            :variant="activeCustomPreset ? 'secondary' : 'outline'"
            size="sm"
            class="max-w-[160px]"
            :disabled="llmLoading"
            :title="
              activeCustomPreset
                ? t('preset_loaded_click_to_change_or_clear', activeCustomPreset.name)
                : t('load_a_custom_prompt_preset')
            "
            @click.stop="!llmLoading && (dropdownOpen = !dropdownOpen)"
          >
            <span class="truncate">
              {{ activeCustomPreset ? activeCustomPreset.name : t('load_preset') }}
            </span>
            <ChevronDown class="size-3.5 shrink-0" />
          </Button>

          <div
            v-if="dropdownOpen"
            :class="layout === 'right' ? 'top-[calc(100%+6px)]' : 'bottom-[calc(100%+6px)]'"
            class="absolute left-0 min-w-[230px] max-w-[300px] max-h-[260px] overflow-y-auto rounded-md border border-border bg-popover text-popover-foreground p-1 shadow-md z-40 flex flex-col gap-0.5"
          >
            <div
              v-if="customPresets.length === 0"
              class="px-2 py-2 text-xs text-muted-foreground text-center"
            >
              {{ t('no_custom_presets') }}
            </div>
            <button
              v-for="preset in customPresets"
              :key="preset.id"
              type="button"
              :class="[
                'w-full px-2 py-1.5 rounded-sm text-xs flex items-center gap-2 text-left transition-colors cursor-pointer border-0',
                activeCustomPreset?.id === preset.id
                  ? 'bg-accent text-accent-foreground font-medium'
                  : 'bg-transparent text-popover-foreground hover:bg-accent hover:text-accent-foreground',
              ]"
              :title="preset.instruction ? t('default_instruction', preset.instruction) : preset.name"
              @click="
                emit('load-custom-preset', preset);
                dropdownOpen = false;
              "
            >
              <Badge variant="secondary">{{ PRESET_MODE_LABELS[preset.preset_id] || t('edit') }}</Badge>
              <span class="truncate flex-1">{{ preset.name }}</span>
            </button>

            <template v-if="activeCustomPreset">
              <div class="h-px bg-border my-1" />
              <button
                type="button"
                class="w-full px-2 py-1.5 rounded-sm text-xs text-left text-muted-foreground hover:bg-accent hover:text-accent-foreground cursor-pointer border-0 bg-transparent"
                @click="
                  emit('clear-custom-preset');
                  dropdownOpen = false;
                "
              >
                {{ t('clear_preset') }}
              </button>
            </template>

            <div class="h-px bg-border my-1" />
            <button
              type="button"
              class="w-full px-2 py-1.5 rounded-sm text-xs flex items-center gap-1.5 text-left text-primary hover:bg-accent cursor-pointer border-0 bg-transparent"
              @click="
                dropdownOpen = false;
                emit('open-preset-settings');
              "
            >
              <Settings class="size-3.5" />
              <span>{{ t('manage_custom_presets') }}</span>
            </button>
          </div>
        </div>

        <!-- Inline Vision Controls (when Reverse Infer mode is active) -->
        <div
          v-if="activePreset === 'image_reverse_infer'"
          class="inline-flex items-center gap-2 flex-wrap"
        >
          <label
            :class="[
              'inline-flex items-center gap-1.5 text-xs text-muted-foreground select-none',
              llmLoading ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer',
            ]"
          >
            <input
              type="checkbox"
              :checked="useNodePreview"
              :disabled="llmLoading"
              class="accent-primary rounded-xs cursor-pointer disabled:cursor-not-allowed"
              @change="emit('update:useNodePreview', ($event.target as HTMLInputElement).checked)"
            />
            <span>{{ t('use_node_reference_image') }}</span>
          </label>
          <Button
            variant="outline"
            size="xs"
            :disabled="llmLoading"
            :title="t('upload_an_image_for_this_request_or')"
            @click="fileInputEl?.click()"
          >
            <Upload />
            <span>{{ t('upload_image') }}</span>
          </Button>
          <input
            ref="fileInputEl"
            type="file"
            accept="image/*"
            class="hidden"
            @change="onFileChange"
          />
        </div>

        </template>
        <!-- Collapse Button -->
        <Button
          variant="ghost"
          size="icon-sm"
          :class="layout === 'right' ? 'absolute top-2 right-9' : 'ml-auto'"
          :title="layout === 'right' ? t('ai_layout_bottom') : t('ai_layout_right')"
          :aria-label="layout === 'right' ? t('ai_layout_bottom') : t('ai_layout_right')"
          @click="emit('toggle-layout')"
        >
          <PanelBottom v-if="layout === 'right'" />
          <PanelRight v-else />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          :class="layout === 'right' ? 'absolute top-2 right-2' : ''"
          :title="t('collapse_ai_assistant')"
          @click="emit('update:collapsed', true)"
        >
          <ChevronDown />
        </Button>
      </div>

      <ChatPanel v-if="chatMode" ref="chatPanelRef" :llm="llm" :is-dark="isDark" @open-settings="emit('open-llm-settings')" />
      <template v-else>
      <!-- Row 2: Left-aligned Vision Thumbnail (above input, below 4 modes) -->
      <div
        v-if="tempImageUri"
        class="vpe-vision-thumb-wrap shrink-0 flex items-center justify-start gap-2 pt-0.5"
      >
        <img
          :src="tempImageUri"
          :alt="t('uploaded_image_for_reverse_prompting')"
          class="h-11 max-w-[80px] w-auto rounded-md object-contain bg-muted border border-border block"
        />
        <Button variant="outline" size="xs" :disabled="llmLoading" @click="emit('clear-vision-image')">
          <X />
          <span>{{ t('clear') }}</span>
        </Button>
      </div>

      <label class="shrink-0 flex flex-col gap-1">
          <span class="text-[11px] font-medium text-muted-foreground">{{ t('system_prompt') }}</span>
        <textarea
          :value="systemPrompt"
          :placeholder="t('optional_system_prompt')"
          @input="emit('update:systemPrompt', ($event.target as HTMLTextAreaElement).value)"
          rows="2"
          class="w-full min-h-[48px] rounded-md border border-input bg-background px-2 py-1.5 font-mono text-xs text-foreground outline-none focus:ring-1 focus:ring-ring resize-none overflow-y-auto"
        />
      </label>

      <!-- Row 3: Editable User Prompt + Send / Cancel Button -->
      <div ref="userPromptEl" class="flex flex-col gap-1 min-h-[104px]" :class="dockHeight || layout === 'right' ? 'flex-1' : ''">
        <div class="flex items-center justify-between gap-2 px-0.5 shrink-0">
          <span class="text-[11px] font-medium text-muted-foreground">{{ t('user_prompt') }}</span>
          <span :title="t('prompt_placeholder_hint')" class="min-w-0 flex-1 truncate text-[10px] text-muted-foreground/80 font-mono select-none">{{ t('prompt_placeholder_hint') }}</span>
          <ModelSelect v-if="modelGroups(providers).length" :providers="providers" :model-value="selection"
            :placeholder="t('select_model')" :is-dark="isDark" :disabled="llmLoading"
            :aria-label="t('chat_model')" side="top" class="data-[size=sm]:h-6 max-w-[55%] shadow-none"
            @update:model-value="emit('update:selection', $event)" />
          <Button v-else variant="outline" size="xs" @click="emit('open-llm-settings')">{{ t("models") }}</Button>
          <EffortSelect v-if="selection" :providers="providers" :model="selection" :is-dark="isDark"
            :model-value="effort" :disabled="llmLoading" @update:model-value="emit('update:effort', $event)" />
        </div>
        <div
          :class="[
            'flex gap-1.5 w-full rounded-md border border-input bg-background px-2 py-1 focus-within:ring-1 focus-within:ring-ring',
            'min-h-[80px] items-stretch',
            (dockHeight || layout === 'right') && 'flex-1',
          ]"
        >
          <textarea
            ref="inputEl"
            rows="2"
            :value="instruction"
            :placeholder="currentPlaceholder()"
            :class="[
              'flex-1 min-w-0 border-0 bg-transparent text-xs leading-5 text-foreground placeholder:text-muted-foreground outline-none resize-none',
              'min-h-[64px] py-1 overflow-y-auto',
              !(dockHeight || layout === 'right') && 'max-h-[96px]',
            ]"
            @input="emit('update:instruction', ($event.target as HTMLTextAreaElement).value)"
            @keydown="onInputKeydown"
            @paste="onPaste"
          />
          <PlaceholderAutocomplete
            :target="inputEl"
            :model-value="instruction"
            :is-dark="isDark"
            @update:model-value="emit('update:instruction', $event)"
          />
          <Button
            variant="default"
            size="icon"
            class="self-end shrink-0"
            :disabled="llmLoading"
            :title="llmLoading ? t('waiting_for_the_model_hover_over_the') : t('run_ai_assistant_enter_to_run_shift')"
            @click="emit('run-llm')"
          >
            <Loader2 v-if="llmLoading" class="animate-spin" />
            <Send v-else />
          </Button>
        </div>
      </div>
      </template>
    </Card>

    <!-- Collapsed Slim Pill -->
    <Button
      v-else
      variant="outline"
      size="sm"
      class="pointer-events-auto rounded-full shadow-md bg-card hover:bg-accent gap-1.5 px-3.5"
      @click="emit('update:collapsed', false)"
    >
      <Sparkles class="size-3.5" />
      <span>{{ t('expand_ai_assistant') }}</span>
      <ChevronUp class="size-3.5" />
    </Button>
  </div>
</template>
