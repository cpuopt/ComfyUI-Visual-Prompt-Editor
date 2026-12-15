<script setup lang="ts">
import { useModalOwner } from "../../modal/focus";
import { t } from "@/i18n";
import { onBeforeUnmount, onMounted } from "vue";
import Button from "@/components/ui/button/Button.vue";

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    description?: string;
    confirmText?: string;
    confirmDisabled?: boolean;
    cancelText?: string;
    destructive?: boolean;
    isDark?: boolean;
  }>(),
  {
    description: "",
    destructive: false,
    isDark: true,
  }
);

const emit = defineEmits<{
  (e: "update:open", value: boolean): void;
  (e: "confirm"): void;
  (e: "cancel"): void;
}>();

function close() {
  emit("update:open", false);
  emit("cancel");
}

function handleConfirm() {
  emit("update:open", false);
  emit("confirm");
}

function onKeydown(e: KeyboardEvent) {
  if (!props.open) return;
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    close();
  }
}

onMounted(() => window.addEventListener("keydown", onKeydown, true));
onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown, true));
const modalOwner = useModalOwner();
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      :data-vpe-owner="modalOwner" data-vpe-overlay
      :class="[
        'vpe-root fixed inset-0 z-[10080] bg-black/55 backdrop-blur-[1px] flex items-center justify-center p-4',
        isDark && 'dark',
      ]"
      @mousedown.stop
      @click.self="close"
    >
      <div
        role="alertdialog"
        aria-modal="true"
        class="w-full max-w-[360px] rounded-lg border border-border bg-background text-foreground shadow-2xl p-4 flex flex-col gap-3"
      >
        <div class="flex flex-col gap-1.5">
          <h3 class="text-sm font-semibold leading-snug text-foreground m-0">
            {{ title }}
          </h3>
          <p v-if="description" class="text-xs leading-relaxed text-muted-foreground m-0">
            {{ description }}
          </p>
        </div>

        <slot />
        <div class="flex items-center justify-end gap-2 pt-1">
          <Button variant="outline" size="sm" @click="close">
            {{ cancelText ?? t('cancel') }}
          </Button>
          <Button
            :variant="destructive ? 'destructive' : 'default'"
            :disabled="confirmDisabled"
            size="sm"
            @click="handleConfirm"
          >
            {{ confirmText ?? t('confirm') }}
          </Button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
