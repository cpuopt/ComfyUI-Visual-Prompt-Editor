<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { t } from "@/i18n";
import { useModalOwner } from "@/modal/focus";
import {
  applyPlaceholderSelection,
  filterPlaceholderItems,
  findSlashTrigger,
  type PlaceholderAutocompleteItem,
  type SlashTriggerMatch,
} from "@/utils/placeholderAutocomplete";

const props = defineProps<{
  target: HTMLTextAreaElement | null;
  modelValue: string;
  isDark?: boolean;
  items?: PlaceholderAutocompleteItem[];
}>();

const emit = defineEmits<{
  (e: "update:modelValue", value: string): void;
}>();

const modalOwner = useModalOwner();

const defaultItems = computed<PlaceholderAutocompleteItem[]>(() => [
  {
    value: "{tags}",
    description: t("placeholder_ac_tags_desc"),
    keywords: ["tag", "tags"],
  },
  {
    value: "{prompts}",
    description: t("placeholder_ac_prompts_desc"),
    keywords: ["prompt", "prompts"],
  },
]);

const allItems = computed(() => props.items ?? defaultItems.value);

const open = ref(false);
const activeIndex = ref(0);
const trigger = ref<SlashTriggerMatch | null>(null);
const anchorLeft = ref(0);
const anchorTop = ref(0);
const anchorBottom = ref(0);

const filteredItems = computed(() =>
  trigger.value ? filterPlaceholderItems(allItems.value, trigger.value.query) : []
);

const MENU_WIDTH = 248;
const EST_MENU_HEIGHT = 132;

const menuPosition = computed(() => {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const left = Math.max(8, Math.min(Math.round(anchorLeft.value), vw - MENU_WIDTH - 8));
  const spaceBelow = vh - anchorBottom.value - 8;
  const openAbove = spaceBelow < EST_MENU_HEIGHT && anchorTop.value > spaceBelow;
  if (openAbove) {
    return {
      left: `${left}px`,
      top: `${Math.max(8, Math.round(anchorTop.value) - 6)}px`,
      transform: "translateY(-100%)",
    };
  }
  return {
    left: `${left}px`,
    top: `${Math.min(vh - 48, Math.round(anchorBottom.value) + 6)}px`,
    transform: "none",
  };
});

function measureCaretRect(el: HTMLTextAreaElement, position: number) {
  const rect = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const mirror = document.createElement("div");
  mirror.style.position = "fixed";
  mirror.style.visibility = "hidden";
  mirror.style.pointerEvents = "none";
  mirror.style.top = "-9999px";
  mirror.style.left = "-9999px";
  mirror.style.whiteSpace = "pre-wrap";
  mirror.style.wordWrap = "break-word";
  mirror.style.overflowWrap = "break-word";
  mirror.style.boxSizing = cs.boxSizing;
  mirror.style.width = `${el.clientWidth + (cs.boxSizing === "border-box" ? parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth) : 0)}px`;
  mirror.style.fontFamily = cs.fontFamily;
  mirror.style.fontSize = cs.fontSize;
  mirror.style.fontWeight = cs.fontWeight;
  mirror.style.fontStyle = cs.fontStyle;
  mirror.style.letterSpacing = cs.letterSpacing;
  mirror.style.wordSpacing = cs.wordSpacing;
  mirror.style.lineHeight = cs.lineHeight;
  mirror.style.textTransform = cs.textTransform;
  mirror.style.paddingTop = cs.paddingTop;
  mirror.style.paddingRight = cs.paddingRight;
  mirror.style.paddingBottom = cs.paddingBottom;
  mirror.style.paddingLeft = cs.paddingLeft;
  mirror.style.borderTopWidth = cs.borderTopWidth;
  mirror.style.borderRightWidth = cs.borderRightWidth;
  mirror.style.borderBottomWidth = cs.borderBottomWidth;
  mirror.style.borderLeftWidth = cs.borderLeftWidth;
  mirror.style.borderStyle = "solid";
  mirror.style.tabSize = cs.tabSize;

  mirror.textContent = el.value.slice(0, position);
  const marker = document.createElement("span");
  marker.textContent = "\u200b";
  mirror.appendChild(marker);
  document.body.appendChild(mirror);

  try {
    const lineH = marker.offsetHeight || parseFloat(cs.lineHeight) || 20;
    const rawLeft = rect.left + marker.offsetLeft - el.scrollLeft;
    const rawTop = rect.top + marker.offsetTop - el.scrollTop;
    const clampedLeft = Math.max(rect.left, Math.min(rawLeft, rect.right - 16));
    const clampedTop = Math.max(rect.top, Math.min(rawTop, rect.bottom - lineH));
    anchorLeft.value = clampedLeft;
    anchorTop.value = clampedTop;
    anchorBottom.value = clampedTop + lineH;
  } finally {
    mirror.remove();
  }
}

function close() {
  open.value = false;
  trigger.value = null;
  activeIndex.value = 0;
}

function evaluate(el: HTMLTextAreaElement, onlyWhenOpen = false) {
  if (onlyWhenOpen && !open.value) return;
  const start = el.selectionStart;
  const end = el.selectionEnd;
  if (start === null || end === null || start !== end) {
    close();
    return;
  }
  const match = findSlashTrigger(el.value, start);
  if (!match) {
    close();
    return;
  }
  const candidates = filterPlaceholderItems(allItems.value, match.query);
  if (candidates.length === 0) {
    close();
    return;
  }
  trigger.value = match;
  if (activeIndex.value >= candidates.length) {
    activeIndex.value = 0;
  }
  measureCaretRect(el, match.start);
  open.value = true;
}

function selectItem(item: PlaceholderAutocompleteItem | undefined) {
  const el = props.target;
  const current = trigger.value;
  if (!el || !current || !item) return;
  const { text, caret } = applyPlaceholderSelection(
    el.value,
    current.start,
    current.end,
    item.value
  );
  close();
  emit("update:modelValue", text);
  void nextTick(() => {
    el.focus();
    el.setSelectionRange(caret, caret);
  });
}

function onInput(e: Event) {
  const el = e.target as HTMLTextAreaElement | null;
  if (!el || (e as InputEvent).isComposing) return;
  evaluate(el, false);
}

function onCompositionEnd(e: Event) {
  const el = e.target as HTMLTextAreaElement | null;
  if (!el) return;
  evaluate(el, false);
}

function onCaretMove(e: Event) {
  const el = e.target as HTMLTextAreaElement | null;
  if (!el) return;
  evaluate(el, true);
}

function onKeyup(e: KeyboardEvent) {
  if (["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key)) return;
  const el = e.target as HTMLTextAreaElement | null;
  if (!el) return;
  evaluate(el, true);
}

function onBlur() {
  close();
}

function onScroll() {
  if (open.value && props.target && trigger.value) {
    measureCaretRect(props.target, trigger.value.start);
  }
}

function onWindowKeydown(e: KeyboardEvent) {
  if (!open.value || !props.target || e.target !== props.target) return;
  if (e.isComposing || e.keyCode === 229) return;
  const list = filteredItems.value;
  if (list.length === 0) return;

  if (e.key === "ArrowDown") {
    e.preventDefault();
    e.stopPropagation();
    activeIndex.value = (activeIndex.value + 1) % list.length;
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    e.stopPropagation();
    activeIndex.value = (activeIndex.value - 1 + list.length) % list.length;
  } else if (e.key === "Enter" || e.key === "Tab") {
    e.preventDefault();
    e.stopPropagation();
    selectItem(list[activeIndex.value]);
  } else if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    close();
  }
}

function attach(el: HTMLTextAreaElement) {
  el.addEventListener("input", onInput);
  el.addEventListener("compositionend", onCompositionEnd);
  el.addEventListener("click", onCaretMove);
  el.addEventListener("keyup", onKeyup);
  el.addEventListener("blur", onBlur);
  el.addEventListener("scroll", onScroll);
}

function detach(el: HTMLTextAreaElement) {
  el.removeEventListener("input", onInput);
  el.removeEventListener("compositionend", onCompositionEnd);
  el.removeEventListener("click", onCaretMove);
  el.removeEventListener("keyup", onKeyup);
  el.removeEventListener("blur", onBlur);
  el.removeEventListener("scroll", onScroll);
}

watch(
  () => props.target,
  (next, prev) => {
    if (prev) detach(prev);
    close();
    if (next) attach(next);
  },
  { immediate: true }
);

watch(
  () => props.modelValue,
  (val) => {
    if (open.value && props.target && props.target.value !== val) {
      close();
    }
  }
);

onMounted(() => {
  window.addEventListener("keydown", onWindowKeydown, true);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onWindowKeydown, true);
  if (props.target) detach(props.target);
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open && filteredItems.length > 0"
      data-vpe-placeholder-autocomplete
      :data-vpe-owner="modalOwner"
      data-vpe-overlay
      role="listbox"
      :aria-label="t('placeholder_ac_title')"
      :style="menuPosition"
      :class="[
        'vpe-root fixed z-[10065] w-[248px] max-w-[calc(100vw-16px)] rounded-lg border border-border bg-popover text-popover-foreground shadow-lg overflow-hidden select-none',
        isDark && 'dark',
      ]"
      @mousedown.prevent
    >
      <div class="p-1 flex flex-col gap-0.5">
        <button
          v-for="(item, idx) in filteredItems"
          :key="item.value"
          type="button"
          role="option"
          :aria-selected="idx === activeIndex"
          :class="[
            'w-full px-2 py-1.5 rounded-md text-left flex items-center justify-between gap-2 transition-colors cursor-pointer border-0 outline-none',
            idx === activeIndex
              ? 'bg-accent text-accent-foreground'
              : 'bg-transparent text-popover-foreground hover:bg-accent/60 hover:text-accent-foreground',
          ]"
          @mouseenter="activeIndex = idx"
          @click="selectItem(item)"
        >
          <span class="font-mono text-[12px] font-medium text-foreground shrink-0">
            {{ item.value }}
          </span>
          <span class="text-[11px] text-muted-foreground truncate">
            {{ item.description }}
          </span>
        </button>
      </div>
      <div
        class="px-2 py-1 border-t border-border bg-muted/40 text-[10px] text-muted-foreground truncate"
      >
        {{ t("placeholder_ac_hint") }}
      </div>
    </div>
  </Teleport>
</template>
