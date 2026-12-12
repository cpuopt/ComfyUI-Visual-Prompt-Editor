import { inject, onBeforeUnmount, onMounted, provide, ref, type InjectionKey, type Ref } from "vue";

const ownerKey: InjectionKey<string> = Symbol("vpe-modal-owner");
let nextId = 0;

// Teleported controls live outside the shell, sometimes alongside other editors.
export function useModalOwner() {
  return inject(ownerKey, undefined);
}

export function useModalFocus(shell: Ref<HTMLElement | null>, close: () => void) {
  const owner = String(++nextId);
  provide(ownerKey, owner);
  const focused = ref(false);

  function track(event: Event) {
    const target = event.target;
    focused.value = target instanceof Element && (
      !!shell.value?.contains(target) ||
      !!target.closest(`[data-vpe-owner="${owner}"]`)
    );
  }

  function escape(event: KeyboardEvent) {
    if (!focused.value || event.key !== "Escape" || event.isComposing ||
        event.defaultPrevented || event.repeat || event.keyCode === 229) return;
    // Give nested dialogs, selects and autocomplete first refusal.
    if (document.querySelector(`[data-vpe-owner="${owner}"][data-vpe-overlay]`)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    close();
  }

  onMounted(() => {
    window.addEventListener("pointerdown", track, true);
    window.addEventListener("focusin", track, true);
    window.addEventListener("keydown", escape, true);
  });
  onBeforeUnmount(() => {
    window.removeEventListener("pointerdown", track, true);
    window.removeEventListener("focusin", track, true);
    window.removeEventListener("keydown", escape, true);
  });
  return { focused, owner };
}
