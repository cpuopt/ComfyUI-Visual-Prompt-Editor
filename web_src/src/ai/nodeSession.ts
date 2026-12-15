import { ref, watch } from "vue";
import type { CustomLLMPreset, LLMPresetId } from "../types";
import type { VpeApiClient } from "../api/client";
import { AICopilotController, type AIApplyMode, type DiffPreviewSession } from "./copilot";

// Created by the node host, outside the modal's Vue effect scope.
export function createNodeSession(api: VpeApiClient, id = "") {
  const key = "vpe_ai_node_v1_" + id;
  const initial = {
    preset: "local_rewrite" as LLMPresetId,
    models: { local_rewrite: "", image_reverse_infer: "" },
    efforts: {} as Record<string, string>,
    mode: "replace" as AIApplyMode,
    diff: null as DiffPreviewSession | null,
    translation: null as string | null,
    chat: false,
    collapsed: true,
  };
  let saved = initial;
  try {
    const data = id && JSON.parse(localStorage.getItem(key) || "null");
    if (data && Object.hasOwn(initial.models, data.preset) &&
        typeof data.models?.local_rewrite === "string" && typeof data.models?.image_reverse_infer === "string" &&
        (!data.diff || Array.isArray(data.diff.parts))) saved = { ...initial, ...data };
  } catch { /* Storage is optional. */ }
  const activePreset = ref(saved.preset);
  const modelOverrides = ref(saved.models);
  const efforts = ref(saved.efforts);
  const aiApplyMode = ref(saved.mode);
  const activeDiff = ref(saved.diff);
  const appendPreviewTranslation = ref(saved.translation);
  const chatMode = ref(saved.chat);
  const aiDockCollapsed = ref(saved.collapsed);
  if (id) watch(() => ({
    preset: activePreset.value, models: modelOverrides.value, efforts: efforts.value,
    mode: aiApplyMode.value, diff: activeDiff.value, translation: appendPreviewTranslation.value,
    chat: chatMode.value, collapsed: aiDockCollapsed.value,
  }), snapshot => {
    try { localStorage.setItem(key, JSON.stringify(snapshot)); } catch { /* Keep live state on quota errors. */ }
  }, { deep: true, flush: "sync" });

  // Network handles and temporary images only live in the current page.
  return {
    activePreset, modelOverrides, efforts, aiApplyMode, activeDiff, appendPreviewTranslation, chatMode, aiDockCollapsed,
    copilot: new AICopilotController(api), seq: 0, tagger: null as AbortController | null,
    statusMessage: ref(""), lastError: "", llmLoading: ref(false), appendPreviewTranslating: ref(false),
    activeCustomPreset: ref<CustomLLMPreset | null>(null), activeSystemPrompt: ref(""),
    instruction: ref(""), useNodePreview: ref(true), tempImageUri: ref<string | null>(null),
  };
}
export type NodeSession = ReturnType<typeof createNodeSession>;
