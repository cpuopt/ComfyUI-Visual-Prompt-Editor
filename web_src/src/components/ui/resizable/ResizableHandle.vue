<script setup lang="ts">
import type { HTMLAttributes } from "vue";
import { GripVertical } from "@lucide/vue";
import {
  SplitterResizeHandle,
  type SplitterResizeHandleEmits,
  type SplitterResizeHandleProps,
  useForwardPropsEmits,
} from "reka-ui";
import { cn } from "@/lib/utils";

const props = defineProps<
  SplitterResizeHandleProps & {
    class?: HTMLAttributes["class"];
    withHandle?: boolean;
  }
>();
const emits = defineEmits<SplitterResizeHandleEmits>();
const forwarded = useForwardPropsEmits(props, emits);
</script>

<template>
  <SplitterResizeHandle
    v-bind="forwarded"
    :class="
      cn(
        'relative flex w-px items-center justify-center bg-border after:absolute after:inset-y-0 after:left-1/2 after:w-1.5 after:-translate-x-1/2 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring data-[state=drag]:bg-ring cursor-col-resize',
        props.class
      )
    "
  >
    <div
      v-if="props.withHandle"
      class="z-10 flex h-5 w-3 items-center justify-center rounded-xs border border-border bg-muted text-muted-foreground hover:text-foreground"
    >
      <GripVertical class="size-2.5" />
    </div>
  </SplitterResizeHandle>
</template>
