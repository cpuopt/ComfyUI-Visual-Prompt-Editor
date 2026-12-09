import "./styles.css";
import { ComfyHostAdapter } from "./host/adapter";
import { setLocale } from "./i18n";

const EXTENSION_NAME = "ComfyUI.VisualPromptEditor";
const TARGET_NODE_NAME = "VisualPromptEditorNode";

interface ComfyAppLike {
  extensionManager?: { setting?: { get(id: string): unknown } };
  ui?: { settings?: EventTarget & { getSettingValue?(id: string): unknown } };
  registerExtension: (ext: {
    name: string;
    setup?: () => void;
    beforeRegisterNodeDef?: (
      nodeType: { prototype: { onNodeCreated?: () => void } },
      nodeData: { name: string }
    ) => void;
  }) => void;
}

async function resolveComfyApp(): Promise<ComfyAppLike | null> {
  const win = window as unknown as {
    comfyAPI?: { app?: { app?: ComfyAppLike } };
    app?: ComfyAppLike;
  };
  if (win.comfyAPI?.app?.app) {
    return win.comfyAPI.app.app;
  }
  if (win.app) {
    return win.app;
  }
  try {
    const appModulePath = "../../scripts/app.js";
    const mod = (await import(/* @vite-ignore */ appModulePath)) as { app?: ComfyAppLike };
    return mod.app || null;
  } catch {
    return null;
  }
}

function ensureStylesheetLoaded(): void {
  const id = "vpe-bundled-stylesheet";
  if (document.getElementById(id)) {
    return;
  }
  const link = document.createElement("link");
  link.id = id;
  link.rel = "stylesheet";
  link.href = new URL("./visual_prompt_editor.css", import.meta.url).href;
  document.head.appendChild(link);
}

void (async () => {
  ensureStylesheetLoaded();
  const app = await resolveComfyApp();
  if (!app) {
    return;
  }
  const adapter = new ComfyHostAdapter();
  const root = document.documentElement;
  const legacySettings = app.ui?.settings;
  const syncLocale = () => setLocale(
    app.extensionManager?.setting?.get("Comfy.Locale") ??
    legacySettings?.getSettingValue?.("Comfy.Locale") ??
    root.lang
  );
  app.registerExtension({
    name: EXTENSION_NAME,
    setup() {
      syncLocale();
      // Current ComfyUI publishes the active locale on <html>. Older frontends
      // expose the locale change through the legacy settings event.
      new MutationObserver(() => setLocale(root.lang)).observe(root, {
        attributes: true,
        attributeFilter: ["lang"],
      });
      legacySettings?.addEventListener?.("Comfy.Locale.change", syncLocale);
    },
    beforeRegisterNodeDef(nodeType, nodeData) {
      if (nodeData.name !== TARGET_NODE_NAME) {
        return;
      }
      syncLocale();
      const origOnNodeCreated = nodeType.prototype.onNodeCreated;
      nodeType.prototype.onNodeCreated = function onNodeCreated(this: unknown) {
        const result = origOnNodeCreated?.apply(this);
        adapter.attachToNode(this as Parameters<ComfyHostAdapter["attachToNode"]>[0]);
        return result;
      };
    },
  });
})();
