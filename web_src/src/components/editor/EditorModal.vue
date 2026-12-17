<script setup lang="ts">
import { t } from "@/i18n";
import { diffWords } from "diff";
import { effortOptions, providersFor, modelLabel } from "@/ai/providers";
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from "vue";
import { promptContext, readPromptKey } from "@/ai/promptContext";
import { useModalFocus } from "../../modal/focus";
import {
  Undo2,
  Redo2,
  PanelLeftClose,
  PanelLeftOpen,
  EyeOff,
  Rows3,
  Columns2,
  RefreshCw,
  Sparkles,
  Sun,
  Moon,
  Settings,
  X,
  Minus,
  Plus,
  Ban,
  Maximize2,
  Minimize2,
  Star,
} from "@lucide/vue";
import { createNodeSession, type NodeSession } from "@/ai/nodeSession";
import type { TaggerOptions, VpeApiClient } from "@/api/client";
import TaggerDialog from "./TaggerDialog.vue";
import {
  type ActiveSelectionInfo,
  type AutocompleteState,
  VisualPromptCmEditor,
} from "@/editor/cmEditor";
import { CommitTracker } from "@/editor/stateMachine";
import { parsePromptCst } from "@/parser/cst";
import {
  formatNaturalLanguageOneSentencePerLine,
  formatPromptText,
} from "@/parser/formatter";
import { TranslationController, type TranslationViewState } from "@/translation/controller";
import {
  MAX_PREVIEW_IMAGES,
  type CustomLLMPreset,
  type EditorAppearanceConfig,
  type FavoriteItem,
  type LLMPresetId,
  type PublicConfig,
  type TranslationDisplayMode,
  type VpeModalBounds,
  type VpePreviewCollection,
  type VpePreviewItem,
} from "@/types";
import {
  createPreviewId,
  getActivePreviewItem,
  normalizePreviewCollection,
} from "@/utils/previewHelper";
import Button from "@/components/ui/button/Button.vue";
import SimpleTooltip from "@/components/ui/tooltip/SimpleTooltip.vue";
import ResizablePanelGroup from "@/components/ui/resizable/ResizablePanelGroup.vue";
import ResizablePanel from "@/components/ui/resizable/ResizablePanel.vue";
import ResizableHandle from "@/components/ui/resizable/ResizableHandle.vue";
import LeftRail from "./LeftRail.vue";
import AiCommandDock from "./AiCommandDock.vue";
import SettingsDrawer from "./SettingsDrawer.vue";
import PromptAutocomplete from "./PromptAutocomplete.vue";
import FavoritesManager from "./FavoritesManager.vue";
import ConfirmDialog from "@/components/common/ConfirmDialog.vue";
import { normalizeFavoriteContent } from "@/utils/favoritesSort";

const THEME_STORAGE_KEY = "vpe_modal_theme";
const VIEWPORT_MARGIN = 8;
const MIN_SHELL_WIDTH = 640;
const MIN_SHELL_HEIGHT = 440;
const DOUBLE_FORMAT_WINDOW_MS = 2000;

const props = defineProps<{
  aiSession?: NodeSession;
  api: VpeApiClient;
  initialText: string;
  previewCollection: VpePreviewCollection;
  tagOnOpen?: boolean;
  initialBounds?: VpeModalBounds | null;
  initialTranslationMode?: TranslationDisplayMode;
  dictKeys: Set<string>;
  config: PublicConfig;
  onTextSync: (newText: string) => void;
  onPreviewCollectionChange?: (collection: VpePreviewCollection) => void;
  onBoundsChange?: (bounds: VpeModalBounds) => void;
  onTranslationModeChange?: (mode: TranslationDisplayMode) => void;
  onConfigUpdated: (cfg: PublicConfig) => void;
  onDictSynced: () => Promise<void>;
  onClose: () => void;
}>();

const config = ref<PublicConfig>(props.config);
const previewCollectionRef = ref<VpePreviewCollection>(
  normalizePreviewCollection(props.previewCollection.items, props.previewCollection.active_index)
);
const dictKeysRef = ref<Set<string>>(props.dictKeys);
const ai = props.aiSession ?? createNodeSession(props.api);
const { statusMessage, activePreset, modelOverrides, efforts, aiApplyMode, activeCustomPreset,
  instruction, useNodePreview, tempImageUri, activeDiff, appendPreviewTranslation,
  appendPreviewTranslating, llmLoading, activeSystemPrompt, copilot, chatMode } = ai;
if (!llmLoading.value) statusMessage.value = ai.lastError || (activeDiff.value ? t('ai_response_ready_for_review') : t('ready'));
const isDark = ref(false);
try {
  isDark.value = localStorage.getItem(THEME_STORAGE_KEY) === "dark";
} catch {
  isDark.value = false;
}

// Header & Translation state
const canUndo = ref(false);
const canRedo = ref(false);
const transMode = ref<TranslationDisplayMode>(props.initialTranslationMode ?? "interleaved");
const translationError = ref<string | null>(null);

// Selection & AI Dock state
const activeSelection = ref<ActiveSelectionInfo | null>(null);
const floatingToolbarPos = ref({ x: 0, y: 0, visible: false });
const autocompleteState = ref<AutocompleteState>({
  open: false,
  mode: "dict",
  query: "",
  from: 0,
  to: 0,
  items: [],
  favoriteItems: [],
  activeIndex: 0,
  anchorLeft: 0,
  anchorTop: 0,
  anchorBottom: 0,
});
const favorites = ref<FavoriteItem[]>([]);
const favoritesManagerOpen = ref(false);
const unfavoriteConfirmOpen = ref(false);
const pendingUnfavoriteItem = ref<FavoriteItem | null>(null);

const favoritesByNormalizedContent = computed(() => {
  const map = new Map<string, FavoriteItem>();
  for (const it of favorites.value) {
    map.set(normalizeFavoriteContent(it.content), it);
  }
  return map;
});

const activeSelectionFavorite = computed<FavoriteItem | null>(() => {
  const raw = activeSelection.value?.rawText;
  if (!raw) return null;
  const norm = normalizeFavoriteContent(raw);
  if (!norm) return null;
  return favoritesByNormalizedContent.value.get(norm) ?? null;
});

async function loadFavorites() {
  try {
    favorites.value = await props.api.listFavorites();
  } catch {
    // Non-fatal: keep existing list
  }
}

async function onToggleSelectionFavorite() {
  const raw = activeSelection.value?.rawText;
  if (!raw) return;
  const norm = normalizeFavoriteContent(raw);
  if (!norm) return;
  const existing = favoritesByNormalizedContent.value.get(norm);
  if (existing) {
    pendingUnfavoriteItem.value = existing;
    unfavoriteConfirmOpen.value = true;
    return;
  }
  try {
    const res = await props.api.createFavorite({ content: norm, alias: "" });
    const rest = favorites.value.filter((x) => x.id !== res.item.id);
    favorites.value = [res.item, ...rest];
    statusMessage.value = t('added_to_favorites');
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    statusMessage.value = t('could_not_add_favorite', msg);
  }
}

async function onConfirmUnfavorite() {
  const target = pendingUnfavoriteItem.value;
  pendingUnfavoriteItem.value = null;
  if (!target) return;
  try {
    await props.api.deleteFavorite(target.id);
    favorites.value = favorites.value.filter((x) => x.id !== target.id);
    statusMessage.value = t('removed_from_favorites');
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    statusMessage.value = t('could_not_remove_favorite', msg);
  }
}

function onFavoriteUsed(item: FavoriteItem) {
  const now = Date.now();
  favorites.value = favorites.value.map((x) =>
    x.id === item.id ? { ...x, use_count: x.use_count + 1, last_used_at: now } : x
  );
  void props.api
    .recordFavoriteUse(item.id)
    .then((updated) => {
      favorites.value = favorites.value.map((x) => (x.id === updated.id ? updated : x));
    })
    .catch(() => {
      // Keep optimistic state
    });
}

function onInsertFavoriteFromManager(item: FavoriteItem) {
  if (!editor || isReadOnly.value) return;
  if (editor.insertFavoriteText(item.content)) {
    onFavoriteUsed(item);
  }
}
const leftRailCollapsed = ref(false);
const railStorageKey = "vpe_left_rail_collapsed";
try { leftRailCollapsed.value = localStorage.getItem(railStorageKey) === "true"; } catch { /* Optional preference. */ }
const railToggleLabel = computed(() => t(leftRailCollapsed.value ? "expand_left_rail" : "collapse_left_rail"));
watch(leftRailCollapsed, collapsed => {
  try { localStorage.setItem(railStorageKey, String(collapsed)); } catch { /* Optional preference. */ }
});
const aiDockCollapsed = ai.aiDockCollapsed;
const aiDockLayout = ref<"bottom" | "right">("bottom");
const aiSidePanelEl = ref<HTMLDivElement | null>(null);
const aiSideWidth = ref(380);
try {
  aiDockLayout.value = localStorage.getItem("vpe_ai_layout") === "right" ? "right" : "bottom";
  const width = Number(localStorage.getItem("vpe_ai_side_width"));
  if (Number.isFinite(width) && width >= 280) aiSideWidth.value = width;
} catch { /* Storage may be unavailable. */ }
watch(aiDockLayout, (layout) => {
  try { localStorage.setItem("vpe_ai_layout", layout); } catch { /* Optional persistence. */ }
});
let cancelAiSideResize: (() => void) | null = null;
function onAiSideResizeMouseDown(event: MouseEvent) {
  if (event.button !== 0 || !aiSidePanelEl.value || !shellEl.value) return;
  event.preventDefault();
  event.stopPropagation();
  cancelAiSideResize?.();
  const startX = event.clientX;
  const startWidth = aiSidePanelEl.value.getBoundingClientRect().width;
  const maxWidth = shellEl.value.clientWidth * 0.5;
  const minWidth = Math.min(280, maxWidth);
  const move = (e: MouseEvent) => {
    aiSideWidth.value = Math.round(Math.min(maxWidth, Math.max(minWidth, startWidth + startX - e.clientX)));
  };
  const stop = () => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", stop);
    window.removeEventListener("blur", stop);
    cancelAiSideResize = null;
    try { localStorage.setItem("vpe_ai_side_width", String(aiSideWidth.value)); } catch { /* Optional persistence. */ }
  };
  cancelAiSideResize = stop;
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", stop);
  window.addEventListener("blur", stop);
}
const currentModel = computed(() => modelOverrides.value[activePreset.value]);
const currentEffort = computed({
  get: () => {
    const value = efforts.value[`${activePreset.value}:${currentModel.value}`];
    return effortOptions(providersFor(config.value.llm), currentModel.value).levels.includes(value) ? value : "";
  },
  set: (value: string) => { efforts.value[`${activePreset.value}:${currentModel.value}`] = value; },
});

// Settings Drawer state
const settingsOpen = ref(false);
const settingsTab = ref("general");
const previewAppearance = ref<Partial<EditorAppearanceConfig> | null>(null);

const effectiveAppearance = computed<Partial<EditorAppearanceConfig> | undefined>(
  () => previewAppearance.value ?? config.value.editor_appearance
);

const editorColorStyleVars = computed<Record<string, string>>(() => {
  const vars: Record<string, string> = {};
  const app = effectiveAppearance.value;
  const borderStyle = app?.active_inline_border_style ?? "none";
  if (borderStyle === "dashed" || borderStyle === "solid" || borderStyle === "none") {
    vars["--vpe-active-inline-border-style"] = borderStyle;
  }

  if (app?.active_inline_height_mode === "line_height") {
    vars["--vpe-active-inline-pad-y"] =
      "max(0px, calc((var(--vpe-editor-line-height, 1.78) - 1.28) * 0.5em - 1.5px))";
  } else {
    vars["--vpe-active-inline-pad-y"] = "0px";
  }

  const validNum = (v: number | undefined, min: number, max: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : null;

  const activeInlinePadX = validNum(app?.active_inline_padding_x, 0, 16);
  if (activeInlinePadX !== null) vars["--vpe-active-inline-pad-x"] = `${activeInlinePadX}px`;

  const editorFontSize = validNum(app?.editor_font_size, 10, 32);
  if (editorFontSize !== null) vars["--vpe-editor-font-size"] = `${editorFontSize}px`;

  const editorLineHeight = validNum(app?.editor_line_height, 1.0, 3.0);
  if (editorLineHeight !== null) vars["--vpe-editor-line-height"] = `${editorLineHeight}`;

  const gutterFontSize = validNum(app?.gutter_font_size, 8, 24);
  if (gutterFontSize !== null) vars["--vpe-gutter-font-size"] = `${gutterFontSize}px`;

  const transTagFontSize = validNum(app?.trans_tag_font_size, 8, 24);
  if (transTagFontSize !== null) vars["--vpe-trans-tag-font-size"] = `${transTagFontSize}px`;

  const transSentenceFontSize = validNum(app?.trans_sentence_font_size, 8, 24);
  if (transSentenceFontSize !== null) {
    vars["--vpe-trans-sentence-font-size"] = `${transSentenceFontSize}px`;
  }

  const padTop = validNum(app?.editor_padding_top, 0, 64);
  if (padTop !== null) vars["--vpe-editor-padding-top"] = `${padTop}px`;

  const padRight = validNum(app?.editor_padding_right, 0, 64);
  if (padRight !== null) vars["--vpe-editor-padding-right"] = `${padRight}px`;

  const padLeft = validNum(app?.editor_padding_left, 0, 64);
  if (padLeft !== null) vars["--vpe-editor-padding-left"] = `${padLeft}px`;

  const gutterGap = validNum(app?.gutter_gap, 0, 40);
  if (gutterGap !== null) vars["--vpe-gutter-gap"] = `${gutterGap}px`;

  const transBottomGap = validNum(app?.trans_bottom_gap, 0, 32);
  if (transBottomGap !== null) vars["--vpe-trans-bottom-gap"] = `${transBottomGap}px`;

  const palette = app?.colors?.[isDark.value ? "dark" : "light"];
  if (!palette) return vars;
  const validColor = (v: string | undefined) => {
    if (typeof v !== "string") return "";
    const s = v.trim();
    if (s.toLowerCase() === "transparent") return "transparent";
    if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s)) return s;
    if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(\s*,\s*(0|1|0?\.\d+))?\s*\)$/i.test(s)) {
      return s;
    }
    return "";
  };

  const editorBg = validColor(palette.editor_bg);
  if (editorBg) vars["--vpe-editor-bg"] = editorBg;

  const textColor = validColor(palette.text_color);
  if (textColor) vars["--vpe-editor-fg"] = textColor;
  const tagColor = validColor(palette.tag_text_color);
  const unknownTagColor = validColor(palette.unknown_tag_text_color);
  const sentenceColor = validColor(palette.sentence_text_color);
  if (tagColor) vars["--vpe-tag-fg"] = tagColor;
  if (unknownTagColor) vars["--vpe-unknown-tag-fg"] = unknownTagColor;
  if (sentenceColor) vars["--vpe-sentence-fg"] = sentenceColor;

  const transText = validColor(palette.translation_text);
  if (transText) vars["--vpe-trans-text"] = transText;
  const dictTransText = validColor(palette.dict_translation_text);
  if (dictTransText) vars["--vpe-trans-dict-text"] = dictTransText;
  const apiTransText = validColor(palette.api_translation_text);
  if (apiTransText) vars["--vpe-trans-api-text"] = apiTransText;

  const gutterText = validColor(palette.gutter_text);
  if (gutterText) vars["--vpe-gutter-fg"] = gutterText;

  const activeGutter = validColor(palette.active_gutter_text);
  if (activeGutter) vars["--vpe-active-gutter-fg"] = activeGutter;

  const activeLineBorder = validColor(palette.active_line_border);
  if (activeLineBorder) vars["--vpe-active-line-border"] = activeLineBorder;

  const selectionBg = validColor(palette.selection_bg);
  if (selectionBg) {
    vars["--vpe-selection-bg"] = selectionBg;
    vars["--vpe-vscode-selection-bg"] = selectionBg;
  }

  const accentColor = validColor(palette.accent_color);
  if (accentColor) {
    vars["--vpe-highlight"] = accentColor;
    vars["--vpe-caret-color"] = accentColor;
  }

  const activeInlineBorder = validColor(palette.active_inline_border);
  if (activeInlineBorder) {
    vars["--vpe-active-inline-border-color"] = activeInlineBorder;
  }

  const activeInlineBg = validColor(palette.active_inline_bg);
  if (activeInlineBg) {
    vars["--vpe-active-inline-bg"] = activeInlineBg;
  }

  return vars;
});

function onPreviewAppearance(next: EditorAppearanceConfig) {
  previewAppearance.value = next;
  editor?.setAppearance(next);
  window.requestAnimationFrame(() => {
    editor?.view.requestMeasure();
  });
}

watch(settingsOpen, (open) => {
  if (!open && previewAppearance.value) {
    previewAppearance.value = null;
    editor?.setAppearance(config.value.editor_appearance);
    window.requestAnimationFrame(() => {
      editor?.view.requestMeasure();
    });
  }
});

// Alt+Shift+F format shortcut & double-press sentence split confirmation
const splitSentencesConfirmOpen = ref(false);
let lastFormatShortcutAt = 0;

// DOM refs
const shellEl = ref<HTMLDivElement | null>(null);
const { focused, owner } = useModalFocus(shellEl, () => {
  if (favoritesManagerOpen.value) favoritesManagerOpen.value = false;
  else handleClose();
});
const focusShadow = computed(() => {
  if (!focused.value) return undefined;
  const app = effectiveAppearance.value;
  const color = app?.focus_glow_color ?? "#60a5fa";
  const strength = Math.min(100, Math.max(0, app?.focus_glow_strength ?? 35));
  const radius = Math.min(40, Math.max(2, app?.focus_glow_radius ?? 16));
  if (!strength || !/^#[\da-f]{6}$/i.test(color)) return undefined;
  const glow = `color-mix(in srgb, ${color} ${strength}%, transparent)`;
  return `0 0 0 1px ${glow}, 0 0 ${radius}px ${glow}, var(--tw-shadow)`;
});
const stageHeaderEl = ref<HTMLElement | null>(null);
const cmHostEl = ref<HTMLDivElement | null>(null);
const resizeHandleEl = ref<HTMLDivElement | null>(null);
const aiDockRef = ref<InstanceType<typeof AiCommandDock> | null>(null);
const leftRailWrapEl = ref<HTMLDivElement | null>(null);
const dockContainerEl = ref<HTMLDivElement | null>(null);

// Core controllers
const commitTracker = new CommitTracker(props.initialText, props.dictKeys);
const isReadOnly = computed(() => Boolean(activeDiff.value) || (llmLoading.value && !ai.tagger));
let editor: VisualPromptCmEditor | null = null;
watch(
  isReadOnly,
  (readOnly) => {
    editor?.setReadOnly(readOnly);
  },
  { immediate: true, flush: "sync" }
);
const readPrompt = () => promptContext(editor?.getText() ?? "", dictKeysRef.value);
provide(readPromptKey, readPrompt);
let translation: TranslationController | null = null;
let dockResizeObserver: ResizeObserver | null = null;
let textSyncTimer: number | null = null;
let pendingSyncText: string | null = null;

function scheduleTextSync(text: string) {
  pendingSyncText = text;
  if (textSyncTimer !== null) {
    window.clearTimeout(textSyncTimer);
  }
  textSyncTimer = window.setTimeout(() => {
    textSyncTimer = null;
    if (pendingSyncText !== null) {
      const toSync = pendingSyncText;
      pendingSyncText = null;
      props.onTextSync(toSync);
    }
  }, 150);
}

function flushPendingTextSync() {
  if (textSyncTimer !== null) {
    window.clearTimeout(textSyncTimer);
    textSyncTimer = null;
  }
  if (pendingSyncText !== null) {
    const toSync = pendingSyncText;
    pendingSyncText = null;
    props.onTextSync(toSync);
  }
}

function handleClose() {
  editor?.commitPendingEdit();
  flushPendingTextSync();
  props.onClose();
}

function toggleTheme() {
  isDark.value = !isDark.value;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, isDark.value ? "dark" : "light");
  } catch {
    // ignore storage quota errors
  }
}

function setTranslationMode(mode: TranslationDisplayMode) {
  transMode.value = mode;
  props.onTranslationModeChange?.(mode);
  if (mode === "interleaved") {
    // Wait for Vue to unmount any split-pane layout so the editor reaches its final width
    // before measuring visual line coordinates for interleaved translations.
    editor?.setInterleavedSpanTranslations([]);
    void nextTick(() => {
      if (transMode.value !== "interleaved") return;
      translation?.setMode(mode);
      if (editor) {
        void translation?.translateOnCommit(
          parsePromptCst(editor.getText(), dictKeysRef.value),
          config.value.translation.auto_translate_on_exit
        );
      }
    });
    return;
  }
  translation?.setMode(mode);
  if (mode !== "off" && editor) {
    void translation?.translateOnCommit(
      parsePromptCst(editor.getText(), dictKeysRef.value),
      config.value.translation.auto_translate_on_exit
    );
  }
}

function onRefreshTranslation() {
  if (!editor || transMode.value === "off") return;
  statusMessage.value = t('refreshing_translation');
  void translation?.translateOnCommit(parsePromptCst(editor.getText(), dictKeysRef.value), true);
}

function applyFormattedTextAndTranslate(formatted: string, statusText: string) {
  if (!editor || isReadOnly.value) return;
  const current = editor.getText();
  if (formatted !== current) {
    editor.replaceDocDiscrete(formatted, "discrete_command");
  }
  if (transMode.value === "off") {
    transMode.value = "interleaved";
    props.onTranslationModeChange?.("interleaved");
    translation?.setMode("interleaved");
  }
  statusMessage.value = statusText;
  void translation?.translateOnCommit(parsePromptCst(formatted, dictKeysRef.value), true);
}

function onFormatAndTranslate() {
  if (!editor) return;
  const formatted = formatPromptText(editor.getText(), dictKeysRef.value, {
    autoSpaceAfterComma: config.value.auto_space_after_comma ?? true,
  });
  applyFormattedTextAndTranslate(formatted, t('formatted_prompt_and_refreshing_translation'));
}

function onConfirmSplitSentencesPerLine() {
  if (!editor) return;
  const formatted = formatNaturalLanguageOneSentencePerLine(
    editor.getText(),
    dictKeysRef.value,
    {
      autoSpaceAfterComma: config.value.auto_space_after_comma ?? true,
    }
  );
  applyFormattedTextAndTranslate(formatted, t('split_prose_into_one_sentence_per_line'));
  editor.view.focus();
}

function onCancelSplitSentencesPerLine() {
  editor?.view.focus();
}

function renderTranslation(state: TranslationViewState) {
  if (state.mode === "off") {
    translationError.value = null;
    editor?.setInterleavedSpanTranslations([]);
    return;
  }

  translationError.value = state.error
    ? t('external_translation_notice_dictionary_results_kept', state.error)
    : null;

  if (state.mode === "interleaved") {
    editor?.setInterleavedSpanTranslations(state.spanEntries);
    if (!state.loading && !state.error && !llmLoading.value && !activeDiff.value && !ai.lastError) {
      statusMessage.value = t('ready');
    }
    return;
  }

  const fullText = state.rows
    .map((r) => r.translatedText.trim())
    .filter(Boolean)
    .join("\n");
  editor?.setBlockTranslation(fullText);
  if (!state.loading && !state.error && !llmLoading.value && !activeDiff.value && !ai.lastError) {
    statusMessage.value = t('ready');
  }
}

// Viewport clamping & bounds persistence
function clampShellToViewport() {
  const el = shellEl.value;
  if (!el) return;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const maxW = Math.max(320, vw - VIEWPORT_MARGIN * 2);
  const maxH = Math.max(240, vh - VIEWPORT_MARGIN * 2);
  const rect = el.getBoundingClientRect();

  const clampedW = Math.min(Math.max(Math.min(MIN_SHELL_WIDTH, maxW), rect.width), maxW);
  const clampedH = Math.min(Math.max(Math.min(MIN_SHELL_HEIGHT, maxH), rect.height), maxH);
  const clampedLeft = Math.min(Math.max(VIEWPORT_MARGIN, rect.left), vw - VIEWPORT_MARGIN - clampedW);
  const clampedTop = Math.min(Math.max(VIEWPORT_MARGIN, rect.top), vh - VIEWPORT_MARGIN - clampedH);

  el.style.position = "fixed";
  el.style.margin = "0";
  el.style.width = `${Math.round(clampedW)}px`;
  el.style.height = `${Math.round(clampedH)}px`;
  el.style.left = `${Math.round(clampedLeft)}px`;
  el.style.top = `${Math.round(clampedTop)}px`;
}

function emitCurrentBounds() {
  const el = shellEl.value;
  if (!props.onBoundsChange || !el) return;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  props.onBoundsChange({
    left: Math.round(rect.left),
    top: Math.round(rect.top),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  });
}

function onHeaderMouseDown(e: MouseEvent) {
  if (e.button !== 0 || !shellEl.value) return;
  const target = e.target as HTMLElement | null;
  if (target && target.closest("button, input, select, textarea, a")) {
    return;
  }
  e.preventDefault();
  const el = shellEl.value;
  const rect = el.getBoundingClientRect();
  el.style.position = "fixed";
  el.style.left = `${rect.left}px`;
  el.style.top = `${rect.top}px`;
  el.style.width = `${rect.width}px`;
  el.style.height = `${rect.height}px`;
  el.style.margin = "0";

  const startX = e.clientX;
  const startY = e.clientY;
  const startLeft = rect.left;
  const startTop = rect.top;

  const onMove = (ev: MouseEvent) => {
    el.style.left = `${startLeft + (ev.clientX - startX)}px`;
    el.style.top = `${startTop + (ev.clientY - startY)}px`;
    updateFloatingToolbarPos(true);
  };
  const onUp = () => {
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
    clampShellToViewport();
    emitCurrentBounds();
    updateFloatingToolbarPos(true);
  };
  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);
}

function onResizeMouseDown(e: MouseEvent, axis: "both" | "width" | "height" = "both") {
  if (e.button !== 0 || !shellEl.value) return;
  e.preventDefault();
  e.stopPropagation();
  const el = shellEl.value;
  const rect = el.getBoundingClientRect();
  el.style.position = "fixed";
  el.style.left = `${rect.left}px`;
  el.style.top = `${rect.top}px`;
  el.style.width = `${rect.width}px`;
  el.style.height = `${rect.height}px`;
  el.style.margin = "0";

  const startX = e.clientX;
  const startY = e.clientY;
  const startW = rect.width;
  const startH = rect.height;

  const onMove = (ev: MouseEvent) => {
    const nextW = Math.max(MIN_SHELL_WIDTH, startW + (ev.clientX - startX));
    const nextH = Math.max(MIN_SHELL_HEIGHT, startH + (ev.clientY - startY));
    if (axis !== "height") el.style.width = `${nextW}px`;
    if (axis !== "width") el.style.height = `${nextH}px`;
    updateFloatingToolbarPos(true);
  };
  const onUp = () => {
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
    clampShellToViewport();
    emitCurrentBounds();
    updateFloatingToolbarPos(true);
  };
  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);
}

function updateDockClearance() {
  if (aiDockLayout.value === "right" && !aiDockCollapsed.value) {
    shellEl.value?.style.setProperty("--vpe-dock-clearance", "16px");
    return;
  }
  const dockEl = aiDockRef.value?.dockWrapEl;
  const el = shellEl.value;
  if (!dockEl || !el) return;
  const dockHeight = dockEl.getBoundingClientRect().height || dockEl.offsetHeight;
  const clearance = Math.max(56, Math.ceil(dockHeight) + 34);
  el.style.setProperty("--vpe-dock-clearance", `${clearance}px`);
}

// Editor actions
function onUndo() {
  if (isReadOnly.value) return;
  editor?.undo();
}

function onRedo() {
  if (isReadOnly.value) return;
  editor?.redo();
}


// AI Dock handlers
function onSelectMode(mode: LLMPresetId) {
  activePreset.value = mode;
  if (activeCustomPreset.value && activeCustomPreset.value.preset_id !== mode) onClearCustomPreset();
  aiDockRef.value?.focusInput();
}

function onLoadCustomPreset(preset: CustomLLMPreset) {
  const normalizedMode: LLMPresetId =
    preset.preset_id === "image_reverse_infer" ? "image_reverse_infer" : "local_rewrite";
  activeCustomPreset.value = { ...preset, preset_id: normalizedMode };
  activePreset.value = normalizedMode;
  activeSystemPrompt.value = preset.system_prompt ?? "";
  instruction.value = preset.instruction ?? "";
  statusMessage.value = t('loaded_preset', preset.name);
  aiDockRef.value?.focusInput();
}

function onClearCustomPreset() {
  activeCustomPreset.value = null;
  activeSystemPrompt.value = "";
  instruction.value = "";
  statusMessage.value = t('preset_cleared');
}

function blobToDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read image file"));
    reader.readAsDataURL(blob);
  });
}

async function onAttachVisionFile(file: Blob, sourceLabel: string) {
  try {
    const uri = await blobToDataUri(file);
    copilot.setTempImage(uri);
    tempImageUri.value = uri;
    useNodePreview.value = false;
    if (activePreset.value !== "image_reverse_infer") {
      onSelectMode("image_reverse_infer");
    }
    statusMessage.value = sourceLabel;
  } catch {
    statusMessage.value = t('could_not_read_image');
  }
}

function onClearVisionImage() {
  copilot.setTempImage(null);
  tempImageUri.value = null;
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (typeof err === "object" && err !== null && (err as { name?: string }).name === "AbortError")
  );
}

function onCancelLlm() {
  if (!llmLoading.value) return;
  const tagging = !!ai.tagger;
  ai.tagger?.abort();
  ai.tagger = null;
  ai.seq += 1;
  copilot.cancel();
  copilot.setTempImage(tempImageUri.value);
  llmLoading.value = false;
  statusMessage.value = tagging ? t('tagger_canceled') : t('model_request_canceled');
}

const taggerDialogOpen = ref(false);
function onRunTagger() {
  if (editor && !llmLoading.value && !activeDiff.value && getActivePreviewItem(previewCollectionRef.value)) {
    taggerDialogOpen.value = true;
  }
}

async function startTagger(settings: TaggerOptions) {
  taggerDialogOpen.value = false;
  if (!editor || llmLoading.value || activeDiff.value) return;
  const item = getActivePreviewItem(previewCollectionRef.value);
  if (!item) return;
  const request = new AbortController();
  editor.commitPendingEdit();
  const originalText = editor.getText();
  ai.tagger = request;
  ai.lastError = "";
  llmLoading.value = true;
  statusMessage.value = t("tagger_running");
  try {
    let hash = item.asset_hash;
    if (!hash && item.inline_base64?.startsWith("data:image/")) {
      const image = await fetch(item.inline_base64, { signal: request.signal });
      hash = (await props.api.uploadImageBlob(await image.blob(), false)).asset_hash;
    }
    if (!hash) throw new Error(t("tagger_missing_image"));
    const result = await props.api.runTagger(hash, request.signal, settings);
    if (request.signal.aborted) return;
    const current = getActivePreviewItem(previewCollectionRef.value);
    if (current?.id !== item.id || current.asset_hash !== item.asset_hash || current.inline_base64 !== item.inline_base64) {
      statusMessage.value = t("tagger_changed");
      return;
    }
    if (!result.tags.length) {
      statusMessage.value = t("tagger_empty");
      return;
    }
    const proposedText = result.tags.map(tag => config.value.replace_underscore_with_space
      ? tag.replace(/_/g, " ") : tag).join(config.value.auto_space_after_comma === false ? "," : ", ");
    appendPreviewTranslation.value = null;
    activeDiff.value = {
      presetId: "tagger", applyMode: "append", originalText, proposedText, targetRange: null,
      parts: diffWords(originalText, proposedText),
    };
    statusMessage.value = t("tagger_ready", String(result.tags.length));
  } catch (err) {
    if (!request.signal.aborted) {
      ai.lastError = err instanceof Error ? err.message : t("tagger_failed");
      statusMessage.value = ai.lastError;
    }
  } finally {
    if (ai.tagger === request) {
      ai.tagger = null;
      llmLoading.value = false;
    }
  }
}

async function onRunLlm() {
  if (!editor || llmLoading.value || activeDiff.value?.presetId === "tagger") return;
  const presetId = activePreset.value;
  if (!modelLabel(providersFor(config.value.llm), currentModel.value)) {
    statusMessage.value = t(currentModel.value ? "model_unavailable" : "select_model");
    return;
  }
  const { text: selectedText, range } = editor.getSelectedOrActiveText();
  const instr = instruction.value.trim();

  if (presetId === "local_rewrite" && !instr && !activeSystemPrompt.value.trim() && !selectedText.trim() && !editor.getText().trim()) {
    statusMessage.value = t('enter_a_prompt_or_instructions_first');
    aiDockRef.value?.focusInput();
    return;
  }

  let nodeAssetHash: string | null = null;
  const savedTemp = copilot.getTempImage();
  if (presetId === "image_reverse_infer") {
    if (useNodePreview.value) {
      nodeAssetHash = getActivePreviewItem(previewCollectionRef.value)?.asset_hash ?? null;
      if (!nodeAssetHash) {
        statusMessage.value = t('add_a_node_reference_image_or_turn');
        return;
      }
      copilot.setTempImage(null);
    } else if (!savedTemp) {
      statusMessage.value = t('upload_an_image_or_enable_use_node');
      return;
    }
  } else {
    copilot.setTempImage(null);
  }

  const seq = ++ai.seq;
  ai.lastError = "";
  llmLoading.value = true;
  const modeLabel = presetId === "image_reverse_infer" ? t('reverse_prompt') : t('edit');
  statusMessage.value = t('calling_model', modeLabel);
  try {
    const context = readPrompt();
    const session = await copilot.runPreset({
      presetId,
      model: currentModel.value,
      effort: currentEffort.value,
      applyMode: aiApplyMode.value,
      selectedText,
      fullText: context.full_text,
      tags: context.tags,
      targetRange: range,
      instruction: instr,
      systemPromptOverride: activeSystemPrompt.value.trim() || undefined,
      nodeAssetHash,
    });
    if (seq !== ai.seq) return;
    appendPreviewTranslation.value = null;
    activeDiff.value = session;
    statusMessage.value = t('ai_response_ready_for_review');
  } catch (err: unknown) {
    if (seq !== ai.seq) return;
    if (isAbortError(err)) {
      statusMessage.value = t('model_request_canceled');
    } else {
      ai.lastError = err instanceof Error ? t('model_error', err.message) : t('model_request_failed');
      statusMessage.value = ai.lastError;
    }
  } finally {
    if (seq === ai.seq) {
      copilot.setTempImage(savedTemp);
      llmLoading.value = false;
    }
  }
}

function onDiscardDiff() {
  ai.lastError = "";
  const tagging = activeDiff.value?.presetId === "tagger";
  activeDiff.value = null;
  appendPreviewTranslation.value = null;
  statusMessage.value = tagging ? t("tagger_canceled") : t('discarded_ai_changes');
}

async function onTranslateAppendPreview() {
  if (!activeDiff.value || appendPreviewTranslating.value) return;
  if (appendPreviewTranslation.value) {
    appendPreviewTranslation.value = null;
    return;
  }
  const session = activeDiff.value;
  const text = session.proposedText.trim();
  if (!text) return;
  appendPreviewTranslating.value = true;
  try {
    const res = await props.api.translateBatch(
      [{ id: "append_preview", kind: "sentence", text }],
      0
    );
    if (session !== activeDiff.value) return;
    const zh = res.translations?.append_preview?.zh?.trim() || "";
    if (zh) {
      appendPreviewTranslation.value = zh;
    } else if (res.external_error) {
      statusMessage.value = res.external_error;
    }
  } catch (err: unknown) {
    statusMessage.value = err instanceof Error ? err.message : t('translation_failed');
  } finally {
    appendPreviewTranslating.value = false;
  }
}

function onApplyDiff() {
  if (!activeDiff.value || !editor) return;
  const tagging = activeDiff.value.presetId === "tagger";
  const mode = tagging ? activeDiff.value.applyMode : aiApplyMode.value;
  const range = activeDiff.value.targetRange;
  const text = editor.getText();
  if (mode === "replace" && (range ? text.slice(range.from, range.to) : text) !== activeDiff.value.originalText) {
    statusMessage.value = t("ai_source_changed");
    return;
  }
  const merged = copilot.applyDiffToFullText(editor.getText(), activeDiff.value, mode);
  ai.lastError = "";
  activeDiff.value = null;
  editor.setReadOnly(isReadOnly.value);
  editor.replaceDocDiscrete(merged, "discrete_command");
  appendPreviewTranslation.value = null;
  statusMessage.value = tagging ? t("tagger_applied") : t('applied_ai_changes_as_one_undo_step');
}

function onConfigUpdated(updated: PublicConfig) {
  config.value = updated;
  previewAppearance.value = null;
  props.onConfigUpdated(updated);
  editor?.setAppearance(updated.editor_appearance);
  if (activeCustomPreset.value) {
    const refreshed = (updated.llm.custom_presets ?? []).find(
      (item) => item.id === activeCustomPreset.value?.id
    );
    const previous = activeCustomPreset.value;
    if (refreshed && refreshed.preset_id === activePreset.value) {
      if (activeSystemPrompt.value === previous.system_prompt) activeSystemPrompt.value = refreshed.system_prompt;
      if (instruction.value === previous.instruction) instruction.value = refreshed.instruction;
      activeCustomPreset.value = refreshed;
    } else {
      activeCustomPreset.value = null;
    }
  }
}

function commitPreviewCollection(next: VpePreviewCollection) {
  const normalized = normalizePreviewCollection(next.items, next.active_index);
  previewCollectionRef.value = normalized;
  props.onPreviewCollectionChange?.(normalized);
}

function onSelectNodePreview(index: number) {
  const cur = previewCollectionRef.value;
  if (cur.items.length === 0) return;
  const clamped = Math.max(0, Math.min(index, cur.items.length - 1));
  if (clamped === cur.active_index) return;
  commitPreviewCollection({ items: cur.items, active_index: clamped });
}

async function onUploadNodePreviewFile(file: Blob, mode: "append" | "replace") {
  const cur = previewCollectionRef.value;
  if (mode === "append" && cur.items.length >= MAX_PREVIEW_IMAGES) {
    statusMessage.value = t('up_to_reference_images_are_supported', MAX_PREVIEW_IMAGES);
    return;
  }
  statusMessage.value = t('uploading_reference_image');
  try {
    const uploaded = await props.api.uploadImageBlob(
      file,
      config.value.embed_base64_in_workflow
    );
    const newItem: VpePreviewItem = {
      id: createPreviewId(),
      source_url: "",
      asset_hash: uploaded.asset_hash,
      inline_base64: uploaded.inline_base64 ?? null,
    };
    if (mode === "replace" && cur.items.length > 0) {
      const idx = Math.max(0, Math.min(cur.active_index, cur.items.length - 1));
      const nextItems = [...cur.items];
      nextItems[idx] = { ...newItem, id: cur.items[idx].id };
      commitPreviewCollection({ items: nextItems, active_index: idx });
      statusMessage.value = t('replaced_reference_image');
    } else {
      const nextItems = [...cur.items, newItem];
      commitPreviewCollection({ items: nextItems, active_index: nextItems.length - 1 });
      statusMessage.value = t('added_reference_image_total', nextItems.length);
    }
  } catch (err: unknown) {
    statusMessage.value = err instanceof Error ? t('could_not_upload_reference_image', err.message) : t('could_not_upload_reference_image_57');
  }
}

async function onPasteNodePreview(e: ClipboardEvent) {
  const cd = e.clipboardData;
  if (!cd) return;

  if (cd.items) {
    for (const item of Array.from(cd.items)) {
      if (item.type.startsWith("image/")) {
        const blob = item.getAsFile();
        if (blob) {
          e.preventDefault();
          e.stopPropagation();
          await onUploadNodePreviewFile(blob, "append");
          return;
        }
      }
    }
  }

  const html = cd.getData("text/html") || "";
  const imgMatch = html.match(/<img[^>]+src=["'](https?:\/\/[^"']+)["']/i);
  const plain = (cd.getData("text/plain") || "").trim();
  const url = imgMatch?.[1] || (/^https?:\/\//i.test(plain) ? plain : "");
  if (url) {
    e.preventDefault();
    e.stopPropagation();
    const cur = previewCollectionRef.value;
    if (cur.items.length >= MAX_PREVIEW_IMAGES) {
      statusMessage.value = t('up_to_reference_images_are_supported', MAX_PREVIEW_IMAGES);
      return;
    }
    statusMessage.value = t('retrieving_pasted_reference_image');
    try {
      const cached = await props.api.cacheImageUrl(url, config.value.embed_base64_in_workflow);
      const newItem: VpePreviewItem = {
        id: createPreviewId(),
        source_url: url,
        asset_hash: cached.asset_hash,
        inline_base64: cached.inline_base64 ?? null,
      };
      const nextItems = [...cur.items, newItem];
      commitPreviewCollection({ items: nextItems, active_index: nextItems.length - 1 });
      statusMessage.value = t('added_reference_image_total', nextItems.length);
    } catch (err: unknown) {
      statusMessage.value = err instanceof Error ? t('could_not_retrieve_reference_image', err.message) : t('could_not_retrieve_reference_image_60');
    }
  }
}

function onRemoveNodePreview(index: number) {
  const cur = previewCollectionRef.value;
  if (index < 0 || index >= cur.items.length) return;
  const nextItems = cur.items.filter((_, i) => i !== index);
  let nextActive = cur.active_index;
  if (nextItems.length === 0) {
    nextActive = 0;
  } else if (index < nextActive) {
    nextActive -= 1;
  } else if (nextActive >= nextItems.length) {
    nextActive = nextItems.length - 1;
  }
  commitPreviewCollection({ items: nextItems, active_index: nextActive });
  statusMessage.value = nextItems.length > 0 ? t('removed_reference_image_remaining', nextItems.length) : t('cleared_node_reference_image');
}

function onClearAllNodePreviews() {
  commitPreviewCollection({ items: [], active_index: 0 });
  statusMessage.value = t('cleared_node_reference_images');
}

function onReorderNodePreviews(fromIndex: number, toIndex: number) {
  const cur = previewCollectionRef.value;
  if (
    fromIndex < 0 ||
    fromIndex >= cur.items.length ||
    toIndex < 0 ||
    toIndex >= cur.items.length ||
    fromIndex === toIndex
  ) {
    return;
  }
  const activeId = cur.items[cur.active_index]?.id;
  const nextItems = [...cur.items];
  const [moved] = nextItems.splice(fromIndex, 1);
  nextItems.splice(toIndex, 0, moved);
  const nextActive = activeId ? Math.max(0, nextItems.findIndex((it) => it.id === activeId)) : 0;
  commitPreviewCollection({ items: nextItems, active_index: nextActive });
}

function setPreviewCollection(next: VpePreviewCollection) {
  previewCollectionRef.value = normalizePreviewCollection(next.items, next.active_index);
}

function setDictKeys(keys: Set<string>) {
  dictKeysRef.value = keys;
  editor?.setDictKeys(keys);
  statusMessage.value = t('updated_dictionary_entries', keys.size.toLocaleString());
  if (editor) {
    const cst = parsePromptCst(editor.getText(), keys);
    void translation?.translateOnCommit(cst, false);
  }
}

function setConfig(next: PublicConfig) {
  config.value = next;
  editor?.setAppearance(next.editor_appearance);
}

defineExpose({ setDictKeys, setPreviewCollection, setConfig, emitCurrentBounds });

let toolbarPosRaf: number | null = null;
let toolbarPositionUpdateForced = false;

function updateFloatingToolbarPos(force = false) {
  if (!activeSelection.value || !editor) {
    floatingToolbarPos.value = { x: 0, y: 0, visible: false };
    return;
  }
  if (!force && floatingToolbarPos.value.visible) {
    return;
  }
  const anchor = editor.getActiveRangeAnchor();
  if (!anchor || !anchor.visible) {
    floatingToolbarPos.value = { x: 0, y: 0, visible: false };
    return;
  }
  floatingToolbarPos.value = anchor;
}

function scheduleFloatingToolbarPos(force = false) {
  toolbarPositionUpdateForced ||= force;
  if (toolbarPosRaf !== null) {
    window.cancelAnimationFrame(toolbarPosRaf);
  }
  toolbarPosRaf = window.requestAnimationFrame(() => {
    toolbarPosRaf = null;
    const forceUpdate = toolbarPositionUpdateForced;
    toolbarPositionUpdateForced = false;
    updateFloatingToolbarPos(forceUpdate);
  });
}

const keyCaptureHandler = (e: KeyboardEvent) => {
  if (!focused.value || e.isComposing || !shellEl.value?.contains(document.activeElement)) return;
  if (
    e.altKey &&
    e.shiftKey &&
    !e.ctrlKey &&
    !e.metaKey &&
    (e.code === "KeyF" || e.key.toLowerCase() === "f")
  ) {
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat || splitSentencesConfirmOpen.value) return;
    const now = Date.now();
    if (now - lastFormatShortcutAt <= DOUBLE_FORMAT_WINDOW_MS) {
      lastFormatShortcutAt = 0;
      splitSentencesConfirmOpen.value = true;
    } else {
      lastFormatShortcutAt = now;
      onFormatAndTranslate();
    }
    return;
  }
  if (!["Alt", "Shift", "Control", "Meta"].includes(e.key)) {
    lastFormatShortcutAt = 0;
  }
  if ((e.ctrlKey || e.metaKey) && (e.key === "+" || e.key === "=" || e.key === "-")) {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "-") {
      editor?.shrinkSelection();
    } else {
      editor?.expandSelection();
    }
  }
};

const windowResizeHandler = () => {
  clampShellToViewport();
  scheduleFloatingToolbarPos();
};

const editorScrollHandler = () => {
  updateFloatingToolbarPos(true);
  editor?.refreshAutocompleteAnchor();
};

watch([aiDockLayout, aiDockCollapsed, leftRailCollapsed], () => {
  updateDockClearance();
  scheduleFloatingToolbarPos(true);
}, { flush: "post" });

onMounted(() => {
  if (props.initialBounds && shellEl.value) {
    shellEl.value.style.position = "fixed";
    shellEl.value.style.left = `${props.initialBounds.left}px`;
    shellEl.value.style.top = `${props.initialBounds.top}px`;
    shellEl.value.style.width = `${props.initialBounds.width}px`;
    shellEl.value.style.height = `${props.initialBounds.height}px`;
    shellEl.value.style.margin = "0";
    clampShellToViewport();
  }

  translation = new TranslationController(props.api, (state) => renderTranslation(state));
  translation.setMode(transMode.value);
  void loadFavorites();

  if (cmHostEl.value) {
    editor = new VisualPromptCmEditor({
      parent: cmHostEl.value,
      initialText: props.initialText,
      api: props.api,
      commitTracker,
      dictKeys: dictKeysRef.value,
      appearance: config.value.editor_appearance,
      getReplaceUnderscore: () => config.value.replace_underscore_with_space,
      getAutoSpaceAfterComma: () => config.value.auto_space_after_comma ?? true,
      getFavorites: () => favorites.value,
      getFavoritesConfig: () => config.value.favorites,
      onFavoriteUsed: (item) => onFavoriteUsed(item),
      onDocChange: (text) => scheduleTextSync(text),
      onHistoryChange: (undoAvail, redoAvail) => {
        canUndo.value = undoAvail;
        canRedo.value = redoAvail;
      },
      isInternalToolbarElement: (el) =>
        Boolean(
          el instanceof Node &&
            (leftRailWrapEl.value?.contains(el) ||
              stageHeaderEl.value?.contains(el) ||
              dockContainerEl.value?.contains(el) ||
              Boolean(
                el instanceof HTMLElement &&
                  (el.closest("[data-vpe-floating-toolbar]") ||
                    el.closest("[data-vpe-autocomplete]"))
              ))
        ),
      onActiveSelectionChange: (info) => {
        const previous = activeSelection.value;
        const enteredAnotherRange = Boolean(info && previous && (
          info.range.from >= previous.range.to || info.range.to <= previous.range.from
        ));
        activeSelection.value = info;
        if (info) {
          scheduleFloatingToolbarPos(enteredAnotherRange);
        } else {
          floatingToolbarPos.value = { x: 0, y: 0, visible: false };
        }
      },
      onAutocompleteChange: (state) => {
        autocompleteState.value = state;
      },
      onLayoutChange: () => {
        if (activeSelection.value) {
          scheduleFloatingToolbarPos();
        }
      },
    });
    editor.setReadOnly(isReadOnly.value);
    editor.view.scrollDOM.addEventListener("scroll", editorScrollHandler, { passive: true });
  }

  commitTracker.onCommit((evt) => {
    void translation?.translateOnCommit(evt.cst, config.value.translation.auto_translate_on_exit);
  });

  window.addEventListener("keydown", keyCaptureHandler, true);
  window.addEventListener("resize", windowResizeHandler);

  updateDockClearance();
  if (typeof ResizeObserver !== "undefined" && aiDockRef.value?.dockWrapEl) {
    dockResizeObserver = new ResizeObserver(() => updateDockClearance());
    dockResizeObserver.observe(aiDockRef.value.dockWrapEl);
  }

  if (transMode.value !== "off") {
    void translation.translateOnCommit(parsePromptCst(props.initialText, dictKeysRef.value), false);
  }
  if (props.tagOnOpen) onRunTagger();
});

onBeforeUnmount(() => {
  editor?.commitPendingEdit();
  flushPendingTextSync();
  cancelAiSideResize?.();
  emitCurrentBounds();
  if (toolbarPosRaf !== null) {
    window.cancelAnimationFrame(toolbarPosRaf);
    toolbarPosRaf = null;
  }
  editor?.view.scrollDOM.removeEventListener("scroll", editorScrollHandler);
  window.removeEventListener("keydown", keyCaptureHandler, true);
  window.removeEventListener("resize", windowResizeHandler);
  dockResizeObserver?.disconnect();
  translation?.cancelInFlight();
  editor?.destroy();
});
</script>

<template>
  <div
    :class="[
      'vpe-root fixed inset-0 z-[10000] flex items-center justify-center pointer-events-none',
      isDark && 'dark',
    ]"
  >
    <div
      ref="shellEl"
      :data-vpe-focused="focused"
      :style="{ boxShadow: focusShadow, transition: 'box-shadow 140ms ease' }"
      class="pointer-events-auto relative flex w-[min(1260px,93vw)] h-[min(820px,88vh)] min-w-[640px] min-h-[440px] max-w-[calc(100vw-16px)] max-h-[calc(100vh-16px)] bg-background text-foreground rounded-xl border border-border shadow-2xl overflow-hidden"
    >
      <ResizablePanelGroup direction="horizontal" auto-save-id="vpe_modal_left_rail" class="flex-1 min-w-0 min-h-0">
        <!-- 1. Left Rail (Resizable) -->
        <ResizablePanel v-show="!leftRailCollapsed" :default-size="22" :min-size="14" :max-size="45" class="min-w-0 min-h-0 flex">
          <div ref="leftRailWrapEl" class="w-full h-full flex min-w-0 min-h-0">
            <LeftRail
              :api="api"
              :preview-collection="previewCollectionRef"
              :active-selection="activeSelection"
              :status-message="statusMessage"
              :llm-loading="llmLoading"
              :has-diff="!!activeDiff"
              @run-tagger="onRunTagger"
              :is-dark="isDark"
              @token-input="!isReadOnly && editor?.replaceActiveRangeLive($event)"
              @composition-start="commitTracker.setComposing(true)"
              @composition-end="
                commitTracker.setComposing(false);
                if (!isReadOnly) editor?.replaceActiveRangeLive($event);
              "
              @cancel-llm="onCancelLlm"
              @select-preview="onSelectNodePreview"
              @append-preview-file="onUploadNodePreviewFile($event, 'append')"
              @replace-preview-file="onUploadNodePreviewFile($event, 'replace')"
              @paste-preview-event="onPasteNodePreview"
              @remove-preview="onRemoveNodePreview"
              @clear-all-previews="onClearAllNodePreviews"
              @reorder-previews="onReorderNodePreviews"
            />
          </div>
        </ResizablePanel>

        <ResizableHandle v-show="!leftRailCollapsed" with-handle />

        <!-- 2. Main Stage -->
        <ResizablePanel :default-size="78" :min-size="55" class="min-w-0 min-h-0 flex">
          <main class="flex-1 w-full h-full min-w-0 flex flex-col relative bg-background">
        <!-- Stage Header (Drag Handle on Blank Area) -->
        <header
          ref="stageHeaderEl"
          class="min-h-12 px-4 py-2 border-b border-border flex flex-wrap items-center justify-between gap-2 bg-background shrink-0 cursor-move select-none"
          @mousedown="onHeaderMouseDown"
        >
          <!-- Keep the rail toggle reachable when the panel is hidden. -->
          <div class="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              :title="railToggleLabel"
              :aria-label="railToggleLabel"
              :aria-expanded="!leftRailCollapsed"
              @click="leftRailCollapsed = !leftRailCollapsed"
            >
              <PanelLeftOpen v-if="leftRailCollapsed" />
              <PanelLeftClose v-else />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              :disabled="!canUndo || isReadOnly"
              :title="t('undo_ctrl_z')"
              @click="onUndo"
            >
              <Undo2 />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              :disabled="!canRedo || isReadOnly"
              :title="t('redo_ctrl_y')"
              @click="onRedo"
            >
              <Redo2 />
            </Button>
          </div>

          <!-- Center: 3-Way Pure-Icon Translation Toggle + Refresh Translation -->
          <div class="flex items-center gap-1.5">
            <div class="inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5">
              <button
                type="button"
                :title="t('translation_off')"
                :class="[
                  'h-7 w-8 rounded-md inline-flex items-center justify-center transition-all cursor-pointer border-0',
                  transMode === 'off'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'bg-transparent text-muted-foreground hover:text-foreground',
                ]"
                @click="setTranslationMode('off')"
              >
                <EyeOff class="size-3.5" />
              </button>
              <button
                type="button"
                :title="t('interleaved_translation')"
                :class="[
                  'h-7 w-8 rounded-md inline-flex items-center justify-center transition-all cursor-pointer border-0',
                  transMode === 'interleaved'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'bg-transparent text-muted-foreground hover:text-foreground',
                ]"
                @click="setTranslationMode('interleaved')"
              >
                <Rows3 class="size-3.5" />
              </button>
              <button
                type="button"
                :title="t('side_by_side_translation')"
                :class="[
                  'h-7 w-8 rounded-md inline-flex items-center justify-center transition-all cursor-pointer border-0',
                  transMode === 'split'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'bg-transparent text-muted-foreground hover:text-foreground',
                ]"
                @click="setTranslationMode('split')"
              >
                <Columns2 class="size-3.5" />
              </button>
            </div>
            <Button
              variant="ghost"
              size="icon"
              :disabled="transMode === 'off'"
              :title="
                transMode === 'off'
                  ? t('translation_is_off')
                  : t('refresh_translation_for_unknown_tags_and_sentences')
              "
              @click="onRefreshTranslation"
            >
              <RefreshCw />
            </Button>
          </div>

          <!-- Right: Favorites, AI Dock, Theme, Settings, Close -->
          <div class="flex items-center gap-1">
            <Button
              :variant="favoritesManagerOpen ? 'secondary' : 'ghost'"
              size="icon"
              :title="t('manage_favorites_type_in_the_editor_for')"
              @click="favoritesManagerOpen = true"
            >
              <Star class="size-4" />
            </Button>
            <Button
              :variant="aiDockCollapsed ? 'ghost' : 'secondary'"
              size="icon"
              :title="t('toggle_ai_assistant')"
              @click="aiDockCollapsed = !aiDockCollapsed"
            >
              <Sparkles />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              :title="isDark ? t('switch_to_light_mode') : t('switch_to_dark_mode')"
              @click="toggleTheme"
            >
              <Sun v-if="isDark" />
              <Moon v-else />
            </Button>
            <Button
              :variant="settingsOpen ? 'secondary' : 'ghost'"
              size="icon"
              :title="t('plugin_settings')"
              @click="settingsOpen = !settingsOpen"
            >
              <Settings />
            </Button>
            <Button variant="ghost" size="icon" :title="t('close_editor')" @click="handleClose">
              <X />
            </Button>
          </div>
        </header>

        <!-- Translation Error Banner -->
        <div
          v-if="translationError"
          class="px-4 py-1.5 text-xs bg-destructive/10 border-b border-destructive/25 text-destructive shrink-0"
        >
          {{ translationError }}
        </div>

        <!-- Editor + Split Translation Container -->
        <div class="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div ref="cmHostEl" class="vpe-cm-host" :style="editorColorStyleVars" />

          <!-- Floating Editing Toolbar: automatically shown above active edited span -->
          <Teleport to="body">
            <div
              v-if="activeSelection && floatingToolbarPos.visible"
              data-vpe-floating-toolbar
              :data-vpe-owner="owner"
              :style="{
                left: `${floatingToolbarPos.x}px`,
                top: `${floatingToolbarPos.y}px`,
                transform: 'translate(-50%, -100%)',
              }"
              :class="[
                'vpe-root fixed z-[10060] rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md outline-none',
                isDark && 'dark',
              ]"
              @mousedown.prevent
            >
              <div class="flex items-center gap-0.5">
                <SimpleTooltip :text="t('decrease_weight_by_0_1')" :dark="isDark" side="top">
                  <Button
                    variant="ghost"
                    size="icon"
                    @click="editor?.adjustWeightActive(-0.1)"
                  >
                    <Minus />
                  </Button>
                </SimpleTooltip>
                <SimpleTooltip :text="t('increase_weight_by_0_1')" :dark="isDark" side="top">
                  <Button
                    variant="ghost"
                    size="icon"
                    @click="editor?.adjustWeightActive(0.1)"
                  >
                    <Plus />
                  </Button>
                </SimpleTooltip>

                <div class="w-px h-4 bg-border mx-0.5" />

                <SimpleTooltip :text="t('toggle_mute_block')" :dark="isDark" side="top">
                  <Button
                    variant="ghost"
                    size="icon"
                    @click="editor?.toggleMuteActive()"
                  >
                    <Ban />
                  </Button>
                </SimpleTooltip>

                <div class="w-px h-4 bg-border mx-0.5" />

                <SimpleTooltip :text="t('expand_selection_alt')" :dark="isDark" side="top">
                  <Button
                    variant="ghost"
                    size="icon"
                    @click="editor?.expandSelection()"
                  >
                    <Maximize2 />
                  </Button>
                </SimpleTooltip>
                <SimpleTooltip :text="t('shrink_selection_alt')" :dark="isDark" side="top">
                  <Button
                    variant="ghost"
                    size="icon"
                    @click="editor?.shrinkSelection()"
                  >
                    <Minimize2 />
                  </Button>
                </SimpleTooltip>

                <div class="w-px h-4 bg-border mx-0.5" />

                <SimpleTooltip
                  :text="activeSelectionFavorite ? t('favorited_click_to_remove') : t('add_this_snippet_to_favorites')"
                  :dark="isDark"
                  side="top"
                >
                  <Button
                    variant="ghost"
                    size="icon"
                    @click="onToggleSelectionFavorite"
                  >
                    <Star
                      :class="[
                        'size-4 transition-colors',
                        activeSelectionFavorite
                          ? 'text-amber-500 fill-amber-500'
                          : 'text-muted-foreground',
                      ]"
                    />
                  </Button>
                </SimpleTooltip>
              </div>
            </div>
          </Teleport>

          <!-- shadcn-vue Autocomplete Dropdown with Match Highlighting -->
          <PromptAutocomplete
            :state="autocompleteState"
            :is-dark="isDark"
            :replace-underscore="config.replace_underscore_with_space"
            :get-favorite-image-url="(id, w) => api.getFavoriteImageUrl(id, w)"
            @select="editor?.applyAutocompleteItem($event)"
            @select-favorite="editor?.applyFavoriteItem($event)"
            @hover="editor?.setAutocompleteActiveIndex($event)"
          />
        </div>

        <!-- 3. Bottom AI Command Dock -->
        <Teleport :to="aiSidePanelEl ?? 'body'" :disabled="aiDockLayout !== 'right' || aiDockCollapsed || !aiSidePanelEl">
        <div ref="dockContainerEl" :class="aiDockLayout === 'right' && !aiDockCollapsed ? 'h-full min-h-0' : ''">
          <AiCommandDock
            v-model:chat-mode="chatMode"
            ref="aiDockRef"
            :is-dark="isDark"
            :layout="aiDockCollapsed ? 'bottom' : aiDockLayout"
            @toggle-layout="aiDockLayout = aiDockLayout === 'bottom' ? 'right' : 'bottom'"
            v-model:collapsed="aiDockCollapsed"
            v-model:apply-mode="aiApplyMode"
            @tagger-mode="mode => { if (activeDiff?.presetId === 'tagger') activeDiff.applyMode = mode; }"
            v-model:instruction="instruction"
            v-model:use-node-preview="useNodePreview"
            :active-preset="activePreset"
            :llm="config.llm"
            v-model:selection="modelOverrides[activePreset]"
            v-model:effort="currentEffort"
            @open-llm-settings="settingsTab = 'llm'; settingsOpen = true"
            :active-custom-preset="activeCustomPreset"
            :custom-presets="config.llm.custom_presets ?? []"
            v-model:system-prompt="activeSystemPrompt"
            :temp-image-uri="tempImageUri"
            :active-diff="activeDiff"
            :append-preview-translation="appendPreviewTranslation"
            :append-preview-translating="appendPreviewTranslating"
            :llm-loading="llmLoading"
            @select-mode="onSelectMode"
            @load-custom-preset="onLoadCustomPreset"
            @clear-custom-preset="onClearCustomPreset"
            @open-preset-settings="
              settingsTab = 'presets';
              settingsOpen = true;
            "
            @attach-vision-file="onAttachVisionFile"
            @clear-vision-image="onClearVisionImage"
            @run-llm="onRunLlm"
            @cancel-llm="onCancelLlm"
            @apply-diff="onApplyDiff"
            @discard-diff="onDiscardDiff"
            @translate-append-preview="onTranslateAppendPreview"
          />
        </div>
        </Teleport>

          </main>

        <!-- 4. Settings panel shares the stage width with the editor. -->
        <SettingsDrawer
          v-model:open="settingsOpen"
          v-model:active-tab="settingsTab"
          :config="config"
          :api="api"
          :dict-count="dictKeysRef.size"
          :is-dark="isDark"
          @header-mousedown="onHeaderMouseDown"
          @preview-appearance="onPreviewAppearance"
          @config-updated="onConfigUpdated"
          @dict-synced="onDictSynced"
          @status="statusMessage = $event"
        />
        </ResizablePanel>
      </ResizablePanelGroup>

      <div
        ref="aiSidePanelEl"
        v-show="aiDockLayout === 'right' && !aiDockCollapsed"
        :style="{ width: `${aiSideWidth}px` }"
        class="relative shrink-0 min-w-0 max-w-[50%] h-full border-l border-border bg-background"
      >
        <div
          class="absolute top-0 bottom-0 -left-1 w-2 z-30 cursor-ew-resize hover:bg-primary/20"
          :title="t('ai_resize_side')"
          @mousedown="onAiSideResizeMouseDown"
        />
      </div>

      <!-- Bottom-Right Resize Handle -->
      <div
        class="absolute right-0 top-0 bottom-4 w-1.5 z-40 cursor-ew-resize hover:bg-primary/20"
        :title="t('drag_to_resize_window')"
        @mousedown="onResizeMouseDown($event, 'width')"
      />
      <div
        class="absolute bottom-0 left-0 right-4 h-1.5 z-40 cursor-ns-resize hover:bg-primary/20"
        :title="t('drag_to_resize_window')"
        @mousedown="onResizeMouseDown($event, 'height')"
      />
      <div
        ref="resizeHandleEl"
        class="absolute right-0.5 bottom-0.5 w-4 h-4 z-40 cursor-nwse-resize text-muted-foreground hover:text-foreground flex items-center justify-center opacity-70 hover:opacity-100"
        :title="t('drag_to_resize_window')"
        @mousedown="onResizeMouseDown"
      >
        <svg viewBox="0 0 12 12" class="size-3 stroke-current fill-none" stroke-width="1.5" stroke-linecap="round">
          <path d="M11 3L3 11M11 7L7 11" />
        </svg>
      </div>
    </div>

    <TaggerDialog
      v-if="taggerDialogOpen"
      :is-dark="isDark"
      @cancel="taggerDialogOpen = false"
      @start="startTagger"
    />

    <ConfirmDialog
      v-model:open="splitSentencesConfirmOpen"
      :title="t('put_each_sentence_on_its_own_line')"
      :description="t('only_prose_is_split_tags_stay_in')"
      :confirm-text="t('yes')"
      :cancel-text="t('no')"
      :is-dark="isDark"
      @confirm="onConfirmSplitSentencesPerLine"
      @cancel="onCancelSplitSentencesPerLine"
    />

    <ConfirmDialog
      v-model:open="unfavoriteConfirmOpen"
      :title="t('remove_from_favorites')"
      :description="t('this_removes_the_snippet_and_any_preview')"
      :confirm-text="t('remove_favorite')"
      :cancel-text="t('keep')"
      :destructive="true"
      :is-dark="isDark"
      @confirm="onConfirmUnfavorite"
    />

    <FavoritesManager
      v-model:open="favoritesManagerOpen"
      :is-dark="isDark"
      :api="api"
      :favorites="favorites"
      :favorites-config="config.favorites"
      @favorites-changed="favorites = $event"
      @insert-favorite="onInsertFavoriteFromManager"
    />
  </div>
</template>
