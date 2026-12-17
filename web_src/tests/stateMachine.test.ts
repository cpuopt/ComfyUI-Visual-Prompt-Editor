import { describe, expect, it, vi } from "vitest";
import { VpeApiClient } from "../src/api/client";
import { CommitTracker, type CommitEvent } from "../src/editor/stateMachine";
import { parsePromptCst } from "../src/parser/cst";
import { TranslationController } from "../src/translation/controller";

const DICT = new Set(["1girl", "solo", "blue eyes"]);

describe("CommitTracker", () => {
  it("emits commit only when text actually changed from committedText", () => {
    const tracker = new CommitTracker("1girl, solo", DICT);
    const events: CommitEvent[] = [];
    tracker.onCommit((evt) => events.push(evt));

    // Unchanged text does not emit
    expect(
      tracker.commitIfDirty("1girl, solo", parsePromptCst("1girl, solo", DICT), "range_exit")
    ).toBe(false);
    expect(events).toHaveLength(0);

    // Changed text emits once and updates baseline
    const next = "2girls, solo";
    expect(tracker.commitIfDirty(next, parsePromptCst(next, DICT), "range_exit")).toBe(true);
    expect(events).toHaveLength(1);
    expect(events[0].text).toBe(next);
    expect(events[0].reason).toBe("range_exit");

    // Repeating same text does not re-emit
    expect(tracker.commitIfDirty(next, parsePromptCst(next, DICT), "blur")).toBe(false);
    expect(events).toHaveLength(1);
  });

  it("suppresses commits while IME composition is active", () => {
    const tracker = new CommitTracker("1girl", DICT);
    const events: CommitEvent[] = [];
    tracker.onCommit((evt) => events.push(evt));

    tracker.setComposing(true);
    const next = "1girl, smile";
    expect(tracker.commitIfDirty(next, parsePromptCst(next, DICT), "blur")).toBe(false);
    expect(events).toHaveLength(0);

    tracker.setComposing(false);
    expect(tracker.commitIfDirty(next, parsePromptCst(next, DICT), "blur")).toBe(true);
    expect(events).toHaveLength(1);
    expect(events[0].reason).toBe("blur");
  });

  it("supports resetBaseline without emitting and handles discrete/esc/undo/redo reasons", () => {
    const tracker = new CommitTracker("1girl", DICT);
    const reasons: string[] = [];
    tracker.onCommit((evt) => reasons.push(evt.reason));

    tracker.resetBaseline("1girl, solo");
    expect(
      tracker.commitIfDirty("1girl, solo", parsePromptCst("1girl, solo", DICT), "esc")
    ).toBe(false);

    expect(
      tracker.commitIfDirty("1girl, blue eyes", parsePromptCst("1girl, blue eyes", DICT), "discrete_command")
    ).toBe(true);
    expect(
      tracker.commitIfDirty("1girl, solo", parsePromptCst("1girl, solo", DICT), "undo")
    ).toBe(true);
    expect(
      tracker.commitIfDirty("1girl, blue eyes", parsePromptCst("1girl, blue eyes", DICT), "redo")
    ).toBe(true);
    expect(
      tracker.commitIfDirty("1girl", parsePromptCst("1girl", DICT), "esc")
    ).toBe(true);

    expect(reasons).toEqual(["discrete_command", "undo", "redo", "esc"]);
  });
});

describe("TranslationController", () => {
  it("discards stale translation responses when a newer commit supersedes them", async () => {
    let resolveFirst!: (val: {
      revision_id: number;
      translations: Record<string, { zh: string; source: string; cached: boolean }>;
    }) => void;

    const api = {
      translateBatch: vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise((res) => {
              resolveFirst = res;
            })
        )
        .mockResolvedValueOnce({
          revision_id: 2,
          translations: {
            "SENTENCE|Second sentence.": { zh: "第二句。", source: "llm", cached: false },
          },
        }),
    } as unknown as VpeApiClient;

    const states: string[] = [];
    const ctrl = new TranslationController(api, (s) => {
      states.push(s.rows.map((r) => r.translatedText).join("|"));
    });

    const p1 = ctrl.translateOnCommit(parsePromptCst("First sentence.", DICT), true);
    const p2 = ctrl.translateOnCommit(parsePromptCst("Second sentence.", DICT), true);
    await p2;

    // Resolve stale first response after second already completed
    resolveFirst({
      revision_id: 1,
      translations: {
        "SENTENCE|First sentence.": { zh: "第一句。", source: "llm", cached: false },
      },
    });
    await p1;

    expect(states[states.length - 1]).toBe("第二句。");
  });
});
