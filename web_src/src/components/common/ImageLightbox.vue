<script setup lang="ts">
import { useModalOwner } from "../../modal/focus";
import { t } from "@/i18n";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { ChevronLeft, ChevronRight, X } from "@lucide/vue";
import type { VpePreviewItem } from "@/types";
import { resolvePreviewFullSrc, resolvePreviewThumbSrc } from "@/utils/previewHelper";
import Button from "@/components/ui/button/Button.vue";

const props = defineProps<{
  open: boolean;
  items: VpePreviewItem[];
  initialIndex: number;
  isDark?: boolean;
}>();

const emit = defineEmits<{
  (e: "update:open", value: boolean): void;
  (e: "select-index", index: number): void;
}>();

const currentIndex = ref(0);

watch(
  () => [props.open, props.initialIndex, props.items.length] as const,
  ([isOpen, initIdx, len]) => {
    if (isOpen && len > 0) {
      currentIndex.value = Math.max(0, Math.min(initIdx, len - 1));
    }
  },
  { immediate: true }
);

const currentItem = computed(() => props.items[currentIndex.value] ?? null);
const currentSrc = computed(() => resolvePreviewFullSrc(currentItem.value));

function goTo(idx: number) {
  if (props.items.length === 0) return;
  const wrapped = (idx + props.items.length) % props.items.length;
  currentIndex.value = wrapped;
  emit("select-index", wrapped);
}

function close() {
  emit("update:open", false);
}

function onKeydown(e: KeyboardEvent) {
  if (!props.open) return;
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    close();
  } else if (e.key === "ArrowLeft" && props.items.length > 1) {
    e.preventDefault();
    e.stopPropagation();
    goTo(currentIndex.value - 1);
  } else if (e.key === "ArrowRight" && props.items.length > 1) {
    e.preventDefault();
    e.stopPropagation();
    goTo(currentIndex.value + 1);
  }
}

onMounted(() => window.addEventListener("keydown", onKeydown, true));
onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown, true));
const modalOwner = useModalOwner();
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open && currentSrc"
      :data-vpe-owner="modalOwner" data-vpe-overlay
      :class="[
        'vpe-root fixed inset-0 z-[10070] bg-black/85 backdrop-blur-xs flex flex-col items-center justify-center p-6 gap-4',
        isDark !== false && 'dark',
      ]"
      @click.self="close"
    >
      <!-- Top Counter + Close -->
      <div class="relative max-w-[92vw] max-h-[82vh] flex items-center justify-center">
        <img
          :src="currentSrc"
          :alt="t('image', currentIndex + 1)"
          class="max-w-[90vw] max-h-[80vh] w-auto h-auto object-contain rounded-lg border border-border shadow-2xl block bg-background/40"
        />

        <!-- Counter Badge -->
        <div
          v-if="items.length > 1"
          class="absolute top-2.5 left-2.5 rounded-md bg-black/65 text-white px-2 py-0.5 text-xs font-mono border border-white/15 select-none"
        >
          {{ currentIndex + 1 }} / {{ items.length }}
        </div>

        <!-- Close Button -->
        <Button
          variant="secondary"
          size="icon"
          class="absolute -top-3 -right-3 rounded-full shadow-lg border border-border"
          :title="t('close_preview_esc')"
          @click="close"
        >
          <X />
        </Button>

        <!-- Prev / Next Arrows -->
        <Button
          v-if="items.length > 1"
          variant="secondary"
          size="icon"
          class="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-background/85 backdrop-blur-xs border border-border shadow-md opacity-85 hover:opacity-100"
          :title="t('previous_image')"
          @click.stop="goTo(currentIndex - 1)"
        >
          <ChevronLeft />
        </Button>
        <Button
          v-if="items.length > 1"
          variant="secondary"
          size="icon"
          class="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-background/85 backdrop-blur-xs border border-border shadow-md opacity-85 hover:opacity-100"
          :title="t('next_image')"
          @click.stop="goTo(currentIndex + 1)"
        >
          <ChevronRight />
        </Button>
      </div>

      <!-- Bottom Thumbnail Strip -->
      <div
        v-if="items.length > 1"
        class="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-black/60 border border-white/10 max-w-[90vw] overflow-x-auto"
        @click.stop
      >
        <button
          v-for="(item, idx) in items"
          :key="item.id"
          type="button"
          :class="[
            'relative size-11 rounded-md overflow-hidden shrink-0 border-2 transition-all cursor-pointer bg-muted/40 p-0',
            idx === currentIndex
              ? 'border-[var(--vpe-highlight)] opacity-100 scale-105'
              : 'border-transparent opacity-60 hover:opacity-95',
          ]"
          :title="t('image', idx + 1)"
          @click="goTo(idx)"
        >
          <img
            :src="resolvePreviewThumbSrc(item, 128)"
            alt=""
            decoding="async"
            class="w-full h-full object-cover block"
          />
        </button>
      </div>
    </div>
  </Teleport>
</template>
