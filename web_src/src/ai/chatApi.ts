import { API_PREFIX } from "@/api/client";
import { VpeApiError } from "@/types";

export interface ChatImage { id: string; name: string; mime: string; size: number }
export interface ChatUsage { input: number | null; output: number | null; reasoning: number | null; cached: number | null; total: number | null }
export type ChatStatus = "waiting" | "reasoning" | "streaming" | "complete" | "interrupted" | "error";
export interface ChatMessage {
  id: string; role: "user" | "assistant"; text: string; images: ChatImage[]; status: ChatStatus;
  reasoning?: string; checkpoint?: boolean; usage?: ChatUsage | null; model?: string; model_ref?: string;
  context_limit?: number | null; context_used?: number; reasoning_seconds?: number; duration_seconds?: number; finish_reason?: string;
  error?: { code: string; message: string; retryable: boolean };
}
export interface Conversation {
  id: string; title: string; revision: number; updated_at: number; messages: ChatMessage[];
  draft: string; draft_images: ChatImage[]; model: string; system_prompt: string;
  efforts?: Record<string, string>;
}
export interface ChatSummary { id: string; title: string; revision: number; updated_at: number; message_count: number; busy: boolean }
export type ChatEvent =
  | { type: "conversation" | "done"; conversation: Conversation }
  | { type: "delta"; field: "text" | "reasoning"; text: string }
  | { type: "usage"; usage: ChatUsage };

const root = `${API_PREFIX}/chat`;
async function json<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok || !body || body.ok === false) throw new VpeApiError(body || {}, response.status);
  return body.data as T;
}
async function request<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  return json<T>(await fetch(url, { method, cache: "no-store", ...(body === undefined ? {} : {
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }) }));
}

/** An SSE decoder independent of network chunk boundaries and UTF-8 splits. */
export async function readChatEvents(response: Response, onEvent: (event: ChatEvent) => void): Promise<void> {
  if (!response.ok) { await json(response); return; }
  if (!response.body) throw new Error("Streaming response is unavailable.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const dispatch = (frame: string) => {
    const data = frame.split(/\r?\n/).filter(line => line.startsWith("data:"))
      .map(line => line.slice(5).trimStart()).join("\n");
    if (data) onEvent(JSON.parse(data) as ChatEvent);
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let match: RegExpExecArray | null;
      while ((match = /\r?\n\r?\n/.exec(buffer))) {
        dispatch(buffer.slice(0, match.index));
        buffer = buffer.slice(match.index + match[0].length);
      }
      if (done) break;
    }
    if (buffer.trim()) dispatch(buffer);
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

export const chatApi = {
  list: () => request<ChatSummary[]>(root),
  create: () => request<Conversation>(root, "POST"),
  get: (id: string) => request<Conversation>(`${root}/${id}`),
  update: (id: string, body: Record<string, unknown>) => request<Conversation>(`${root}/${id}`, "PATCH", body),
  delete: (id: string, revision: number) => request<{ deleted: boolean }>(`${root}/${id}`, "DELETE", { revision }),
  stop: (id: string) => request<Conversation>(`${root}/${id}/stop`, "POST"),
  upload: async (id: string, revision: number, file: File) => json<Conversation>(await fetch(`${root}/${id}/images?revision=${revision}`, {
    method: "POST", headers: { "Content-Type": file.type, "X-File-Name": encodeURIComponent(file.name) }, body: file,
  })),
  generate: async (id: string, body: Record<string, unknown>, signal: AbortSignal, onEvent: (event: ChatEvent) => void) =>
    readChatEvents(await fetch(`${root}/${id}/generate`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body), signal }), onEvent),
};
export const chatImageUrl = (image: ChatImage) => `${root}/images/${image.id}`;
export const isChatBusy = (item?: Conversation | null) => item?.messages.some(m => ["waiting", "reasoning", "streaming"].includes(m.status)) ?? false;
