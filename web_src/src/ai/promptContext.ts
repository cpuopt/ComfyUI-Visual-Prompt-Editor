import type { InjectionKey } from "vue";
import { parsePromptCst } from "@/parser/cst";

export function promptContext(full_text: string, dictionary: Set<string>) {
  const tags = parsePromptCst(full_text, dictionary).spans
    .filter(span => span.kind === "DICT_TAG" || span.kind === "UNKNOWN_TAG")
    .map(span => span.rawText)
    .join(", ");
  return { full_text, tags };
}

export const readPromptKey: InjectionKey<() => ReturnType<typeof promptContext>> = Symbol("readPrompt");
