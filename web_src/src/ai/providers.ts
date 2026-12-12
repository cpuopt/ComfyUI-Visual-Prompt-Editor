import type { LlmProvider, PublicConfig } from "@/types";

export function providersFor(llm?: PublicConfig["llm"]): LlmProvider[] {
  if (!llm) return [];
  return llm.providers ?? [{ id: "legacy", name: "", base_url: llm.base_url,
    models: [...new Set([llm.model, llm.vision_model].filter(Boolean))] }];
}

export function cliLabel(p?: LlmProvider) {
  return p?.type === "agy" ? "Antigravity" : p?.type === "codex" ? "Codex" : "";
}

export function modelGroups(providers: LlmProvider[]) {
  return providers.filter(p => (cliLabel(p) || p.base_url.trim()) && p.models.length).map(p => ({
    id: p.id, label: p.name.trim() || cliLabel(p) || p.base_url, url: p.base_url,
    items: p.models.map(label => ({ label, value: p.id === "legacy" ? label : `@${p.id}:${label}` })),
  }));
}

export function modelLabel(providers: LlmProvider[], value: string) {
  for (const group of modelGroups(providers)) {
    const item = group.items.find(i => i.value === value);
    if (item) return `${group.label} / ${item.label}`;
  }
  return "";
}

export function effortOptions(providers: LlmProvider[], ref: string) {
  for (const group of modelGroups(providers)) {
    const item = group.items.find(i => i.value === ref);
    if (!item) continue;
    const levels = providers.find(p => p.id === group.id)?.efforts?.[item.label];
    if (Array.isArray(levels)) return { levels, manual: false };
    if (cliLabel(providers.find(p => p.id === group.id))) return { levels: [], manual: false };
    return { levels: ["none", "minimal", "low", "medium", "high", "xhigh", "max"], manual: true };
  }
  return { levels: [] as string[], manual: false };
}
