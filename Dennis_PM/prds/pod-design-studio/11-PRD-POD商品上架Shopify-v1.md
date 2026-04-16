# PRD: POD 商品上架到 Shopify（第一版）

> | Field | Value |
> |---|---|
> | **Status** | Draft |
> | **Owner** | Dennis |
> | **Version** | v1.1 |
> | **Created** | 2026-04-16 |
> | **Updated** | 2026-04-16 |
> | **关联文档** | `6-PRD-20260402-v6-ShipSage-卖家设计器-简化版.md`（主 PRD）、`codex-POD-商品上架功能设计方案.md`（总体方案）、`Shopify-Integration-Guide.md`（Shopify 对接指南） |

> **v1.1 变更说明**：修正核心数据模型——`pod_goods` 表中每条记录对应一个具体的颜色×尺码组合（即最小销售单元），不存在 `pod_good_items` 子表。上架到 Shopify 时需将共享同一 `scheme_id` + `base_template_id` 的多条 `pod_good` 聚合为 1 个 Shopify Product。

---

## 一、背景与目标

### 1.1 背景

当前主 PRD 的商品上架链路是：卖家在 ShipSage 生成效果图 → 下载 → 手动到 Shopify 创建 Listing。这一流程可行但效率低下，尤其当卖家管理多个 POD 商品、多颜色/多尺码变体时，手动操作耗时且容易出错。

Shopify 是六个目标平台中 API 最成熟、字段模型最稳定的平台，且现有代码库已具备完整的 Shopify 集成基础设施（OAuth 鉴权、Token 刷新、SDK 配置），适合作为商品上架功能的第一个对接平台。

### 1.2 目标

1. **实现从 ShipSage POD 商品一键上架到 Shopify** — 卖家在 ShipSage 完成 POD 商品创建后，无需离开系统即可将商品上架到 Shopify 店铺
2. **自动聚合变体** — 将同一设计方案+同一底板下的多个 POD 商品自动聚合为 1 个 Shopify Product 的多个 Variants
3. **自动上传效果图** — 将 POD 设计方案生成的效果图自动上传为 Shopify Product Images
4. **支持草稿模式** — 默认以 `draft` 状态创建，卖家确认后在 Shopify 后台正式上架

### 1.3 核心映射关系

#### ShipSage POD 数据模型

在 ShipSage 中，**每个颜色×尺码组合就是一条独立的 `pod_good` 记录**，拥有独立的 `catalog_id` 和销售 SKU 编码。不存在 `pod_good_items` 子表。

```text
pod_good #1: Summer Vibes Tee - Black - S   (SKU: POD-TS-BLK-S, scheme_id=10, base_template_id=5)
pod_good #2: Summer Vibes Tee - Black - M   (SKU: POD-TS-BLK-M, scheme_id=10, base_template_id=5)
pod_good #3: Summer Vibes Tee - White - S   (SKU: POD-TS-WHT-S, scheme_id=10, base_template_id=5)
pod_good #4: Summer Vibes Tee - White - M   (SKU: POD-TS-WHT-M, scheme_id=10, base_template_id=5)
```

#### 聚合规则

上架到 Shopify 时，**相同 `scheme_id` + 相同 `base_template_id` 的所有 `pod_good`** 聚合为 **1 个 Shopify Product**：

```text
ShipSage                                         Shopify
─────────                                        ───────
N 个 pod_good                                →   1 个 Product
  (共享同一 scheme_id + base_template_id)

  聚合逻辑：
  good_name 取共同前缀或卖家在上架时自定义   →     product.title
  所有 pod_good 的 color_label 去重           →     Option "Color" (Black, White)
  所有 pod_good 的 size_code 去重             →     Option "Size" (S, M)

  每个 pod_good                               →   1 个 Variant
    customer_sku                              →     variant.sku
    color_label                               →     variant.option1
    size_code                                 →     variant.option2
    (卖家输入)                                →     variant.price
```

**示例**：4 个 `pod_good`（同 scheme_id=10, 同 base_template_id=5）

→ 聚合为 **1 个 Shopify Product** "Summer Vibes Tee"，包含 **4 个 Variants**

→ 消费者在 1 个商品页面内选颜色、选尺码、加入购物车

> **为什么不每个 pod_good 单独上架？**
> - Shopify 的标准购物体验是"一个商品页选变体"，拆成多个 Product 消费者无法在同一页面选色选码
> - 拆开后 SEO 权重分散，不利于搜索排名
> - 库存管理复杂度成倍增加
> - 与 Shopify 卖家的操作习惯不符

### 1.4 不做什么

- 不做其他平台（Amazon / TikTok / Temu / SHEIN / Etsy）的上架功能
- 不做 Shopify → ShipSage 的反向同步（订单同步沿用现有链路）
- 不做商品上架后的库存实时同步（一期手动管理）
- 不做 Shopify 类目规则动态拉取（Shopify 无强制类目体系）
- 不做独立的渠道连接管理页面（复用现有 Shopify 店铺授权）

---

## 二、现有技术基础

### 2.1 已有 Shopify 集成能力

| 能力 | 状态 | 关键文件 |
|------|------|----------|
| OAuth 鉴权 | ✅ 已实现 | `Integration/Shopify/Repositories/AuthRepository.php` |
| Token 自动刷新 | ✅ 已实现 | `Foundation/Core/Traits/ClientAwareTrait.php` L211-249 |
| SDK 配置 | ✅ 已实现 | `phpclassic/php-shopify ^1.2.9`，API 版本 `2025-01` |
| 商品查询 | ✅ 已实现 | `ProductRepository::indexByDefault()` — `GET /products.json` |
| 价格更新 | ✅ 已实现 | `ProductRepository::updateByPrice()` — `PUT /variants/{id}.json` |
| GraphQL 支持 | ✅ 已实现 | `$shopify->GraphQL->post()` |
| **商品创建** | ❌ 未实现 | 需新增 |
| **图片上传** | ❌ 未实现 | 需新增 |

### 2.2 已有 POD 数据模型

| 数据表 | 作用 | 关键字段 |
|--------|------|----------|
| `pod_goods` | POD 商品（每条 = 1 个颜色×尺码） | `id`, `company_id`, `catalog_id`, `good_name`, `base_template_id`, `scheme_id`, `color_label`, `size_code`, `status` |
| `GT_Catalog` | 产品主数据 | `catalog_id`, `customer_sku`, `product_name`, `category_id`, `weight`, 尺寸, 图片, 申报价值 |
| `pod_catalog_attrs` | POD 产品扩展属性 | `catalog_id`, 颜色/尺码属性 |
| `pod_design_schemes` | 设计方案 | `id`, `company_id`, `base_template_id`, `scheme_name`, `status` |
| `pod_base_template_mockups` | Mockup 底图 | `base_template_id`, `face_code`, `color_code`, `mockup_image_url` |

---

## 三、Shopify API 接口对接方案

### 3.1 API 选型

Shopify 自 2024-10 起将 REST Admin API 标记为 Legacy，推荐使用 GraphQL Admin API。但当前代码库的 Shopify SDK（`phpclassic/php-shopify`）主要封装了 REST API，且 REST API 在 `2025-01` 版本仍可正常使用。

**一期方案：使用 REST API**，原因：
- 现有 SDK 已成熟封装，开发成本低
- REST API 的 Product Create 在 2025-01 仍完全可用
- 仅 Product Image 和 Product Variant 的 REST 操作在最新版标记为 deprecated，但通过创建 Product 时内联传入 `images` 和 `variants` 数组可绕过
- 后续版本可迁移至 GraphQL（现有 `$shopify->GraphQL->post()` 基础设施已就绪）

### 3.2 对接接口清单

#### 接口 1：创建商品（含变体和图片）

| 项目 | 说明 |
|------|------|
| **Endpoint** | `POST /admin/api/2025-01/products.json` |
| **SDK 调用** | `$shopify->Product()->post($productData)` |
| **权限要求** | `write_products` scope |
| **用途** | 一次性创建 Product + Variants + Images |

**请求体结构：**

```json
{
  "product": {
    "title": "Summer Vibes Heavy Cotton Tee",
    "body_html": "<p>Soft POD tee with custom front print...</p>",
    "vendor": "ShipSage POD",
    "product_type": "T-Shirts",
    "status": "draft",
    "tags": "POD, Custom Print, ShipSage",
    "options": [
      { "name": "Color", "values": ["Black", "White"] },
      { "name": "Size", "values": ["S", "M"] }
    ],
    "variants": [
      {
        "option1": "Black",
        "option2": "S",
        "price": "19.99",
        "compare_at_price": "24.99",
        "sku": "POD-TS-BLK-S",
        "barcode": "",
        "weight": 200,
        "weight_unit": "g",
        "inventory_management": "shopify",
        "inventory_policy": "deny"
      },
      {
        "option1": "Black",
        "option2": "M",
        "price": "19.99",
        "sku": "POD-TS-BLK-M"
      },
      {
        "option1": "White",
        "option2": "S",
        "price": "19.99",
        "sku": "POD-TS-WHT-S"
      },
      {
        "option1": "White",
        "option2": "M",
        "price": "19.99",
        "sku": "POD-TS-WHT-M"
      }
    ],
    "images": [
      {
        "src": "https://cdn.shipsage.com/pod/effects/front-black.png",
        "position": 1,
        "alt": "Summer Vibes Tee - Black Front"
      },
      {
        "src": "https://cdn.shipsage.com/pod/effects/back-black.png",
        "position": 2,
        "alt": "Summer Vibes Tee - Black Back"
      }
    ]
  }
}
```

**Shopify Product 字段与 ShipSage 映射：**

| Shopify 字段 | 类型 | 必填 | ShipSage 数据来源 | 说明 |
|---|---|---|---|---|
| `title` | String | **是** | 卖家在上架时输入（默认取设计方案名称） | 商品标题 |
| `body_html` | String | 否 | 卖家在上架页输入 | 商品 HTML 描述 |
| `vendor` | String | 否 | 默认公司名 或 卖家输入 | 供应商/品牌名 |
| `product_type` | String | 否 | 底板品类映射 | 商品分类 |
| `status` | String | 否 | 默认 `draft` | `draft` / `active` / `archived` |
| `tags` | String | 否 | 卖家输入 + 自动标签 `POD,ShipSage` | 逗号分隔标签 |
| `options` | Array | 否 | 从聚合组内所有 `pod_good` 的 `color_label` + `size_code` 去重提取 | 最多 3 个 option |
| `variants` | Array | 否 | 每个 `pod_good` 对应 1 个 variant | 商品变体数组 |
| `images` | Array | 否 | 设计方案效果图 | 商品图片数组 |

**Variant 字段映射（每个 `pod_good` → 1 个 Variant）：**

| Shopify Variant 字段 | 类型 | ShipSage 数据来源 | 说明 |
|---|---|---|---|
| `option1` | String | `pod_good.color_label` | 颜色值 |
| `option2` | String | `pod_good.size_code` | 尺码值 |
| `price` | String | 卖家在上架页输入 | 售价 |
| `compare_at_price` | String | 卖家在上架页输入（可选） | 划线价 |
| `sku` | String | `GT_Catalog.customer_sku`（通过 `pod_good.catalog_id` 关联） | 销售 SKU |
| `barcode` | String | `GT_Catalog.barcode`（如有） | UPC/EAN |
| `weight` | Number | `GT_Catalog.weight` | 重量 |
| `weight_unit` | String | 默认 `g` | 重量单位 |
| `inventory_management` | String | 固定 `shopify` | 库存管理方式 |
| `inventory_policy` | String | 固定 `deny` | 库存不足时拒绝 |
| `taxable` | Boolean | 默认 `true` | 是否含税 |

**Image 字段映射：**

| Shopify Image 字段 | 类型 | ShipSage 数据来源 | 说明 |
|---|---|---|---|
| `src` | String | 效果图 CDN URL（从 `pod_base_template_mockups` 合成的效果图） | 图片 URL（Shopify 会自动抓取并存储） |
| `position` | Integer | 按排序规则自动分配 | 图片顺序，1 = 主图 |
| `alt` | String | `{title} - {color} {face}` 自动生成 | 图片 ALT 文本 |
| `variant_ids` | Array | 创建后回写关联 | 关联变体（需二次调用） |

> **图片上传方式**：一期使用 URL 方式（`src` 字段传入 CDN URL），Shopify 会自动下载图片到自己的 CDN。要求图片 URL 必须公网可访问。
>
> 如果图片在私有存储，备选方案为 Base64 编码上传（`attachment` 字段），但会显著增大请求体。

**返回值结构（关键字段）：**

```json
{
  "product": {
    "id": 788032119674292922,
    "title": "Summer Vibes Heavy Cotton Tee",
    "handle": "summer-vibes-heavy-cotton-tee",
    "status": "draft",
    "variants": [
      {
        "id": 39072856,
        "product_id": 788032119674292922,
        "sku": "POD-TS-BLK-S",
        "price": "19.99",
        "inventory_item_id": 457924702
      },
      {
        "id": 39072857,
        "sku": "POD-TS-BLK-M",
        "price": "19.99"
      }
    ],
    "images": [
      {
        "id": 850703190,
        "product_id": 788032119674292922,
        "position": 1,
        "src": "https://cdn.shopify.com/..."
      }
    ]
  }
}
```

#### 接口 2：更新商品

| 项目 | 说明 |
|------|------|
| **Endpoint** | `PUT /admin/api/2025-01/products/{product_id}.json` |
| **SDK 调用** | `$shopify->Product($productId)->put($productData)` |
| **用途** | 修改已上架商品的标题、描述、标签、状态等 |

**典型场景**：卖家修改商品描述后重新同步，或将 `draft` 状态改为 `active` 正式上架。

#### 接口 3：变体图片关联（可选，用于变体级别图片）

| 项目 | 说明 |
|------|------|
| **Endpoint** | `PUT /admin/api/2025-01/variants/{variant_id}.json` |
| **SDK 调用** | `$shopify->ProductVariant($variantId)->put(['variant' => ['image_id' => $imageId]])` |
| **用途** | 将特定图片关联到特定变体（如黑色 T 恤图片只关联黑色变体） |

#### 接口 4：查询商品状态

| 项目 | 说明 |
|------|------|
| **Endpoint** | `GET /admin/api/2025-01/products/{product_id}.json` |
| **SDK 调用** | `$shopify->Product($productId)->get()` |
| **用途** | 上架后查询商品在 Shopify 上的最新状态 |

### 3.3 API 调用限制

| 限制项 | 值 | 影响 |
|--------|-----|------|
| REST API 调用频率 | 每秒 2 次（Leaky Bucket，桶容量 40） | 批量创建时需限速 |
| 每个商品最大 Variant 数 | 100 个 | 聚合组内 pod_good 数量需 ≤100 |
| 每个商品最大 Option 数 | 3 个 | Color + Size 占 2 个，剩余 1 个可选 |
| 每个商品最大 Image 数 | 250 个 | 远超 POD 需求 |
| 单张图片最大尺寸 | 5000×5000 px, ≤20MB | POD 效果图需在此范围内 |
| 图片格式 | PNG, JPG, GIF | 效果图建议输出 PNG |
| Tags 限制 | 最多 250 个，每个 ≤255 字符 | 足够使用 |
| 商品 `title` | 必填 | 唯一必填字段 |

### 3.4 Shopify 鉴权说明

当前系统已实现完整的 Shopify 鉴权机制（复用现有 Integration 模块）：

| 项目 | 说明 |
|------|------|
| 鉴权方式 | OAuth 2.0 Client Credentials |
| 凭证存储 | `APP/CommonKey` 表，AES 加密 |
| 凭证结构 | `client_id` + `access_token` + `store_url` + `secret` + `access_token_expire` |
| Token 刷新 | 过期前 10 分钟自动刷新，有效期约 22 小时 |
| API 版本 | `2025-01` |
| 权限 Scope | 需要 `write_products`（现有配置已包含） |

---

## 四、功能设计

### 4.1 核心概念：聚合组

系统引入「聚合组」的概念来处理 ShipSage → Shopify 的映射：

> **聚合组** = 共享同一 `scheme_id` + 同一 `base_template_id` 的所有 `pod_good` 记录

1 个聚合组 → 1 个 Shopify Product

系统在上架时自动计算聚合组，卖家不需要手动分组。

### 4.2 功能入口

**入口 1：从 POD 商品管理页面发起**

在现有 `POD 商品管理` 页面（T4），卖家勾选一个或多个 POD 商品 → 点击 **「发起上架」**。

页面默认不预选任何商品；只有卖家主动勾选后，选择操作区才显示，主操作按钮进入可用状态。

POD 商品列表页筛选建议为：
- 关键词
- 设计方案
- 底板模板
- 上架状态（`未上架` / `已上架`）

> 注：该页面中的“上架状态”指商品是否已形成平台上架记录，不使用 `启用` / `草稿` 等 POD 原始状态作为页面主筛选语义。

系统自动识别所选商品属于哪些聚合组：
- 如果所选商品全部属于同一聚合组 → 直接进入上架编辑器
- 如果所选商品跨越多个聚合组 → 展示聚合组拆分预览，卖家确认后批量提交

**入口 2：从 Shopify 上架记录页面发起**

在 `POD / 上架 / Shopify 上架记录` 页面点击 **「发起上架」**，选择设计方案 + 底板，系统自动带出该聚合组下所有 `pod_good`。

### 4.3 上架流程

#### 流程 A：单组上架（常用）

```text
POD 商品列表勾选同组商品（或从上架记录页面选择方案+底板）
  → Step 1: 上架范围与店铺
  → Step 2: 编辑商品信息（标题/描述/标签）
  → Step 3: 变体与图片
  → Step 4: 提交确认
  → 系统聚合为 1 个 Shopify Product 请求
  → 调用 Shopify API
  → 回写结果
```

补充说明：
- Step 1 不仅展示卖家勾选的商品，还会自动补全同一 `scheme_id + base_template_id` 下的全部 `pod_good`
- 卖家可在 Step 1 取消某些商品行，不纳入本次上架
- Step 3 中的变体表和图片关联范围，应实时基于 Step 1 最终纳入的商品行联动
- 图片采用“商品级图片编排 + 按颜色自动关联到对应变体”的方式，不要求按尺码逐个确认图片

#### 流程 B：多组批量上架

```text
POD 商品列表勾选跨组商品
  → 系统按 scheme_id + base_template_id 自动分组
  → 展示分组预览（N 个聚合组 → N 个 Shopify Product）
  → Step 1: 选择 Shopify 店铺（统一配置）
  → Step 2: 统一设置公共字段（vendor / tags / 定价策略）
  → Step 3: 每组商品标题确认（默认 = 设计方案名称，可逐个修改）
  → Step 4: 图片规则（统一：自动取设计方案效果图，并按颜色自动关联）
  → Step 5: 预览全部 & 批量提交
  → 系统逐组调用 Shopify API（队列异步处理）
  → 回写结果
```

### 4.4 页面设计

#### 页面一：Shopify 上架记录列表页

```text
┌──────────────────────────────────────────────────────────────────────────────────┐
│ POD / 上架 / Shopify 上架记录                                     [发起上架]     │
├──────────────────────────────────────────────────────────────────────────────────┤
│ 平台 [全部 ▼] 店铺 [全部 ▼] 上架状态 [全部 ▼] 平台商品状态 [全部 ▼]             │
│ 关键词 [商品标题 / 平台商品 ID                              ] [搜索]            │
├──────────────────────────────────────────────────────────────────────────────────┤
│ 商品标题  设计方案  平台  店铺  平台商品 ID  变体数                               │
│ 上架状态  平台商品状态  最近同步  操作                                           │
├──────────────────────────────────────────────────────────────────────────────────┤
│ Summer Vibes Tee  Summer Vibes  Shopify  My Tee Store  #78803211  12            │
│ 成功               草稿            2026-04-16 09:15:21   [查看] [同步]          │
│ Floral Print Cap  Floral Series Shopify  My Tee Store  #78803456  3             │
│ 成功               已上架          2026-04-15 20:06:02   [查看] [同步]          │
│ Urban Hoodie      Urban Street  Shopify  -             -          8             │
│ 待上架             -               等待上架            [查看] [取消]            │
│ Coastal Hoodie    Coastal Line   Shopify  West Coast Goods #78804192  8        │
│ 失败               -               2026-04-16 07:42:31 [查看] [重试]           │
├──────────────────────────────────────────────────────────────────────────────────┤
│                                 < 1 2 3 >                                      │
└──────────────────────────────────────────────────────────────────────────────────┘
```

**列表字段：**

| 字段 | 说明 |
|------|------|
| 商品标题 | 上架到 Shopify 的商品标题 |
| 设计方案 | 设计方案名称（聚合组标识） |
| 平台 | 上架平台，当前一期固定为 Shopify，后续可扩展 |
| 店铺 | Shopify 店铺名称 |
| 平台商品 ID | 平台返回的商品 ID |
| 变体数 | 变体数量（= 聚合组内 pod_good 数） |
| 上架状态 | 系统侧上架任务状态：`待上架` / `上架中` / `失败` / `成功` |
| 平台商品状态 | Shopify 平台商品状态：`草稿` / `已上架` / `已归档` |
| 操作 | 按状态动态显示，常见为 `查看` / `同步` / `重试` / `取消` / `在 Shopify 中查看` |

说明：
- `Platform Product ID` 允许在 `上架状态 = 失败` 时仍有值。该场景表示 Shopify 已成功创建商品并返回 `product_id`，但后续步骤失败，例如图片处理失败、变体映射回写失败或本地状态同步失败。
- 若失败发生在 Shopify 商品创建之前，则 `Platform Product ID` 应为空。
- `查看` 进入上架详情视图，默认展示提交确认结构，并附带当前记录的状态、平台商品状态、平台商品 ID、最近同步时间、异常阶段、错误说明及可执行动作。
- `待上架` 且尚未形成平台商品 ID 的记录，允许执行 `取消`；`取消` 仅取消本地上架记录，不调用 Shopify 删除商品。
- `失败` 记录若已形成平台商品 ID，则不允许直接 `取消`，应优先 `重试` 或先核对平台侧结果；若失败发生在平台商品创建之前，可允许直接 `取消` 本地记录。
- 记录进入 `上架中` 后，操作区不再展示 `取消` 或 `重试`，而应展示处理中状态提示。

筛选项：
- 平台
- 店铺
- 上架状态
- 平台商品状态
- 关键词

**上架详情页（由“查看”进入）**

页面应基于提交确认页结构展示，但顶部增加记录状态区，至少包含：
- 上架状态
- 平台商品状态
- 平台商品 ID
- 最近同步时间
- 异常阶段
- 错误说明
- 可执行动作（继续完善 / 重试上架 / 取消）

动作规则：
- 成功：仅查看结果，支持同步平台状态
- 待上架：可继续完善配置；若未形成平台商品 ID，可直接取消
- 失败：展示异常阶段和错误说明；若已形成平台商品 ID，仅支持重试，不支持直接取消
- 上架中：展示处理中提示，不提供取消

#### 页面二：商品上架编辑器（单组）

**Step 1: 上架范围与店铺**

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| Platform | Dropdown | 是 | 当前固定为 `Shopify`，为后续多平台扩展预留 |
| Shopify Store | Dropdown | 是 | 从已授权的 Shopify 店铺中选择 |

范围确认表格（可编辑）：
- 系统自动带出当前聚合组下全部 `pod_good`
- 表格字段：商品名称 / 设计方案 / 底板模板 / 颜色 / 尺码 / SKU / 来源 / 上架状态
- 来源需标识为：
  - 卖家已勾选
  - 系统自动带出
- 每行支持勾选/取消，决定是否纳入本次上架

页面说明：
- 卖家在 POD 商品页只勾选了部分同组商品时，Step 1 仍会自动补全同组其他商品
- 卖家可在此步取消不参与本次上架的商品行

校验：店铺授权状态必须为 `connected`，scope 包含 `write_products`。

**Step 2: 编辑商品信息**

| 字段 | 类型 | 必填 | 默认值 | 映射到 Shopify |
|------|------|------|--------|----------------|
| Title | Text | 是 | `pod_design_schemes.scheme_name` | `product.title` |
| Description | Rich Text | 否 | 空 | `product.body_html` |
| Vendor | Text | 否 | 公司名称 | `product.vendor` |
| Product Type | Text | 否 | 底板品类名称 | `product.product_type` |
| Tags | Tag Input | 否 | `POD, ShipSage` | `product.tags` |

**Step 3: 变体与图片**

系统自动从 Step 1 已纳入的 `pod_good` 生成变体表格，**每个 pod_good = 1 行**：

```text
┌──────────────────────────────────────────────────────────────────────────────────┐
│ Variants (4 items from 2 colors × 2 sizes)                                      │
├──────────────────────────────────────────────────────────────────────────────────┤
│ Batch: [Set All Price: $___] [Markup %: ___%] [Select All] [Deselect All]       │
├────┬─────────────────┬───────┬──────┬────────┬──────────────┬────────┬──────────┤
│ ✓  │ SKU             │ Color │ Size │ Price  │ Compare At   │ Weight │ Enabled  │
├────┼─────────────────┼───────┼──────┼────────┼──────────────┼────────┼──────────┤
│ ✓  │ POD-TS-BLK-S    │ Black │ S    │ 19.99  │ 24.99        │ 200g   │ ✓        │
│ ✓  │ POD-TS-BLK-M    │ Black │ M    │ 19.99  │ 24.99        │ 210g   │ ✓        │
│ ✓  │ POD-TS-WHT-S    │ White │ S    │ 19.99  │ 24.99        │ 200g   │ ✓        │
│ ✓  │ POD-TS-WHT-M    │ White │ M    │ 19.99  │ 24.99        │ 210g   │ ✓        │
└────┴─────────────────┴───────┴──────┴────────┴──────────────┴────────┴──────────┘
```

| 列 | 数据来源 | 可编辑 |
|----|----------|--------|
| SKU | `GT_Catalog.customer_sku` | 否 |
| Color | `pod_good.color_label` | 否 |
| Size | `pod_good.size_code` | 否 |
| Price | 卖家输入 | 是 |
| Compare At Price | 卖家输入 | 是 |
| Weight | `GT_Catalog.weight` | 是 |
| Enabled | 是否包含在此次上架 | 是 |

批量操作：
- **Set All Price**：统一设置价格
- **Markup %**：按百分比加价（基于成本）

图片编排区域：
- 与变体区域同属 Step 3
- 自动加载设计方案效果图
- 支持移除图片
- 支持设置主图
- 主图状态在 UI 上必须有明显视觉反馈，而不应仅靠按钮点击后的小幅文案变化
- 图片采用商品级编排，不要求每个尺码单独确认图片
- 系统按颜色自动将图片关联到对应颜色变体

| 图片来源 | 说明 |
|----------|------|
| 面位效果图 | 设计方案的每个 `face_code` × `color_code` 合成效果图 |
| Mockup 底图 | 原始 Mockup 底图（不含设计叠加） |

交互：
- 拖拽排序图片
- 设置第 1 张为主图
- 勾选/取消图片
- 每张图片显示尺寸、格式、大小
- 按颜色自动关联到对应变体

Shopify 图片要求：
- 格式：PNG / JPG / GIF
- 最大尺寸：5000×5000 px
- 最大文件：20MB
- 建议输出：2000×2000 px，PNG 格式

**Step 4: 提交确认**

提交确认页不建议使用简单摘要卡片堆叠，而应采用真实提交页结构，至少包含：
- 上架信息：平台 / 店铺 / 商品标题 / 设计方案 / 底板模板 / 纳入变体数
- 本次纳入变体：SKU / 颜色 / 尺码 / 售价 / 划线价 / 重量
- 图片与关联：图片列表 / 对应颜色 / 是否主图 / 状态
- 提交校验：店铺、变体、图片、图片关联方式等关键检查项

操作按钮：`[上一步]` `[保存本地草稿]` `[提交到 Shopify]`

#### 页面三：批量上架预览（多组场景）

```text
┌──────────────────────────────────────────────────────────────────────────────────┐
│ 批量上架到 Shopify                                                              │
├──────────────────────────────────────────────────────────────────────────────────┤
│ Store: [My Tee Store ▼]   Mode: [Draft ▼]   Vendor: [ShipSage ▼]              │
│ Tags: [POD, ShipSage]     Pricing: [Set All $19.99 ▼]                          │
├──────────────────────────────────────────────────────────────────────────────────┤
│ 以下 3 个聚合组将创建 3 个 Shopify Product：                                    │
├──────────────────────────────────────────────────────────────────────────────────┤
│ #  │ Title (可编辑)          │ Design Scheme   │ Variants │ Images │ Status     │
├────┼─────────────────────────┼─────────────────┼──────────┼────────┼────────────┤
│ 1  │ Summer Vibes Tee        │ Summer Vibes    │ 12       │ 6      │ Ready      │
│ 2  │ Floral Print Tee        │ Floral Series   │ 8        │ 4      │ Ready      │
│ 3  │ Urban Street Cap        │ Urban Street    │ 3        │ 2      │ Warning ⚠  │
├──────────────────────────────────────────────────────────────────────────────────┤
│ ⚠ Urban Street Cap: 1 个变体缺少重量信息                                        │
├──────────────────────────────────────────────────────────────────────────────────┤
│                                          [取消] [编辑详情] [全部提交]            │
└──────────────────────────────────────────────────────────────────────────────────┘
```

点击 `编辑详情` 可展开某一组，进入该组的 Step 2-4 详细编辑。

### 4.5 上架前校验规则

| 校验项 | 规则 | 级别 |
|--------|------|------|
| 标题不能为空 | `title` 必填 | Error |
| 聚合组内变体数 ≤ 100 | Shopify 限制 | Error |
| Option 数 ≤ 3 | Shopify 限制 | Error |
| 至少 1 个启用的变体 | 不能上架空商品 | Error |
| 每个变体有 SKU | SKU 不能为空 | Warning |
| 每个变体价格 > 0 | 价格必须为正数 | Error |
| 至少 1 张图片 | 建议有图片 | Warning |
| 图片尺寸 ≤ 5000px | Shopify 限制 | Error |
| 图片大小 ≤ 20MB | Shopify 限制 | Error |
| 店铺授权有效 | Token 未过期 | Error |
| 重复检测 | 同一聚合组是否已上架到同一店铺 | Warning |
| 至少 1 条纳入上架的商品行 | Step 1 取消后不能为空 | Error |
| 主图可识别 | 主图需有明确视觉标识 | UX Constraint |

---

## 五、数据模型

### 5.1 新增表：`pod_shopify_listings`

每条记录对应 1 个 Shopify Product（= 1 个聚合组）的本地上架记录。

| 字段中文名 | 字段英文名 | 类型 | 说明 |
|---|---|---|---|
| 主键ID | `id` | BIGINT PK | 主键 |
| 公司ID | `company_id` | BIGINT | 所属卖家公司 |
| 设计方案ID | `scheme_id` | BIGINT FK | 聚合组标识之一，关联 `pod_design_schemes.id` |
| 底板ID | `base_template_id` | BIGINT FK | 聚合组标识之二，关联 `pod_base_templates.id` |
| 店铺账号ID | `sales_account_id` | BIGINT FK | 关联已授权 Shopify 店铺 |
| 店铺名称 | `store_name` | VARCHAR(200) | Shopify 店铺名称（冗余） |
| Shopify商品ID | `shopify_product_id` | BIGINT | Shopify 返回的 Product ID；允许在系统侧状态为 `failed` 时保留，前提是失败发生在 Shopify 商品创建成功之后 |
| 商品标题 | `title` | VARCHAR(500) | 上架时使用的标题 |
| 商品描述 | `body_html` | TEXT | 上架时使用的 HTML 描述 |
| 供应商 | `vendor` | VARCHAR(200) | 供应商名称 |
| 商品分类 | `product_type` | VARCHAR(200) | 商品分类 |
| 标签 | `tags` | VARCHAR(2000) | 逗号分隔标签 |
| 上架模式 | `listing_mode` | ENUM('draft','active') | 创建时的上架模式 |
| 上架状态 | `status` | ENUM('pending','submitted','success','failed') | 系统侧上架状态，前端展示建议映射为 `待上架` / `上架中` / `成功` / `失败` |
| Shopify状态 | `shopify_status` | VARCHAR(20) | Shopify 侧商品状态（`draft`/`active`/`archived`），前端展示建议映射为 `草稿` / `已上架` / `已归档` |
| 异常阶段 | `failure_stage` | VARCHAR(50) | 失败发生的阶段，如 `platform_create` / `image_upload` / `variant_mapping` / `status_sync` |
| 变体映射JSON | `variant_mapping_json` | JSON | pod_good ↔ Shopify Variant 映射 |
| 图片列表JSON | `image_list_json` | JSON | 已上传图片的 Shopify ID 和 URL，建议包含颜色关联和主图标记 |
| 最后错误信息 | `last_error` | TEXT | 最后一次 API 错误信息 |
| 重试次数 | `retry_count` | INT DEFAULT 0 | 重试计数 |
| 上架时间 | `listed_at` | DATETIME | 成功上架时间 |
| 最后同步时间 | `last_sync_at` | DATETIME | 最后同步状态时间 |
| 创建时间 | `created_at` | DATETIME | 创建时间 |
| 更新时间 | `updated_at` | DATETIME | 更新时间 |
| 创建人 | `created_by` | VARCHAR(50) | 创建人 |
| 删除标记 | `deleted` | TINYINT(1) DEFAULT 0 | 软删除；用于“取消”尚未形成有效平台商品的本地上架记录 |

**`variant_mapping_json` 结构示例：**

```json
[
  {
    "pod_good_id": 101,
    "catalog_id": 5001,
    "customer_sku": "POD-TS-BLK-S",
    "color_label": "Black",
    "size_code": "S",
    "price": "19.99",
    "compare_at_price": "24.99",
    "weight": 200,
    "shopify_variant_id": 39072856,
    "shopify_inventory_item_id": 457924702
  },
  {
    "pod_good_id": 102,
    "catalog_id": 5002,
    "customer_sku": "POD-TS-BLK-M",
    "color_label": "Black",
    "size_code": "M",
    "price": "19.99",
    "compare_at_price": "24.99",
    "weight": 210,
    "shopify_variant_id": 39072857,
    "shopify_inventory_item_id": 457924703
  }
]
```

**`image_list_json` 结构示例：**

```json
[
  {
    "position": 1,
    "source_url": "https://cdn.shipsage.com/pod/effects/front-black.png",
    "shopify_image_id": 850703190,
    "shopify_src": "https://cdn.shopify.com/s/files/1/xxx.png",
    "alt": "Summer Vibes Tee - Black Front",
    "linked_colors": ["Black"],
    "is_cover": true
  }
]
```

### 5.2 新增表：`pod_shopify_listing_logs`

| 字段中文名 | 字段英文名 | 类型 | 说明 |
|---|---|---|---|
| 主键ID | `id` | BIGINT PK | 主键 |
| Listing ID | `listing_id` | BIGINT FK | 关联 `pod_shopify_listings.id` |
| 操作类型 | `action` | ENUM('create','update','sync','retry','cancel') | 操作类型 |
| 请求内容 | `request_payload` | JSON | API 请求内容（脱敏后） |
| 响应内容 | `response_payload` | JSON | API 响应内容 |
| 结果状态 | `result_status` | ENUM('success','failed') | 操作结果 |
| 错误信息 | `error_message` | TEXT | 错误详情 |
| 创建时间 | `created_at` | DATETIME | 操作时间 |

---

## 六、后端实现方案

### 6.1 模块结构

在现有 Shopify Integration 模块中新增：

```text
app/Modules/Integration/Shopify/
├── Services/
│   └── ProductService.php          # 新增 store.by-create-product 方法
├── Repositories/
│   └── ProductRepository.php       # 新增 storeByCreateProduct()
```

在 ShipSage OMS 的 POD 模块中新增：

```text
app/Modules/Application/ShipSage/OMS/
├── Services/
│   └── PodShopifyListingService.php    # 上架业务逻辑编排
├── Repositories/
│   └── PodShopifyListingRepository.php  # listing 数据管理
├── Http/Controllers/
│   └── PodShopifyListingController.php # 上架页 API
└── routes/
    └── api.php                     # 新增路由
```

### 6.2 核心方法设计

**PodShopifyListingService::createShopifyListing()**

```text
1. validateListingRequest()            # 校验参数和授权
2. resolveAggregationGroup()           # 按 scheme_id + base_template_id 查出所有 pod_good
3. buildShopifyProductPayload()        # 构建 Product 请求体
4. buildOptionsFromGroup()             # 从组内 pod_good 提取 Color/Size 去重
5. buildVariantsFromGroup()            # 每个 pod_good → 1 个 variant
6. buildImagesPayload()                # 构建图片数组
7. callShopifyCreateProduct()          # 调用 Shopify API
8. saveListingResult()                 # 回写 pod_shopify_listings
9. saveVariantMapping()                # 保存 pod_good_id ↔ shopify_variant_id 映射
10. logListingAction()                 # 记录上架操作日志
```

**resolveAggregationGroup() 聚合逻辑：**

```sql
SELECT pg.*,
       gc.customer_sku, gc.weight, gc.barcode
FROM pod_goods pg
JOIN GT_Catalog gc ON pg.catalog_id = gc.catalog_id
WHERE pg.scheme_id = :scheme_id
  AND pg.base_template_id = :base_template_id
  AND pg.company_id = :company_id
  AND pg.status = 'active'
ORDER BY pg.color_label, pg.size_code
```

### 6.3 API 调用时序

```text
ShipSage 前端
  │
  ├─ POST /api/pod-listings/shopify  (提交上架)
  │    │
  │    └─ PodShopifyListingService
  │         │
  │         ├─ 1. 校验店铺授权 & pod_good 状态
  │         │
  │         ├─ 2. 按 scheme_id + base_template_id 查出聚合组
  │         │     SELECT * FROM pod_goods WHERE scheme_id=10 AND base_template_id=5
  │         │     → 返回 N 个 pod_good 记录
  │         │
  │         ├─ 3. 提取 Options
  │         │     colors = [Black, White]  (pod_good.color_label 去重)
  │         │     sizes  = [S, M]          (pod_good.size_code 去重)
  │         │
  │         ├─ 4. 构建 Variants（每个 pod_good → 1 个 variant）
  │         │
  │         ├─ 5. 构建 Images（设计方案效果图 URL 列表）
  │         │
  │         ├─ 6. 调用 Shopify REST API
  │         │     POST /admin/api/2025-01/products.json
  │         │     { product: { title, variants[], images[], options[] } }
  │         │
  │         ├─ 7. 解析 Response
  │         │     → product.id
  │         │     → variants[].id （按 SKU 匹配回 pod_good_id）
  │         │     → images[].id
  │         │
  │         ├─ 8. 写入 pod_shopify_listings
  │         │
  │         └─ 9. 写入 pod_shopify_listing_logs
  │
  └─ 返回上架结果给前端
```

**批量上架时序（多组）：**

```text
前端提交 N 个聚合组
  │
  └─ PodShopifyListingService::createBatchShopifyListings()
       │
       ├─ 校验所有组
       │
       ├─ 写入 N 条 pod_shopify_listings（status = 'pending'）
       │
       └─ 推入队列，逐组异步调用 Shopify API
            │
            ├─ 组 1: POST /products.json → success → 更新 status
            ├─ 组 2: POST /products.json → success → 更新 status
            └─ 组 3: POST /products.json → failed  → 记录错误
```

---

## 七、前端实现方案

### 7.1 页面路由

| 路由 | 页面 | 说明 |
|------|------|------|
| `/pod/listings/shopify` | Shopify 上架记录列表 | 已上架/待上架列表 |
| `/pod/listings/shopify/create` | 单组上架编辑器 | 4 步向导 |
| `/pod/listings/shopify/batch` | 批量上架预览 | 多组确认 & 提交 |
| `/pod/listings/shopify/:listingId` | 上架详情 | 查看结果 / 异常阶段 / 可执行动作 |

### 7.2 API 接口

| Method | Path | 说明 |
|--------|------|------|
| `GET` | `/api/pod-listings/shopify` | 上架记录列表查询 |
| `GET` | `/api/pod-listings/shopify/:id` | 上架记录详情 |
| `POST` | `/api/pod-listings/shopify` | 单组上架提交 |
| `POST` | `/api/pod-listings/shopify/batch` | 批量上架提交 |
| `PUT` | `/api/pod-listings/shopify/:id/sync` | 同步 Shopify 状态 |
| `PUT` | `/api/pod-listings/shopify/:id/retry` | 重试失败的上架任务 |
| `DELETE` | `/api/pod-listings/shopify/:id` | 取消本地上架记录；仅允许未形成平台商品或失败前未创建平台商品的记录 |
| `GET` | `/api/pod-listings/shopify/stores` | 获取可用店铺列表 |
| `GET` | `/api/pod-listings/shopify/preview` | 聚合组预览（传入 scheme_id + base_template_id） |

---

## 八、错误处理

### 8.1 Shopify API 常见错误

| HTTP 状态码 | 错误场景 | 系统处理 |
|-------------|---------|---------|
| 401 | Token 过期 | 自动刷新 Token 后重试 1 次 |
| 403 | Scope 不足 | 提示卖家重新授权，要求 `write_products` |
| 404 | 店铺不存在 | 标记店铺为 `revoked` |
| 422 | 参数校验失败 | 解析 `errors` 对象，回显到字段级 |
| 429 | 触发限速 | 等待 `Retry-After` 时间后重试 |
| 500/503 | Shopify 服务端错误 | 指数退避重试，最多 3 次 |

### 8.2 422 错误处理示例

Shopify 的 422 响应会返回具体字段的错误信息：

```json
{
  "errors": {
    "title": ["can't be blank"],
    "variants": ["must have at least one variant"]
  }
}
```

系统需解析此结构并在前端对应字段旁显示错误提示。

### 8.3 上架记录异常处理规则

| 场景 | 是否允许取消 | 推荐动作 |
|------|--------------|----------|
| `待上架` 且 `shopify_product_id` 为空 | 允许 | `继续完善` 或 `取消` |
| `失败` 且 `shopify_product_id` 为空 | 允许 | `重试` 或 `取消` |
| `失败` 且 `shopify_product_id` 不为空 | 不允许直接取消 | `重试`，必要时先核对 Shopify 侧商品 |
| `上架中` | 不允许 | 等待处理完成或后续同步状态 |

补充说明：
- `取消` 的语义是取消本地上架记录，不等同于删除 Shopify 平台商品。
- 若平台商品已经创建成功，原则上不通过“取消”直接移除本地记录，以免造成本地与平台状态失联。

---

## 九、User Story 与验收标准

| US | 功能 | 验收标准 |
|---|---|---|
| US-P01 | Shopify 上架记录列表页 | Given 卖家进入 Shopify 上架记录页面 When 页面加载 Then 展示上架记录列表，每行 = 1 个聚合组（= 1 个 Shopify Product），并支持按平台、店铺、上架状态、平台商品状态筛选 |
| US-P02 | 从 POD 商品发起上架 | Given 卖家在 POD 商品列表勾选多个商品 When 点击发起上架 Then 系统按 scheme_id + base_template_id 自动分组，如果是单组直接进入编辑器，多组进入批量预览 |
| US-P03 | 聚合组自动识别 | Given 4 个 pod_good 共享 scheme_id=10 + base_template_id=5 When 系统计算聚合组 Then 这 4 个 pod_good 归入同一组，将创建 1 个 Shopify Product 含 4 个 Variants |
| US-P04 | 上架范围与店铺 | Given 卖家进入上架编辑器 Step 1 When 页面加载 Then 系统自动带出同一设计方案和底板下的全部商品行，并允许卖家取消某些商品行 |
| US-P05 | 编辑商品信息 | Given 卖家进入 Step 2 When 页面加载 Then 标题默认填充设计方案名称，vendor 默认填充公司名称 |
| US-P06 | 变体列表展示 | Given Step 1 最终纳入 4 个 pod_good When 进入 Step 3 Then 展示 4 行变体表格，每行对应 1 个 pod_good，颜色/尺码/SKU 只读，价格可编辑 |
| US-P07 | 批量定价 | Given 卖家在变体表格上方输入统一价格 When 点击 Set All Price Then 所有启用变体价格统一更新 |
| US-P08 | 图片编排 | Given 设计方案有 Front+Back 两个面位 × 2 个颜色 = 4 张效果图 When 进入 Step 3 Then 自动列出所有效果图，支持移除、设主图，并按颜色自动关联到对应变体 |
| US-P09 | 提交确认 | Given 卖家进入 Step 4 When 页面加载 Then 展示上架信息、纳入变体、图片关联与提交校验结果 |
| US-P10 | 提交到 Shopify | Given 校验通过 When 点击提交上架 Then 系统聚合所有变体为 1 个 Product 请求，调用 API 创建商品，成功后回写 Shopify Product ID 和每个变体的 Shopify Variant ID |
| US-P11 | 上架结果展示 | Given API 返回成功 When 上架完成 Then 展示 Shopify Product ID、变体数、图片数，提供"在 Shopify 中查看"外链 |
| US-P11A | 上架记录查看 | Given 卖家在上架记录列表点击查看 When 进入详情页 Then 默认展示提交确认结构，并显示状态、平台商品状态、平台商品 ID、最近同步时间、异常阶段和错误说明 |
| US-P12 | 上架失败处理 | Given API 返回错误 When 上架失败 Then 展示错误详情，支持修改后重试 |
| US-P12A | 待上架记录取消 | Given 上架记录状态为待上架且平台商品 ID 为空 When 卖家点击取消 Then 系统取消本地上架记录并从列表移除 |
| US-P12B | 失败记录取消限制 | Given 上架记录状态为失败且平台商品 ID 已生成 When 卖家查看详情 Then 系统不提供取消动作，只允许重试 |
| US-P13 | 重复检测 | Given 同一聚合组已上架到同一店铺 When 再次尝试上架 Then 提示已存在并询问是否更新 |
| US-P14 | 状态同步 | Given 卖家在 Shopify 后台修改了商品状态 When 点击 Sync Then 拉取最新状态并更新本地记录 |
| US-P15 | 批量上架 | Given 卖家勾选了属于 3 个不同聚合组的 POD 商品 When 提交批量上架 Then 系统创建 3 个 Shopify Product，通过队列异步处理，实时展示每组进度 |

---

## 十、GraphQL 迁移预案

Shopify 已将 REST API 标记为 Legacy（2024-10），后续版本推荐使用 GraphQL Admin API。当前一期使用 REST API 快速交付，但需要为后续迁移做准备。

### GraphQL 方案（二期）

```graphql
mutation productCreate($product: ProductCreateInput!, $media: [CreateMediaInput!]) {
  productCreate(product: $product, media: $media) {
    product {
      id
      title
      handle
      status
      variants(first: 100) {
        edges {
          node {
            id
            sku
            price
          }
        }
      }
    }
    userErrors {
      field
      message
    }
  }
}
```

**GraphQL 与 REST 的主要差异：**

| 项目 | REST (一期) | GraphQL (二期) |
|------|-------------|----------------|
| 创建商品+变体+图片 | 一次 POST 请求 | 需多次 mutation（`productCreate` + `productVariantsBulkCreate`） |
| 图片处理 | 同步（`images.src`） | 异步（media 关联为异步操作） |
| 响应结构 | 固定 JSON | 按查询裁剪字段 |
| 频率限制 | 2次/秒 | 1000 points/秒 |
| 代码复杂度 | 低 | 中 |

**迁移策略**：在 `ProductRepository` 中抽象 `createProduct()` 方法，内部通过配置切换 REST/GraphQL 实现。

---

## 十一、技术矩阵

| 层 | 模块 | 工作内容 | 复杂度 |
|----|------|----------|--------|
| 前端 | Shopify 上架记录列表页 | 列表 + 双状态筛选 + 状态展示 + 查看详情/异常动作 | 低 |
| 前端 | 单组上架编辑器（4 步向导） | 上架范围与店铺 + 商品信息 + 变体与图片 + 提交确认 | 中 |
| 前端 | 批量上架预览页 | 多组确认 + 公共配置 + 逐组展开编辑 | 中 |
| 前端 | 图片编排组件 | 拖拽排序 + 图片预览 + 校验显示 | 中 |
| 后端 | PodShopifyListingService | 聚合逻辑 + 上架编排 | 中 |
| 后端 | PodShopifyListingRepository | listing CRUD | 低 |
| 后端 | Shopify ProductRepository 扩展 | `storeByCreateProduct()` | 中 |
| 后端 | 批量上架队列 | 异步逐组调用 Shopify API | 中 |
| 后端 | 数据库迁移 | `pod_shopify_listings` + `pod_shopify_listing_logs` | 低 |
| 后端 | 错误处理与重试 | Shopify API 错误解析、限速处理、取消规则控制 | 低 |

---

## 十二、风险与缓解

| 风险 | 影响 | 缓解措施 |
|------|------|----------|
| REST API 废弃 | Shopify 可能在未来版本移除 REST 支持 | 一期快速交付 REST，二期迁移 GraphQL；抽象创建接口便于切换 |
| 效果图 URL 不可公开访问 | Shopify 无法下载图片 | 确保 CDN URL 公开可访问；备选方案：Base64 上传 |
| 聚合组内变体数超限 | 颜色×尺码组合 >100 时 Shopify 拒绝 | 前端校验变体数；超限时提示卖家缩减范围 |
| API 限速 | 批量上架多组时触发 429 | 实现 Leaky Bucket 限速器；批量任务用队列异步处理，每组间隔 ≥500ms |
| Token 刷新竞争 | 并发请求同时触发刷新 | 现有实现已有互斥机制，复用即可 |
| 聚合组边界歧义 | 卖家不理解"为什么这些商品被合并了" | 上架前明确展示聚合逻辑（"以下 N 个 POD 商品共享同一设计方案和底板，将合并为 1 个 Shopify 商品"） |

---

## 附录 A：Shopify Product 完整字段参考

来源：[Shopify Admin REST API 2025-01 — Product](https://shopify.dev/docs/api/admin-rest/2025-01/resources/product)

### Product 对象

| 字段 | 类型 | 读/写 | 说明 |
|------|------|-------|------|
| `id` | int64 | 只读 | 商品唯一 ID |
| `title` | string | 读写 | **必填**。商品标题 |
| `body_html` | string | 读写 | HTML 格式描述 |
| `vendor` | string | 读写 | 供应商 |
| `product_type` | string | 读写 | 商品分类 |
| `handle` | string | 读写 | URL 标识符（从 title 自动生成） |
| `status` | string | 读写 | `active` / `draft` / `archived` |
| `tags` | string | 读写 | 逗号分隔标签 |
| `template_suffix` | string | 读写 | Liquid 模板后缀 |
| `published_at` | datetime | 读写 | 上架时间 |
| `published_scope` | string | 读写 | `web` / `global` |
| `created_at` | datetime | 只读 | 创建时间 |
| `updated_at` | datetime | 只读 | 更新时间 |
| `variants` | array | 读写 | 变体数组 |
| `options` | array | 读写 | 选项数组（最多 3 个） |
| `images` | array | 读写 | 图片数组 |

### Variant 对象

| 字段 | 类型 | 读/写 | 说明 |
|------|------|-------|------|
| `id` | int64 | 只读 | 变体唯一 ID |
| `product_id` | int64 | 只读 | 所属商品 ID |
| `title` | string | 只读 | 变体标题（自动生成） |
| `option1` | string | 读写 | 第 1 个选项值 |
| `option2` | string | 读写 | 第 2 个选项值 |
| `option3` | string | 读写 | 第 3 个选项值 |
| `price` | string | 读写 | 售价 |
| `compare_at_price` | string | 读写 | 划线价 |
| `sku` | string | 读写 | SKU 编码 |
| `barcode` | string | 读写 | 条码 |
| `weight` | number | 读写 | 重量 |
| `weight_unit` | string | 读写 | `g` / `kg` / `oz` / `lb` |
| `inventory_item_id` | int64 | 只读 | 库存项 ID |
| `inventory_quantity` | int | 只读 | 库存数量（已废弃，需用 InventoryLevel） |
| `inventory_management` | string | 读写 | `shopify` / `null` |
| `inventory_policy` | string | 读写 | `deny` / `continue` |
| `fulfillment_service` | string | 读写 | 履约服务 |
| `taxable` | boolean | 读写 | 是否含税 |
| `grams` | number | 只读 | 重量（克） |
| `image_id` | int64 | 读写 | 关联图片 ID |
| `position` | int | 只读 | 变体排序位置 |

### Image 对象

| 字段 | 类型 | 读/写 | 说明 |
|------|------|-------|------|
| `id` | int64 | 只读 | 图片唯一 ID |
| `product_id` | int64 | 只读 | 所属商品 ID |
| `position` | int | 读写 | 排序位置（1 = 主图） |
| `src` | string | 读写 | 图片 URL（创建时传入外部 URL） |
| `attachment` | string | 只写 | Base64 编码图片（替代 src） |
| `alt` | string | 读写 | ALT 文本 |
| `width` | int | 只读 | 宽度（上传后自动识别） |
| `height` | int | 只读 | 高度（上传后自动识别） |
| `variant_ids` | array | 读写 | 关联的变体 ID |
| `created_at` | datetime | 只读 | 创建时间 |
| `updated_at` | datetime | 只读 | 更新时间 |

---

## 附录 B：与总体设计方案的关系

本 PRD 是 `codex-POD-商品上架功能设计方案.md` 的第一期落地实现，范围对应方案中的：
- **渠道连接**：复用现有 Shopify 授权，不新建独立连接管理页
- **商品上架准备**：系统自动按聚合规则组织 POD 商品
- **上架编辑器**：4 步向导（上架范围与店铺 → 编辑信息 → 变体与图片 → 提交确认）
- **上架任务中心**：Shopify 上架记录列表，含状态/错误/重试/取消/详情查看

总体方案中的以下能力留待后续版本：
- 多平台统一上架中心
- 平台类目规则动态拉取
- 图片模板化生成与平台合规校验
- 上架后库存实时同步
