<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import type { AutocompleteState } from "@/editor/cmEditor";
import type { DictSearchItem } from "@/types";
import Badge from "@/components/ui/badge/Badge.vue";

interface HighlightSegment {
  text: string;
  match: boolean;
}

const props = defineProps<{
  state: AutocompleteState;
  isDark: boolean;
  replaceUnderscore: boolean;
}>();

const emit = defineEmits<{
  (e: "select", item: DictSearchItem): void;
  (e: "hover", index: number): void;
}>();

const listEl = ref<HTMLDivElement | null>(null);

const MENU_WIDTH = 368;
const MAX_MENU_HEIGHT = 296;

const menuPosition = computed(() => {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const left = Math.max(8, Math.min(Math.round(props.state.anchorLeft), vw - MENU_WIDTH - 8));
  const spaceBelow = vh - props.state.anchorBottom - 10;
  const openAbove = spaceBelow < MAX_MENU_HEIGHT && props.state.anchorTop > spaceBelow;
  if (openAbove) {
    return {
      left: `${left}px`,
      top: `${Math.max(8, Math.round(props.state.anchorTop) - 6)}px`,
      transform: "translateY(-100%)",
    };
  }
  return {
    left: `${left}px`,
    top: `${Math.min(vh - 48, Math.round(props.state.anchorBottom) + 6)}px`,
    transform: "none",
  };
});

function formatTagLabel(rawTag: string): string {
  return props.replaceUnderscore ? rawTag.replace(/_/g, " ") : rawTag;
}

function formatPostCount(count: number): string {
  if (!count || count <= 0) return "";
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${Math.round(count / 1_000)}k`;
  return String(count);
}

/**
 * Split candidate text into highlighted/non-highlighted segments matching the query.
 * Treats spaces and underscores interchangeably so `blue_eye` highlights `blue eye` and vice versa.
 */
function splitHighlightSegments(text: string, query: string): HighlightSegment[] {
  if (!text) return [];
  const q = query.trim();
  if (!q) return [{ text, match: false }];

  const normText = text.toLowerCase().replace(/_/g, " ");
  const normQuery = q.toLowerCase().replace(/_/g, " ");
  const matched = new Array<boolean>(text.length).fill(false);

  // 1. Direct contiguous match (case- and underscore/space-insensitive)
  let foundDirect = false;
  let searchFrom = 0;
  while (searchFrom < normText.length) {
    const idx = normText.indexOf(normQuery, searchFrom);
    if (idx === -1) break;
    foundDirect = true;
    for (let i = idx; i < idx + normQuery.length && i < matched.length; i++) {
      matched[i] = true;
    }
    searchFrom = idx + normQuery.length;
  }

  // 2. Multi-token match (e.g. "long hair" matching "very long blue hair")
  if (!foundDirect) {
    const tokens = normQuery.split(/\s+/).filter(Boolean);
    let foundAnyToken = false;
    for (const tok of tokens) {
      let pos = 0;
      while (pos < normText.length) {
        const idx = normText.indexOf(tok, pos);
        if (idx === -1) break;
        foundAnyToken = true;
        for (let i = idx; i < idx + tok.length && i < matched.length; i++) {
          matched[i] = true;
        }
        pos = idx + tok.length;
      }
    }

    // 3. Subsequence fuzzy match fallback (only when all query chars appear in order)
    if (!foundAnyToken) {
      const compactQuery = normQuery.replace(/\s+/g, "");
      const indices: number[] = [];
      let qi = 0;
      for (let ti = 0; ti < normText.length && qi < compactQuery.length; ti++) {
        if (normText[ti] === compactQuery[qi]) {
          indices.push(ti);
          qi++;
        }
      }
      if (qi === compactQuery.length) {
        for (const idx of indices) {
          matched[idx] = true;
        }
      }
    }
  }

  const segments: HighlightSegment[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = segments[segments.length - 1];
    if (last && last.match === matched[i]) {
      last.text += text[i];
    } else {
      segments.push({ text: text[i], match: matched[i] });
    }
  }
  return segments;
}

watch(
  () => [props.state.open, props.state.activeIndex],
  () => {
    if (!props.state.open) return;
    void nextTick(() => {
      const container = listEl.value;
      if (!container) return;
      const activeEl = container.querySelector<HTMLElement>(
        `[data-ac-index="${props.state.activeIndex}"]`
      );
      activeEl?.scrollIntoView({ block: "nearest" });
    });
  }
);
</script>

<template>
  <Teleport to="body">
    <div
      v-if="state.open && state.items.length > 0"
      data-vpe-autocomplete
      role="listbox"
      :style="menuPosition"
      :class="[
        'vpe-root fixed z-[10065] w-[368px] max-w-[calc(100vw-16px)] rounded-lg border border-border bg-popover text-popover-foreground shadow-lg overflow-hidden select-none',
        isDark && 'dark',
      ]"
      @mousedown.prevent
    >
      <div ref="listEl" class="max-h-[252px] overflow-y-auto p-1 flex flex-col gap-0.5">
        <button
          v-for="(item, idx) in state.items"
          :key="item.norm_key + ':' + idx"
          type="button"
          role="option"
          :data-ac-index="idx"
          :aria-selected="idx === state.activeIndex"
          :class="[
            'w-full px-2 py-1.5 rounded-md text-left flex items-center justify-between gap-2 transition-colors cursor-pointer border-0 outline-none',
            idx === state.activeIndex
              ? 'bg-accent text-accent-foreground'
              : 'bg-transparent text-popover-foreground hover:bg-accent/60 hover:text-accent-foreground',
          ]"
          @mouseenter="emit('hover', idx)"
          @click="emit('select', item)"
        >
          <span class="font-mono text-[12.5px] leading-snug truncate min-w-0 flex-1">
            <template
              v-for="(seg, sIdx) in splitHighlightSegments(formatTagLabel(item.raw_tag), state.query)"
              :key="sIdx"
            >
              <mark
                v-if="seg.match"
                class="bg-[var(--vpe-highlight-soft)] text-[var(--vpe-highlight)] font-semibold rounded-[2px] px-[1px]"
              >{{ seg.text }}</mark>
              <span v-else>{{ seg.text }}</span>
            </template>
          </span>

          <span class="flex items-center gap-1.5 shrink-0 max-w-[46%]">
            <span
              v-if="item.zh_text"
              class="text-[11.5px] text-muted-foreground truncate"
              :title="item.zh_text"
            >
              <template
                v-for="(seg, sIdx) in splitHighlightSegments(item.zh_text, state.query)"
                :key="sIdx"
              >
                <mark
                  v-if="seg.match"
                  class="bg-[var(--vpe-highlight-soft)] text-[var(--vpe-highlight)] font-semibold rounded-[2px] px-[1px]"
                >{{ seg.text }}</mark>
                <span v-else>{{ seg.text }}</span>
              </template>
            </span>
            <Badge
              v-if="item.post_count > 0"
              variant="secondary"
              class="text-[10px] px-1.5 py-0 h-4 font-mono shrink-0 opacity-80"
            >
              {{ formatPostCount(item.post_count) }}
            </Badge>
          </span>
        </button>
      </div>

      <div
        class="px-2.5 py-1 border-t border-border bg-muted/40 flex items-center justify-between gap-2 text-[10.5px] text-muted-foreground"
      >
        <span class="truncate">匹配 “{{ state.query }}”</span>
        <span class="shrink-0">↑↓ 选择 · Tab 补全 · Esc 关闭</span>
      </div>
    </div>
  </Teleport>
</template>
