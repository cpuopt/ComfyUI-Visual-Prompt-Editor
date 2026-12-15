# Translation after a prompt commit

[简体中文](./DESIGN.zh.md)

## Overview

`TranslationController` projects parsed spans into logical lines and positioned translations. Its callback supplies both views from one cache.

## Interface

- Construct with an API client and `onUpdate`. Call `translateOnCommit(cst, allowExternalApi)` after a commit. `rows` groups text by line and `spanEntries` retains source offsets, kind and raw text. [controller.ts:TranslationController] [controller.ts:TranslationViewState]
- The default mode is `interleaved`. Switching to `off` cancels the request and retains current rows and entries. Committing while off clears both. [controller.ts:setMode] [controller.ts:translateOnCommit]

## Invariants

- Exclude muted and blank spans from requests. Deduplicate misses by `kind|cleanText`. Dictionary tags remain eligible when external translation is disabled. Cached hits can appear before the response. [controller.ts:translateOnCommit]
- Untranslated sentences render empty and other misses use clean text when no keys are pending. Sentence-only lines join with newlines, others with `，`. Empty translations omit the row but can retain span entries. Current callers pass empty pending sets. [controller.ts:emitRows]

## Side Effects

- Controllers share a module-level map across window lifetimes. A new enabled commit aborts the previous batch and advances a local revision. Responses from superseded revisions cannot populate the cache. [controller.ts:SHARED_TRANSLATION_CACHE] [controller.ts:translateOnCommit]
- The callback receives `external_error` alongside usable translations or an error message on request failure. Aborted or stale failures are ignored. [controller.ts:translateOnCommit] [controller.ts:emitRows]

## Verification

From `web_src`, run `npm test` and `npm run typecheck`. Check duplicate spans, two overlapping commits and transitions into `off`.
