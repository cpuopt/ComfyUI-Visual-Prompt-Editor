import type { PromptCst } from "../types";

export type CommitReason =
  | "range_exit"
  | "esc"
  | "blur"
  | "discrete_command"
  | "undo"
  | "redo";

export interface CommitEvent {
  text: string;
  cst: PromptCst;
  reason: CommitReason;
}

export type CommitListener = (event: CommitEvent) => void;

/**
 * Lightweight translation commit boundary tracker.
 *
 * CodeMirror 6 is the single source of truth for document text, undo/redo history,
 * active range, and read-only locking. CommitTracker only tracks the last committed
 * text baseline and IME composition gating so external translation requests only fire
 * on explicit commit boundaries.
 */
export class CommitTracker {
  private committedText: string;
  private isComposing = false;
  private listeners = new Set<CommitListener>();
  private dictKeys: Set<string>;

  constructor(initialText: string, dictKeys: Set<string>) {
    this.committedText = initialText;
    this.dictKeys = dictKeys;
  }

  onCommit(listener: CommitListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setDictKeys(keys: Set<string>): void {
    this.dictKeys = keys;
  }

  getDictKeys(): Set<string> {
    return this.dictKeys;
  }

  setComposing(composing: boolean): void {
    this.isComposing = composing;
  }

  getComposing(): boolean {
    return this.isComposing;
  }

  getCommittedText(): string {
    return this.committedText;
  }

  /**
   * Reset baseline without emitting a commit (e.g., external node switch / setText reload).
   */
  resetBaseline(text: string): void {
    this.committedText = text;
  }

  /**
   * Emit a commit event iff not composing and `text` differs from `committedText`.
   */
  commitIfDirty(text: string, cst: PromptCst, reason: CommitReason): boolean {
    if (this.isComposing) {
      return false;
    }
    if (text === this.committedText) {
      return false;
    }
    this.committedText = text;
    const event: CommitEvent = { text, cst, reason };
    for (const listener of this.listeners) {
      listener(event);
    }
    return true;
  }
}
