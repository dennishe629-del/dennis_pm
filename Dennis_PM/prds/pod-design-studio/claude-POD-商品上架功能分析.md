# POD 商品上架功能分析 / POD Product Listing Analysis

> | Field / 字段 | Value / 值 |
> |---|---|
> | **Status / 状态** | Draft / 草稿 |
> | **Owner / 负责人** | Dennis |
> | **Created / 创建日期** | 2026-04-14 |
> | **Scope / 范围** | 分析 6 个目标平台的上架要求，设计 ShipSage POD 商品上架功能方案 |

---

## 一、目标平台总览

| # | 平台 | API 开放程度 | 对接可行性 | 说明 |
|---|------|-------------|-----------|------|
| 1 | **Shopify** | 完全开放（GraphQL Admin API） | ✅ 高 | 文档完善，POD 生态成熟，标准 OAuth 2.0 |
| 2 | **Amazon** | 完全开放（SP-API Listings Items） | ✅ 高 | 文档完善，但品类规则复杂，需按 Product Type 动态获取字段 |
| 3 | **TikTok Shop** | 完全开放（Open Platform API） | ✅ 高 | 文档完善，标准 OAuth 2.0，品类需先查询再提交 |
| 4 | **Etsy** | 完全开放（Open API v3） | ✅ 高 | 文档完善，POD 需注册 Production Partner |
| 5 | **Shein** | 受限开放（需申请） | ⚠️ 中 | 有 OpenAPI（open.sheincorp.com），但需申请审批，入驻门槛高（$5M+年营收） |
| 6 | **Temu** | 受限开放（Partner Platform） | ⚠️ 中 | 有 Partner API（partner.temu.com），需审批；品类规则仅在 Seller Central 内可见 |

---

## 二、各平台图片要求对比

### 2.1 图片规格对照表

| 维度 | Shopify | Amazon | TikTok Shop | Etsy | Shein | Temu |
|------|---------|--------|-------------|------|-------|------|
| **最小尺寸** | 无硬限制 | 1000px（长边）| 600×600 | 635px（短边）| 无明确公开 | 无明确公开 |
| **推荐尺寸** | 2048×2048 | 2000×3000 | 800×800+ | 2000×2000 | 2200×2200 | 高清即可 |
| **最大尺寸** | 5000×5000 | 10000×10000 | 无明确限制 | 无明确限制 | 无明确限制 | 无明确限制 |
| **格式** | JPG/PNG/GIF | JPG/TIFF/PNG/GIF | JPG/PNG | JPG/PNG/GIF/SVG | JPG/PNG | 无明确公开 |
| **文件大小** | ≤20MB | ≤10MB | ≤5MB | ≤10MB | ≤3MB | 无明确公开 |
| **最大图片数** | 250张/产品 | 6张（1主+5附）| 9张/产品 | 10张/listing | 多张 | ≥3张，推荐6张 |
| **背景要求** | 无要求 | 主图纯白(255,255,255) | 白色/浅色 | 无强制 | 干净统一 | 主图白色/中性色 |
| **宽高比** | 推荐1:1 | 推荐1:1 | 1:1 | 推荐1:1 | 1:1/3:4/4:5/13:16 | 无明确公开 |
| **其他限制** | — | 主图无水印/文字/道具 | 无水印/促销文字/价格 | 无动图/无透明PNG | — | — |

### 2.2 ShipSage 效果图兼容性分析

当前 ShipSage 设计器输出规格：**2400×2400 px / PNG / 浅灰底（#F5F5F5）/ 1:1**

| 平台 | 尺寸是否满足 | 格式是否满足 | 背景是否满足 | 需要的额外处理 |
|------|-------------|-------------|-------------|---------------|
| Shopify | ✅ | ✅ | ✅ | 无 |
| Amazon | ✅ | ✅ | ⚠️ 主图要求纯白 | **主图需转换背景为纯白(#FFFFFF)** |
| TikTok Shop | ✅ | ✅ | ⚠️ 要求白色/浅色 | 建议主图转白底 |
| Etsy | ✅ | ✅ | ✅ | 无（浅灰可接受） |
| Shein | ✅ | ✅ | ⚠️ 干净统一 | 建议主图转白底 |
| Temu | ✅ | ✅ | ⚠️ 白色/中性色 | 建议主图转白底 |

**结论**：当前 2400×2400 的输出尺寸满足所有平台要求。**核心差异在背景色**：Amazon/TikTok/Shein/Temu 的主图倾向纯白底，ShipSage 当前输出浅灰底（#F5F5F5）。

**建议**：效果图导出时增加**背景色选项**——默认浅灰（#F5F5F5）+ 可选纯白（#FFFFFF），或在上架时系统自动转换主图背景为纯白。

---

## 三、各平台 API 上架字段对比

### 3.1 通用字段映射

以下为各平台创建商品时的核心字段，以及 ShipSage 系统中的数据来源：

| 字段语义 | Shopify | Amazon | TikTok Shop | Etsy | Shein | Temu | ShipSage 数据来源 |
|----------|---------|--------|-------------|------|-------|------|------------------|
| **商品标题** | `title` | `item_name` | `title` | `title` | title | title | 卖家填写 |
| **描述** | `descriptionHtml` | `product_description` | `description` (HTML子集) | `description` | description | description | 卖家填写 |
| **品类/分类** | `productType` | 动态（Product Type API） | `category_id`（需先查询）| `taxonomy_id` | category | category | 卖家选择（需映射） |
| **价格** | `variants[].price` | `purchasable_offer` | `skus[].price` | `price` | price | price | 卖家设定 |
| **SKU** | `variants[].sku` | path param | `skus[].seller_sku` | 无独立字段 | sku | sku | `pod_good_items.pod_good_customer_sku` |
| **库存数量** | InventoryLevel API | `fulfillment_availability` | `skus[].inventory` | `quantity` | — | — | 卖家设定 / 库存系统 |
| **主图** | `media[]` | `main_product_image_locator` | `images[]` | `uploadListingImage` | main image | images | `pod_design_scheme_faces.preview_url` |
| **附图** | `media[]` | `other_product_image_locator_1~5` | `images[]` | `uploadListingImage` | extra images | images | 各面位效果图 |
| **变体-颜色** | `options[0]` | `color` (按品类) | `sales_attributes` | `property_values` | color variant | variant attr | `pod_good_items.color_label` |
| **变体-尺码** | `options[1]` | `shirt_size` (按品类) | `sales_attributes` | `property_values` | size variant | variant attr | `pod_good_items.size_code` |
| **重量** | `variants[].weight` | `item_weight` | — | `item_weight` | — | — | 继承自 Blank |
| **品牌** | `vendor` | `brand`（必填） | — | — | brand | — | 卖家填写 |
| **标签/关键词** | `tags` | `generic_keyword` | — | `tags`（最多13个）| — | search terms | 卖家填写 |
| **条形码** | `variants[].barcode` | `externally_assigned_product_identifier` | — | — | — | EAN/UPC | 系统生成或卖家填写 |

### 3.2 各平台特殊要求

| 平台 | 特殊要求 | 对 ShipSage 的影响 |
|------|---------|-------------------|
| **Shopify** | 2025年后新应用必须使用 GraphQL API；图片需先 stagedUpload 再关联 | 需实现 GraphQL 客户端 + stagedUpload 流程 |
| **Amazon** | 品类字段完全动态（需先调 Product Type Definitions API 获取 JSON Schema）；主图纯白背景；服装品类需 `target_gender` + `age_range_description`；2025年7月后废弃 XML/flat file，必须用 Listings Items API | 需实现品类感知的动态字段引擎；主图背景转换 |
| **TikTok Shop** | 品类 ID 需先通过 Category API 查询；新卖家每日上架限 100 个商品；图片 ≤5MB | 需品类查询前置步骤；注意上架速率控制 |
| **Etsy** | POD 商品必须注册 Production Partner 并在 listing 中声明 `production_partner_ids`；listing 先创建为 draft 再激活；每日 10000 请求上限 | 需引导卖家在 Etsy 注册 ShipSage 为 Production Partner |
| **Shein** | API 需申请审批；入驻门槛高（$5M+）；变体使用祖父-父-子三层结构；标题格式有严格规范 | 短期内建议通过第三方中间件对接（ChannelEngine/Pipe17） |
| **Temu** | API 需审批；品类规则仅在 Seller Central 内可见；服装品类必须上传尺码表；不原生支持 POD | 短期内建议手动上架或第三方中间件；长期申请 Partner API |

### 3.3 认证方式对比

| 平台 | 认证方式 | Token 有效期 | 所需权限范围 |
|------|---------|-------------|-------------|
| Shopify | OAuth 2.0 | 长期（不过期） | `write_products`, `read_products`, `write_inventory` |
| Amazon | LWA (OAuth 2.0) | Access Token 1h / Refresh Token 365d | SP-API Listings 权限 |
| TikTok Shop | OAuth 2.0 | Access Token 有限期 / 支持刷新 | product management scope |
| Etsy | OAuth 2.0 + PKCE | 3600s / 支持 refresh | `listings_r`, `listings_w` |
| Shein | API Key（需申请） | — | 产品发布权限 |
| Temu | Partner API（需申请） | — | 卖家授权 |

### 3.4 速率限制对比

| 平台 | 速率限制 | 说明 |
|------|---------|------|
| Shopify | 50 points/s（GraphQL） | 可用 Bulk Operations 批量操作 |
| Amazon | 5 req/s per operation | Token Bucket 算法，多维度限流 |
| TikTok Shop | 50 req/s per store | 滑动窗口；新卖家限 100 商品/天 |
| Etsy | 10 QPS / 10000 req/24h | 按 API Key 或 OAuth Token 限流 |
| Shein | 未公开明确限制 | — |
| Temu | 未公开明确限制 | — |

---

## 四、对接优先级分析

### 4.1 评估维度

| 维度 | 权重 | 说明 |
|------|------|------|
| API 成熟度 | 高 | 文档完善度、接口稳定性 |
| POD 场景适配 | 高 | 平台是否天然支持 POD/定制类商品 |
| 用户需求 | 高 | ShipSage 客户实际在哪些平台卖货 |
| 对接复杂度 | 中 | 开发工作量和维护成本 |
| 接入门槛 | 中 | 是否需要额外审批或资质 |

### 4.2 优先级排序

| 优先级 | 平台 | 理由 |
|--------|------|------|
| **P0** | **Shopify** | API 最成熟；POD 生态最好；ShipSage 已有 Shopify 集成基础；大部分 POD 卖家的主力店铺 |
| **P0** | **Amazon** | 最大电商平台；API 完全开放；服装品类规则虽复杂但文档齐全 |
| **P1** | **TikTok Shop** | 增长最快的平台；API 完善；ShipSage 客户主要销售渠道之一 |
| **P1** | **Etsy** | POD/手工定制品类的核心平台；API 完善；需注册 Production Partner |
| **P2** | **Temu** | 需申请 Partner API；品类规则不透明；短期可手动上架或用中间件 |
| **P2** | **Shein** | 入驻门槛高；API 需审批；短期可通过 ChannelEngine 等中间件对接 |

---

## 五、商品上架功能设计方案

### 5.1 整体架构

```
┌─────────────────────────────────────────────────────────────────────┐
│  ShipSage OMS                                                       │
│                                                                     │
│  Designed Products                                                  │
│  (POD 商品管理)                                                     │
│       │                                                             │
│       ↓                                                             │
│  ┌──────────────────────────────────────┐                          │
│  │       Listing Center / 上架中心       │                          │
│  │                                      │                          │
│  │  1. 选择 Designed Product            │                          │
│  │  2. 选择目标平台                      │                          │
│  │  3. 补充平台特有字段                  │                          │
│  │  4. 图片适配（背景色转换等）          │                          │
│  │  5. 提交上架                          │                          │
│  └──────────┬───────────────────────────┘                          │
│             │                                                       │
│  ┌──────────▼───────────────────────────┐                          │
│  │     Platform Adapter Layer            │                          │
│  │     (平台适配层)                       │                          │
│  │                                       │                          │
│  │  ┌─────────┐ ┌─────────┐ ┌────────┐ │                          │
│  │  │ Shopify │ │ Amazon  │ │ TikTok │ │                          │
│  │  │ Adapter │ │ Adapter │ │ Adapter│ │                          │
│  │  └─────────┘ └─────────┘ └────────┘ │                          │
│  │  ┌─────────┐ ┌─────────┐ ┌────────┐ │                          │
│  │  │  Etsy   │ │  Shein  │ │  Temu  │ │                          │
│  │  │ Adapter │ │ Adapter │ │ Adapter│ │                          │
│  │  └─────────┘ └─────────┘ └────────┘ │                          │
│  └──────────────────────────────────────┘                          │
│                                                                     │
└─────────────────────────────────────────────────────────────────────┘
```

### 5.2 核心数据模型

#### 平台店铺授权表 `pod_listing_channels`

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | 主键 |
| `company_id` | BIGINT | 所属卖家公司 |
| `platform` | ENUM('shopify','amazon','tiktok_shop','etsy','shein','temu') | 平台标识 |
| `shop_name` | VARCHAR(200) | 店铺名称 |
| `shop_url` | VARCHAR(500) | 店铺地址（如 Shopify 的 myshop.myshopify.com） |
| `access_token` | TEXT (encrypted) | OAuth Token（加密存储） |
| `refresh_token` | TEXT (encrypted) | Refresh Token（加密存储） |
| `token_expires_at` | DATETIME NULL | Token 过期时间（Shopify 不过期则为 NULL） |
| `extra_config` | JSON | 平台特有配置（如 Amazon marketplace_id, Etsy production_partner_id） |
| `status` | ENUM('active','expired','disconnected') | 授权状态 |
| `created_at` | DATETIME | 创建时间 |
| `updated_at` | DATETIME | 更新时间 |

#### 上架记录表 `pod_listing_records`

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | 主键 |
| `company_id` | BIGINT | 所属卖家公司 |
| `pod_good_id` | BIGINT FK | 关联 Designed Product |
| `channel_id` | BIGINT FK | 关联授权的平台店铺 |
| `platform` | ENUM(...) | 冗余平台标识 |
| `platform_product_id` | VARCHAR(200) | 平台侧商品 ID（如 Shopify product_id, Amazon ASIN） |
| `platform_product_url` | VARCHAR(500) | 平台商品链接 |
| `listing_title` | VARCHAR(500) | 上架时使用的标题 |
| `listing_status` | ENUM('draft','pending','published','failed','removed') | 上架状态 |
| `listing_data` | JSON | 提交给平台的完整 payload 快照 |
| `error_message` | TEXT NULL | 失败时的错误信息 |
| `published_at` | DATETIME NULL | 成功发布时间 |
| `created_at` | DATETIME | 创建时间 |
| `updated_at` | DATETIME | 更新时间 |

#### 上架记录变体明细表 `pod_listing_record_variants`

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | BIGINT PK | 主键 |
| `listing_record_id` | BIGINT FK | 关联上架记录 |
| `pod_good_item_id` | BIGINT FK | 关联 Designed Product 的 SKU 映射 |
| `platform_variant_id` | VARCHAR(200) | 平台侧变体 ID |
| `color_label` | VARCHAR(50) | 颜色 |
| `size_code` | VARCHAR(20) | 尺码 |
| `price` | DECIMAL(10,2) | 上架价格 |
| `platform_sku` | VARCHAR(100) | 平台侧 SKU |
| `created_at` | DATETIME | 创建时间 |

### 5.3 上架流程设计

```mermaid
flowchart TD
    A["卖家进入 Designed Product 详情"] --> B["点击「上架到平台」"]
    B --> C["选择目标平台店铺"]
    C --> D{"店铺已授权？"}
    D -- "未授权" --> E["跳转 OAuth 授权流程"]
    E --> C
    D -- "已授权" --> F["系统预填上架信息"]
    F --> G["Step 1: 基础信息"]
    G --> H["Step 2: 图片选择与适配"]
    H --> I["Step 3: 变体与定价"]
    I --> J["Step 4: 平台特有字段"]
    J --> K["预览并提交"]
    K --> L{"提交结果"}
    L -- "成功" --> M["记录 platform_product_id\n状态更新为 published"]
    L -- "失败" --> N["展示错误信息\n状态更新为 failed\n支持重试"]
```

### 5.4 上架向导页面设计

#### Step 1: 基础信息

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│  上架到平台 — Step 1/4  基础信息                                             │
├──────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  目标平台: [Shopify ▼]   店铺: [My Shopify Store ▼]   [管理授权]            │
│                                                                              │
│  ┌─ 商品信息（从 Designed Product 预填，可修改）──────────────────────┐      │
│  │                                                                    │      │
│  │  商品标题 *  [Summer Vibes Classic Tee_______________________]    │      │
│  │                                                                    │      │
│  │  商品描述 *  ┌──────────────────────────────────────────────┐     │      │
│  │              │ Premium cotton t-shirt with custom design...  │     │      │
│  │              │                                               │     │      │
│  │              └──────────────────────────────────────────────┘     │      │
│  │                                                                    │      │
│  │  品类      [T-Shirt / Apparel ▼]                                  │      │
│  │  品牌      [________________]                                     │      │
│  │  标签      [summer] [streetwear] [custom] [+添加]                 │      │
│  │                                                                    │      │
│  └────────────────────────────────────────────────────────────────────┘      │
│                                                                              │
│                                                    [取消]  [下一步]          │
└──────────────────────────────────────────────────────────────────────────────┘
```

#### Step 2: 图片选择与适配

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│  上架到平台 — Step 2/4  图片                                                 │
├──────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  效果图来源：设计方案 "Summer Vibes #1"                                      │
│  平台要求：Amazon 主图需纯白背景                                             │
│                                                                              │
│  ┌─ 主图（Main Image）────────────────────────────────────────────┐         │
│  │  ┌──────────┐                                                  │         │
│  │  │  Front   │  背景处理：(●) 纯白底  ( ) 浅灰底  ( ) 原图     │         │
│  │  │  效果图   │  ✅ 2400×2400 满足平台要求                       │         │
│  │  │          │                                                  │         │
│  │  └──────────┘                                                  │         │
│  └────────────────────────────────────────────────────────────────┘         │
│                                                                              │
│  ┌─ 附图（Additional Images）─────────────────────────────────────┐         │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐      │         │
│  │  │  Back    │  │  Front   │  │  Back    │  │  [+上传]  │      │         │
│  │  │  效果图   │  │  白色款   │  │  黑色款   │  │  额外图片 │      │         │
│  │  └──────────┘  └──────────┘  └──────────┘  └──────────┘      │         │
│  │  可拖拽排序                                                    │         │
│  └────────────────────────────────────────────────────────────────┘         │
│                                                                              │
│                                             [上一步]  [下一步]              │
└──────────────────────────────────────────────────────────────────────────────┘
```

#### Step 3: 变体与定价

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│  上架到平台 — Step 3/4  变体与定价                                           │
├──────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  变体维度：  颜色 ✓   尺码 ✓                                                │
│  批量定价：  [$ 29.99]  [应用到全部]                                         │
│                                                                              │
│  ┌────┬──────────┬────────┬──────────┬──────────┬──────────┐               │
│  │ ✓  │ 颜色      │ 尺码   │ SKU       │ 价格      │ 库存     │               │
│  ├────┼──────────┼────────┼──────────┼──────────┼──────────┤               │
│  │ ✓  │ Black    │ S      │ SV-BLK-S │ $ 29.99  │ 999      │               │
│  │ ✓  │ Black    │ M      │ SV-BLK-M │ $ 29.99  │ 999      │               │
│  │ ✓  │ Black    │ L      │ SV-BLK-L │ $ 29.99  │ 999      │               │
│  │ ✓  │ White    │ S      │ SV-WHT-S │ $ 29.99  │ 999      │               │
│  │ ✓  │ White    │ M      │ SV-WHT-M │ $ 29.99  │ 999      │               │
│  │ □  │ White    │ L      │ SV-WHT-L │ $ 29.99  │ 999      │               │
│  └────┴──────────┴────────┴──────────┴──────────┴──────────┘               │
│                                                                              │
│  💡 POD 商品为按需生产，库存建议设为较大值（如 999）避免缺货              │
│                                                                              │
│                                             [上一步]  [下一步]              │
└──────────────────────────────────────────────────────────────────────────────┘
```

#### Step 4: 平台特有字段（动态渲染）

根据所选平台动态展示特有字段：

**Shopify 特有：**
```text
│  Product Type    [Apparel___________]                                │
│  Vendor          [My Brand__________]                                │
│  Status          (●) Active  ( ) Draft                               │
```

**Amazon 特有：**
```text
│  Brand *           [My Brand__________]                              │
│  Bullet Points *   [Premium quality cotton..._______________]        │
│                    [Custom printed design...________________]        │
│                    [Machine washable..._____________________]        │
│                    [+添加]                                           │
│  Target Gender *   [Unisex ▼]                                       │
│  Age Range *       [Adult ▼]                                        │
│  Item Type *       [SHIRT_PT ▼]  (系统根据品类推荐)                 │
```

**TikTok Shop 特有：**
```text
│  Category *        [Clothing > T-Shirts ▼]  (需先查询 Category API) │
│  Package Weight    [0.3 kg]                                          │
│  Package Length    [30 cm]  Width [25 cm]  Height [3 cm]            │
```

**Etsy 特有：**
```text
│  Who Made *            [I did ▼]                                     │
│  When Made *           [2020-2026 ▼]                                 │
│  Production Partner *  [ShipSage Fulfillment ▼]                      │
│  Tags                  [custom tee] [pod] [print on demand] [+]     │
│  Materials             [cotton] [polyester] [+]                      │
```

### 5.5 从 Designed Product 详情发起上架

在 Designed Product 详情页增加"上架到平台"入口和上架状态展示：

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│  Designed Product: Summer Vibes Tee                                          │
├──────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ... (现有商品信息) ...                                                      │
│                                                                              │
│  ┌─ 平台上架状态 ──────────────────────────────────────────────────────┐    │
│  │                                                                      │    │
│  │  ┌──────────┬──────────────┬──────────┬──────────────┬───────────┐  │    │
│  │  │ 平台      │ 店铺          │ 状态      │ 平台商品ID    │ 操作      │  │    │
│  │  ├──────────┼──────────────┼──────────┼──────────────┼───────────┤  │    │
│  │  │ Shopify  │ My Store     │ ● 已发布  │ 8234567890   │ 查看/同步 │  │    │
│  │  │ Amazon   │ US Store     │ ● 已发布  │ B0XXXXXX     │ 查看/同步 │  │    │
│  │  │ TikTok   │ —            │ ○ 未上架  │ —            │ 上架      │  │    │
│  │  │ Etsy     │ —            │ ○ 未上架  │ —            │ 上架      │  │    │
│  │  └──────────┴──────────────┴──────────┴──────────────┴───────────┘  │    │
│  │                                                                      │    │
│  │  [上架到新平台]                                                      │    │
│  │                                                                      │    │
│  └──────────────────────────────────────────────────────────────────────┘    │
│                                                                              │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 5.6 Platform Adapter Layer 技术设计

每个平台实现一个 Adapter，遵循统一接口：

```
Interface: PlatformListingAdapter
  ├── authenticate(channel): TokenResult
  ├── refreshToken(channel): TokenResult
  ├── getCategories(query): Category[]
  ├── getCategoryAttributes(categoryId): Attribute[]
  ├── uploadImage(imageUrl, options): PlatformImageRef
  ├── createProduct(listingData): CreateResult
  ├── updateProduct(platformProductId, listingData): UpdateResult
  ├── getProductStatus(platformProductId): StatusResult
  └── deleteProduct(platformProductId): DeleteResult
```

各 Adapter 负责：
1. **字段映射**：将 ShipSage 统一数据结构转为平台特有格式
2. **图片处理**：背景色转换、尺寸适配、格式转换、上传到平台
3. **认证管理**：Token 刷新、过期处理
4. **错误处理**：平台特有错误码翻译为统一错误格式
5. **速率控制**：按平台限制做请求排队和重试

### 5.7 图片处理流水线

```
ShipSage 效果图（2400×2400 / PNG / 浅灰底）
    │
    ↓
┌─────────────────────────────────┐
│  Image Processing Pipeline       │
│                                  │
│  1. 背景色转换                   │
│     浅灰(#F5F5F5) → 纯白(#FFF)  │
│     (仅 Amazon/TikTok 主图需要)  │
│                                  │
│  2. 格式转换（如需要）            │
│     PNG → JPG（Shein 场景）      │
│                                  │
│  3. 尺寸适配（如需要）            │
│     当前 2400×2400 满足所有平台   │
│                                  │
│  4. 压缩控制                     │
│     确保 ≤ 平台文件大小限制      │
│     (Shein ≤3MB, TikTok ≤5MB)   │
│                                  │
└──────────────┬──────────────────┘
               │
               ↓
          上传到目标平台
```

---

## 六、卖家端菜单结构更新

加入上架功能后的完整菜单：

```
POD
├── Blanks              轻量版底衫查看
├── Design              设计方案中心
├── Designed Products   POD 商品管理（含上架入口）
└── Channels            平台店铺授权管理（新增）
```

**Channels 页面功能：**
- 查看已授权的平台店铺列表
- 新增平台授权（跳转 OAuth）
- 断开授权
- 查看 Token 状态

---

## 七、实施建议

### 7.1 分阶段实施

| 阶段 | 内容 | 周期 | 说明 |
|------|------|------|------|
| **Phase 1** | Shopify Adapter + 上架向导 + 图片处理 | 3-4 周 | Shopify API 最成熟，先跑通完整流程 |
| **Phase 1** | Channel 授权管理 + 上架记录表 | 含在上述 | 基础设施 |
| **Phase 2** | Amazon Adapter | 3-4 周 | 品类动态字段最复杂，需实现 Product Type 查询 |
| **Phase 3** | TikTok Shop + Etsy Adapter | 3-4 周 | 两个平台可并行开发 |
| **Phase 4** | Shein + Temu Adapter | 2-3 周 | 视 API 审批进度，可能先用中间件方案 |

### 7.2 MVP 最小范围

如果资源有限，**MVP 只做 Shopify + Amazon**，覆盖大部分 POD 卖家的主力渠道。其他平台先提供效果图下载（已有），卖家手动上架。

### 7.3 后续扩展方向

| 方向 | 说明 |
|------|------|
| **库存同步** | POD 商品为按需生产，库存可设为虚拟值；但需要处理订单同步后的库存扣减逻辑 |
| **价格同步** | 支持在 ShipSage 统一调价后同步到各平台 |
| **订单回流** | 各平台订单自动拉入 ShipSage OMS（部分平台已有此能力） |
| **上架模板** | 保存常用的标题/描述/标签模板，批量上架时复用 |
| **多语言** | 支持同一商品上架到不同国家站点时的多语言描述 |

---

## 附录：各平台 API 文档入口

| 平台 | 文档地址 |
|------|---------|
| Shopify | https://shopify.dev/docs/api/admin-graphql |
| Amazon SP-API | https://developer-docs.amazon.com/sp-api/docs/listings-items-api |
| TikTok Shop | https://partner.tiktokshop.com/docv2/page/650b23eef1fd3102b93d2326 |
| Etsy | https://developer.etsy.com/documentation/reference/ |
| Shein | https://open.sheincorp.com/ |
| Temu | https://partner.temu.com/documentation |
