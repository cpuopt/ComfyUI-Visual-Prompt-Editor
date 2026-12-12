<script setup lang="ts" generic="T extends string">
import { computed, type HTMLAttributes } from "vue";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useModalOwner } from "@/modal/focus";
import { cn } from "@/lib/utils";

type Option = { value: T; label: string };
type Group = { id: string; label?: string; url?: string; items: Option[] };
defineOptions({ inheritAttrs: false });
const props = defineProps<{
  modelValue: T;
  options?: Option[];
  groups?: Group[];
  displayLabel?: string;
  disabled?: boolean;
  isDark?: boolean;
  side?: "top" | "bottom";
  class?: HTMLAttributes["class"];
}>();
const emit = defineEmits<{ "update:modelValue": [value: T] }>();
const owner = useModalOwner();
const sections = computed<Group[]>(() => [
  ...(props.options?.length ? [{ id: "options", items: props.options }] : []),
  ...(props.groups ?? []),
]);
const items = computed(() => sections.value.flatMap(group => group.items));
const display = computed(() => props.displayLabel ?? items.value.find(item => item.value === props.modelValue)?.label);
// Reka reserves the empty value. Prefix every value, including the default choice.
function select(value: unknown) {
  const item = items.value.find(i => "v:" + i.value === value);
  if (item) emit("update:modelValue", item.value);
}
</script>

<template>
  <Select :model-value="'v:' + modelValue" :disabled="disabled" @update:model-value="select">
    <SelectTrigger v-bind="$attrs" size="sm"
      :class="cn('min-w-0 cursor-pointer bg-background px-2 py-0 text-xs text-foreground gap-1.5', props.class)"
      @pointerdown.stop @pointerup.stop @mousedown.stop @mouseup.stop @click.stop>
      <slot name="icon" />
      <SelectValue class="min-w-0 flex-1">
        <span class="truncate" :title="display">{{ display }}</span>
      </SelectValue>
    </SelectTrigger>
    <SelectContent :data-vpe-owner="owner" data-vpe-overlay :side="side ?? 'bottom'" :collision-padding="8"
      :class="['vpe-root pointer-events-auto z-[10100] max-h-[min(320px,var(--reka-select-content-available-height))] max-w-[min(440px,calc(100vw-24px))] border-border', isDark && 'dark']"
      @pointerdown.stop @pointerup.stop @mousedown.stop @mouseup.stop @click.stop>
      <SelectGroup v-for="(group,index) in sections" :key="index + ':' + group.id" class="border-t border-border first:border-0">
        <SelectLabel v-if="group.label" class="truncate text-[11px] text-muted-foreground" :title="group.url">{{ group.label }}</SelectLabel>
        <SelectItem v-for="item in group.items" :key="item.value" :value="'v:' + item.value"
          :title="item.label" class="cursor-pointer text-xs data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground">
          <span class="truncate">{{ item.label }}</span>
        </SelectItem>
      </SelectGroup>
    </SelectContent>
  </Select>
</template>
