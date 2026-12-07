import { EditorMode, PromptCst, TextRange } from "../types";
import { parsePromptCst } from "../parser/cst";

export interface CommitEvent {
  text: string;
  cst: PromptCst;
  reason: "range_exit" | "esc" | "blur" | "discrete_command" | "undo" | "redo";
}

export type CommitListener = (event: CommitEvent) => void;

/**
 * Edit-State FSM + Dual-Tier Document Undo Stack.
 *
 * - IDLE_SELECT <-> RANGE_EDITING -> COMMITTING (plus DIFF_PREVIEW)
 * - Inside RANGE_EDITING: CodeMirror handles fine-grained Ctrl+Z.
 * - On leaving active range / Esc / external blur (excluding IME & internal toolbar clicks):
 *   squashes net delta into 1 immutable snapshot on DocumentUndoStack and emits onCommit.
 */
export class EditStateMachine {
  private mode: EditorMode = "IDLE_SELECT";
  private committedText: string;
  private currentText: string;
  private activeRange: TextRange | null = null;
  private selectionStack: TextRange[] = [];
  private isComposing = false;
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private maxHistory: number;
  private listeners = new Set<CommitListener>();
  private dictKeys: Set<string>;

  constructor(initialText: string, dictKeys: Set<string>, maxHistory = 100) {
    this.committedText = initialText;
    this.currentText = initialText;
    this.dictKeys = dictKeys;
    this.maxHistory = maxHistory;
  }

  getMode(): EditorMode {
    return this.mode;
  }

  getText(): string {
    return this.currentText;
  }

  getActiveRange(): TextRange | null {
    return this.activeRange ? { ...this.activeRange } : null;
  }

  setDictKeys(keys: Set<string>): void {
    this.dictKeys = keys;
  }

  setComposing(composing: boolean): void {
    this.isComposing = composing;
  }

  onCommit(listener: CommitListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setActiveRange(range: TextRange | null, resetStack = true): void {
    this.activeRange = range ? { ...range } : null;
    if (resetStack) {
      this.selectionStack = range ? [{ ...range }] : [];
    }
  }

  pushExpandedRange(range: TextRange): void {
    if (this.activeRange) {
      this.selectionStack.push({ ...this.activeRange });
    }
    this.activeRange = { ...range };
  }

  popShrinkRange(): TextRange | null {
    if (this.selectionStack.length === 0) {
      return this.activeRange;
    }
    const prev = this.selectionStack.pop() ?? null;
    this.activeRange = prev ? { ...prev } : null;
    return this.getActiveRange();
  }

  /**
   * Called when user types inside the editor.
   */
  onTextInput(newText: string, updatedRange: TextRange | null): void {
    if (this.mode === "DIFF_PREVIEW") {
      return;
    }
    if (this.mode === "IDLE_SELECT") {
      this.mode = "RANGE_EDITING";
    }
    this.currentText = newText;
    if (updatedRange) {
      this.activeRange = { ...updatedRange };
    }
  }

  /**
   * Called when cursor moves to a new position. If currently RANGE_EDITING and cursor
   * moves outside the active range, commit automatically (range-exit auto-commit).
   */
  onCursorMove(pos: number, newRange: TextRange | null): boolean {
    if (this.isComposing || this.mode === "DIFF_PREVIEW") {
      return false;
    }

    let committed = false;
    if (
      this.mode === "RANGE_EDITING" &&
      this.activeRange &&
      (pos < this.activeRange.from || pos > this.activeRange.to)
    ) {
      committed = this.commit("range_exit");
    }

    this.setActiveRange(newRange, true);
    return committed;
  }

  onEscape(): boolean {
    if (this.isComposing) {
      return false;
    }
    if (this.mode === "RANGE_EDITING") {
      return this.commit("esc");
    }
    return false;
  }

  /**
   * Called on editor blur. Ignores blur when composing IME or moving focus to internal modal toolbar.
   */
  onBlur(isInternalToolbarTarget: boolean): boolean {
    if (this.isComposing || isInternalToolbarTarget || this.mode === "DIFF_PREVIEW") {
      return false;
    }
    if (this.mode === "RANGE_EDITING") {
      return this.commit("blur");
    }
    return false;
  }

  enterDiffPreview(): void {
    if (this.mode === "RANGE_EDITING") {
      this.commit("discrete_command");
    }
    this.mode = "DIFF_PREVIEW";
  }

  exitDiffPreview(appliedText?: string): void {
    this.mode = "IDLE_SELECT";
    if (appliedText !== undefined && appliedText !== this.currentText) {
      this.applyDiscreteCommand(appliedText);
    }
  }

  /**
   * Discrete semantic commands (autocomplete insert, delete span, weight adjust, mute toggle, LLM diff apply).
   */
  applyDiscreteCommand(newText: string): boolean {
    if (newText === this.committedText && newText === this.currentText) {
      this.mode = "IDLE_SELECT";
      return false;
    }
    this.currentText = newText;
    return this.commit("discrete_command");
  }

  private commit(reason: CommitEvent["reason"]): boolean {
    this.mode = "COMMITTING";
    const changed = this.currentText !== this.committedText;
    if (changed) {
      this.undoStack.push(this.committedText);
      if (this.undoStack.length > this.maxHistory) {
        this.undoStack.shift();
      }
      this.redoStack = [];
      this.committedText = this.currentText;
    }
    this.mode = "IDLE_SELECT";

    if (changed) {
      const cst = parsePromptCst(this.committedText, this.dictKeys);
      for (const listener of this.listeners) {
        listener({ text: this.committedText, cst, reason });
      }
    }
    return changed;
  }

  canUndoDocument(): boolean {
    return this.undoStack.length > 0;
  }

  canRedoDocument(): boolean {
    return this.redoStack.length > 0;
  }

  undoDocument(): string | null {
    if (this.mode === "RANGE_EDITING" || this.undoStack.length === 0) {
      return null;
    }
    const prev = this.undoStack.pop()!;
    this.redoStack.push(this.committedText);
    this.committedText = prev;
    this.currentText = prev;
    const cst = parsePromptCst(this.committedText, this.dictKeys);
    for (const listener of this.listeners) {
      listener({ text: this.committedText, cst, reason: "undo" });
    }
    return prev;
  }

  redoDocument(): string | null {
    if (this.mode === "RANGE_EDITING" || this.redoStack.length === 0) {
      return null;
    }
    const next = this.redoStack.pop()!;
    this.undoStack.push(this.committedText);
    this.committedText = next;
    this.currentText = next;
    const cst = parsePromptCst(this.committedText, this.dictKeys);
    for (const listener of this.listeners) {
      listener({ text: this.committedText, cst, reason: "redo" });
    }
    return next;
  }
}
