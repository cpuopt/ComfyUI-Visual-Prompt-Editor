import { describe, expect, it, vi } from "vitest";
import { VpeApiClient } from "../src/api/client";
import { EditStateMachine } from "../src/editor/stateMachine";
import { parsePromptCst } from "../src/parser/cst";
import { TranslationController } from "../src/translation/controller";

const DICT = new Set(["1girl", "solo", "blue eyes"]);

describe("EditStateMachine", () => {
  it("squashes multiple keystrokes in RANGE_EDITING into 1 document undo step on range exit", () => {
    const fsm = new EditStateMachine("1girl, solo", DICT);
    const commits: string[] = [];
    fsm.onCommit((evt) => commits.push(evt.text));

    fsm.setActiveRange({ from: 0, to: 5 });
    fsm.onTextInput("2girls, solo", { from: 0, to: 6 });
    fsm.onTextInput("3girls, solo", { from: 0, to: 6 });
    expect(fsm.getMode()).toBe("RANGE_EDITING");
    expect(commits).toHaveLength(0);

    // Move cursor outside active range -> range-exit auto-commit
    const committed = fsm.onCursorMove(10, { from: 8, to: 12 });
    expect(committed).toBe(true);
    expect(fsm.getMode()).toBe("IDLE_SELECT");
    expect(commits).toEqual(["3girls, solo"]);

    // One document-level undo rolls back the entire range edit session
    const undone = fsm.undoDocument();
    expect(undone).toBe("1girl, solo");
  });

  it("ignores blur during IME composition or internal toolbar focus", () => {
    const fsm = new EditStateMachine("1girl", DICT);
    fsm.setActiveRange({ from: 0, to: 5 });
    fsm.onTextInput("1girl, smile", { from: 0, to: 12 });

    fsm.setComposing(true);
    expect(fsm.onBlur(false)).toBe(false);
    expect(fsm.getMode()).toBe("RANGE_EDITING");

    fsm.setComposing(false);
    expect(fsm.onBlur(true)).toBe(false);
    expect(fsm.getMode()).toBe("RANGE_EDITING");

    expect(fsm.onBlur(false)).toBe(true);
    expect(fsm.getMode()).toBe("IDLE_SELECT");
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
