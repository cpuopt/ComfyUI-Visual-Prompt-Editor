<script setup lang="ts">
import { useModalOwner } from "../../modal/focus";
import { DialogRoot, DialogPortal, DialogOverlay, DialogContent, DialogTitle, DialogDescription, DialogClose } from "reka-ui";
import { X } from "@lucide/vue";
import { t } from "@/i18n";
defineProps<{ open: boolean; title: string; description?: string; isDark?: boolean }>();
const emit = defineEmits<{ (e: "update:open", value: boolean): void }>();
const modalOwner = useModalOwner();
</script>
<template>
  <DialogRoot :open="open" @update:open="emit('update:open', $event)">
    <DialogPortal>
      <DialogOverlay :data-vpe-owner="modalOwner" data-vpe-overlay class="fixed inset-0 z-[10080] bg-black/55" />
      <DialogContent :data-vpe-owner="modalOwner" data-vpe-overlay :class="['vpe-root fixed z-[10081] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(480px,92vw)] max-h-[85vh] overflow-auto rounded-lg border border-border bg-background text-foreground p-5 shadow-2xl outline-none', isDark && 'dark']" @keydown.stop>
        <DialogTitle class="text-base font-medium pr-8 mb-2">{{ title }}</DialogTitle>
        <DialogDescription class="text-xs text-muted-foreground mb-4 leading-relaxed">{{ description || title }}</DialogDescription>
        <DialogClose :aria-label="t('close')" class="absolute right-3 top-3 border-0 bg-transparent text-muted-foreground cursor-pointer p-1 rounded-sm hover:bg-accent"><X class="size-4" /></DialogClose>
        <slot />
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
