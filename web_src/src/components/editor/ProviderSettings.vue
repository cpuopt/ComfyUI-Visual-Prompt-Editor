<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { Plus, RefreshCw, Trash2 } from "@lucide/vue";
import { t } from "@/i18n";
import { cliLabel } from "@/ai/providers";
import type { LlmProvider } from "@/types";
import type { VpeApiClient } from "@/api/client";
import Button from "@/components/ui/button/Button.vue";
import Input from "@/components/ui/input/Input.vue";

import PluginSelect from "@/components/common/PluginSelect.vue";

const props = defineProps<{
  api: VpeApiClient;
  keys: Record<string, string>;
  isDark?: boolean;
  flushSettings: () => Promise<boolean>;
}>();
const providers = defineModel<LlmProvider[]>({ required: true });
const selected = ref("");
const current = computed(() => providers.value.find(p => p.id === selected.value) ?? providers.value[0]);
const isCli = computed(() => !!cliLabel(current.value));
const vision = ref<Record<string, string[]>>({});
const lists = ref<Record<string, string[]>>({});
const query = ref("");
const hint = ref("");
const loading = ref(false);
const deleting = ref(false);
let generation = 0;
const models = computed(() => {
  const p = current.value;
  if (!p) return [];
  return [...new Set([...(lists.value[p.id] ?? []), ...p.models])]
    .filter(m => m.toLowerCase().includes(query.value.trim().toLowerCase()));
});

watch(() => [current.value?.id, current.value?.base_url, current.value?.type] as const, ([id, url, type], [old, previous, oldType]) => {
  if (id === old && url === previous && type === oldType) return;
  generation++;
  query.value = hint.value = "";
  deleting.value = loading.value = false;
}, { flush: "sync" });

function add() {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), n => n.toString(16).padStart(2, "0")).join("");
  providers.value = [...providers.value, { id, name: "", base_url: "", models: [] }];
  selected.value = id;
}
function remove(p: LlmProvider) {
  delete props.keys[p.id];
  delete lists.value[p.id];
  providers.value = providers.value.filter(row => row.id !== p.id);
  selected.value = "";
}
function changeType(p: LlmProvider, value: string) {
  delete lists.value[p.id];
  p.efforts = {};
  delete vision.value[p.id];
  p.type = value === "agy" || value === "codex" ? value : "openai";
}
function changeUrl(p: LlmProvider, url: string) {
  if (p.base_url.trim().replace(/\/+$/, "") !== url.trim().replace(/\/+$/, "")) {
    delete lists.value[p.id];
    p.efforts = {};
  }
  p.base_url = url;
}
async function fetchModels(p: LlmProvider) {
  const seq = ++generation;
  loading.value = true;
  hint.value = "";
  try {
    // The backend only uses a stored key for the provider's saved URL.
    const saved = await props.flushSettings();
    if (seq !== generation) return;
    if (!saved) {
      hint.value = t("could_not_save_220");
      return;
    }
    const { models: ids, efforts, images, vision_models, auth, version } = await props.api.fetchLlmModels(p.base_url.trim(), undefined, p.id);
    if (seq !== generation) return;
    lists.value[p.id] = ids;
    p.efforts = efforts || {};
    if (vision_models) vision.value[p.id] = vision_models;
    const status = p.type === "codex"
      ? [version && "v" + version, auth === "chatgpt" ? "ChatGPT" : auth, t("codex_ready")].filter(Boolean).join(" · ")
      : p.type === "agy" ? t(images ? "agy_ready" : "agy_text") : "";
    hint.value = [status, t("fetched_models", ids.length)].filter(Boolean).join(" · ");
  } catch (error) {
    if (seq === generation) hint.value = error instanceof Error ? error.message : t("fetch_failed");
  } finally {
    if (seq === generation) loading.value = false;
  }
}
function include(p: LlmProvider) {
  if (cliLabel(p)) return;
  const id = query.value.trim();
  if (id && !p.models.includes(id)) p.models.push(id);
  query.value = "";
}
</script>

<template>
  <section class="flex flex-col gap-2 rounded-lg border border-border p-3 text-xs">
    <div class="flex items-center justify-between gap-2">
      <strong>{{ t("provider") }}</strong>
      <Button variant="outline" size="xs" @click="add"><Plus />{{ t("add_provider") }}</Button>
    </div>
    <template v-if="current">
      <div class="flex gap-1 items-center">
        <PluginSelect class="flex-1" :model-value="current.id" :aria-label="t('provider')" :is-dark="isDark"
          :options="providers.map((p,index) => ({ value: p.id, label: (p.name || cliLabel(p) || p.base_url || t('provider') + ' ' + (index + 1)) + ' (' + p.models.length + ')' }))"
          @update:model-value="selected = $event" />
        <Button variant="ghost" size="icon" :aria-label="t('remove_provider')" :title="t('remove_provider')" @click="deleting = !deleting"><Trash2 /></Button>
      </div>
      <div v-if="deleting" class="flex flex-wrap items-center gap-2 text-destructive">
        {{ t("remove_provider_hint") }}
        <Button variant="destructive" size="xs" @click="remove(current)">{{ t("confirm") }}</Button>
        <Button variant="outline" size="xs" @click="deleting = false">{{ t("cancel") }}</Button>
      </div>
      <Input v-model="current.name" :aria-label="t('provider_name')" :placeholder="t('provider_name')" />
      <div class="flex items-center gap-2">
        <span class="text-muted-foreground">{{ t("provider_type") }}</span>
        <PluginSelect class="flex-1" :model-value="current.type ?? 'openai'" :aria-label="t('provider_type')" :is-dark="isDark"
          :disabled="!!(current.models.length || current.base_url || current.key_masked || keys[current.id])"
          :options="[{ value: 'openai', label: t('provider_openai') }, { value: 'agy', label: 'Antigravity CLI (agy)' }, { value: 'codex', label: 'Codex CLI (codex)' }]"
          @update:model-value="changeType(current, $event)" />
      </div>
      <p v-if="isCli" class="m-0 leading-relaxed text-muted-foreground">{{ t(current.type === "codex" ? "codex_hint" : "agy_hint") }}</p>
      <template v-else>
      <label class="flex flex-col gap-1 text-muted-foreground">{{ t("llm_base_url_openai_compatible") }}
        <Input :model-value="current.base_url" placeholder="https://…/v1" @update:model-value="changeUrl(current, String($event))" />
      </label>
      <label class="flex flex-col gap-1 text-muted-foreground">
        {{ t("llm_api_key", current.key_masked || t("not_configured")) }}
        <Input :key="current.id" :model-value="keys[current.id] || ''" type="password" autocomplete="new-password"
          :disabled="!current.base_url.trim()" :placeholder="t('leave_blank_to_keep_the_current_key')"
          @update:model-value="keys[current.id] = String($event)" />
      </label>
      <span v-if="current.key_masked" class="text-[11px] text-muted-foreground">{{ t("url_key_hint") }}</span>
      </template>
      <div class="flex items-center gap-2">
        <Button variant="outline" size="sm" :disabled="loading || (!isCli && !current.base_url.trim())" @click="fetchModels(current)">
          <RefreshCw :class="loading && 'animate-spin'" />{{ t(isCli ? "agy_connect" : "fetch_available_models") }}
        </Button>
        <span class="text-muted-foreground break-all" role="status">{{ hint }}</span>
      </div>
      <strong class="mt-1">{{ t("included_models", current.models.length) }}</strong>
      <div class="flex gap-1">
        <Input v-model="query" class="min-w-0 flex-1" :placeholder="t('model_search')" @keydown.enter.prevent="include(current)" />
        <Button v-if="!isCli" variant="outline" size="sm" :disabled="!query.trim() || current.models.includes(query.trim())" @click="include(current)">{{ t("include_model") }}</Button>
      </div>
      <div v-if="models.length" class="max-h-40 overflow-auto overscroll-contain">
        <label v-for="model in models" :key="model" class="flex cursor-pointer items-center gap-2 rounded px-1 py-1.5 hover:bg-accent">
          <input v-model="current.models" type="checkbox" :value="model" class="accent-primary" />
          <span class="break-all">{{ model }}
            <small v-if="vision[current.id]?.includes(model)" class="ml-1 text-muted-foreground">{{ t("codex_vision") }}</small>
            <small v-if="Array.isArray(current.efforts?.[model])" class="block text-muted-foreground">{{ current.efforts?.[model].join(' · ') || t('effort_unsupported') }}</small>
          </span>
        </label>
      </div>
    </template>
  </section>
</template>
