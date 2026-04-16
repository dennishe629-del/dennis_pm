# 核心方案设计草稿 — POD Whatnot 渠道集成

> **文档版本**: v1.0
> **创建日期**: 2026-04-15
> **阶段**: Phase 2 方案架构
> **依赖**: `drafts/2026-04-15-pod-whatnot/pod-whatnot-rdd.md`
> **原则**: 新增 Whatnot 渠道方案，不覆盖原有 POD 主 PRD

---

## 1. 方案定位与总体架构

### 1.1 方案定位

本方案将 Whatnot 定义为 **POD 的新销售渠道**，而不是单独的订单接口。

系统边界如下：

- `POD商品` 仍然是 ShipSage 内部唯一的售卖主数据来源
- Whatnot 只承接“渠道发布、成交回流、物流回写”
- 订单进入 ShipSage 后，继续复用现有 `POD商品 -> 设计方案 -> 印刷文件 -> SD -> WMS`

### 1.2 Whatnot 对象与 ShipSage 对象映射

结合 Whatnot 当前官方 Inventory 架构，推荐映射关系如下：

| ShipSage 对象 | Whatnot 对象 | 设计说明 |
|---------------|--------------|----------|
| `pod_goods` (`POD商品`) | `Product` | 一个 POD 商品代表一个对外售卖款式/设计主题 |
| `pod_good_items` | `ProductVariant` + `Listing` | 每个颜色/尺码销售项直接对应 Whatnot 变体和其唯一在售 Listing |
| `pod_good_items.pod_good_catalog_id` | `ProductVariant.sku` | 用现有销售 SKU 作为 Whatnot 变体 SKU，便于反查 |
| Mockup / 预览图 | ProductVariant mediaSources | 直接复用现有效果图素材 |
| ShipSage 可售量 | Listing inventoryLevel.quantity | 用 publishable qty 推送，不直接等于成品库存 |

> **关键理由**：Whatnot `OrderItem` 可返回 `product / variant / listing`，而 ShipSage POD 最终要命中的是 `pod_good_item`。因此映射必须下沉到变体级，而不能只停留在 `pod_goods`。

### 1.3 总体系统流

```mermaid
flowchart LR
    A[POD商品 / pod_good_items] --> B[Whatnot 发布适配层]
    B --> C[Whatnot Seller API]

    C -->|Product Sold Webhook| D[Whatnot Event Receiver]
    D --> E[Whatnot Order Enricher]
    E --> F[Whatnot 渠道订单暂存]
    F --> G[ERP GT_Transaction 建单]
    G --> H[ShipSage SD流程]
    H --> I[WMS履约]
    I --> J[Tracking 回写任务]
    J --> C
```

### 1.4 数据库归属

| 数据 | 数据库 | 原因 |
|------|--------|------|
| Whatnot 账号、发布映射、事件日志、渠道订单暂存 | APP DB | 渠道接入与运营配置域 |
| 最终订单主数据 | ERP DB | 复用现有 GT_Transaction / SD |
| 仓内执行 | WMS DB | 不新增 Whatnot 专属执行表，直接复用现有履约链路 |

### 1.5 关键架构决策

1. **不改动原 POD 主对象模型**：Whatnot 只新增渠道层表。
2. **先入 APP DB 暂存，再异步建 ERP 单**：保证 Webhook / Query 接入的幂等和审计。
3. **MVP 只支持 Buy It Now**：不承接 Auction / Livestream 管理。
4. **Whatnot 订单启用 carrier 白名单**：仅允许可回写的承运商路径。
5. **库存同步采用单向 publishable qty**：ShipSage 为主，Whatnot 为从。

---

## 2. 实体模型设计

### 2.1 `pod_whatnot_account` — 渠道账号表

> 存储 Whatnot 渠道账号、Token、Secret、Scope 以及连通状态，一个 company 可配置多个 Whatnot 账号。

| 字段名 (En) | 字段名 (Cn) | 类型 (Type) | 必填 | 约束/索引 | 枚举/备注 |
|:-----------|:-----------|:-----------|:-----|:---------|:---------|
| `id` | 主键 | BigInt | Yes | **PK** | 雪花ID |
| `company_id` | 客户ID | Int | Yes | **INDEX** | 租户隔离 |
| `account_name` | 账号名称 | String(100) | Yes | INDEX | 运营自定义 |
| `whatnot_seller_id` | Whatnot卖家ID | String(100) | No | INDEX | 平台侧账号标识 |
| `environment` | 环境 | TinyInt | Yes | INDEX | 1:stage, 2:production |
| `access_token_enc` | Access Token | Text | Yes | - | 加密存储 |
| `refresh_token_enc` | Refresh Token | Text | No | - | 若 OAuth 模式启用则保存 |
| `token_expires_at` | Token过期时间 | DateTime | No | INDEX | - |
| `webhook_secret_enc` | Webhook Secret | Text | Yes | - | 加密存储 |
| `granted_scopes` | 已授予Scope | JSON | Yes | - | 例如 `read:orders` / `write:orders` / `read:customers` / `write:inventory` |
| `status` | 状态 | TinyInt | Yes | INDEX | 10:草稿, 20:待验证, 30:可用, 40:停用, 90:异常 |
| `last_verified_at` | 最近验证时间 | DateTime | No | - | - |
| `last_verify_result` | 最近验证结果 | String(255) | No | - | - |
| `created_at` | 创建时间 | DateTime | Yes | - | - |
| `created_by` | 创建人 | String(50) | Yes | - | - |
| `updated_at` | 更新时间 | DateTime | Yes | - | - |
| `updated_by` | 更新人 | String(50) | Yes | - | - |
| `is_deleted` | 软删除 | Boolean | Yes | - | Default:0 |
| `version` | 乐观锁 | Int | Yes | - | 并发更新Token用 |

**唯一约束**：

- `UNIQUE(company_id, environment, whatnot_seller_id)`

---

### 2.2 `pod_whatnot_publish_profile` — 发布模板表

> 存储 Whatnot 发布所需的渠道模板信息，用于把 ShipSage 内部商品映射到 Whatnot Taxonomy / 价格 / 库存策略。

| 字段名 (En) | 字段名 (Cn) | 类型 (Type) | 必填 | 约束/索引 | 枚举/备注 |
|:-----------|:-----------|:-----------|:-----|:---------|:---------|
| `id` | 主键 | BigInt | Yes | **PK** | 雪花ID |
| `company_id` | 客户ID | Int | Yes | **INDEX** | 租户隔离 |
| `account_id` | 渠道账号ID | BigInt | Yes | **INDEX** | 关联 `pod_whatnot_account.id` |
| `profile_name` | 模板名称 | String(100) | Yes | INDEX | 例：Tee-BIN-US |
| `pod_product_type` | POD产品类型 | String(50) | Yes | INDEX | T-shirt / Hoodie 等 |
| `whatnot_taxonomy_id` | Whatnot类目ID | String(100) | Yes | - | base64(`ProductTaxonomyNode:id`) |
| `listing_mode` | Listing模式 | TinyInt | Yes | - | 10:buy_it_now |
| `currency` | 货币 | String(3) | Yes | - | 默认 USD |
| `price_strategy` | 价格策略 | TinyInt | Yes | - | 10:固定价, 20:销售价加成 |
| `price_value` | 价格参数 | Decimal(20,6) | Yes | - | 固定价格或加成值 |
| `safety_stock` | 安全库存 | Int | Yes | - | 用于 publishable qty 计算 |
| `max_publish_qty` | 最大发布库存 | Int | Yes | - | 默认 999，受 Whatnot 限制 |
| `carrier_whitelist` | 承运商白名单 | JSON | Yes | - | 默认 `["UPS","USPS","FEDEX"]` |
| `attribute_template` | 属性模板 | JSON | No | - | 类目属性预设 |
| `status` | 状态 | TinyInt | Yes | INDEX | 10:草稿, 30:可用, 40:停用 |
| `created_at` | 创建时间 | DateTime | Yes | - | - |
| `created_by` | 创建人 | String(50) | Yes | - | - |
| `updated_at` | 更新时间 | DateTime | Yes | - | - |
| `updated_by` | 更新人 | String(50) | Yes | - | - |
| `is_deleted` | 软删除 | Boolean | Yes | - | Default:0 |
| `version` | 乐观锁 | Int | Yes | - | - |

---

### 2.3 `pod_whatnot_listing` — 渠道商品头映射表

> 一个 ShipSage `POD商品` 在 Whatnot 上的发布主记录，记录 Product 级映射关系。

| 字段名 (En) | 字段名 (Cn) | 类型 (Type) | 必填 | 约束/索引 | 枚举/备注 |
|:-----------|:-----------|:-----------|:-----|:---------|:---------|
| `id` | 主键 | BigInt | Yes | **PK** | 雪花ID |
| `company_id` | 客户ID | Int | Yes | **INDEX** | - |
| `account_id` | 渠道账号ID | BigInt | Yes | **INDEX** | 关联账号 |
| `publish_profile_id` | 发布模板ID | BigInt | Yes | **INDEX** | 关联模板 |
| `pod_good_id` | POD商品ID | BigInt | Yes | **INDEX** | 关联 `pod_goods.id` |
| `pod_good_no` | POD商品编号 | String(50) | Yes | INDEX | 冗余快照 |
| `whatnot_product_id` | Whatnot Product ID | String(100) | No | UNIQUE | 发布成功后回填 |
| `whatnot_external_id` | 外部幂等ID | String(100) | Yes | UNIQUE | 例如 `SS_PODGOOD_{company_id}_{pod_good_id}` |
| `title_snapshot` | 标题快照 | String(255) | Yes | - | 发布时标题 |
| `description_snapshot` | 描述快照 | Text | Yes | - | 发布时描述 |
| `mockup_snapshot` | 素材快照 | JSON | Yes | - | 发布用图片 |
| `publish_status` | 发布状态 | TinyInt | Yes | INDEX | 10:草稿, 20:发布中, 30:已发布, 40:已下架, 90:失败 |
| `last_publish_task_no` | 最近任务号 | String(50) | No | INDEX | 对应同步日志 |
| `last_published_at` | 最近发布时间 | DateTime | No | - | - |
| `last_error_message` | 最近错误 | String(500) | No | - | - |
| `created_at` | 创建时间 | DateTime | Yes | - | - |
| `created_by` | 创建人 | String(50) | Yes | - | - |
| `updated_at` | 更新时间 | DateTime | Yes | - | - |
| `updated_by` | 更新人 | String(50) | Yes | - | - |
| `is_deleted` | 软删除 | Boolean | Yes | - | Default:0 |
| `version` | 乐观锁 | Int | Yes | - | - |

**唯一约束**：

- `UNIQUE(company_id, account_id, pod_good_id)`
- `UNIQUE(company_id, whatnot_product_id)`

---

### 2.4 `pod_whatnot_listing_item` — 渠道变体映射表

> 记录 Whatnot `ProductVariant / Listing` 与 ShipSage `pod_good_item` 的一一映射，是订单命中的核心表。

| 字段名 (En) | 字段名 (Cn) | 类型 (Type) | 必填 | 约束/索引 | 枚举/备注 |
|:-----------|:-----------|:-----------|:-----|:---------|:---------|
| `id` | 主键 | BigInt | Yes | **PK** | 雪花ID |
| `company_id` | 客户ID | Int | Yes | **INDEX** | - |
| `listing_id` | 渠道商品头ID | BigInt | Yes | **INDEX** | 关联 `pod_whatnot_listing.id` |
| `pod_good_item_id` | POD商品销售项ID | BigInt | Yes | **INDEX** | 关联 `pod_good_items.id` |
| `pod_good_catalog_id` | 销售SKU Catalog ID | Int | Yes | **INDEX** | 现有销售 SKU |
| `base_catalog_id` | 底衫SKU Catalog ID | Int | Yes | **INDEX** | 库存与履约来源 |
| `color_label` | 颜色 | String(50) | Yes | - | 快照 |
| `size_code` | 尺码 | String(20) | Yes | - | 快照 |
| `whatnot_variant_id` | Whatnot Variant ID | String(100) | No | UNIQUE | - |
| `whatnot_listing_id` | Whatnot Listing ID | String(100) | No | UNIQUE | - |
| `whatnot_variant_sku` | Whatnot Variant SKU | String(100) | Yes | INDEX | 默认使用 `pod_good_catalog_id` 对应销售 SKU |
| `published_qty` | 最近发布库存 | Int | Yes | - | 最近一次推送的数量 |
| `qty_sync_status` | 库存同步状态 | TinyInt | Yes | INDEX | 10:待同步, 20:同步中, 30:正常, 90:失败 |
| `publish_status` | 变体发布状态 | TinyInt | Yes | INDEX | 20:发布中, 30:已发布, 90:失败 |
| `last_qty_synced_at` | 最近库存同步时间 | DateTime | No | - | - |
| `created_at` | 创建时间 | DateTime | Yes | - | - |
| `created_by` | 创建人 | String(50) | Yes | - | - |
| `updated_at` | 更新时间 | DateTime | Yes | - | - |
| `updated_by` | 更新人 | String(50) | Yes | - | - |
| `is_deleted` | 软删除 | Boolean | Yes | - | Default:0 |
| `version` | 乐观锁 | Int | Yes | - | 库存同步并发控制 |

**唯一约束**：

- `UNIQUE(company_id, pod_good_item_id, listing_id)`
- `UNIQUE(company_id, whatnot_listing_id)`
- `UNIQUE(company_id, whatnot_variant_id)`

---

### 2.5 `pod_whatnot_event_log` — 事件日志表

> 记录 Whatnot Webhook 接收情况及处理结果，保证幂等、重试与审计。

| 字段名 (En) | 字段名 (Cn) | 类型 (Type) | 必填 | 约束/索引 | 枚举/备注 |
|:-----------|:-----------|:-----------|:-----|:---------|:---------|
| `id` | 主键 | BigInt | Yes | **PK** | 雪花ID |
| `company_id` | 客户ID | Int | Yes | **INDEX** | - |
| `account_id` | 渠道账号ID | BigInt | Yes | **INDEX** | - |
| `topic` | 事件主题 | String(50) | Yes | INDEX | `product/sold` / `listing/updated` 等 |
| `delivery_key` | 幂等键 | String(150) | Yes | UNIQUE | 优先用事件ID；无则退化为 topic+object_id+payload_hash |
| `signature_valid` | 验签结果 | Boolean | Yes | INDEX | - |
| `payload_raw` | 原始报文 | Text | Yes | - | 脱敏存储 |
| `related_whatnot_order_id` | Whatnot订单ID | String(100) | No | INDEX | 若 payload 内可解析则记录 |
| `process_status` | 处理状态 | TinyInt | Yes | INDEX | 10:已接收, 20:处理中, 30:成功, 40:忽略, 90:失败 |
| `retry_count` | 重试次数 | Int | Yes | - | 默认0 |
| `error_message` | 错误信息 | String(500) | No | - | - |
| `processed_at` | 处理时间 | DateTime | No | - | - |
| `created_at` | 创建时间 | DateTime | Yes | - | 接收时间 |
| `created_by` | 创建人 | String(50) | Yes | - | system |
| `updated_at` | 更新时间 | DateTime | Yes | - | - |
| `updated_by` | 更新人 | String(50) | Yes | - | system |
| `is_deleted` | 软删除 | Boolean | Yes | - | Default:0 |
| `version` | 乐观锁 | Int | Yes | - | - |

---

### 2.6 `pod_whatnot_order` — 渠道订单头表

> Whatnot 订单先落 APP DB 暂存层，再异步创建 ERP 订单，保证与外部平台交互的幂等和可追溯。

| 字段名 (En) | 字段名 (Cn) | 类型 (Type) | 必填 | 约束/索引 | 枚举/备注 |
|:-----------|:-----------|:-----------|:-----|:---------|:---------|
| `id` | 主键 | BigInt | Yes | **PK** | 雪花ID |
| `company_id` | 客户ID | Int | Yes | **INDEX** | - |
| `account_id` | 渠道账号ID | BigInt | Yes | **INDEX** | - |
| `whatnot_order_id` | Whatnot订单ID | String(100) | Yes | UNIQUE | 平台主键 |
| `whatnot_order_status` | 平台订单状态 | String(30) | Yes | INDEX | PENDING / CREATED / PROCESSING / COMPLETED / CANCELLED / FAILED |
| `sales_channel` | 销售渠道 | String(50) | No | - | Whatnot返回值快照 |
| `shipping_address_json` | 收件地址 | JSON | No | - | 需 `read:customers` / `read:customer` 相关权限 |
| `subtotal_amount` | 商品小计 | Decimal(20,6) | No | - | - |
| `shipping_amount` | 运费 | Decimal(20,6) | No | - | - |
| `tax_amount` | 税费 | Decimal(20,6) | No | - | - |
| `total_amount` | 订单总额 | Decimal(20,6) | No | - | - |
| `erp_order_id` | ERP订单号 | String(100) | No | INDEX | 对应 GT_Transaction.order_id |
| `erp_create_status` | ERP建单状态 | TinyInt | Yes | INDEX | 10:待补全, 20:待建单, 30:已建单, 90:失败 |
| `business_status` | 业务状态 | TinyInt | Yes | INDEX | 10:已接收, 20:已补全, 30:已映射, 40:ERP已创建, 50:待回写Tracking, 60:已完成, 90:人工处理 |
| `last_error_message` | 最近错误 | String(500) | No | - | - |
| `created_at` | 创建时间 | DateTime | Yes | - | - |
| `created_by` | 创建人 | String(50) | Yes | - | system |
| `updated_at` | 更新时间 | DateTime | Yes | - | - |
| `updated_by` | 更新人 | String(50) | Yes | - | system |
| `is_deleted` | 软删除 | Boolean | Yes | - | Default:0 |
| `version` | 乐观锁 | Int | Yes | - | ERP建单并发控制 |

---

### 2.7 `pod_whatnot_order_item` — 渠道订单明细表

> 虽然 Whatnot 当前文档说明“一个订单当前只有一个 item”，但这里仍然按子表建模，避免未来平台结构变化导致返工。

| 字段名 (En) | 字段名 (Cn) | 类型 (Type) | 必填 | 约束/索引 | 枚举/备注 |
|:-----------|:-----------|:-----------|:-----|:---------|:---------|
| `id` | 主键 | BigInt | Yes | **PK** | 雪花ID |
| `company_id` | 客户ID | Int | Yes | **INDEX** | - |
| `order_id` | 渠道订单头ID | BigInt | Yes | **INDEX** | 关联 `pod_whatnot_order.id` |
| `whatnot_order_item_id` | 平台订单明细ID | String(100) | Yes | UNIQUE | - |
| `whatnot_product_id` | Whatnot Product ID | String(100) | No | INDEX | - |
| `whatnot_variant_id` | Whatnot Variant ID | String(100) | No | INDEX | - |
| `whatnot_listing_id` | Whatnot Listing ID | String(100) | No | INDEX | - |
| `quantity` | 数量 | Int | Yes | - | 当前平台通常为单 item |
| `unit_price` | 单价 | Decimal(20,6) | No | - | - |
| `subtotal_amount` | 小计 | Decimal(20,6) | No | - | - |
| `is_pickup` | 是否自提 | Boolean | Yes | - | 默认 false |
| `pod_good_item_id` | POD销售项ID | BigInt | No | INDEX | 映射成功后回填 |
| `pod_good_catalog_id` | 销售SKU Catalog ID | Int | No | INDEX | - |
| `mapping_status` | 映射状态 | TinyInt | Yes | INDEX | 10:待映射, 30:已映射, 90:失败 |
| `mapping_error_message` | 映射错误 | String(500) | No | - | - |
| `created_at` | 创建时间 | DateTime | Yes | - | - |
| `created_by` | 创建人 | String(50) | Yes | - | system |
| `updated_at` | 更新时间 | DateTime | Yes | - | - |
| `updated_by` | 更新人 | String(50) | Yes | - | system |
| `is_deleted` | 软删除 | Boolean | Yes | - | Default:0 |
| `version` | 乐观锁 | Int | Yes | - | - |

---

### 2.8 `pod_whatnot_sync_log` — 渠道同步日志表

> 统一记录发布、库存同步、Tracking 回写等主动调用 Whatnot API 的结果。

| 字段名 (En) | 字段名 (Cn) | 类型 (Type) | 必填 | 约束/索引 | 枚举/备注 |
|:-----------|:-----------|:-----------|:-----|:---------|:---------|
| `id` | 主键 | BigInt | Yes | **PK** | 雪花ID |
| `company_id` | 客户ID | Int | Yes | **INDEX** | - |
| `account_id` | 渠道账号ID | BigInt | Yes | **INDEX** | - |
| `sync_type` | 同步类型 | TinyInt | Yes | INDEX | 10:发布, 20:库存, 30:订单补全, 40:tracking |
| `biz_id` | 业务主键 | String(100) | Yes | INDEX | listing_id / order_id 等 |
| `request_payload` | 请求报文 | Text | Yes | - | 脱敏存储 |
| `response_payload` | 响应报文 | Text | No | - | 脱敏存储 |
| `status` | 状态 | TinyInt | Yes | INDEX | 10:待执行, 20:执行中, 30:成功, 40:可重试失败, 90:最终失败 |
| `retry_count` | 重试次数 | Int | Yes | - | - |
| `error_message` | 错误信息 | String(500) | No | - | - |
| `created_at` | 创建时间 | DateTime | Yes | - | - |
| `created_by` | 创建人 | String(50) | Yes | - | system |
| `updated_at` | 更新时间 | DateTime | Yes | - | - |
| `updated_by` | 更新人 | String(50) | Yes | - | system |
| `is_deleted` | 软删除 | Boolean | Yes | - | Default:0 |
| `version` | 乐观锁 | Int | Yes | - | - |

---

## 3. ER 关系图

```mermaid
erDiagram
    pod_whatnot_account ||--o{ pod_whatnot_publish_profile : owns
    pod_whatnot_account ||--o{ pod_whatnot_listing : publishes
    pod_whatnot_account ||--o{ pod_whatnot_event_log : receives
    pod_whatnot_account ||--o{ pod_whatnot_order : receives
    pod_whatnot_account ||--o{ pod_whatnot_sync_log : executes

    pod_whatnot_publish_profile ||--o{ pod_whatnot_listing : applies
    pod_whatnot_listing ||--o{ pod_whatnot_listing_item : contains
    pod_whatnot_order ||--o{ pod_whatnot_order_item : contains

    pod_goods ||--o{ pod_whatnot_listing : mapped_to
    pod_good_items ||--o{ pod_whatnot_listing_item : mapped_to
    pod_good_items ||--o{ pod_whatnot_order_item : matched_by
```

**跨库关系说明**：

- `pod_whatnot_order` / `pod_whatnot_order_item` 只存 APP DB 暂存数据
- 最终 ERP 建单后，用 `erp_order_id` 与 ERP `GT_Transaction.order_id` 关联
- 不允许跨库 JOIN，详情页通过服务层聚合

---

## 4. 核心流程

### 4.1 发布流程：`POD商品` -> Whatnot BIN 商品

```mermaid
flowchart TD
    A[运营选择 POD商品] --> B[选择 Whatnot 账号 + 发布模板]
    B --> C{发布前校验}

    C --> C1{账号可用且已有权限?}
    C1 -- 否 --> C1a[阻断: 账号未就绪]
    C1 -- 是 --> C2

    C2{POD商品状态有效?}
    C2 -- 否 --> C2a[阻断: 商品未激活或无设计方案]
    C2 -- 是 --> C3

    C3{是否有 Mockup / 标题 / 描述 / 价格?}
    C3 -- 否 --> C3a[阻断: 素材不完整]
    C3 -- 是 --> C4

    C4[组装 ProductInput]
    C4 --> C5[按 pod_good_items 组装 ProductVariantInput + ListingInput]
    C5 --> C6[调用 Whatnot productCreate 或 productVariantCreate]
    C6 --> C7[记录 Product / Variant / Listing ID 映射]
    C7 --> C8[若需要显式发布，则调用 listingPublish]
    C8 --> C9[写入 pod_whatnot_listing / listing_item]
    C9 --> C10[计算 publishable qty]
    C10 --> C11[调用 listingAdjustQuantity]
    C11 --> C12[状态=已发布]
```

#### 发布关键规则

1. **MVP 只创建 Buy It Now Listing**  
   `ListingInput.buyItNow.price` 使用 Whatnot `MoneyInput`，金额单位是“分”。

2. **一个 `pod_good_item` 对应一个 Whatnot Listing**  
   因 Whatnot 当前限制为“一个 `ProductVariant` 只能有一个 Listing”，因此不支持同一销售项在同一账号下多 Listing 并存。

3. **使用现有销售 SKU 作为 Whatnot Variant SKU**  
   便于订单回流时直接命中 `pod_good_item`。

4. **发布库存使用 publishable qty 而不是 finished goods 库存**  
   推荐公式：

```text
publishable_qty = min(max(qty_available - safety_stock, 0), max_publish_qty)
```

其中：

- `qty_available` 来源于底衫/空白品库存
- `safety_stock` 来源于发布模板
- `max_publish_qty` 默认 999

### 4.2 接单流程：Whatnot 成交 -> ShipSage 建单 -> POD 履约

```mermaid
flowchart TD
    A[Whatnot product/sold webhook] --> B[ShipSage Webhook Receiver]
    B --> C{验签}
    C -- 否 --> C1[记录失败日志, 返回非200]
    C -- 是 --> D[写 pod_whatnot_event_log]
    D --> E[快速返回200]
    E --> F[异步订单补全任务]

    F --> G{Webhook中是否带稳定 order id?}
    G -- 是 --> H[调用 order(id) 查询订单]
    G -- 否 --> I[按 createdAt watermark 拉取近期 orders 兜底]

    H --> J[写 pod_whatnot_order / order_item]
    I --> J

    J --> K[根据 listing_id / variant_id 命中 pod_whatnot_listing_item]
    K --> L{是否命中 pod_good_item?}
    L -- 否 --> L1[状态=人工处理, 通知运营]
    L -- 是 --> M[创建 ERP 订单数据]
    M --> N[写 GT_Transaction, trx_site_id=WHATNOT]
    N --> O[进入现有 POD 匹配与 SD流程]
    O --> P[WMS履约]
```

#### 接单关键规则

1. **Webhook 只负责触发，不直接信任为完整订单源**  
   因为履约所需的地址、订单状态、订单明细能力主要体现在 `Order / OrderItem` schema 上。

2. **命中优先级**

```text
whatnot_listing_id -> pod_whatnot_listing_item
若无 listing_id，则 whatnot_variant_id -> pod_whatnot_listing_item
若仍无，则 variant_sku -> pod_good_catalog_id
全部失败 -> 人工处理
```

3. **ERP 建单规则**

- `order_id`：使用 Whatnot order id
- `trx_site_id`：新增/约定为 `WHATNOT`
- 一条 Whatnot order item 对应一条 GT_Transaction
- 若未来 Whatnot 订单支持多 item，则一个 order 产生多条 GT_Transaction

4. **POD 命中不走模糊匹配**

因为 Whatnot 发布前已经建立 `listing_item -> pod_good_item` 映射，所以接单后应直接命中，不再依赖 SKU 文本模糊识别。

### 4.3 Tracking 回写流程

```mermaid
flowchart TD
    A[ERP订单发货并产生 tracking] --> B{来源 = Whatnot?}
    B -- 否 --> B1[结束]
    B -- 是 --> C[读取 pod_whatnot_order]
    C --> D{carrier 是否在白名单内?}
    D -- 否 --> D1[状态=人工处理, 通知运营]
    D -- 是 --> E[调用 addTrackingCode]
    E --> F{成功?}
    F -- 是 --> G[pod_whatnot_order 置为已完成]
    F -- 否 --> H[写 pod_whatnot_sync_log 并重试]
```

#### Tracking 关键规则

1. Whatnot 当前 `addTrackingCode` 仅接受 `USPS / UPS / FEDEX`
2. 因此 Whatnot 渠道订单在 SD 路由时必须增加 **carrier 白名单过滤**
3. 若最终履约渠道不在白名单内，订单不能自动回写，必须进入异常队列

### 4.4 库存同步流程

```mermaid
flowchart TD
    A[发布成功] --> D[计算 publishable qty]
    B[Whatnot订单创建成功] --> D
    C[底衫库存变动] --> D
    D --> E[比较上次 published_qty]
    E -->|无变化| F[结束]
    E -->|有变化| G[调用 listingAdjustQuantity]
    G --> H{成功?}
    H -->|是| I[更新 published_qty]
    H -->|否| J[写同步失败日志并重试]
```

#### 库存同步关键规则

- 单向同步：ShipSage -> Whatnot
- 只同步可售量，不同步 WMS 明细库存
- 需要节流，避免触发 10 req/s 全局建议阈值
- 批量场景优先使用 Whatnot bulk operation

---

## 5. 深度风险探测报告

| 风险维度 | 场景描述 | 风险等级 | 建议解决方案 |
|:---------|:---------|:---------|:-----------|
| **外部依赖** | Whatnot 官方当前不接受新接入申请，开发完成也无法联调 | **P0** | 项目立项前先确认已有准入资格；若无资格，则本期只做数据层预埋和方案评审 |
| **权限/范围** | 账号仅拿到 `read:orders`，没有 `read:customers`，无法拿到地址 | **P0** | 接入前校验必备 scope；账号验证不通过则禁止启用 |
| **承运商兼容** | ShipSage 路由出 UPS/USPS/FedEx 以外渠道，Tracking 无法回写 | **P0** | Whatnot 渠道订单启用 carrier 白名单；不满足时进人工处理 |
| **幂等性** | Webhook 重复推送导致重复建单 | **P0** | `pod_whatnot_event_log.delivery_key` 唯一约束 + `whatnot_order_id` 唯一约束 + ERP 建单前二次判重 |
| **数据一致性** | APP 暂存订单成功，但 ERP 建单失败，订单悬空 | **P0** | 渠道订单采用 staged 状态机；失败可重试，不允许直接丢弃 |
| **发布一致性** | Whatnot Product 创建成功，但本地映射未写入，后续订单无法命中 | **P0** | 发布结果落库与状态更新必须在同一事务；异常则标记“发布不一致”并禁止启用 |
| **库存超卖** | publishable qty 直接取空白品可售库存，未扣安全库存导致超卖 | **P1** | 使用 publish profile 的 `safety_stock`；大促可临时提高 |
| **速率限制** | 批量发布或频繁库存同步打爆 Whatnot 速率限制 | **P1** | 单账号限流；优先 bulk operations；变更合并后再推送 |
| **时序问题** | `product/sold` webhook 先到，但订单查询尚未可见 | **P1** | 订单补全任务采用延迟重试策略，如 30s/2m/5m |
| **模型变化** | Whatnot 当前“1 order 仅 1 item”未来改变，单表设计失效 | **P1** | 现在就按主子表设计 `order / order_item`，避免未来返工 |
| **字段兼容** | Whatnot 文档中 `read:customer` / `read:customers` 存在口径不一致 | **P1** | 以实际 token scopes 为准，连通测试阶段固化校验逻辑 |
| **内容合规** | 发布素材或描述不符合 Whatnot 类目要求，导致发布失败 | **P2** | 发布模板增加 taxonomy/属性预校验；失败日志回显 |
| **人工误操作** | 运营修改了已发布映射的 `pod_good_item`，导致订单回流错配 | **P2** | 已发布映射锁定核心字段；修改需走复制/重新发布流程 |

---

## 6. 与现有 ShipSage 业务规则的对齐

### 6.1 多货主隔离

- 所有新表均包含 `company_id`
- 所有查询都必须按 `company_id + account_id` 过滤

### 6.2 库存口径

- Whatnot 发布库存来源于空白品 `qty_available`
- 严禁直接把 `qty_on_hand / qty_allocated / qty_hold / qty_frozen` 当作可售库存

### 6.3 标准出库流程

- Whatnot 订单进入 ERP 后，仍然走标准 SD：
  `Confirm -> Group -> CreateVariation -> ValidateAddress -> RateVariation -> AllocateInventory -> AutoSelectWarehouse -> CreateShipment -> Label -> SyncToWMS`
- 不允许为 Whatnot 订单新开旁路履约流程

### 6.4 异常闭环

以下场景必须进异常队列而不是静默失败：

- 账号 scope 不足
- 发布失败
- 订单未命中 `pod_good_item`
- Tracking 回写失败
- Carrier 不兼容

---

## 7. Checkpoint — 方案闭环确认

- [x] 方案不覆盖原有 POD 主 PRD，只新增 Whatnot 渠道层
- [x] 明确了 Whatnot 与 `POD商品 / pod_good_items` 的映射方式
- [x] 明确了 APP DB 暂存 -> ERP 建单 -> 现有 SD/WMS 的路径
- [x] 明确了发布、接单、Tracking、库存同步四条核心流程
- [x] 明确了 carrier 白名单和 scope 校验两个 P0 约束
- [x] 输出了实体模型、ER 图、风险探测

**下一步建议**：

1. 先确认 Whatnot API 资格和已授予 scope
2. 若资格已具备，可进入 Phase 3 输出正式 PRD
3. 若资格未具备，建议先评审并冻结方案，待外部准入恢复后快速落地

---

## 8. 参考资料

- Whatnot Seller API Introduction: https://developers.whatnot.com/docs/getting-started/introduction
- Whatnot Authentication: https://developers.whatnot.com/docs/getting-started/authentication
- Whatnot Rate Limits: https://developers.whatnot.com/docs/getting-started/rate-limits
- Whatnot Webhooks: https://developers.whatnot.com/docs/getting-started/webhooks
- Whatnot Inventory Model: https://developers.whatnot.com/docs/information/inventory
- Whatnot Orders Query: https://developers.whatnot.com/docs/queries/orders
- Whatnot Order Type: https://developers.whatnot.com/docs/types/Order
- Whatnot OrderItem Type: https://developers.whatnot.com/docs/types/OrderItem
- Whatnot ProductInput: https://developers.whatnot.com/docs/types/ProductInput
- Whatnot ProductVariantInput: https://developers.whatnot.com/docs/types/ProductVariantInput
- Whatnot ListingInput: https://developers.whatnot.com/docs/types/ListingInput
- Whatnot BuyItNowInput: https://developers.whatnot.com/docs/types/BuyItNowInput
- Whatnot MoneyInput: https://developers.whatnot.com/docs/types/MoneyInput
- Whatnot InventoryLevelInput: https://developers.whatnot.com/docs/types/InventoryLevelInput
- Whatnot addTrackingCode: https://developers.whatnot.com/docs/types/AddTrackingCodeInput
- Whatnot listingAdjustQuantity: https://developers.whatnot.com/docs/mutations/listingAdjustQuantity
- Whatnot ProductCategoryInput: https://developers.whatnot.com/docs/types/ProductCategoryInput
- Whatnot Bulk Imports: https://developers.whatnot.com/docs/bulk-operations/imports
