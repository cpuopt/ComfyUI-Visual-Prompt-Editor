# 节点参考图多图拓展设计方案

本方案将 `ComfyUI-Visual-Prompt-Editor` 的单张节点参考图拓展为**多图参考集合**，覆盖数据持久化兼容、节点卡片与编辑器 Modal 展示、增删改查/排序交互、画廊 Lightbox 以及多图 AI 视觉联动。

---

## 1. 数据模型与向后兼容

### 1.1 前端数据结构（`web_src/src/types.ts`）

将单图 `VpePreviewMeta` 拓展为带稳定 `id` 的列表，同时保留对旧版 `schema_version: 1` 的无感自动迁移：

```ts
export interface VpePreviewItem {
  id: string;                  // 稳定短 ID，用于列表渲染、拖拽排序、精准替换/删除
  source_url: string;
  asset_hash: string | null;
  inline_base64: string | null;
  label?: string;              // 可选备注（如“画风”“构图”，默认空）
}

export interface VpeMetaV2 {
  schema_version: 2;
  /** 兼容旧版：同步镜像当前激活项（previews[active_preview_index]） */
  preview: VpePreviewMeta;
  /** 多图集合（软上限默认 8 张） */
  previews: VpePreviewItem[];
  /** 当前展示/选中的主图索引（0-based） */
  active_preview_index: number;
  modal_bounds?: VpeModalBounds | null;
  translation_mode?: TranslationDisplayMode | null;
}
```

### 1.2 兼容与迁移策略

- **读取旧版 Workflow（`v1` → `v2`）**：
  - `readMeta()` 检测到 `schema_version === 1` 或缺少 `previews` 数组时，若旧 `preview` 非空（存在 `asset_hash` / `source_url` / `inline_base64` 之一），自动包装为单元素数组 `previews: [{ id: genId(), ...preview }]`、`active_preview_index: 0`。
- **后端 `NodePreviewStore`（`node_previews.json`）兼容**：
  - 兼容读取旧的单对象记录 `{ source_url, asset_hash, inline_base64 }`，自动转换为 `{ items: [record], active_index: 0 }`；
  - 保存新格式 `{ items: [...], active_index }`，并同步兼容旧版单图接口调用。
- **数量软上限**：默认最多 **8 张**参考图，避免 workflow JSON 膨胀及 DOM/显存压力；超出时 Toast 提示“最多支持 8 张参考图”。

---

## 2. 展示设计

### 2.1 节点卡片（`NodeCard.vue`）—— 紧凑主图 + 底部缩略图条

节点卡片处于 ComfyUI 画布中，核心原则是**低 DOM 压力、零单图冗余**：

| 图片数量 | 节点卡片表现 |
| :--- | :--- |
| **0 张** | 与现状一致：虚线占位区，点击选中显示蓝色内描边 + `Ctrl+V 粘贴图片到此处`；支持右键粘贴/上传、拖入图片、URL 获取。 |
| **1 张** | 与现状视觉基本一致，**不显示底部缩略图条**（避免视觉噪音）；主图右上角 hover 操作组新增 `+`（追加参考图）按钮。 |
| **2+ 张** | • **主预览区**：显示当前激活图（请求 `?w=384` 压缩图）；左上角显示紧凑计数角标 `1 / 4`；左右边缘 hover 出现极简切换箭头 `<` `>`，支持鼠标滚轮快速切图。<br>• **底部缩略图条（Filmstrip）**：固定高度约 `36px`，横向滚动（隐藏原生滚动条），每张缩略图 `32×32px` 请求极小缩略图 **`?w=96`**；当前激活项高亮描边；末尾附带 `+` 虚线小方块快速追加。 |

- **自适应横竖排布局**：沿用现有 `ResizeObserver` + `imageAspect` 算法，始终依据**当前激活主图**的宽高比计算切换阈值；当 `items.length >= 2` 时，垂直最小高度自动增加约 `38px` 留给缩略图条。
- **性能保护**：主图走 `?w=384`、底部缩略图走 `?w=96`（服务端磁盘缓存 WebP/JPEG，单张仅几 KB），均启用 `decoding="async"` + `loading="lazy"`。

### 2.2 编辑器 Modal 左侧栏（`LeftRail.vue`）—— 完整多图管理

Modal 空间更充裕，提供直观的多图浏览与管理：

- **上方主预览区**：
  - 显示当前激活图（`?w=512` 或原图），左上角显示 `1 / 4` 角标；
  - 右上角 hover 悬浮按钮：`放大 (ZoomIn)`、`替换当前图 (Upload)`、`删除当前图 (Trash2)`；
  - 左键点击进入选中态（内描边高亮），`Ctrl+V` 直接粘贴添加新图。
- **下方缩略图管理区（1 张以上常驻，含快捷添加位）**：
  - 采用紧凑缩略图网格（每行 4 列，`?w=128` 缩略图），点击切换当前主图；
  - 支持 **HTML5 拖拽排序**（拖动调整顺序，首位即为节点默认封面图）；
  - 每个缩略图右上角 hover 显示迷你 `×` 按钮，一键删除单张；
  - 末尾固定 `+` 卡片，支持多选文件（`<input type="file" multiple>`）批量上传；
  - 缩略图区标题行右侧提供 `共 N 张` 与 `清空`（≥2 张时二次确认防误触）。

### 2.3 共用画廊 Lightbox（抽离独立组件 `ImageLightbox.vue`）

将当前分散在 `NodeCard.vue` 和 `LeftRail.vue` 中的 Lightbox 抽离为一个共用组件，升级为**多图画廊**：

- 打开时自动定位到当前激活图，加载**无 `?w=` 参数的高清原图**；
- 支持左右按钮及键盘 `←` / `→` 切图、`Esc` 关闭；
- 底部显示当前页码 `2 / 5` 与居中缩略图导航条，点击任意缩略图跳转；
- 支持在 Lightbox 顶部直接快捷操作：`复制原图`、`打开原链接`（如有 `source_url`）。

---

## 3. 设置、添加、修改、清除交互设计

```mermaid
flowchart LR
    subgraph Add["添加 / 追加（不覆盖已有图）"]
        A1["选中预览区 + Ctrl+V"]
        A2["点击 + 按钮（支持多选）"]
        A3["拖拽图片文件到预览区"]
        A4["URL 输入框 + 获取"]
    end
    subgraph Modify["修改 / 排序"]
        M1["主图右上角 替换按钮 (Upload)"]
        M2["右键菜单：粘贴替换当前图"]
        M3["拖拽缩略图排序 / 设为封面"]
    end
    subgraph Remove["清除 / 删除"]
        R1["单张删除：缩略图 × / 主图 Trash2 / 右键删除"]
        R2["全部清空：右键清空全部 / Modal 清空按钮"]
    end

    Add --> Store["previews[] 集合 + active_preview_index"]
    Modify --> Store
    Remove --> Store
    Store --> Sync["同步 NodeCard ↔ EditorModal ↔ node_previews.json"]
```

### 3.1 核心操作语义约定

| 操作场景 | 行为定义 | 细节说明 |
| :--- | :--- | :--- |
| **粘贴图片（`Ctrl+V`）** | **追加新图**并自动切换为当前激活图 | 支持剪贴板一次粘贴多张图片文件；若已达上限则提示。需要覆盖当前图时，使用右键「粘贴替换当前图」。 |
| **点击 `+` / 拖入文件** | **追加新图** | `<input type="file" accept="image/*" multiple>` 支持一次批量导入多张。 |
| **主图 `Upload` 按钮** | **替换当前激活图** | 仅覆盖 `previews[active_index]`，保持其它图片与顺序不变。 |
| **节点卡片 URL 输入框** | **通过链接追加图片** | 输入 URL 点击「获取」→ 缓存并**追加**到列表末尾、自动切到该图，同时**清空输入框**方便继续粘贴下一个链接。原图的 `source_url` 可通过右键菜单「复制图片来源链接」查看/复制。 |
| **单张删除** | 移除当前图，无弹窗 | 删除后 `active_index` 自动回退到前一张或后一张；若删空则回到占位状态。 |
| **全部清空** | 移除全部图片 | 当图片数 ≥ 2 时，按钮变为“确认清空?”（3 秒自动复原）或弹出轻量确认，防误触。 |
| **复制图片** | 复制当前激活图的高清 PNG | 沿用现有 `ClipboardItem` 高清拉取逻辑。 |
| **排序 / 设为主图** | 调整列表顺序 | Modal 内支持拖拽缩略图排序；节点卡片右键菜单支持「设为封面（移至首位）」。 |

---

## 4. 与 AI 功能（反推 / 修改）的多图联动

当前 `backend/llm_service.py` 仅支持单张 `asset_hash`。多图场景下可平滑拓展：

1. **后端接口升级（`backend/llm_service.py` & `routes.py`）**：
   - `/api/v1/vpe/llm/run` 新增可选字段 `asset_hashes: list[str]`（向后兼容旧的 `asset_hash: str`）；
   - `user_content` 按顺序拼接多个 `{"type": "image_url", "image_url": {"url": data_uri}}`；
   - 保护机制：单次调用最多携带前 **4 张**（或 8 张内由前端勾选），防止超出多模态模型图片数/Token 限制。
2. **前端 `AiCommandDock.vue` 视觉来源选择**：
   - 当节点仅有 0~1 张图时，UI 保持现状不变；
   - 当节点有 **2+ 张图**且开启视觉上下文（或处于「反推」模式）时，显示紧凑选项：
     - `当前图`（默认，仅发送 `previews[active_index]`，省 Token）
     - `全部 (N张)`（发送全部节点参考图，适合多图风格/角色/构图综合反推）
     - `临时图`（沿用现有临时上传/粘贴图片）

---

## 5. 涉及文件与分阶段实施计划

| 阶段 | 目标 | 主要涉及文件 |
| :--- | :--- | :--- |
| **Phase 1** | 数据模型升级、v1→v2 自动迁移、后端存储与多图缩略图/LLM 兼容 | `web_src/src/types.ts`、`web_src/src/host/adapter.ts`、`web_src/src/api/client.ts`、`backend/storage.py`、`backend/routes.py`、`backend/llm_service.py` |
| **Phase 2** | 抽离共用 `ImageLightbox.vue` 画廊组件 | `web_src/src/components/common/ImageLightbox.vue` |
| **Phase 3** | 节点卡片多图展示、底部缩略图条、滚轮/箭头切图、URL 追加与右键菜单升级 | `web_src/src/components/node/NodeCard.vue` |
| **Phase 4** | Modal 左侧栏多图网格管理、拖拽排序、批量上传、双向同步 | `web_src/src/components/editor/LeftRail.vue`、`web_src/src/components/editor/EditorModal.vue`、`web_src/src/modal/modalHost.ts` |
| **Phase 5** | AI 面板多图 Vision 来源切换（当前图 / 全部 / 临时图） | `web_src/src/components/editor/AiCommandDock.vue` |
