import { describe, expect, it } from "vitest";
import { cliLabel, isBuiltinCliProvider, providersFor } from "../src/ai/providers";
import type { PublicConfig } from "../src/types";

describe("providersFor built-in pinned CLI providers", () => {
  it("always injects pinned Gemini (agy) and Codex on empty or custom-only configs", () => {
    const llm: PublicConfig["llm"] = {
      providers: [
        { id: "p1", type: "openai", name: "OpenRouter", base_url: "https://openrouter.ai/api/v1", models: ["m1"] },
      ],
      base_url: "",
      model: "",
      vision_model: "",
      timeout_seconds: 180,
    };
    const result = providersFor(llm);
    expect(result.map((p) => [p.id, p.type])).toEqual([
      ["builtin_agy", "agy"],
      ["builtin_codex", "codex"],
      ["p1", "openai"],
    ]);
    expect(result[0].name).toBe("Gemini (agy)");
    expect(result[1].name).toBe("Codex");
    expect(isBuiltinCliProvider(result[0])).toBe(true);
    expect(isBuiltinCliProvider(result[1])).toBe(true);
    expect(isBuiltinCliProvider(result[2])).toBe(false);
    expect(cliLabel(result[0])).toBe("Gemini (agy)");
    expect(cliLabel(result[1])).toBe("Codex");
  });

  it("reuses existing agy/codex provider IDs instead of duplicating them", () => {
    const llm: PublicConfig["llm"] = {
      providers: [
        { id: "custom1", type: "openai", name: "API", base_url: "https://api.example.com/v1", models: [] },
        { id: "legacy_agy", type: "agy", name: "", base_url: "", models: ["gemini-2.5-pro"] },
      ],
      base_url: "",
      model: "",
      vision_model: "",
      timeout_seconds: 180,
    };
    const result = providersFor(llm);
    expect(result.map((p) => p.id)).toEqual(["legacy_agy", "builtin_codex", "custom1"]);
    expect(result[0].name).toBe("Gemini (agy)");
    expect(result[0].models).toEqual(["gemini-2.5-pro"]);
  });
});
