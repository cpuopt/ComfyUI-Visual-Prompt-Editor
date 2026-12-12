<script setup lang="ts">
import { computed } from "vue";
import MarkdownIt from "markdown-it";
import { t } from "@/i18n";
const props = defineProps<{ text: string }>();
const emit = defineEmits<{ (e: "copy", value: string): void }>();
const md = new MarkdownIt({ html: false, linkify: true, breaks: true });
md.renderer.rules.link_open = (tokens, index, options, _env, self) => {
  tokens[index].attrSet("target", "_blank"); tokens[index].attrSet("rel", "noopener noreferrer");
  return self.renderToken(tokens, index, options);
};
// Do not fetch model-provided remote images automatically. User attachments use the local image API.
md.renderer.rules.image = (tokens, index) => md.utils.escapeHtml(tokens[index].content);
md.renderer.rules.fence = (tokens, index) => `<div class="vpe-chat-code"><button type="button" data-copy-code>${md.utils.escapeHtml(t("chat_copy"))}</button><pre><code>${md.utils.escapeHtml(tokens[index].content)}</code></pre></div>`;
const html = computed(() => md.render(props.text));
function click(event: MouseEvent) {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-copy-code]");
  if (button) emit("copy", button.parentElement?.querySelector("code")?.textContent || "");
}
</script>
<template><div class="vpe-chat-markdown" v-html="html" @click="click" /></template>
<style>
.vpe-chat-markdown{font-size:14px;line-height:1.8;overflow-wrap:anywhere;min-width:0}
.vpe-chat-markdown p{margin:0 0 .65em}.vpe-chat-markdown p:last-child{margin-bottom:0}
.vpe-chat-markdown h1,.vpe-chat-markdown h2,.vpe-chat-markdown h3{font-size:1.1em;line-height:1.5;margin:1em 0 .5em;font-weight:600}
.vpe-chat-markdown ul,.vpe-chat-markdown ol{padding-left:1.5em;margin:.5em 0;list-style:revert}
.vpe-chat-markdown a{color:var(--vpe-highlight);text-decoration:underline}
.vpe-chat-markdown table{border-collapse:collapse;display:block;overflow:auto;max-width:100%;margin:10px 0}
.vpe-chat-markdown td,.vpe-chat-markdown th{border:1px solid var(--border);padding:6px 10px;text-align:left}
.vpe-chat-markdown blockquote{border-left:2px solid var(--border);padding-left:12px;margin:8px 0;color:var(--muted-foreground)}
.vpe-chat-markdown code{font-family:Consolas,monospace;font-size:.9em;background:var(--muted);padding:2px 4px;border-radius:4px}
.vpe-chat-code{position:relative;margin:10px 0;border:1px solid var(--border);border-radius:6px;background:var(--muted);padding-top:28px;overflow:hidden}
.vpe-chat-code>button{position:absolute;right:5px;top:3px;background:transparent;border:0;color:var(--muted-foreground);cursor:pointer;font-size:12px;padding:2px 7px}
.vpe-chat-code pre{margin:0;overflow:auto;padding:8px 12px}.vpe-chat-code code{padding:0;background:transparent;white-space:pre}
</style>
