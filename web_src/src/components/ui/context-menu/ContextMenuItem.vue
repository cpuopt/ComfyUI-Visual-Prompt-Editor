<script setup lang="ts">
import type { HTMLAttributes } from "vue";
import {
  ContextMenuItem,
  type ContextMenuItemEmits,
  type ContextMenuItemProps,
  useForwardPropsEmits,
} from "reka-ui";
import { cn } from "@/lib/utils";

const props = defineProps<
  ContextMenuItemProps & {
    class?: HTMLAttributes["class"];
    destructive?: boolean;
  }
>();
const emits = defineEmits<ContextMenuItemEmits>();
const forwarded = useForwardPropsEmits(props, emits);
</script>

<template>
  <ContextMenuItem
    v-bind="forwarded"
    :class="
      cn(
        'relative flex cursor-pointer select-none items-center gap-2 rounded-sm px-2 py-1.5 text-xs outline-none transition-colors focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-45 [&_svg]:size-3.5 [&_svg]:shrink-0',
        props.destructive && 'text-destructive focus:bg-destructive/15 focus:text-destructive',
        props.class
      )
    "
  >
    <slot />
  </ContextMenuItem>
</template>
