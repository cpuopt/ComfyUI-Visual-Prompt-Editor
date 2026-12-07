<script setup lang="ts">
import type { HTMLAttributes } from "vue";
import {
  ContextMenuContent,
  type ContextMenuContentEmits,
  type ContextMenuContentProps,
  ContextMenuPortal,
  useForwardPropsEmits,
} from "reka-ui";
import { cn } from "@/lib/utils";

const props = defineProps<
  ContextMenuContentProps & {
    class?: HTMLAttributes["class"];
    dark?: boolean;
  }
>();
const emits = defineEmits<ContextMenuContentEmits>();
const forwarded = useForwardPropsEmits(props, emits);
</script>

<template>
  <ContextMenuPortal>
    <ContextMenuContent
      v-bind="forwarded"
      :class="
        cn(
          'vpe-root z-[10060] overflow-visible rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md outline-none',
          props.dark && 'dark',
          props.class
        )
      "
    >
      <slot />
    </ContextMenuContent>
  </ContextMenuPortal>
</template>
