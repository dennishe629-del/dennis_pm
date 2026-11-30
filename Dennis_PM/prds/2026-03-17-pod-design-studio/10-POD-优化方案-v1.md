# POD 优化方案 / POD Optimization Proposal

> | Field / 字段 | Value / 值 |
> |---|---|
> | **Status / 状态** | Draft / 草稿 |
> | **Owner / 负责人** | Dennis |
> | **Base Version / 基于版本** | V7.1（简化版 PRD） |
> | **Created / 创建日期** | 2026-04-14 |
> | **Scope / 范围** | 基于已上线功能的体验优化与架构调整，不修改原 PRD |

---

## 变更总览

| # | 优化项 | 类型 | 影响范围 |
|---|--------|------|----------|
| O-1 | 英文名称统一更名 | 术语 / 全局 | 菜单、路由、表名展示、API 命名 |
| O-2 | 创建设计方案选择底板时展示 Mockup 缩略图 | 体验优化 | 设计方案中心 - 新建弹窗 |
| O-3 | Designed Products 列表增加效果缩略图 | 体验优化 | POD 商品列表页 |
| O-4 | Designed Products 创建第二步带出设计方案缩略图 | 体验优化 | POD 商品创建向导 |
| O-5 | 订单列表增加 POD 标识字段与筛选 | 功能增强 | 订单列表页 |
| O-6 | 设计器增加抠图功能（一键清除背景） | 功能增强 | 设计器工具栏 |
| O-7 | 底板管理与 POD 产品管理架构调整 | 架构调整 | Admin 后台 + OMS 卖家端 |

---

## O-1: 英文名称统一更名

### 1.1 变更对照

| 原名称 | 新名称 | 说明 |
|--------|--------|------|
| **Products** (POD Products) | **Blanks** | 底衫 / 空白品，强调"尚未设计的基础实物品" |
| **Design Schemes** | **Design** | 设计方案，简化为更直觉的"设计" |
| **Goods** (POD Goods) | **Designed Products** | POD 商品，强调"已完成设计的可售卖产品" |

### 1.2 影响范围

#### 菜单结构

```
POD (原)                          POD (新)
├── POD Products                  ├── Blanks
├── Base Templates                ├── Base Templates (不变)
├── Design Schemes                ├── Design
└── POD Goods                     └── Designed Products
```

#### 路由变更

| 原路由 | 新路由 |
|--------|--------|
| `/oms/product/pod-products` | `/oms/pod/blanks` |
| `/oms/pod/design-schemes` | `/oms/pod/design` |
| `/oms/pod/design-schemes/{id}/editor` | `/oms/pod/design/{id}/editor` |
| `/oms/pod/design-schemes/{id}/preview` | `/oms/pod/design/{id}/preview` |
| `/oms/product/pod-goods` | `/oms/pod/designed-products` |
| `/oms/product/pod-goods/create` | `/oms/pod/designed-products/create` |

#### 页面标题与文案

| 位置 | 原文案 | 新文案 |
|------|--------|--------|
| 侧边栏菜单 | POD Products | Blanks |
| 侧边栏菜单 | Design Schemes | Design |
| 侧边栏菜单 | POD Goods | Designed Products |
| 设计方案列表页标题 | Design Scheme List | Design List |
| 新建弹窗标题 | Create Design Scheme | Create Design |
| 商品列表页标题 | POD Goods List | Designed Products |
| 创建向导标题 | Create POD Goods | Create Designed Product |

#### API 命名建议

API 路径中的命名同步调整：

| 原 API | 新 API |
|--------|--------|
| `/api/pod/products` | `/api/pod/blanks` |
| `/api/pod/design-schemes` | `/api/pod/design` |
| `/api/pod/goods` | `/api/pod/designed-products` |

> **注意**：数据库表名（`pod_design_schemes`、`pod_goods`、`pod_good_items` 等）**不建议改动**，仅变更前端展示层和 API 路由层。表名变更对已上线系统的迁移成本过高且无用户可见收益。

#### 术语映射表（供全局查找替换参考）

| 语境 | 旧术语 | 新术语 |
|------|--------|--------|
| 菜单 / 页面标题 / 按钮 | POD Products | Blanks |
| 菜单 / 页面标题 / 按钮 | Design Schemes / Design Scheme | Design |
| 菜单 / 页面标题 / 按钮 | POD Goods / Goods | Designed Products |
| 表格列名 | Linked Products | Linked Blanks |
| 创建向导中 | 选择 POD 产品 | 选择 Blank |
| 订单匹配日志 | POD Goods matched | Designed Product matched |

---

## O-2: 创建设计方案选择底板时展示 Mockup 缩略图

### 2.1 当前问题

当前"Create Design"弹窗中底板选择器为纯表格形式，卖家无法直观判断底板对应的产品外观：

- 无 Mockup 底图预览，只能通过 Template Name 文字判断
- Spec 列信息密度高（`white, blue, green / XS, S, M, L, XL, 2XL` 挤在一个单元格）
- Linked Products（现改为 Linked Blanks）只显示数字，不知道具体是哪些产品

### 2.2 优化方案

在底板选择表格中增加缩略图列，并优化信息展示密度：

**优化后 Wireframe：**

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│  Create Design                                                          ✕   │
├──────────────────────────────────────────────────────────────────────────────┤
│  * Design Name  [________________________]                                  │
│                                                                              │
│  Select Base Template                                                        │
│  Select a base template, then the system will create the design              │
│                                                                              │
│  [Search template code / name      ]  [Product Type ▼]  [Status ▼]         │
├──────────────────────────────────────────────────────────────────────────────┤
│      Preview  Template   Product  Print     Colors  Sizes    Linked         │
│               Name       Type     Faces                      Blanks         │
├──────────────────────────────────────────────────────────────────────────────┤
│  ○  ┌──────┐ Background  T-Shirt  Front,   ■■ 2    S, XS    1              │
│     │ 🖼️  │ 1                    Back                       ▸ view         │
│     └──────┘                                                                │
├──────────────────────────────────────────────────────────────────────────────┤
│  ○  ┌──────┐ test-       T-Shirt  Front,   ■■■ 3   XS~2XL   2             │
│     │ 🖼️  │ template-1           Back                       ▸ view         │
│     └──────┘                                                                │
│     ┌ Linked Blanks ────────────────────────────────────────────┐           │
│     │ · Classic Crew Tee (8 colors, S-3XL)                      │           │
│     │ · Heavy Cotton Tee (6 colors, M-2XL)                      │           │
│     └───────────────────────────────────────────────────────────┘           │
├──────────────────────────────────────────────────────────────────────────────┤
│  ○  ┌──────┐ 白T         T-Shirt  Front    ■ 1     M         5             │
│     │ 🖼️  │                                                  ▸ view        │
│     └──────┘                                                                │
├──────────────────────────────────────────────────────────────────────────────┤
│  ○  ┌──────┐ latest      T-Shirt  Front,   ■■ 2    XS, S     0             │
│     │ 🖼️  │ template             Back              ⚠️ No blanks linked    │
│     └──────┘                                                                │
├──────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│                                                    [Cancel]  [Design]       │
└──────────────────────────────────────────────────────────────────────────────┘

缩略图点击放大：
┌────────────────────────────┐
│          ┌──────────────┐  │
│          │              │  │
│          │   Mockup     │  │
│          │   大图预览    │  │
│          │              │  │
│          └──────────────┘  │
│    [◀ prev]  1/3  [next ▶] │
│         点击外部关闭        │
└────────────────────────────┘
```

### 2.3 具体改动点

| # | 改动 | 优先级 | 说明 |
|---|------|--------|------|
| 1 | **新增 Preview 列** | P0 | 取该底板默认 Mockup 底图第一张作为缩略图（60×80px）；图片来源：`pod_base_template_mockups` 表中 `face='front'` 的第一条记录的 `mockup_image_url` |
| 2 | **缩略图点击放大** | P0 | 点击缩略图弹出 Lightbox，展示该底板所有 Mockup 底图（按面位×颜色），支持左右切换 |
| 3 | **Spec 列拆分** | P1 | 原 Spec 列（`blue, yellow / S, XS`）拆为 Colors 列和 Sizes 列；Colors 用色块 `■` + 数量简化展示；Sizes 用范围格式（`S~2XL`）替代全列举 |
| 4 | **Linked Blanks 展开** | P1 | 点击"▸ view"展开显示具体 Blank 名称、颜色数和尺码范围 |
| 5 | **Linked Blanks = 0 提示** | P1 | 当 `Linked Blanks = 0` 时显示警告文案 `⚠️ No blanks linked`，提示卖家此底板暂无可用产品 |

### 2.4 数据来源

| 展示内容 | 数据来源 |
|----------|----------|
| 缩略图 | `pod_base_template_mockups.mockup_image_url` WHERE `face='front'` LIMIT 1 |
| 所有底图（放大查看） | `pod_base_template_mockups` WHERE `base_template_id=?` ORDER BY `face, color_code` |
| Colors 色块 | `pod_base_template_mockups.color_code` DISTINCT + `pod_color_dict.hex_value` |
| Sizes 范围 | `pod_base_template_sizes.size_code` JOIN `pod_size_dict` ORDER BY `sort_order` |
| Linked Blanks 列表 | `pod_catalog_base_template_rel` JOIN `GT_Catalog` |

---

## O-3: Designed Products 列表增加效果缩略图

### 3.1 当前问题

Designed Products（原 POD Goods）列表页没有效果图预览，卖家无法快速辨识每个商品对应的设计外观，只能通过名称判断。

### 3.2 优化方案

在列表中增加效果图缩略图列，展示该商品绑定的设计方案在默认颜色下的正面效果图。

**优化后 Wireframe：**

```text
┌────────────────────────────────────────────────────────────────────────────────────────┐
│  POD / Designed Products                                                      [Create] │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ Search: [_______________]  Base Template: [All ▼]  Status: [All ▼]        [Query]     │
├────────────────────────────────────────────────────────────────────────────────────────┤
│       Preview   Product Name          Design Name       Base Template   SKU Count  Status │
├────────────────────────────────────────────────────────────────────────────────────────┤
│      ┌──────┐  Summer Vibes Tee      Summer Vibes #1   T-Shirt F/B     48        Active │
│      │ 🖼️  │                                                                          │
│      └──────┘                                                                          │
├────────────────────────────────────────────────────────────────────────────────────────┤
│      ┌──────┐  Urban Street Hoodie   Street Art #3     Hoodie Full     24        Active │
│      │ 🖼️  │                                                                          │
│      └──────┘                                                                          │
├────────────────────────────────────────────────────────────────────────────────────────┤
│      ┌──────┐  Floral Cap            Floral Pattern    Cap Front       8         Draft  │
│      │ 🖼️  │                                                                          │
│      └──────┘                                                                          │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

### 3.3 具体改动点

| # | 改动 | 说明 |
|---|------|------|
| 1 | **新增 Preview 列** | 展示该商品绑定设计方案的正面效果图缩略图（60×80px） |
| 2 | **缩略图点击放大** | 点击弹出 Lightbox，展示该设计方案所有面位的效果图 |
| 3 | **无设计时占位** | 若商品尚未绑定设计方案或方案无预览图，显示灰色占位图 + "No preview" 文案 |

### 3.4 数据来源

| 展示内容 | 数据来源 |
|----------|----------|
| 效果图缩略图 | `pod_design_scheme_faces.preview_url` WHERE `scheme_id=? AND face='front'` |
| 所有面位效果图（放大查看） | `pod_design_scheme_faces.preview_url` WHERE `scheme_id=?` |

---

## O-4: Designed Products 创建第二步带出设计方案缩略图

### 4.1 当前问题

创建 Designed Product 的第二步（选择设计方案或底板），当卖家选择"使用现有设计"时，方案选择器只展示方案名称，卖家无法直观看到方案的设计效果。

### 4.2 优化方案

在第二步的方案/底板选择区域，带出设计方案的效果图缩略图，展示在产品 SKU 列表的右侧，帮助卖家确认所选方案的视觉效果。

**优化后 Wireframe（Step 2 - 使用现有设计）：**

```text
Step 2 / 3  选择设计方案
┌──────────────────────────────────────────────────────────────────────────────┐
│                                                                              │
│  Design: [Summer Vibes #1 ▼]  Base Template: T-Shirt F/B (auto)            │
│                                                                              │
│  ┌─ Design Preview ─────────────────────────────────────────────────┐       │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐        │       │
│  │  │  Front   │  │  Back    │  │  Left    │  │  Right   │        │       │
│  │  │  效果图   │  │  效果图   │  │  (空)    │  │  (空)    │        │       │
│  │  │          │  │          │  │          │  │          │        │       │
│  │  └──────────┘  └──────────┘  └──────────┘  └──────────┘        │       │
│  │                                                点击可放大查看    │       │
│  └──────────────────────────────────────────────────────────────────┘       │
│                                                                              │
│  该底板关联的 Blanks：                                                       │
│  ┌────┬─────────────┬──────────────────┬──────────┬──────────┐              │
│  │ ✓  │ Customer SKU│ Blank Name       │ Colors   │ Sizes    │              │
│  ├────┼─────────────┼──────────────────┼──────────┼──────────┤              │
│  │ ✓  │ TSHIRT-001  │ Classic Crew Tee │ 8 colors │ S~3XL    │              │
│  │ ✓  │ TSHIRT-002  │ Heavy Cotton Tee │ 6 colors │ M~2XL    │              │
│  │ □  │ TSHIRT-003  │ V-Neck Tee       │ 4 colors │ S~XL     │              │
│  └────┴─────────────┴──────────────────┴──────────┴──────────┘              │
│                                                                              │
│                                                    [Back]  [Next]           │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 4.3 具体改动点

| # | 改动 | 说明 |
|---|------|------|
| 1 | **方案下拉选中后展示设计预览** | 选择方案后，在下方展示该方案各面位的效果图缩略图（来自 `pod_design_scheme_faces.preview_url`） |
| 2 | **效果图缩略图可放大** | 点击缩略图弹出 Lightbox 查看高清效果图 |
| 3 | **未设计面位灰显** | 方案中未设计的面位用灰色占位图标示，并标注"(空)" |
| 4 | **设计预览区置于产品 SKU 列表上方** | 让卖家先确认设计效果，再勾选要生成商品的 Blanks |

### 4.4 数据来源

| 展示内容 | 数据来源 |
|----------|----------|
| 各面位效果图 | `pod_design_scheme_faces.preview_url` WHERE `scheme_id=?` |
| 方案名称 | `pod_design_schemes.scheme_name` |
| 底板名称 | `pod_base_templates.template_name` WHERE `id = scheme.base_template_id` |

---

## O-5: 订单列表增加 POD 标识字段与筛选

### 5.1 当前问题

订单列表中无法区分 POD 订单和普通订单。当前 POD 订单匹配后虽然在 `GT_Transaction` 中写入了 `pod_scheme_id`、`pod_print_status` 等字段，但列表页未展示，卖家无法快速筛选出 POD 订单进行关注和跟进。

### 5.2 优化方案

在订单列表中增加 POD 标识列和筛选条件。

**优化后 Wireframe（订单列表局部）：**

```text
┌───────────────────────────────────────────────────────────────────────────────────────┐
│  筛选区                                                                               │
│  Order#: [________]  Status: [All ▼]  POD: [All ▼]  Date: [________] ~ [________]   │
│                                            ├─ All                                     │
│                                            ├─ POD Only                                │
│                                            └─ Non-POD                                 │
├───────────────────────────────────────────────────────────────────────────────────────┤
│  Order#      Customer    SKU              POD     Ship Status   Date                  │
├───────────────────────────────────────────────────────────────────────────────────────┤
│  ORD-10001   John's..    TSHIRT-BLK-M    [POD]   Pending       4/14                  │
│  ORD-10002   Jane's..    MUG-WHT-01       —      Shipped       4/13                  │
│  ORD-10003   John's..    HOODIE-RED-L    [POD]   Processing    4/13                  │
│  ORD-10004   Mike's..    TSHIRT-WHT-S    [POD]   Pending       4/12                  │
│  ORD-10005   Lisa's..    BOOK-001         —      Shipped       4/12                  │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

### 5.3 具体改动点

| # | 改动 | 说明 |
|---|------|------|
| 1 | **新增 POD 标识列** | 当订单的 `pod_scheme_id IS NOT NULL` 时，显示 `[POD]` 标签（蓝色 badge） |
| 2 | **筛选器增加 POD 筛选** | 下拉选项：All / POD Only / Non-POD |

### 5.4 数据来源

| 展示内容 | 数据来源 |
|----------|----------|
| POD 标识 | `GT_Transaction.pod_scheme_id IS NOT NULL` |
| 筛选条件 | `WHERE pod_scheme_id IS NOT NULL`（POD Only）/ `WHERE pod_scheme_id IS NULL`（Non-POD） |

---

## O-6: 设计器增加抠图功能（一键清除背景）

### 6.1 需求说明

卖家上传的图片通常带有背景色（白色/彩色背景），在印刷场景下背景色会被一起印到衣物上，影响效果。需要提供一键清除背景的能力，让卖家快速获得透明背景的设计素材。

> **历史背景**：PRD V5.5 曾规划 AI 抠图功能（基于 rembg），在 V7.0 简化版中被移除。本次重新引入，但采用更轻量的实现方案。

### 6.2 功能设计

#### 入口位置

在设计器工具栏或选中图片后的属性面板中增加"Remove Background"按钮。

**设计器工具栏新增：**

```text
左侧工具栏：
┌──────────────┐
│ [上传图片]    │
│ [添加文字]    │
│ [Remove BG]  │  ← 新增：选中图片后可用
│ [撤销] [重做] │
└──────────────┘
```

**或在属性面板中：**

```text
右侧属性面板（选中图片时）：
┌─ 选中对象属性 ───────────────┐
│ X: 50%   Y: 32%              │
│ W: 28%   H: 16%              │
│ Rotate: 0°  Opacity: 100%    │
│                               │
│ [Remove Background]  ← 新增  │
│ [Replace Image]               │
└───────────────────────────────┘
```

#### 交互流程

```
1. 卖家选中画布上的图片元素
2. 点击 "Remove Background"
3. 按钮进入 loading 状态，显示 "Removing background..."
4. 后端调用抠图服务处理图片
5. 处理完成后，画布上的图片自动替换为去背景版本
6. 卖家可通过 [撤销] 恢复原图
```

#### 业务规则

| 规则 | 说明 |
|------|------|
| 适用元素 | 仅当选中的元素为图片类型时，按钮可用；选中文字或无选中时，按钮置灰 |
| 处理时间 | 预期 3~10 秒，依图片尺寸而定 |
| 可撤销 | 抠图操作纳入撤销/重做栈，卖家可随时恢复原图 |
| 原图保留 | 后端保留原图 URL，撤销时可恢复；抠图结果存为新文件 |
| DPI 不变 | 抠图操作不改变图片像素尺寸，DPI 状态保持不变 |
| 重复操作 | 允许对已抠图的图片再次执行（幂等，效果不变或微调优化） |

### 6.3 技术方案

| 方案 | 说明 | 推荐 |
|------|------|------|
| **rembg（Python 开源）** | 基于 U2-Net 模型，本地部署，免费，效果适中 | MVP 推荐 |
| remove.bg API | 商业 API，效果好，按量收费（$0.20/张起） | 量大后可考虑 |
| Segment Anything (SAM) | Meta 开源模型，效果最好，部署成本高 | 后续升级 |

**MVP 推荐方案：rembg**

```
前端                          后端
──────                       ──────
点击 Remove Background
    │
    ↓
POST /api/pod/remove-bg      接收图片 URL
    body: { image_url }           │
    │                             ↓
    │                        rembg 处理（Python Worker）
    │                             │
    │                             ↓
    │                        上传结果到 S3
    │                             │
    ↓                             ↓
接收新图片 URL               返回 { new_image_url }
替换 Canvas 元素
```

#### API 定义

```
POST /api/pod/remove-bg
Request:
  { "image_url": "https://s3.../original.png" }

Response (success):
  {
    "status": "success",
    "original_url": "https://s3.../original.png",
    "result_url": "https://s3.../removed-bg.png"
  }

Response (fail):
  {
    "status": "failed",
    "message": "Image processing failed, please try again"
  }
```

### 6.4 功能需求

| US | 功能 | 验收标准 |
|---|---|---|
| US-601 | 一键去背景 | Given 卖家选中图片元素 When 点击 Remove Background Then 图片背景被清除，替换为透明背景版本 |
| US-602 | 处理中状态 | Given 卖家点击去背景 When 后端处理中 Then 按钮显示 loading 状态，画布上图片显示半透明遮罩 |
| US-603 | 可撤销 | Given 卖家完成去背景 When 点击撤销 Then 图片恢复为原始带背景版本 |
| US-604 | 错误处理 | Given 后端处理失败 When 返回错误 Then 前端 toast 提示"Background removal failed, please try again"，图片保持原样 |

---

## O-7: 底板管理与 POD 产品管理架构调整

### 7.1 调整背景

当前 PRD 将底板管理和 POD 产品管理均放在 OMS 卖家端，卖家需要自行创建产品、管理底板、关联底板。实际业务中：

- **底板**涉及印刷区域、印刷坐标等工艺参数，应由 ShipSage 作为工厂端统一维护
- **ShipSage 标准底衫**（company_id=2）由 ShipSage 提供，卖家直接选用即可
- 卖家不应承担底板维护的复杂度，只需关注设计和出商品

### 7.2 角色分工调整

| 对象 | 原设计（卖家端） | 调整后 |
|------|------------------|--------|
| **底板（Base Template）** | 卖家可创建/编辑/归档 | **全部移至 Admin 后台**，卖家端只读 |
| **产品-底板关联** | 卖家在 POD 产品页面批量关联 | **Admin 预关联**，卖家无感知 |
| **ShipSage 标准品** | 卖家可查看并选用 | 不变，Admin 维护 |
| **客户自有底衫** | 卖家在 POD 产品页面创建 | **方案 A**：卖家可在轻量页面自助录入；底板关联由 Admin 完成 |

### 7.3 方案 A：ShipSage 标准品模式（MVP 核心）

所有底衫和底板由 ShipSage Admin 统一维护和预关联，卖家只需选用：

```
Admin 后台                              卖家端
──────────                             ──────
创建 Blank (company_id=2)
创建 Base Template
Blank ↔ Template 关联
         ──────→                       设计方案中心：
                                         新建 Design → 选底板
                                         （底板已预关联好 Blanks）
                                         设计 → 保存
                                       Designed Products：
                                         创建商品 → 系统自动带出
                                         Blanks → 生成 SKU
```

**卖家端菜单简化为：**

```
POD
├── Design            (设计方案中心)
└── Designed Products (POD 商品)
```

### 7.4 方案 C：客户自有底衫模式（扩展能力）

客户有自己采购的底衫需要录入系统时，保留一个**轻量版 Blanks 页面**：

```
卖家端                          Admin 后台
──────                          ──────────
Blanks 页面                     
（轻量版，只录入基础信息）        
  创建 Blank ──→ 状态：待配置    运营看到"待配置"的客户 Blank
  （SKU/名称/颜色/尺码）             ↓
                                 为客户 Blank 关联底板
                                 配置印刷区域参数
                                     ↓
  状态变更：已就绪 ←──           标记为"已就绪"
  可用于创建 Designed Product
```

**卖家端菜单：**

```
POD
├── Blanks            (轻量版：客户自有底衫录入)
├── Design            (设计方案中心)
└── Designed Products (POD 商品)
```

#### 方案 C 的 Blanks 页面设计

**与原 T1 的区别：**

| 能力 | 原 T1（完整版） | 方案 C（轻量版） |
|------|-----------------|------------------|
| 创建 Blank | ✅ | ✅ 保留 |
| 批量导入 | ✅ | ✅ 保留 |
| 编辑基础信息 | ✅ | ✅ 保留 |
| 关联底板 | ✅ 卖家操作 | ❌ **移除**（Admin 操作） |
| 查看关联底板 | ✅ | ✅ 只读查看 |
| 打印条码 | ✅ | ✅ 保留 |
| 底板状态 | 不涉及 | ✅ **新增**：展示底板配置状态 |

**Blanks 列表页 Wireframe（轻量版）：**

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│  POD / Blanks                                                   [Create]    │
├──────────────────────────────────────────────────────────────────────────────┤
│ [Search SKU / name]        Source: [All ▼]   Config Status: [All ▼]        │
│                             ├─ All            ├─ All                         │
│                             ├─ ShipSage       ├─ Ready（已关联底板）          │
│                             └─ My Blanks      └─ Pending（待配置底板）        │
├──────────────────────────────────────────────────────────────────────────────┤
│ Preview  Customer SKU   Name              Colors  Sizes   Template    Config │
│                                                           Status      Status │
├──────────────────────────────────────────────────────────────────────────────┤
│  🖼️    SS-TSHIRT-001  Classic Crew Tee   8       S~3XL   T-Shirt F/B  ● Ready  │
│  🖼️    SS-TSHIRT-002  Heavy Cotton Tee   6       M~2XL   T-Shirt F/B  ● Ready  │
│  🖼️    MY-HOODIE-001  Custom Hoodie      3       M~XL    —            ○ Pending │
│  🖼️    MY-CAP-001     Brand Cap          2       M/L     —            ○ Pending │
└──────────────────────────────────────────────────────────────────────────────┘

Source 区分：
  · ShipSage — company_id=2 的标准品，只读
  · My Blanks — 客户自己录入的底衫，可编辑基础信息

Config Status 区分：
  · Ready — 已被 Admin 关联底板，可用于创建 Designed Product
  · Pending — 尚未关联底板，不可用于创建 Designed Product
```

#### 关键交互规则

| 规则 | 说明 |
|------|------|
| ShipSage 标准品只读 | `company_id=2` 的 Blanks 仅展示，不可编辑/删除 |
| 客户 Blanks 可编辑 | 客户自己创建的 Blanks 可修改基础信息（SKU、名称、颜色、尺码） |
| 底板关联只读 | Template 列只展示已关联底板名称，不提供关联操作入口 |
| Pending 状态限制 | Config Status 为 Pending 的 Blank 不可出现在创建 Designed Product 的候选列表中 |
| 自动通知 | 客户创建 Blank 后，系统通知 Admin 运营："新客户 Blank 待配置底板" |

### 7.5 Admin 后台新增页面

| 页面 | 功能 | 说明 |
|------|------|------|
| **Blanks 管理** | CRUD 底衫主数据 | 维护 ShipSage 标准品（company_id=2）；查看/管理所有客户的 Blanks |
| **Base Templates 管理** | CRUD 底板 | 创建/编辑底板、配置印刷区域、上传 Mockup 底图、设置面位 |
| **Blank-Template 关联** | 关联管理 | 在 Blank 详情中关联底板，或在底板详情中关联 Blanks |
| **待配置客户 Blanks** | 工作队列 | 展示所有 Config Status = Pending 的客户 Blanks，运营逐一配置底板 |

### 7.6 数据模型变更

#### pod_base_templates 表调整

```diff
pod_base_templates:
-  company_id    BIGINT    -- 所属卖家公司（删除，底板不再归属某个客户）
+  visibility    ENUM('public','assigned')  -- 公开 / 指定客户可见
```

#### 新增 pod_base_template_visibility 表

仅 `visibility = 'assigned'` 的底板需要此表：

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | 主键 |
| `base_template_id` | BIGINT FK | 关联底板 |
| `company_id` | BIGINT | 可见的客户公司 ID |
| `created_at` | DATETIME | 创建时间 |

> 大部分底板为 `public`，所有 POD 客户可见。特殊品类底板（如客户定制的帽子底板）可设为 `assigned`，仅指定客户可见。

#### pod_catalog_base_template_rel 表调整

表结构不变，但写入方从卖家变为 Admin：

```
原逻辑：卖家在 OMS 端勾选产品 → 选底板 → 写入关联
新逻辑：Admin 在后台管理页面为 Blank 关联底板 → 写入关联
```

#### 新增 Config Status 判断逻辑

```sql
-- Blank 的 Config Status 判断
SELECT 
  c.id,
  c.customer_sku,
  CASE 
    WHEN EXISTS (
      SELECT 1 FROM pod_catalog_base_template_rel r 
      WHERE r.catalog_id = c.id
    ) THEN 'ready'
    ELSE 'pending'
  END AS config_status
FROM GT_Catalog c
WHERE c.product_type = 'POD_BLANK'
```

### 7.7 卖家端设计方案中心的底板选择调整

底板选择器需要适配新的架构：

| 调整 | 说明 |
|------|------|
| 底板来源 | 不再展示"自有底板 / 系统底板"分组，统一展示该客户可见的所有底板 |
| 可见性规则 | `visibility = 'public'` OR (`visibility = 'assigned'` AND `company_id = 当前客户`) |
| Linked Blanks | 展示该底板下对当前客户可见的 Blanks（`company_id IN (当前客户, 2)` AND `config_status = 'ready'`） |

### 7.8 实施建议

| 阶段 | 内容 | 说明 |
|------|------|------|
| **Phase 1** | Admin 底板管理 + Admin Blanks 管理 + 预关联 | 先在 Admin 侧完成底板和产品的统一维护能力 |
| **Phase 1** | 卖家端去掉底板管理入口 | 卖家端的底板管理菜单隐藏或改为只读 |
| **Phase 2** | 卖家端轻量版 Blanks 页面 | 支持客户自有底衫录入 + Admin 配置底板的工作流 |
| **Phase 2** | Admin 待配置工作队列 | 客户提交 Blank 后 Admin 运营及时响应 |

---

## 汇总：卖家端菜单最终结构

### MVP（仅方案 A）

```
POD
├── Design              设计方案中心（新建/编辑/预览下载）
└── Designed Products   POD 商品管理（创建/列表/详情）
```

### 扩展后（方案 A + C）

```
POD
├── Blanks              轻量版底衫查看（ShipSage 标准品只读 + 客户自有录入）
├── Design              设计方案中心
└── Designed Products   POD 商品管理
```

---

## 附录：优化项与原 PRD 对照

| 优化项 | 涉及原 PRD 章节 | 变更性质 |
|--------|-----------------|----------|
| O-1 英文名称 | 全局 | 术语重命名 |
| O-2 底板缩略图 | T3 §3.3 新建设计方案 | 体验增强 |
| O-3 商品列表缩略图 | T4 §4.1 商品列表页 | 体验增强 |
| O-4 创建商品设计预览 | T4 §4.2 创建向导 Step 2 | 体验增强 |
| O-5 订单 POD 标识 | T8 §8.3 GT_Transaction | 功能新增 |
| O-6 抠图功能 | T3 §3.4 设计器工具栏 | 功能恢复（V5.5→V7.0 移除→重新引入） |
| O-7 架构调整 | T1/T2 整体 | 架构重构 |
