import { computed, reactive, ref } from "vue";
import { VpeApiClient } from "@/api/client";
import { t } from "@/i18n";
import type { PublicConfig } from "@/types";
import { chatApi, isChatBusy, type ChatSummary, type Conversation, type ChatEvent } from "./chatApi";

// One controller per ComfyUI frontend, shared by every editor/node entry point.
const sessions = ref<ChatSummary[]>([]);
const conversation = ref<Conversation | null>(null);
const lastModel = ref("");
try { lastModel.value = localStorage.getItem("vpe_chat_last_model") || ""; } catch { /* Optional. */ }
const selectedModel = computed(() => {
  const item = conversation.value;
  if (item?.model) return item.model;
  if (!item?.messages.length) return lastModel.value;
  return [...item.messages].reverse().find(m => m.model_ref)?.model_ref || "";
});

async function createConversation() {
  const item = await chatApi.create();
  if (!lastModel.value) return item;
  return chatApi.update(item.id, { action: "settings", revision: item.revision, model: lastModel.value });
}
const config = ref<PublicConfig | null>(null);
const drafts = reactive<Record<string, string>>({});
const runningId = ref<string | null>(null);
const error = ref("");
const pending = ref(0);
const initialized = ref(false);
const loading = ref(false);
const activeBusy = computed(() => isChatBusy(conversation.value));
let abort: AbortController | null = null;
let queue: Promise<unknown> = Promise.resolve();
let init: Promise<void> | null = null;
let draftTimer: ReturnType<typeof setTimeout> | null = null;
let poll: ReturnType<typeof setInterval> | null = null;
let viewers = 0;
let polling = false;

function selected(id: string) { try { localStorage.setItem("vpe_chat_active_id", id); } catch { /* UI preference only. */ } }
function apply(item: Conversation, final = false) {
  if (conversation.value?.id === item.id && item.revision < conversation.value.revision) return;
  if (conversation.value?.id === item.id && runningId.value === item.id && !final) {
    const live = conversation.value.messages.at(-1);
    const incoming = item.messages.at(-1);
    if (live && incoming?.id === live.id && isChatBusy(conversation.value)) item.messages[item.messages.length - 1] = live;
  }
  conversation.value = item;
  if (!(item.id in drafts)) drafts[item.id] = item.draft;
  selected(item.id);
  const summary = { id: item.id, title: item.title, revision: item.revision, updated_at: item.updated_at,
    message_count: item.messages.length, busy: isChatBusy(item) };
  sessions.value = [summary, ...sessions.value.filter(s => s.id !== item.id)].sort((a, b) => b.updated_at - a.updated_at);
}

function serial<T>(fn: () => Promise<T>): Promise<T> {
  pending.value++;
  const result = queue.then(fn);
  queue = result.catch(() => {}).finally(() => pending.value--);
  return result;
}
async function ensure(): Promise<Conversation> {
  if (!conversation.value) {
    const item = await createConversation();
    drafts[item.id] = drafts.new || "";
    delete drafts.new;
    apply(item);
  }
  return conversation.value!;
}
function captureError(exc: unknown) { error.value = exc instanceof Error ? exc.message : String(exc); }
async function recover(exc: unknown, id?: string) {
  captureError(exc);
  if (id && (exc as { status?: number }).status === 409 && conversation.value?.id === id) {
    try { apply(await chatApi.get(id), true); } catch { /* Preserve the unsent local draft. */ }
  }
  throw exc;
}
async function initialize() {
  if (init) return init;
  loading.value = true;
  init = (async () => {
    try {
      const [list, cfg] = await Promise.all([chatApi.list(), new VpeApiClient().getConfig()]);
      sessions.value = list; config.value = cfg;
      let id: string | null = null;
      try { id = localStorage.getItem("vpe_chat_active_id"); } catch { /* Optional. */ }
      const target = list.find(s => s.id === id) || list[0];
      if (target) apply(await chatApi.get(target.id), true);
      initialized.value = true; error.value = "";
    } catch (exc) { init = null; captureError(exc); throw exc; }
    finally { loading.value = false; }
  })();
  return init;
}
async function update(action: string, values: Record<string, unknown> = {}) {
  return serial(async () => {
    const item = await ensure();
    try {
      const updated = await chatApi.update(item.id, { action, revision: item.revision, ...values });
      if (action === "settings" && values.model && updated.model) {
        lastModel.value = updated.model;
        try { localStorage.setItem("vpe_chat_last_model", updated.model); } catch { /* Optional. */ }
      }
      apply(updated);
      return updated;
    }
    catch (exc) { return recover(exc, item.id); }
  });
}
function setDraft(text: string) {
  const id = conversation.value?.id || "new";
  drafts[id] = text;
  if (draftTimer) clearTimeout(draftTimer);
  draftTimer = setTimeout(() => { draftTimer = null; void saveDraft(id).catch(() => {}); }, 450);
}
async function saveDraft(id = conversation.value?.id || "new") {
  return serial(async () => {
    if (!conversation.value && !drafts.new) return;
    const item = await ensure();
    if (id !== "new" && item.id !== id) return;
    const text = drafts[item.id] ?? item.draft;
    if (text === item.draft) return;
    try { apply(await chatApi.update(item.id, { action: "draft", revision: item.revision, text })); }
    catch (exc) { return recover(exc, item.id); }
  });
}
async function switchTo(id: string) {
  if (draftTimer) { clearTimeout(draftTimer); draftTimer = null; }
  await saveDraft();
  return serial(async () => { apply(await chatApi.get(id), true); error.value = ""; });
}
async function create() {
  if (conversation.value) await saveDraft();
  return serial(async () => { apply(await createConversation(), true); error.value = ""; });
}
async function upload(files: File[]) {
  await saveDraft();
  return serial(async () => {
    let item = await ensure();
    for (const file of files) {
      if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 10 * 1024 * 1024) throw new Error(t("chat_image_limit"));
      if (item.draft_images.length >= 8) throw new Error(t("chat_image_limit"));
      try { item = await chatApi.upload(item.id, item.revision, file); apply(item); }
      catch (exc) { return recover(exc, item.id); }
    }
  });
}
async function generate(action = "send", values: Record<string, unknown> = {}) {
  if (runningId.value) throw new Error(t("chat_other_running"));
  if (draftTimer) { clearTimeout(draftTimer); draftTimer = null; }
  // Acquire the mutation queue only for the request snapshot, not for the entire stream.
  const { id, revision, text } = await serial(async () => {
    let item = await ensure();
    if (runningId.value || isChatBusy(item)) throw new Error(t("chat_other_running"));
    if (!selectedModel.value) throw new Error(t("select_model"));
    if (!item.model && !item.messages.length) {
      item = await chatApi.update(item.id, { action: "settings", revision: item.revision, model: selectedModel.value });
      apply(item);
    }
    runningId.value = item.id; error.value = "";
    return { id: item.id, revision: item.revision, text: drafts[item.id] ?? item.draft };
  });
  const controller = new AbortController(); abort = controller;
  let finished = false;
  const event = (event: ChatEvent) => {
    if (event.type === "conversation" || event.type === "done") {
      if (event.type === "done") finished = true;
      if (conversation.value?.id === id) apply(event.conversation, event.type === "done");
      if (event.type === "conversation" && action === "send") drafts[id] = "";
      return;
    }
    if (conversation.value?.id !== id) return;
    const reply = conversation.value.messages.at(-1);
    if (!reply || reply.role !== "assistant") return;
    if (event.type === "delta") {
      if (event.field === "reasoning") { reply.reasoning = (reply.reasoning || "") + event.text; reply.status = "reasoning"; }
      else { reply.text += event.text; reply.status = "streaming"; }
    } else if (event.type === "usage") reply.usage = event.usage;
  };
  try {
    await chatApi.generate(id, { action, revision, text, ...values }, controller.signal, event);
    if (!finished) throw new Error(t("chat_stream_interrupted"));
  } catch (exc) {
    if (!controller.signal.aborted) captureError(exc);
    try { const final = await chatApi.stop(id); if (conversation.value?.id === id) apply(final, true); }
    catch { /* Server persists partial output and cancels on disconnect. */ }
    if ((exc as { status?: number }).status === 409) await recover(exc, id);
  } finally {
    if (runningId.value === id) runningId.value = null;
    if (abort === controller) abort = null;
    void refresh().catch(() => {});
  }
}
async function stop(id = conversation.value?.id) {
  if (!id) return;
  const item = await chatApi.stop(id);
  if (conversation.value?.id === id) apply(item, true);
  if (runningId.value === id) abort?.abort();
}
async function remove(id: string, revision: number) {
  return serial(async () => {
    await chatApi.delete(id, revision);
    delete drafts[id];
    sessions.value = sessions.value.filter(s => s.id !== id);
    if (conversation.value?.id === id) {
      conversation.value = null; selected("");
      if (sessions.value[0]) apply(await chatApi.get(sessions.value[0].id), true);
    }
  });
}
async function refresh() {
  if (!initialized.value || polling || pending.value) return;
  polling = true;
  try {
    sessions.value = await chatApi.list();
    const current = conversation.value;
    if (!current || runningId.value === current.id) return;
    const summary = sessions.value.find(s => s.id === current.id);
    if (!summary) { conversation.value = null; selected(""); return; }
    if (summary.revision !== current.revision || summary.busy) {
      const updated = await chatApi.get(current.id);
      // A slow poll must not switch the user back after they select another chat.
      if (conversation.value?.id === current.id && !pending.value) apply(updated, true);
    }
  } finally { polling = false; }
}
function acquire() {
  viewers++;
  if (!poll) poll = setInterval(() => { void refresh().catch(() => {}); }, 2000);
  void initialize().catch(() => {});
  return () => { if (--viewers === 0 && poll) { clearInterval(poll); poll = null; } void saveDraft().catch(() => {}); };
}

export const chat = { sessions, conversation, selectedModel, config, drafts, runningId, error, pending, initialized, loading, activeBusy,
  initialize, acquire, setDraft, update, switchTo, create, upload, generate, stop, remove, captureError,
  reload: () => { init = null; return initialize(); },
  reloadConfig: async () => { config.value = await new VpeApiClient().getConfig(); } };
