import { ref } from "vue";
import en from "../../locales/en/main.json";
import zh from "../../locales/zh/main.json";

type MessageKey = keyof typeof en.visualPromptEditor;
const messages = { en: en.visualPromptEditor, zh: zh.visualPromptEditor };
const locale = ref<keyof typeof messages>("en");

export function setLocale(language: unknown): void {
  const tag = typeof language === "string" ? language.toLowerCase() : "";
  locale.value = /^(zh|zh-cn|zh-sg|zh-hans(?:-[a-z]+)?)$/.test(tag) ? "zh" : "en";
}

export function t(key: MessageKey, ...values: unknown[]): string {
  const message = messages[locale.value][key] ?? messages.en[key];
  return message.replace(/\{(\d+)\}/g, (placeholder, index) =>
    Number(index) < values.length ? String(values[Number(index)] ?? "") : placeholder
  );
}
