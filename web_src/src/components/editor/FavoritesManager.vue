<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  Star,
  Search,
  Plus,
  Trash2,
  Upload,
  X,
  Check,
  Image as ImageIcon,
  ZoomIn,
  CornerDownLeft,
} from "@lucide/vue";
import type { VpeApiClient } from "@/api/client";
import type { FavoriteItem, FavoritesConfig } from "@/types";
import { rankFavoritesForAutocomplete } from "@/utils/favoritesSort";
import Button from "@/components/ui/button/Button.vue";
import Input from "@/components/ui/input/Input.vue";
import Textarea from "@/components/ui/textarea/Textarea.vue";
import Badge from "@/components/ui/badge/Badge.vue";
import ConfirmDialog from "@/components/common/ConfirmDialog.vue";

const props = defineProps<{
  open: boolean;
  isDark: boolean;
  api: VpeApiClient;
  favorites: FavoriteItem[];
  favoritesConfig?: FavoritesConfig;
}>();

const emit = defineEmits<{
  (e: "update:open", val: boolean): void;
  (e: "favorites-changed", items: FavoriteItem[]): void;
  (e: "insert-favorite", item: FavoriteItem): void;
}>();

type SortMode = "smart" | "newest" | "most_used" | "recent_used";

const searchQuery = ref("");
const sortMode = ref<SortMode>("smart");
const selectedId = ref<string | null>(null);
const creatingNew = ref(false);

const editContent = ref("");
const editAlias = ref("");
const editNote = ref("");
const saving = ref(false);
const uploadingImage = ref(false);
const feedbackMsg = ref("");
const errorMsg = ref("");
const deleteConfirmOpen = ref(false);
const lightboxImageId = ref<string | null>(null);
const fileInputEl = ref<HTMLInputElement | null>(null);

const filteredItems = computed<FavoriteItem[]>(() => {
  const q = searchQuery.value.trim();
  if (sortMode.value === "smart") {
    return rankFavoritesForAutocomplete(
      props.favorites,
      q,
      props.favoritesConfig?.recent_used_count ?? 1,
      props.favoritesConfig?.recent_added_count ?? 1,
      500
    ).map((r) => r.item);
  }
  const base = q
    ? rankFavoritesForAutocomplete(props.favorites, q, 0, 0, 500).map((r) => r.item)
    : [...props.favorites];

  if (sortMode.value === "newest") {
    return base.sort((a, b) => b.created_at - a.created_at);
  }
  if (sortMode.value === "most_used") {
    return base.sort((a, b) => b.use_count - a.use_count || b.created_at - a.created_at);
  }
  return base.sort((a, b) => (b.last_used_at ?? 0) - (a.last_used_at ?? 0));
});

const selectedItem = computed<FavoriteItem | null>(() => {
  if (creatingNew.value || !selectedId.value) return null;
  return props.favorites.find((it) => it.id === selectedId.value) ?? null;
});

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      errorMsg.value = "";
      feedbackMsg.value = "";
      if (!selectedId.value && props.favorites.length > 0 && !creatingNew.value) {
        selectItem(props.favorites[0]);
      }
    }
  }
);

function selectItem(item: FavoriteItem) {
  creatingNew.value = false;
  selectedId.value = item.id;
  editContent.value = item.content;
  editAlias.value = item.alias;
  editNote.value = item.note;
  errorMsg.value = "";
  feedbackMsg.value = "";
}

function startCreateNew() {
  creatingNew.value = true;
  selectedId.value = null;
  editContent.value = "";
  editAlias.value = "";
  editNote.value = "";
  errorMsg.value = "";
  feedbackMsg.value = "";
}

function replaceOrAddInList(item: FavoriteItem, oldId?: string) {
  const list = props.favorites.filter((x) => x.id !== item.id && x.id !== oldId);
  emit("favorites-changed", [item, ...list]);
}

async function onSave() {
  errorMsg.value = "";
  feedbackMsg.value = "";
  const trimmed = editContent.value.trim();
  if (!trimmed) {
    errorMsg.value = "收藏内容不能为空";
    return;
  }
  saving.value = true;
  try {
    if (creatingNew.value) {
      const res = await props.api.createFavorite({
        content: trimmed,
        alias: editAlias.value.trim(),
        note: editNote.value,
      });
      replaceOrAddInList(res.item);
      selectItem(res.item);
      feedbackMsg.value = res.created ? "已创建收藏" : "已存在相同内容，已定位到该收藏";
    } else if (selectedItem.value) {
      const oldId = selectedItem.value.id;
      const updated = await props.api.updateFavorite(oldId, {
        content: trimmed,
        alias: editAlias.value.trim(),
        note: editNote.value,
      });
      replaceOrAddInList(updated, oldId);
      selectItem(updated);
      feedbackMsg.value = "已保存修改";
    }
  } catch (err: unknown) {
    errorMsg.value = err instanceof Error ? err.message : String(err);
  } finally {
    saving.value = false;
  }
}

async function onConfirmDelete() {
  if (!selectedItem.value) return;
  const targetId = selectedItem.value.id;
  try {
    await props.api.deleteFavorite(targetId);
    const next = props.favorites.filter((x) => x.id !== targetId);
    emit("favorites-changed", next);
    if (next.length > 0) {
      selectItem(next[0]);
    } else {
      selectedId.value = null;
      creatingNew.value = false;
    }
  } catch (err: unknown) {
    errorMsg.value = err instanceof Error ? err.message : String(err);
  }
}

async function uploadImageBlob(blob: Blob) {
  if (!selectedItem.value) return;
  uploadingImage.value = true;
  errorMsg.value = "";
  try {
    const res = await props.api.uploadFavoriteImage(selectedItem.value.id, blob);
    replaceOrAddInList(res.item);
    feedbackMsg.value = "已添加预览图";
  } catch (err: unknown) {
    errorMsg.value = err instanceof Error ? err.message : String(err);
  } finally {
    uploadingImage.value = false;
  }
}

function onFileChange() {
  const f = fileInputEl.value?.files?.[0];
  if (f) {
    void uploadImageBlob(f);
  }
  if (fileInputEl.value) {
    fileInputEl.value.value = "";
  }
}

function onPasteImage(e: ClipboardEvent) {
  if (!selectedItem.value) return;
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const it of Array.from(items)) {
    if (it.type.startsWith("image/")) {
      const blob = it.getAsFile();
      if (blob) {
        e.preventDefault();
        void uploadImageBlob(blob);
        return;
      }
    }
  }
}

async function onRemoveImage(imageId: string) {
  if (!selectedItem.value) return;
  errorMsg.value = "";
  try {
    const updated = await props.api.deleteFavoriteImage(selectedItem.value.id, imageId);
    replaceOrAddInList(updated);
    if (lightboxImageId.value === imageId) {
      lightboxImageId.value = null;
    }
  } catch (err: unknown) {
    errorMsg.value = err instanceof Error ? err.message : String(err);
  }
}

function formatTime(ts: number | null): string {
  if (!ts) return "未使用";
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      :class="[
        'vpe-root fixed inset-0 z-[10075] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4',
        isDark && 'dark',
      ]"
      @mousedown.self="emit('update:open', false)"
    >
      <div
        class="w-[880px] max-w-[96vw] h-[620px] max-h-[90vh] rounded-xl border border-border bg-background text-foreground shadow-2xl flex flex-col overflow-hidden"
        @paste="onPasteImage"
      >
        <!-- Header -->
        <div class="h-11 px-4 border-b border-border flex items-center justify-between gap-2 shrink-0 bg-muted/30">
          <div class="flex items-center gap-2">
            <Star class="size-4 text-amber-500 fill-amber-500" />
            <span class="text-sm font-semibold">收藏夹管理</span>
            <Badge variant="secondary" class="text-[11px] font-mono">{{ favorites.length }}</Badge>
          </div>
          <div class="flex items-center gap-1.5">
            <Button size="xs" variant="default" @click="startCreateNew">
              <Plus class="size-3.5" />
              <span>新建收藏</span>
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              title="关闭"
              @click="emit('update:open', false)"
            >
              <X class="size-4" />
            </Button>
          </div>
        </div>

        <!-- Body -->
        <div class="flex-1 min-h-0 flex">
          <!-- Left List -->
          <div class="w-[320px] shrink-0 border-r border-border flex flex-col min-h-0 bg-muted/15">
            <div class="p-2.5 border-b border-border flex flex-col gap-2 shrink-0">
              <div class="relative">
                <Search class="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  v-model="searchQuery"
                  placeholder="搜索别名、内容或备注..."
                  class="h-8 pl-8 text-xs"
                />
              </div>
              <div class="flex items-center gap-1 text-[11px]">
                <button
                  v-for="opt in [
                    { id: 'smart', label: '智能排序' },
                    { id: 'newest', label: '最新' },
                    { id: 'most_used', label: '高频' },
                    { id: 'recent_used', label: '最近用' },
                  ] as const"
                  :key="opt.id"
                  type="button"
                  :class="[
                    'px-2 py-0.5 rounded border text-[11px] cursor-pointer transition-colors',
                    sortMode === opt.id
                      ? 'bg-accent text-accent-foreground border-border font-medium'
                      : 'bg-transparent text-muted-foreground border-transparent hover:bg-accent/50',
                  ]"
                  @click="sortMode = opt.id"
                >
                  {{ opt.label }}
                </button>
              </div>
            </div>

            <div class="flex-1 overflow-y-auto p-1.5 flex flex-col gap-1">
              <div
                v-if="filteredItems.length === 0"
                class="py-10 text-center text-xs text-muted-foreground"
              >
                {{ favorites.length === 0 ? "暂无收藏，可在编辑器悬浮菜单或点击右上角新建" : "无匹配结果" }}
              </div>
              <button
                v-for="item in filteredItems"
                :key="item.id"
                type="button"
                :class="[
                  'w-full text-left p-2 rounded-md border transition-colors cursor-pointer flex items-start gap-2',
                  !creatingNew && selectedId === item.id
                    ? 'bg-accent border-border text-accent-foreground'
                    : 'bg-transparent border-transparent hover:bg-accent/50 text-foreground',
                ]"
                @click="selectItem(item)"
              >
                <img
                  v-if="item.preview_image_ids.length > 0"
                  :src="api.getFavoriteImageUrl(item.preview_image_ids[0], 96)"
                  alt=""
                  class="size-10 rounded object-cover shrink-0 border border-border bg-muted"
                />
                <div class="min-w-0 flex-1 flex flex-col gap-0.5">
                  <div class="flex items-center justify-between gap-1">
                    <span class="text-xs font-semibold truncate">
                      {{ item.alias || "(无别名)" }}
                    </span>
                    <Badge
                      v-if="item.use_count > 0"
                      variant="secondary"
                      class="text-[10px] px-1 py-0 h-4 font-mono shrink-0"
                    >
                      ×{{ item.use_count }}
                    </Badge>
                  </div>
                  <div class="text-[11.5px] font-mono text-muted-foreground truncate">
                    {{ item.content }}
                  </div>
                  <div v-if="item.note" class="text-[11px] text-muted-foreground/80 truncate">
                    {{ item.note }}
                  </div>
                </div>
              </button>
            </div>
          </div>

          <!-- Right Detail Editor -->
          <div class="flex-1 min-w-0 flex flex-col min-h-0">
            <div
              v-if="!creatingNew && !selectedItem"
              class="flex-1 flex flex-col items-center justify-center gap-2 text-muted-foreground text-xs"
            >
              <Star class="size-8 opacity-30" />
              <span>选择左侧收藏查看或编辑，或点击右上角「新建收藏」</span>
            </div>

            <div v-else class="flex-1 overflow-y-auto p-4 flex flex-col gap-3.5">
              <div class="flex items-center justify-between gap-2">
                <h3 class="text-sm font-semibold">
                  {{ creatingNew ? "新建收藏" : "编辑收藏详情" }}
                </h3>
                <div v-if="selectedItem" class="flex items-center gap-1.5">
                  <Button
                    size="xs"
                    variant="secondary"
                    title="插入到当前编辑器光标处"
                    @click="emit('insert-favorite', selectedItem); emit('update:open', false)"
                  >
                    <CornerDownLeft class="size-3.5" />
                    <span>插入</span>
                  </Button>
                  <Button
                    size="xs"
                    variant="destructive"
                    title="删除此收藏"
                    @click="deleteConfirmOpen = true"
                  >
                    <Trash2 class="size-3.5" />
                    <span>删除</span>
                  </Button>
                </div>
              </div>

              <!-- Alias -->
              <div class="flex flex-col gap-1">
                <label class="text-xs font-medium text-muted-foreground">别名（可选，用于 / 快捷检索）</label>
                <Input
                  v-model="editAlias"
                  placeholder="例如：赛博夜景、日系赛璐璐画风..."
                  class="h-8 text-xs"
                />
              </div>

              <!-- Content -->
              <div class="flex flex-col gap-1">
                <label class="text-xs font-medium text-muted-foreground">收藏内容（Tag / Tags 片段 / 句子）</label>
                <Textarea
                  v-model="editContent"
                  rows="4"
                  placeholder="输入提示词片段..."
                  class="font-mono text-xs resize-y"
                />
              </div>

              <!-- Note -->
              <div class="flex flex-col gap-1">
                <label class="text-xs font-medium text-muted-foreground">备注说明</label>
                <Textarea
                  v-model="editNote"
                  rows="3"
                  placeholder="写一段使用说明、适用模型或搭配建议..."
                  class="text-xs resize-y"
                />
              </div>

              <!-- Preview Images (Only after saved / existing item) -->
              <div v-if="selectedItem" class="flex flex-col gap-2">
                <div class="flex items-center justify-between">
                  <label class="text-xs font-medium text-muted-foreground">
                    预览图（{{ selectedItem.preview_image_ids.length }} 张，支持上传或 Ctrl+V 粘贴）
                  </label>
                  <Button
                    size="xs"
                    variant="outline"
                    :disabled="uploadingImage"
                    @click="fileInputEl?.click()"
                  >
                    <Upload class="size-3.5" />
                    <span>{{ uploadingImage ? "上传中..." : "添加预览图" }}</span>
                  </Button>
                  <input
                    ref="fileInputEl"
                    type="file"
                    accept="image/*"
                    class="hidden"
                    @change="onFileChange"
                  />
                </div>

                <div
                  v-if="selectedItem.preview_image_ids.length === 0"
                  class="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground flex flex-col items-center gap-1"
                >
                  <ImageIcon class="size-5 opacity-50" />
                  <span>暂无预览图，点击「添加预览图」或直接 Ctrl+V 粘贴图片</span>
                </div>

                <div v-else class="grid grid-cols-4 gap-2">
                  <div
                    v-for="imgId in selectedItem.preview_image_ids"
                    :key="imgId"
                    class="group relative aspect-square rounded-md overflow-hidden border border-border bg-muted"
                  >
                    <img
                      :src="api.getFavoriteImageUrl(imgId, 256)"
                      alt="Preview"
                      class="w-full h-full object-cover block"
                    />
                    <div class="absolute top-1 right-1 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        class="size-6 rounded bg-black/70 text-white flex items-center justify-center cursor-pointer border-0"
                        title="查看大图"
                        @click="lightboxImageId = imgId"
                      >
                        <ZoomIn class="size-3.5" />
                      </button>
                      <button
                        type="button"
                        class="size-6 rounded bg-destructive/90 text-white flex items-center justify-center cursor-pointer border-0"
                        title="删除图片"
                        @click="onRemoveImage(imgId)"
                      >
                        <X class="size-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Meta info -->
              <div
                v-if="selectedItem"
                class="text-[11px] text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 pt-1 border-t border-border"
              >
                <span>使用次数：{{ selectedItem.use_count }}</span>
                <span>收藏时间：{{ formatTime(selectedItem.created_at) }}</span>
                <span>上次使用：{{ formatTime(selectedItem.last_used_at) }}</span>
              </div>

              <!-- Feedback / Error -->
              <div v-if="errorMsg" class="text-xs text-destructive">{{ errorMsg }}</div>
              <div v-else-if="feedbackMsg" class="text-xs text-emerald-500">{{ feedbackMsg }}</div>

              <!-- Save Bar -->
              <div class="pt-1 flex justify-end gap-2">
                <Button size="sm" variant="default" :disabled="saving" @click="onSave">
                  <Check class="size-3.5" />
                  <span>{{ saving ? "保存中..." : creatingNew ? "创建收藏" : "保存修改" }}</span>
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Fullscreen Image Preview -->
      <div
        v-if="lightboxImageId"
        class="fixed inset-0 z-[10085] bg-black/85 flex items-center justify-center p-6"
        @click="lightboxImageId = null"
      >
        <img
          :src="api.getFavoriteImageUrl(lightboxImageId)"
          alt="Full preview"
          class="max-w-full max-h-full object-contain rounded-lg shadow-2xl"
        />
      </div>

      <ConfirmDialog
        v-model:open="deleteConfirmOpen"
        title="确认删除收藏？"
        description="删除后该收藏及其独占的预览图文件将被永久移除，无法恢复。"
        confirm-text="确认删除"
        cancel-text="取消"
        :destructive="true"
        :is-dark="isDark"
        @confirm="onConfirmDelete"
      />
    </div>
  </Teleport>
</template>
