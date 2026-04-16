# POD 商品上架功能设计方案

> **用途**：补充 ShipSage POD 在“生成素材之后如何对接电商平台上架”的产品与技术方案。  
> **定位**：独立方案稿，用于产品/技术评审，不直接替代主 PRD。  
> **关联文档**：
> - `6-PRD-20260402-v6-ShipSage-卖家设计器-简化版.md`
> - `10-POD-优化方案-v1.md`
> - `6-POD-操作指导手册.md`
> **创建日期**：2026-04-15
> **结论日期口径**：基于 2026-04-15 可访问到的各平台官方公开资料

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
  - Temu
- **B 类：受限平台，先做半自动 / 插件式接入**
  - SHEIN

原因不是业务不重要，而是 **2026-04-15 时点各平台公开资料差异很大**：

- Shopify / Amazon / Etsy：公开 API、字段模型、权限模型都较成熟
- TikTok Shop：公开资料足够支撑一期设计，但类目规则和区域差异较强
- Temu：已有实际商品授权对接经验，开放平台 API 体系相对完整，goods/add 等接口路径已确认，但完整的字段属性字典尚未公开，一期可做半自动+API预接入
- SHEIN：尚未找到稳定的公开 API 路径，一期先做素材包导出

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
| Temu | 中（已有商品授权经验） | P0~P1 | 半自动+API预接入，拿到半托管 Seller Access 后升级全自动 |


### 3.1 平台分级说明

#### SHEIN

基于官方公开页面，可确认：

- SHEIN Marketplace 已支持集成伙伴与批量商品同步
- 官方支持 WooCommerce、CedCommerce、Feedonomics 等集成/服务伙伴
- 官方宣传可做 bulk product listing

但公开资料还不足以让我们稳定设计：

- 商品创建 API 路径
- 图片上传接口
- 类目属性规则查询接口
- 变体结构
- 错误码与异步审核状态

#### Temu

Temu 有三种店铺类型，对应完全不同的授权体系：

**店铺类型：**
- **全托管**：平台负责定价、运营、客服；卖家只需供货到国内仓库
- **半托管**：卖家管理海外仓和履约；0 佣金、0 广告费；US/EU/Global 三区独立
- **本土店铺**：US/EU 本地卖家开设的独立店铺，与半托管不互通

**授权体系（Temu 与其他平台最大的区别）：**

商品授权和订单授权是**两个完全不同的授权入口**，通过 Seller Central 的不同路径获取：

| 授权类型 | 获取入口 | 用途 |
|----------|----------|------|
| 商品授权 Token | Seller Central → 全球站点 → 服务市场 → 授权管理（商品） | 发布商品、查询 SKU、查询库存 |
| 订单授权 Token | Seller Central → 各区域（US/EU/Global）→ 服务市场 → 授权管理（订单） | 查询订单、获取收件地址、发货履约 |

- **全托管**：只需要商品授权 Token（产品库存 Token）
- **半托管**：需要商品 Token + 多个区域的订单 Token（US 订单、EU 订单、Global 订单各自独立授权）
- **本土店铺**：每个站点独立授权，Token 不通用

Token 有效期约 90 天，子账号无法获取授权（需主账号操作）。

**API 接入信息：**

| 环境 | 请求地址 | 适用场景 |
|------|----------|----------|
| 正式环境 CN | `https://openapi.kuajingmaihuo.com/openapi/router` | 全/半托发品、全托寄样/备货/发货 |
| 正式环境 US | `https://openapi-b-us.temu.com/openapi/router` | US 半托订单/履约、US 本土发品/订单/履约 |
| 正式环境 EU | `https://openapi-b-eu.temu.com/openapi/router` | EU 半托订单/履约 |
| 正式环境 GLOBAL | `https://openapi-b-global.temu.com/openapi/router` | GLOBAL 半托订单/履约 |

**已确认可用的商品类接口：**
- `goods/add`：发布商品
- `files/upload_image`：图片上传（支持 jpg/jpeg/gif/png/webp/bmp，返回平台图片链接和 etag）
- `goods/query`：商品列表查询
- `goods.sku.list`：SKU 列表查询
- `goods.barcode.normalGoods`：条码管理
- `goods.brand.query`：可绑定品牌查询

半托管商品发布流程：站点选择 → 发货仓选择 → 类目选择 → 素材上传（轮播图有尺寸要求） → 商品标题 → 商品属性 → SKU 规格（服饰类色+尺码两层；非服饰最多两层） → SKU 信息（申报价格/库存/货号） → 商详页信息。

**对 ShipSage 的影响：**

Temu 的接入设计远比文档初稿中描述的"公开资料不足"要更具体，但仍有关键缺口：

- 尚未找到公开的完整 `goods/add` 字段字典（商品属性列表接口 `goods_attr_list` 是内部文档，未公开）
- 审核状态机（商品提交后是否需要平台审核、多久可上架）未找到公开口径
- 半托管商品发布后的履约链路（海外仓绑定、物流下单）与 POD 发货流程的结合方式需要进一步设计

因此一期更合理的做法是：

- Temu 的半托管场景（卖家有海外仓、自行履约）天然与 POD 模式匹配，建议优先申请半托管 seller access 以验证商品 API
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

基于搜索到的 Temu 开放平台公开信息，Temu 实际上有比初稿描述更完整的 API 体系，但需要按店铺类型区分：

**店铺类型与 API 能力差异：**

- **全托管**：平台负责全运营，API 主要用于商品库存同步
- **半托管**：卖家自主履约，API 覆盖商品发布 + 订单发货全链路
- **本土店铺**：US/EU 独立店铺，需单独申请 API 权限

**已确认可用的商品接口：**

| 接口 | 说明 |
|------|------|
| goods/add | 发布商品（半托管） |
| iles/upload_image | 图片上传，返回平台 URL 和 etag |
| goods/query | 商品列表查询 |
| goods.sku.list | SKU 列表查询 |
| goods.brand.query | 可绑定品牌查询 |

**关键产品特性：**

- 服饰类商品默认两层变体（颜色 + 尺码）；非服饰类最多两层规格
- 轮播图尺寸：服饰类 3:4（宽 1340 × 高 1785 px）；非服饰类 1:1（800 × 800 px）
- 商品需经平台审核后才能上架

**接口接入门槛：**

- 需要 IP 白名单授权
- Token 有效期约 90 天，需定期刷新
- 子账号无法获取授权，必须用主账号

**对 POD 的意义：**

Temu 半托管与 POD 的场景天然匹配——卖家在 ShipSage 设计商品，通过 API 发布到 Temu 后，自行在海外仓履约发货。因此 Temu 的接入优先级可以比 SHEIN 更高，但前提是：

1. 确认 ShipSage 的目标卖家群体中，有多少比例已拥有 Temu 半托管 Seller Access
2. 商品发布的接口路径已清晰，但完整的字段属性字典尚未公开，需要与 Temu 对接时补充

一期设计结论：
- Temu 先作为 **受限渠道**，走资料包导出 + 结果回填
- 若能获取半托管 Seller Access，可直接对接 goods/add 接口，降低半自动化的成本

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

## 十一、商品发布中心页面设计

## 11.1 信息架构

建议在 OMS 的 POD 菜单下新增一级模块 `Publishing`，下设 4 个页面：

1. `Channel Connections`
2. `Publishing Drafts`
3. `Publishing Tasks`
4. `Published Listings`

推荐菜单结构：

```text
POD
├── Blanks
├── Base Templates
├── Design
├── Designed Products
└── Publishing
    ├── Channel Connections
    ├── Publishing Drafts
    ├── Publishing Tasks
    └── Published Listings
```

设计原则：

- `Designed Products` 负责维护可售 POD 商品本身
- `Publishing` 负责“把商品发到哪里、以什么字段、什么图片、当前状态如何”
- 不把平台字段塞回 POD 商品页，避免商品管理和渠道发布耦合

## 11.2 页面一：Channel Connections

### 页面目标

管理卖家的平台店铺连接、授权状态、站点能力和默认发布配置。

### 列表页字段

| 字段 | 说明 |
|------|------|
| Store Name | 店铺名称 |
| Region / Marketplace | 站点或国家，如 `US` / `UK` / `Amazon US` |
| Auth Status | `connected / expired / revoked / pending` |
| Capability | `api_full / api_limited / export_only` |
| Default Currency | 默认币种 |
| Last Sync At | 最近一次拉取店铺配置时间 |
| Action | `Reconnect / Sync / Settings / Disable` |

### 详情页模块

1. 基本信息
   - 平台
   - 店铺名称
   - marketplace
   - 店铺 owner 标识
2. 授权信息
   - access token 状态
   - refresh token 状态
   - scope 列表
   - 过期时间
3. 平台能力
   - 是否支持自动创建商品
   - 是否支持自动上传图片
   - 是否支持草稿
   - 是否支持变体
   - 是否支持状态查询
4. 默认设置
   - 默认仓发货地
   - 默认币种
   - 默认品牌
   - 默认价格模板
   - 默认图片模板集

### 核心动作

- `Connect`
- `Reconnect`
- `Pull Categories`
- `Pull Brands`
- `Test Connection`
- `Disable Store`

## 11.3 页面二：Publishing Drafts

### 页面目标

承载“待编辑、待校验、待提交”的发布草稿，是商品发布中心的核心工作台。

### 列表页字段

| 字段 | 说明 |
|------|------|
| Draft ID | 草稿编号 |
| Designed Product | ShipSage 内部 POD 商品 |
| Platform | 目标平台 |
| Store | 目标店铺 |
| Category | 目标类目 |
| Validation Status | `not_started / passed / warning / failed` |
| Publish Status | `draft / ready / submitted / failed` |
| Updated At | 最近编辑时间 |
| Action | `Edit / Duplicate / Submit / Delete` |

### 支持的入口

1. 从 `Designed Products` 列表点击 `Publish`
2. 从 `Publishing Drafts` 列表点击 `Create Draft`
3. 从已存在 Draft 点击 `Duplicate to New Store`

### 列表页筛选

- Platform
- Store
- Validation Status
- Publish Status
- Updated By
- Date Range

## 11.4 页面三：Create / Edit Publishing Draft

建议设计为 6 步向导。

### Step 1：Choose Store

目标：确定本次发布的目标店铺与站点。

字段：

- Designed Product
- Platform
- Store
- Marketplace / Region
- Listing Mode：`auto_publish / draft_only / export_package`

校验：

- 店铺必须已连接
- 店铺 capability 必须允许当前模式
- 同一商品同一店铺是否已有已发布 listing

### Step 2：Choose Category

目标：确定平台类目和 schema。

字段：

- 平台类目搜索框
- 推荐类目列表
- 历史已用类目
- 类目版本 / schema version

交互：

- 选择类目后立即拉取平台规则
- 动态刷新必填字段、变体维度、图片规则
- 对 Amazon / TikTok 显示“本类目规则来源时间”

### Step 3：Edit Listing Info

目标：填写平台商品基础字段。

页面分 4 个区块：

1. 基础信息
   - title
   - short title
   - description
   - brand
   - bullet points
2. 商品属性
   - material
   - color
   - size
   - gender
   - age group
   - pattern
3. 履约与物流
   - package weight
   - package dimensions
   - processing time
   - shipping profile
4. 平台专属字段
   - Etsy: `who_made / when_made / readiness_state`
   - Amazon: dynamic attributes
   - TikTok: sales attributes / regulatory fields

交互要求：

- 左侧显示字段分组导航
- 中间为编辑区
- 右侧实时显示校验结果

### Step 4：Variant Mapping

目标：把 ShipSage 的 POD SKU 映射成平台变体。

表格字段建议：

| 字段 | 说明 |
|------|------|
| ShipSage SKU | 内部 SKU |
| Color | 颜色 |
| Size | 尺码 |
| Platform Option 1 | 如 `Color` |
| Platform Option 2 | 如 `Size` |
| Price | 发布价 |
| Compare At Price | 划线价 |
| Inventory Mode | `sync / fixed / ignore` |
| Barcode | UPC/EAN/GTIN |
| Status | 行级校验状态 |

交互要求：

- 默认按 `Color + Size` 自动生成变体
- 支持删除某些不发布的变体
- 支持批量调价
- 支持导入/导出价格表

### Step 5：Image Arranger

目标：生成平台图片包并允许人工微调。

页面布局建议：

- 左侧：平台规则摘要
- 中间：图片序列预览
- 右侧：当前图片详情与校验结果

功能点：

- 自动生成默认图片序列
- 拖拽调整顺序
- 指定哪张作为主图
- 替换模板：白底图 / 正面图 / 背面图 / 场景图 / 尺码图
- 标记某图仅用于某平台
- 显示每张图的尺寸、比例、大小、背景检测、文本检测结果

### Step 6：Review & Submit

目标：在提交前统一预检并执行发布。

页面显示：

- 店铺与平台信息
- 类目
- 商品标题摘要
- 变体数
- 图片数
- 校验结果 summary
- 风险提示

操作按钮：

- `Save Draft`
- `Validate`
- `Submit as Draft`
- `Submit and Publish`
- `Export Package`

## 11.5 页面四：Publishing Tasks

### 页面目标

承载所有提交动作后的异步任务状态，是运营排查问题的主入口。

### 列表页字段

| 字段 | 说明 |
|------|------|
| Task ID | 任务编号 |
| Draft ID | 对应草稿 |
| Platform | 平台 |
| Store | 店铺 |
| Submit Mode | `draft / publish / export` |
| Task Status | `queued / running / success / partial_success / failed` |
| External Product ID | 平台返回商品 ID |
| Last Error | 最近一次错误摘要 |
| Retry Count | 重试次数 |
| Submitted At | 提交时间 |

### 详情页模块

1. 请求摘要
2. 平台响应摘要
3. 字段级错误列表
4. 图片上传结果
5. 变体创建结果
6. 重试记录
7. 人工备注

## 11.6 页面五：Published Listings

### 页面目标

查看已经创建到平台侧的 listing，并承载后续同步与下架动作。

### 列表页字段

| 字段 | 说明 |
|------|------|
| Designed Product | ShipSage POD 商品 |
| Platform | 平台 |
| Store | 店铺 |
| External Product ID | 平台商品 ID |
| External Parent ID | 平台父商品 ID |
| Listing Status | `draft / active / inactive / rejected / deleted` |
| Sync Status | `normal / warning / error` |
| Last Sync At | 最后同步时间 |
| Action | `View / Sync / Unpublish / Clone` |

## 11.7 低保真线框图

以下线框图用于说明页面布局与信息层级，属于低保真草图，不代表最终视觉稿。

### Wireframe A：Channel Connections 列表页

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ POD / Publishing / Channel Connections                                           [Connect] │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Platform [All v]  Status [All v]  Capability [All v]  Keyword [store name      ] [Query]  │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Platform     Store Name          Region / Marketplace   Auth      Capability     Action     │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Shopify      My Tee Store        US                     Connected api_full       Reconnect  │
│ Amazon       Brand US            Amazon US              Expired   api_full       Reconnect  │
│ TikTok Shop  Trend Lab           US                     Connected api_full       Settings   │
│ Etsy         Craft Studio        US                     Connected api_full       Sync       │
│ SHEIN        Fashion Pilot       US                     Connected export_only    Settings   │
│ Temu         POD Outlet          US                     Connected export_only    Settings   │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│                                        < 1 2 3 >                                              │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

### Wireframe B：Publishing Drafts 列表页

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ POD / Publishing / Drafts                                                      [Create Draft]│
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Platform [All v] Store [All v] Validation [All v] Publish [All v] Keyword [sku/title    ] │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Draft ID   Designed Product     Platform   Store        Validation   Publish      Action    │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ DFT-1001   Summer Vibes Tee     Shopify    My Tee       Passed       Draft        Edit      │
│ DFT-1002   Summer Vibes Tee     Amazon     Brand US     Failed       Draft        Edit      │
│ DFT-1003   Floral Cap           Etsy       Craft Studio Warning      Ready        Submit    │
│ DFT-1004   Urban Hoodie         SHEIN      Fashion Pilot Passed      Export Only  Export    │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ 批量操作: [Validate] [Submit] [Export] [Delete]                                              │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

### Wireframe C：Create / Edit Draft - Step 1 Choose Store

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ Create Publishing Draft                                                                       │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Step 1 of 6  [Choose Store] - Choose Category - Edit Info - Variants - Images - Review      │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Designed Product                                                                              │
│ [ Summer Vibes Tee - POD-TS-001                                                      ]      │
│                                                                                              │
│ Platform              Store                  Marketplace / Region       Listing Mode          │
│ [ Shopify        v ]  [ My Tee Store    v ] [ US                 v ]   [ Draft Only     v ] │
│                                                                                              │
│ Connection Status                                                                            │
│ [Connected] Scope: write_products, write_inventory                                           │
│ Capability: api_full                                                                         │
│                                                                                              │
│ Warnings                                                                                     │
│ - No existing listing in this store                                                          │
│ - Default currency: USD                                                                      │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│                                                       [Cancel] [Save Draft] [Next]           │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

### Wireframe D：Create / Edit Draft - Step 3 Edit Listing Info

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ Edit Publishing Draft                                                                         │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Step 3 of 6  Choose Store - Choose Category - [Edit Info] - Variants - Images - Review      │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Left Nav             Main Form Area                                             Validation   │
│                                                                                              │
│ [Basic Info]         Title                                                   [Passed 12/14] │
│ [Attributes]         [ Summer Vibes Heavy Cotton Tee                    ]                    │
│ [Fulfillment]                                                                 Missing: 2     │
│ [Platform Fields]    Short Title                                             - Material      │
│                      [ Summer Vibes Tee                               ]       - Age Group    │
│                                                                                              │
│                      Description                                                                │
│                      [--------------------------------------------------]                     │
│                      [ Soft POD tee with front print ...               ]                     │
│                      [--------------------------------------------------]                     │
│                                                                                              │
│                      Brand         Material        Gender         Age Group                    │
│                      [ ShipSage ]  [ Cotton    ]  [ Unisex   ]  [ Adult    ]                 │
│                                                                                              │
│                      Bullet Points                                                              │
│                      [ + Add bullet ]                                                          │
│                                                                                              │
│                      Shipping Profile [ Default POD Shipping v ]                              │
│                      Processing Time [ 2-4 business days   v ]                                │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│                                             [Back] [Save Draft] [Validate] [Next]            │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

### Wireframe E：Create / Edit Draft - Step 4 Variant Mapping

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ Variant Mapping                                                                               │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Step 4 of 6  Choose Store - Choose Category - Edit Info - [Variants] - Images - Review      │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Batch Tools: [Auto Generate] [Batch Price +5%] [Import Price] [Export CSV] [Remove Selected]│
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ SKU             Color   Size  Option1  Option2  Price   Compare  Inventory   Barcode Status │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ POD-TS-BLK-S    Black   S     Color    Size     19.99   24.99    Sync        -       OK     │
│ POD-TS-BLK-M    Black   M     Color    Size     19.99   24.99    Sync        -       OK     │
│ POD-TS-WHT-S    White   S     Color    Size     19.99   24.99    Fixed 100   -       Warn   │
│ POD-TS-WHT-M    White   M     Color    Size     19.99   24.99    Ignore      -       OK     │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Row Detail                                                                                   │
│ Platform Variant Payload: { ... }                                                            │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│                                             [Back] [Save Draft] [Validate] [Next]            │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

### Wireframe F：Create / Edit Draft - Step 5 Image Arranger

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ Image Arranger                                                                                │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Step 5 of 6  Choose Store - Choose Category - Edit Info - Variants - [Images] - Review      │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Rule Summary             Image Sequence                                 Inspector            │
│                                                                                              │
│ Main image: white bg     [1] Main White BG        [Preview]             Type: Main Image    │
│ Min size: 1000 px        [2] Front Detail         [Preview]             Size: 2000 x 2000   │
│ Max count: 9             [3] Back Detail          [Preview]             Ratio: 1:1          │
│ No watermark             [4] Lifestyle Scene      [Preview]             Background: Pass     │
│ No text                  [5] Size Chart           [Preview]             Text Detect: Pass    │
│                          [ + Add Image Slot ]                           Subject Fill: 89%    │
│                                                                                              │
│                          Drag to reorder                                 [Set as Main]       │
│                          Toggle per-platform use                         [Replace Template]   │
│                                                                          [Remove]            │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│                                             [Back] [Save Draft] [Validate] [Next]            │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

### Wireframe G：Create / Edit Draft - Step 6 Review & Submit

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ Review & Submit                                                                               │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Step 6 of 6  Choose Store - Choose Category - Edit Info - Variants - Images - [Review]      │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Summary                                                                                       │
│ Product: Summer Vibes Tee                                                                     │
│ Platform: Shopify              Store: My Tee Store            Category: Apparel > T-Shirts   │
│ Variants: 12                   Images: 5                      Listing Mode: Draft Only       │
│                                                                                              │
│ Validation Summary                                                                             │
│ [Passed] 34 checks                                                                            │
│ [Warning] 2 checks                                                                            │
│  - Age group is optional but recommended                                                      │
│  - One variant missing barcode                                                                │
│                                                                                              │
│ Risk Notes                                                                                    │
│  - Amazon/TikTok categories may require later schema refresh                                  │
│                                                                                              │
│ Submission Result Preview                                                                     │
│  - Create product                                                                             │
│  - Upload 5 images                                                                            │
│  - Create 12 variants                                                                         │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│                       [Back] [Save Draft] [Validate Again] [Submit as Draft] [Publish]       │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

### Wireframe H：Publishing Tasks 列表页

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ POD / Publishing / Tasks                                                                       │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Platform [All v] Status [All v] Submit Mode [All v] Keyword [task/product      ] [Query]    │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Task ID    Draft ID   Platform   Store         Mode      Status          Last Error   Action │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ TSK-9001   DFT-1001   Shopify    My Tee        Draft     Success         -            View   │
│ TSK-9002   DFT-1002   Amazon     Brand US      Publish   Failed          Missing attr Edit   │
│ TSK-9003   DFT-1003   Etsy       Craft Studio  Draft     Running         -            View   │
│ TSK-9004   DFT-1004   SHEIN      Fashion Pilot Export    Success         -            Download│
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ 右侧抽屉（点击 View）                                                                         │
│ - Request Summary                                                                             │
│ - Platform Response                                                                           │
│ - Field Errors                                                                                │
│ - Retry Log                                                                                   │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

### Wireframe I：Published Listings 列表页

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ POD / Publishing / Published Listings                                                          │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Platform [All v] Store [All v] Listing Status [All v] Sync Status [All v] [Sync Selected]   │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Product            Platform  Store         External ID    Status      Sync      Last Sync    │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Summer Vibes Tee   Shopify   My Tee        88540129       Active      Normal    10 min ago   │
│ Summer Vibes Tee   Amazon    Brand US      B0XXXXXX       Rejected    Error     1 hour ago   │
│ Floral Cap         Etsy      Craft Studio  19283746       Draft       Normal    5 min ago    │
│ Urban Hoodie       SHEIN     Fashion Pilot MANUAL-001     Active      Warning   2 days ago   │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Actions: [View Detail] [Sync] [Unpublish] [Clone to Store] [Manual Bind External ID]         │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

### Wireframe J：Published Listing 详情页

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ Published Listing Detail                                                                       │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Basic Info                                                                                     │
│ Product: Summer Vibes Tee         Platform: Shopify         Store: My Tee Store               │
│ External Product ID: 88540129     External Parent ID: -     Status: Active                   │
│                                                                                              │
│ Tabs: [Overview] [Variants] [Images] [Sync Logs] [Status History]                            │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Overview                                                                                      │
│ - Last Sync: 2026-04-15 14:20                                                                 │
│ - Sync Status: Normal                                                                         │
│ - Snapshot Version: v3                                                                        │
│                                                                                              │
│ Variant Mapping                                                                               │
│ Internal SKU        -> External Variant ID                                                    │
│ POD-TS-BLK-S        -> gid://shopify/ProductVariant/xxx                                       │
│ POD-TS-BLK-M        -> gid://shopify/ProductVariant/yyy                                       │
│                                                                                              │
│ Status History                                                                                │
│ Draft -> Active  by system  at 2026-04-15 13:58                                               │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│                                         [Sync Now] [Unpublish] [Clone]                        │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 十二、页面流程设计

## 12.1 标准自动发布流程

```text
Designed Product 列表
  -> 点击 Publish
  -> 选择 Store / Platform
  -> 选择 Category
  -> 系统加载 Schema
  -> 编辑 Listing Info
  -> 映射 Variants
  -> 编排 Images
  -> Validate
  -> Save Draft
  -> Submit
  -> 进入 Publishing Tasks 查看结果
  -> 成功后写入 Published Listings
```

## 12.2 半自动资料包导出流程

```text
Designed Product
  -> Create Draft
  -> 填写标准字段
  -> 生成图片包
  -> Validate
  -> Export Package
  -> 系统生成 zip + Excel/CSV + JSON
  -> 人工去平台后台上传
  -> 回到 Published Listings 手工录入 external id
```

## 12.3 失败修复流程

```text
Publishing Tasks
  -> 查看 failed task
  -> 定位字段级错误
  -> 跳转回对应 draft
  -> 修改字段/图片/变体
  -> 再次 validate
  -> Retry Submit
```

## 12.4 状态机设计

### 草稿状态 `draft_status`

| 状态 | 含义 |
|------|------|
| `draft` | 已创建，未校验 |
| `editing` | 正在编辑 |
| `validated_pass` | 校验通过 |
| `validated_warning` | 校验通过但有警告 |
| `validated_failed` | 校验失败 |
| `submitted` | 已提交任务 |
| `archived` | 已归档 |

### 发布任务状态 `task_status`

| 状态 | 含义 |
|------|------|
| `queued` | 已入队 |
| `running` | 处理中 |
| `waiting_platform` | 平台异步处理中 |
| `success` | 成功 |
| `partial_success` | 部分成功，如主商品成功但部分变体失败 |
| `failed` | 失败 |
| `cancelled` | 已取消 |

### 平台商品状态 `listing_status`

| 状态 | 含义 |
|------|------|
| `draft` | 平台草稿 |
| `active` | 已上架 |
| `inactive` | 已下架或暂停 |
| `under_review` | 平台审核中 |
| `rejected` | 平台拒绝 |
| `deleted` | 平台已删除 |

## 12.5 关键交互说明

以下交互规则用于补齐页面行为口径，避免线框图仅描述布局而无法指导产品、设计和研发实现。

### 12.5.1 通用交互原则

1. **以 Draft 为中心**
   - 所有发布动作都必须先落地为 Draft，再进行校验与提交
   - 不允许从列表页直接绕过 Draft 调平台接口
2. **自动保存优先**
   - 向导页中字段发生变更后，`3 秒无继续输入` 自动保存
   - 页面切换 Step 时强制保存一次
   - 自动保存失败时顶部显示 `Save failed`，并阻止继续下一步
3. **校验结果实时化**
   - 页面右侧固定显示当前 Step 的校验摘要
   - `required` 字段缺失时立即标红，不需要等到点击 `Validate`
   - 平台规则类校验允许延迟到字段 blur 或保存时执行
4. **风险分级展示**
   - `error`：阻止下一步或阻止提交
   - `warning`：允许继续，但 Review 页必须再次提示
   - `info`：仅提示，不影响流程
5. **全程可返回**
   - 用户可从任一步返回上一步
   - 返回时保留已输入数据，不重置

### 12.5.2 Channel Connections 交互

#### `Connect`

- 点击 `Connect` 后弹出平台连接弹窗
- 若平台支持 OAuth，进入授权跳转流程
- 若平台仅支持手动配置，展示 `shop id / api key / secret / region` 表单
- 连接成功后立即写入 `channel_store` 和 `channel_store_auth`

#### `Reconnect`

- 当 `auth_status = expired / revoked` 时按钮高亮
- 点击后保留原店铺记录，刷新 token，不创建新店铺
- 若刷新失败，列表状态保持 `expired`

#### `Sync`

- 用于主动同步店铺能力、类目、品牌或配置
- 同步过程中按钮进入 loading，避免重复点击
- 同步完成后刷新 `Last Sync At`

#### `Disable Store`

- 禁用仅影响后续新建 Draft，不影响已发布商品记录
- 若存在 `running` 中的任务，不允许禁用，需先处理任务

### 12.5.3 Publishing Drafts 列表交互

#### `Create Draft`

- 先选择 `Designed Product`
- 再进入 Step 1
- 若当前商品在所选店铺已有 `draft / active / under_review` listing，则弹提示：
  - `Create another draft`
  - `Open existing draft/listing`

#### `Duplicate`

- 复制 Draft 时默认复制：
  - 基础字段
  - 变体价格
  - 图片编排
- 不复制：
  - 上次任务结果
  - 平台返回 ID
  - 字段级错误

#### 列表批量操作

- 批量 `Validate` 仅对 Draft 执行，不自动提交
- 批量 `Submit` 仅允许同平台、同店铺、同提交模式的记录一起处理
- 批量 `Delete` 仅允许 `draft / validated_failed / archived`

### 12.5.4 Step 1 Choose Store 交互

- 平台切换后，`Store` 下拉仅展示该平台可用店铺
- 店铺切换后自动带出：
  - 默认 marketplace
  - 默认币种
  - 默认价格模板
  - capability level
- 当 `capability = export_only` 时：
  - 禁用 `Submit and Publish`
  - 自动把 `Listing Mode` 限定为 `export_package`
- 若该店铺对当前平台缺少必要 scope，页面底部提示阻断错误

### 12.5.5 Step 2 Choose Category 交互

#### 类目选择

- 支持关键字搜索 + 树形浏览两种方式
- 类目变更后必须二次确认：
  - `Changing category will refresh platform fields and may reset some values`

#### schema 联动

- 选中类目后自动拉取 `channel_category_schema`
- 若本地无缓存，则触发实时拉取并提示 `Loading platform rules...`
- 若拉取失败：
  - 保留已选类目
  - 阻止进入下一步
  - 提示用户重试或更换类目

#### 类目切换后的字段处理

- 对仍兼容的新旧字段：保留值
- 对新类目已不存在的字段：标记为 `orphan field`，不直接删除
- 用户确认后再执行清理，避免误删已填内容

### 12.5.6 Step 3 Edit Listing Info 交互

#### 字段分组导航

- 左侧导航根据 schema 动态生成
- 当前存在错误的分组显示红点
- 存在 warning 的分组显示黄点

#### 字段渲染规则

- `text / textarea / number / select / multi-select / boolean / date` 由 schema 驱动
- `enum` 字段优先展示下拉
- `array` 字段支持 `+ Add item`
- `object` 字段按子组展开

#### 标准字段与平台字段关系

- 标准字段优先展示，平台字段放在后部
- 当平台字段可由标准字段推导时，先自动填充，再允许用户覆盖
- 被用户手工覆盖后的字段要显示 `Customized` 标签，避免后续再次被自动覆盖

#### 文案生成辅助

- 可保留 `Generate from Designed Product` 按钮
- 点击后从 POD 商品标题、设计名、材质、颜色尺码生成初稿
- 生成只覆盖空字段，不覆盖用户已改过字段

### 12.5.7 Step 4 Variant Mapping 交互

#### 自动生成

- 默认从 POD 商品的销售 SKU 自动生成全量变体
- 若平台不支持某变体维度：
  - 自动尝试压平为单维度
  - 无法压平时直接报错，要求更换类目或拆商品

#### 行级编辑

- 支持单行编辑价格、条码、库存策略
- 行校验结果实时显示在 `Status`
- 点击某行时，下方显示 `platform_variant_payload_json` 预览

#### 批量编辑

- 支持按条件批量改价：
  - 全部
  - 某颜色
  - 某尺码
- 支持三种调价方式：
  - 固定值覆盖
  - 增减金额
  - 百分比调整

#### 删除变体

- 删除只是标记 `not_publish`
- 不真正删除原始 SKU
- Review 页需显示“已排除多少个变体”

### 12.5.8 Step 5 Image Arranger 交互

#### 图片序列

- 系统先按平台模板自动生成推荐顺序
- 用户可拖拽排序
- 主图必须唯一，设置新主图时自动取消旧主图

#### 模板替换

- 点击 `Replace Template` 后展示可用模板库：
  - white bg
  - front detail
  - back detail
  - lifestyle
  - size chart
- 模板替换后重新触发图片校验

#### 图片校验

- 每张图展示以下即时结果：
  - ratio
  - size
  - file size
  - background detect
  - text detect
  - watermark risk
  - subject fill
- 不合规图片允许保留在序列中，但提交前必须修复 `error`

#### 每平台单独适配

- 同一 Draft 的图片编排以当前平台为准
- 若用户从已有 Draft 复制到新平台，图片编排先复制，再重新按新平台校验

### 12.5.9 Step 6 Review & Submit 交互

#### Validate

- 点击 `Validate` 时执行四层校验：
  - 通用字段校验
  - 图片校验
  - 平台规则校验
  - 资质校验
- 校验结果要按：
  - Step
  - 字段
  - 严重级别
  - 修复建议
  四维展示

#### Submit as Draft

- 仅适用于支持平台 Draft 的渠道
- 提交成功后 `draft_status = submitted`
- 若平台返回异步处理，则任务进入 `waiting_platform`

#### Submit and Publish

- 仅在以下条件全部满足时可点击：
  - validation 无 error
  - store capability = `api_full`
  - 当前平台支持直接 publish

#### Export Package

- 对 `export_only` 平台高亮为主按钮
- 导出成功后：
  - 生成 package record
  - 下载按钮可见
  - Published Listings 支持手工绑定 external id

### 12.5.10 Publishing Tasks 交互

#### 列表联动

- 点击 `View` 打开右侧抽屉，不离开列表页
- 点击 `Edit` 直接跳回对应 Draft 的出错 Step

#### 重试

- 仅 `failed / partial_success` 任务可重试
- 重试前默认重新做一次 Validate
- 若当前 Draft 与提交时快照不一致，提示：
  - `Submit latest version`
  - `Retry with previous snapshot`

#### 日志展示

- 错误日志默认折叠展示
- 支持复制平台错误码和原始 message
- 对字段级错误增加“Jump to field”操作

### 12.5.11 Published Listings 交互

#### Sync

- `Sync` 用于主动拉取平台当前状态和最新快照
- 若平台不支持读接口，则按钮置灰并提示 `manual-sync only`

#### Unpublish

- 若平台支持下架接口，则触发真实下架
- 若平台仅支持手工操作，则弹窗提示：
  - `Please unpublish in platform console and sync status afterwards`

#### Clone to Store

- 从已发布 listing 克隆到新店铺时，本质上创建一个新的 Draft
- 复制标题、属性、变体、图片编排，但不复制 external id

#### Manual Bind External ID

- 用户手工录入平台商品 ID 后：
  - 系统创建 `channel_listing`
  - 状态来源标记为 `manual`
  - 后续允许继续同步状态或补录更多字段

### 12.5.12 并发与权限说明

#### 并发编辑

- 同一 Draft 被两人同时打开时，后进入者显示 `readonly warning`
- 若先进入者保存后版本变化，后进入者提交时提示冲突

#### 权限建议

- `Viewer`：只读
- `Operator`：可编辑 Draft、可导出
- `Publisher`：可提交发布、可下架
- `Admin`：可管理店铺连接、手工绑定 external id、处理异常状态

---

## 十三、数据表设计

## 13.1 设计原则

数据表设计遵循 4 个原则：

1. `POD 商品` 与 `渠道发布` 分离
2. `标准字段` 与 `平台专属字段` 分离
3. `当前状态` 与 `历史日志` 分离
4. `图片资产` 与 `图片编排方案` 分离

## 13.2 核心关系

```text
pod_good
  1 -> n channel_listing_draft
channel_store
  1 -> n channel_listing_draft
channel_listing_draft
  1 -> n channel_listing_variant
channel_listing_draft
  1 -> n channel_listing_media_plan
channel_listing_draft
  1 -> n channel_publish_task
channel_listing_draft
  1 -> 1 channel_listing
channel_publish_task
  1 -> n channel_publish_task_log
channel_listing
  1 -> n channel_listing_status_log
```

## 13.3 表一：`channel_store`

用途：保存店铺连接主体。

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | bigint PK | 主键 |
| `company_id` | bigint | 卖家公司 |
| `store_code` | varchar(64) | 内部店铺编码 |
| `store_name` | varchar(128) | 店铺名称 |
| `region_code` | varchar(32) | 区域 |
| `marketplace_code` | varchar(64) | 市场编码 |
| `capability_level` | varchar(32) | `api_full / api_limited / export_only` |
| `auth_status` | varchar(32) | `connected / expired / revoked / pending` |
| `status` | tinyint | 1=启用 0=停用 |
| `created_by` | bigint | 创建人 |
| `created_at` | datetime | 创建时间 |
| `updated_at` | datetime | 更新时间 |

建议索引：

- `idx_company_platform (company_id, platform)`
- `idx_company_status (company_id, status)`

## 13.4 表二：`channel_store_auth`

用途：保存授权凭证与 scope，和主店铺表拆开，便于权限控制。

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | bigint PK | 主键 |
| `store_id` | bigint | 关联 `channel_store.id` |
| `access_token` | text | 加密保存 |
| `refresh_token` | text | 加密保存 |
| `scope_json` | json | scope 列表 |
| `expires_at` | datetime | 过期时间 |
| `last_refresh_at` | datetime | 最近刷新时间 |
| `auth_payload_json` | json | 平台原始授权信息 |
| `created_at` | datetime | 创建时间 |
| `updated_at` | datetime | 更新时间 |

## 13.5 表三：`channel_category_schema`

用途：缓存平台类目规则与 schema，避免每次发布都实时查平台。

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | bigint PK | 主键 |
| `platform` | varchar(32) | 平台 |
| `marketplace_code` | varchar(64) | 市场 |
| `category_ref` | varchar(128) | 平台类目 ID |
| `category_name` | varchar(256) | 类目名 |
| `schema_version` | varchar(64) | 规则版本 |
| `schema_json` | json | 字段 schema |
| `variant_axes_json` | json | 允许的变体维度 |
| `image_rules_json` | json | 图片规则 |
| `required_attrs_json` | json | 必填字段摘要 |
| `source_updated_at` | datetime | 平台源数据更新时间 |
| `fetched_at` | datetime | 本地拉取时间 |

建议唯一索引：

- `uk_platform_market_category_ver (platform, marketplace_code, category_ref, schema_version)`

## 13.6 表四：`channel_listing_draft`

用途：发布草稿主表，是编辑器的核心对象。

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | bigint PK | 主键 |
| `company_id` | bigint | 卖家公司 |
| `pod_good_id` | bigint | 关联 POD 商品 |
| `store_id` | bigint | 关联渠道店铺 |
| `platform` | varchar(32) | 平台冗余字段 |
| `listing_mode` | varchar(32) | `auto_publish / draft_only / export_package` |
| `category_ref` | varchar(128) | 目标类目 |
| `schema_version` | varchar(64) | 使用的 schema 版本 |
| `draft_status` | varchar(32) | 草稿状态 |
| `validation_status` | varchar(32) | `not_started / passed / warning / failed` |
| `base_payload_json` | json | 标准字段快照 |
| `platform_payload_json` | json | 平台专属字段 |
| `validation_result_json` | json | 校验结果 |
| `last_submitted_at` | datetime | 最近提交时间 |
| `created_by` | bigint | 创建人 |
| `updated_by` | bigint | 更新人 |
| `created_at` | datetime | 创建时间 |
| `updated_at` | datetime | 更新时间 |

建议索引：

- `idx_company_store_status (company_id, store_id, draft_status)`
- `idx_pod_good_store (pod_good_id, store_id)`

## 13.7 表五：`channel_listing_variant`

用途：保存草稿下每个变体的映射结果。

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | bigint PK | 主键 |
| `draft_id` | bigint | 关联 `channel_listing_draft.id` |
| `pod_good_sku_id` | bigint | 内部 SKU ID |
| `shipsage_sku` | varchar(128) | 内部 SKU |
| `option1_name` | varchar(64) | 如 Color |
| `option1_value` | varchar(64) | 如 Black |
| `option2_name` | varchar(64) | 如 Size |
| `option2_value` | varchar(64) | 如 XL |
| `price` | decimal(10,2) | 售价 |
| `compare_at_price` | decimal(10,2) | 划线价 |
| `inventory_mode` | varchar(32) | `sync / fixed / ignore` |
| `inventory_value` | int | 固定库存值 |
| `barcode` | varchar(64) | 条码 |
| `platform_variant_payload_json` | json | 平台变体专属字段 |
| `row_validation_status` | varchar(32) | 行级校验状态 |
| `created_at` | datetime | 创建时间 |
| `updated_at` | datetime | 更新时间 |

建议索引：

- `idx_draft (draft_id)`
- `idx_draft_sku (draft_id, shipsage_sku)`

## 13.8 表六：`channel_listing_media_plan`

用途：保存图片编排方案，不直接等同于文件资产。

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | bigint PK | 主键 |
| `draft_id` | bigint | 关联草稿 |
| `seq_no` | int | 图片顺序 |
| `asset_type` | varchar(64) | `main_white_bg / detail_front / lifestyle_scene` |
| `source_asset_id` | bigint | 来源图片资产 ID |
| `platform` | varchar(32) | 平台 |
| `is_main` | tinyint | 是否主图 |
| `render_profile` | varchar(64) | 渲染模板 |
| `output_url` | text | 当前输出图 URL |
| `width` | int | 宽度 |
| `height` | int | 高度 |
| `file_size_kb` | int | 文件大小 |
| `validation_tags_json` | json | 图片校验标签 |
| `status` | varchar(32) | `ready / warning / failed` |
| `created_at` | datetime | 创建时间 |
| `updated_at` | datetime | 更新时间 |

## 13.9 表七：`channel_publish_task`

用途：记录每次提交平台的异步任务。

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | bigint PK | 主键 |
| `task_no` | varchar(64) | 任务编号 |
| `draft_id` | bigint | 草稿 ID |
| `store_id` | bigint | 店铺 ID |
| `platform` | varchar(32) | 平台 |
| `submit_mode` | varchar(32) | `draft / publish / export` |
| `task_status` | varchar(32) | 任务状态 |
| `request_payload_json` | json | 提交快照 |
| `response_payload_json` | json | 平台响应 |
| `error_code` | varchar(64) | 错误码 |
| `error_message` | text | 错误信息 |
| `retry_count` | int | 重试次数 |
| `started_at` | datetime | 开始时间 |
| `finished_at` | datetime | 结束时间 |
| `created_by` | bigint | 发起人 |
| `created_at` | datetime | 创建时间 |

建议索引：

- `uk_task_no (task_no)`
- `idx_draft_created (draft_id, created_at desc)`
- `idx_store_status (store_id, task_status)`

## 13.10 表八：`channel_publish_task_log`

用途：保存任务执行过程日志，便于排错。

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | bigint PK | 主键 |
| `task_id` | bigint | 关联任务 |
| `stage` | varchar(64) | `validate / upload_media / create_listing / update_inventory / publish` |
| `log_level` | varchar(16) | `info / warning / error` |
| `message` | text | 日志内容 |
| `detail_json` | json | 结构化详情 |
| `created_at` | datetime | 创建时间 |

## 13.11 表九：`channel_listing`

用途：保存平台侧最终商品映射结果。

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | bigint PK | 主键 |
| `draft_id` | bigint | 来源草稿 |
| `pod_good_id` | bigint | POD 商品 |
| `store_id` | bigint | 店铺 |
| `platform` | varchar(32) | 平台 |
| `external_product_id` | varchar(128) | 平台商品 ID |
| `external_parent_id` | varchar(128) | 平台父商品 ID |
| `external_variant_refs_json` | json | 平台变体映射 |
| `listing_status` | varchar(32) | 平台商品状态 |
| `sync_status` | varchar(32) | 同步状态 |
| `platform_snapshot_json` | json | 平台当前快照 |
| `last_sync_at` | datetime | 最后同步时间 |
| `created_at` | datetime | 创建时间 |
| `updated_at` | datetime | 更新时间 |

建议唯一索引：

- `uk_store_platform_product (store_id, platform, external_product_id)`

## 13.12 表十：`channel_listing_status_log`

用途：记录平台商品状态变化历史。

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | bigint PK | 主键 |
| `listing_id` | bigint | 关联 `channel_listing.id` |
| `from_status` | varchar(32) | 原状态 |
| `to_status` | varchar(32) | 新状态 |
| `source` | varchar(32) | `system / webhook / manual / polling` |
| `message` | text | 状态说明 |
| `payload_json` | json | 原始回包 |
| `created_at` | datetime | 创建时间 |

## 13.13 表十一：`channel_export_package`


| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | bigint PK | 主键 |
| `draft_id` | bigint | 草稿 |
| `platform` | varchar(32) | 平台 |
| `package_type` | varchar(32) | `zip / csv / excel / json` |
| `file_url` | text | 文件地址 |
| `manifest_json` | json | 文件清单 |
| `export_status` | varchar(32) | `processing / success / failed` |
| `created_by` | bigint | 导出人 |
| `created_at` | datetime | 导出时间 |

## 13.14 字段分层建议

为避免后续平台字段膨胀，建议明确分层：

- `base_payload_json`
  - 存标准字段，如标题、描述、品牌、重量、尺寸
- `platform_payload_json`
  - 存平台专属字段，如 Etsy 的 `who_made`
- `schema_json`
  - 存平台规则，不存业务值
- `platform_snapshot_json`
  - 存平台返回的当前状态快照

## 13.15 审计与安全要求

以下字段建议加审计：

- 店铺授权变更
- 草稿提交
- 图片替换
- 价格修改
- 平台状态手工回填

以下数据建议加密或脱敏：

- `access_token`
- `refresh_token`
- 平台返回的敏感店铺标识

---

## 十四、作为正式方案仍需补齐的内容

当前文档已经具备“方案评审稿”的主体结构，但若要作为正式方案落地，还建议补齐以下内容。

## 14.1 已基本具备的内容

- 业务目标与范围方向
- 平台分层接入策略
- 图片与字段设计原则
- 页面信息架构
- 页面流程与线框图
- 核心数据表设计

## 14.2 仍建议补齐的内容

| 项目 | 当前状态 | 为什么需要 | 建议产出 |
|------|----------|------------|----------|
| 范围边界 | 部分具备 | 还需明确哪些平台/动作本期不做 | `In Scope / Out of Scope` 清单 |
| 角色与权限 | 初步具备 | 还缺角色职责与审批边界 | 权限矩阵 |
| 状态流转规则 | 基本具备 | 还需把谁能触发什么状态说清楚 | 状态流转表 |
| 平台差异清单 | 部分具备 | 还缺按平台逐项列出“支持/不支持” | 平台能力矩阵 |
| 验收标准 | 缺失 | 没有验收标准很难排期与测试 | 功能验收项 + 数据验收项 |
| 异常场景 | 部分具备 | 还缺超时、限流、半成功、重复提交处理 | 异常处理章节 |
| 非功能要求 | 缺失 | 正式方案通常要有性能、审计、安全要求 | NFR 章节 |
| 上线策略 | 缺失 | 需要说明灰度方式和回滚口径 | rollout plan |
| 依赖与风险 | 部分具备 | 还需明确外部依赖方和阻塞点 | dependency/risk list |
| 指标与效果 | 缺失 | 需要定义上线后如何判断成功 | success metrics |

## 14.3 我认为最关键的 6 个缺口

如果只补最关键的一轮，建议优先补下面 6 项：

1. **平台能力矩阵**
   - 店铺授权
   - 草稿发布
   - 直接发布
   - 图片上传
   - 状态同步
   - 下架
   - 手工绑定
2. **验收标准**
   - 例如：
   - Shopify 能成功创建含 2 维变体、5 张图片的 draft listing
   - Etsy 能成功创建 draft 且回写 external id
   - SHEIN/Temu 能成功导出资料包并手工绑定 external id
3. **异常处理规则**
   - 重复提交如何幂等
   - 图片上传成功但 listing 创建失败如何补偿
   - 部分变体失败如何回滚或重试
4. **权限矩阵**
   - 哪类用户能连店铺、改价格、提交发布、手工绑定 external id
5. **上线范围与灰度策略**
   - 哪些客户先开
   - 哪些平台先开
   - 是否按 company whitelist 开关
6. **成功指标**
   - Draft 创建成功率
   - 首次发布成功率
   - 平均修复时长
   - 平均单商品发布时间

## 14.4 是否已经可以作为正式方案

我的判断是：

- **现在已经可以作为“正式方案 v1 评审稿”**
- **但还不建议直接作为“最终实施定稿”**

原因不是结构不完整，而是还缺少“决策性约束”：

- 本期精确范围
- 验收标准
- 异常与补偿规则
- 上线和灰度策略

这几项一旦补齐，这份文档就能从“设计方案稿”升级为更接近正式实施方案。

---

## 十五、建议优先级

## 15.1 产品优先级

建议先做：

1. `Channel Connections`
2. `Publishing Drafts`
3. `Create / Edit Draft` 六步向导
4. `Publishing Tasks`
5. `Published Listings`

原因：

- 先把“可编辑、可校验、可提交、可追踪”这一整条链路做通
- 列表页和详情页拆清后，后续加平台只是在 connector 和 schema 层扩展

## 15.2 技术优先级

先做平台无关能力：

1. `channel_store` 与授权体系
2. `channel_listing_draft` 草稿模型
3. `channel_category_schema` 规则缓存
4. `channel_listing_variant` 与 `channel_listing_media_plan`
5. `channel_publish_task` 异步任务中心
6. connector SDK / adapter interface

再做具体平台 connector。

---

## 十六、最终建议

### 产品建议

商品发布中心不要设计成“简单同步按钮”，而要设计成：

- 有草稿
- 有校验
- 有任务
- 有发布结果

的完整工作流系统。

### 数据建议

数据层不要按平台平铺字段，而要围绕：

- `store`
- `draft`
- `variant`
- `media plan`
- `task`
- `listing`

六个核心对象建模。

### 落地建议

最稳妥的第一期路径仍然是：

- **P0 自动化**：Shopify / Etsy / TikTok Shop / Amazon / Temu
- **P1 半自动**：SHEIN

Temu 的商品授权已有实际对接经验，一期可先做半自动+API预接入，待拿到半托管 Seller Access 后升级为全自动。页面和数据模型一开始就要按"六平台长期扩展"设计，而不是只为一个平台临时拼装。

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

截至 2026-04-15，我能从官方公开页面稳定确认 Shopify / Amazon / Etsy / TikTok Shop 的主要接入方向。

关于 SHEIN 与 Temu 的调研结论相比初稿有重要更新：

- **SHEIN**：公开官方资料能证明其存在 Marketplace 与合作伙伴接入，但不足以给出可靠的公开 API 字段字典或图片硬约束，一期设计为"先半自动，后私有接入"
- **Temu**：调研发现其开放平台 API 体系远比预期完整，包括 goods/add（发布商品）、iles/upload_image（图片上传）等多个已确认可用的接口，以及明确的授权体系和分区域的 API 接入地址。但完整的 goods/add 字段属性字典仍未公开（goods_attr_list 接口为内部文档），且接入需要 IP 白名单和主账号授权，因此本期仍建议以半自动资料包作为过渡方案，待获得半托管 Seller Access 后再推进 API 对接
