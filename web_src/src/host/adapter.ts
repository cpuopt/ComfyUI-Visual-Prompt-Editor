import { t } from "@/i18n";
import { createApp, h, reactive, type App } from "vue";
import { VpeApiClient } from "../api/client";
import NodeCard from "../components/node/NodeCard.vue";
import { createNodeSession, type NodeSession } from "../ai/nodeSession";
import { VisualPromptModalHost } from "../modal/modalHost";
import {
  DEFAULT_EDITOR_APPEARANCE,
  MAX_PREVIEW_IMAGES,
  PublicConfig,
  TranslationDisplayMode,
  VpeMetaV1,
  VpeModalBounds,
  VpePreviewCollection,
  VpePreviewItem,
} from "../types";
import {
  createPreviewId,
  emptyPreviewMeta,
  getActivePreviewItem,
  normalizePreviewCollection,
  restorePreviewSelection,
} from "../utils/previewHelper";

interface ComfyWidgetLike {
  name: string;
  type?: string;
  value: unknown;
  hidden?: boolean;
  inputEl?: HTMLElement;
  computeSize?: (width?: number) => [number, number];
  callback?: (value: unknown) => void;
  serializeValue?: () => string;
}

function hideNativeWidget(widget: ComfyWidgetLike | undefined): void {
  if (!widget) return;
  widget.type = "hidden";
  widget.hidden = true;
  widget.computeSize = () => [0, -4];
  if (widget.inputEl) {
    widget.inputEl.style.display = "none";
  }
}

interface ComfyNodeLike {
  id?: number | string;
  size?: [number, number];
  properties: Record<string, unknown>;
  widgets?: ComfyWidgetLike[];
  graph?: { id?: string; change?: () => void };
  setSize?: (size: [number, number]) => void;
  addWidget?: (
    type: string,
    name: string,
    value: unknown,
    callback: () => void,
    options?: Record<string, unknown>
  ) => unknown;
  addDOMWidget?: (
    name: string,
    type: string,
    element: HTMLElement,
    options?: Record<string, unknown>
  ) => unknown;
  onConfigure?: (info: Record<string, unknown>) => void;
  onSerialize?: (o: Record<string, unknown>) => void;
  onRemoved?: () => void;
  setDirtyCanvas?: (fg: boolean, bg?: boolean) => void;
}

function defaultMeta(): VpeMetaV1 {
  return {
    schema_version: 2,
    preview: emptyPreviewMeta(),
    previews: [],
    active_preview_index: 0,
  };
}

function readMeta(node: ComfyNodeLike): VpeMetaV1 {
  node.properties = node.properties || {};
  const existing = node.properties.vpe_meta as Partial<VpeMetaV1> | undefined;
  if (existing && (existing.schema_version === 1 || existing.schema_version === 2)) {
    const col = normalizePreviewCollection(
      existing.previews,
      existing.active_preview_index,
      existing.preview
    );
    const active = getActivePreviewItem(col);
    return {
      schema_version: 2,
      preview: active
        ? {
            source_url: active.source_url,
            asset_hash: active.asset_hash,
            inline_base64: active.inline_base64,
          }
        : emptyPreviewMeta(),
      previews: col.items,
      active_preview_index: col.active_index,
      modal_bounds: existing.modal_bounds ?? null,
      translation_mode:
        existing.translation_mode === "off" ||
        existing.translation_mode === "interleaved" ||
        existing.translation_mode === "split"
          ? existing.translation_mode
          : null,
    };
  }
  const fresh = defaultMeta();
  node.properties.vpe_meta = fresh;
  return fresh;
}

function writeMeta(node: ComfyNodeLike, meta: VpeMetaV1, embedBase64: boolean): VpeMetaV1 {
  node.properties = node.properties || {};
  const col = normalizePreviewCollection(
    meta.previews,
    meta.active_preview_index,
    meta.preview
  );
  const sanitizedItems: VpePreviewItem[] = col.items.map((item) => ({
    id: item.id,
    source_url: item.source_url,
    asset_hash: item.asset_hash,
    inline_base64: embedBase64 ? item.inline_base64 : null,
  }));
  const active = sanitizedItems[col.active_index] ?? null;

  const toStore: VpeMetaV1 = {
    schema_version: 2,
    preview: active
      ? {
          source_url: active.source_url,
          asset_hash: active.asset_hash,
          inline_base64: active.inline_base64,
        }
      : emptyPreviewMeta(),
    previews: sanitizedItems,
    active_preview_index: col.active_index,
    modal_bounds: meta.modal_bounds ?? null,
    translation_mode: meta.translation_mode ?? null,
  };
  node.properties.vpe_meta = toStore;
  node.graph?.change?.();
  node.setDirtyCanvas?.(true, true);
  return toStore;
}

function getCollectionFromMeta(meta: VpeMetaV1): VpePreviewCollection {
  return normalizePreviewCollection(meta.previews, meta.active_preview_index, meta.preview);
}

function readStoredNodeBounds(node: ComfyNodeLike): VpeModalBounds | null {
  const meta = readMeta(node);
  if (meta.modal_bounds) {
    return meta.modal_bounds;
  }
  const nodeId = getNodeIdString(node);
  if (!nodeId) return null;
  try {
    const raw = localStorage.getItem(`vpe_node_bounds_${nodeId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VpeModalBounds>;
    if (
      typeof parsed.left === "number" &&
      typeof parsed.top === "number" &&
      typeof parsed.width === "number" &&
      typeof parsed.height === "number"
    ) {
      return {
        left: parsed.left,
        top: parsed.top,
        width: parsed.width,
        height: parsed.height,
      };
    }
  } catch {
    // Ignore invalid storage
  }
  return null;
}

function saveStoredNodeBounds(node: ComfyNodeLike, bounds: VpeModalBounds, embedBase64: boolean): void {
  const meta = readMeta(node);
  meta.modal_bounds = bounds;
  writeMeta(node, meta, embedBase64);
  const nodeId = getNodeIdString(node);
  if (nodeId) {
    try {
      localStorage.setItem(`vpe_node_bounds_${nodeId}`, JSON.stringify(bounds));
    } catch {
      // Ignore storage quota errors
    }
  }
}

function readStoredNodeTranslationMode(node: ComfyNodeLike): TranslationDisplayMode {
  const meta = readMeta(node);
  if (
    meta.translation_mode === "off" ||
    meta.translation_mode === "interleaved" ||
    meta.translation_mode === "split"
  ) {
    return meta.translation_mode;
  }
  const nodeId = getNodeIdString(node);
  if (nodeId) {
    try {
      const saved = localStorage.getItem(`vpe_node_trans_mode_${nodeId}`);
      if (saved === "off" || saved === "interleaved" || saved === "split") {
        return saved;
      }
    } catch {
      // Ignore storage errors
    }
  }
  return "interleaved";
}

function saveStoredNodeTranslationMode(
  node: ComfyNodeLike,
  mode: TranslationDisplayMode,
  embedBase64: boolean
): void {
  const meta = readMeta(node);
  meta.translation_mode = mode;
  writeMeta(node, meta, embedBase64);
  const nodeId = getNodeIdString(node);
  if (nodeId) {
    try {
      localStorage.setItem(`vpe_node_trans_mode_${nodeId}`, mode);
    } catch {
      // Ignore storage quota errors
    }
  }
}

function getNodeIdString(node: ComfyNodeLike): string {
  return node.id !== undefined && node.id !== null && String(node.id) !== "-1"
    ? String(node.id)
    : "";
}

function defaultPublicConfig(): PublicConfig {
  return {
    dict_url: "",
    replace_underscore_with_space: true,
    auto_space_after_comma: true,
    embed_base64_in_workflow: false,
    auto_cache_preview_url: true,
    asset_cache_max_mb: 256,
    expand_shortcut: "Alt+Shift+ArrowRight",
    shrink_shortcut: "Alt+Shift+ArrowLeft",
    editor_appearance: { ...DEFAULT_EDITOR_APPEARANCE },
    translation: {
      provider: "bing",
      auto_translate_on_exit: true,
      target_lang: "zh",
      third_party_url: "",
      third_party_model: "",
    },
    llm: {
      base_url: "",
      model: "",
      vision_model: "",
      timeout_seconds: 30,
    },
    favorites: {
      recent_used_count: 1,
      recent_added_count: 1,
    },
  };
}

export class ComfyHostAdapter {
  private api = new VpeApiClient();
  private dictKeys = new Set<string>();
  private dictLoaded = false;
  private dictKeysPromise: Promise<Set<string>> | null = null;
  private config: PublicConfig | null = null;
  private configPromise: Promise<PublicConfig> | null = null;

  private async ensureConfig(): Promise<PublicConfig> {
    if (this.config) {
      return this.config;
    }
    if (!this.configPromise) {
      this.configPromise = this.api
        .getConfig()
        .then((cfg) => {
          this.config = cfg;
          return cfg;
        })
        .finally(() => {
          this.configPromise = null;
        });
    }
    return this.configPromise;
  }

  private async ensureDictKeys(force = false): Promise<Set<string>> {
    if (this.dictLoaded && !force) {
      return this.dictKeys;
    }
    if (!this.dictKeysPromise || force) {
      this.dictKeysPromise = this.api
        .fetchDictionaryKeys()
        .then((payload) => {
          this.dictKeys = new Set(payload.keys);
          this.dictLoaded = true;
          return this.dictKeys;
        })
        .catch(() => {
          // Keep existing key set if offline
          return this.dictKeys;
        })
        .finally(() => {
          this.dictKeysPromise = null;
        });
    }
    return this.dictKeysPromise;
  }

  attachToNode(node: ComfyNodeLike): void {
    const selfWidget = node.widgets?.find((w) => w.name === "self_text");
    const sepWidget = node.widgets?.find((w) => w.name === "separator");
    hideNativeWidget(selfWidget);
    hideNativeWidget(sepWidget);
    const previewWidget = node.widgets?.find((w) => w.name === "preview_hash");
    hideNativeWidget(previewWidget);
    if (previewWidget) {
      // Include the selection in ComfyUI's execution cache key, even after workflow restore.
      previewWidget.serializeValue = () =>
        getActivePreviewItem(getCollectionFromMeta(readMeta(node)))?.asset_hash ?? "";
    }

    const root = document.createElement("div");
    root.style.width = "100%";
    root.style.height = "100%";
    root.style.minWidth = "0";
    root.style.minHeight = "0";
    root.style.display = "flex";
    root.style.flexDirection = "column";

    const cardState = reactive({
      selfText: String(selfWidget?.value ?? ""),
      separator: String(sepWidget?.value ?? ", "),
      previews: [] as VpePreviewItem[],
      activeIndex: 0,
      previewStatus: "",
      urlLoading: false,
      editorOpen: false,
    });

    let cardVmRef: { clearLocalUrl: () => void; showToast: (msg: string) => void } | null = null;
    let activeModal: VisualPromptModalHost | null = null;

    const syncWidgetValuesToCard = () => {
      if (selfWidget) {
        cardState.selfText = String(selfWidget.value ?? "");
      }
      if (sepWidget) {
        cardState.separator = String(sepWidget.value ?? ", ");
      }
    };

    let previewRevision = 0;
    let saveQueue = Promise.resolve();
    const persistMeta = (meta: VpeMetaV1, embedBase64: boolean) => {
      const stored = writeMeta(node, meta, embedBase64);
      const nodeId = getNodeIdString(node);
      if (nodeId) {
        saveQueue = saveQueue.then(() =>
          this.api.saveNodePreview(nodeId, {
            ...stored.preview,
            items: stored.previews ?? [],
            active_index: stored.active_preview_index ?? 0,
          })
        ).catch(() => {
          // Non-fatal: workflow properties already hold the metadata
        });
      }
    };

    const applyCollection = async (next: VpePreviewCollection) => {
      const revision = ++previewRevision;
      const cfg = this.config ?? await this.ensureConfig();
      if (revision !== previewRevision) return;
      const meta = readMeta(node);
      const normalized = normalizePreviewCollection(next.items, next.active_index);
      meta.previews = normalized.items;
      meta.active_preview_index = normalized.active_index;
      const active = getActivePreviewItem(normalized);
      meta.preview = active
        ? {
            source_url: active.source_url,
            asset_hash: active.asset_hash,
            inline_base64: active.inline_base64,
          }
        : emptyPreviewMeta();
      persistMeta(meta, cfg.embed_base64_in_workflow);
      await renderPreview(false);
    };

    let aiSession: NodeSession | undefined;
    const openEditorModal = (tagOnOpen = false) => {
      if (activeModal || cardState.editorOpen) return;
      cardState.editorOpen = true;

      const initialText = String(selfWidget?.value ?? cardState.selfText);
      const meta = readMeta(node);
      const collection = getCollectionFromMeta(meta);
      const initialConfig = this.config ?? defaultPublicConfig();

      const modal = new VisualPromptModalHost({
        aiSession: aiSession ??= createNodeSession(this.api, getNodeIdString(node)
          ? JSON.stringify([node.graph?.id ?? "", getNodeIdString(node)]) : ""),
        api: this.api,
        initialText,
        previewCollection: collection,
        tagOnOpen,
        initialBounds: readStoredNodeBounds(node),
        initialTranslationMode: readStoredNodeTranslationMode(node),
        dictKeys: this.dictKeys,
        config: initialConfig,
        onTextSync: (newText) => {
          cardState.selfText = newText;
          if (selfWidget) {
            selfWidget.value = newText;
            selfWidget.callback?.(newText);
          }
          node.setDirtyCanvas?.(true, true);
        },
        onPreviewCollectionChange: (nextCol) => {
          void applyCollection(nextCol);
        },
        onBoundsChange: (bounds) => {
          saveStoredNodeBounds(node, bounds, this.config?.embed_base64_in_workflow ?? false);
        },
        onTranslationModeChange: (mode) => {
          saveStoredNodeTranslationMode(node, mode, this.config?.embed_base64_in_workflow ?? false);
        },
        onConfigUpdated: (updated) => {
          this.config = updated;
        },
        onDictSynced: async () => {
          const refreshed = await this.ensureDictKeys(true);
          activeModal?.setDictKeys(refreshed);
        },
        onClose: () => {
          activeModal = null;
          cardState.editorOpen = false;
        },
      });
      activeModal = modal;

      if (!this.config) {
        void this.ensureConfig()
          .then((cfg) => {
            modal.setConfig(cfg);
          })
          .catch(() => {
            // Keep default fallback config if offline
          });
      }

      if (!this.dictLoaded) {
        void this.ensureDictKeys()
          .then((keys) => {
            if (keys.size > 0) {
              modal.setDictKeys(keys);
            }
          })
          .catch(() => {
            // Keep existing key set if offline
          });
      }
    };

    const renderPreview = async (allowBackendFallback = true) => {
      const revision = ++previewRevision;
      const meta = readMeta(node);
      let col = getCollectionFromMeta(meta);

      if (allowBackendFallback && col.items.length !== 1) {
        const nodeId = getNodeIdString(node);
        if (nodeId) {
          try {
            await saveQueue;
            if (revision !== previewRevision) return;
            const saved = await this.api.getNodePreview(nodeId);
            if (revision !== previewRevision) return;
            if (saved) {
              const restored = restorePreviewSelection(col, normalizePreviewCollection(
                saved.items,
                saved.active_index,
                {
                  source_url: saved.source_url || "",
                  asset_hash: saved.asset_hash ?? null,
                  inline_base64: saved.inline_base64 ?? null,
                }
              ));
              if (restored !== col && restored.items.length > 0) {
                col = restored;
                meta.previews = restored.items;
                meta.active_preview_index = restored.active_index;
                const active = getActivePreviewItem(restored);
                meta.preview = active
                  ? {
                      source_url: active.source_url,
                      asset_hash: active.asset_hash,
                      inline_base64: active.inline_base64,
                    }
                  : emptyPreviewMeta();
                const cfg = await this.ensureConfig();
                if (revision !== previewRevision) return;
                writeMeta(node, meta, cfg.embed_base64_in_workflow);
              }
            }
          } catch {
            // Ignore fallback errors
          }
        }
      }

      // Auto-cache active item if it only has source_url
      const active = getActivePreviewItem(col);
      if (active && !active.asset_hash && active.source_url) {
        try {
          const cfg = await this.ensureConfig();
          if (cfg.auto_cache_preview_url) {
            const cached = await this.api.cacheImageUrl(
              active.source_url,
              cfg.embed_base64_in_workflow
            );
            if (revision !== previewRevision) return;
            active.asset_hash = cached.asset_hash;
            active.inline_base64 = cached.inline_base64 ?? null;
            meta.previews = col.items;
            meta.active_preview_index = col.active_index;
            persistMeta(meta, cfg.embed_base64_in_workflow);
          }
        } catch {
          // Keep existing fallback (inline_base64 or empty)
        }
      }

      if (revision !== previewRevision) return;
      cardState.previews = col.items.map((it) => ({ ...it }));
      cardState.activeIndex = col.active_index;
      if (previewWidget) previewWidget.value = active?.asset_hash ?? "";
      cardState.previewStatus = "";
      activeModal?.setPreviewCollection({
        items: col.items.map((it) => ({ ...it })),
        active_index: col.active_index,
      });
    };

    const uploadBlob = async (blob: Blob, mode: "append" | "replace") => {
      const meta = readMeta(node);
      const col = getCollectionFromMeta(meta);
      if (mode === "append" && col.items.length >= MAX_PREVIEW_IMAGES) {
        cardVmRef?.showToast(t('up_to_reference_images_are_supported', MAX_PREVIEW_IMAGES));
        return;
      }
      cardState.previewStatus = t('uploading_image');
      try {
        const cfg = await this.ensureConfig();
        const uploaded = await this.api.uploadImageBlob(blob, cfg.embed_base64_in_workflow);
        const newItem: VpePreviewItem = {
          id: createPreviewId(),
          source_url: "",
          asset_hash: uploaded.asset_hash,
          inline_base64: uploaded.inline_base64 ?? null,
        };
        if (mode === "replace" && col.items.length > 0) {
          const idx = Math.max(0, Math.min(col.active_index, col.items.length - 1));
          const nextItems = [...col.items];
          nextItems[idx] = { ...newItem, id: col.items[idx].id };
          await applyCollection({ items: nextItems, active_index: idx });
        } else {
          const nextItems = [...col.items, newItem];
          await applyCollection({ items: nextItems, active_index: nextItems.length - 1 });
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        cardState.previewStatus = t('upload_failed', msg);
        cardVmRef?.showToast(t('upload_failed', msg.slice(0, 32)));
      }
    };

    const fetchUrlImage = async (rawUrl: string, mode: "append" | "replace") => {
      const url = rawUrl.trim();
      if (!url) return;
      const meta = readMeta(node);
      const col = getCollectionFromMeta(meta);
      if (mode === "append" && col.items.length >= MAX_PREVIEW_IMAGES) {
        cardVmRef?.showToast(t('up_to_reference_images_are_supported', MAX_PREVIEW_IMAGES));
        return;
      }
      const cfg = await this.ensureConfig();
      cardState.urlLoading = true;
      cardState.previewStatus = t('fetching_image_from_url');
      try {
        const cached = await this.api.cacheImageUrl(url, cfg.embed_base64_in_workflow);
        const newItem: VpePreviewItem = {
          id: createPreviewId(),
          source_url: url,
          asset_hash: cached.asset_hash,
          inline_base64: cached.inline_base64 ?? null,
        };
        if (mode === "replace" && col.items.length > 0) {
          const idx = Math.max(0, Math.min(col.active_index, col.items.length - 1));
          const nextItems = [...col.items];
          nextItems[idx] = { ...newItem, id: col.items[idx].id };
          await applyCollection({ items: nextItems, active_index: idx });
        } else {
          const nextItems = [...col.items, newItem];
          await applyCollection({ items: nextItems, active_index: nextItems.length - 1 });
          cardVmRef?.clearLocalUrl();
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        cardState.previewStatus = t('could_not_fetch_url', msg);
        cardVmRef?.showToast(t('fetch_failed_334', msg.slice(0, 32)));
      } finally {
        cardState.urlLoading = false;
      }
    };

    const onPaste = async (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (!blob) continue;
          e.preventDefault();
          await uploadBlob(blob, "append");
          return;
        }
      }

      const html = e.clipboardData?.getData("text/html") || "";
      const imgMatch = html.match(/<img[^>]+src=["'](https?:\/\/[^"']+)["']/i);
      const plain = (e.clipboardData?.getData("text/plain") || "").trim();
      const url = imgMatch?.[1] || (/^https?:\/\//i.test(plain) ? plain : "");
      if (url) {
        e.preventDefault();
        await fetchUrlImage(url, "append");
      }
    };

    const onSelectPreview = async (index: number) => {
      const meta = readMeta(node);
      const col = getCollectionFromMeta(meta);
      if (col.items.length === 0) return;
      const clamped = Math.max(0, Math.min(index, col.items.length - 1));
      if (clamped === col.active_index) return;
      await applyCollection({ items: col.items, active_index: clamped });
    };

    const onRemovePreview = async (index: number) => {
      const meta = readMeta(node);
      const col = getCollectionFromMeta(meta);
      if (index < 0 || index >= col.items.length) return;
      const nextItems = col.items.filter((_, i) => i !== index);
      let nextActive = col.active_index;
      if (nextItems.length === 0) {
        nextActive = 0;
      } else if (index < nextActive) {
        nextActive -= 1;
      } else if (nextActive >= nextItems.length) {
        nextActive = nextItems.length - 1;
      }
      await applyCollection({ items: nextItems, active_index: nextActive });
    };

    const onClearAllPreviews = async () => {
      await applyCollection({ items: [], active_index: 0 });
    };

    const onSetCoverPreview = async (index: number) => {
      const meta = readMeta(node);
      const col = getCollectionFromMeta(meta);
      if (index <= 0 || index >= col.items.length) return;
      const nextItems = [...col.items];
      const [moved] = nextItems.splice(index, 1);
      nextItems.unshift(moved);
      await applyCollection({ items: nextItems, active_index: 0 });
      cardVmRef?.showToast(t('moved_image_to_first_position'));
    };

    // An explicit divider drag can grow the node, but never sets a new resize floor.
    const onRequestHeight = (height: number) => {
      const curW = node.size?.[0] ?? 320;
      const curH = node.size?.[1] ?? 0;
      const targetNodeH = curH + Math.max(0, height - root.clientHeight);
      if (targetNodeH > curH && typeof node.setSize === "function") {
        node.setSize([curW, targetNodeH]);
      }
      node.setDirtyCanvas?.(true, true);
    };

    const nodeApp: App<Element> = createApp({
      render() {
        return h(NodeCard, {
          ref: (inst: unknown) => {
            cardVmRef =
              (inst as { clearLocalUrl: () => void; showToast: (msg: string) => void } | null) ??
              null;
          },
          selfText: cardState.selfText,
          separator: cardState.separator,
          previews: cardState.previews,
          activeIndex: cardState.activeIndex,
          previewStatus: cardState.previewStatus,
          urlLoading: cardState.urlLoading,
          editorOpen: cardState.editorOpen,
          "onUpdate:selfText": (val: string) => {
            cardState.selfText = val;
            if (selfWidget) {
              selfWidget.value = val;
              selfWidget.callback?.(val);
            }
            node.setDirtyCanvas?.(true, true);
          },
          "onUpdate:separator": (val: string) => {
            cardState.separator = val;
            if (sepWidget) {
              sepWidget.value = val;
              sepWidget.callback?.(val);
            }
            node.setDirtyCanvas?.(true, true);
          },
          onSelectPreview: (idx: number) => void onSelectPreview(idx),
          onUrlAppend: (val: string) => void fetchUrlImage(val, "append"),
          onUrlReplace: (val: string) => void fetchUrlImage(val, "replace"),
          onPasteEvent: (ev: ClipboardEvent) => void onPaste(ev),
          onAppendFile: (file: Blob) => void uploadBlob(file, "append"),
          onReplaceFile: (file: Blob) => void uploadBlob(file, "replace"),
          onRemovePreview: (idx: number) => void onRemovePreview(idx),
          onClearAllPreviews: () => void onClearAllPreviews(),
          onSetCoverPreview: (idx: number) => void onSetCoverPreview(idx),
          onRequestHeight,
          onOpenEditor: () => void openEditorModal(),
          onRunTagger: () => void openEditorModal(true),
        });
      },
    });
    nodeApp.mount(root);

    if (typeof node.addDOMWidget === "function") {
      node.addDOMWidget("vpe_preview_panel", "vpe_panel", root, {
        serialize: false,
        hideOnZoom: false,
        // Compact prompt, dividers and bottom controls only. Images take spare space.
        getMinHeight: () => 196,
      });
    }

    const origOnConfigure = node.onConfigure;
    node.onConfigure = (info: Record<string, unknown>) => {
      origOnConfigure?.call(node, info);
      const props = info?.properties as Record<string, unknown> | undefined;
      if (props && props.vpe_meta) {
        node.properties = node.properties || {};
        node.properties.vpe_meta = props.vpe_meta;
      }
      syncWidgetValuesToCard();
      void renderPreview(true);
    };

    const origOnSerialize = node.onSerialize;
    node.onSerialize = (o: Record<string, unknown>) => {
      origOnSerialize?.call(node, o);
      const meta = readMeta(node);
      o.properties = (o.properties as Record<string, unknown>) || {};
      (o.properties as Record<string, unknown>).vpe_meta = meta;
    };

    const origOnRemoved = node.onRemoved;
    node.onRemoved = () => {
      activeModal?.destroy();
      activeModal = null;
      cardState.editorOpen = false;
      nodeApp.unmount();
      origOnRemoved?.call(node);
    };

    queueMicrotask(() => {
      syncWidgetValuesToCard();
      if (!previewRevision) void renderPreview(true);
    });
  }
}
