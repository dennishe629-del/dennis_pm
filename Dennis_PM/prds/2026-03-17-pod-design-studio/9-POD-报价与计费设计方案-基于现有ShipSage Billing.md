# POD 报价与计费设计方案（基于现有 ShipSage Billing）

> **用途**：基于现有 ShipSage Billing 代码结构，输出 POD 业务在系统内的报价与计费设计方案。
> **定位**：本文件是方案稿，用于产品、业务、技术评审，不替代现有 PRD、操作手册和问题清单。
> **关联文档**：
> - `8-POD-计费业务-业务对齐问题清单.md`
> - `6-PRD-20260402-v6-ShipSage-卖家设计器-简化版.md`
> - `6-POD-操作指导手册.md`
> **创建日期**：2026-04-13
> **最后更新**：2026-04-17（v2 方案修订：锁定运费复用模式、款式字段用 customer_sku、action_date 版本分流、成本核算口径）

---

## 一、方案结论

基于现有代码结构 + 多轮业务对齐结论，POD 采用"双轨计费 + 最大化复用现有运费体系"设计：

- **POD 基础费**：新增独立费用类型，按 `底衫 SKU` 粒度配置单价
- **运费**：**完全复用**现有 `app_shipsage_shipping_fee_rate`（weight × zone × service_id），不新建任何运费表
  - `≤ 13oz`：所有 zone 配置成同一个固定价（例如 $4.50），体现"2 件内整单固定价"
  - `> 13oz`：按美国 VIP 分区价配置
  - 每个 `service_id`（FedEx/USPS/UPS 等）独立配置自己的 1-13oz 固定值
- **底衫成本**：复用现有 `app_bi_warehouse_rent` 做仓租摊销核算（内部毛利用，不对客）
- **订单总价**：`POD 基础费 + 运费`
- **不收取**：handling fee、packing fee、receiving fee、return fee、storage fee
- **版本切换**：按 `action_date` 分流，与现有 `company_quote_vip` 机制一致

这是因为现有系统的核心模型是“按费用类型配置版本”，而不是“按商品 SKU 配置一个总价”：

- 客户报价版本由多个 `fee_version_id` 组成
- 运费是独立的重量 × Zone 模型
- 账单落库按费用大类分表保存

因此，POD 如果想长期可维护，必须作为一条独立的费用主线进入现有 Billing，而不是伪装成旧费用。

---

## 二、代码现状对应的业务含义

### 2.1 现有客户报价不是“商品报价”，而是“费用版本组合”

现有 ShipSage 客户报价配置，核心是给客户绑定一组固定的费用版本：

- 仓储费
- 操作费
- 运费
- 收货费
- 退件费
- 包材费
- 杂费

业务含义是：

- 先给客户指定“你用哪套价格版本”
- 后续实际收费时，再按业务动作去找对应版本计算

这意味着现有系统天然支持：

- 时间版本化
- 客户级差异化
- 历史报价追溯

但也意味着：

- 现有模型并不适合直接表达“某件衣服某个颜色某个尺码多少钱”

### 2.2 现有运费是独立的物流价格体系

运费目前是一套非常标准的物流计费模型：

- 通过 `service_id` 选择渠道
- 通过 `zone` 和 `weight` 查表取价
- 支持服务配置、客户覆盖、附加费、账单对账

它适合处理：

- FedEx / USPS / Amazon Shipping 等承运商费用
- tracking number、billed weight、zone、carrier 这些物流字段

它不适合处理：

- POD 产品基础价
- 颜色差价
- 尺码差价

### 2.3 现有账单模型是“按费用类型分表”

当前账单类型固定为：

- `Handling Fees`
- `Shipping Fees`
- `Packing Fees`
- `Return Fees`
- `Receiving Fees`
- `Storage Fees`
- `Misc Fees`

业务上这说明：

- 每种费用类型在报表、发票、余额流水里都有明确语义
- 如果把 POD 基础费塞进 `Handling Fees`，会让财务和客户都误解为仓库操作费
- 如果塞进 `Shipping Fees`，会和物流对账逻辑混在一起
- 如果塞进 `Misc Fees`，短期能用，长期会导致口径混乱

---

## 三、POD 业务与现有 Billing 的核心差异

### 3.1 POD 的基础费维度不是重量，而是商品变体

从当前业务资料看，POD 产品主数据已经包含：

- `customerSku`
- `color`
- `size`

而截图中的价格规则是：

- 同款式不同颜色价格不同
- 同颜色不同尺码组价格不同
- 例如 `S-XL` 是一档，`2XL` 是另一档

所以 POD 基础费本质上是：

- `POD 产品/款式`
- `颜色`
- `尺码组`
- `基础费`

这和现有物流运费的 `weight × zone` 是两套完全不同的计费维度。

### 3.2 POD 当前业务只收两种费用

按照当前业务输入，POD 的客户价格只包含：

- `基础费用`
- `运费`

不包含：

- 仓储费
- 操作费
- 收货费
- 包材费
- 杂费

这意味着在产品设计上，POD 业务必须从现有 Billing 的全量费用模型中“裁剪出一条简化计费链路”。

### 3.3 POD 运费：完全复用现有运费表 + 数据配置特殊

经业务确认，POD 运费规则如下：

- `≤ 13oz`（约等于 2 件 T 恤）：整单固定价（如 $4.50），所有 zone 同价
- `> 13oz`：按美国 VIP 标准分区价
- 每个物流渠道（`service_id`）各自配置自己的 1-13oz 固定值和 13oz+ 分区价

**关键设计决策**：不新建任何 POD 专属运费表，完全复用 `app_shipsage_shipping_fee_rate`，通过"**1-13oz 段的所有 zone 行配置成相同价格**"这个特殊配置来表达"2 件内固定价"。

> 这样做的好处：
> - 运费查询逻辑 `lookup(weight, zone, service_id)` 零改动
> - 没有"件数判断"分支，重量换算自然实现业务规则
> - 现有运费的版本管理、客户覆盖、账单对账全部直接可用
> - 新老运费在一张表里，不会出现"POD 订单走 A 表、常规订单走 B 表"的分裂

### 3.4 13oz 阈值的已知局限（未来扩展）

当前 13oz 阈值仅对 T 恤品类成立。未来若上线卫衣（~16-24oz/件）、帽子（~3-4oz/件）等新品类：

| 品类 | 单件重量 | 13oz 阈值是否适用 |
|------|---------|------------------|
| 常规 T 恤 | ~6-7oz | ✅ |
| 卫衣 | ~16-24oz | ❌ 1 件就超 |
| 帽子 | ~3-4oz | ⚠️ 可装 3-4 件 |

**业务确认的演进方向**：多品类上线时（预计时间较晚），运费切换阈值从"重量"改为"件数 + 品类"：

```
未来扩展逻辑（不在 MVP 范围）：
  if qty <= 2:
    shipping_fee = flat_by_category(category, service_id)
  else:
    shipping_fee = lookup(shipping_fee_rate, weight, zone, service_id)
```

**MVP 阶段**：保留现有重量阈值设计，代码实现时在运费调用点预留切换点，避免未来大改。

---

## 四、推荐业务设计

## 4.1 总体结构

建议 POD 报价和计费采用以下结构：

### 报价侧

- 客户继续保留现有 `company quotation`
- 在现有 `fee_version` JSON 中仅新增 **一个** 字段：`pod_base_fee_version_id`
- **不新增** `pod_shipping_fee_version_id` —— POD 运费直接指向现有 `shipping_fee_version_id`，通过版本数据配置（1-13oz 所有 zone 同价）表达业务规则

### 计费侧

- POD 基础费单独计费、单独落账为 `POD Base Fees` 账单类型
- 运费继续走现有 `Shipping Fees` 链路（查表逻辑零改动）
- 仓租作为**内部成本**用 `storage_fee` 链路摊销（不对客呈现）

### 展示侧

订单详情、报价页、账单页中，明确展示：

- `POD Base Fees`
- `Shipping Fees`
- `Total`

---

## 4.2 报价设计

### 设计目标

报价层要解决的是：

- 某个客户当前生效的是哪套 POD 基础费
- 某个客户当前生效的是哪套 POD 运费
- 历史报价可回溯
- 可以支持 VIP / 标准价 / 客户专属价

### 建议做法

在现有客户报价版本 `company_quote_vip.fee_version` JSON 中**仅新增一个字段**：

- `pod_base_fee_version_id`

这样一个客户在某个时间点的完整价格上下文就是：

- `shipping_fee_version_id`（现有，POD 专属一版：1-13oz 配平 + 13oz+ VIP 分区价）
- `storage_fee_version_id`（现有，仓租成本核算用）
- `pod_base_fee_version_id`（新增，POD 基础费版本）

### 版本切换机制：action_date 分流

**完全沿用现有机制**：

- 客户的多个 `company_quote_vip` 记录以 `start_date` / `end_date` 区分生效期
- 订单进入时按 `order.action_date` 查匹配的报价版本
- **跨版本订单不需要人工判断**——旧订单自动取旧版本价，新订单自动取新版本价
- 历史订单回溯时价格稳定，不受后续版本调整影响

### 为什么不建议直接用现有 `misc_fee_version_id`

原因有三点：

- `misc` 语义过宽，无法清晰表达 POD 基础费
- 后续财务和 BI 很难把 POD 毛利单独拆出来
- 发票给客户看时，“Misc Fees”可读性很差

### 报价粒度：底衫 SKU 为主键

**最终结论**：POD 基础费率表以 `base_customer_sku`（底衫 SKU 的 customer_sku）作为唯一定位主键。

**理由**（经 PRD v6 模型对齐 + 业务确认）：

- PRD v6 中，POD 产品（底衫）与 POD 商品均存在 `GT_Catalog` 中，`customer_sku` 已是颜色 × 尺码粒度的 variant 主键
- PRD v6 **没有定义独立的 `style` 字段**，款式只是多个底衫 SKU 的逻辑聚合名
- 业务已确认：`base_customer_sku` 已 100% 绑定颜色和尺码信息
- 以 `customer_sku` 为主键避免与 `GT_Catalog` 主数据出现双份维护

### 报价字段维度

报价表字段构成：

- **主键**：`pod_base_fee_version_id + base_customer_sku`
- **价格**：`unit_price`（每件价，多件 = 单价 × 件数）
- **冗余字段**（用于展示、报表、对账，不做查询主键）：
  - `style_name`（款式名文本，例如 "5000LGildan Heavy Cotton Women's T-shirt"）
  - `color`（颜色标签，例如 "Black"）
  - `size`（**具体尺码**，细到 S / M / L / XL / 2XL / 3XL 每一档）
  - `category`（品类，例如 "Women's clothing" / "Unisex"）

### 颜色差价与尺码差价

经业务确认：

- **每个颜色各自定价**（不做"基础色 + 特殊色加价"二档简化）
- **尺码细化到每个具体尺寸**（不做 S-XL / 2XL / 3XL+ 尺码组聚合）
- 不支持"款式整体调价"批量操作——报价维护就是 SKU 级逐行

### 导入方式：复用 BillingFeeService 模式

经代码库分析，现有 `BillingFeeService`（`app\Modules\Application\ShipSage\ADMIN\Services\PL4\BillingFeeService.php`）已提供完整的 Excel 导入基础设施：

- `ExcelAwareTrait` + `FileAwareTrait`（基础能力）
- `getFileData(filePath, null, ['headerIndex' => 1])`（Excel 解析）
- `validateTemplateTitlesAndRequireTitles()`（表头校验）
- `saveFeeAndBalanceLog()`（批量入库 + 账单版本联动）

POD 基础费导入直接复用该模式，新增 `storeByPodBaseFeeImport()` 方法即可。

**建议的 Excel 模板列**（与现有业务报价表截图对齐）：

| Excel 列名 | 对应 DB 字段 | 必填 |
|-----------|-------------|------|
| `Category(*)` | `category` | 是 |
| `Style(*)` | `style_name` | 是 |
| `Customer SKU(*)` | `base_customer_sku` | 是 |
| `Color(*)` | `color` | 是 |
| `Size(*)` | `size` | 是 |
| `Unit Price(*)` | `unit_price` | 是 |
| `Currency` | `currency` | 否，默认 USD |

> Excel 中的 `fabric` / `ingredient` / `picture` 列属于 POD 产品主数据，**不进入报价表**，由 `GT_Catalog` 维护。

---

## 4.3 计费设计

### 计费原则

POD 业务的计费原则建议如下：

- 基础费按“真正完成生产”的成品计费
- 运费按“真正发货”的物流费用计费
- 两者分别入账，再汇总总价

### POD 基础费计费时点

建议以下两个节点选一个作为正式收费点：

- `热压完成并 QC Pass`
- `进入 Pack 前`

推荐优先选择：

- `QC Pass`

原因：

- 如果热压失败重印，不应提前锁定最终收费
- 只有质检通过的商品才是真正可交付商品
- 方便控制“失败不收费、成功才收费”的口径

### 运费计费时点

运费保持现有习惯：

- 预报价阶段给出预估运费
- 实际账单按真实发货或物流对账入账

### 订单总价公式

统一口径：

- `订单总价 = POD 基础费合计 + 运费合计`

其中：

- POD 基础费 = 各 POD 商品行按变体价 × 数量求和
- 运费 = 按订单或包裹规则计算

---

## 五、推荐的数据模型

以下为业务设计层面的推荐，不是最终 ERD。

### 5.1 客户报价版本（扩展现有 JSON）

在现有 `app_shipsage_company_quote_vip.fee_version` JSON 中**仅新增一个字段**：

```json
{
  "storage_fee_version_id": 5,          // 现有，仓租成本核算用
  "handling_fee_version_id": 3,          // 现有
  "shipping_fee_version_id": 8,          // 现有，POD 专属版本（1-13oz 配平 + 13oz+ VIP 分区价）
  "receiving_fee_version_id": 2,         // 现有
  "return_fee_version_id": 4,            // 现有
  "packing_material_fee_version_id": 6,  // 现有
  "misc_fee_version_id": 1,              // 现有
  "pod_base_fee_version_id": 12          // 【新增】POD 基础费版本
}
```

**无需改动表结构**，仅在 JSON schema 中新增一个键。

### 5.2 POD 基础费版本主表（新增）

`app_shipsage_pod_base_fee_version`：

| 字段 | 类型 | 说明 |
|------|------|------|
| `pod_base_fee_version_id` | bigint PK | 版本号 |
| `name` | varchar(100) | 版本名称，例如 "POD Base Fee 2026-Q2 US VIP" |
| `quote_mode_id` | int | 报价模型（复用现有 QuoteMode 枚举） |
| `vip_level_id` | int | VIP 级别（复用现有） |
| `start_date` | date | 生效日期 |
| `end_date` | date | 失效日期 |
| `status` | tinyint | 状态（草稿/生效/停用） |
| `currency` | varchar(10) | 币种，默认 USD |

### 5.3 POD 基础费明细表（新增）

`app_shipsage_pod_base_fee_rate`：

| 字段 | 类型 | 说明 | 用途 |
|------|------|------|------|
| `id` | bigint PK | 自增主键 | 物理主键 |
| `pod_base_fee_version_id` | bigint FK | 版本号 | 关联版本主表 |
| `base_customer_sku` | varchar(100) | **底衫 SKU 主键** | 唯一定位颜色 × 尺码 variant |
| `unit_price` | decimal(10,2) | 每件单价 | 核心价格 |
| `currency` | varchar(10) | 币种 | 默认 USD |
| `style_name` | varchar(255) | 款式名（冗余） | 展示、报表 |
| `color` | varchar(50) | 颜色（冗余） | 展示、报表、对账 |
| `size` | varchar(20) | 尺码（冗余，细到每档） | 展示、报表 |
| `category` | varchar(50) | 品类（冗余） | 为未来品类阈值切换预留 |

唯一键：`(pod_base_fee_version_id, base_customer_sku)`

索引：

- `idx_version_sku (pod_base_fee_version_id, base_customer_sku)`
- `idx_version_style (pod_base_fee_version_id, style_name)`（批量维护用）

**设计说明**：

- `base_customer_sku` 作为业务主键，与 `GT_Catalog.customer_sku` 一一对应
- `style_name / color / size / category` 全部为冗余字段，查询时不作为主键，仅展示用
- **不设置 `style_code` 独立维度**——款式只是同一 `style_name` 下多条记录的逻辑聚合，不支持"款式整体调价"批量操作

### 5.4 （已删除）POD 运费表

> **本节在 v2 修订中删除**。
>
> 经业务确认，POD 运费完全复用现有 `app_shipsage_shipping_fee_rate`，通过"1-13oz 所有 zone 同价"的数据配置方式表达"2 件内固定价"业务规则，**不新建任何 POD 专属运费表**。

### 5.5 POD 账单明细表（新增）

`app_shipsage_balance_pod_base_fees`：

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | bigint PK | 自增主键 |
| `company_id` | int | 客户 ID |
| `balance_log_id` | bigint FK | 账单流水 |
| `quote_mode_id` | int | 报价模型 |
| `pod_base_fee_version_id` | bigint FK | 使用的版本号 |
| `order_id` | bigint | 订单号 |
| `shipment_id` | bigint | 发货单号 |
| `base_catalog_id` | bigint | 底衫 SKU catalog_id（关联 GT_Catalog） |
| `base_customer_sku` | varchar(100) | 底衫 SKU 编码 |
| `pod_good_catalog_id` | bigint | POD 销售 SKU catalog_id |
| `color` | varchar(50) | 颜色 |
| `size` | varchar(20) | 尺码 |
| `qty` | int | 数量 |
| `unit_price` | decimal(10,2) | 单价 |
| `amount` | decimal(12,2) | 小计 = unit_price × qty |
| `scheme_id` | bigint | 设计方案 ID |
| `action_date` | datetime | 计费动作时间（用于版本分流） |
| `status` | tinyint | 状态（正常/撤销/退款） |

**业务意义**：

- 每条账单明细可回溯到"哪个订单的哪个发货单、哪件底衫、哪个颜色尺码、哪个设计方案"
- `action_date` 既用于版本分流，也用于账单周期归属
- 使用 `base_catalog_id` + `pod_good_catalog_id` 双重关联，便于和 POD 数据模型打通

---

## 六、推荐流程

## 6.1 报价配置流程

1. Admin 创建 `POD 基础费版本`（填写名称、生效期、币种）
2. Admin 上传 Excel 导入报价（列：Category / Style / Customer SKU / Color / Size / Unit Price）
3. 系统校验 `base_customer_sku` 是否存在于 `GT_Catalog`，不存在则报错
4. Admin 为 POD 客户配置 `shipping_fee_version_id` 指向 POD 专属运费版本
   - 该版本的 1-13oz 段所有 zone 同价
   - 13oz+ 按美国 VIP 分区价
5. Admin 在 `company_quote_vip` 中绑定客户 + 两个 version_id + 生效期

## 6.2 订单报价流程

1. 订单进入系统，取 `order.action_date`
2. 查 `company_quote_vip` WHERE `company_id = X` AND `action_date BETWEEN start_date AND end_date`
3. 从 `fee_version` JSON 取 `pod_base_fee_version_id` 和 `shipping_fee_version_id`
4. 【基础费】逐订单行：
   - 根据订单 SKU 找到对应的 `base_customer_sku`（通过 `pod_good_items` 映射）
   - 查 `pod_base_fee_rate` WHERE `pod_base_fee_version_id = N` AND `base_customer_sku = Y`
   - 行金额 = `unit_price × qty`
5. 【运费】：
   - 计算订单总重量 `total_weight` 和目的地 `zone`
   - 查 `shipping_fee_rate` WHERE `shipping_fee_version_id = N` AND `service_id = S` AND `weight >= total_weight` AND `zone = Z`
   - ≤13oz 时自动命中"所有 zone 同价"行，≥13oz 时命中对应 zone 行
6. 返回：POD 基础费 + 运费 + 总价

## 6.3 实际计费流程

1. 仓库生产完成（热压、裁剪、质检）
2. 在 `QC Pass` 节点触发 POD 基础费计费，写入 `app_shipsage_balance_pod_base_fees`
3. 发货确认后触发运费计费，写入现有 `app_shipsage_balance_shipping_fees`
4. 汇总到客户 `balance_log` 和账单

## 6.4 成本核算流程（内部毛利，不对客呈现）

1. 底衫采购入库，记录 `purchase_price` 到 `GT_Catalog` 或采购表
2. 按 `storage_days` 摊销仓租：`rent_amortization = unit_warehouse_rent_fee × storage_days × usage_rate`
3. POD 订单发货后，BI 侧计算：
   - 毛利 = POD Base Fees + Shipping Fees - (purchase_price + rent_amortization + 物流实际成本)
4. 仓租明细挂在现有 `app_shipsage_balance_storage_fees` 对应的 POD 底衫 SKU 下，不单独建表

---

## 七、MVP 与标准版方案

## 7.1 MVP 方案（v2 修订后）

> v2 修订：MVP 也直接上标准账单类型，不再走"Misc Fees 临时挂靠"过渡方案，因为业务规则已全部锁定。

### MVP 范围

- 新增 `pod_base_fee_version_id` 到 `company_quote_vip.fee_version` JSON
- 新增 `app_shipsage_pod_base_fee_version` 版本主表
- 新增 `app_shipsage_pod_base_fee_rate` 费率明细表
- 新增 `app_shipsage_balance_pod_base_fees` 账单明细表
- 新增账单类型 `POD Base Fees`（对客发票显示名 "POD Base Fees"）
- 运费**完全复用现有表**，仅配置 POD 专属的 `shipping_fee_version_id`
- 支持 Excel 批量导入（复用 `BillingFeeService` 模式）

### MVP 不做

- 不做 UI 内单条 SKU 价格编辑（仅 Excel 导入）
- 不做按"款式"批量调价
- 不做按 `category` 区分的运费阈值（仅 T 恤场景，13oz 重量阈值）
- 不做仓租摊销的 UI 配置（仅后台 SQL 或脚本初始化）

### MVP 优势

- 业务语义清晰，账单口径一次性到位
- 无需后续补结构
- 运费零新建表，开发量集中在基础费侧

## 7.2 未来扩展方向（多品类）

当上线卫衣、帽子、帆布袋等新品类时（预计较晚），需要以下扩展：

### 数据模型扩展

- `app_shipsage_pod_base_fee_rate` 的 `category` 字段启用为查询维度
- 新增 `process`（工艺）字段：单面印 / 双面印 / 烫画 / DTG，支持同款式不同工艺差价

### 运费逻辑扩展

引入"件数 + 品类"双判断：

```text
if qty <= 2:
    shipping_fee = flat_fee_by_category(category, service_id)  # 每个品类自己的固定价
else:
    shipping_fee = lookup(shipping_fee_rate, weight, zone, service_id)
```

- 新增轻量配置表或 `fee_version` JSON 扩展存"每品类 2 件内固定价"
- MVP 代码实现时在运费调用点预留切换点，避免未来大改

### BI 扩展

- 毛利分析按 `category / process` 维度拆分
- 退款、返工按 POD 维度单独统计

---

## 八、为什么本方案推荐“POD 基础费独立”

从业务和系统结构两方面看，独立都是更优解。

### 业务上

- POD 基础费不是仓库操作费
- POD 基础费不是物流运费
- POD 基础费是商品制造/空白货品成本的一部分

### 系统上

- 现有运费链路天然围绕 `tracking/zone/weight/service_code`
- 现有 handling 链路天然围绕 `pick/pack/warehouse action`
- 现有 misc 链路只是补充类费用，不适合作为主收费类型

因此，独立 POD 费用类型才能保证：

- 账单清楚
- 财务清楚
- 客户清楚
- 后续代码不越来越难维护

---

## 九、业务已确认的决策清单（v2 锁定）

经多轮业务对齐，以下决策已锁定：

| 决策点 | 结论 |
|--------|------|
| 基础费维度 | 底衫 SKU 级（`base_customer_sku`），颜色每色独立定价、尺码细到每档 |
| 款式字段 | 不独立建模，冗余存 `style_name`，不支持"款式整体调价" |
| 运费模型 | 完全复用现有 `shipping_fee_rate`（weight × zone × service_id） |
| 运费阈值 | 13oz（约 2 件 T 恤），每个 `service_id` 独立配置 |
| 运费切换方式 | 靠"1-13oz 所有 zone 同价"数据配置实现，**不新建 POD 运费表** |
| 底衫成本 | 采购价 + 仓租摊销（复用现有 `warehouse_rent` + `storage_fee` 链路） |
| 版本切换 | 按 `action_date` 分流（与现有 `company_quote_vip` 机制一致） |
| 账单类型 | 新增 `POD Base Fees`（对客发票显示名） |
| 报价导入 | Excel 批量导入，复用 `BillingFeeService` 模式 |
| 基础费计费时点 | `QC Pass` 触发 |
| 运费计费时点 | 发货确认触发 |

## 十、仍需业务补充的数据

1. 每个 `service_id`（FedEx / USPS / UPS 等）的 1-13oz 固定价具体值
2. 每个 `service_id` 的 13oz+ 美国 VIP 分区价表（对应现有 shipping_fee_rate 数据）
3. 首批上线的底衫 SKU 清单（Category / Style / Customer SKU / Color / Size / Unit Price）
4. 新版本与旧版本切换的 `start_date`（首次上线的生效日期）

---

## 十一、最终建议

基于 v2 修订，本方案已全部业务决策锁定，建议直接进入实现阶段：

### 第一阶段（本方案已完成）

- ✅ 输出业务确认结论（见第九节）
- ✅ 锁定基础费维度、运费维度、计费时点

### 第二阶段（下一步）

- 输出独立 PRD 文档《POD 报价与计费 PRD》（按现有 `templates/prd-template-cn.md` 模板）
- 明确 Admin 页面、接口、字段级改造点

### 第三阶段（实现）

- 按 PRD 开发，MVP 范围内容全部上线（不走 Misc Fees 临时挂靠过渡方案）

**方案关键结论**：`POD 基础费独立 + 运费 100% 复用现有表` 是兼容性最好、业务语义最清晰、后续维护成本最低的方案，且 MVP 实现复杂度集中在基础费侧（1 张版本表 + 1 张费率表 + 1 张账单表 + 1 个 Excel 导入服务）。
