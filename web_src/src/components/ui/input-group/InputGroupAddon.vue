<script setup lang="ts">
import type { HTMLAttributes } from "vue"
import type { InputGroupVariants } from "."
import { cn } from "cn"
import { inputGroupAddonVariants } from "."

const props = withDefaults(defineProps<{
  align?: InputGroupVariants["align"]
  class?: HTMLAttributes["class"]
}>(), {
  align: "inline-start",
})

function handleInputGroupAddonClick(e: MouseEvent) {
  const currentTarget = e.currentTarget as HTMLElement | null
  // Only clicks on non-interactive decoration should redirect focus to the composer.
  const target = e.target
  if (e.defaultPrevented || !(target instanceof Element) ||
    target.closest('button, a, label, select, input, textarea, [role="combobox"], [role="button"], [contenteditable="true"]')) {
    return
  }
  if (currentTarget && currentTarget?.parentElement) {
    currentTarget.parentElement.querySelector<HTMLElement>('[data-slot="input-group-control"], textarea, input:not([type="hidden"]):not([type="file"])')?.focus()
  }
}
</script>

<template>
  <div
    role="group"
    data-slot="input-group-addon"
    :data-align="props.align"
    :class="cn(inputGroupAddonVariants({ align: props.align }), props.class)"
    @click="handleInputGroupAddonClick"
  >
    <slot />
  </div>
</template>
