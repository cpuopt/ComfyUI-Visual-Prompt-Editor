<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { readPromptKey } from "@/ai/promptContext";
import { ArrowUp, Bookmark, Check, Copy, History, Loader2, MessageCircle, Paperclip, Pencil, Plus, RotateCw, Search, Settings, Square, Trash2, X } from "@lucide/vue";
import { chat } from "@/ai/chat";
import { VpeApiClient } from "@/api/client";
import { chatImageUrl, type ChatImage, type ChatMessage } from "@/ai/chatApi";
import { t } from "@/i18n";
import Button from "@/components/ui/button/Button.vue";
import { Message, MessageContent } from "@/components/ui/message";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { MessageScrollerProvider, MessageScroller, MessageScrollerViewport, MessageScrollerContent, MessageScrollerItem, MessageScrollerButton } from "@/components/ui/message-scroller";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
import { Marker, MarkerContent } from "@/components/ui/marker";
import { Attachment, AttachmentMedia, AttachmentContent, AttachmentTitle, AttachmentDescription } from "@/components/ui/attachment";
import Reasoning from "@/components/ai-elements/Reasoning.vue";
import ChatContext from "@/components/ai-elements/ChatContext.vue";
import ChatMarkdown from "@/components/ai-elements/ChatMarkdown.vue";
import ChatDialog from "@/components/ai-elements/ChatDialog.vue";
import ModelSelect from "@/components/common/ModelSelect.vue";
import EffortSelect from "@/components/common/EffortSelect.vue";
import PlaceholderAutocomplete from "@/components/common/PlaceholderAutocomplete.vue";

import { providersFor, modelLabel } from "@/ai/providers";
import type { PublicConfig } from "@/types";
const props = defineProps<{ isDark?: boolean; llm?: PublicConfig["llm"] }>();
const emit = defineEmits<{ (e: "open-settings"): void }>();
const { conversation: current, sessions, drafts, error, pending, loading, runningId, activeBusy } = chat;
const historyOpen = ref(false);
const search = ref("");
const fileInput = ref<HTMLInputElement | null>(null);
const inputWrap = ref<HTMLElement | null>(null);
const chatTextareaEl = ref<HTMLTextAreaElement | null>(null);
const toast = ref("");
let toastTimer: ReturnType<typeof setTimeout> | undefined;
let release: (() => void) | undefined;
const locked = computed(() => pending.value > 0 || loading.value || activeBusy.value);
const busy = computed(() => activeBusy.value || (runningId.value !== null && runningId.value === current.value?.id));
const background = computed(() => runningId.value && runningId.value !== current.value?.id);
const draft = computed({ get: () => drafts[current.value?.id || "new"] ?? current.value?.draft ?? "", set: chat.setDraft });
const listed = computed(() => sessions.value.filter(s => (s.title || t("chat_new")).toLocaleLowerCase().includes(search.value.toLocaleLowerCase())));
const providers = computed(() => providersFor(props.llm ?? chat.config.value?.llm));
const selectedRef = chat.selectedModel;
const last = computed(() => current.value?.messages.at(-1));
const statusLabel = computed(() => last.value?.status === "reasoning" ? t("chat_reasoning") : last.value?.status === "streaming" ? t("chat_streaming") : t("chat_waiting"));
const canSend = computed(() => !busy.value && !locked.value && !background.value && (draft.value.trim() || current.value?.draft_images.length));
const confirmOpen = ref(false);
const confirmTitle = ref("");
const confirmDescription = ref("");
let confirmTask: (() => Promise<unknown>) | null = null;
const editOpen = ref(false);
const editText = ref("");
const editMessage = ref<ChatMessage | null>(null);
const settingsOpen = ref(false);
const settingsTitle = ref("");
const settingsPrompt = ref("");
const settingsModel = ref("");
const settingsWindow = ref<number | string>("");
const settingsUsage = ref(true);
const imageOpen = ref(false);
const image = ref<ChatImage | null>(null);

function notice(text: string) { toast.value = text; clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.value = "", 2200); }
async function perform(fn: () => Promise<unknown>) { try { await fn(); } catch (exc) { chat.captureError(exc); } }
function focusInput() { inputWrap.value?.querySelector("textarea")?.focus(); }
defineExpose({ focusInput, historyOpen, newChat: () => perform(chat.create) });
function confirm(title: string, description: string, fn: () => Promise<unknown>, guard = true) {
  const id = current.value?.id, history = JSON.stringify(current.value?.messages);
  confirmTitle.value = title; confirmDescription.value = description;
  confirmTask = async () => {
    if (guard && (current.value?.id !== id || JSON.stringify(current.value?.messages) !== history)) throw new Error(t("chat_changed"));
    return fn();
  };
  confirmOpen.value = true;
}
function accept() { confirmOpen.value = false; if (confirmTask) void perform(confirmTask); confirmTask = null; }
async function copy(text: string) {
  try {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const field = document.createElement("textarea"); field.value = text; field.style.position = "fixed"; field.style.opacity = "0";
      document.body.appendChild(field); field.select(); const copied = document.execCommand("copy"); field.remove();
      if (!copied) throw new Error(t("chat_copy_failed"));
    }
    notice(t("chat_copied"));
  } catch (exc) { chat.captureError(exc); }
}
const readPrompt = inject(readPromptKey, null);
function generate(action = "send", values: { message_id?: string; text?: string } = {}) {
  const template = action === "retry" ? "" : values.text ?? draft.value;
  const needsContext = /\{(?:prompt|tag)s?\}/.test(template + "\n" + (current.value?.system_prompt ?? ""));
  return chat.generate(action, { ...(needsContext ? readPrompt?.() : {}), ...values });
}
function retry(message: ChatMessage) { confirm(t("chat_confirm_retry"), t("chat_confirm_retry_hint"), () => generate("retry", { message_id: message.id })); }
function restore(message: ChatMessage) { confirm(t("chat_confirm_restore"), t("chat_confirm_restore_hint"), () => chat.update("restore", { message_id: message.id })); }
function edit(message: ChatMessage) { editMessage.value = message; editText.value = message.text; editOpen.value = true; }
function resend() {
  const message = editMessage.value; if (!message) return;
  const text = editText.value; editOpen.value = false;
  confirm(t("chat_confirm_edit"), t("chat_confirm_edit_hint"), () => generate("edit", { message_id: message.id, text }));
}
function remove(id: string, revision: number) {
  confirm(t("chat_confirm_delete"), t("chat_confirm_delete_hint"), () => chat.remove(id, revision), false);
}
async function upload(files: File[]) { if (!files.length || busy.value) return; await perform(() => chat.upload(files)); }
function onFile() { const files = Array.from(fileInput.value?.files || []); if (fileInput.value) fileInput.value.value = ""; void upload(files); }
function paste(event: ClipboardEvent) {
  const files = Array.from(event.clipboardData?.files || []).filter(f => f.type.startsWith("image/"));
  if (files.length) { event.preventDefault(); void upload(files); }
}
function drop(event: DragEvent) {
  const files = Array.from(event.dataTransfer?.files || []).filter(f => f.type.startsWith("image/"));
  if (files.length) { event.preventDefault(); void upload(files); }
}
function keydown(event: KeyboardEvent) {
  if (event.defaultPrevented) return;
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault(); if (canSend.value) void perform(() => generate());
  }
}
async function newChat() { await perform(chat.create); historyOpen.value = false; focusInput(); }
async function select(id: string) { await perform(() => chat.switchTo(id)); historyOpen.value = false; }
async function settings() {
  if (!current.value) await perform(chat.create);
  settingsTitle.value = current.value?.title || ""; settingsPrompt.value = current.value?.system_prompt || "";
  const cfg = chat.config.value?.llm;
  settingsModel.value = selectedRef.value;
  settingsWindow.value = cfg?.chat_context_windows?.[settingsModel.value] || "";
  settingsUsage.value = cfg?.chat_include_usage ?? true;
  settingsOpen.value = true;
}
async function saveSettings() {
  await perform(async () => {
    await chat.update("settings", { title: settingsTitle.value, system_prompt: settingsPrompt.value });
    const limit = Number(settingsWindow.value);
    const windows = { ...chat.config.value?.llm.chat_context_windows };
    if (settingsModel.value) windows[settingsModel.value] = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 0;
    chat.config.value = await new VpeApiClient().updateConfig({ llm: { chat_context_windows: windows, chat_include_usage: settingsUsage.value } });
    settingsOpen.value = false;
  });
}
function showImage(value: ChatImage) { image.value = value; imageOpen.value = true; }
watch(() => current.value?.id, () => { editOpen.value = false; settingsOpen.value = false; });
onMounted(() => {
  release = chat.acquire();
  void chat.reloadConfig().catch(() => {});
  chatTextareaEl.value = inputWrap.value?.querySelector("textarea") ?? null;
});
onBeforeUnmount(() => { release?.(); clearTimeout(toastTimer); });
</script>

<template>
  <section class="vpe-chat relative flex flex-1 flex-col min-h-0 min-w-0" @keydown.stop @paste="paste" @dragover.prevent @drop="drop">
    <header class="flex shrink-0 items-center gap-2 border-b border-border px-1 pb-2">
      <strong class="text-sm font-medium truncate min-w-0" :title="current?.title">{{ current?.title || t('chat_new') }}</strong>
      <span class="flex-1" />
      <span class="text-xs text-muted-foreground whitespace-nowrap hidden sm:inline-flex items-center gap-1" :title="t('chat_shared')">
        <Loader2 v-if="pending || loading" class="size-3 animate-spin" /><Check v-else class="size-3" />{{ pending || loading ? t('chat_saving') : (error ? '' : t('chat_saved')) }}
      </span>
      <Button variant="ghost" size="sm" :title="t('chat_history')" :aria-expanded="historyOpen" @click="historyOpen = !historyOpen"><History /><span class="hidden sm:inline">{{ t('chat_history') }}</span></Button>
      <Button variant="outline" size="sm" :disabled="pending > 0 || loading" :title="t('chat_new')" @click="newChat"><Plus /><span class="hidden sm:inline">{{ t('chat_new') }}</span></Button>
      <Button variant="ghost" size="icon" :disabled="locked" :title="t('chat_settings')" @click="settings"><Settings /></Button>
    </header>

    <div v-if="error" role="alert" class="flex gap-2 items-center shrink-0 text-xs text-destructive bg-destructive/10 rounded-md p-2 mt-2">
      <span class="flex-1 break-words">{{ error }}</span>
      <Button variant="ghost" size="xs" @click="perform(chat.reload)">{{ t('chat_reload') }}</Button>
      <Button variant="ghost" size="icon-sm" :title="t('close')" @click="error = ''"><X /></Button>
    </div>
    <div v-if="background" class="flex items-center gap-2 shrink-0 text-xs text-muted-foreground p-2">
      <Loader2 class="size-3 animate-spin" /><span>{{ t('chat_background') }}</span>
      <Button variant="link" size="xs" @click="select(runningId!)">{{ t('chat_view_running') }}</Button>
    </div>

    <div class="relative flex flex-1 min-h-0">
      <button v-if="historyOpen" class="absolute inset-0 z-20 border-0 bg-black/35 cursor-default" :aria-label="t('close')" @click="historyOpen = false" />
      <aside v-if="historyOpen" class="absolute inset-y-0 left-0 z-30 w-[min(260px,85%)] border-r border-border bg-card shadow-xl px-3 py-3 flex flex-col gap-2" :aria-label="t('chat_history')">
        <div class="flex items-center gap-2"><h3 class="text-sm font-medium m-0 flex-1">{{ t('chat_history') }}</h3><Button variant="ghost" size="icon-sm" :title="t('close')" @click="historyOpen = false"><X /></Button></div>
        <div class="flex items-center gap-2 rounded-md border border-input px-2 py-1.5"><Search class="size-3.5 text-muted-foreground" /><input v-model="search" :placeholder="t('chat_search')" :aria-label="t('chat_search')" class="w-full min-w-0 text-xs outline-none bg-transparent border-0" /></div>
        <div class="flex-1 min-h-0 overflow-y-auto">
          <div v-for="session in listed" :key="session.id" :class="['flex items-center gap-1 rounded-md mb-1', current?.id === session.id && 'bg-accent']">
            <button class="flex-1 min-w-0 text-left text-xs bg-transparent border-0 rounded-md p-2 cursor-pointer hover:bg-accent" @click="select(session.id)"><span class="block truncate">{{ session.title || t('chat_new') }}</span><span class="text-muted-foreground block mt-0.5">{{ new Date(session.updated_at * 1000).toLocaleDateString() }}<Loader2 v-if="session.busy" class="inline size-3 ml-2 animate-spin" /></span></button>
            <Button variant="ghost" size="icon-sm" :disabled="session.busy || pending > 0" :title="t('delete')" @click="remove(session.id, session.revision)"><Trash2 /></Button>
          </div>
          <p v-if="!listed.length" class="text-xs text-muted-foreground">{{ t('chat_no_results') }}</p>
        </div>
        <p class="text-xs text-muted-foreground border-t border-border pt-2 m-0 leading-relaxed">{{ t('chat_shared') }}</p>
      </aside>

      <MessageScrollerProvider :key="current?.id || 'new'" auto-scroll default-scroll-position="end">
        <MessageScroller class="flex-1 min-h-0 min-w-0 relative">
          <MessageScrollerViewport class="h-full overflow-y-auto">
            <MessageScrollerContent class="mx-auto w-full max-w-[920px] p-3 sm:px-6 gap-5">
              <div v-if="loading && !current" class="py-8 flex justify-center"><Loader2 class="size-5 animate-spin text-muted-foreground" /></div>
              <div v-else-if="!current?.messages.length" class="flex flex-col items-center justify-center gap-2 min-h-32 py-7 text-muted-foreground">
                <MessageCircle class="size-7" /><h2 class="text-lg text-foreground font-medium m-0">{{ t('chat_empty') }}</h2><p class="text-sm m-0">{{ t('chat_empty_hint') }}</p>
              </div>
              <MessageScrollerItem v-for="message in current?.messages || []" :key="message.id" :message-id="message.id">
                <Message :align="message.role === 'user' ? 'end' : 'start'" class="min-w-0">
                  <MessageContent :class="['min-w-0', message.role === 'user' ? 'items-end max-w-[92%]' : 'w-full']">
                    <span class="text-xs text-muted-foreground">{{ message.role === 'user' ? t('chat_you') : t('chat_assistant') }}<span v-if="message.status === 'interrupted'"> — {{ t('chat_interrupted') }}</span></span>
                    <template v-if="message.role === 'user'">
                      <Bubble align="end" variant="muted" class="max-w-full">
                        <BubbleContent class="min-w-0 p-3">
                          <div v-if="message.images.length" class="flex flex-wrap gap-2 mb-2">
                            <button v-for="attachment in message.images" :key="attachment.id" class="bg-transparent border-0 p-0 cursor-pointer text-left max-w-full" @click="showImage(attachment)">
                              <Attachment class="max-w-full"><AttachmentMedia><img :src="chatImageUrl(attachment)" :alt="attachment.name" class="size-12 object-cover rounded-sm" loading="lazy" /></AttachmentMedia><AttachmentContent><AttachmentTitle class="max-w-36 truncate text-xs">{{ attachment.name }}</AttachmentTitle></AttachmentContent></Attachment>
                            </button>
                          </div>
                          <div class="whitespace-pre-wrap break-words text-sm leading-relaxed">{{ message.text }}</div>
                        </BubbleContent>
                      </Bubble>
                    </template>
                    <template v-else>
                      <Reasoning v-if="message.reasoning" :text="message.reasoning" :running="message.status === 'reasoning'" :seconds="message.reasoning_seconds" />
                      <ChatMarkdown v-if="message.text" :text="message.text" @copy="copy" />
                      <p v-if="message.status === 'error'" role="alert" class="text-sm text-destructive bg-destructive/10 border border-destructive/30 rounded-md p-3 m-0 break-words">{{ message.error?.message || t('chat_error') }}</p>
                      <p v-if="message.finish_reason === 'length'" class="text-xs text-muted-foreground m-0">{{ t('chat_length') }}</p>
                      <p v-if="['waiting', 'reasoning', 'streaming'].includes(message.status)" class="flex gap-2 items-center text-xs text-muted-foreground m-0"><Loader2 class="size-3 animate-spin" />{{ statusLabel }}</p>
                    </template>
                    <div class="flex flex-wrap gap-0.5 text-muted-foreground">
                      <Button v-if="message.text" variant="ghost" size="xs" :title="t('chat_copy')" @click="copy(message.text)"><Copy />{{ t('chat_copy') }}</Button>
                      <Button v-if="message.role === 'user'" variant="ghost" size="xs" :disabled="locked || busy" @click="edit(message)"><Pencil />{{ t('chat_edit') }}</Button>
                      <Button v-else variant="ghost" size="xs" :disabled="locked || busy" @click="retry(message)"><RotateCw />{{ t('chat_retry') }}</Button>
                      <Button v-if="message.role === 'assistant' && ['complete', 'interrupted'].includes(message.status)" variant="ghost" size="xs" :disabled="locked || busy" @click="perform(() => chat.update('checkpoint', { message_id: message.id }))"><Bookmark />{{ message.checkpoint ? t('chat_unset_checkpoint') : t('chat_set_checkpoint') }}</Button>
                    </div>
                  </MessageContent>
                </Message>
                <Marker v-if="message.checkpoint" variant="separator" class="mt-3"><MarkerContent class="gap-2"><Bookmark class="size-3" /><span class="text-xs">{{ t('chat_checkpoint') }}</span><Button variant="ghost" size="xs" :disabled="locked || busy" @click="restore(message)">{{ t('chat_restore') }}<History /></Button></MarkerContent></Marker>
              </MessageScrollerItem>
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton :aria-label="t('chat_jump_latest')" class="bottom-2 z-10" />
        </MessageScroller>
      </MessageScrollerProvider>
    </div>

    <form ref="inputWrap" class="shrink-0 pt-2" @submit.prevent="canSend && perform(() => generate())">
      <InputGroup class="bg-background rounded-lg h-auto block overflow-hidden">
        <div v-if="current?.draft_images.length" class="flex flex-wrap gap-2 px-3 pt-3">
          <Attachment v-for="attachment in current.draft_images" :key="attachment.id" class="max-w-full">
            <button class="p-0 border-0 bg-transparent cursor-pointer" @click.prevent="showImage(attachment)"><AttachmentMedia><img :src="chatImageUrl(attachment)" :alt="attachment.name" class="size-11 object-cover rounded-sm" /></AttachmentMedia></button>
            <AttachmentContent><AttachmentTitle class="max-w-32 truncate text-xs">{{ attachment.name }}</AttachmentTitle><AttachmentDescription>{{ (attachment.size / 1024).toFixed(0) }} KB</AttachmentDescription></AttachmentContent>
            <Button variant="ghost" size="icon-sm" :disabled="locked || busy" :title="t('clear')" @click="perform(() => chat.update('draft', { text: draft, image_ids: current!.draft_images.filter(a => a.id !== attachment.id).map(a => a.id) }))"><X /></Button>
          </Attachment>
        </div>
        <InputGroupTextarea v-model="draft" :placeholder="t('chat_placeholder')" :aria-label="t('chat_placeholder')" class="min-h-14 max-h-32 text-sm leading-relaxed" rows="2" @keydown="keydown" />
        <PlaceholderAutocomplete v-model="draft" :target="chatTextareaEl" :is-dark="isDark" />
        <InputGroupAddon align="block-end" class="p-2 pt-0 gap-1 w-full">
          <Button variant="ghost" size="icon" :disabled="locked || busy" :title="t('chat_upload')" @click="fileInput?.click()"><Paperclip /></Button>
          <input ref="fileInput" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden @change="onFile" />
          <ModelSelect :model-value="selectedRef" :providers="providers" :placeholder="t('select_model')"
            :disabled="locked || busy" :is-dark="isDark" side="top" :aria-label="t('chat_model')" :title="t('chat_models_hint')"
            class="max-w-[min(220px,38%)] border-0 shadow-none"
            @update:model-value="perform(() => chat.update('settings', { model: $event }))" />
          <EffortSelect :providers="providers" :model="selectedRef" :disabled="locked || busy" :is-dark="isDark"
            :model-value="current?.efforts?.[selectedRef]"
            @update:model-value="perform(() => chat.update('settings', { model_ref: selectedRef, reasoning_effort: $event }))" />
          <span class="flex-1" /><ChatContext :messages="current?.messages || []" :is-dark="isDark" :windows="chat.config.value?.llm.chat_context_windows" />
          <Button v-if="busy" variant="default" size="icon" :title="t('chat_stop')" :aria-label="t('chat_stop')" @click="perform(() => chat.stop())"><Square class="fill-current" /></Button>
          <Button v-else variant="default" size="icon" type="submit" :disabled="!canSend" :title="t('chat_send')" :aria-label="t('chat_send')"><ArrowUp /></Button>
        </InputGroupAddon>
      </InputGroup>
      <div class="flex justify-between gap-2 items-center text-xs text-muted-foreground pt-1.5 px-0.5"><span :title="t('chat_images_history')">{{ t('chat_shared') }}</span><span class="hidden md:block whitespace-nowrap">{{ t('chat_keys') }}</span></div>
    </form>
    <div v-if="toast" role="status" class="absolute left-1/2 -translate-x-1/2 bottom-24 z-40 bg-foreground text-background rounded-md px-3 py-2 text-xs shadow-md">{{ toast }}</div>

    <ChatDialog v-model:open="confirmOpen" :title="confirmTitle" :description="confirmDescription" :is-dark="isDark"><div class="flex justify-end gap-2"><Button variant="outline" @click="confirmOpen = false">{{ t('cancel') }}</Button><Button variant="destructive" @click="accept">{{ t('confirm') }}</Button></div></ChatDialog>
    <ChatDialog v-model:open="editOpen" :title="t('chat_edit')" :description="t('chat_confirm_edit_hint')" :is-dark="isDark"><textarea v-model="editText" class="w-full min-h-28 text-sm rounded-md border border-input bg-background px-3 py-2 mb-3" :aria-label="t('chat_edit')" /><div class="flex justify-end gap-2"><Button variant="outline" @click="editOpen = false">{{ t('cancel') }}</Button><Button :disabled="!editText.trim() && !editMessage?.images.length" @click="resend">{{ t('chat_edit') }}</Button></div></ChatDialog>
    <ChatDialog v-model:open="settingsOpen" :title="t('chat_settings')" :description="t('chat_models_hint')" :is-dark="isDark">
      <label class="text-xs flex flex-col gap-1 mb-3">{{ t('chat_title') }}<input v-model="settingsTitle" maxlength="160" class="rounded-md border border-input bg-background px-3 py-2 text-sm" /></label>
      <label class="text-xs flex flex-col gap-1 mb-1">{{ t('chat_system') }}<textarea v-model="settingsPrompt" maxlength="20000" class="rounded-md border border-input bg-background px-3 py-2 text-sm min-h-28" /></label>
      <p class="text-xs text-muted-foreground">{{ t('chat_system_hint') }} {{ t('prompt_placeholder_hint') }}</p>
      <label v-if="settingsModel" class="text-xs flex flex-col gap-1 mb-1">{{ t('chat_window_setting', modelLabel(providers, settingsModel) || t('model_unavailable')) }}<input v-model="settingsWindow" type="number" min="1" step="1" class="rounded-md border border-input bg-background px-3 py-2 text-sm" /></label>
      <p class="text-xs text-muted-foreground">{{ t('chat_window_setting_hint') }}</p>
      <label class="flex gap-2 items-start text-xs text-muted-foreground"><input v-model="settingsUsage" type="checkbox" class="accent-primary" />{{ t('chat_usage_setting') }}</label>
      <div class="flex justify-between items-center mt-3"><Button variant="link" size="xs" @click="settingsOpen = false; emit('open-settings')">{{ t('chat_open_ai_settings') }}</Button><Button :disabled="locked" @click="saveSettings">{{ t('chat_save') }}</Button></div>
    </ChatDialog>
    <ChatDialog v-model:open="imageOpen" :title="image?.name || t('chat_upload')" :is-dark="isDark"><img v-if="image" :src="chatImageUrl(image)" :alt="image.name" class="max-w-full max-h-[65vh] object-contain mx-auto block" /></ChatDialog>
  </section>
</template>
