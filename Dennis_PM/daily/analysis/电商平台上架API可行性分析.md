# 电商平台上架 API 可行性分析

> 分析日期：2026-04-02
> 目的：评估 ShipSage POD 商品能否通过 API 直接上架到 Temu / Shopify / Amazon / TikTok Shop / Etsy / Shein

---

## 总览

| 平台 | API 支持 | 接口名称 | 可行性 | 实现难度 | 核心前置条件 |
|---|---|---|---|---|---|
| **Temu** | ✅ 已有 | Partner Platform API | **确定可行** | 中 | 店铺授权（OAuth） |
| **Shopify** | ✅ 完整 | `productCreate` GraphQL Admin API | **确定可行** | 低 | OAuth 授权 |
| **Amazon** | ✅ 完整 | SP-API `Listings Items API` | **确定可行** | 高 | 品牌授权 + UPC/EAN |
| **TikTok Shop** | ✅ 有限制 | `POST /v2/localservice/saas/product/save/` | **可行（有条件）** | 高 | 店铺入驻 + QPS 限制 |
| **Etsy** | ✅ 完整 | `createDraftListing` Open API v3 | **可行（有平台限制）** | 中 | `listings_w` Scope + 品类合规 |
| **Shein** | ⚠️ 有 | OpenAPI Platform | **可行（门槛极高）** | 极高 | 资质审核 + 产品认证 + 样品审核 |

---

## 一、Shopify — ✅ 确定可行

### 接口详情
- GraphQL Admin API `productCreate` mutation（REST Admin API 已于 2024-10-01 废弃，新 App 必须用 GraphQL）
- 2026 最新版本：`2026-04`

### 支持的操作
- 创建产品（含多属性变体：颜色/尺码）
- 上传媒体文件（图片/视频）
- 设置价格、描述、vendor
- 创建后默认**未发布**，需额外调用 `publishablePublish` 发布

### 关键字段
```graphql
title, descriptionHtml, vendor, productType
variants: { price, sku, inventoryQuantity, weight }
images: [{ url }]
```

### 对接前提
- 卖家已在 Shopify 店铺授权 OAuth
- 需要 `write_products` 权限范围

### ShipSage 已有能力
- Shopify 店铺授权体系已在（git status 中有 `shopify-app` 目录）
- 对接难度最低，可复用现有授权机制

---

## 二、Amazon — ✅ 确定可行（有复杂度）

### 接口详情
- Selling Partner API (SP-API) — `Listings Items API` v2021-08-01
- 核心端点：`POST /listings/2021-08-01/items`

### 支持的操作
- 创建/全量更新 listings（含变体）
- 批量操作支持
- 提交图片 attribute
- 错误预览（`summarizeIssues`）

### 关键前置条件（难点）

| 条件 | 说明 |
|---|---|
| **GTIN 要求** | 必须提供 UPC（美国）/ EAN（欧洲）等 GTIN；需从 GS1 购买 |
| **品牌授权** | 大多数品类需要 Brand Registry 才能创建新 ASIN |
| **商品类型定义** | 必须从 `Product Type Definitions API` 获取对应品类的 JSON Schema |
| **审核延迟** | 新 ASIN 创建后需通过 Amazon 审核（1小时~数天） |
| **账号资质** | 需要已认证的 Amazon Seller Central 账号（Professional Plan） |

### 常见错误
- **Error 8572**: UPC/EAN 与商品不匹配，可能导致账号 ASIN 创建权限被吊销
- **Error 8566**: 商品数据不符合 ASIN 创建条件，需验证 GTIN 注册信息

### ShipSage 对接难点
- POD 产品的 UPC/EAN 是最难解决的问题——每个 POD 商品（颜色+尺码组合）理论上需要独立 UPC，GS1 购买成本较高
- **变通方案**：可先以 "generic" 或使用现有品牌资质上架；或申请 GTIN 豁免（部分品类允许）

---

## 三、TikTok Shop — ✅ 可行（有条件限制）

### 接口详情
- `POST https://open.tiktokapis.com/v2/localservice/saas/product/save/`
- QPS 限制：20 queries/second

### 支持的操作
- 创建产品（含名称、图片、价格、库存）
- 设置多语言（`I18nText`）
- 设置分类（`category_id` 必须从接口获取）

### 必须提供的字段
```json
merchant_id, third_product_id, category_id,
product_name, image_list, origin_amount, actual_amount,
local_currency, stock_info, sold_time_type
```

### 关键限制
- 只能创建到**特定商户（merchant）**下，需先完成商家入驻和店铺绑定
- 目前仅支持 type=2（团购优惠券类型），**普通实物商品的产品创建能力存在不确定性**
- API 能力可能因地区（US/EU/UK）而异

### 建议
深入调研 TikTok Shop Partner Center API 文档，确认实物商品创建接口是否正式开放

---

## 四、Etsy — ✅ 可行（有平台政策限制）

### 接口详情
- `POST https://api.etsy.com/v3/application/shops/{shop_id}/listings`
- API 版本：v3（v2 将于 2026 年底完全停用）
- Rate limit：10 requests/second

### 支持的操作
- 创建 Listing（含标题/描述/价格/图片/变体/物流）
- 设置分类（`taxonomy_id`）
- 设置为 draft 或 active

### 关键限制
- **Etsy 平台定位**：要求商品必须为"自制、手工挑选或 Vintage"，**转售大规模工业化生产的商品被禁止**
- POD（按需印刷）T恤 理论上可以（如果设计是原创的），但需符合 Etsy Creativity Standards
- Listing 创建时至少需要 1 张图片，缺少图片时自动为 draft 状态

### ShipSage 对接注意点
- POD 商品上架 Etsy 前，卖家需自行确保符合 Etsy 政策
- ShipSage 系统层面可以做 API 对接，但**合规风险需卖家自担**

---

## 五、Shein — ⚠️ 可行（门槛极高）

### 接口详情
- 官方 Developer Platform：`https://open.sheincorp.com/en`
- 提供 OAuth 2.0 + OpenAPI + 官方 Java/JS SDK

### 对接流程（5 步）
1. 申请开发者账号
2. 创建 Application
3. 申请审核
4. 授权集成
5. 解决方案集成

### 2026 年门槛（极高）

| 条件 | 要求 |
|---|---|
| **预审** | 5-7 个工作日：营业执照、进出口资质、3个月产能证明 |
| **产品认证** | 10-14 天：每个 SKU 必须通过 Shein Product Integrity Protocol |
| **样品审核** | 2026 年已改为数字化 3D 扫描上传，但门槛仍然很高 |
| **实验室检测** | 需提供 PFAS/重金属/甲醛等检测报告（ISO 3758:2023） |
| **最低注册资本** | 供应商需 ≥100 万人民币 |

### 结论
- 从技术层面 Shein 有 OpenAPI，可以做 Product Management
- 但**商业门槛过高**（实体样品认证、实验室检测），不适合作为 POD 商品的通用上架渠道
- **建议列为远期目标**，或仅对接 Shein 有认证资质的卖家

---

## 六、Temu — ✅ 已实现（待确认实现方式）

> **待确认**：PRD 中 Temu 是"效果图下载"还是"API 直接上架"？
> - 当前 PRD 中预览下载页面支持"TEMU 规格"图片下载
- Temu Partner Platform API 支持产品信息管理（读写）、库存同步

---

## 推荐接入顺序

```
第一优先级（技术简单 + 用户价值大）
┌─────────────────────────────────────┐
│  Shopify   ← 复用现有授权，开发量小  │
│  Temu      ← 已部分实现，补全 API    │
└─────────────────────────────────────┘

第二优先级（有价值但有挑战）
┌─────────────────────────────────────┐
│  Amazon    ← 需要解决 UPC/EAN 资质   │
│  TikTok   ← 确认实物商品 API 开放度 │
│  Etsy     ← 平台合规性需卖家自审     │
└─────────────────────────────────────┘

远期目标（视业务需要）
┌─────────────────────────────────────┐
│  Shein     ← 门槛极高，单独评估      │
└─────────────────────────────────────┘
```

## 关键待确认事项

1. **Temu 当前实现方式**：PRD 中是"下载效果图"还是"API 直接上架"？需要明确是下载后手动上架，还是通过 API 直接创建 Listing
2. **Shopify App 复用**：git status 中已有 `shopify-app` 目录，现有授权体系能否直接复用？
3. **Amazon UPC 方案**：是否采用 GTIN 豁免（部分品类允许无 UPC 上架）？
4. **TikTok API 范围**：实物 POD 商品创建接口是否对 Partner 开放？
