# POD 商品上架功能设计方案

> **用途**：补充 ShipSage POD 在“生成素材之后如何对接电商平台上架”的产品与技术方案。  
> **定位**：独立方案稿，用于产品/技术评审，不直接替代主 PRD。  
> **关联文档**：
> - `6-PRD-20260402-v6-ShipSage-卖家设计器-简化版.md`
> - `10-POD-优化方案-v1.md`
> - `6-POD-操作指导手册.md`
> **创建日期**：2026-04-14
> **结论日期口径**：基于 2026-04-14 可访问到的各平台官方公开资料

---

## 一、背景与目标

当前主 PRD 在“场景一：卖家准备 POD 商品并上架”中，口径仍然是：

- 卖家在 ShipSage 生成效果图
- 卖家下载效果图
- 卖家手动到平台创建 Listing

这条链路适合 MVP 起步，但如果 ShipSage 要把 POD 做成真正的卖家工作台，仅提供“下载素材”还不够，后续必须补齐：

- 店铺授权连接
- 平台商品字段映射
- 平台图片合规校验
- 草稿上架 / 发布上架
- 上架结果回写与失败修复

因此，本方案要回答两个问题：

1. 六个平台是否都适合做“完全自动上架”
2. ShipSage 的商品上架功能应该如何设计，才能兼容平台差异而不把系统做死

---

## 二、方案结论

### 2.1 总体结论

六个平台不适合按“同一套固定字段 + 一键同步”硬做，建议采用**分层接入**：

- **A 类：标准开放平台，优先做全自动**
  - Shopify
  - Amazon
  - Etsy
  - TikTok Shop
- **B 类：受限平台，先做半自动 / 插件式接入**
  - SHEIN
  - Temu

原因不是业务不重要，而是 **2026-04-14 时点公开可见的官方资料差异很大**：

- Shopify / Amazon / Etsy：公开 API、字段模型、权限模型都较成熟
- TikTok Shop：公开资料足够支撑一期设计，但类目规则和区域差异较强
- SHEIN / Temu：官方公开页面能证明其支持 Marketplace / Partner 接入，但公开可见的数据字典、图片硬规范、商品创建接口细节明显不足，更像“登录卖家中心或合作伙伴后才能拿到完整规则”

### 2.2 产品落地结论

ShipSage 不建议直接做“六平台统一发布页”，而是应拆成三层：

1. **POD 商品中心**
   - 维护 ShipSage 内部标准商品模型
2. **渠道连接中心**
   - 管理店铺授权、站点、类目映射、品牌资质、发布权限
3. **渠道发布中心**
   - 生成平台草稿、校验字段、提交发布、回写平台商品 ID / 错误信息

---

## 三、平台接入分层建议

| 平台 | 官方公开接入成熟度 | 建议接入级别 | 建议一期能力 |
|------|------------------|--------------|--------------|
| Shopify | 高 | P0 | 全自动创建产品、变体、媒体、发布 |
| Amazon | 高 | P0 | 全自动创建/更新 Listing，但按 marketplace + product type 动态校验 |
| TikTok Shop | 中高 | P0 | 全自动发布草稿/商品，强依赖类目规则接口 |
| Etsy | 高 | P0 | 全自动创建 Draft Listing、上传图片、变体/库存同步 |
| SHEIN | 低（公开资料层面） | P1 | 先做素材包 + 字段包导出，后接 Partner/私有接口 |
| Temu | 低（公开资料层面） | P1 | 先做素材包 + 字段包导出，后接 Partner/私有接口 |

### 3.1 为什么 SHEIN / Temu 先不做成 P0

基于官方公开页面，可确认：

- SHEIN Marketplace 已支持集成伙伴与批量商品同步
- Temu Seller Center 已明确支持 Supported Partners 与 Seller Academy

但公开资料还不足以让我们稳定设计：

- 商品创建 API 路径
- 图片上传接口
- 类目属性规则查询接口
- 变体结构
- 错误码与异步审核状态

因此，从产品和研发风险看，一期更合理的做法是：

- ShipSage 先提供 **SHEIN / Temu 上架资料包**
- 后续在拿到正式 partner access 后，再落私有 connector

---

## 四、平台图片要求分析

## 4.1 结论先行

POD 系统内部不要只生成一套“通用效果图”，而应生成两层图片资产：

- **印刷级主图资产**：高分辨率、保真、用于再加工
- **渠道发布级图片包**：按平台规则裁切/压缩/排序后的可发布图片

同时建议建立一套 **Marketplace Safe Baseline（平台安全基线）**：

- 主图比例：`1:1`
- 输出尺寸：`2000 x 2000`
- 格式：`PNG` 和 `JPEG` 双份
- 背景：白底或接近白底
- 主图无文案、无水印、无拼贴
- 商品主体占比：建议 `>= 85%`

这样能同时覆盖 Amazon / TikTok / Etsy / Shopify 的大多数主图要求，也为 SHEIN / Temu 留出余量。

## 4.2 平台图片规则对比

| 平台 | 官方口径摘要 | 设计建议 |
|------|--------------|----------|
| Shopify | 产品图支持多种格式；产品/集合图最大 `5000 x 5000` 或 `25MP`；文件 `<20MB`；每商品最多 250 个 media | 直接存高分图；平台侧不构成主要限制 |
| Amazon | 主图需白底，商品占画面 `85%+`，无文字/水印，最长边至少 `1000px` 以支持 zoom | 需单独生成 Amazon 主图，不可直接复用带场景的营销图 |
| TikTok Shop | 2026-03-11 的美国站公开政策写明：最多 9 张方图、主图白底、至少 `600 x 600`；更早公开资料写 `800 x 800` | 按更保守的 `800 x 800` 方图输出 |
| Etsy | 支持 `.jpg/.gif/.png/.svg/.heic`；推荐 listing photo 至少 `2000px`；首图至少 `635px`；首图建议横图或方图 | 需要单独准备 Etsy 首图裁切策略 |
| SHEIN | 公开资料不足，暂未检索到可引用的官方公开硬规范 | 先采用 Marketplace Safe Baseline |
| Temu | 公开资料不足，暂未检索到可引用的官方公开硬规范 | 先采用 Marketplace Safe Baseline |

## 4.3 对 POD 的实际影响

### 影响一：主图不能完全等同于设计器预览图

POD 设计器当前输出的是“设计图案叠加在 Mockup 底图上的效果图”。  
这类图适合作为素材源，但未必天然符合各平台主图规则：

- Amazon 主图通常不能有复杂场景、文案或拼贴
- TikTok Shop 主图要求更接近纯商品陈列图
- Etsy 首图更强调裁切后的缩略图表现

所以系统需要把“设计预览图”和“渠道主图”拆开。

### 影响二：图片需要平台模板化生成

建议新增图片模板类型：

- `main_white_bg`
- `main_light_bg`
- `detail_front`
- `detail_back`
- `lifestyle_scene`
- `size_chart`
- `variant_swatch`

然后每个平台配置“允许/禁止使用哪些模板作为第 N 张图”。

### 影响三：图片导出从“下载页”升级为“图片编排器”

现有“预览下载页”建议升级为：

- 选择平台
- 自动生成该平台建议图片序列
- 允许替换某几张图的模板
- 校验比例、尺寸、背景、文字覆盖、水印风险

---

## 五、平台上架字段要求分析

## 5.1 统一结论

六个平台虽然都叫“商品上架”，但字段模型差异非常大，不能把平台字段硬映射成单一数据库表。  
建议采用：

- **内部标准商品模型**
- **平台适配层**
- **平台类目规则缓存**

三段式设计。

## 5.2 各平台字段模型特点

### Shopify

Shopify 商品模型相对最稳定，适合做标准化直连。

建议关注的字段组：

- 商品基础信息：`title`、`descriptionHtml`、`vendor`、`productType`
- 选项与变体：`option name/value`、variant `price`、`barcode`、`sku`
- 库存：inventory item / inventory quantities
- 媒体：产品 media、变体关联 media
- 发布：创建后默认未发布，需额外 publish

对 POD 的意义：

- 可将 `Color`、`Size` 作为标准 variant option
- POD 商品内的每个销售 SKU 可一一映射为 Shopify variant
- 图片可做到商品级 + 变体级关联

### Amazon

Amazon 不能按“固定字段表单”设计，必须按：

- marketplace
- seller type
- product type
- requirements set

动态取 schema。

建议关注的字段组：

- 标识上下文：`sku`、`marketplaceIds`、`productType`
- 提交模式：`requirements`
- 商品 attributes：完全依赖 Product Type Definitions API 返回的 JSON Schema
- 履约/库存：`fulfillmentAvailability`

对 POD 的意义：

- Amazon 必须做 **类目规则拉取 + 动态表单**
- 同一件 POD 商品在美国站与欧洲站，必填属性可能不同
- 服饰类通常会涉及品牌、颜色、尺码、材质、年龄层、目标性别、部门、尺码体系等属性
- 图片也不应写死字段名，应由 product type schema 驱动

### TikTok Shop

TikTok Shop 的商品字段具有明显的“类目规则驱动”特征。

基于公开卖家资料，可归纳出字段组：

- 基础信息：title、brand、category
- 商品属性：color、size、pattern 等 selling attributes
- 销售信息：price、variation/SKU
- 物流信息：weight、dimensions
- 媒体：最多 9 张方图 + 1 个视频
- 可选：warranty / policy 等补充信息

对 POD 的意义：

- TikTok Shop 需要按类目动态返回 `sales attributes`
- `Color`、`Size` 基本天然适配变体
- 物流重量尺寸必须来自底衫 SKU 真实数据，不能只继承设计方案

### Etsy

Etsy 的草稿商品创建接口相对清晰。

官方教程可见的最小字段集包括：

- `quantity`
- `title`
- `description`
- `price`
- `who_made`
- `when_made`
- `taxonomy_id`
- `image_ids`（active listing 需要）
- `shipping_profile_id`
- `readiness_state_id`

对 POD 的意义：

- Etsy 不是典型“标准现货商品目录”逻辑，带有手作/制作语义
- POD 商品很适合映射为 `made_to_order`
- Etsy 需要在上架模型里额外承载“制作方式/制作时间”语义，而不是只有电商通用字段

### SHEIN

公开可见官方资料足以说明：

- SHEIN Marketplace 在美国是 invite-only
- 官方支持 WooCommerce、CedCommerce、Feedonomics 等集成/服务伙伴
- 官方宣传可做 bulk product listing

但公开资料不足以支持我们确定：

- 商品创建 API 模型
- 变体字段结构
- 图片字段结构
- 审核状态机

所以一期设计结论：

- SHEIN 在 ShipSage 中先作为 **受限渠道**
- 做好字段模板、图片包、导出包、人工回填结果

### Temu

公开可见官方资料足以说明：

- Temu Seller Center 明确提供 Manage Products、Seller Academy、Supported Partners
- 平台支持“匹配现有 listing 或创建新商品”的卖家流程

但公开资料仍不足以支持：

- 稳定的开放 API 设计
- 类目属性 schema 获取
- 图片/视频上传接口与限制

所以一期设计结论与 SHEIN 一致：

- Temu 先作为 **受限渠道**
- 走资料包导出 + 结果回填

---

## 六、ShipSage 商品上架功能设计

## 6.1 功能边界

建议新增一个独立模块：`Product Publishing Center / 商品发布中心`

包含四个子能力：

1. **渠道连接**
   - 店铺授权
   - marketplace / region 绑定
   - 权限检测
2. **商品发布准备**
   - 选择 ShipSage 的 `POD商品`
   - 选择目标平台/店铺
   - 拉取平台类目/品牌/模板
3. **发布编辑器**
   - 平台字段表单
   - 图片编排
   - 变体映射
   - 价格/库存/物流参数
4. **发布任务中心**
   - 提交发布
   - 状态跟踪
   - 错误回显
   - 重试与回滚

## 6.2 推荐页面结构

### 页面一：Channel Connections

字段示意：

- Platform
- Shop Name
- Region / Marketplace
- Auth Status
- Token Expire Time
- Permission Scope
- Last Sync Time

### 页面二：Publish Product

步骤建议：

1. 选择 `POD商品`
2. 选择店铺与平台
3. 选择平台类目
4. 补充平台字段
5. 编排图片
6. 预检
7. 保存草稿 / 提交发布

### 页面三：Publishing Tasks

字段示意：

- Task ID
- POD 商品
- Platform
- Shop
- Status
- External Product ID
- Submitted At
- Last Error
- Retry

---

## 七、核心数据模型建议

## 7.1 不建议怎么做

不建议直接在 `pod_goods` 或 `GT_Catalog` 上平铺六个平台字段，例如：

- `amazon_title`
- `etsy_taxonomy_id`
- `tiktok_brand_id`
- `shopify_product_id`

这样很快会失控。

## 7.2 建议数据结构

### 1. 渠道店铺表 `channel_store`

- `id`
- `company_id`
- `platform`
- `shop_name`
- `region_code`
- `marketplace_code`
- `auth_status`
- `auth_payload`
- `scope_json`
- `status`

### 2. 渠道发布草稿表 `channel_listing_draft`

- `id`
- `company_id`
- `pod_good_id`
- `store_id`
- `platform`
- `category_ref`
- `status`
- `base_payload_json`
- `platform_payload_json`
- `image_plan_json`
- `validation_result_json`

### 3. 渠道发布结果表 `channel_listing`

- `id`
- `draft_id`
- `platform_product_id`
- `platform_parent_id`
- `platform_variant_refs_json`
- `publish_status`
- `publish_result_json`
- `last_sync_at`

### 4. 平台类目规则缓存表 `channel_category_schema`

- `platform`
- `marketplace_code`
- `category_ref`
- `schema_version`
- `schema_json`
- `updated_at`

### 5. 图片资源表 `channel_media_asset`

- `id`
- `pod_good_id`
- `design_scheme_id`
- `asset_type`
- `platform`
- `format`
- `width`
- `height`
- `file_url`
- `validation_tags_json`

---

## 八、字段映射设计

## 8.1 内部标准模型

建议先定义 ShipSage 标准发布模型：

- 基础标题
- 短标题
- 描述
- 品牌
- 类目
- 商品卖点
- 材质
- 颜色
- 尺码
- 变体组合
- 销售价
- 原价
- SKU
- UPC/EAN/GTIN
- 重量
- 包裹尺寸
- 主图集
- 详情图集
- 交期 / processing time
- 制作属性（是否 made-to-order）

## 8.2 平台适配策略

### 强映射字段

各平台几乎都会需要：

- 标题
- 描述
- SKU
- 价格
- 图片
- 颜色 / 尺码变体
- 重量 / 尺寸

### 弱映射字段

部分平台需要、部分平台没有统一口径：

- 品牌
- 材质
- bullet points
- warranty
- processing time
- handmade / made_to_order

### 平台专属字段

只能放在 `platform_payload_json` 中：

- Etsy 的 `who_made` / `when_made` / `readiness_state_id`
- Amazon 按 product type 动态返回的 attributes
- TikTok Shop 的 category sales attributes
- 后续 SHEIN / Temu 私有字段

---

## 九、发布流程设计

## 9.1 标准发布流程

```text
POD商品
  -> 选择目标店铺
  -> 拉取平台类目/规则
  -> 映射标准字段
  -> 生成平台图片包
  -> 本地预校验
  -> 保存 Draft
  -> 调平台创建/更新接口
  -> 回写平台商品ID
  -> 拉取异步状态 / 审核状态
  -> 发布成功 / 待修复
```

## 9.2 建议支持两种模式

### 模式 A：草稿发布

适合 Amazon / Etsy / TikTok / Shopify：

- 先把平台商品创建成 draft/unpublished
- 卖家复核后再正式发布

优点：

- 降低错误直接曝光风险
- 适合 POD 商品需要人工确认图片顺序、文案的场景

### 模式 B：资料包导出

适合 SHEIN / Temu 一期：

- 导出图片包
- 导出字段 Excel/CSV/JSON
- 导出平台建议填写说明
- 卖家/运营到平台后台手工提交

优点：

- 不阻塞业务上线
- 在未取得私有接口前仍可形成产品闭环

---

## 十、校验与风控设计

## 10.1 发布前校验

建议做四层校验：

### 1. 通用校验

- 标题不能为空
- 描述不能为空
- 每个 variant 必须有 SKU
- 价格必须大于 0
- 重量/尺寸不能为空

### 2. 图片校验

- 尺寸
- 比例
- 文件大小
- 背景类型
- 是否疑似含文字/水印
- 主图商品主体占比

### 3. 平台规则校验

- Amazon：按 product type schema 校验 required attributes
- Etsy：校验 taxonomy/shipping profile/readiness_state
- TikTok：校验类目 sales attributes、图片数量、主图规则

### 4. 资质校验

- 店铺授权是否有效
- 平台 scope 是否足够
- 品牌资质是否已绑定
- 类目是否需要额外 compliance 文档

## 10.2 发布后校验

平台并不一定“提交成功 = 上架成功”，所以还要支持：

- 异步状态轮询
- 审核失败原因回写
- 字段级错误定位
- 修复后重试

---

## 十一、与现有 POD PRD 的衔接建议

建议在主 PRD 的“三A、商品上架（系统外）”基础上拆出后续版本：

### Phase 1（当前）

- 下载效果图
- 手动上架

### Phase 1.5（建议新增）

- 新增 `商品发布中心`
- 先打通 Shopify / Etsy
- Amazon / TikTok 支持草稿发布
- SHEIN / Temu 提供资料包导出

### Phase 2

- Amazon 完整类目动态表单
- TikTok 完整类目规则联动
- SHEIN / Temu 在拿到 partner access 后补正式 connector

---

## 十二、建议优先级

## 12.1 产品优先级

建议先做：

1. Shopify
2. Etsy
3. TikTok Shop
4. Amazon
5. SHEIN 资料包
6. Temu 资料包

原因：

- Shopify / Etsy 上架模型更稳定，适合作为发布中心的第一批验证对象
- TikTok Shop 公开规则比 SHEIN / Temu 更完整
- Amazon 商业价值高，但 schema 动态程度最高，最好在发布中心框架稳定后接

## 12.2 技术优先级

先做平台无关能力：

1. 标准发布模型
2. 图片编排器
3. 类目规则缓存
4. 发布任务中心
5. Connector SDK / Adapter Interface

再做具体平台 connector。

---

## 十三、最终建议

### 产品建议

ShipSage 的 POD 不应停留在“设计器 + 下载图”，而应升级为：

- `Design Studio`
- `POD 商品中心`
- `商品发布中心`

三段式闭环。

### 技术建议

不要从“六个平台统一字段页”出发，而要从：

- 标准商品模型
- 平台 schema 驱动
- 图片模板驱动
- 发布任务驱动

四个基础能力出发。

### 版本建议

本期最合适的落地策略不是一次打六个平台，而是：

- **P0 自动化**：Shopify / Etsy / TikTok Shop / Amazon
- **P1 半自动**：SHEIN / Temu

这是当前公开资料、研发复杂度和业务回报之间最稳妥的平衡点。

---

## 附：官方资料来源

- Shopify Help Center, Product media types: https://help.shopify.com/en/manual/products/product-media/product-media-types
- Shopify Help Center, Adding product media: https://help.shopify.com/en/manual/products/product-media/add-media
- Shopify Admin GraphQL, productCreate: https://shopify.dev/docs/api/admin-graphql/latest/mutations/productcreate
- Shopify Admin GraphQL, ProductVariantsBulkInput: https://shopify.dev/docs/api/admin-graphql/latest/input-objects/productvariantsbulkinput
- Shopify Admin GraphQL, stagedUploadsCreate / fileCreate / productCreateMedia: https://shopify.dev/docs/api/admin-graphql/2023-07/payloads/StagedUploadsCreatePayload
  https://shopify.dev/docs/api/admin-graphql/2024-01/payloads/FileCreatePayload.txt
  https://shopify.dev/docs/api/admin-graphql/latest/mutations/productCreateMedia
- Amazon SP-API, Listings Items API: https://developer-docs.amazon.com/sp-api/docs/listings-items-api
- Amazon SP-API, Product Type Definitions API: https://developer-docs.amazon.com/sp-api/docs/product-type-definitions-api
- Amazon SP-API, Create or fully update a listing: https://developer-docs.amazon.com/sp-api/lang-US/docs/create-a-listing
- Amazon 官方卖家资料（公开可检索页面）关于图片要求： https://sellercentral.amazon.com/seller-forums/discussions/t/13af96ea-6b07-4bf9-8dbe-a13292c2e3b1
- TikTok Shop Seller University, Product Listing Policy（2026-03-11）: https://seller-us.tiktok.com/university/essay?course_type=1&from=search&identity=1&is_new_connect=0&is_new_user=0&knowledge_id=3196690250417921&role=1
- TikTok Shop Seller University, Listing & Managing Products: https://seller-us.tiktok.com/university/course?content_id=7073362639816491&learning_id=6037851293763342
- TikTok Shop Seller University, Easy Ways to Register on TikTok Shop: https://seller-th.tiktok.com/university/course?content_id=6454892852332290&lang=en&learning_id=4859422031939330
- Etsy Help, Requirements and Best Practices for Images in Your Etsy Shop: https://help.etsy.com/hc/en-us/articles/115015663347-Requirements-and-Best-Practices-for-Images-in-Your-Etsy-Shop
- Etsy Open API v3, Listings Tutorial: https://developers.etsy.com/documentation/tutorials/listings/
- Etsy Seller Handbook, Creating Listings That Convert: https://www.etsy.com/seller-handbook/article/creating-listings-that-convert/366469719354
- SHEIN Marketplace official pages: https://seller-us.shein.com/
  https://partner.seller-us.shein.com/woo-on-shein
- Temu Seller Center official pages: https://seller.temu.com/

## 附：资料不足说明

截至 2026-04-14，我能从官方公开页面稳定确认 Shopify / Amazon / Etsy / TikTok Shop 的主要接入方向；  
SHEIN 与 Temu 的公开官方资料能证明其存在 Marketplace 与合作伙伴接入，但不足以给出可靠的公开 API 字段字典或图片硬约束，因此这两个平台在本方案中被设计为“先半自动，后私有接入”。
