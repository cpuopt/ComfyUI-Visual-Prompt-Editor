import { diffWords } from "diff";
import { VpeApiClient } from "../api/client";
import { LLMPresetId, TextRange } from "../types";

export type AIApplyMode = "replace" | "append";

export interface DiffPreviewSession {
  presetId: LLMPresetId | "tagger";
  applyMode: AIApplyMode;
  originalText: string;
  proposedText: string;
  targetRange: TextRange | null;
  parts: Array<{ value: string; added?: boolean; removed?: boolean }>;
}

export class AICopilotController {
  private tempImageBase64: string | null = null;
  private activeAbort: AbortController | null = null;

  constructor(private api: VpeApiClient) {}

  setTempImage(dataUri: string | null): void {
    this.tempImageBase64 = dataUri;
  }

  getTempImage(): string | null {
    return this.tempImageBase64;
  }

  cancel(): void {
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
  }

  async runPreset(params: {
    model?: string;
    effort?: string;
    presetId: LLMPresetId;
    applyMode?: AIApplyMode;
    selectedText: string;
    fullText: string;
    tags?: string;
    targetRange: TextRange | null;
    instruction?: string;
    systemPromptOverride?: string;
    nodeAssetHash?: string | null;
  }): Promise<DiffPreviewSession> {
    this.cancel();
    const controller = new AbortController();
    this.activeAbort = controller;

    try {
      const resp = await this.api.runLlm(
        {
          preset_id: params.presetId,
          model: params.model,
          reasoning_effort: params.effort || undefined,
          selected_text: params.selectedText,
          full_text: params.fullText,
          tags: params.tags,
          instruction: params.instruction,
          system_prompt_override: params.systemPromptOverride || undefined,
          asset_hash: this.tempImageBase64 ? null : params.nodeAssetHash ?? null,
          temp_image_base64: this.tempImageBase64,
        },
        controller.signal
      );

      const applyMode: AIApplyMode = params.applyMode ?? "replace";
      const originalScope = !params.targetRange ? params.fullText : params.selectedText;

      const parts = diffWords(originalScope, resp.result_text);
      return {
        presetId: params.presetId,
        applyMode,
        originalText: originalScope,
        proposedText: resp.result_text,
        targetRange: params.targetRange,
        parts,
      };
    } finally {
      if (this.activeAbort === controller) {
        this.activeAbort = null;
      }
    }
  }

  applyDiffToFullText(
    fullText: string,
    session: DiffPreviewSession,
    applyModeOverride?: AIApplyMode
  ): string {
    const effectiveMode = applyModeOverride ?? session.applyMode;
    if (effectiveMode === "append") {
      const incoming = session.proposedText.trim();
      if (!incoming) return fullText;
      if (!fullText.trim()) return incoming;
      return fullText.endsWith("\n") ? `${fullText}${incoming}` : `${fullText}\n${incoming}`;
    }
    if (!session.targetRange) {
      return session.proposedText;
    }
    return (
      fullText.slice(0, session.targetRange.from) +
      session.proposedText +
      fullText.slice(session.targetRange.to)
    );
  }
}
