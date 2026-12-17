<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  ListFilter,
  Plus,
  Search,
  Trash2,
} from "@lucide/vue";
import { t } from "@/i18n";
import type { CustomLLMPreset, LLMPresetId } from "@/types";
import Button from "@/components/ui/button/Button.vue";
import PlaceholderAutocomplete from "@/components/common/PlaceholderAutocomplete.vue";

const props = defineProps<{
  open?: boolean;
  isDark?: boolean;
}>();

const emit = defineEmits<{
  (e: "flush-save"): void;
}>();

const presets = defineModel<CustomLLMPreset[]>({ required: true });

const filterMode = ref<"all" | LLMPresetId>("all");
const searchQuery = ref("");
const groupByMode = ref(false);
const activeId = ref<string | null>(null);
const confirmingListDelId = ref<string | null>(null);
const confirmingDetailDel = ref(false);
const nameInputEl = ref<HTMLInputElement | null>(null);
const instInputEl = ref<HTMLTextAreaElement | null>(null);

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) {
      confirmingListDelId.value = null;
      confirmingDetailDel.value = false;
    }
  }
);

const editCount = computed(
  () => presets.value.filter((p) => p.preset_id === "local_rewrite").length
);
const reverseCount = computed(
  () => presets.value.filter((p) => p.preset_id === "image_reverse_infer").length
);

const filteredPresets = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  return presets.value.filter((p) => {
    if (filterMode.value !== "all" && p.preset_id !== filterMode.value) return false;
    if (!q) return true;
    return `${p.name} ${p.system_prompt} ${p.instruction}`.toLowerCase().includes(q);
  });
});

const groupedSections = computed(() => {
  const list = filteredPresets.value;
  if (!groupByMode.value || filterMode.value !== "all") {
    return [{ key: "flat", label: "", mode: null as LLMPresetId | null, items: list }];
  }
  const edits = list.filter((p) => p.preset_id === "local_rewrite");
  const reverses = list.filter((p) => p.preset_id === "image_reverse_infer");
  const sections: Array<{
    key: string;
    label: string;
    mode: LLMPresetId | null;
    items: CustomLLMPreset[];
  }> = [];
  if (edits.length) {
    sections.push({
      key: "local_rewrite",
      label: t("preset_group_edit", edits.length),
      mode: "local_rewrite",
      items: edits,
    });
  }
  if (reverses.length) {
    sections.push({
      key: "image_reverse_infer",
      label: t("preset_group_reverse", reverses.length),
      mode: "image_reverse_infer",
      items: reverses,
    });
  }
  return sections;
});

const activePreset = computed(() =>
  activeId.value ? presets.value.find((p) => p.id === activeId.value) ?? null : null
);

const activeIndexInFiltered = computed(() =>
  activePreset.value
    ? filteredPresets.value.findIndex((p) => p.id === activePreset.value!.id)
    : -1
);

const stepCounterLabel = computed(() => {
  if (!activePreset.value) return "";
  if (activeIndexInFiltered.value >= 0) {
    return `${activeIndexInFiltered.value + 1} / ${filteredPresets.value.length}`;
  }
  const idx = presets.value.findIndex((p) => p.id === activePreset.value!.id);
  return `${idx + 1} / ${presets.value.length}`;
});

function previewText(p: CustomLLMPreset): string {
  const raw = (p.instruction || p.system_prompt || "").replace(/\s+/g, " ").trim();
  return raw || t("preset_empty_preview");
}

function openDetail(id: string) {
  activeId.value = id;
  confirmingListDelId.value = null;
  confirmingDetailDel.value = false;
}

function closeDetail() {
  activeId.value = null;
  confirmingDetailDel.value = false;
}

function stepPreset(delta: -1 | 1) {
  const idx = activeIndexInFiltered.value;
  if (idx < 0) return;
  const next = filteredPresets.value[idx + delta];
  if (next) openDetail(next.id);
}

function addPreset() {
  const id = `preset_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const names = new Set(presets.value.map((p) => p.name));
  let index = 1;
  while (names.has(t("new_preset", String(index)))) index++;
  const mode: LLMPresetId =
    filterMode.value === "image_reverse_infer" ? "image_reverse_infer" : "local_rewrite";
  presets.value.unshift({
    id,
    name: t("new_preset", String(index)),
    preset_id: mode,
    system_prompt: "",
    instruction: "",
  });
  openDetail(id);
  void nextTick(() => {
    nameInputEl.value?.focus();
    nameInputEl.value?.select();
  });
}

function duplicatePreset(id: string) {
  const idx = presets.value.findIndex((p) => p.id === id);
  if (idx < 0) return;
  const src = presets.value[idx];
  const copyId = `preset_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const baseName = src.name.trim() || t("unnamed_preset");
  const copy: CustomLLMPreset = {
    ...src,
    id: copyId,
    name: t("preset_copy_name", baseName),
  };
  presets.value.splice(idx + 1, 0, copy);
  if (activeId.value) {
    openDetail(copyId);
  }
}

function deletePreset(id: string) {
  presets.value = presets.value.filter((p) => p.id !== id);
  confirmingListDelId.value = null;
  confirmingDetailDel.value = false;
  if (activeId.value === id) {
    activeId.value = null;
  }
  emit("flush-save");
}

function setActiveMode(mode: LLMPresetId) {
  if (!activePreset.value) return;
  activePreset.value.preset_id = mode;
}

function clearField(field: "system_prompt" | "instruction") {
  if (!activePreset.value) return;
  activePreset.value[field] = "";
}
</script>

<template>
  <div class="flex-1 min-h-0 flex flex-col overflow-hidden">
    <!-- VIEW 1: Dense 2-Line List View -->
    <div v-if="!activePreset" class="flex-1 min-h-0 flex flex-col gap-2">
      <!-- Top Search + Add -->
      <div class="flex items-center gap-1.5 shrink-0">
        <div class="relative flex-1 min-w-0 flex items-center">
          <Search class="size-3.5 text-muted-foreground absolute left-2.5 pointer-events-none" />
          <input
            v-model="searchQuery"
            type="text"
            :placeholder="t('preset_search_placeholder')"
            class="w-full h-8 pl-8 pr-2.5 rounded-md border border-input bg-card text-xs text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
        </div>
        <Button size="sm" class="h-8 px-2.5 shrink-0" @click="addPreset">
          <Plus class="size-3.5" />
          <span>{{ t("preset_add_short") }}</span>
        </Button>
      </div>

      <!-- Mode Filter Pills + Group Toggle -->
      <div class="flex items-center justify-between gap-1.5 shrink-0">
        <div class="inline-flex items-center gap-1">
          <button
            type="button"
            :class="[
              'inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11.5px] transition-colors cursor-pointer',
              filterMode === 'all'
                ? 'bg-secondary text-foreground border-input font-medium'
                : 'border-border text-muted-foreground hover:text-foreground hover:bg-muted',
            ]"
            @click="filterMode = 'all'"
          >
            <span>{{ t("preset_filter_all") }}</span>
            <span class="tabular-nums opacity-70">{{ presets.length }}</span>
          </button>
          <button
            type="button"
            :class="[
              'inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11.5px] transition-colors cursor-pointer',
              filterMode === 'local_rewrite'
                ? 'bg-secondary text-foreground border-input font-medium'
                : 'border-border text-muted-foreground hover:text-foreground hover:bg-muted',
            ]"
            @click="filterMode = 'local_rewrite'"
          >
            <span class="size-1.5 rounded-full bg-blue-600 dark:bg-blue-400 shrink-0" />
            <span>{{ t("edit") }}</span>
            <span class="tabular-nums opacity-70">{{ editCount }}</span>
          </button>
          <button
            type="button"
            :class="[
              'inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11.5px] transition-colors cursor-pointer',
              filterMode === 'image_reverse_infer'
                ? 'bg-secondary text-foreground border-input font-medium'
                : 'border-border text-muted-foreground hover:text-foreground hover:bg-muted',
            ]"
            @click="filterMode = 'image_reverse_infer'"
          >
            <span class="size-1.5 rounded-full bg-amber-600 dark:bg-amber-400 shrink-0" />
            <span>{{ t("reverse_prompt") }}</span>
            <span class="tabular-nums opacity-70">{{ reverseCount }}</span>
          </button>
        </div>

        <button
          v-if="filterMode === 'all'"
          type="button"
          :title="t('preset_group_by_mode')"
          :class="[
            'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11.5px] transition-colors cursor-pointer shrink-0',
            groupByMode
              ? 'bg-muted text-foreground font-medium'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/70',
          ]"
          @click="groupByMode = !groupByMode"
        >
          <ListFilter class="size-3" />
          <span>{{ t("preset_group_short") }}</span>
        </button>
      </div>

      <!-- Dense Scrollable List -->
      <div class="flex-1 min-h-0 overflow-y-auto rounded-lg border border-border bg-card">
        <div
          v-if="!filteredPresets.length"
          class="flex flex-col items-center justify-center gap-2.5 py-9 px-4 text-center text-xs text-muted-foreground"
        >
          <span>{{ presets.length ? t("preset_no_matches") : t("no_custom_presets") }}</span>
          <Button v-if="!presets.length" size="sm" @click="addPreset">
            <Plus class="size-3.5" />
            <span>{{ t("preset_add_first") }}</span>
          </Button>
        </div>

        <template v-else>
          <template v-for="section in groupedSections" :key="section.key">
            <div
              v-if="section.label"
              class="sticky top-0 z-[2] flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-muted-foreground bg-muted border-b border-border"
            >
              <span
                :class="[
                  'size-1.5 rounded-full shrink-0',
                  section.mode === 'image_reverse_infer'
                    ? 'bg-amber-600 dark:bg-amber-400'
                    : 'bg-blue-600 dark:bg-blue-400',
                ]"
              />
              <span>{{ section.label }}</span>
            </div>

            <div
              v-for="p in section.items"
              :key="p.id"
              :class="[
                'group relative flex flex-col gap-0.5 py-2 pr-2.5 pl-3 border-b border-border last:border-b-0 cursor-pointer transition-colors hover:bg-accent',
              ]"
              @click="openDetail(p.id)"
            >
              <!-- Left 3px semantic bar -->
              <span
                :class="[
                  'absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-sm',
                  p.preset_id === 'image_reverse_infer'
                    ? 'bg-amber-600 dark:bg-amber-400'
                    : 'bg-blue-600 dark:bg-blue-400',
                ]"
              />

              <div class="flex items-center gap-1.5 min-w-0">
                <span
                  :class="[
                    'px-1.5 py-0 rounded text-[11px] font-medium shrink-0 leading-[1.45]',
                    p.preset_id === 'image_reverse_infer'
                      ? 'bg-amber-500/12 text-amber-700 dark:text-amber-400'
                      : 'bg-blue-500/12 text-blue-700 dark:text-blue-400',
                  ]"
                >
                  {{ p.preset_id === "image_reverse_infer" ? t("reverse_prompt") : t("edit") }}
                </span>

                <span
                  class="flex-1 min-w-0 truncate text-[13px] font-medium text-foreground"
                  :title="p.name.trim() || t('unnamed_preset')"
                >
                  {{ p.name.trim() || t("unnamed_preset") }}
                </span>

                <!-- S/U fill chips + drill chevron (hidden on hover or confirming delete) -->
                <div
                  :class="[
                    'items-center gap-0.5 shrink-0',
                    confirmingListDelId === p.id ? 'hidden' : 'inline-flex group-hover:hidden',
                  ]"
                  :title="t('preset_su_tooltip')"
                >
                  <span
                    :class="[
                      'px-1 rounded border font-mono text-[10.5px] leading-[1.35]',
                      p.system_prompt.trim()
                        ? 'border-input bg-muted text-foreground'
                        : 'border-border text-muted-foreground/55',
                    ]"
                  >S</span>
                  <span
                    :class="[
                      'px-1 rounded border font-mono text-[10.5px] leading-[1.35]',
                      p.instruction.trim()
                        ? 'border-input bg-muted text-foreground'
                        : 'border-border text-muted-foreground/55',
                    ]"
                  >U</span>
                  <ChevronRight class="size-3.5 text-muted-foreground ml-0.5" />
                </div>

                <!-- Hover quick actions / Inline delete confirm -->
                <div
                  :class="[
                    'items-center gap-1 shrink-0',
                    confirmingListDelId === p.id ? 'inline-flex' : 'hidden group-hover:inline-flex',
                  ]"
                  @click.stop
                >
                  <template v-if="confirmingListDelId === p.id">
                    <Button
                      variant="destructive"
                      size="xs"
                      class="h-5 px-1.5 text-[11px]"
                      @click="deletePreset(p.id)"
                    >
                      {{ t("preset_confirm_delete_short") }}
                    </Button>
                    <Button
                      variant="outline"
                      size="xs"
                      class="h-5 px-1.5 text-[11px]"
                      @click="confirmingListDelId = null"
                    >
                      {{ t("cancel") }}
                    </Button>
                  </template>
                  <template v-else>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      class="h-6 w-6 text-muted-foreground hover:text-foreground"
                      :title="t('preset_duplicate')"
                      @click="duplicatePreset(p.id)"
                    >
                      <Copy class="size-3" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      class="h-6 w-6 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                      :title="t('delete')"
                      @click="confirmingListDelId = p.id"
                    >
                      <Trash2 class="size-3" />
                    </Button>
                  </template>
                </div>
              </div>

              <div class="truncate pr-3 font-mono text-[11.5px] text-muted-foreground">
                {{ previewText(p) }}
              </div>
            </div>
          </template>
        </template>
      </div>

      <!-- Compact Footer -->
      <div class="flex items-center justify-between text-[11.5px] text-muted-foreground px-0.5 shrink-0">
        <span>{{ t("preset_click_to_edit_hint") }}</span>
        <span class="tabular-nums">{{ t("preset_total_count", presets.length) }}</span>
      </div>
    </div>

    <!-- VIEW 2: Full-Height Drill-Down Detail Editor -->
    <div v-else class="flex-1 min-h-0 flex flex-col gap-2.5">
      <!-- Breadcrumb Navigation Bar -->
      <div class="flex items-center justify-between gap-1 pb-2 border-b border-border shrink-0">
        <button
          type="button"
          class="inline-flex items-center gap-1 px-1.5 py-1 -ml-1 rounded-md text-xs font-medium text-foreground hover:bg-muted transition-colors cursor-pointer"
          @click="closeDetail"
        >
          <ChevronLeft class="size-3.5" />
          <span>{{ t("preset_back_to_list") }}</span>
        </button>

        <div class="flex items-center gap-0.5">
          <span class="text-[11.5px] text-muted-foreground tabular-nums px-1">
            {{ stepCounterLabel }}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            :disabled="activeIndexInFiltered <= 0"
            :title="t('preset_prev')"
            @click="stepPreset(-1)"
          >
            <ChevronLeft class="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            :disabled="activeIndexInFiltered < 0 || activeIndexInFiltered >= filteredPresets.length - 1"
            :title="t('preset_next')"
            @click="stepPreset(1)"
          >
            <ChevronRight class="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            :title="t('preset_duplicate')"
            @click="duplicatePreset(activePreset.id)"
          >
            <Copy class="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            class="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
            :title="t('delete')"
            @click="confirmingDetailDel = true"
          >
            <Trash2 class="size-3.5" />
          </Button>
        </div>
      </div>

      <!-- Detail Body -->
      <div class="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3 pr-0.5">
        <!-- Name + Mode Segmented Control -->
        <div class="flex items-center gap-2 shrink-0">
          <input
            ref="nameInputEl"
            v-model="activePreset.name"
            type="text"
            :placeholder="t('preset_name_e_g_anime_prompt_refinement')"
            class="flex-1 min-w-0 h-8 px-2.5 rounded-md border border-input bg-card text-[13px] font-medium text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
          <div class="inline-flex items-center rounded-md border border-border bg-muted p-0.5 shrink-0">
            <button
              type="button"
              :class="[
                'px-2.5 py-1 rounded-sm text-[11.5px] font-medium transition-colors cursor-pointer',
                activePreset.preset_id === 'local_rewrite'
                  ? 'bg-background text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              ]"
              @click="setActiveMode('local_rewrite')"
            >
              {{ t("edit") }}
            </button>
            <button
              type="button"
              :class="[
                'px-2.5 py-1 rounded-sm text-[11.5px] font-medium transition-colors cursor-pointer',
                activePreset.preset_id === 'image_reverse_infer'
                  ? 'bg-background text-amber-600 dark:text-amber-400 shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              ]"
              @click="setActiveMode('image_reverse_infer')"
            >
              {{ t("reverse_prompt") }}
            </button>
          </div>
        </div>

        <!-- System Prompt Block -->
        <div class="flex-1 min-h-[120px] flex flex-col gap-1">
          <div class="flex items-center justify-between text-[11.5px] text-muted-foreground">
            <label for="vpe-preset-sys" class="font-medium">{{ t("system_prompt") }}</label>
            <div class="flex items-center gap-2 tabular-nums">
              <span>{{ t("preset_char_count", activePreset.system_prompt.length) }}</span>
              <button
                v-if="activePreset.system_prompt"
                type="button"
                class="px-1 py-0.5 rounded hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
                @click="clearField('system_prompt')"
              >
                {{ t("preset_clear_field") }}
              </button>
            </div>
          </div>
          <textarea
            id="vpe-preset-sys"
            v-model="activePreset.system_prompt"
            :placeholder="t('optional_system_prompt')"
            class="flex-1 w-full min-h-[96px] rounded-md border border-input bg-card px-2.5 py-2 font-mono text-[12px] leading-relaxed text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring resize-y"
          />
        </div>

        <!-- User Prompt Block -->
        <div class="flex-1 min-h-[120px] flex flex-col gap-1">
          <div class="flex items-center justify-between text-[11.5px] text-muted-foreground">
            <label for="vpe-preset-inst" class="font-medium">{{ t("user_prompt") }}</label>
            <div class="flex items-center gap-2 tabular-nums">
              <span>{{ t("preset_char_count", activePreset.instruction.length) }}</span>
              <button
                v-if="activePreset.instruction"
                type="button"
                class="px-1 py-0.5 rounded hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
                @click="clearField('instruction')"
              >
                {{ t("preset_clear_field") }}
              </button>
            </div>
          </div>
          <textarea
            id="vpe-preset-inst"
            ref="instInputEl"
            v-model="activePreset.instruction"
            :placeholder="t('user_prompt_template_placeholder')"
            class="flex-1 w-full min-h-[96px] rounded-md border border-input bg-card px-2.5 py-2 font-mono text-[12px] leading-relaxed text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring resize-y"
          />
          <PlaceholderAutocomplete
            v-model="activePreset.instruction"
            :target="instInputEl"
            :is-dark="isDark"
          />
        </div>
      </div>

      <!-- Detail Footer (Mode Hint / Delete Confirm) -->
      <div class="pt-2 border-t border-border flex items-center justify-between gap-2 text-[11.5px] text-muted-foreground shrink-0">
        <template v-if="confirmingDetailDel">
          <span class="text-destructive font-medium">{{ t("preset_confirm_delete_prompt") }}</span>
          <div class="inline-flex items-center gap-1.5">
            <Button variant="destructive" size="xs" @click="deletePreset(activePreset.id)">
              {{ t("delete") }}
            </Button>
            <Button variant="outline" size="xs" @click="confirmingDetailDel = false">
              {{ t("cancel") }}
            </Button>
          </div>
        </template>
        <span v-else class="truncate">
          {{
            activePreset.preset_id === "image_reverse_infer"
              ? t("preset_mode_hint_reverse")
              : t("preset_mode_hint_edit")
          }}
        </span>
      </div>
    </div>
  </div>
</template>
