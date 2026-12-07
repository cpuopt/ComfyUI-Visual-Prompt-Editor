<script setup lang="ts">
import type { HTMLAttributes } from "vue";
import {
  TooltipContent,
  TooltipPortal,
  TooltipProvider,
  TooltipRoot,
  TooltipTrigger,
} from "reka-ui";
import { cn } from "@/lib/utils";

const props = defineProps<{
  text: string;
  dark?: boolean;
  side?: "top" | "bottom" | "left" | "right";
  class?: HTMLAttributes["class"];
}>();
</script>

<template>
  <TooltipProvider :delay-duration="150">
    <TooltipRoot>
      <TooltipTrigger as-child>
        <slot />
      </TooltipTrigger>
      <TooltipPortal>
        <TooltipContent
          :side="props.side ?? 'top'"
          :side-offset="6"
          :class="
            cn(
              'vpe-root z-[10080] rounded-md border border-border bg-popover px-2 py-1 text-[11px] font-medium text-popover-foreground shadow-md select-none pointer-events-none',
              props.dark && 'dark',
              props.class
            )
          "
        >
          {{ props.text }}
        </TooltipContent>
      </TooltipPortal>
    </TooltipRoot>
  </TooltipProvider>
</template>
