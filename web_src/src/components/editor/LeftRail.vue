<script setup lang="ts">
import { t } from "@/i18n";
import { computed, nextTick, ref, watch } from "vue";
import {
  X,
  ZoomIn,
  Tags,
  Upload,
  Plus,
  Trash2,
  ChevronLeft,
  ChevronRight,
} from "@lucide/vue";
import type { ActiveSelectionInfo } from "@/editor/cmEditor";
import type { TagDescription, VpeApiClient } from "@/api/client";
import { normalizeTagKey } from "@/parser/cst";
import { MAX_PREVIEW_IMAGES, type VpePreviewCollection } from "@/types";
import { resolvePreviewFullSrc, resolvePreviewThumbSrc } from "@/utils/previewHelper";
import Button from "@/components/ui/button/Button.vue";
import Badge from "@/components/ui/badge/Badge.vue";
import Card from "@/components/ui/card/Card.vue";
import ImageLightbox from "@/components/common/ImageLightbox.vue";
import ConfirmDialog from "@/components/common/ConfirmDialog.vue";
import ContextMenu from "@/components/ui/context-menu/ContextMenu.vue";
import ContextMenuTrigger from "@/components/ui/context-menu/ContextMenuTrigger.vue";
import ContextMenuContent from "@/components/ui/context-menu/ContextMenuContent.vue";
import ContextMenuItem from "@/components/ui/context-menu/ContextMenuItem.vue";
import { useModalOwner } from "@/modal/focus";

const owner = useModalOwner();

const props = defineProps<{
  api: VpeApiClient;
  previewCollection: VpePreviewCollection;
  activeSelection: ActiveSelectionInfo | null;
  statusMessage: string;
  llmLoading?: boolean;
  hasDiff?: boolean;
  isDark?: boolean;
}>();

const emit = defineEmits<{
  (e: "token-input", value: string): void;
  (e: "composition-start"): void;
  (e: "composition-end", value: string): void;
  (e: "cancel-llm"): void;
  (e: "run-tagger"): void;
  (e: "select-preview", index: number): void;
  (e: "append-preview-file", file: Blob): void;
  (e: "replace-preview-file", file: Blob): void;
  (e: "paste-preview-event", event: ClipboardEvent): void;
  (e: "remove-preview", index: number): void;
  (e: "clear-all-previews"): void;
  (e: "reorder-previews", fromIndex: number, toIndex: number): void;
}>();

const tokenEl = ref<HTMLTextAreaElement | null>(null);
const previewBoxEl = ref<HTMLDivElement | null>(null);
const fileInputEl = ref<HTMLInputElement | null>(null);
const filePickMode = ref<"append" | "replace">("append");
const localTokenValue = ref("");
const isPreviewFocused = ref(false);
const lightboxOpen = ref(false);
const dragFromIndex = ref<number | null>(null);
const dragOverIndex = ref<number | null>(null);
const clearConfirmOpen = ref(false);
const removeConfirmOpen = ref(false);
const pendingRemoveIndex = ref<number | null>(null);

const items = computed(() => props.previewCollection.items ?? []);
const safeActiveIndex = computed(() =>
  items.value.length > 0
    ? Math.max(0, Math.min(props.previewCollection.active_index ?? 0, items.value.length - 1))
    : 0
);
const activeItem = computed(() => items.value[safeActiveIndex.value] ?? null);
const previewSrc = computed(() => resolvePreviewFullSrc(activeItem.value));
const previewDisplaySrc = computed(() => resolvePreviewThumbSrc(activeItem.value, 512));
const hasMultiple = computed(() => items.value.length > 1);
const canAppendMore = computed(() => items.value.length < MAX_PREVIEW_IMAGES);

const isSentence = computed(() => props.activeSelection?.kindLabel === t('natural_language_sentence'));

const wikiTag = computed(() => normalizeTagKey(props.activeSelection?.dictionaryTag ?? ""));
const wikiResult = ref<TagDescription | null>(null);
const wikiBusy = ref(false);
const wikiError = ref("");
const pending = new Map<string, Promise<TagDescription>>();

async function loadDescription(tag: string, refresh: boolean, signal?: AbortSignal) {
  wikiBusy.value = true;
  wikiError.value = "";
  try {
    let request = pending.get(tag);
    if (refresh && !request) {
      // Let an explicit save finish even if the user moves the cursor.
      request = props.api.fetchTagDescription(tag).finally(() => pending.delete(tag));
      pending.set(tag, request);
    }
    const result = await (request ?? props.api.getTagDescription(tag, signal));
    if (wikiTag.value === tag && !signal?.aborted) wikiResult.value = result;
  } catch (error) {
    if (wikiTag.value === tag && !signal?.aborted) {
      wikiError.value = t("wiki_failed", error instanceof Error ? error.message : String(error));
    }
  } finally {
    if (wikiTag.value === tag && !signal?.aborted) wikiBusy.value = false;
  }
}

watch(wikiTag, (tag, _, onCleanup) => {
  wikiResult.value = null;
  wikiError.value = "";
  if (!tag) return;
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  void loadDescription(tag, false, controller.signal);
}, { immediate: true });

function autoSizeToken() {
  const el = tokenEl.value;
  if (!el) return;
  if (!props.activeSelection) {
    el.style.height = "auto";
    return;
  }
  el.style.height = "auto";
  const maxH = isSentence.value ? 360 : 120;
  el.style.height = `${Math.max(44, Math.min(el.scrollHeight, maxH))}px`;
}

watch(
  () => props.activeSelection,
  (info) => {
    const nextVal = info ? info.rawText : "";
    if (document.activeElement !== tokenEl.value) {
      localTokenValue.value = nextVal;
    }
    void nextTick(() => autoSizeToken());
  },
  { immediate: true, deep: true }
);

function onTokenInput(e: Event) {
  const val = (e.target as HTMLTextAreaElement).value;
  localTokenValue.value = val;
  autoSizeToken();
  emit("token-input", val);
}

function onCompositionEnd(e: CompositionEvent) {
  const val = (e.target as HTMLTextAreaElement).value;
  localTokenValue.value = val;
  emit("composition-end", val);
}

function onPreviewClick(e: MouseEvent) {
  const target = e.target as HTMLElement | null;
  if (target && target.closest("button, input")) {
    return;
  }
  previewBoxEl.value?.focus();
}

function triggerFilePick(mode: "append" | "replace") {
  if (mode === "append" && !canAppendMore.value) return;
  filePickMode.value = mode;
  fileInputEl.value?.click();
}

function onFileChange() {
  const f = fileInputEl.value?.files?.[0];
  if (f) {
    if (filePickMode.value === "replace" && items.value.length > 0) {
      emit("replace-preview-file", f);
    } else {
      emit("append-preview-file", f);
    }
  }
  if (fileInputEl.value) {
    fileInputEl.value.value = "";
  }
}

function stepPreview(delta: number) {
  if (items.value.length <= 1) return;
  const next = (safeActiveIndex.value + delta + items.value.length) % items.value.length;
  emit("select-preview", next);
}

function onPreviewWheel(e: WheelEvent) {
  if (items.value.length <= 1) return;
  e.preventDefault();
  e.stopPropagation();
  stepPreview(e.deltaY > 0 ? 1 : -1);
}

function onClearAllClick() {
  if (items.value.length === 0) return;
  clearConfirmOpen.value = true;
}

function requestRemovePreview(index: number) {
  if (index < 0 || index >= items.value.length) return;
  pendingRemoveIndex.value = index;
  removeConfirmOpen.value = true;
}

function confirmRemovePreview() {
  if (pendingRemoveIndex.value === null) return;
  const idx = pendingRemoveIndex.value;
  pendingRemoveIndex.value = null;
  emit("remove-preview", idx);
}

function onThumbDragStart(idx: number, e: DragEvent) {
  dragFromIndex.value = idx;
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(idx));
  }
}

function onThumbDragOver(idx: number, e: DragEvent) {
  if (dragFromIndex.value === null) return;
  e.preventDefault();
  dragOverIndex.value = idx;
}

function onThumbDrop(idx: number, e: DragEvent) {
  e.preventDefault();
  const from = dragFromIndex.value;
  dragFromIndex.value = null;
  dragOverIndex.value = null;
  if (from !== null && from !== idx) {
    emit("reorder-previews", from, idx);
  }
}

function onThumbDragEnd() {
  dragFromIndex.value = null;
  dragOverIndex.value = null;
}
</script>

<template>
  <aside
    class="w-full h-full bg-muted/40 p-3 flex flex-col gap-3 min-h-0 overflow-hidden"
  >
    <div class="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3 pr-0.5">
    <!-- Node Reference Preview Card (Multi-Image) -->
    <Card class="overflow-hidden shrink-0">
      <ContextMenu>
      <ContextMenuTrigger as-child :disabled="!previewSrc">
      <div
        ref="previewBoxEl"
        tabindex="0"
        :title="t('click_to_select_then_paste_an_image')"
        :class="[
          'vpe-preview-img-wrap group relative w-full min-h-[110px] max-h-[38vh] bg-muted/60 flex items-center justify-center overflow-hidden cursor-pointer outline-none transition-all',
          isPreviewFocused && 'ring-2 ring-inset ring-[var(--vpe-highlight)] bg-[var(--vpe-highlight-soft)]',
        ]"
        @click="onPreviewClick"
        @focus="isPreviewFocused = true"
        @blur="isPreviewFocused = false"
        @paste="emit('paste-preview-event', $event)"
        @wheel="onPreviewWheel"
      >
        <template v-if="previewSrc">
          <img
            :src="previewDisplaySrc || previewSrc"
            :alt="t('node_reference_images')"
            decoding="async"
            class="max-w-full max-h-[38vh] w-auto h-auto object-contain block"
          />

          <!-- Counter Badge -->
          <div
            v-if="hasMultiple"
            class="absolute top-1.5 left-1.5 rounded bg-black/65 text-white px-1.5 py-0.5 text-[10.5px] leading-none font-mono border border-white/15 pointer-events-none"
          >
            {{ safeActiveIndex + 1 }} / {{ items.length }}
          </div>

          <!-- Prev / Next Arrows -->
          <button
            v-if="hasMultiple"
            type="button"
            class="absolute left-1.5 top-1/2 -translate-y-1/2 size-6 rounded-full bg-background/85 hover:bg-background text-foreground border border-border shadow-xs flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
            :title="t('previous_image_141')"
            @click.stop="stepPreview(-1)"
          >
            <ChevronLeft class="size-3.5" />
          </button>
          <button
            v-if="hasMultiple"
            type="button"
            class="absolute right-1.5 top-1/2 -translate-y-1/2 size-6 rounded-full bg-background/85 hover:bg-background text-foreground border border-border shadow-xs flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
            :title="t('next_image_142')"
            @click.stop="stepPreview(1)"
          >
            <ChevronRight class="size-3.5" />
          </button>

          <!-- Hover Zoom, Replace, Append, Delete Buttons -->
          <div
            class="absolute top-1.5 right-1.5 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
          >
            <Button variant="secondary" size="icon-sm" class="bg-background/85 border border-border shadow-xs"
              :title="t('tagger')" :aria-label="t('tagger')" :disabled="llmLoading || hasDiff" @click.stop="emit('run-tagger')">
              <Tags />
            </Button>
            <Button
              variant="secondary"
              size="icon-sm"
              class="bg-background/85 backdrop-blur-xs border border-border shadow-xs"
              :title="t('open_full_image_preview')"
              @click.stop="lightboxOpen = true"
            >
              <ZoomIn />
            </Button>
            <Button
              variant="secondary"
              size="icon-sm"
              class="bg-background/85 backdrop-blur-xs border border-border shadow-xs"
              :title="t('replace_current_image')"
              @click.stop="triggerFilePick('replace')"
            >
              <Upload />
            </Button>
            <Button
              v-if="canAppendMore"
              variant="secondary"
              size="icon-sm"
              class="bg-background/85 backdrop-blur-xs border border-border shadow-xs"
              :title="t('add_a_reference_image')"
              @click.stop="triggerFilePick('append')"
            >
              <Plus />
            </Button>
            <Button
              variant="secondary"
              size="icon-sm"
              class="bg-background/85 backdrop-blur-xs border border-border shadow-xs hover:text-destructive"
              :title="t('remove_current_image')"
              @click.stop="requestRemovePreview(safeActiveIndex)"
            >
              <Trash2 />
            </Button>
          </div>
        </template>
        <div v-else class="flex flex-col items-center gap-1.5 text-xs text-muted-foreground text-center p-4">
          <span>{{ t('no_node_reference_image') }}</span>
          <Button
            variant="outline"
            size="xs"
            @click.stop="triggerFilePick('append')"
          >
            <Upload />
            <span>{{ t('choose_image') }}</span>
          </Button>
        </div>

        <!-- Selected Paste Hint -->
        <div
          v-if="isPreviewFocused"
          class="absolute bottom-1.5 left-1/2 -translate-x-1/2 rounded-md bg-popover/95 border border-primary/40 px-2 py-0.5 text-[11px] text-popover-foreground shadow-sm pointer-events-none whitespace-nowrap"
        >
          {{ t('paste_an_image_here_with_ctrl_v') }}
        </div>

        <input
          ref="fileInputEl"
          type="file"
          accept="image/*"
          class="hidden"
          @click.stop
          @change="onFileChange"
        />
      </div>

      </ContextMenuTrigger>
      <ContextMenuContent :dark="isDark" :data-vpe-owner="owner" data-vpe-overlay class="min-w-[150px]">
        <ContextMenuItem :disabled="llmLoading || hasDiff || !previewSrc" @select="emit('run-tagger')">
          <Tags /><span>{{ t('tagger') }}</span>
        </ContextMenuItem>
      </ContextMenuContent>
      </ContextMenu>

      <!-- Footer Header + Thumbnail Grid -->
      <div class="px-2.5 py-2 flex flex-col gap-2 border-t border-border">
        <div class="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {{ t('node_reference_images') }}
            <span v-if="items.length > 0" class="font-mono text-[11px] opacity-80">
              ({{ items.length }}/{{ MAX_PREVIEW_IMAGES }})
            </span>
          </span>
          <button
            v-if="items.length > 0"
            type="button"
            class="text-[11px] px-1.5 py-0.5 rounded transition-colors cursor-pointer border-0 bg-transparent text-muted-foreground hover:text-destructive"
            :title="t('remove_all_node_reference_images')"
            @click="onClearAllClick"
          >
            {{ t('clear_all') }}
          </button>
        </div>

        <!-- Thumbnail Management Grid (drag to reorder, click to select, × to remove, + to append) -->
        <div v-if="items.length > 0" class="grid grid-cols-4 gap-1.5">
          <div
            v-for="(item, idx) in items"
            :key="item.id"
            draggable="true"
            :class="[
              'group/thumb relative aspect-square rounded-md overflow-hidden border transition-all cursor-pointer bg-muted/60',
              idx === safeActiveIndex
                ? 'border-[var(--vpe-highlight)] ring-1 ring-[var(--vpe-highlight)]'
                : 'border-border opacity-80 hover:opacity-100',
              dragOverIndex === idx && dragFromIndex !== idx && 'ring-2 ring-primary/70 scale-95',
            ]"
            :title="t('image_drag_to_reorder', idx + 1)"
            @click="emit('select-preview', idx)"
            @dragstart="onThumbDragStart(idx, $event)"
            @dragover="onThumbDragOver(idx, $event)"
            @drop="onThumbDrop(idx, $event)"
            @dragend="onThumbDragEnd"
          >
            <img
              :src="resolvePreviewThumbSrc(item, 128)"
              alt=""
              decoding="async"
              loading="lazy"
              class="w-full h-full object-cover block pointer-events-none"
            />
            <button
              type="button"
              class="absolute top-0.5 right-0.5 size-4 rounded-sm bg-black/75 text-white flex items-center justify-center opacity-0 group-hover/thumb:opacity-100 transition-opacity cursor-pointer border-0 p-0"
              :title="t('remove_this_image')"
              @click.stop="requestRemovePreview(idx)"
            >
              <X class="size-2.5" />
            </button>
          </div>

          <button
            v-if="canAppendMore"
            type="button"
            class="aspect-square rounded-md border border-dashed border-border hover:border-ring text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors cursor-pointer bg-muted/30"
            :title="t('add_a_reference_image')"
            @click="triggerFilePick('append')"
          >
            <Plus class="size-4" />
          </button>
        </div>
      </div>
    </Card>

    <!-- Full-Screen Multi-Image Gallery Lightbox -->
    <ImageLightbox
      v-model:open="lightboxOpen"
      :items="items"
      :initial-index="safeActiveIndex"
      :is-dark="isDark"
      @select-index="emit('select-preview', $event)"
    />

    <!-- Confirm Remove Single Preview Dialog -->
    <ConfirmDialog
      v-model:open="removeConfirmOpen"
      :title="t('delete_node_reference_image')"
      :description="
        pendingRemoveIndex !== null
          ? t('permanently_remove_reference_image', pendingRemoveIndex + 1)
          : t('permanently_remove_this_reference_image')
      "
      :confirm-text="t('confirm_deletion')"
      :cancel-text="t('cancel')"
      :destructive="true"
      :is-dark="Boolean(isDark)"
      @confirm="confirmRemovePreview"
    />

    <!-- Confirm Clear All Dialog -->
    <ConfirmDialog
      v-model:open="clearConfirmOpen"
      :title="t('clear_node_reference_images')"
      :description="t('permanently_remove_all_reference_images_from_this', items.length)"
      :confirm-text="t('confirm_clear')"
      :cancel-text="t('cancel')"
      :destructive="true"
      :is-dark="Boolean(isDark)"
      @confirm="emit('clear-all-previews')"
    />

    <!-- Selection Inspector Card -->
    <Card
      :class="[
        'p-3 flex flex-col gap-2.5 shrink-0',
        isSentence ? 'flex-1 min-h-[140px]' : 'flex-initial',
      ]"
    >
      <div class="flex items-center justify-between gap-2 shrink-0">
        <span class="text-xs font-semibold text-foreground">{{ t('selection_inspector') }}</span>
        <Badge :variant="activeSelection ? 'default' : 'secondary'">
          {{ activeSelection ? activeSelection.kindLabel : t('nothing_selected') }}
        </Badge>
      </div>

      <textarea
        ref="tokenEl"
        :value="localTokenValue"
        :disabled="!activeSelection"
        :placeholder="t('click_a_tag_or_sentence_on_the')"
        spellcheck="false"
        :class="[
          'vpe-inspector-token w-full rounded-md border px-2.5 py-1.5 text-xs leading-relaxed font-mono resize-none outline-none transition-colors overflow-y-auto min-h-[44px]',
          activeSelection
            ? 'flex-1 border-dashed border-primary/60 bg-background text-foreground focus:border-solid focus:border-ring focus:ring-1 focus:ring-ring'
            : 'flex-none border-border bg-muted/40 text-muted-foreground cursor-default font-sans',
        ]"
        @input="onTokenInput"
        @compositionstart="emit('composition-start')"
        @compositionend="onCompositionEnd"
      />
      <section v-if="wikiTag" class="flex flex-col gap-2 border-t border-border pt-2 text-xs">
        <div class="flex items-center justify-between gap-1 flex-wrap">
          <span class="font-medium text-muted-foreground">{{ t('wiki_title') }}</span>
          <Button type="button" variant="outline" size="sm" :disabled="wikiBusy"
            @click="loadDescription(wikiTag, true)">
            {{ wikiBusy ? t('wiki_loading') : wikiResult ? t('wiki_refresh') : t('wiki_fetch') }}
          </Button>
        </div>
        <p v-if="wikiError" role="alert" class="text-destructive break-words">{{ wikiError }}</p>
        <template v-if="wikiResult">
          <span role="status" class="text-muted-foreground break-all">{{ t('wiki_saved', wikiResult.raw_tag) }}</span>
          <div class="max-h-56 overflow-y-auto whitespace-pre-wrap break-words leading-relaxed select-text">
            <p v-if="wikiResult.description_zh" class="mb-2">{{ wikiResult.description_zh }}</p>
            <p>{{ wikiResult.description }}</p>
          </div>
        </template>
      </section>
    </Card>
    </div>

    <!-- Status Footer -->
    <div class="shrink-0 pt-2 border-t border-border flex flex-col gap-1 text-[11.5px] text-muted-foreground">
      <div class="group flex items-center gap-1.5 text-foreground min-w-0 py-0.5 -my-0.5">
        <span
          :class="[
            'size-2 rounded-full shrink-0',
            llmLoading ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500',
          ]"
        />
        <span class="truncate flex-1 min-w-0" :title="statusMessage">{{ statusMessage }}</span>
        <button
          v-if="llmLoading"
          type="button"
          class="hidden group-hover:inline-flex focus-visible:inline-flex items-center gap-0.5 shrink-0 h-5 px-1.5 rounded-sm text-[11px] font-medium bg-destructive/15 text-destructive hover:bg-destructive hover:text-destructive-foreground transition-colors cursor-pointer border-0"
          :title="t('cancel_current_model_request')"
          @click="emit('cancel-llm')"
        >
          <X class="size-3" />
          <span>{{ t('cancel') }}</span>
        </button>
      </div>
    </div>
  </aside>
</template>
