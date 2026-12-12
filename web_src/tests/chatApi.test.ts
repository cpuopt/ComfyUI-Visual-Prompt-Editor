import { describe, expect, it } from "vitest";
import { readChatEvents, type ChatEvent, isChatBusy } from "../src/ai/chatApi";

describe("chat SSE", () => {
  it("decodes split UTF-8, CRLF frames, heartbeats and usage-only events", async () => {
    const frames = ': heartbeat\r\n\r\ndata: {"type":"delta","field":"reasoning","text":"思考摘要"}\r\n\r\ndata: {"type":"usage","usage":{"input":12,"output":4,"reasoning":2,"cached":0,"total":16}}\n\n';
    const bytes = new TextEncoder().encode(frames);
    const stream = new ReadableStream<Uint8Array>({ start(controller) {
      for (let i = 0; i < bytes.length; i += 2) controller.enqueue(bytes.slice(i, i + 2));
      controller.close();
    } });
    const events: ChatEvent[] = [];
    await readChatEvents(new Response(stream), event => events.push(event));
    expect(events).toHaveLength(2);
    expect(events[0]).toEqual({ type: "delta", field: "reasoning", text: "思考摘要" });
    expect(events[1].type).toBe("usage");
  });
  it("surfaces HTTP errors before treating the response as SSE", async () => {
    await expect(readChatEvents(new Response(JSON.stringify({ ok: false, code: "CHAT_CONFLICT", message: "Changed" }), { status: 409 }), () => {})).rejects.toThrow("Changed");
  });
  it("does not consider partial or failed replies active", () => {
    expect(isChatBusy(null)).toBe(false);
    expect(isChatBusy({ messages: [{ status: "interrupted" }, { status: "error" }] } as never)).toBe(false);
    expect(isChatBusy({ messages: [{ status: "reasoning" }] } as never)).toBe(true);
  });
});
