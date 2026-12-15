<script setup lang="ts">
import { computed, ref } from "vue";
import { t } from "@/i18n";
import type { TaggerOptions } from "@/api/client";
import ConfirmDialog from "@/components/common/ConfirmDialog.vue";

defineProps<{ isDark: boolean }>();
const emit = defineEmits<{ cancel: []; start: [settings: TaggerOptions] }>();
const storageKey = "vpe_tagger_options";
const fields = [
  ["general_threshold", "tagger_general"],
  ["character_threshold", "tagger_character"],
  ["max_tags", "tagger_limit"],
] as const;

function valid(settings: TaggerOptions) {
  return [settings.general_threshold, settings.character_threshold].every(
    value => Number.isFinite(value) && value >= 0 && value <= 1
  ) && Number.isSafeInteger(settings.max_tags) && settings.max_tags > 0;
}

function readSettings(): TaggerOptions {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (saved && valid(saved)) {
      const { general_threshold, character_threshold, max_tags } = saved;
      return { general_threshold, character_threshold, max_tags };
    }
  } catch { /* Storage may be unavailable. */ }
  return { general_threshold: 0.35, character_threshold: 0.85, max_tags: 50 };
}

const draft = ref(readSettings());
const canStart = computed(() => valid(draft.value));
function start() {
  if (!canStart.value) return;
  try { localStorage.setItem(storageKey, JSON.stringify(draft.value)); } catch { /* Optional persistence. */ }
  emit("start", { ...draft.value });
}
</script>

<template>
  <ConfirmDialog
    open
    :is-dark="isDark"
    :title="t('tagger')"
    :description="t('tagger_hint')"
    :confirm-text="t('tagger_start')"
    :confirm-disabled="!canStart"
    @cancel="emit('cancel')"
    @confirm="start"
  >
    <label v-for="[key, label] in fields" :key="key" class="flex items-center justify-between gap-3 text-sm">
      {{ t(label) }}
      <input
        v-model.number="draft[key]"
        type="number"
        required
        :min="key === 'max_tags' ? 1 : 0"
        :max="key === 'max_tags' ? undefined : 1"
        :step="key === 'max_tags' ? 1 : 0.01"
        class="w-24 rounded-md border border-border bg-background px-2 py-1 text-foreground"
        @keydown.enter.prevent="start"
      />
    </label>
  </ConfirmDialog>
</template>
