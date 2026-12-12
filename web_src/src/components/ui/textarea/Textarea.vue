<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch, type HTMLAttributes } from "vue";
import { cn } from "@/lib/utils";

const props = defineProps<{
  modelValue?: string;
  class?: HTMLAttributes["class"];
  placeholder?: string;
  rows?: number;
  disabled?: boolean;
  autoResize?: boolean;
}>();

const emit = defineEmits<{
  (e: "update:modelValue", value: string): void;
}>();

const textareaEl = ref<HTMLTextAreaElement | null>(null);
let resizeObserver: ResizeObserver | null = null;
let lastObservedWidth = 0;

function adjustHeight() {
  if (!props.autoResize) return;
  const el = textareaEl.value;
  if (!el) return;
  el.style.height = "auto";
  if (el.scrollHeight > 0) {
    el.style.height = `${el.scrollHeight}px`;
  }
}

watch(
  () => props.modelValue,
  () => {
    if (props.autoResize) {
      void nextTick(adjustHeight);
    }
  }
);

onMounted(() => {
  if (!props.autoResize || !textareaEl.value) return;
  void nextTick(adjustHeight);
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0;
      if (w > 0 && Math.abs(w - lastObservedWidth) > 0.5) {
        lastObservedWidth = w;
        adjustHeight();
      }
    });
    resizeObserver.observe(textareaEl.value);
  }
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
});

defineExpose({ adjustHeight });
</script>

<template>
  <textarea
    ref="textareaEl"
    :value="props.modelValue"
    :placeholder="props.placeholder"
    :rows="props.rows"
    :disabled="props.disabled"
    :class="
      cn(
        'flex w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-foreground shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        props.autoResize && 'resize-none overflow-hidden',
        props.class
      )
    "
    @input="
      emit('update:modelValue', ($event.target as HTMLTextAreaElement).value);
      adjustHeight();
    "
  />
</template>
