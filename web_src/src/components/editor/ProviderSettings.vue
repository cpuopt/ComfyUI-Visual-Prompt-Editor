<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { ChevronLeft, ChevronRight, Plus, RefreshCw, Trash2 } from "@lucide/vue";
import { t } from "@/i18n";
import { cliLabel, isBuiltinCliProvider } from "@/ai/providers";
import type { LlmProvider } from "@/types";
import type { VpeApiClient } from "@/api/client";
import Button from "@/components/ui/button/Button.vue";
import Input from "@/components/ui/input/Input.vue";

const props = defineProps<{
  api: VpeApiClient;
  keys: Record<string, string>;
  isDark?: boolean;
  open?: boolean;
  flushSettings: () => Promise<boolean>;
}>();

const providers = defineModel<LlmProvider[]>({ required: true });

const activeId = ref<string | null>(null);
const query = ref("");
const onlyEnabled = ref(false);
const deleting = ref(false);
const loadingId = ref<string | null>(null);
const hints = ref<Record<string, string>>({});
const statusKinds = ref<Record<string, "ok" | "error">>({});
const vision = ref<Record<string, string[]>>({});
const lists = ref<Record<string, string[]>>({});
const nameInputEl = ref<HTMLInputElement | null>(null);
const generations: Record<string, number> = {};

const builtinProviders = computed(() => {
  const agy = providers.value.filter((p) => p.type === "agy");
  const codex = providers.value.filter((p) => p.type === "codex");
  return [...agy, ...codex];
});

const customProviders = computed(() =>
  providers.value.filter((p) => !isBuiltinCliProvider(p))
);

const orderedProviders = computed(() => [
  ...builtinProviders.value,
  ...customProviders.value,
]);

const activeProvider = computed(() =>
  activeId.value ? providers.value.find((p) => p.id === activeId.value) ?? null : null
);

const activeIndex = computed(() =>
  activeProvider.value
    ? orderedProviders.value.findIndex((p) => p.id === activeProvider.value!.id)
    : -1
);

const isCli = computed(() => isBuiltinCliProvider(activeProvider.value ?? undefined));

const totalEnabledModels = computed(() =>
  providers.value.reduce((sum, p) => sum + p.models.length, 0)
);

const readyCount = computed(() =>
  providers.value.filter((p) => providerDotState(p) === "ok").length
);

const allProviderModels = computed(() => {
  const p = activeProvider.value;
  if (!p) return [];
  return [...new Set([...(lists.value[p.id] ?? []), ...p.models])];
});

const filteredModels = computed(() => {
  const p = activeProvider.value;
  if (!p) return [];
  const q = query.value.trim().toLowerCase();
  return allProviderModels.value.filter((m) => {
    if (onlyEnabled.value && !p.models.includes(m)) return false;
    return !q || m.toLowerCase().includes(q);
  });
});

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) {
      deleting.value = false;
    }
  }
);

watch(
  () => [activeProvider.value?.id, activeProvider.value?.base_url] as const,
  ([id, url], [oldId, oldUrl]) => {
    if (id === oldId && url === oldUrl) return;
    deleting.value = false;
    if (id !== oldId) {
      query.value = "";
      onlyEnabled.value = false;
    }
  },
  { flush: "sync" }
);

function shortHost(url: string): string {
  const clean = url.trim();
  if (!clean) return t("provider_no_url");
  try {
    const u = new URL(clean);
    return u.host + (u.pathname && u.pathname !== "/" && u.pathname !== "/v1" ? u.pathname : "");
  } catch {
    return clean;
  }
}

function displayName(p: LlmProvider): string {
  return p.name.trim() || cliLabel(p) || (p.base_url.trim() ? shortHost(p.base_url) : t("provider_unnamed"));
}

function providerDotState(p: LlmProvider): "ok" | "warn" | "error" | "idle" {
  if (statusKinds.value[p.id] === "error") return "error";
  if (statusKinds.value[p.id] === "ok") return "ok";
  if (isBuiltinCliProvider(p)) {
    return p.models.length > 0 ? "ok" : "idle";
  }
  if (!p.base_url.trim()) return "idle";
  if (p.key_masked || props.keys[p.id]?.trim() || p.models.length > 0) return "ok";
  return "warn";
}

function rowSubtitle(p: LlmProvider): string {
  if (hints.value[p.id]) return hints.value[p.id];
  if (isBuiltinCliProvider(p)) {
    return p.models.length > 0
      ? t("provider_cli_enabled_hint")
      : t("provider_cli_untested_hint");
  }
  const host = shortHost(p.base_url);
  if (!p.base_url.trim()) return host;
  const hasKey = Boolean(p.key_masked || props.keys[p.id]?.trim());
  return hasKey ? `${host} · ${t("provider_key_set")}` : host;
}

function modelPreview(p: LlmProvider): string {
  if (!p.models.length) return "";
  const head = p.models.slice(0, 2).join(" · ");
  return p.models.length > 2 ? `${head} +${p.models.length - 2}` : head;
}

function openDetail(id: string) {
  activeId.value = id;
  query.value = "";
  onlyEnabled.value = false;
  deleting.value = false;
}

function backToOverview() {
  activeId.value = null;
  deleting.value = false;
}

function stepProvider(delta: number) {
  const next = orderedProviders.value[activeIndex.value + delta];
  if (next) openDetail(next.id);
}

function add() {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) =>
    n.toString(16).padStart(2, "0")
  ).join("");
  providers.value = [
    ...providers.value,
    { id, type: "openai", name: "", base_url: "", models: [], efforts: {} },
  ];
  openDetail(id);
  nextTick(() => {
    nameInputEl.value?.focus();
  });
}

function remove(p: LlmProvider) {
  if (isBuiltinCliProvider(p)) return;
  delete props.keys[p.id];
  delete lists.value[p.id];
  delete hints.value[p.id];
  delete statusKinds.value[p.id];
  delete vision.value[p.id];
  providers.value = providers.value.filter((row) => row.id !== p.id);
  activeId.value = null;
  deleting.value = false;
}

function changeUrl(p: LlmProvider, url: string) {
  if (p.base_url.trim().replace(/\/+$/, "") !== url.trim().replace(/\/+$/, "")) {
    delete lists.value[p.id];
    p.efforts = {};
  }
  p.base_url = url;
}

async function fetchModels(p: LlmProvider) {
  if (!isBuiltinCliProvider(p) && !p.base_url.trim()) return;
  const seq = (generations[p.id] ?? 0) + 1;
  generations[p.id] = seq;
  loadingId.value = p.id;
  hints.value[p.id] = "";
  try {
    // The backend only uses a stored key for the provider's saved URL.
    const saved = await props.flushSettings();
    if (generations[p.id] !== seq) return;
    if (!saved) {
      statusKinds.value[p.id] = "error";
      hints.value[p.id] = t("could_not_save_220");
      return;
    }
    const {
      models: ids,
      efforts,
      images,
      vision_models,
      auth,
      version,
    } = await props.api.fetchLlmModels(p.base_url.trim(), undefined, p.id);
    if (generations[p.id] !== seq) return;
    lists.value[p.id] = ids;
    p.efforts = efforts || {};
    if (vision_models) vision.value[p.id] = vision_models;
    const status =
      p.type === "codex"
        ? [version && "v" + version, auth === "chatgpt" ? "ChatGPT" : auth, t("codex_ready")]
            .filter(Boolean)
            .join(" · ")
        : p.type === "agy"
          ? t(images ? "agy_ready" : "agy_text")
          : "";
    statusKinds.value[p.id] = "ok";
    hints.value[p.id] = [status, t("fetched_models", ids.length)].filter(Boolean).join(" · ");
  } catch (error) {
    if (generations[p.id] === seq) {
      statusKinds.value[p.id] = "error";
      hints.value[p.id] = error instanceof Error ? error.message : t("fetch_failed");
    }
  } finally {
    if (generations[p.id] === seq && loadingId.value === p.id) {
      loadingId.value = null;
    }
  }
}

function include(p: LlmProvider) {
  if (isBuiltinCliProvider(p)) return;
  const id = query.value.trim();
  if (id && !p.models.includes(id)) p.models.push(id);
  query.value = "";
}
</script>

<template>
  <section class="flex-1 min-h-0 flex flex-col gap-2.5 text-xs">
    <!-- ==================== LEVEL 1: PROVIDER OVERVIEW ROSTER ==================== -->
    <template v-if="!activeProvider">
      <!-- Compact Summary Strip -->
      <div
        class="shrink-0 flex items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-1.5 text-[11px] text-muted-foreground"
      >
        <span>
          {{ t("provider_summary_total", orderedProviders.length, readyCount) }}
        </span>
        <span class="font-medium text-foreground tabular-nums">
          {{ t("provider_summary_models", totalEnabledModels) }}
        </span>
      </div>

      <!-- Scrollable Roster Groups -->
      <div class="flex-1 min-h-0 overflow-y-auto overscroll-contain flex flex-col gap-3 pr-0.5">
        <!-- Built-in Pinned CLI Providers -->
        <div class="flex flex-col gap-1.5">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1.5">
              <span class="text-[11px] font-semibold text-muted-foreground">
                {{ t("provider_builtin_section") }}
              </span>
              <span
                class="rounded-full bg-muted px-1.5 py-0.2 text-[10px] font-medium text-muted-foreground tabular-nums"
              >
                {{ t("provider_pinned_count", builtinProviders.length) }}
              </span>
            </div>
            <span class="text-[10px] text-muted-foreground/80 truncate">
              {{ t("provider_builtin_desc") }}
            </span>
          </div>

          <div class="rounded-lg border border-border bg-card overflow-hidden divide-y divide-border">
            <div
              v-for="p in builtinProviders"
              :key="p.id"
              role="button"
              tabindex="0"
              class="flex items-center gap-2 px-2.5 py-2 cursor-pointer transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:bg-muted/60"
              @click="openDetail(p.id)"
              @keydown.enter.prevent="openDetail(p.id)"
            >
              <span
                :class="[
                  'size-2 rounded-full shrink-0',
                  providerDotState(p) === 'ok'
                    ? 'bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,0.16)]'
                    : providerDotState(p) === 'error'
                      ? 'bg-destructive'
                      : 'bg-muted-foreground/40',
                ]"
              />
              <div class="flex-1 min-w-0 flex flex-col gap-0.5">
                <div class="flex items-center gap-1.5 min-w-0">
                  <span class="text-xs font-medium text-foreground truncate">
                    {{ displayName(p) }}
                  </span>
                  <span
                    class="shrink-0 rounded border border-border bg-muted px-1 py-0 text-[10px] leading-4 text-muted-foreground"
                  >
                    {{ t("provider_builtin_badge") }}
                  </span>
                </div>
                <span
                  :class="[
                    'text-[11px] truncate',
                    statusKinds[p.id] === 'error' ? 'text-destructive' : 'text-muted-foreground',
                  ]"
                >
                  {{ rowSubtitle(p) }}
                </span>
                <span
                  v-if="p.models.length"
                  class="text-[10.5px] font-mono text-muted-foreground/85 truncate"
                >
                  {{ modelPreview(p) }}
                </span>
              </div>

              <div class="flex items-center gap-1 shrink-0">
                <span
                  :class="[
                    'rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums',
                    p.models.length
                      ? 'bg-blue-500/12 text-blue-600 dark:text-blue-400'
                      : 'bg-muted text-muted-foreground',
                  ]"
                >
                  {{ t("provider_model_count", p.models.length) }}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  class="size-6 text-muted-foreground hover:text-foreground"
                  :disabled="loadingId === p.id"
                  :title="t('agy_connect')"
                  @click.stop="fetchModels(p)"
                >
                  <RefreshCw :class="['size-3', loadingId === p.id && 'animate-spin']" />
                </Button>
                <ChevronRight class="size-3.5 text-muted-foreground/70" />
              </div>
            </div>
          </div>
        </div>

        <!-- Custom OpenAI-Compatible Providers -->
        <div class="flex flex-col gap-1.5">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1.5">
              <span class="text-[11px] font-semibold text-muted-foreground">
                {{ t("provider_custom_section") }}
              </span>
              <span
                class="rounded-full bg-muted px-1.5 py-0.2 text-[10px] font-medium text-muted-foreground tabular-nums"
              >
                {{ customProviders.length }}
              </span>
            </div>
            <Button variant="outline" size="xs" class="h-6 px-2 text-[11px]" @click="add">
              <Plus class="size-3" />
              <span>{{ t("add_api_provider") }}</span>
            </Button>
          </div>

          <div
            v-if="customProviders.length"
            class="rounded-lg border border-border bg-card overflow-hidden divide-y divide-border"
          >
            <div
              v-for="p in customProviders"
              :key="p.id"
              role="button"
              tabindex="0"
              class="flex items-center gap-2 px-2.5 py-2 cursor-pointer transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:bg-muted/60"
              @click="openDetail(p.id)"
              @keydown.enter.prevent="openDetail(p.id)"
            >
              <span
                :class="[
                  'size-2 rounded-full shrink-0',
                  providerDotState(p) === 'ok'
                    ? 'bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,0.16)]'
                    : providerDotState(p) === 'warn'
                      ? 'bg-amber-500'
                      : providerDotState(p) === 'error'
                        ? 'bg-destructive'
                        : 'bg-muted-foreground/40',
                ]"
              />
              <div class="flex-1 min-w-0 flex flex-col gap-0.5">
                <span class="text-xs font-medium text-foreground truncate">
                  {{ displayName(p) }}
                </span>
                <span
                  :class="[
                    'text-[11px] font-mono truncate',
                    statusKinds[p.id] === 'error' ? 'text-destructive font-sans' : 'text-muted-foreground',
                  ]"
                >
                  {{ rowSubtitle(p) }}
                </span>
                <span
                  v-if="p.models.length"
                  class="text-[10.5px] font-mono text-muted-foreground/85 truncate"
                >
                  {{ modelPreview(p) }}
                </span>
              </div>

              <div class="flex items-center gap-1 shrink-0">
                <span
                  :class="[
                    'rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums',
                    p.models.length
                      ? 'bg-blue-500/12 text-blue-600 dark:text-blue-400'
                      : 'bg-muted text-muted-foreground',
                  ]"
                >
                  {{ t("provider_model_count", p.models.length) }}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  class="size-6 text-muted-foreground hover:text-foreground"
                  :disabled="loadingId === p.id || !p.base_url.trim()"
                  :title="t('fetch_available_models')"
                  @click.stop="fetchModels(p)"
                >
                  <RefreshCw :class="['size-3', loadingId === p.id && 'animate-spin']" />
                </Button>
                <ChevronRight class="size-3.5 text-muted-foreground/70" />
              </div>
            </div>
          </div>

          <div
            v-else
            class="rounded-lg border border-dashed border-border bg-card/40 px-3 py-4 text-center text-[11px] text-muted-foreground"
          >
            {{ t("provider_custom_empty") }}
          </div>
        </div>
      </div>
    </template>

    <!-- ==================== LEVEL 2: PROVIDER DETAIL VIEW ==================== -->
    <template v-else>
      <!-- Top Breadcrumb & Stepper -->
      <div class="shrink-0 flex items-center justify-between gap-1.5 pb-2 border-b border-border">
        <button
          type="button"
          class="min-w-0 inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-xs font-semibold text-foreground hover:bg-muted transition-colors cursor-pointer"
          @click="backToOverview"
        >
          <ChevronLeft class="size-3.5 shrink-0 text-muted-foreground" />
          <span class="truncate">{{ displayName(activeProvider) }}</span>
          <span
            v-if="isCli"
            class="shrink-0 rounded border border-border bg-muted px-1 py-0 text-[10px] font-normal leading-4 text-muted-foreground"
          >
            {{ t("provider_builtin_badge") }}
          </span>
        </button>

        <div class="flex items-center gap-0.5 shrink-0">
          <span class="text-[11px] text-muted-foreground tabular-nums mr-1">
            {{ activeIndex + 1 }} / {{ orderedProviders.length }}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            class="size-6"
            :disabled="activeIndex <= 0"
            :title="t('provider_prev')"
            @click="stepProvider(-1)"
          >
            <ChevronLeft class="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            class="size-6"
            :disabled="activeIndex < 0 || activeIndex >= orderedProviders.length - 1"
            :title="t('provider_next')"
            @click="stepProvider(1)"
          >
            <ChevronRight class="size-3.5" />
          </Button>
          <Button
            v-if="!isCli"
            variant="ghost"
            size="icon-sm"
            class="size-6 text-muted-foreground hover:text-destructive"
            :aria-label="t('remove_provider')"
            :title="t('remove_provider')"
            @click="deleting = !deleting"
          >
            <Trash2 class="size-3.5" />
          </Button>
        </div>
      </div>

      <!-- Inline Delete Confirmation (Custom Providers Only) -->
      <div
        v-if="deleting && !isCli"
        class="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive"
      >
        <span>{{ t("remove_provider_hint") }}</span>
        <div class="flex items-center gap-1.5">
          <Button variant="destructive" size="xs" class="h-6 px-2 text-[11px]" @click="remove(activeProvider)">
            {{ t("confirm") }}
          </Button>
          <Button variant="outline" size="xs" class="h-6 px-2 text-[11px]" @click="deleting = false">
            {{ t("cancel") }}
          </Button>
        </div>
      </div>

      <!-- Built-in CLI Connection Banner -->
      <div
        v-if="isCli"
        class="shrink-0 rounded-lg border border-border bg-muted/40 p-2.5 flex flex-col gap-1.5"
      >
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <span
              :class="[
                'size-2 rounded-full shrink-0',
                providerDotState(activeProvider) === 'ok'
                  ? 'bg-emerald-500'
                  : providerDotState(activeProvider) === 'error'
                    ? 'bg-destructive'
                    : 'bg-muted-foreground/40',
              ]"
            />
            <span
              :class="[
                'text-[11.5px] font-medium truncate',
                statusKinds[activeProvider.id] === 'error' ? 'text-destructive' : 'text-foreground',
              ]"
              role="status"
            >
              {{ rowSubtitle(activeProvider) }}
            </span>
          </div>
          <Button
            variant="outline"
            size="xs"
            class="h-6 px-2 text-[11px] shrink-0"
            :disabled="loadingId === activeProvider.id"
            @click="fetchModels(activeProvider)"
          >
            <RefreshCw :class="['size-3', loadingId === activeProvider.id && 'animate-spin']" />
            <span>{{ t("agy_connect") }}</span>
          </Button>
        </div>
        <p class="m-0 text-[11px] leading-relaxed text-muted-foreground">
          {{ t(activeProvider.type === "codex" ? "codex_hint" : "agy_hint") }}
        </p>
      </div>

      <!-- Custom OpenAI-Compatible Form -->
      <div v-else class="shrink-0 flex flex-col gap-2">
        <div class="flex flex-col gap-1">
          <div class="flex items-center justify-between text-[11px] text-muted-foreground">
            <label :for="`vpe-provider-name-${activeProvider.id}`">{{ t("provider_name") }}</label>
            <span class="text-[10px] opacity-80">{{ t("provider_openai") }}</span>
          </div>
          <input
            :id="`vpe-provider-name-${activeProvider.id}`"
            ref="nameInputEl"
            v-model="activeProvider.name"
            type="text"
            :aria-label="t('provider_name')"
            :placeholder="t('provider_name')"
            class="h-7 w-full rounded-md border border-input bg-card px-2 text-xs text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
        </div>

        <label class="flex flex-col gap-1 text-[11px] text-muted-foreground">
          <span>{{ t("llm_base_url_openai_compatible") }}</span>
          <Input
            :model-value="activeProvider.base_url"
            class="h-7 text-xs font-mono"
            placeholder="https://…/v1"
            @update:model-value="changeUrl(activeProvider, String($event))"
          />
        </label>

        <div class="flex flex-col gap-1">
          <div class="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>{{ t("llm_api_key", activeProvider.key_masked || t("not_configured")) }}</span>
          </div>
          <div class="flex items-center gap-1.5">
            <Input
              :key="activeProvider.id"
              :model-value="keys[activeProvider.id] || ''"
              type="password"
              autocomplete="new-password"
              class="h-7 min-w-0 flex-1 text-xs font-mono"
              :disabled="!activeProvider.base_url.trim()"
              :placeholder="t('leave_blank_to_keep_the_current_key')"
              @update:model-value="keys[activeProvider.id] = String($event)"
            />
            <Button
              variant="outline"
              size="xs"
              class="h-7 px-2 text-[11px] shrink-0"
              :disabled="loadingId === activeProvider.id || !activeProvider.base_url.trim()"
              @click="fetchModels(activeProvider)"
            >
              <RefreshCw :class="['size-3', loadingId === activeProvider.id && 'animate-spin']" />
              <span>{{ t("fetch_available_models") }}</span>
            </Button>
          </div>
          <span
            v-if="hints[activeProvider.id]"
            :class="[
              'text-[11px] break-all',
              statusKinds[activeProvider.id] === 'error' ? 'text-destructive' : 'text-muted-foreground',
            ]"
            role="status"
          >
            {{ hints[activeProvider.id] }}
          </span>
          <span v-else-if="activeProvider.key_masked" class="text-[10.5px] text-muted-foreground">
            {{ t("url_key_hint") }}
          </span>
        </div>
      </div>

      <!-- Model Picker (Takes Remaining Height) -->
      <div class="flex-1 min-h-0 flex flex-col gap-1.5 border-t border-border pt-2">
        <div class="flex items-center justify-between gap-2 shrink-0">
          <span class="text-xs font-semibold text-foreground tabular-nums">
            {{ t("included_models", activeProvider.models.length) }}
            <span v-if="allProviderModels.length" class="font-normal text-muted-foreground">
              / {{ allProviderModels.length }}
            </span>
          </span>
          <div class="inline-flex items-center gap-1">
            <button
              type="button"
              :class="[
                'rounded px-1.5 py-0.5 text-[11px] transition-colors cursor-pointer',
                !onlyEnabled
                  ? 'bg-blue-500/12 text-blue-600 dark:text-blue-400 font-medium'
                  : 'text-muted-foreground hover:text-foreground',
              ]"
              @click="onlyEnabled = false"
            >
              {{ t("provider_filter_all") }}
            </button>
            <button
              type="button"
              :class="[
                'rounded px-1.5 py-0.5 text-[11px] transition-colors cursor-pointer',
                onlyEnabled
                  ? 'bg-blue-500/12 text-blue-600 dark:text-blue-400 font-medium'
                  : 'text-muted-foreground hover:text-foreground',
              ]"
              @click="onlyEnabled = true"
            >
              {{ t("provider_filter_enabled") }}
            </button>
          </div>
        </div>

        <div class="flex items-center gap-1.5 shrink-0">
          <Input
            v-model="query"
            class="h-7 min-w-0 flex-1 text-xs"
            :placeholder="isCli ? t('provider_cli_model_search') : t('model_search')"
            @keydown.enter.prevent="include(activeProvider)"
          />
          <Button
            v-if="!isCli"
            variant="outline"
            size="xs"
            class="h-7 px-2 text-[11px] shrink-0"
            :disabled="!query.trim() || activeProvider.models.includes(query.trim())"
            @click="include(activeProvider)"
          >
            {{ t("include_model") }}
          </Button>
        </div>

        <div
          class="flex-1 min-h-0 overflow-y-auto overscroll-contain rounded-lg border border-border bg-card p-1 flex flex-col gap-0.5"
        >
          <template v-if="filteredModels.length">
            <label
              v-for="model in filteredModels"
              :key="model"
              class="flex cursor-pointer items-start gap-2 rounded-md px-1.5 py-1.5 hover:bg-muted/70 transition-colors"
            >
              <input
                v-model="activeProvider.models"
                type="checkbox"
                :value="model"
                class="mt-0.5 accent-primary cursor-pointer"
              />
              <span class="min-w-0 flex-1 break-all font-mono text-[11.5px] leading-snug text-foreground">
                {{ model }}
                <small
                  v-if="vision[activeProvider.id]?.includes(model)"
                  class="ml-1 rounded bg-emerald-500/15 px-1 py-0 font-sans text-[10px] text-emerald-600 dark:text-emerald-400"
                >
                  {{ t("codex_vision") }}
                </small>
                <small
                  v-if="Array.isArray(activeProvider.efforts?.[model])"
                  class="block font-sans text-[10.5px] text-muted-foreground mt-0.5"
                >
                  {{ activeProvider.efforts?.[model].join(" · ") || t("effort_unsupported") }}
                </small>
              </span>
            </label>
          </template>
          <div
            v-else
            class="flex-1 flex items-center justify-center p-4 text-center text-[11px] text-muted-foreground"
          >
            {{ isCli ? t("provider_cli_models_empty") : t("provider_openai_models_empty") }}
          </div>
        </div>
      </div>
    </template>
  </section>
</template>
