<script setup lang="ts">
import { computed } from "vue";
import { Brain } from "@lucide/vue";
import { t } from "@/i18n";
import { effortOptions } from "@/ai/providers";
import type { LlmProvider } from "@/types";
import PluginSelect from "./PluginSelect.vue";

const props = defineProps<{ providers: LlmProvider[]; model: string; disabled?: boolean; modelValue?: string }>();
const emit = defineEmits<{ "update:modelValue": [value: string] }>();
const options = computed(() => effortOptions(props.providers, props.model));
const hint = computed(() => t(!options.value.levels.length ? "effort_unsupported" : options.value.manual ? "effort_manual" : "effort_label"));
const groups = computed(() => options.value.levels.length ? [{
  id: "efforts", label: hint.value, items: options.value.levels.map(value => ({ value, label: value })),
}] : []);
</script>

<template>
  <PluginSelect :aria-label="t('effort_label')" :title="hint" side="top"
    class="shrink-0 data-[size=sm]:h-6 max-w-32 border-0 shadow-none px-1"
    :disabled="disabled || !options.levels.length" :groups="groups"
    :model-value="modelValue && options.levels.includes(modelValue) ? modelValue : ''"
    :options="[{ value: '', label: t(options.levels.length ? 'effort_default' : 'effort_unsupported') }]"
    @update:model-value="emit('update:modelValue', $event)">
    <template #icon><Brain class="size-3.5 text-muted-foreground" /></template>
  </PluginSelect>
</template>
