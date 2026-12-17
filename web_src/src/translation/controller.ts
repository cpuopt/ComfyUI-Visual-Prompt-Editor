import { VpeApiClient } from "../api/client";
import {
  PromptCst,
  SegmentTranslation,
  SpanKind,
  TranslationDisplayMode,
} from "../types";

export interface TranslationRow {
  lineIndex: number;
  sourceText: string;
  translatedText: string;
  pending: boolean;
}

export interface TranslatedSpanEntry {
  from: number;
  to: number;
  lineIndex: number;
  kind: SpanKind;
  rawText: string;
  translatedText: string;
  pending: boolean;
  /** Backend translation source: `"dict"` for dictionary hit, provider name for external API. */
  source?: string;
}

export interface TranslationViewState {
  mode: TranslationDisplayMode;
  loading: boolean;
  error: string | null;
  rows: TranslationRow[];
  spanEntries: TranslatedSpanEntry[];
}

// Shared in-memory cache across modal open/close sessions to eliminate re-open flicker
const SHARED_TRANSLATION_CACHE = new Map<string, SegmentTranslation>();

export class TranslationController {
  private mode: TranslationDisplayMode = "interleaved";
  private revisionId = 0;
  private activeAbort: AbortController | null = null;
  private localCache = SHARED_TRANSLATION_CACHE;
  private lastState: TranslationViewState = {
    mode: "interleaved",
    loading: false,
    error: null,
    rows: [],
    spanEntries: [],
  };

  constructor(
    private api: VpeApiClient,
    private onUpdate: (state: TranslationViewState) => void
  ) {}

  setMode(mode: TranslationDisplayMode): void {
    this.mode = mode;
    if (mode === "off") {
      this.cancelInFlight();
      this.lastState = {
        mode: "off",
        loading: false,
        error: null,
        rows: this.lastState.rows,
        spanEntries: this.lastState.spanEntries,
      };
    } else {
      this.lastState = { ...this.lastState, mode };
    }
    this.onUpdate(this.lastState);
  }

  getMode(): TranslationDisplayMode {
    return this.mode;
  }

  cancelInFlight(): void {
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
  }

  async translateOnCommit(cst: PromptCst, allowExternalApi: boolean): Promise<void> {
    if (this.mode === "off") {
      this.cancelInFlight();
      this.lastState = { mode: "off", loading: false, error: null, rows: [], spanEntries: [] };
      this.onUpdate(this.lastState);
      return;
    }
    this.cancelInFlight();
    const currentRevision = ++this.revisionId;

    const translatableSpans = cst.spans.filter(
      (s) => s.kind !== "MUTE_BLOCK" && s.cleanText.trim().length > 0
    );

    if (translatableSpans.length === 0) {
      this.lastState = { mode: this.mode, loading: false, error: null, rows: [], spanEntries: [] };
      this.onUpdate(this.lastState);
      return;
    }

    // Build delta list: only spans missing from localCache (or DICT_TAG lookups)
    const missing: Array<{ id: string; kind: string; text: string }> = [];
    const missingKeys = new Set<string>();
    for (const span of translatableSpans) {
      const cacheKey = `${span.kind}|${span.cleanText}`;
      if (!this.localCache.has(cacheKey) && !missingKeys.has(cacheKey)) {
        if (span.kind === "DICT_TAG" || allowExternalApi) {
          missingKeys.add(cacheKey);
          missing.push({ id: cacheKey, kind: span.kind, text: span.cleanText });
        }
      }
    }

    // Only emit an immediate intermediate state if we already have cached hits to show;
    // avoid flashing empty "…" placeholder rows before the fast dict/cache response returns.
    const hasAnyCached = translatableSpans.some((s) =>
      this.localCache.has(`${s.kind}|${s.cleanText}`)
    );
    if (hasAnyCached || missing.length === 0) {
      this.emitRows(cst, new Set(), null);
    }

    if (missing.length === 0) {
      return;
    }

    const controller = new AbortController();
    this.activeAbort = controller;

    try {
      const resp = await this.api.translateBatch(missing, currentRevision, controller.signal);
      // Discard stale response if a newer commit occurred while in flight
      if (currentRevision !== this.revisionId) {
        return;
      }
      for (const [key, value] of Object.entries(resp.translations)) {
        this.localCache.set(key, value);
      }
      this.emitRows(cst, new Set(), resp.external_error ?? null);
    } catch (err: unknown) {
      if (controller.signal.aborted || currentRevision !== this.revisionId) {
        return;
      }
      const message = err instanceof Error ? err.message : "Translation failed";
      this.emitRows(cst, new Set(), message);
    } finally {
      if (this.activeAbort === controller) {
        this.activeAbort = null;
      }
    }
  }

  private emitRows(cst: PromptCst, pendingKeys: Set<string>, error: string | null): void {
    const loading = pendingKeys.size > 0;
    // Group spans by logical lineIndex for logical-line / semantic-segment alignment
    const byLine = new Map<number, typeof cst.spans>();
    for (const span of cst.spans) {
      if (span.kind === "MUTE_BLOCK") continue;
      const list = byLine.get(span.lineIndex) ?? [];
      list.push(span);
      byLine.set(span.lineIndex, list);
    }

    const rows: TranslationRow[] = [];
    const spanEntries: TranslatedSpanEntry[] = [];
    for (const [lineIndex, spans] of Array.from(byLine.entries()).sort((a, b) => a[0] - b[0])) {
      const sourceText = spans.map((s) => s.rawText).join(", ");
      const translatedParts: string[] = [];
      let pending = false;

      for (const span of spans) {
        const key = `${span.kind}|${span.cleanText}`;
        const hit = this.localCache.get(key);
        const spanPending = !hit && pendingKeys.has(key);
        // Never fall back to raw English text for untranslated sentences
        const zh = hit
          ? hit.zh
          : spanPending
          ? "…"
          : span.kind === "SENTENCE"
          ? ""
          : span.cleanText;
        if (spanPending) {
          pending = true;
        }
        if (zh) {
          translatedParts.push(zh);
        }
        spanEntries.push({
          from: span.from,
          to: span.to,
          lineIndex: span.lineIndex,
          kind: span.kind,
          rawText: span.rawText,
          translatedText: zh,
          pending: spanPending,
          source: hit?.source,
        });
      }

      const joined = spans.every((s) => s.kind === "SENTENCE")
        ? translatedParts.join("\n")
        : translatedParts.join("，");
      if (joined.trim().length > 0) {
        rows.push({
          lineIndex,
          sourceText,
          translatedText: joined,
          pending,
        });
      }
    }

    this.lastState = {
      mode: this.mode,
      loading,
      error,
      rows,
      spanEntries,
    };
    this.onUpdate(this.lastState);
  }
}
