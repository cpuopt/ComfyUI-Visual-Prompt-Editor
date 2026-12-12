<script setup lang="ts">
import { t } from "@/i18n";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  Image as ImageIcon,
  ZoomIn,
  Upload,
  Plus,
  ExternalLink,
  X,
  Copy,
  ClipboardPaste,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Star,
  Link as LinkIcon,
} from "@lucide/vue";
import { MAX_PREVIEW_IMAGES, type VpePreviewItem } from "@/types";
import { resolvePreviewFullSrc, resolvePreviewThumbSrc } from "@/utils/previewHelper";
import Button from "@/components/ui/button/Button.vue";
import ContextMenu from "@/components/ui/context-menu/ContextMenu.vue";
import ContextMenuTrigger from "@/components/ui/context-menu/ContextMenuTrigger.vue";
import ContextMenuContent from "@/components/ui/context-menu/ContextMenuContent.vue";
import ContextMenuItem from "@/components/ui/context-menu/ContextMenuItem.vue";
import ImageLightbox from "@/components/common/ImageLightbox.vue";
import ConfirmDialog from "@/components/common/ConfirmDialog.vue";

const props = defineProps<{
  selfText: string;
  separator: string;
  previews: VpePreviewItem[];
  activeIndex: number;
  previewStatus: string;
  urlLoading?: boolean;
  editorOpen?: boolean;
}>();

const emit = defineEmits<{
  (e: "update:selfText", value: string): void;
  (e: "update:separator", value: string): void;
  (e: "select-preview", index: number): void;
  (e: "url-append", value: string): void;
  (e: "url-replace", value: string): void;
  (e: "paste-event", event: ClipboardEvent): void;
  (e: "append-file", file: Blob): void;
  (e: "replace-file", file: Blob): void;
  (e: "remove-preview", index: number): void;
  (e: "clear-all-previews"): void;
  (e: "set-cover-preview", index: number): void;
  (e: "request-height", height: number): void;
  (e: "open-editor"): void;
}>();

const localUrl = ref("");
const urlInputEl = ref<HTMLInputElement | null>(null);
const mainAreaEl = ref<HTMLDivElement | null>(null);
const isPreviewFocused = ref(false);
const lightboxOpen = ref(false);
const clearConfirmOpen = ref(false);
const removeConfirmOpen = ref(false);
const pendingRemoveIndex = ref<number | null>(null);

function requestRemovePreview(index: number) {
  if (index < 0 || index >= props.previews.length) return;
  pendingRemoveIndex.value = index;
  removeConfirmOpen.value = true;
}

function confirmRemovePreview() {
  if (pendingRemoveIndex.value === null) return;
  const idx = pendingRemoveIndex.value;
  pendingRemoveIndex.value = null;
  emit("remove-preview", idx);
}
const fileInputEl = ref<HTMLInputElement | null>(null);
const filePickMode = ref<"append" | "replace">("append");
const previewBoxEl = ref<HTMLDivElement | null>(null);
const previewImgEl = ref<HTMLImageElement | null>(null);
const promptHeight = ref(110);
const previewHeight = ref<number | null>(null);
const areaWidth = ref(0);
const areaHeight = ref(0);
const imageAspect = ref(1);
const isHorizontal = ref(false);
let areaResizeObserver: ResizeObserver | null = null;

const safeActiveIndex = computed(() =>
  props.previews.length > 0
    ? Math.max(0, Math.min(props.activeIndex, props.previews.length - 1))
    : 0
);
const activeItem = computed(() => props.previews[safeActiveIndex.value] ?? null);
const previewSrc = computed(() => resolvePreviewFullSrc(activeItem.value));
const previewThumbSrc = computed(() => resolvePreviewThumbSrc(activeItem.value, 384));
const hasMultiple = computed(() => props.previews.length > 1);
const canAppendMore = computed(() => props.previews.length < MAX_PREVIEW_IMAGES);

function evaluateLayoutOrientation() {
  const w = areaWidth.value;
  const h = areaHeight.value;
  if (w <= 0) return;
  const clampedAspect = Math.max(0.45, Math.min(2.2, imageAspect.value));
  const ratioThreshold = Math.max(1.25, Math.min(2.15, 0.95 + clampedAspect * 0.65));
  const idealImgW = Math.min(Math.round(h * clampedAspect), Math.round(w * 0.46));
  const minHorizontalW = Math.max(360, 190 + 8 + idealImgW);
  const enterThresholdW = Math.max(minHorizontalW, Math.round(h * ratioThreshold));
  const exitThresholdW = enterThresholdW - 24;

  if (!isHorizontal.value && w >= enterThresholdW) {
    isHorizontal.value = true;
  } else if (isHorizontal.value && w < exitThresholdW) {
    isHorizontal.value = false;
  }
}

const horizontalPreviewWidth = computed(() => {
  const clampedAspect = Math.max(0.45, Math.min(2.2, imageAspect.value));
  return Math.max(0, Math.min(Math.round(areaHeight.value * clampedAspect),
    Math.round(areaWidth.value * 0.48), areaWidth.value - 198));
});

function onThumbLoad(e: Event) {
  const img = e.target as HTMLImageElement | null;
  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    imageAspect.value = img.naturalWidth / img.naturalHeight;
    evaluateLayoutOrientation();
  }
}

watch(
  () => previewSrc.value,
  (src) => {
    if (!src) {
      imageAspect.value = 1;
      evaluateLayoutOrientation();
    }
  }
);

const hasClipboardContent = ref(true);
const toastText = ref("");
let toastTimer: number | null = null;

function requestHeight(prompt: number, preview: number) {
  const area = mainAreaEl.value;
  if (!area?.parentElement) return;
  const controls = area.parentElement.clientHeight - area.clientHeight;
  const strip = hasMultiple.value && preview > 0 ? 40 : 0;
  emit("request-height", controls + prompt + preview + 26 + strip);
}

function startResizePrompt(e: MouseEvent) {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const startY = e.clientY;
  const startH = mainAreaEl.value?.querySelector("textarea")?.offsetHeight ?? promptHeight.value;
  const onMove = (ev: MouseEvent) => {
    promptHeight.value = Math.max(64, Math.min(520, Math.round(startH + (ev.clientY - startY))));
    if (promptHeight.value > startH) requestHeight(promptHeight.value, 0);
  };
  const onUp = () => {
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
  };
  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);
}

function startResizePreview(e: MouseEvent) {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const startY = e.clientY;
  const startH = previewBoxEl.value?.offsetHeight ?? 0;
  const prompt = mainAreaEl.value?.querySelector("textarea")?.offsetHeight ?? promptHeight.value;
  const onMove = (ev: MouseEvent) => {
    // Keep the visible split when dragging back out of a compressed card.
    promptHeight.value = prompt;
    previewHeight.value = Math.max(0, Math.min(640, Math.round(startH + (ev.clientY - startY))));
    if (previewHeight.value > startH) requestHeight(prompt, previewHeight.value);
  };
  const onUp = () => {
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
  };
  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);
}

function showToast(msg: string) {
  toastText.value = msg;
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastText.value = "";
    toastTimer = null;
  }, 2000);
}

async function probeClipboardOnMenuOpen(open: boolean) {
  if (!open) return;
  try {
    if (navigator.permissions && navigator.clipboard) {
      const status = await navigator.permissions.query({
        name: "clipboard-read" as PermissionName,
      });
      if (status.state === "granted") {
        let found = false;
        if (typeof navigator.clipboard.read === "function") {
          const items = await navigator.clipboard.read();
          found = items.some((it) =>
            it.types.some((t) => t.startsWith("image/") || t === "text/plain" || t === "text/html")
          );
        }
        if (!found && typeof navigator.clipboard.readText === "function") {
          const txt = (await navigator.clipboard.readText()).trim();
          found = txt.length > 0;
        }
        hasClipboardContent.value = found;
        return;
      }
      if (status.state === "denied") {
        hasClipboardContent.value = false;
        return;
      }
    }
  } catch {
    // Fallback: keep enabled so click gesture can request permission
  }
  hasClipboardContent.value = Boolean(navigator.clipboard);
}

function buildPreviewPngBlob(): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    if (previewSrc.value) {
      fetch(previewSrc.value)
        .then((resp) => resp.blob())
        .then(async (blob) => {
          if (blob.type === "image/png") return blob;
          const bitmap = await createImageBitmap(blob);
          const canvas = document.createElement("canvas");
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Canvas unavailable");
          ctx.drawImage(bitmap, 0, 0);
          bitmap.close();
          return await new Promise<Blob>((res, rej) => {
            canvas.toBlob((b) => (b ? res(b) : rej(new Error("PNG encode failed"))), "image/png");
          });
        })
        .then(resolve)
        .catch(() => {
          const imgEl = previewImgEl.value;
          if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
            const canvas = document.createElement("canvas");
            canvas.width = imgEl.naturalWidth;
            canvas.height = imgEl.naturalHeight;
            const ctx = canvas.getContext("2d");
            if (ctx) {
              ctx.drawImage(imgEl, 0, 0);
              canvas.toBlob((b) => {
                if (b) resolve(b);
                else reject(new Error("PNG encode failed"));
              }, "image/png");
              return;
            }
          }
          reject(new Error("Failed to read preview image"));
        });
      return;
    }
    reject(new Error("No preview image"));
  });
}

function onCopyImage() {
  if (!previewSrc.value) return;
  if (
    navigator.clipboard &&
    typeof navigator.clipboard.write === "function" &&
    typeof ClipboardItem !== "undefined"
  ) {
    const pngPromise = buildPreviewPngBlob();
    navigator.clipboard
      .write([new ClipboardItem({ "image/png": pngPromise })])
      .then(() => showToast(t('copied_image')))
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(t('copy_failed', msg.slice(0, 36)));
      });
    return;
  }
  showToast(t('the_browser_blocks_image_copying_in_insecure'));
}

function onCopySourceUrl() {
  const url = activeItem.value?.source_url?.trim();
  if (!url) return;
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    navigator.clipboard
      .writeText(url)
      .then(() => showToast(t('copied_image_link')))
      .catch(() => showToast(t('could_not_copy_image_link')));
  }
}

async function readClipboardAndEmit(mode: "append" | "replace") {
  if (mode === "append" && !canAppendMore.value) {
    showToast(t('up_to_reference_images_are_supported', MAX_PREVIEW_IMAGES));
    return;
  }
  if (!navigator.clipboard) {
    showToast(t('clipboard_access_is_unavailable'));
    return;
  }
  try {
    if (typeof navigator.clipboard.read === "function") {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith("image/"));
        if (imgType) {
          const blob = await item.getType(imgType);
          if (mode === "replace") emit("replace-file", blob);
          else emit("append-file", blob);
          return;
        }
        if (item.types.includes("text/html")) {
          const htmlBlob = await item.getType("text/html");
          const html = await htmlBlob.text();
          const match = html.match(/<img[^>]+src=["'](https?:\/\/[^"']+)["']/i);
          if (match && match[1]) {
            if (mode === "replace") emit("url-replace", match[1]);
            else emit("url-append", match[1]);
            return;
          }
        }
      }
    }
    if (typeof navigator.clipboard.readText === "function") {
      const text = (await navigator.clipboard.readText()).trim();
      if (/^https?:\/\//i.test(text)) {
        if (mode === "replace") emit("url-replace", text);
        else emit("url-append", text);
        return;
      }
    }
    showToast(t('no_image_or_image_link_on_the'));
  } catch {
    showToast(t('could_not_read_clipboard_paste_with_ctrl'));
  }
}

defineExpose({
  clearLocalUrl() {
    localUrl.value = "";
  },
  showToast,
});

function onFetchUrl() {
  const trimmed = localUrl.value.trim();
  if (!trimmed || props.urlLoading) return;
  if (!canAppendMore.value) {
    showToast(t('up_to_reference_images_are_supported', MAX_PREVIEW_IMAGES));
    return;
  }
  emit("url-append", trimmed);
}

function onUrlKeydown(e: KeyboardEvent) {
  if (e.key === "Enter") {
    e.preventDefault();
    onFetchUrl();
  }
}

function onPreviewClick(e: MouseEvent) {
  const target = e.target as HTMLElement | null;
  if (target && target.closest("button, input")) {
    return;
  }
  const el = (e.currentTarget as HTMLElement | null) ?? previewBoxEl.value;
  el?.focus();
}

function triggerFilePick(mode: "append" | "replace") {
  if (mode === "append" && !canAppendMore.value) {
    showToast(t('up_to_reference_images_are_supported', MAX_PREVIEW_IMAGES));
    return;
  }
  filePickMode.value = mode;
  fileInputEl.value?.click();
}

function onFileChange() {
  const f = fileInputEl.value?.files?.[0];
  if (f) {
    if (filePickMode.value === "replace" && props.previews.length > 0) {
      emit("replace-file", f);
    } else {
      emit("append-file", f);
    }
  }
  if (fileInputEl.value) {
    fileInputEl.value.value = "";
  }
}

function stepPreview(delta: number) {
  if (props.previews.length <= 1) return;
  const next = (safeActiveIndex.value + delta + props.previews.length) % props.previews.length;
  emit("select-preview", next);
}

function onPreviewWheel(e: WheelEvent) {
  if (props.previews.length <= 1) return;
  e.preventDefault();
  e.stopPropagation();
  stepPreview(e.deltaY > 0 ? 1 : -1);
}

onMounted(() => {
  if (typeof ResizeObserver !== "undefined" && mainAreaEl.value) {
    areaResizeObserver = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      areaWidth.value = Math.round(rect.width);
      areaHeight.value = Math.round(rect.height);
      evaluateLayoutOrientation();
    });
    areaResizeObserver.observe(mainAreaEl.value);
  }
});

onBeforeUnmount(() => {
  areaResizeObserver?.disconnect();
  if (toastTimer !== null) window.clearTimeout(toastTimer);
});
</script>

<template>
  <div
    class="vpe-root dark w-full h-full min-w-0 min-h-0 flex flex-col gap-1.5 py-0.5 text-foreground select-none"
    @mousedown.stop
  >
    <!-- 1 & 2. Adaptive Main Area: Prompt Textarea + Image Preview -->
    <div
      ref="mainAreaEl"
      :class="[
        'flex-1 min-w-0 min-h-0 flex',
        isHorizontal ? 'flex-row gap-2 items-stretch' : 'flex-col gap-1.5',
      ]"
    >
      <!-- Prompt Textarea -->
      <div
        :class="[
          'flex flex-col min-w-0',
          isHorizontal ? 'flex-1 h-full min-h-0' : 'shrink-0 max-h-[calc(100%-18px)]',
        ]"
      >
        <textarea
          :value="selfText"
          spellcheck="false"
          :placeholder="t('enter_a_prompt_or_select_open_editor')"
          :style="{
            height: isHorizontal ? '100%' : `${promptHeight}px`,
            lineHeight: 'normal',
            fontSize: 'var(--comfy-textarea-font-size, 12px)',
            backgroundColor: 'var(--comfy-input-bg, var(--background))',
          }"
          :class="[
            'w-full rounded-md border border-input px-2.5 py-1.5 font-mono text-foreground placeholder:text-muted-foreground shadow-xs outline-none resize-none overflow-y-auto focus-visible:ring-1 focus-visible:ring-ring select-text',
            isHorizontal ? 'flex-1 min-h-0' : 'min-h-0 shrink',
          ]"
          @input="emit('update:selfText', ($event.target as HTMLTextAreaElement).value)"
          @wheel.stop
        />
        <div
          v-if="!isHorizontal"
          class="h-2.5 -mt-0.5 flex items-center justify-center cursor-ns-resize group/handle shrink-0"
          :title="t('drag_to_resize_the_prompt_field')"
          @mousedown="startResizePrompt"
        >
          <div class="w-8 h-1 rounded-full bg-border group-hover/handle:bg-ring transition-colors" />
        </div>
      </div>

      <!-- Multi-Image Preview Area -->
      <div
        :style="isHorizontal ? { width: `${horizontalPreviewWidth}px` } : undefined"
        :class="[
          'flex flex-col min-w-0 min-h-0 gap-1 overflow-hidden',
          isHorizontal ? 'shrink h-full' : 'flex-1',
        ]"
      >
        <ContextMenu @update:open="probeClipboardOnMenuOpen">
          <ContextMenuTrigger as-child>
            <div
              ref="previewBoxEl"
              tabindex="0"
              :style="!isHorizontal && previewHeight !== null ? { height: `${previewHeight}px` } : undefined"
              :title="previewSrc ? t('click_to_select_then_paste_with_ctrl') : t('click_to_select_then_paste_with_ctrl_309')"
              :class="[
                'group relative w-full min-w-0 min-h-0 rounded-lg border border-dashed border-border bg-muted/40 flex items-center justify-center overflow-hidden cursor-pointer outline-none transition-colors hover:border-ring',
                isPreviewFocused && 'border-solid border-[var(--vpe-highlight)] ring-2 ring-inset ring-[var(--vpe-highlight)] bg-[var(--vpe-highlight-soft)]',
                isHorizontal || previewHeight === null ? 'flex-1' : 'shrink',
              ]"
              @click="onPreviewClick"
              @focus="isPreviewFocused = true"
              @blur="isPreviewFocused = false"
              @paste="emit('paste-event', $event)"
              @wheel="onPreviewWheel"
            >
              <template v-if="previewSrc">
                <img
                  ref="previewImgEl"
                  :src="previewThumbSrc || previewSrc"
                  :alt="t('reference_image', safeActiveIndex + 1)"
                  decoding="async"
                  loading="lazy"
                  class="w-full h-full min-w-0 min-h-0 max-w-full max-h-full object-contain block rounded-sm p-1"
                  @load="onThumbLoad"
                />

                <!-- Multi-image Index Badge -->
                <div
                  v-if="hasMultiple"
                  class="absolute top-1.5 left-1.5 rounded bg-black/65 text-white px-1.5 py-0.5 text-[10px] leading-none font-mono border border-white/15 pointer-events-none"
                >
                  {{ safeActiveIndex + 1 }} / {{ previews.length }}
                </div>

                <!-- Prev / Next Hover Arrows -->
                <button
                  v-if="hasMultiple"
                  type="button"
                  class="absolute left-1 top-1/2 -translate-y-1/2 size-6 rounded-full bg-background/80 hover:bg-background text-foreground border border-border shadow-xs flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                  :title="t('previous_image_141')"
                  @click.stop="stepPreview(-1)"
                >
                  <ChevronLeft class="size-3.5" />
                </button>
                <button
                  v-if="hasMultiple"
                  type="button"
                  class="absolute right-1 top-1/2 -translate-y-1/2 size-6 rounded-full bg-background/80 hover:bg-background text-foreground border border-border shadow-xs flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                  :title="t('next_image_142')"
                  @click.stop="stepPreview(1)"
                >
                  <ChevronRight class="size-3.5" />
                </button>

                <!-- Hover Actions Overlay -->
                <div
                  class="absolute top-1.5 right-1.5 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
                >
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
                </div>
              </template>

              <div
                v-else
                class="flex flex-col items-center justify-center gap-1.5 text-center px-3 py-2 text-muted-foreground"
              >
                <ImageIcon class="size-5 opacity-60" />
                <span class="text-[11.5px] leading-snug">
                  {{ previewStatus || t('click_and_paste_with_ctrl_v_or') }}
                </span>
                <Button
                  variant="outline"
                  size="xs"
                  class="mt-0.5"
                  @click.stop="triggerFilePick('append')"
                >
                  <Upload />
                  <span>{{ t('choose_image') }}</span>
                </Button>
              </div>

              <div
                v-if="toastText"
                class="absolute bottom-1.5 left-1/2 -translate-x-1/2 rounded-md bg-popover/95 border border-border px-2 py-0.5 text-[11px] text-popover-foreground shadow-sm pointer-events-none whitespace-nowrap"
              >
                {{ toastText }}
              </div>
              <div
                v-else-if="isPreviewFocused"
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

          <ContextMenuContent :dark="true" class="min-w-[156px]">
            <ContextMenuItem :disabled="!previewSrc" @select="onCopyImage">
              <Copy />
              <span>{{ t('copy_current_image') }}</span>
            </ContextMenuItem>
            <ContextMenuItem
              v-if="activeItem?.source_url"
              @select="onCopySourceUrl"
            >
              <LinkIcon />
              <span>{{ t('copy_image_link') }}</span>
            </ContextMenuItem>
            <ContextMenuItem
              v-if="hasClipboardContent && canAppendMore"
              @select="readClipboardAndEmit('append')"
            >
              <ClipboardPaste />
              <span>{{ t('paste_as_new_image') }}</span>
            </ContextMenuItem>
            <ContextMenuItem
              v-if="hasClipboardContent && previews.length > 0"
              @select="readClipboardAndEmit('replace')"
            >
              <ClipboardPaste />
              <span>{{ t('paste_over_current_image') }}</span>
            </ContextMenuItem>
            <ContextMenuItem
              v-if="hasMultiple && safeActiveIndex > 0"
              @select="emit('set-cover-preview', safeActiveIndex)"
            >
              <Star />
              <span>{{ t('move_to_first_position') }}</span>
            </ContextMenuItem>
            <div class="h-px bg-border my-1" />
            <ContextMenuItem
              destructive
              :disabled="previews.length === 0"
              @select="requestRemovePreview(safeActiveIndex)"
            >
              <Trash2 />
              <span>{{ hasMultiple ? t('delete_current_image') : t('clear') }}</span>
            </ContextMenuItem>
            <ContextMenuItem
              v-if="hasMultiple"
              destructive
              @select="clearConfirmOpen = true"
            >
              <Trash2 />
              <span>{{ t('clear_all_images', previews.length) }}</span>
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>

        <!-- Compact Filmstrip (only shown when 2+ images exist) -->
        <div
          v-if="hasMultiple && (isHorizontal ? areaHeight >= 56 : areaHeight - promptHeight >= 82)"
          class="flex min-w-0 items-center gap-1 overflow-x-auto py-0.5 shrink-0"
          @wheel.stop
        >
          <div
            v-for="(item, idx) in previews"
            :key="item.id"
            :class="[
              'group/thumb relative size-8 rounded overflow-hidden shrink-0 border transition-all cursor-pointer bg-muted/60',
              idx === safeActiveIndex
                ? 'border-[var(--vpe-highlight)] ring-1 ring-[var(--vpe-highlight)]'
                : 'border-border opacity-75 hover:opacity-100',
            ]"
            :title="t('reference_image', idx + 1)"
            @click.stop="emit('select-preview', idx)"
          >
            <img
              :src="resolvePreviewThumbSrc(item, 96)"
              alt=""
              decoding="async"
              loading="lazy"
              class="w-full h-full object-cover block"
            />
            <button
              type="button"
              class="absolute top-0 right-0 size-3.5 bg-black/75 text-white flex items-center justify-center opacity-0 group-hover/thumb:opacity-100 transition-opacity cursor-pointer border-0 p-0"
              :title="t('remove_this_image')"
              @click.stop="requestRemovePreview(idx)"
            >
              <X class="size-2.5" />
            </button>
          </div>
          <button
            v-if="canAppendMore"
            type="button"
            class="size-8 rounded border border-dashed border-border hover:border-ring text-muted-foreground hover:text-foreground flex items-center justify-center shrink-0 transition-colors cursor-pointer bg-muted/30"
            :title="t('add_a_reference_image')"
            @click.stop="triggerFilePick('append')"
          >
            <Plus class="size-3.5" />
          </button>
        </div>

        <div
          v-if="!isHorizontal"
          class="h-2.5 -mt-0.5 flex items-center justify-center cursor-ns-resize group/handle shrink-0"
          :title="t('drag_to_resize_the_preview')"
          @mousedown="startResizePreview"
        >
          <div class="w-8 h-1 rounded-full bg-border group-hover/handle:bg-ring transition-colors" />
        </div>
      </div>
    </div>

    <!-- 3. Add Image by URL Input (Append-only, not bound to active image) -->
    <div class="flex items-center gap-1.5 shrink-0">
      <input
        ref="urlInputEl"
        v-model="localUrl"
        type="text"
        :disabled="urlLoading || !canAppendMore"
        :placeholder="canAppendMore ? t('enter_an_image_url_to_add_a') : t('limit_reached_images', MAX_PREVIEW_IMAGES)"
        style="background-color: var(--comfy-input-bg, var(--background));"
        :class="[
          'flex-1 min-w-0 h-7 rounded-md border border-input px-2.5 text-xs text-foreground placeholder:text-muted-foreground shadow-xs outline-none focus-visible:ring-1 focus-visible:ring-ring select-text',
          (urlLoading || !canAppendMore) && 'opacity-70 cursor-not-allowed',
        ]"
        @keydown="onUrlKeydown"
      />
      <Button
        variant="secondary"
        size="sm"
        class="h-7 px-2.5 text-xs shrink-0"
        :disabled="!localUrl.trim() || urlLoading || !canAppendMore"
        :title="t('add_a_reference_image_from_a_url')"
        @click="onFetchUrl"
      >
        {{ urlLoading ? t('fetching_image') : t('fetch') }}
      </Button>
    </div>

    <!-- 4. Separator Input Row -->
    <div class="flex items-center gap-2 shrink-0">
      <span class="text-[11px] font-medium text-muted-foreground shrink-0">{{ t('separator') }}</span>
      <input
        type="text"
        :value="separator"
        placeholder=", "
        style="background-color: var(--comfy-input-bg, var(--background));"
        class="flex-1 min-w-0 h-7 rounded-md border border-input px-2 text-xs font-mono text-foreground placeholder:text-muted-foreground shadow-xs outline-none focus-visible:ring-1 focus-visible:ring-ring select-text"
        @input="emit('update:separator', ($event.target as HTMLInputElement).value)"
      />
    </div>

    <!-- 5. Open Editor Button -->
    <Button
      variant="default"
      size="sm"
      class="w-full shrink-0"
      :disabled="editorOpen"
      @click="emit('open-editor')"
    >
      <ExternalLink />
      <span>{{ t('open_editor') }}</span>
    </Button>

    <!-- Full-Screen Multi-Image Gallery Lightbox -->
    <ImageLightbox
      v-model:open="lightboxOpen"
      :items="previews"
      :initial-index="safeActiveIndex"
      :is-dark="true"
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
      :is-dark="true"
      @confirm="confirmRemovePreview"
    />

    <!-- Confirm Clear All Dialog -->
    <ConfirmDialog
      v-model:open="clearConfirmOpen"
      :title="t('clear_node_reference_images')"
      :description="t('permanently_remove_all_reference_images_from_this', previews.length)"
      :confirm-text="t('confirm_clear')"
      :cancel-text="t('cancel')"
      :destructive="true"
      :is-dark="true"
      @confirm="emit('clear-all-previews')"
    />
  </div>
</template>
