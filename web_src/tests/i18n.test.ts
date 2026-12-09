import { computed } from "vue";
import { afterEach, describe, expect, it } from "vitest";
import en from "../../locales/en/main.json";
import zh from "../../locales/zh/main.json";
import { setLocale, t } from "../src/i18n";

afterEach(() => setLocale("en"));

describe("plugin localization", () => {
  it("updates reactive UI strings when the ComfyUI locale changes", () => {
    const label = computed(() => t("reference_image", 3));
    expect(label.value).toBe("Reference image 3");
    setLocale("zh");
    expect(label.value).toBe("参考图 3");
    setLocale("ja");
    expect(label.value).toBe("Reference image 3");
  });

  it("keeps both catalogs in sync, including interpolation placeholders", () => {
    expect(Object.keys(en.visualPromptEditor).sort()).toEqual(
      Object.keys(zh.visualPromptEditor).sort()
    );
    for (const key of Object.keys(en.visualPromptEditor) as (keyof typeof en.visualPromptEditor)[]) {
      const placeholders = (message: string) => [...message.matchAll(/\{\d+\}/g)].map(([value]) => value).sort();
      expect(placeholders(zh.visualPromptEditor[key]), key).toEqual(
        placeholders(en.visualPromptEditor[key])
      );
    }
  });
});
