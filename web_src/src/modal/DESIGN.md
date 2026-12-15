# Editor window lifecycle

[简体中文](./DESIGN.zh.md)

## Overview

The host gives imperative callers a Vue editor instance. Each window owns its focus state even when Vue teleports a control outside the shell.

## Interface

- Pass the API, text, previews, dictionary keys, config and callbacks at construction. Bounds and translation mode are optional. Use `setDictKeys`, `setPreviewCollection` and `setConfig` for later updates. [modalHost.ts:ModalHostParams] [modalHost.ts:VisualPromptModalHost]
- The shell provides an owner ID. Descendants can inject it to mark detached controls with `data-vpe-owner`. [focus.ts:useModalFocus] [focus.ts:useModalOwner]

## Invariants

- Escape closes only the focused owner. Composition, key code 229, repeats, prevented events and a matching `data-vpe-overlay` suppress this action. [focus.ts:useModalFocus]
- Closing marks the host destroyed before reporting bounds. Later setter and destroy calls do nothing. [modalHost.ts:destroy]

## Side Effects

- Mounting adds `.vpe-vue-mount` to the body. After reporting bounds, destruction unmounts Vue, removes the container and invokes `onClose`. [modalHost.ts:VisualPromptModalHost] [modalHost.ts:destroy]
- Mount and unmount pair capture listeners for `pointerdown`, `focusin` and `keydown` on the window. A handled Escape stops immediate propagation. [focus.ts:useModalFocus]

## Verification

From `web_src`, run `npm test` and `npm run typecheck`. With two windows open, check Escape first inside an owned overlay and then in its shell.
