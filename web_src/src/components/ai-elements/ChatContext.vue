<script setup lang="ts">
import { useModalOwner } from "../../modal/focus";
import { computed, ref } from "vue";
import { CircleGauge } from "@lucide/vue";
import Button from "@/components/ui/button/Button.vue";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Progress } from "@/components/ui/progress";
import type { ChatMessage } from "@/ai/chatApi";
import { t } from "@/i18n";
const props = defineProps<{ messages: ChatMessage[]; isDark?: boolean; windows?: Record<string, number> }>();
const open = ref(false);
const replies = computed(() => props.messages.filter(m => m.role === "assistant"));
const last = computed(() => replies.value.at(-1));
const usage = computed(() => last.value?.usage);
const used = computed(() => last.value?.context_used ?? (usage.value?.input != null && usage.value?.output != null ? usage.value.input + usage.value.output : null));
const limit = computed(() => last.value?.context_limit ?? (last.value?.model ? props.windows?.[last.value.model_ref || last.value.model] : null));
const percent = computed(() => used.value !== null && limit.value && limit.value > 0 ? Math.min(100, used.value / limit.value * 100) : null);
const total = computed(() => {
  const reported = replies.value.filter(m => m.usage?.total != null || (m.usage?.input != null && m.usage?.output != null));
  return reported.length ? reported.reduce((sum, m) => sum + (m.usage!.total ?? m.usage!.input! + m.usage!.output!), 0) : null;
});
const format = (value: number | null | undefined) => value == null ? t("chat_unknown") : value.toLocaleString();
const modalOwner = useModalOwner();
</script>
<template>
  <HoverCard v-model:open="open" :open-delay="100">
    <HoverCardTrigger as-child>
      <Button variant="ghost" size="sm" :title="t('chat_context')" @click="open = !open">
        <CircleGauge /><span>{{ t('chat_context') }} {{ percent === null ? format(last?.context_used ?? usage?.input) : `${percent.toFixed(1)}%` }}</span>
      </Button>
    </HoverCardTrigger>
    <HoverCardContent :data-vpe-owner="modalOwner" :class="['vpe-root w-80 z-[10090] text-foreground border-border', isDark && 'dark']" side="top" align="end">
      <h3 class="text-sm font-medium m-0 mb-2">{{ t('chat_context') }}</h3>
      <Progress v-if="percent !== null" :model-value="percent" :aria-label="t('chat_context')" class="mb-3" />
      <div class="grid grid-cols-2 gap-1.5 text-xs">
        <span class="text-muted-foreground">{{ t('chat_input') }}</span><span class="text-right">{{ format(usage?.input) }}</span>
        <span class="text-muted-foreground">{{ t('chat_output') }}</span><span class="text-right">{{ format(usage?.output) }}</span>
        <span class="text-muted-foreground">{{ t('chat_reasoning_tokens') }}</span><span class="text-right">{{ format(usage?.reasoning) }}</span>
        <span class="text-muted-foreground">{{ t('chat_cached') }}</span><span class="text-right">{{ format(usage?.cached) }}</span>
        <span class="text-muted-foreground">{{ t('chat_window') }}</span><span class="text-right">{{ format(limit && limit > 0 ? limit : null) }}</span>
        <span class="text-muted-foreground">{{ t('chat_cumulative') }}</span><span class="text-right">{{ format(total) }}</span>
      </div>
      <p v-if="replies.some(m => !m.usage)" class="text-xs text-muted-foreground mb-0">{{ t('chat_partial_usage') }}</p>
      <p class="text-xs text-muted-foreground mb-0 leading-relaxed">{{ t('chat_context_hint') }}</p>
      <p v-if="last?.model" class="text-xs text-muted-foreground mb-0 break-all">{{ last.model }}</p>
    </HoverCardContent>
  </HoverCard>
</template>
