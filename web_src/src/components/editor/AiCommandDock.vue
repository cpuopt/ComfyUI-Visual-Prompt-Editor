<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  Sparkles,
  PenLine,
  Image as ImageIcon,
  Upload,
  ChevronDown,
  ChevronUp,
  Send,
  Loader2,
  Settings,
  X,
} from "@lucide/vue";
import type { DiffPreviewSession } from "@/ai/copilot";
import type { CustomLLMPreset, LLMPresetId } from "@/types";
import Button from "@/components/ui/button/Button.vue";
import Badge from "@/components/ui/badge/Badge.vue";
import Card from "@/components/ui/card/Card.vue";

const PRESET_MODE_LABELS: Record<LLMPresetId, string> = {
  local_rewrite: "修改",
  image_reverse_infer: "反推",
};

const PRESET_LIST: Array<{ id: LLMPresetId; label: string; placeholder: string }> = [
  {
    id: "local_rewrite",
    label: "修改",
    placeholder: "输入修改、润色要求或中文画面描述（针对当前选中范围或整段提示词，也可粘贴图片反推）…",
  },
  {
    id: "image_reverse_infer",
    label: "反推",
    placeholder: "可选反推侧重点（可直接 Ctrl+V 粘贴剪贴板图片，或勾选使用节点参考图）…",
  },
];

const DOCK_HEIGHT_STORAGE_KEY = "vpe_ai_dock_height";
const MIN_DOCK_HEIGHT = 96;

const props = defineProps<{
  collapsed: boolean;
  activePreset: LLMPresetId;
  activeCustomPreset: CustomLLMPreset | null;
  customPresets: CustomLLMPreset[];
  instruction: string;
  useNodePreview: boolean;
  tempImageUri: string | null;
  activeDiff: DiffPreviewSession | null;
  llmLoading?: boolean;
}>();

const emit = defineEmits<{
  (e: "update:collapsed", value: boolean): void;
  (e: "update:instruction", value: string): void;
  (e: "update:useNodePreview", value: boolean): void;
  (e: "select-mode", mode: LLMPresetId): void;
  (e: "load-custom-preset", preset: CustomLLMPreset): void;
  (e: "clear-custom-preset"): void;
  (e: "open-preset-settings"): void;
  (e: "attach-vision-file", file: Blob, sourceLabel: string): void;
  (e: "clear-vision-image"): void;
  (e: "run-llm"): void;
  (e: "cancel-llm"): void;
  (e: "apply-diff"): void;
  (e: "discard-diff"): void;
}>();

const dockWrapEl = ref<HTMLDivElement | null>(null);
const dockCardEl = ref<HTMLElement | null>(null);
const fileInputEl = ref<HTMLInputElement | null>(null);
const inputEl = ref<HTMLTextAreaElement | null>(null);
const dropdownOpen = ref(false);
const dropdownWrapEl = ref<HTMLDivElement | null>(null);
const isResizingDock = ref(false);
const dockHeight = ref<number | null>(null);

try {
  const saved = Number(localStorage.getItem(DOCK_HEIGHT_STORAGE_KEY));
  if (Number.isFinite(saved) && saved >= MIN_DOCK_HEIGHT) {
    dockHeight.value = Math.round(saved);
  }
} catch {
  dockHeight.value = null;
}

defineExpose({ dockWrapEl, focusInput: () => inputEl.value?.focus() });

function currentPlaceholder(): string {
  return PRESET_LIST.find((p) => p.id === props.activePreset)?.placeholder ?? PRESET_LIST[0].placeholder;
}

function onFileChange() {
  const f = fileInputEl.value?.files?.[0];
  if (f) {
    emit("attach-vision-file", f, "已上传反推专用图片");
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
    emit("attach-vision-file", imageFile, "已从剪贴板粘贴反推图片");
  }
}

function onInputKeydown(e: KeyboardEvent) {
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

function onDockResizeMouseDown(e: MouseEvent) {
  if (e.button !== 0) return;
  const card = (dockCardEl.value as unknown as { $el?: HTMLElement } | HTMLElement | null);
  const cardEl = card instanceof HTMLElement ? card : card?.$el ?? null;
  if (!cardEl) return;

  e.preventDefault();
  e.stopPropagation();

  const startY = e.clientY;
  const startHeight = cardEl.getBoundingClientRect().height;
  const minH = props.tempImageUri ? 148 : MIN_DOCK_HEIGHT;
  const maxH = getMaxDockHeight();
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
        localStorage.setItem(DOCK_HEIGHT_STORAGE_KEY, String(dockHeight.value));
      } catch {
        // ignore storage quota errors
      }
    }
  };
  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);
}

function onDockResizeReset() {
  dockHeight.value = null;
  try {
    localStorage.removeItem(DOCK_HEIGHT_STORAGE_KEY);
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
    class="vpe-dock-wrap absolute left-5 right-5 bottom-3.5 flex flex-col items-center gap-2 pointer-events-none z-20"
  >
    <!-- Diff Preview Sheet -->
    <Card
      v-if="activeDiff"
      class="w-full pointer-events-auto border-primary/50 p-2.5 shadow-lg flex items-center justify-between gap-3 bg-card"
    >
      <div class="font-mono text-xs leading-relaxed whitespace-pre-wrap max-h-[120px] overflow-y-auto flex-1">
        <span
          v-for="(part, idx) in activeDiff.parts"
          :key="idx"
          :class="[
            part.added && 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 px-0.5 rounded-xs',
            part.removed && 'bg-destructive/15 text-destructive line-through px-0.5 rounded-xs',
          ]"
        >{{ part.value }}</span>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <Button variant="outline" size="sm" @click="emit('discard-diff')">丢弃</Button>
        <Button variant="default" size="sm" @click="emit('apply-diff')">应用</Button>
      </div>
    </Card>

    <!-- Expanded AI Command Dock -->
    <Card
      v-if="!collapsed"
      ref="dockCardEl"
      :style="dockHeight ? { height: `${dockHeight}px` } : undefined"
      class="relative w-full pointer-events-auto p-2.5 shadow-lg flex flex-col items-stretch gap-2 bg-card"
    >
      <!-- Top-edge vertical resize handle -->
      <div
        class="group absolute inset-x-3 -top-1.5 h-3 cursor-ns-resize z-10 flex items-center justify-center select-none"
        title="上下拖动调整 AI 区域高度（双击恢复默认）"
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
              activePreset === p.id
                ? 'bg-background text-foreground font-medium shadow-xs'
                : 'bg-transparent text-muted-foreground hover:text-foreground',
            ]"
            @click="!llmLoading && emit('select-mode', p.id)"
          >
            <PenLine v-if="p.id === 'local_rewrite'" class="size-3.5" />
            <ImageIcon v-else class="size-3.5" />
            <span>{{ p.label }}</span>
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
                ? `当前已加载预设：${activeCustomPreset.name}（点击切换或清除）`
                : '加载自定义提示词预设'
            "
            @click.stop="!llmLoading && (dropdownOpen = !dropdownOpen)"
          >
            <span class="truncate">
              {{ activeCustomPreset ? activeCustomPreset.name : "加载预设" }}
            </span>
            <ChevronDown class="size-3.5 shrink-0" />
          </Button>

          <div
            v-if="dropdownOpen"
            class="absolute left-0 bottom-[calc(100%+6px)] min-w-[230px] max-w-[300px] max-h-[260px] overflow-y-auto rounded-md border border-border bg-popover text-popover-foreground p-1 shadow-md z-40 flex flex-col gap-0.5"
          >
            <div
              v-if="customPresets.length === 0"
              class="px-2 py-2 text-xs text-muted-foreground text-center"
            >
              暂无自定义预设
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
              :title="preset.instruction ? `默认指令：${preset.instruction}` : preset.name"
              @click="
                emit('load-custom-preset', preset);
                dropdownOpen = false;
              "
            >
              <Badge variant="secondary">{{ PRESET_MODE_LABELS[preset.preset_id] || "修改" }}</Badge>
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
                恢复默认（取消已加载预设）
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
              <span>管理预设与系统提示词...</span>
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
            <span>使用节点参考图</span>
          </label>
          <Button
            variant="outline"
            size="xs"
            :disabled="llmLoading"
            title="为本次 AI 反推单独上传一张图片（也可直接在下方输入框粘贴图片）"
            @click="fileInputEl?.click()"
          >
            <Upload />
            <span>上传图片</span>
          </Button>
          <input
            ref="fileInputEl"
            type="file"
            accept="image/*"
            class="hidden"
            @change="onFileChange"
          />
        </div>

        <!-- Collapse Button -->
        <Button
          variant="ghost"
          size="icon-sm"
          class="ml-auto"
          title="折叠 AI 助手栏"
          @click="emit('update:collapsed', true)"
        >
          <ChevronDown />
        </Button>
      </div>

      <!-- Row 2: Left-aligned Vision Thumbnail (above input, below 4 modes) -->
      <div
        v-if="tempImageUri"
        class="vpe-vision-thumb-wrap shrink-0 flex items-center justify-start gap-2 pt-0.5"
      >
        <img
          :src="tempImageUri"
          alt="Uploaded Vision Reference"
          class="h-11 max-w-[80px] w-auto rounded-md object-contain bg-muted border border-border block"
        />
        <Button variant="outline" size="xs" :disabled="llmLoading" @click="emit('clear-vision-image')">
          <X />
          <span>清除</span>
        </Button>
      </div>

      <!-- Row 3: Instruction Input + Send / Cancel Button -->
      <div
        :class="[
          'flex gap-1.5 w-full rounded-md border border-input bg-background px-2 py-1 focus-within:ring-1 focus-within:ring-ring',
          dockHeight ? 'flex-1 min-h-[38px] items-stretch' : 'items-center',
        ]"
      >
        <textarea
          ref="inputEl"
          rows="1"
          :value="instruction"
          :placeholder="currentPlaceholder()"
          :class="[
            'flex-1 min-w-0 border-0 bg-transparent text-xs leading-5 text-foreground placeholder:text-muted-foreground outline-none resize-none',
            dockHeight ? 'h-full py-1 overflow-y-auto' : 'h-7 py-1 overflow-y-hidden',
          ]"
          @input="emit('update:instruction', ($event.target as HTMLTextAreaElement).value)"
          @keydown="onInputKeydown"
          @paste="onPaste"
        />
        <Button
          variant="default"
          size="icon"
          class="self-end shrink-0"
          :disabled="llmLoading"
          :title="llmLoading ? '正在调用 LLM，请在左下角状态栏 hover 取消' : '执行 AI 辅助 (Enter，Shift+Enter 换行)'"
          @click="emit('run-llm')"
        >
          <Loader2 v-if="llmLoading" class="animate-spin" />
          <Send v-else />
        </Button>
      </div>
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
      <span>展开 AI 辅助编辑</span>
      <ChevronUp class="size-3.5" />
    </Button>
  </div>
</template>
