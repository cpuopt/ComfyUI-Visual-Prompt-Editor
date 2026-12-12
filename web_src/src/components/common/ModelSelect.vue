<script setup lang="ts">
import { computed } from "vue";
import type { LlmProvider } from "@/types";
import { modelGroups, modelLabel } from "@/ai/providers";
import { t } from "@/i18n";
import PluginSelect from "./PluginSelect.vue";

const props = defineProps<{
  modelValue: string;
  providers: LlmProvider[];
  placeholder?: string;
  emptyLabel?: string;
}>();
const emit = defineEmits<{ "update:modelValue": [value: string] }>();
const groups = computed(() => modelGroups(props.providers));
const display = computed(() => props.modelValue
  ? modelLabel(props.providers, props.modelValue) || t("model_unavailable")
  : props.emptyLabel || props.placeholder);
</script>

<template>
  <PluginSelect :model-value="modelValue" :groups="groups" :display-label="display"
    :options="emptyLabel === undefined ? [] : [{ value: '', label: emptyLabel }]"
    @update:model-value="emit('update:modelValue', $event)" />
</template>
