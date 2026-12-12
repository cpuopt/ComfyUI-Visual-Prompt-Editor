<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { Loader2 } from "@lucide/vue";
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceLine, TraceTitle } from "@/components/ui/trace";
import { t } from "@/i18n";
const props = defineProps<{ text: string; running: boolean; seconds?: number }>();
const open = ref(false);
const touched = ref(false);
watch(() => props.running, running => { if (!touched.value) open.value = running; }, { immediate: true });
const label = computed(() => props.running ? t("chat_reasoning") : t("chat_reasoning_done"));
</script>
<template>
  <Trace class="mb-2">
    <TraceCollapsible :open="open" @update:open="open = $event; touched = true">
      <TraceCollapsibleTrigger class="min-h-8">
        <TraceLine :status="running ? 'running' : undefined">
          <Loader2 v-if="running" class="size-3.5 animate-spin" />
          <TraceTitle class="text-xs">{{ label }}<span v-if="seconds !== undefined"> ({{ seconds.toFixed(1) }}s)</span></TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent><p class="whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground m-0 py-2">{{ text }}</p></TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>
</template>
