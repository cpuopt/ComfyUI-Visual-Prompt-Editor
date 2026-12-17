import type { LlmProvider, PublicConfig } from "@/types";

export const BUILTIN_CLI_PROVIDERS: ReadonlyArray<{
  id: string;
  type: "agy" | "codex";
  name: string;
}> = [
  { id: "builtin_agy", type: "agy", name: "Gemini (agy)" },
  { id: "builtin_codex", type: "codex", name: "Codex" },
];

export function isBuiltinCliProvider(p?: LlmProvider): boolean {
  return p?.type === "agy" || p?.type === "codex";
}

export function cliLabel(p?: LlmProvider): string {
  return p?.type === "agy" ? "Gemini (agy)" : p?.type === "codex" ? "Codex" : "";
}

export function providersFor(llm?: PublicConfig["llm"]): LlmProvider[] {
  if (!llm) return [];
  const raw: LlmProvider[] = llm.providers
    ? llm.providers.map((p) => ({
        ...p,
        models: [...p.models],
        efforts: p.efforts ? { ...p.efforts } : undefined,
      }))
    : [
        {
          id: "legacy",
          type: "openai",
          name: "",
          base_url: llm.base_url,
          models: [...new Set([llm.model, llm.vision_model].filter(Boolean))],
        },
      ];

  const existingAgy = raw.find((p) => p.type === "agy");
  const existingCodex = raw.find((p) => p.type === "codex");
  const rest = raw.filter((p) => p !== existingAgy && p !== existingCodex);

  const agy: LlmProvider = existingAgy
    ? { ...existingAgy, name: existingAgy.name.trim() || "Gemini (agy)" }
    : { id: "builtin_agy", type: "agy", name: "Gemini (agy)", base_url: "", models: [], efforts: {} };

  const codex: LlmProvider = existingCodex
    ? { ...existingCodex, name: existingCodex.name.trim() || "Codex" }
    : { id: "builtin_codex", type: "codex", name: "Codex", base_url: "", models: [], efforts: {} };

  return [agy, codex, ...rest];
}

export function modelGroups(providers: LlmProvider[]) {
  return providers
    .filter((p) => (cliLabel(p) || p.base_url.trim()) && p.models.length)
    .map((p) => ({
      id: p.id,
      label: p.name.trim() || cliLabel(p) || p.base_url,
      url: p.base_url,
      items: p.models.map((label) => ({
        label,
        value: p.id === "legacy" ? label : `@${p.id}:${label}`,
      })),
    }));
}

export function modelLabel(providers: LlmProvider[], value: string) {
  for (const group of modelGroups(providers)) {
    const item = group.items.find((i) => i.value === value);
    if (item) return `${group.label} / ${item.label}`;
  }
  return "";
}

export function effortOptions(providers: LlmProvider[], ref: string) {
  for (const group of modelGroups(providers)) {
    const item = group.items.find((i) => i.value === ref);
    if (!item) continue;
    const provider = providers.find((p) => p.id === group.id);
    const levels = provider?.efforts?.[item.label];
    if (Array.isArray(levels)) return { levels, manual: false };
    if (cliLabel(provider)) return { levels: [], manual: false };
    return { levels: ["none", "minimal", "low", "medium", "high", "xhigh", "max"], manual: true };
  }
  return { levels: [] as string[], manual: false };
}
