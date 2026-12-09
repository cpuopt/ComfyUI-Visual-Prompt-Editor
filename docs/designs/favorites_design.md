# Tag / 片段（句子）收藏功能设计方案

## 1. 功能目标

为 `ComfyUI-Visual-Prompt-Editor` 增加完整的 **Tag / Tags 片段 / 自然语言句子收藏、管理与 `/` 快捷调用** 能力：
1. 在编辑器选中/编辑态区块上方的悬浮菜单中一键收藏或取消收藏；
2. 采用**独立 SQLite 数据库**存储收藏记录，支持 `alias`（别名）、`note`（备注）、`preview_image_ids`（一对多预览图 ID 列表，图片存放在独立目录）；
3. 在空白位置输入 `/` 触发独立的收藏夹自动填充弹窗，支持精准匹配与精细排序；
4. 提供**收藏管理界面**，可视化管理收藏的别名、备注、预览图、内容与删除；
5. 在设置中可配置 `/` 空查询时的置顶数量 `n`（最近使用）与 `m`（最新收藏），默认均为 `1`。

---

## 2. 数据模型与独立 SQLite 存储设计

### 2.1 存储路径
- **独立 SQLite 数据库**：`<data_dir>/favorites.sqlite`（开启 `PRAGMA journal_mode=WAL;` 与 `PRAGMA foreign_keys=ON;`）。
- **独立预览图目录**：`<data_dir>/favorites_images/`（与节点参考图缓存目录隔离，避免被节点缓存 LRU 清理误删）。
  - 图片文件命名：`<image_id>.<ext>`（如 `<uuid4>.webp` / `.png` / `.jpg`），按需提供缩略图/原图访问接口。

### 2.2 规范化与主键（Hash）
- 规范化函数 `normalize_favorite_content(text: str) -> str`：
  - 去除首尾空白（`strip()`），统一换行符为 `\n`。
- 主键 `id`：`sha256(normalized_content.encode("utf-8")).hexdigest()`。
- 同内容重复收藏视为幂等命中同一主键。

### 2.3 SQLite 表结构

```sql
CREATE TABLE IF NOT EXISTS favorites (
    id TEXT PRIMARY KEY,                  -- sha256(normalized content)
    content TEXT NOT NULL,                -- 收藏的原文（单 tag、多 tags 片段或自然语言句子）
    alias TEXT NOT NULL DEFAULT '',       -- 可选别名，悬浮菜单一键收藏时默认 ''
    note TEXT NOT NULL DEFAULT '',        -- 备注说明文字
    preview_image_ids TEXT NOT NULL DEFAULT '[]', -- JSON 数组字符串，存放图片 ID 列表（一对多）
    use_count INTEGER NOT NULL DEFAULT 0, -- 被 '/' 自动填充选中的次数
    created_at INTEGER NOT NULL,          -- 收藏时间戳（ms）
    last_used_at INTEGER                  -- 上次使用时间戳（ms），未使用过为 NULL
);

CREATE INDEX IF NOT EXISTS idx_favorites_last_used ON favorites(last_used_at DESC);
CREATE INDEX IF NOT EXISTS idx_favorites_created_at ON favorites(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_favorites_use_count ON favorites(use_count DESC);
```

### 2.4 TypeScript 类型定义（`FavoriteItem`）
```ts
export interface FavoriteItem {
  id: string;                 // sha256(normalized content)
  content: string;            // 收藏原文
  alias: string;              // 别名（可选，默认 ""）
  note: string;               // 备注说明（可选，默认 ""）
  preview_image_ids: string[];// 预览图 ID 列表（一对多）
  use_count: number;          // 使用次数，默认 0
  created_at: number;         // 收藏时间戳（ms）
  last_used_at: number | null;// 上次使用时间戳（ms）
}
```

### 2.5 配置项扩展（`PublicConfig` / `DEFAULT_CONFIG`）
在 `backend/storage.py` 与 `web_src/src/types.ts` 中新增：
```ts
favorites?: {
  recent_used_count: number;  // n，默认 1，范围 0~20
  recent_added_count: number; // m，默认 1，范围 0~20
};
```

---

## 3. 后端 API 设计（`backend/favorites_service.py` & `backend/routes.py`）

| Method & Path | 说明 | 请求体 / 响应 |
| :--- | :--- | :--- |
| `GET /vpe/favorites` | 获取全部收藏列表 | `{ ok: true, items: FavoriteItem[] }` |
| `POST /vpe/favorites` | 新增收藏（幂等，按 content hash 去重） | `{ content, alias?, note?, preview_image_ids? }` -> `{ ok: true, item, created }` |
| `PATCH /vpe/favorites/{id}` | 更新收藏字段（`alias`、`note`、`preview_image_ids`；若修改 `content` 则重新计算 hash 并迁移主键） | `{ alias?, note?, content?, preview_image_ids? }` -> `{ ok: true, item }` |
| `DELETE /vpe/favorites/{id}` | 删除收藏（同步清理不再被任何收藏引用的预览图文件） | `{ ok: true, deleted: boolean }` |
| `POST /vpe/favorites/{id}/use` | 记录一次使用（`use_count += 1`, `last_used_at = now`） | `{ ok: true, item }` |
| `POST /vpe/favorites/{id}/images` | 为指定收藏上传/追加一张预览图（multipart/form-data 或 URL） | `{ ok: true, image_id: string, item: FavoriteItem }` |
| `DELETE /vpe/favorites/{id}/images/{image_id}` | 从收藏移除指定预览图（并删除孤立图片文件） | `{ ok: true, item: FavoriteItem }` |
| `GET /vpe/favorites/images/{image_id}` | 读取收藏预览图（支持 `?w=256` 缩略图参数，带缓存头） | 图片二进制流 |

> 前端在 `ComfyHostAdapter` 中缓存 `favorites` 列表并在内存中维护 `Map<normalizedContent, FavoriteItem>`，确保悬浮菜单状态判断与 `/` 补全 **0 延迟**。

---

## 4. 交互设计

### 4.1 悬浮菜单收藏 / 取消收藏（`EditorModal.vue`）
- **位置**：在编辑态/选中态区块上方悬浮菜单（floating toolbar）中新增收藏图标按钮（`Star` 图标）。
- **状态显示**：
  - 取当前选中/编辑区块内容规范化后匹配本地缓存：
  - **未收藏**：空心 `Star` 图标，tooltip「收藏此片段」。点击直接调用 `POST /vpe/favorites`（`alias: ""`, `note: ""`, `preview_image_ids: []`），不弹窗打断，toast 提示「已收藏」。
  - **已收藏**：实心高亮 `Star` 图标，tooltip「已收藏（点击取消）」。再次点击弹出 `ConfirmDialog` 提示 **「是否取消收藏？」**，确认后调用 `DELETE /vpe/favorites/{id}`。

### 4.2 `/` 触发收藏夹自动填充（`cmEditor.ts` + `PromptAutocomplete.vue`）
- **触发条件**（与现有 Danbooru Tag 补全互斥）：
  - 光标前紧邻 `/` 或 `/<非空白/非逗号字符序列>`，且 `/` 位于**空白位置**（行首、空格/Tab 或逗号 `,` / `，` 后）。
  - 进入 `mode = "favorites"`，屏蔽常规词典补全；连续输入字符实时匹配 `alias`、`content`、`note`。
- **弹窗展示**：
  - 顶部显示 `收藏夹` 标识与匹配数。
  - 每项展示：左侧小缩略图（若有 `preview_image_ids[0]`）+ `alias`（如有）+ `content`（单行截断）+ `note` 摘要（如有）+ 右侧轻量角标（`最近使用` / `最新收藏` / `×使用次数`）。
- **插入行为**：
  - `↑/↓` 切换，`Tab` 或单击插入；替换 `/query` 为 `content`（自然语言句号结尾不额外追加逗号），同时乐观更新并异步提交 `POST /vpe/favorites/{id}/use`。

### 4.3 收藏管理界面（`FavoritesManagerDrawer.vue` / Modal）
- **入口**：在 `EditorModal.vue` 顶部工具栏新增「收藏夹」图标按钮（`Bookmark` / `Star`），点击打开收藏管理抽屉/弹窗。
- **核心功能**：
  - **搜索与排序**：支持按关键词实时搜索 `alias` / `content` / `note`，并可切换排序（默认 `/` 排序、最新收藏、最多使用、最近使用）。
  - **新建收藏**：支持在管理界面手动新建收藏（填写原文、别名、备注、上传预览图）。
  - **编辑详情**：选中或展开某条收藏，可编辑：
    - **别名（`alias`）**：单行输入
    - **备注（`note`）**：多行文本框
    - **原文（`content`）**：多行等宽文本框（修改后自动重新计算 hash 主键）
    - **预览图列表（`preview_image_ids`）**：多图网格展示，支持本地上传、Ctrl+V 粘贴添加、点击查看大图（复用 `ImageLightbox.vue`）、删除单张图片。
  - **快捷操作**：一键插入到当前编辑器光标处、删除收藏（带二次确认）。

---

## 5. 排序算法设计

### 5.1 空查询（仅输入 `/`）
设 `n = recent_used_count`（默认 1）、`m = recent_added_count`（默认 1），使用 `seen = new Set<string>()` 去重：
1. **第一段（最近使用 `n` 个）**：筛选 `last_used_at !== null`，按 `last_used_at` 降序取前 `n` 个（badge：`最近使用`）。
2. **第二段（最新收藏 `m` 个）**：从剩余未在 `seen` 中的项里，按 `created_at` 降序取前 `m` 个（badge：`最新收藏`）。
3. **第三段（高频使用降序）**：剩余项按 `use_count` 降序 → `last_used_at ?? 0` 降序 → `created_at` 降序。

### 5.2 非空查询（输入 `/<query>`）
按空格拆分多关键词（全命中才保留）：
1. **匹配度评分（`matchScore`）**：
   - `alias` 完全匹配：100；`alias` 前缀匹配：85；`content` 前缀匹配：75；`alias` 子串：65；`content` 子串：50；`note` 子串：35。
2. **多级排序**：
   - `matchScore` 降序 → `use_count` 降序 → `created_at` 降序 → `last_used_at ?? 0` 降序。

---

## 6. 设置面板（`SettingsDrawer.vue`）

在「常规」Tab 中新增 **收藏夹自动填充** 配置区：
- **最近使用置顶数量（n）**：整数（默认 `1`，最小 `0`）
- **最新收藏置顶数量（m）**：整数（默认 `1`，最小 `0`）

---

## 7. 涉及文件清单

- **后端**：
  - 新增 `backend/favorites_service.py`（独立 SQLite `favorites.sqlite` + 独立图片目录 `favorites_images/`）
  - 修改 `backend/storage.py`（增加 `favorites` 默认配置与路径解析）
  - 修改 `backend/routes.py`（注册 `/vpe/favorites` CRUD 与图片上传/读取路由）
- **前端**：
  - 修改 `web_src/src/types.ts`（`FavoriteItem`、`PublicConfig.favorites`）
  - 修改 `web_src/src/api/client.ts`（收藏夹与图片 API）
  - 新增 `web_src/src/utils/favoritesSort.ts`（规范化、匹配评分、空查询 `n+m+高频` 排序）
  - 新增 `web_src/src/components/editor/FavoritesManager.vue`（收藏管理界面：别名、备注、原文、多预览图管理）
  - 修改 `web_src/src/editor/cmEditor.ts`（`/` 空白位置触发检测与替换）
  - 修改 `web_src/src/components/editor/PromptAutocomplete.vue`（支持收藏夹模式与缩略图展示）
  - 修改 `web_src/src/components/editor/EditorModal.vue`（悬浮菜单收藏 icon、取消收藏确认弹窗、顶部收藏管理入口）
  - 修改 `web_src/src/components/editor/SettingsDrawer.vue`（`n` / `m` 配置项）
- **测试**：
  - 新增 `tests/test_favorites_service.py`（SQLite CRUD、hash 幂等、一对多图片上传与孤立文件清理）
  - 新增 `web_src/tests/favoritesSort.test.ts`（排序与匹配单测）
