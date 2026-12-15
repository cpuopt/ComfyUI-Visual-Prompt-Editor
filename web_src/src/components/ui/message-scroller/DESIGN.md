# Message scroller

[简体中文](./DESIGN.zh.md) · [UI index](../DESIGN.md)

## Overview

Coordinates initial position, reading history and following a growing reply.

## Interface

- Nest `MessageScroller`, `MessageScrollerViewport`, `MessageScrollerContent` and `MessageScrollerItem` under `MessageScrollerProvider`. `MessageScrollerButton` defaults to a smooth jump to `end`. The index exports direction, position, provider, alignment, scroll options and state types. [index.ts:MessageScrollerProvider] [MessageScrollerButton.vue:direction]
- `useMessageScroller()` exposes `scrollToStart`, `scrollToEnd` and `scrollToMessage(id, options)`. Options include `behavior`, `scrollMargin` and `align` (`start`, `center`, `end`, `nearest`). Edge methods return false without a viewport. A message jump returns true when accepted, including a queued jump before items exist. An unknown ID with a nonempty list returns false. [useMessageScroller.ts:useMessageScroller] [useMessageScroller.ts:scrollToMessage] [useMessageScroller.ts:MessageScrollerScrollOptions]
- `useMessageScrollerScrollable()` returns a ref with `start` and `end` flags. `useMessageScrollerVisibility()` returns `currentAnchorId` and ordered `visibleMessageIds` in a ref. [useMessageScroller.ts:useMessageScrollerScrollable] [useMessageScroller.ts:useMessageScrollerVisibility]

## Invariants

- Context and registration hooks throw without a provider. Use direct content children and distinct, nonempty `messageId` values for visibility and jumps. Registration uses one element per ID. Measurement excludes the trailing spacer. [useMessageScroller.ts:useMessageScrollerContext] [useMessageScroller.ts:useMessageScrollerRegister] [useMessageScroller.ts:registerMessage] [useMessageScroller.ts:getMessageChildren]
- Initial position defaults to `end` even though `autoScroll` defaults to false. `last-anchor` falls back to the end if no anchor exists or the remaining content fits. Defaults are 8 px for the edge threshold, 64 px for previous-item peek and 0 for margin. [useMessageScroller.ts:createEngine] [useMessageScroller.ts:applyDefaultScrollPosition]
- A newly appended `scrollAnchor` can trigger positioning even with auto-scroll off. In anchored mode, resizing hands control to bottom following only when auto-scroll is enabled and the spacer shrinks from positive to zero. Wheel, touch move and recognized scroll keys release the anchor. [useMessageScroller.ts:applyContentChange] [useMessageScroller.ts:handleResize] [MessageScrollerViewport.vue:userScrollIntent]

## Side Effects

- The engine writes viewport offsets and spacer styles. With `preserveScrollOnPrepend` enabled by default, prepending history adjusts `scrollTop` by the saved visible element’s displacement. [useMessageScroller.ts:setSpacerHeight] [useMessageScroller.ts:applyPrependRestore] [MessageScrollerViewport.vue:preserveScrollOnPrepend]
- Content watches child mutations and size. The viewport watches size. Visibility observation starts on demand, with geometry fallback. Unmount and scope disposal disconnect observers, cancel animation frames and clear the auto-scroll timeout. [MessageScrollerContent.vue:onBeforeUnmount] [MessageScrollerViewport.vue:onBeforeUnmount] [useMessageScroller.ts:observeVisibility] [useMessageScroller.ts:destroy]

## Verification

- From `web_src`, run `npm run typecheck` and `npm test`. [../../../../package.json:scripts]
- Prepend older items while reading, jump by ID, then grow an anchored reply and interrupt it with a wheel event. Check the visible IDs and the end button.
