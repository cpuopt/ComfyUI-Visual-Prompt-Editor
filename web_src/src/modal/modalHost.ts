import type { NodeSession } from "../ai/nodeSession";
import { createApp, h, type App } from "vue";
import { VpeApiClient } from "../api/client";
import EditorModal from "../components/editor/EditorModal.vue";
import {
  PublicConfig,
  TranslationDisplayMode,
  VpeModalBounds,
  VpePreviewCollection,
} from "../types";

export interface ModalHostParams {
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
}

interface EditorModalExposed {
  setDictKeys: (keys: Set<string>) => void;
  setPreviewCollection: (collection: VpePreviewCollection) => void;
  setConfig: (cfg: PublicConfig) => void;
  emitCurrentBounds: () => void;
}

/**
 * Thin mount host that renders the Vue 3 + shadcn-vue EditorModal into document.body
 * while preserving the exact imperative ModalHost contract used by main.ts.
 */
export class VisualPromptModalHost {
  private mountEl: HTMLDivElement;
  private app: App<Element>;
  private vmRef: EditorModalExposed | null = null;
  private destroyed = false;

  constructor(private params: ModalHostParams) {
    this.mountEl = document.createElement("div");
    this.mountEl.className = "vpe-vue-mount";
    document.body.appendChild(this.mountEl);

    const self = this;
    this.app = createApp({
      render() {
        return h(EditorModal, {
          ref: (instance: unknown) => {
            self.vmRef = (instance as EditorModalExposed | null) ?? null;
          },
          api: params.api,
          aiSession: params.aiSession,
          initialText: params.initialText,
          previewCollection: params.previewCollection,
          tagOnOpen: params.tagOnOpen,
          initialBounds: params.initialBounds,
          initialTranslationMode: params.initialTranslationMode,
          dictKeys: params.dictKeys,
          config: params.config,
          onTextSync: params.onTextSync,
          onPreviewCollectionChange: params.onPreviewCollectionChange,
          onBoundsChange: params.onBoundsChange,
          onTranslationModeChange: params.onTranslationModeChange,
          onConfigUpdated: params.onConfigUpdated,
          onDictSynced: params.onDictSynced,
          onClose: () => self.destroy(),
        });
      },
    });

    this.app.mount(this.mountEl);
  }

  setDictKeys(keys: Set<string>): void {
    if (this.destroyed) return;
    this.vmRef?.setDictKeys(keys);
  }

  setPreviewCollection(collection: VpePreviewCollection): void {
    if (this.destroyed) return;
    this.vmRef?.setPreviewCollection(collection);
  }

  setConfig(cfg: PublicConfig): void {
    if (this.destroyed) return;
    this.vmRef?.setConfig(cfg);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.vmRef?.emitCurrentBounds();
    this.app.unmount();
    this.mountEl.remove();
    this.params.onClose();
  }
}
