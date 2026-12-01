# ShipSage 订单模块系统文档

> **2026-12-01 已按代码逐条核对改正。** 依据是 app.gaatu.com 2026-11-24 版（HEAD `8168ecd7`）和生产只读库，逐条记录见 `核查记录-20261201/01-订单模块.md`。原 2026-11-30 抽查结论块已撤下，正文以本版为准。
>
> 仍未核实的事项：
>
> - 订单展示状态（`order_state`）里"已签收 / 部分签收 / 已退货"的完整判定细节只核到方法名，没有逐行读。
> - §6.1 各销售平台的接入方式（接口拉单、文件导入、EDI）没有逐个核对，只核对了代码里有对应的集成模块或站点编号。
> - `GT_USPSShipping.status` 只见到 `CREATED` 一个取值写入，是否还有别的写入点没有穷举。
> - `fulfilled_by_shipsage = 1` 是哪段导入代码写入的没有追；只确认了把它改成 2 的定时任务只处理公司 1。
> - 库里少量 `status = 'GROUPED-manually create shipment'` 这类非枚举值的来源没有追。
> - §8 各接口的功能说明按接口名归纳，没有逐个读实现。

> 原始生成：2026-03-17。修订：2026-12-01，dennis.he。
> 本文是系统文档，可以出现表名、字段名、类名。术语：费用组 = service group，渠道 = service code，承运商 = carrier。

---

## 一、系统架构概述

### 1.1 总体分层

```
app.gaatu.com/
├── app/Foundation/               # 基础层：BaseService / BaseRepository / BaseModel / BaseEnum 等
├── app/Console/Kernel.php        # 定时任务（SD 各步骤的调度在 scheduleSmartDistribution）
├── app/Modules/
│   ├── Application/ShipSage/
│   │   ├── OMS/                  # 客户门户（直客）
│   │   ├── OE/                   # OEM 合作方门户
│   │   ├── ADMIN/                # 内部运营后台
│   │   ├── WMS/                  # 仓内作业（app.gaatu.com 里的 WMS 模块）
│   │   ├── POD/、SCM/、VDM/      # POD、供应链采购、POD 供应商代发
│   │   └── BI/、DAS/、MMS/、WOS/
│   ├── Business/BIZ/             # 跨模块业务层
│   │   ├── Services/SmartDistributionService.php      # SD 各步骤入口（约 116KB）
│   │   ├── Services/SmartDistributionQueueService.php # 按状态取单、推入队列
│   │   ├── Repositories/SmartDistribution/            # SD 各步骤的业务逻辑
│   │   ├── Jobs/SmartDistribution/                    # SD 各步骤的队列 Job
│   │   └── Console/Commands/SmartDistribution/        # SD 各步骤的 artisan 命令
│   ├── DB/ERP/                   # Production 库的表映射、枚举、migration
│   ├── DB/APP/                   # app.shipsage.com 库
│   ├── DB/WMS/                   # wms 库
│   └── Integration/              # 销售平台、承运商等第三方集成
└── client/ShipSage/              # 前端（Nuxt / Vue 2）
```

### 1.2 SD 相关文件

目录 `app/Modules/Business/BIZ/Repositories/SmartDistribution/`：

| 文件 | 说明 |
|------|------|
| SmartDistributionBaseRepository.php | SD 各步骤共用方法 |
| ConfirmRepository.php | 确认：余额校验、14 项转人工检查、自动确认 |
| GroupRepository.php | 分组：生成合并组号 `combine_group_id`，写 `GT_TransactionGroup` |
| CreateVariationRepository.php | 创建发货方案的辅助：解析分组、取可发仓、清理旧方案、把状态改为方案已创建 |
| CreateVariationV3Repository.php | 创建发货方案的现行实现（整箱 / 非整箱 / 合并订单三种），含自动拆包（每个方案最多 6 个包裹） |
| FilterVariationRepository.php | 筛选发货方案：删掉库存不足或违反仓库优先级的方案（只对公司 1 生效） |
| RateVariationRepository.php | 运费报价并选定方案；含 Amazon Buy Shipping、Veeqo 两条专用路径 |
| AmzBuyShippingFedexRepository.php | 通过 Amazon Shipping v2 用自有 FedEx 账号买 206 渠道面单（2026-10 新增） |
| CreateShipmentRepository.php | 库存分配（`store.by-allocate-inventory`）和创建发货单（`store.by-create-shipment`）都在这里 |
| LabelRepository.php | 生成面单，19 条分支 |
| SyncToWmsRepository.php | 下发 WMS（或转给 POD 供应商代发） |
| AutoSelectWarehouseRepository.php | 自动选仓补救任务，不在主流程里 |

### 1.3 数据库连接

代码里的连接名见 `app/Foundation/Enum/DBConnections.php`。三个库在同一个 MySQL 实例上。

| 连接名 | 库 | 本文涉及的表 |
|--------|--------|--------|
| ERP | `Production` | GT_Transaction、GT_TransactionExt、GT_TransactionGroup、GT_USPSShipping、GT_USPSShippingDetail、GT_USPSShippingTrx、GT_USPSShippingAddress、GT_USPSShippingExt、fulfillable_variation、fulfillable_variation_strategy、fulfillable_shipment、fulfillable_shipment_detail、fulfillable_shipment_rate、customer_address、GT_Inventory、app_oms_order_queue、app_oms_order_action、app_oms_order_y2、wms_shipment |
| APP | `app.shipsage.com` | 报价、分区等配置（本文不展开） |
| WMS | `wms` | gaatu_order、shipment 等仓内表 |

注意：`app_oms_order_queue`、`app_oms_order_action`、`app_oms_order_y2`、`wms_shipment` 名字像 APP 或 WMS 的表，实际都在 `Production` 库，代码里也走 ERP 连接（`DB/ERP/Repositories/OrderQueueRepository.php` 等）。

---

## 二、核心数据模型

### 2.1 订单主表：GT_Transaction

**Model**：`App\Modules\DB\ERP\Models\Transaction`；常用仓库类 `DB/ERP/Repositories/TransactionV2Repository.php`
**主键**：`trx_id`（varchar 100）

> 一个平台订单（`order_id`）对应多条 GT_Transaction，**每个商品行一条**，数量在 `qty_purchased`。
> 合并组号、面单来源、风险订单标记都**不在**这张表上，见 §2.2、§2.3。

#### 2.1.1 基本信息

| 字段 | 类型 | 索引 | 说明 |
|------|------|------|------|
| trx_id | varchar(100) | PRI | 订单行 ID |
| order_id | varchar(100) | MUL | 平台订单号（一对多） |
| amazon_order_id | varchar(100) | MUL | Amazon 订单号 |
| wayfair_po_number | varchar(100) | MUL | Wayfair 采购单号 |
| walmart_po_id | varchar(100) | MUL | Walmart 采购单号 |
| item_id | varchar(100) | MUL | 销售商品 ID，关联 GT_Item，再按 sku 关联 GT_Catalog |
| ebay_username | varchar(255) | MUL | 历史字段名，存店铺账号名；SD 分组时作为一个分组维度 |
| sales_account_id | int | | 店铺账号 ID |
| title | varchar(100) | | 商品标题 |
| listing_type | varchar(100) | | 刊登类型 |
| qty_purchased | int | | 购买数量 |
| trx_site_id | varchar(100) | MUL | 销售站点编号，取值见 `Site` 枚举（如 2000 Amazon US、7000 Shopify、26000 Temu OMS、29000 Shein） |
| fulfillment_channel | varchar(100) | MUL | 平台履约方式。为空表示由 ShipSage 发货；SD 只取为空或 `AMAZON_VDF` 的订单。2026-11-28 起的数据里另有 `AMAZON_NA`、`FBT`、`FBWAL`，都不进 SD |
| company_id | int | MUL | 公司 ID（租户） |

#### 2.1.2 金额与支付

| 字段 | 类型 | 索引 | 说明 |
|------|------|------|------|
| amount_paid | double | | 支付金额 |
| shipping_amount_paid | double | | 运费金额 |
| paid_time | datetime | MUL | 支付时间。SD 各步骤按它（或 `latest_ship_date`）限定处理时间窗 |
| init_paid_time | datetime | MUL | 初始支付时间。分组取单、1980 同地址规则按它限时间窗 |

#### 2.1.3 收件地址

收件人姓名、街道、电话、邮箱、买家账号是**密文**（AES 加密后转十六进制），另有对应的 `_hash` 字段（SHA-256）用于精确查找，不能模糊查询。城市、州、邮编、国家是明文。表里**没有** `_encrypt` 结尾的字段；代码里的 `buyer_shipping_*_encrypt` 只是查询时给密文列起的别名（如 `TransactionV2Repository::getSyncedTransactions`），用于分组时直接比较密文。

| 字段 | 类型 | 索引 | 说明 |
|------|------|------|------|
| buyer_shipping_name | varchar(256) | | 收件人姓名（密文） |
| buyer_shipping_name_hash | char(64) | MUL | 姓名哈希 |
| buyer_shipping_street1 | varchar(256) | | 地址行 1（密文） |
| buyer_shipping_street1_hash | char(64) | | 地址行 1 哈希 |
| buyer_shipping_street2 | varchar(256) | | 地址行 2（密文） |
| buyer_shipping_street2_hash | char(64) | | 地址行 2 哈希 |
| buyer_shipping_cityname | varchar(100) | | 城市 |
| buyer_shipping_stateorprovince | varchar(100) | | 州 / 省 |
| buyer_shipping_country | varchar(100) | | 国家 |
| buyer_shipping_postalcode | varchar(100) | | 邮编 |
| buyer_shipping_phone | varchar(256) | | 电话（密文）。确认步骤发现为空时填默认号码 0000000000（公司 1 除外） |
| buyer_shipping_phone_hash | char(64) | MUL | 电话哈希 |

另有 `buyer_email`、`buyer_user_id`（密文）及其 `_hash` 字段。

#### 2.1.4 物流与仓储

| 字段 | 类型 | 索引 | 说明 |
|------|------|------|------|
| shipping_service | varchar(100) | | 平台要求的运输服务名称 |
| shipping_tracking_number | varchar(100) | MUL | 追踪号。面单步骤写入（多包裹时只存其中一个），下发 WMS 时如发货时间为空也会写入。订单和面单的完整对应关系要走 GT_USPSShippingTrx |
| ship_time | datetime | | 发货时间。下发 WMS 时如为空写当前时间 |
| ship_by | int | MUL | 发货仓（WMS 仓库编号），下发 WMS 时写入 |
| latest_ship_date | datetime | MUL | 最晚发货日期。首次下发 WMS 时按 WMS 包裹的 `one_day_handling_date` 改写 |
| latest_delivery_date | datetime | MUL | 最晚送达日期 |
| shipped_warehouse_id | int | | 指定发货仓（ERP 仓库编号）。来源有导入时指定、客户在页面改仓（`store.by-change-shipped-warehouse-id`）、Shein 平台面单定仓、自动选仓补救任务 |
| wms_order_id | int | MUL | WMS 订单号（`wms.gaatu_order.order_id`），下发 WMS 时写入 |
| selected_fulfillable_variation_id | int | | 选中的发货方案，**报价步骤**写入；创建方案前和面单步骤回退时清空 |

#### 2.1.5 SD 相关标识

| 字段 | 类型 | 索引 | 说明 |
|------|------|------|------|
| fulfilled_by_shipsage | tinyint(1) | MUL | **2 = 走 SD 流程**（SD 各步骤取单都要求 `= 2`）。1 = 公司 1 的订单待转入 SD 时的取值，定时任务 `erp:smart-distribution:store.by-transaction-confirmed` 每 2 分钟把公司 1 近 3 天、状态为空或已同步的这类订单改成 2（`SmartDistributionService::storeByGetTransactionForSync`）；2026-09-01 以来库里已没有取值为 1 的订单。0 = 不走 SD（如平台自履约订单） |
| is_prime | tinyint(1) | MUL | 是否 Amazon Prime 订单 |
| is_expedited | tinyint(1) | | 是否加急 |
| processing | tinyint(1) | | SD 处理中标记，步骤完成时清零 |
| last_error_time | datetime | | 最近一次出错时间 |

#### 2.1.6 状态

| 字段 | 类型 | 索引 | 说明 |
|------|------|------|------|
| status | varchar(100) | MUL | SD 处理状态（见 §3.1） |
| order_state | varchar(50) | | 客户看到的订单展示状态（见 §3.2） |
| create_time | datetime | | 创建时间 |
| update_time | datetime | MUL | 更新时间 |

### 2.2 订单扩展表：GT_TransactionExt

主键 `trx_id`，和订单行一对一。SD 用到的字段：

| 字段 | 类型 | 说明 |
|------|------|------|
| label_provided_by | tinyint(1) | 面单来源：1 系统生成、2 客户提供、3 第三方平台（见 §9.2） |
| is_risk_order | tinyint | 风险订单标记，确认步骤按公司配置决定是否转人工 |
| request_shipping_carrier / request_shipping_method | varchar(255) | 平台或客户要求的承运商 / 运输方式。公司 1 的 Amazon、Walmart、Shopify、TikTok 订单为空时，确认步骤可按 SKU 配置（配置服务 99）强制填一个承运商 |
| source_id | tinyint unsigned | 订单来源 |
| business_mode_id | tinyint | 业务模式 |
| extra | json | 扩展信息，如 `is_customized`（买家定制单） |

### 2.3 合并组表：GT_TransactionGroup

| 字段 | 类型 | 说明 |
|------|------|------|
| transaction_group_id | bigint unsigned | PRI |
| combine_group_id | varchar(200) | 合并组号，格式 `G` + md5(uniqid + trx_id 拼接)（`GroupRepository::storeByGroup`） |
| trx_id | varchar(100) | 订单行 |

订单主表上没有合并组号。发货方案表 `fulfillable_variation` 上也存了一份 `combine_group_id`。

---

### 2.4 面单表：GT_USPSShipping

**Model**：`App\Modules\DB\ERP\Models\UspsShipping`；**Table**：`GT_USPSShipping`（主键 `usps_id`）

> 表名带 USPS，实际承载所有承运商的包裹面单。一条记录是一个包裹。创建发货单步骤生成，面单步骤写追踪号，下发 WMS 步骤据此生成 WMS 包裹。

| 字段 | 类型 | 索引 | 说明 |
|------|------|------|------|
| usps_id | int | PRI | 包裹 ID |
| company_id | int | MUL | 公司 ID |
| agency_id | tinyint unsigned | MUL | 面单来源机构，取值见 §7（2026-07-28 由 `angency_id` 改名，migration `DB/ERP/database/migrations/2026/07/2026_07_28_02_ERP2026072802.php`） |
| channel | varchar(30) | | 渠道 |
| carrier | varchar(100) | MUL | 承运商 |
| service_type | varchar(100) | | 运输服务 |
| tracking_number | varchar(100) | MUL | 追踪号 |
| warehouse_id | int | MUL | 发货仓（ERP 仓库编号） |
| weight / weight_lb / weight_oz | double | | 重量 |
| length / width / height | double | | 尺寸 |
| shipping_fee | double | | 面单运费（成本侧） |
| shipping_fee_shipsage_estimated | decimal(12,2) | | 创建时向客户预估的运费，明细在 `shipping_fee_details_shipsage_estimated` |
| shipping_fee_shipsage | decimal(12,2) | | 向客户实收的运费，明细在 `shipping_fee_details_shipsage` |
| handling_fee_shipsage / packing_material_fee | decimal(12,2) | | 操作费 / 包材费 |
| is_charge | tinyint | MUL | 是否已计费 |
| label_time | datetime | MUL | 面单生成时间 |
| submit_time | datetime | MUL | **出库扫描时间**，仓库出库扫描时写入（如 `Application/ShipSage/WMS/Repositories/BatchPicking/ScanRepository.php`），不是下发 WMS 的时间 |
| voided / void_time / void_by | int / datetime / int | MUL（voided） | 是否作废及作废时间、人 |
| stop_shipping | tinyint(1) | MUL | 是否停发 |
| auto_create | int | MUL | 面单数字状态：1 新建、2 处理中、3 成功、4 需手动出面单、5 不支持自提、9 失败（`ShipmentStatus` 枚举） |
| shipment_state | varchar(50) | | 包裹展示状态（见 §3.3） |
| status | varchar(100) | | 创建时写 `CREATED`（`UspsShippingRepository::STATUS_CREATED`） |
| tracking_status | varchar(11) | MUL | 轨迹状态 |
| is_reship | tinyint | | 是否手动重发包裹 |
| is_buy_shipping | tinyint unsigned | | 是否通过 Amazon Buy Shipping 购买 |
| amazon_shipping_service_id 等 | varchar(255) | | Amazon Buy Shipping 相关 |
| customer_address_id | int | | 收件地址 |
| error_message | varchar(255) | | 出面单错误信息 |
| create_time / update_time | datetime | MUL | 创建 / 更新时间 |

收件地址副本在 `GT_USPSShippingAddress`（按 `usps_id`），扩展信息在 `GT_USPSShippingExt`（主键 `usps_id`，含 `latest_ship_date`、`business_mode_id`、`extra`）。

**关联关系**：

- GT_USPSShipping → GT_USPSShippingDetail（一对多，`usps_id`）
- GT_USPSShipping → GT_USPSShippingTrx（一对多，`usps_id`）→ GT_Transaction（`trx_id`）
- GT_USPSShipping ← fulfillable_shipment（`fulfillable_shipment.usps_id`）
- GT_USPSShipping → wms_shipment（`usps_id`，下发 WMS 后才有）

---

### 2.5 包裹明细表：GT_USPSShippingDetail

**Model**：`App\Modules\DB\ERP\Models\UspsShippingDetail`；主键 `usps_detail_id`

| 字段 | 类型 | 说明 |
|------|------|------|
| usps_detail_id | int | PRI |
| usps_id | int | 包裹 |
| catalog_id | int | 产品（GT_Catalog） |
| qty | int | 数量 |
| condition_id | int | 库存品质 |
| unique_barcode | varchar(100) | 指定容器条码 |
| trx_id | varchar(100) | 订单行 |

### 2.6 包裹与订单行关联表：GT_USPSShippingTrx

**Model**：`App\Modules\DB\ERP\Models\UspsShippingTrx`；联合主键 `usps_id` + `trx_id`。一个包裹可装多个订单行，一个订单行可拆到多个包裹。

| 字段 | 类型 | 说明 |
|------|------|------|
| usps_id | int | 包裹 |
| trx_id | varchar(100) | 订单行 |
| custom_title_en | varchar(100) | 报关英文品名 |
| amount | double | 金额 |
| weight_lb / weight_oz | double | 重量 |
| qty | int | 数量 |

---

### 2.7 发货方案表：fulfillable_variation

**Model**：`App\Modules\DB\ERP\Models\FulfillableVariation`；主键 `fulfillable_variation_id`

> 创建发货方案步骤生成。**一个合并组有多条候选方案**（不同仓的组合），报价步骤比价后选一条，写回 `GT_Transaction.selected_fulfillable_variation_id`。

| 字段 | 类型 | 说明 |
|------|------|------|
| fulfillable_variation_id | int | PRI |
| fulfillable_variation_strategy_id | int | 拆分策略：1 kit_first、2 basic_first（`SmartDistributionService::getFulfillableVariationStrategy`） |
| trx_id | varchar(100) | 订单行 |
| customer_address_id | int | 收件地址 |
| combine_group_id | varchar(200) | 合并组号 |
| shipping_cost | decimal(10,4) | 方案总运费（各包裹选中报价的 `seller_price` 之和），报价步骤写入 |
| create_time | datetime | 创建时间 |

**关联关系**：一对多 → fulfillable_shipment；多对一 → customer_address。

### 2.8 候选包裹表：fulfillable_shipment

**Model**：`App\Modules\DB\ERP\Models\FulfillableShipment`；主键 `fulfillable_shipment_id`

> 一个方案拆成一个或多个包裹（多仓或多箱）。

| 字段 | 类型 | 说明 |
|------|------|------|
| fulfillable_shipment_id | int | PRI |
| fulfillable_variation_id | int | 所属方案 |
| warehouse_id | int | 发货仓 |
| selected_fulfillable_shipment_rate_id | int | 选中的报价，报价步骤写入 |
| usps_id | int | 创建发货单后关联的包裹 |
| carrier / service_type / shipping_fee | | 承运商、服务、运费 |
| weight、weight_lb、weight_oz、length、width、height、box | | 重量、尺寸、是否整箱 |
| auto_create | int | 数字状态，取值同 GT_USPSShipping.auto_create |
| fulfillable_reship_variation_id | int | 重发方案 |
| create_time / update_time | datetime | |

表里**没有** `shipment_state`、`shipment_status` 字段。

### 2.9 候选包裹明细表：fulfillable_shipment_detail

主键 `fulfillable_shipment_detail_id`。

| 字段 | 类型 | 说明 |
|------|------|------|
| fulfillable_shipment_detail_id | int | PRI |
| fulfillable_shipment_id | int | 所属包裹 |
| catalog_id | int | 产品，库存分配按它加占用 |
| qty | int | 数量 |
| condition_id | int | 库存品质 |
| unique_barcode | varchar(100) | 指定容器条码 |
| trx_id | varchar(100) | 订单行（无索引） |

### 2.10 候选报价表：fulfillable_shipment_rate

**Model**：`App\Modules\DB\ERP\Models\FulfillableShipmentRate`；主键 `fulfillable_shipment_rate_id`

> 报价步骤为每个候选包裹写多条报价，选出的一条写入 `fulfillable_shipment.selected_fulfillable_shipment_rate_id`。表里**没有** `carrier`、`service`、`rate` 字段。

| 字段 | 类型 | 说明 |
|------|------|------|
| fulfillable_shipment_rate_id | int | PRI |
| fulfillable_shipment_id | int | 所属包裹 |
| agency_id | tinyint unsigned | 面单来源机构 |
| channel | varchar(30) | 渠道 |
| shipping_service_id / shipping_service_package_id | int | 运输服务 / 包装 |
| price | decimal(10,4) | 成本价 |
| list_price | decimal(14,4) | 牌价 |
| seller_price | decimal(14,4) | 向客户收的价，**比价用它**；明细在 `seller_price_details` |
| shipping_fee_shipsage_estimated / shipping_fee_shipsage | decimal(12,2) | ShipSage 预估 / 实收运费，明细在对应 `_details` 字段 |
| amazon_shipping_service_id / amazon_shipping_service_offer_id | varchar(255) | 非空表示 Amazon Buy Shipping 报价 |
| latest_ship_date | datetime | 最晚发货日期 |
| request_time / create_time | datetime | |
| extra | json | 扩展信息 |

### 2.11 收件地址表：customer_address

**Model**：`App\Modules\DB\ERP\Models\CustomerAddress`；主键 `customer_address_id`

> 创建发货方案步骤从订单地址生成（`BIZ/Address` 的 `store.by-save-customer-address`），方案通过 `customer_address_id` 关联。

| 字段 | 说明 |
|------|------|
| customer_address_id | PRI |
| shipping_name、shipping_street1、shipping_street2、shipping_phone | 姓名、街道、电话（varchar(256)，读取时有不解密的 `show.by_unencrypted` 接口） |
| shipping_cityname、shipping_stateorprovince、shipping_country、shipping_postalcode | 城市、州、国家、邮编 |
| is_valid、validation_response_type、classification | 地址校验结果和地址类型 |
| update_time | 更新时间 |

### 2.12 订单队列表：app_oms_order_queue（Production 库）

仓库类 `DB/ERP/Repositories/OrderQueueRepository.php`。

| 字段 | 类型 | 说明 |
|------|------|------|
| order_queue_id | int | PRI |
| company_id | int | 公司 |
| sales_account_id | int | 店铺账号 |
| order_id | varchar(100) | 订单号 |
| site_id / source_id | int / tinyint | 站点、来源 |
| type_id | int | 1 同步订单、2 取消订单（`OrderQueueType`） |
| payload | json | 请求数据 |
| response | text | 响应 |
| status | tinyint | 0 待处理、1 成功、2 失败（`OrderQueueStatus`） |
| command | varchar(100) | 执行命令 |
| created_at / updated_at 等 | | 标准管理字段 |

### 2.13 订单操作记录表：app_oms_order_action（Production 库）

SD 每一步都在这里记一条操作（`OrderActionRepository` 常量：SYNC、CONFIRM、TO_BE_CONFIRM、SHIPPED_WAREHOUSE_TO_BE_CONFIRM、GROUP、VARIATIONS_CREATE、VARIATIONS_FILTER、AUTO_SELECT_WAREHOUSE、VARIATIONS_RATE、INVENTORY_ALLOCATED、SHIPMENT_CREATE、SHIPMENT_LABEL、ORDER_CANCEL、VOID_SHIPMENT、INTERCEPT_SHIPMENT、PLATFORM_RESTRICT_SHIPPING_CHANNEL、COMPANY_FROZEN 等）。步骤失败时记 `error_code` 和 `error_message`，订单状态停在原步骤，按错误码间隔重试（§4.3）。

主要字段：`action_id`、`company_id`、`action_type_id`、`order_id`、`trx_id`、`combine_group_id`、`usps_id`、`error_code`、`error_message`、`original_error_message`、`notes`、`extra`、`created_at`。

### 2.14 出库单同步表：wms_shipment（Production 库）

下发 WMS 时写入，一个面单一条：`usps_id`、`trx_id`、`wms_shipment_id`（= `wms.shipment.shipment_id`）、`status`（写入时为 `SYNCED`）、`reship_status`、`create_time`、`update_time`。

---

## 三、状态体系

### 3.1 订单处理状态（TransactionStatus，共 20 个）

枚举 `DB/ERP/Enum/TransactionStatus.php`，存在 `GT_Transaction.status`。

| 常量 | 值 | 含义 | 谁写入 |
|------|-----|------|----------|
| STATUS_SYNCED | SYNCED | 已同步 | 订单导入；POD 扣款成功、POD 底衫到货后放行也回到这里 |
| STATUS_TO_BE_CONFIRMED | TO_BE_CONFIRMED | 待人工确认 | 确认步骤 |
| STATUS_SHIPPED_WAREHOUSE_TO_BE_CONFIRMED | SHIPPED_WAREHOUSE_TO_BE_CONFIRMED | 待确认发货仓 | Shein 平台面单订单导入时找不到映射仓（`Integration/Shein/Repositories/OrderRepository.php`）；每小时任务 `shein:order:store.by-confirm-shipped-warehouse-pending-orders` 重试，定到仓后改为已确认 |
| STATUS_CONFIRMED | CONFIRMED | 已确认 | 确认步骤 |
| STATUS_GROUPED | GROUPED | 已分组 | 分组步骤；自动选仓补救任务、面单步骤回退也会改回这里 |
| STATUS_VARIATIONS_CREATED | VARIATIONS_CREATED | 发货方案已创建 | 创建方案步骤 |
| STATUS_VARIATIONS_FILTERED | VARIATIONS_FILTERED | 发货方案已筛选 | 筛选方案步骤 |
| STATUS_ADDRESS_VALIDATED | ADDRESS_VALIDATED | 地址已验证 | 现行流程不写入（`store.by-validate-address` 接口还在，定时链路不调用） |
| STATUS_VARIATIONS_RATED | VARIATIONS_RATED | 已报价 | 报价步骤 |
| STATUS_INVENTORY_ALLOCATED | INVENTORY_ALLOCATED | 库存已分配 | 库存分配步骤 |
| STATUS_SHIPMENTS_CREATED | SHIPMENTS_CREATED | 发货单已创建 | 创建发货单步骤 |
| STATUS_SHIPMENTS_LABELED | SHIPMENTS_LABELED | 面单已生成 | 面单步骤 |
| STATUS_CANCELLED | CANCELLED | 已取消 | 取消订单 |
| STATUS_REFUNDED | REFUNDED | 已退款 | 订单退款（写入点未逐个追） |
| STATUS_ERROR | ERROR | 错误 | 只有确认和分组步骤的少数情况（§9.1、§9.4），要人工处理 |
| STATUS_POD_PENDING_PAYMENT | POD_PENDING_PAYMENT | POD 待支付 | POD 结账 / Shopify 应用同步 POD 订单时 |
| STATUS_POD_PAYING | POD_PAYING | POD 扣款中 | POD 扣款任务（`Application/ShipSage/POD/Repositories/PodBillingRepository.php`） |
| STATUS_POD_BILLING_FAILED | POD_BILLING_FAILED | POD 扣款失败 | 同上；商家重试扣款 |
| STATUS_POD_PENDING_PURCHASE | POD_PENDING_PURCHASE | POD 底衫缺货待采购 | 确认步骤（§9.1 第 14 项） |
| STATUS_POD_PENDING_RECEIPT | POD_PENDING_RECEIPT | POD 底衫已下单待到货 | 按单采购（`Application/ShipSage/SCM/Repositories/OrderPurchaseRepository.php`），供应商接单后从待采购改为待到货，入库后放回已同步 |

**还没进入处理的状态组**（`STATUS_NOT_PROCESSED`）：SYNCED、TO_BE_CONFIRMED、SHIPPED_WAREHOUSE_TO_BE_CONFIRMED、CONFIRMED。

2026-11 的 SD 订单（`fulfilled_by_shipsage = 2`）里，以上状态除 ADDRESS_VALIDATED 外都出现过；另见到少量 `GROUPED-manually create shipment` 这样的非枚举值（共 9 行），来源未追。

### 3.2 订单展示状态（order_state，共 10 个）

存在 `GT_Transaction.order_state`，常量 `TransactionStatus::ORDER_STATE_*`：

| 常量 | 值 | 什么时候 |
|------|--------|------|
| ORDER_STATE_ACTION_REQUIRED | Action Required | 确认结果为待人工确认或错误；处理中的订单步骤失败（最近一次操作带错误码）；包裹需处理 |
| ORDER_STATE_PROCESSING | Processing | 确认通过（含已确认、POD 底衫待采购）；面单生成时也写这个值 |
| ORDER_STATE_PARTIALLY_SHIPPED | Partially Shipped | 有效包裹部分已出库扫描 |
| ORDER_STATE_SHIPPED | Shipped | 已出库扫描、尚无签收 |
| ORDER_STATE_PARTIALLY_DELIVERED | Partially Delivered | 部分签收；或退货已处理但退回的和发出的不一致 |
| ORDER_STATE_DELIVERED | Delivered | 全部签收 |
| ORDER_STATE_CANCELLED | Cancelled | 已取消 |
| ORDER_STATE_INTERCEPTED | Intercepted | 所有包裹都已拦截 |
| ORDER_STATE_REFUNDED | Refunded | 已退款 |
| ORDER_STATE_RETURNED | Returned | 退货已处理且退回的和发出的一致 |

**谁写 order_state**：

- 确认步骤：待人工确认 / 错误 → Action Required，其余 → Processing（`ConfirmRepository::storeByConfirm`）。
- 面单步骤：面单生成时写 Processing（`CompanyAwareTrait::updateTransaction`）。
- 定时任务 `shipsage:oms:order:store.by-switch-order-state` 按下单时间分段反复重算（最近一段每小时两次，最远到 60 天前每天一次，见 `Kernel.php`），逻辑在 OMS `OrderRepository` 的 `handleActionRequiredOrder`、`handleProcessingOrder`、`handleCancelledOrder`、`handleInterceptedOrder`、`handleRefundedOrder`、`handleReturnOrder` 等方法里。是否已出库以面单的 `submit_time` 是否有值为准。

**另有一张"状态展示名"映射**，和 order_state 无关：`TransactionV2Repository::ORDER_STATUS_MAP` 把 `status` 映射成页面上的文字和图标（SYNCED → Synced、TO_BE_CONFIRMED → To Be Confirmed、CONFIRMED → Confirmed、GROUPED 到 SHIPMENTS_LABELED 及 POD 待采购 / 待到货 → Processing、CANCELLED → Cancelled、PICKED / PACKED → Fulfillment、FINAL SCANNED → Shipped、ERROR → Error）。枚举类 `TransactionStatus::ORDER_STATUS_MAP` 是另一份略有不同的副本（POD 两个状态映射为 Pending Purchase / Pending Receipt，没有 ERROR）。

### 3.3 包裹状态（ShipmentStatus）

枚举 `DB/ERP/Enum/ShipmentStatus.php`。数字状态存在 `auto_create` 字段（GT_USPSShipping 和 fulfillable_shipment 都有），字符串状态存在 `GT_USPSShipping.shipment_state`。

数字状态：

| 值 | 常量 | 含义 |
|---------|------|------|
| 1 | NEW | 新建（创建发货单时写入） |
| 2 | IN_PROGRESS | 处理中 |
| 3 | SUCCESS | 面单成功 |
| 4 | NEED_MANUALLY_CREATE_LABEL | 需手动出面单 |
| 5 | PICKUP_NOT_SUPPORT | 不支持自提 |
| 9 | FAIL | 失败 |

字符串状态（`shipment_state`）：Created（创建时写入）、Labeled、In Progress、Action Required、Final Scanned、In Transit、Delivered、Voided、Intercepting、Intercepted、Returned。另有面单不匹配时写入的 `Label missmatch`（`SmartDistributionService::storeByUpdateShipment`，拼写照代码）。

### 3.4 Y2 订单状态（OrderY2Status）

枚举 `DB/ERP/Enum/OrderY2Status.php`，用于 `app_oms_order_y2.status_id`（Production 库，2026-12-01 只有约 6 行）。

| 值 | 常量 | 显示名称 |
|----|------|----------|
| 1 | SYNCED | Synced |
| 2 | LABEL_PURCHASED | Label Purchased |
| 3 | ASN_IN_TRANSIT | ASN In Transit |
| 4 | ASN_RECEIVED | ASN Received |
| 5 | PACKED | Packed |
| 6 | SHIPPED | Shipped |
| 7 | DELIVERED | Delivered |
| 8 | LABEL_CREATING | Label Creating |
| 9 | LABEL_CREATE_FAILED | Label Create Failed |
| 10 | CANCELLED | Cancelled |

### 3.5 需处理（Action Required）类型

订单级（`TransactionStatus::ORDER_ACTION_REQUIRED_MAP`）：

| 类型 | 含义 |
|------|----------|
| TO_BE_CONFIRMED | 待人工确认 |
| SHIPPED_WAREHOUSE_TO_BE_CONFIRMED | 待确认发货仓 |
| CONFIRM_FAILED | 确认失败 |
| CREATE_SHIPMENT_FAILED | 创建发货单失败 |
| NO_VALID_SHIPMENT | 无有效包裹 |
| POD_PENDING_PAYMENT | POD 待支付 |
| POD_PAYING | POD 扣款中 |
| POD_BILLING_FAILED | POD 扣款失败 |
| OTHERS | 其他 |

包裹级（`ShipmentStatus::SHIPMENT_ACTION_REQUIRED_MAP`）：

| 类型 | 含义 |
|------|----------|
| NEED_MANUALLY_CREATE_LABEL | 需手动出面单 |
| PICKUP_NOT_SUPPORT | 不支持自提 |
| DUPLICATE_TRACKING | 追踪号重复 |
| CUSTOMER_NAME_EMPTY | 收件人姓名为空 |
| INVENTORY_OUT_OF_STOCK | 库存不足 |
| OTHERS | 其他 |

---

## 四、SD 出库流程（Smart Distribution）

### 4.1 概述

SD 把平台订单一步步变成仓库可以执行的包裹。每一步是一条独立的定时任务：先由队列命令按订单状态取单、推入队列，再由队列 Job 执行该步骤，成功后把订单推进到下一个状态。

- **走 SD 的条件**（各步骤取单的共同条件，见 `TransactionV2Repository` 的 `getSyncedTransactions`、`getConfirmedTransactions`、`indexByVariationsCreatedStatus` 等）：`fulfilled_by_shipsage = 2`；`fulfillment_channel` 为空或 `AMAZON_VDF`；`qty_purchased > 0`；已支付；有订单号；公司没有冻结或关闭；在处理时间窗内（多数公司是 15 天）。
- 预付客户余额不足的公司，订单在确认步骤被跳过。
- 订单取消可能和 SD 并发：创建发货单和生成面单前都会重新读订单是否已取消，已取消就不再继续（`CreateShipmentRepository::storeByCreateShipment`、`LabelRepository::validateData`）。

### 4.2 步骤总表

调度在 `app/Console/Kernel.php` 的 `scheduleSmartDistribution`，时区 America/Los_Angeles。

| 序 | 步骤 | 队列命令 / 频率 | 队列名 | Job（锁） | 取哪个状态 | 做完后 |
|---|---|---|---|---|---|---|
| 0 | 公司 1 订单转入 SD | `erp:smart-distribution:store.by-transaction-confirmed` / 每 2 分钟 | — | — | 公司 1、`fulfilled_by_shipsage = 1`、状态为空或已同步 | `fulfilled_by_shipsage = 2`、已同步 |
| 1 | 确认 Confirm | `store.by-confirm-queue` / 每 2 分钟 | biz:smart-distribution:confirm-queue | ConfirmJob（order_id） | SYNCED | CONFIRMED / TO_BE_CONFIRMED / ERROR / POD_PENDING_PURCHASE |
| 2 | 分组 Group | `store.by-group-queue` / 每 2 分钟 | biz:smart-distribution:group-queue | GroupJob（收件地址字段：州、城市、街道 1、街道 2、姓名密文） | CONFIRMED | GROUPED（少数 ERROR） |
| 3 | 创建发货方案 CreateVariation | `store.by-create-variation-queue` / 每分钟 | biz:smart-distribution:create-variation-queue | CreateVariationJob（combine_group_id） | GROUPED | VARIATIONS_CREATED |
| 4 | 筛选发货方案 FilterVariation | `store.by-filter-variation-queue` / 每分钟 | biz:smart-distribution:filter-variation-queue | FilterVariationJob（combine_group_id） | VARIATIONS_CREATED | VARIATIONS_FILTERED |
| 5 | 报价并选定方案 RateVariation | `store.by-rate-variation-queue` / 每 2 分钟 | biz:smart-distribution:rate-variation-queue | RateVariationJob（combine_group_id） | VARIATIONS_FILTERED | VARIATIONS_RATED |
| 6 | 库存分配 AllocateInventory | `store.by-allocate-inventory-queue` / 每分钟 | biz:smart-distribution:allocate-inventory-queue | AllocateInventoryJob（fulfillable_variation_id + 仓库 × 产品） | VARIATIONS_RATED | INVENTORY_ALLOCATED |
| 7 | 创建发货单 CreateShipment | `store.by-create-shipment-queue` / 每分钟 | biz:smart-distribution:create-shipment-queue | CreateShipmentJob（fulfillable_variation_id） | INVENTORY_ALLOCATED | SHIPMENTS_CREATED |
| 8 | 生成面单 Label | `store.by-label-queue` / 每 3 分钟 | biz:smart-distribution:label-queue | LabelJob（combine_group_id + order_id） | 有未出面单、未作废、未停发包裹的订单行 | SHIPMENTS_LABELED |
| 9 | 下发 WMS SyncToWms | `store.by-sync-to-wms-queue` / 每 2 分钟 | biz:smart-distribution:sync-to-wms | SyncToWmsJob（usps_id） | 见 §9.3 | 订单状态不变 |

表中命令名省略了前缀 `biz:smart-distribution:`。另有两个补救任务，不在主链路里：

- **自动选仓** `store.by-auto-select-warehouse`，每 10 分钟：取近 15 天、`fulfilled_by_shipsage = 2`、未指定发货仓、状态在 GROUPED / VARIATIONS_CREATED / VARIATIONS_FILTERED、最近一次订单操作报错码 40108 的订单（公司 1 的 Prime 单除外），按分区挑一个有货的仓写入 `shipped_warehouse_id`，状态改回 GROUPED 重走（`AutoSelectWarehouseRepository`）。
- **自动重发** `store.by-auto-reship`，每 15 分钟：处理仓库无法履约的包裹。

### 4.3 失败与重试

- 步骤失败时多数情况**不改订单状态**，只在 `app_oms_order_action` 记一条带错误码的操作，订单停在原状态。
- 创建方案、筛选、报价三步执行前会先看该合并组最近一次操作的错误码，未到间隔就跳过（`SmartDistributionService::validateTransaction`）：服务器错误 5 分钟；无合适运费、需自动选仓 30 分钟；缺货、无合适包材 1 小时；地址、电话、收件人错误 90 分钟；输入无效、方案过多不再自动重试。
- 进入 ERROR 的只有确认和分组步骤的几种情况（§9.1、§9.4）。

### 4.4 各步骤说明

```
平台订单同步 / 文件导入
      ↓
[SYNCED]
      ↓
┌─────────────────────────────────────────────────────────┐
│  STEP 1：确认 Confirm（ConfirmRepository）                │
├─────────────────────────────────────────────────────────┤
│  - 取 SYNCED 订单，剔除预付余额不足公司的订单              │
│  - 依次跑 14 项检查（见 §9.1），命中的转人工 / 错误 /      │
│    POD 底衫待采购，其余自动确认                           │
│  - 写订单操作 CONFIRM，同时写 order_state                 │
│  - 电话为空时填默认号码；公司 1 可按 SKU 强制承运商        │
└─────────────────────────────────────────────────────────┘
      ↓
[CONFIRMED]
      ↓
┌─────────────────────────────────────────────────────────┐
│  STEP 2：分组 Group（GroupRepository）                    │
├─────────────────────────────────────────────────────────┤
│  - 先按基础维度分组（见 §9.4），再按十多条规则拆分          │
│  - 生成 combine_group_id，写 GT_TransactionGroup          │
│  - 写订单操作 GROUP，状态改为 GROUPED                     │
│  - FedEx 2 Day 不满足条件的直接置 ERROR                   │
└─────────────────────────────────────────────────────────┘
      ↓
[GROUPED]
      ↓
┌─────────────────────────────────────────────────────────┐
│  STEP 3：创建发货方案 CreateVariation                     │
│  （SmartDistributionService::storeByCreateVariationV2）   │
├─────────────────────────────────────────────────────────┤
│  - 要求组内订单行全部是 GROUPED                           │
│  - 清掉该组旧方案，生成 customer_address                  │
│  - 按整箱 / 非整箱 / 合并订单三种方式生成多条候选方案，     │
│    写 fulfillable_variation / shipment / shipment_detail  │
│  - 没有合适箱子时自动拆成多包，每个方案最多 6 个包裹；      │
│    只对系统出面单的订单生效                               │
│  - 状态改为 VARIATIONS_CREATED                            │
└─────────────────────────────────────────────────────────┘
      ↓
[VARIATIONS_CREATED]
      ↓
┌─────────────────────────────────────────────────────────┐
│  STEP 4：筛选发货方案 FilterVariation                     │
├─────────────────────────────────────────────────────────┤
│  - 只对公司 1：删掉方案里有仓无货（可用数为 0）或违反       │
│    仓库优先级的方案                                       │
│  - 其他公司直接标记为已筛选                                │
│  - 状态改为 VARIATIONS_FILTERED                           │
└─────────────────────────────────────────────────────────┘
      ↓
[VARIATIONS_FILTERED]
      ↓
┌─────────────────────────────────────────────────────────┐
│  STEP 5：报价并选定方案 RateVariation                     │
├─────────────────────────────────────────────────────────┤
│  - Prime / 加急订单且按 SKU 或仓库配置走 Amazon Buy        │
│    Shipping 的走专用报价；Veeqo 订单走 Veeqo 报价；         │
│    其余逐包裹调用承运商报价                                │
│  - 每个包裹写多条 fulfillable_shipment_rate，按            │
│    seller_price 选出一条                                  │
│  - 方案总运费写 fulfillable_variation.shipping_cost，      │
│    选运费最低的方案，再做 7 项校正                         │
│    （RateVariationRepository::                            │
│    afterGotSelectedFulfillableVariationId：同价比分区、     │
│    按 SKU 指定仓、Prime 优先小分区、Amazon Buy Shipping    │
│    价差内切换、同价按发货截止日、价差内改 Amazon Shipping） │
│  - 部分渠道可改走 Amazon 购买 FedEx 206 面单               │
│  - 写 GT_Transaction.selected_fulfillable_variation_id    │
│  - 状态改为 VARIATIONS_RATED                              │
└─────────────────────────────────────────────────────────┘
      ↓
[VARIATIONS_RATED]
      ↓
┌─────────────────────────────────────────────────────────┐
│  STEP 6：库存分配 AllocateInventory                       │
│  （CreateShipmentRepository::storeByAllocateInventory）   │
├─────────────────────────────────────────────────────────┤
│  - 对选中方案的每个包裹明细，给 GT_Inventory.qty_pending   │
│    加上数量（占用）；加之前检查 qty − qty_pending 是否够，  │
│    不够报缺货                                            │
│  - Amazon FBA 仓（MCF）不在本地占用，只登记库存核对任务     │
│  - 状态改为 INVENTORY_ALLOCATED                           │
└─────────────────────────────────────────────────────────┘
      ↓
[INVENTORY_ALLOCATED]
      ↓
┌─────────────────────────────────────────────────────────┐
│  STEP 7：创建发货单 CreateShipment                        │
├─────────────────────────────────────────────────────────┤
│  - 要求方案里的包裹要么全部有选中报价、要么全部没有         │
│  - 再查一次订单是否已取消                                  │
│  - 写 GT_USPSShipping（status=CREATED、shipment_state=    │
│    Created、auto_create=1）、GT_USPSShippingAddress、      │
│    GT_USPSShippingExt、GT_USPSShippingDetail、             │
│    GT_USPSShippingTrx                                     │
│  - 回写 fulfillable_shipment.usps_id                      │
│  - 状态改为 SHIPMENTS_CREATED                             │
└─────────────────────────────────────────────────────────┘
      ↓
[SHIPMENTS_CREATED]
      ↓
┌─────────────────────────────────────────────────────────┐
│  STEP 8：生成面单 Label（LabelRepository::storeByLabel）  │
├─────────────────────────────────────────────────────────┤
│  - 公司冻结或订单已取消则不出面单                          │
│  - 按顺序走 19 条分支（见下），每条只处理归它的包裹          │
│  - 写 GT_USPSShipping.tracking_number / label_time        │
│  - 写 GT_Transaction.shipping_tracking_number、           │
│    status = SHIPMENTS_LABELED、order_state = Processing   │
│  - 渠道拒收邮编时，非加急包裹自动换第二便宜的服务重出        │
│  - Temu 订单的包裹全部不是 TBA 追踪号时作废并退回 GROUPED；│
│    Amazon Buy Shipping 报价过期也退回 GROUPED；            │
│    每个订单行最多退回一次，再失败转人工                     │
│  - 非生产环境不调用真实承运商，生成测试面单                 │
└─────────────────────────────────────────────────────────┘
      ↓
[SHIPMENTS_LABELED]
      ↓
┌─────────────────────────────────────────────────────────┐
│  STEP 9：下发 WMS SyncToWms（SyncToWmsRepository）        │
├─────────────────────────────────────────────────────────┤
│  - 按 §9.3 的条件取包裹，每个订单行一次只推一个包裹         │
│  - WesternPost 仓、Amazon FBA 仓的包裹不下发               │
│  - POD 供应商代发仓的包裹转给 VDM 待下单，不进 WMS          │
│  - 其余写 wms 库 gaatu_order / shipment / shipment_detail，│
│    写 Production.wms_shipment，回写                       │
│    GT_Transaction.wms_order_id（发货时间为空时一并写       │
│    ship_time、追踪号、ship_by，首次下发时改写              │
│    latest_ship_date）                                     │
│  - Nordstrom 订单生成装箱单                                │
└─────────────────────────────────────────────────────────┘
      ↓
[WMS 作业：拣货 → 打包 → 出库扫描（写 submit_time）→ 运输 → 签收]
```

**面单 19 条分支**（生产环境，`LabelRepository::storeByLabel` 中的调用顺序）：

1. 自提订单 SelfPickup（生成内部面单）
2. Teapplix
3. 客户提供面单 ProvidedByCustomer
4. Veeqo
5. TikTok 平台面单
6. Shein 平台面单
7. 第三方渠道 EnableCarrier（`Carrier::SHIPPING_SOURCE` 里的渠道，单次运行有 360 秒预算，超出的留到下一轮）
8. Amazon Buy Shipping
9. Agency（Shipber、Topline、EzeeShip）
10. WesternPost
11. Amazon VDF
12. Amazon MCF（FBA）
13. UPS
14. USPS
15. FedEx
16. GlobalPost
17. DHL
18. Amazon Shipping
19. OnTrac

全部分支跑完后，再执行 Temu 非 TBA 限制检查。

---

## 五、数据关联关系

### 5.1 核心表关联

```
GT_Transaction (trx_id)
  ├─ order_id（多条订单行属于同一平台订单）
  ├─ 1:1 --> GT_TransactionExt (trx_id)
  ├─ trx_id --> GT_TransactionGroup (trx_id) --> combine_group_id
  ├─ selected_fulfillable_variation_id --> fulfillable_variation
  ├─ 1:N --> GT_USPSShippingTrx (trx_id) --> GT_USPSShipping (usps_id)
  ├─ wms_order_id --> wms.gaatu_order.order_id
  └─ shipped_warehouse_id --> GT_Warehouse

fulfillable_variation（一个 combine_group_id 下多条候选）
  ├─ customer_address_id --> customer_address
  └─ 1:N --> fulfillable_shipment

fulfillable_shipment
  ├─ selected_fulfillable_shipment_rate_id --> fulfillable_shipment_rate
  ├─ usps_id --> GT_USPSShipping
  ├─ 1:N --> fulfillable_shipment_detail
  └─ 1:N --> fulfillable_shipment_rate

GT_USPSShipping (usps_id)
  ├─ 1:N --> GT_USPSShippingDetail
  ├─ 1:N --> GT_USPSShippingTrx
  ├─ 1:1 --> GT_USPSShippingAddress / GT_USPSShippingExt
  └─ 1:N --> wms_shipment (usps_id) --> wms.shipment.shipment_id
```

### 5.2 常用查询

两条 SQL 都在生产只读库用 EXPLAIN 校验过可以解析（2026-12-01）。

```sql
-- 某公司近几天 SD 订单及其包裹（订单和包裹走 GT_USPSShippingTrx 关联，多包裹不会漏）
SELECT
    t.trx_id, t.order_id, t.company_id, t.status, t.order_state, t.fulfilled_by_shipsage,
    t.shipped_warehouse_id, t.shipping_tracking_number,
    u.usps_id, u.agency_id, u.channel, u.carrier, u.service_type, u.tracking_number,
    u.shipping_fee_shipsage, u.weight, u.label_time, u.submit_time, u.auto_create, u.shipment_state, u.voided
FROM Production.GT_Transaction t
JOIN Production.GT_USPSShippingTrx ut ON ut.trx_id = t.trx_id
JOIN Production.GT_USPSShipping u ON u.usps_id = ut.usps_id
WHERE t.company_id = 1000                -- 换成要查的公司
  AND t.paid_time >= '2026-11-28'        -- 必须带时间范围
  AND t.fulfilled_by_shipsage = 2
  AND t.status NOT IN ('CANCELLED', 'REFUNDED')
  AND u.voided = 0;

-- 单个订单行的完整 SD 链路（选中的方案、包裹、报价、面单）
SELECT
    t.trx_id, t.order_id, t.status AS trx_status, t.selected_fulfillable_variation_id,
    tg.combine_group_id,
    fv.fulfillable_variation_id, fv.shipping_cost,
    fs.fulfillable_shipment_id, fs.warehouse_id,
    fsr.agency_id, fsr.channel, fsr.price, fsr.seller_price,
    u.usps_id, u.tracking_number, u.label_time, u.auto_create, u.shipment_state
FROM Production.GT_Transaction t
JOIN Production.GT_TransactionGroup tg ON tg.trx_id = t.trx_id
JOIN Production.fulfillable_variation fv ON fv.fulfillable_variation_id = t.selected_fulfillable_variation_id
JOIN Production.fulfillable_shipment fs ON fs.fulfillable_variation_id = fv.fulfillable_variation_id
LEFT JOIN Production.fulfillable_shipment_rate fsr
    ON fsr.fulfillable_shipment_rate_id = fs.selected_fulfillable_shipment_rate_id
LEFT JOIN Production.GT_USPSShipping u ON u.usps_id = fs.usps_id
WHERE t.trx_id = 'YOUR_TRX_ID';
```

说明：一个合并组有多条候选方案，第二条 SQL 用 `selected_fulfillable_variation_id` 只取选中的那条；要看全部候选就改成按 `fv.combine_group_id = tg.combine_group_id` 关联。

---

## 六、订单来源

### 6.1 销售平台

站点编号见 `DB/ERP/Enum/Site.php`（共 43 个常量）。代码里有对应集成模块（`app/Modules/Integration/`）的主要平台：

| 平台 | 站点编号 | 说明 |
|------|------|------|
| Amazon | 2000–2007 等 | 平台自履约（FBA）的订单不进 SD；Prime 订单可走 Amazon Buy Shipping；Amazon VDF 订单（`fulfillment_channel = AMAZON_VDF`）走 SD |
| Shopify | 7000 | 含 Shopify 应用商家的 POD 订单 |
| Walmart | 6000 | |
| Wayfair | 5000 | |
| eBay | 0、100 | |
| Chewy | 8000 | |
| TikTok | 25000 | 可用 TikTok 平台面单 |
| Temu | 26000（OMS）、28000（WMS） | 生成面单前检查平台取消（站点 28000）；平台限制非 TBA 渠道（站点 26000，系统出面单） |
| Shein | 29000 | 平台面单订单要先定发货仓（§3.1） |
| Etsy、Target、Veeqo、Teapplix 等 | 见 Site 枚举 | |

### 6.2 文件导入

目录 `Application/ShipSage/OMS/Repositories/Order/Import/`，对应 OMS 的 `store.by-upload`：

```
├── BaseImportRepository.php
├── AmazonRepository.php
├── ShopifyRepository.php
├── ChewyRepository.php
├── DropShippingRepository.php   # 代发格式，不是一个销售平台
├── CommonRepository.php
└── Y2Repository.php
```

BIZ 层另有导入预览、校验、提交接口（`store.by-preview-import-order`、`store.by-verify-import-order`、`store.by-submit-import-order`、`store.by-import-order`）。

---

## 七、面单来源机构（Agency 枚举）

枚举 `DB/ERP/Enum/Agency.php`，共 25 个常量，存在 `GT_USPSShipping.agency_id` 和 `fulfillable_shipment_rate.agency_id`。

| 值 | 常量 | 说明 |
|----|------|--------|
| 1 | GAATU | Gaatu 自有账号 |
| 2 | ENDICIA | Endicia |
| 3 | VISIBLE | Visible |
| 4 | VITE | Vite |
| 5 | MARKETPLACE | 平台 / 客户面单 |
| 6 | WINIT | Winit |
| 7 | CVAS | CVAS |
| 10 | LIANGCANG | 良仓 |
| 11 | AMAZON_SHIPPING | Amazon Shipping |
| 12 | EZEESHIP | EzeeShip |
| 13 | SHIPBER | Shipber |
| 14 | TOPLINE | Topline |
| 15 | AMAZON_MCF | Amazon MCF |
| 16 | TEMU_PLATFORM_LABEL | Temu 平台面单 |
| 17 | SHOPLINE | Shopline |
| 18 | WESTERNPOST | WesternPost（不下发 WMS） |
| 19 | SGY2_CUSTOMER | Y2 客户面单 |
| 20 | PARAMOUNT | Paramount |
| 21 | VISTALOOK | Vistalook |
| 22 | VEEQO | Veeqo |
| 23 | MINGTENG | 明腾 |
| 24 | SHIP123 | Ship123 |
| 25 | AWESUNG | Awesung |
| 26 | VDF | Amazon VDF |
| 27 | SELF_PICKUP | 自提 |

8、9 已注释停用。2026-11-20 以来未作废面单里出现过的取值：5、1、23、17、20、25、24、10、15、16、12、18（按数量从多到少）。

报价步骤直接对接的承运商常量（`RateVariationRepository::SHIPPING_SERVICE_CARRIERS`）：UPS、USPS、GlobalPost、FedEx、DHL、AMZN_US（Amazon Shipping）、OnTrac；第三方渠道走 `Carrier::SHIPPING_SOURCE`。

---

## 八、订单相关接口

订单接口分在两个服务里，前端分别调用 `/api/shipsage/oms/orders` 和 `/api/biz/orders`（`client/ShipSage/api/oms.js`、`api/biz.js`）。下表的接口名逐个对过 `switch` 分支；功能说明按接口名和所调仓库方法归纳，没有逐个读实现。

### 8.1 OMS OrderService（`Application/ShipSage/OMS/Services/OrderService.php`）

| API | 功能 |
|-----|------|
| index.by-join | 关联查询 |
| index.by-list | 订单列表 |
| index.by-get-cancel-order-user | 取消人 |
| index.by-shipment-list-all | 所有包裹 |
| index.by-unfulfilled-order | 未履约订单 |
| index.by-get-switch-order-state | 待重算展示状态的订单 |
| index.by-get-returned-order | 已退货订单 |
| show.by-default-extend | 订单详情（扩展） |
| store.by-upload | 上传订单文件 |
| store.by-batch-update | 批量更新 |
| store.by-batch-fulfilled | 批量标记履约 |
| store.by-batch-update-status-cancelled | 批量取消 |
| store.by-batch-update-status-confirmed | 批量确认 |
| store.by-list-action-required-order | 需处理订单 |
| store.by-list-action-required-shipment | 需处理包裹 |
| store.by-switch-order-state | 重算订单展示状态 |
| store.by-switch-order-state-to-return | 转为已退货 |
| store.by-switch-shipment-state | 重算包裹状态 |
| store.by-upload-shipment-attach-file | 上传包裹附件 |
| store.by-use-temu-platform-label | 改用 Temu 平台面单 |
| store.by-mark-order-as-shipped | 标记已发货 |
| store.by-change-shipped-warehouse-id | 更改发货仓 |
| update.by-transaction-buyer-address | 修改收件地址 |
| update.by-release-allocated-inventory-in-wms | 释放 WMS 已分配库存 |

### 8.2 BIZ OrderService（`Business/BIZ/Services/OrderService.php`）

| API | 功能 |
|-----|------|
| index.by-list | 订单列表 |
| index.by-list-action-required-order | 需处理订单 |
| index.by-list-action-required-shipment | 需处理包裹 |
| index.by-order-detail-shipment | 订单详情的包裹 |
| index.by-shipment-list-all | 所有包裹 |
| index.by-count | 按展示状态统计订单数 |
| index.by-clean-cancelled-transaction / store.by-clean-cancelled-transaction | 清理已取消订单行 |
| show.by-order-detail | 订单详情 |
| show.by-transaction-shipment | 订单行的包裹 |
| show.by-pod-print-files | POD 印刷文件 |
| store.by-cancel | 取消订单 |
| store.by-order | 创建订单 |
| store.by-upload-order-attach-file | 上传订单附件 |
| store.by-reuse-shipment-label | 复用面单 |
| store.by-backfill-sales-account | 回填店铺账号 |
| store.by-upload-usps-scan-form | 上传 USPS 交接单 |
| store.by-preview-import-order / store.by-verify-import-order / store.by-submit-import-order / store.by-import-order | 订单导入 |
| store.by-fetch-pod-personalization / store.by-start-pod-redesign / store.by-apply-pod-redesign | POD 个性化与重新设计 |

作废包裹的 `update.by-void` 在 `Business/BIZ/Repositories/OrderRepository.php` 里，供 WMS 拦截等内部调用，不是对外服务接口。`index.by-list-filter` 是 `BIZ/Order` 仓库内部用来拼筛选条件的分支，也不是对外接口。原文列的 `update.by-status-cancelled`、`update.by-intercept` 在代码里不存在，已删除。

---

## 九、关键业务规则

### 9.1 确认步骤的 14 项检查

按 `ConfirmRepository::getConfirmTransactions` 的顺序执行，同一订单行先命中的规则生效。多数规则是按公司配置开关的（配置服务 12），不是对所有公司生效。

| # | 规则（方法） | 结果状态 | 条件 |
|------|----------|------|------|
| 1 | Amazon VDF 未指定仓（whenAmazonVdfWithoutWarehouseNeedConfirm） | ERROR | VDF 订单没有发货仓 |
| 2 | FedEx 2 Day 多件（whenUseFedex2DayPurchasedQtyMoreThanOneNeedConfirm） | ERROR | 产品包材是 FEDEX_2_DAYS 或公司锁定 FedEx 2 Day，且购买数量大于 1 或同订单多行；整单置错误 |
| 3 | 缺货（whenOrderOnInsufficientStockNeedConfirm） | TO_BE_CONFIRMED | 公司配置了 `all_transactions_need_be_confirmed`，按美国总可用数减购买数判断；整单转人工；循环遇到公司 1 的订单行即停止本项检查 |
| 4 | 同仓凑不齐（whenOrderOnInsufficientStockInTheSameWarehouseNeedConfirm） | TO_BE_CONFIRMED | 公司配置了 `all_transactions_need_be_confirmed_if_cannot_in_same_warehouse`，没有一个仓能发全整单；整单转人工 |
| 5 | 邮政信箱或偏远（whenPoBoxOrRemoteAddressOrderNeedConfirm） | TO_BE_CONFIRMED | 配置 `customer_confirm`，按国家、州、是否含 P.O. Box、站点 |
| 6 | 邮政信箱（whenPoBoxOrderNeedConfirm） | TO_BE_CONFIRMED | 配置 `po_box_confirm` |
| 7 | 偏远地址（whenRemoteAddressOrderNeedConfirm） | TO_BE_CONFIRMED | 配置 `remote_address_confirm`，按国家、州、站点 |
| 8 | 风险订单（whenRiskOrderNeedConfirm） | TO_BE_CONFIRMED | 配置 `risk_order_confirm`，条件含 `is_risk_order` |
| 9 | 无仓库权限（whenNoWarehousePermissionNeedConfirm） | ERROR | 公司没有任何可用仓，或指定的发货仓不在可用仓里（MCF 仓有单独放行规则） |
| 10 | 特殊产品（whenSpecialProductNeedConfirm） | TO_BE_CONFIRMED | 配置 `special_product_confirm`，按公司 + SKU |
| 11 | 1980 同地址多单（when1980SameAddressOrderNeedConfirm） | TO_BE_CONFIRMED | 公司 1980 及其各级 OEM 子公司；外部提供面单的跳过；同公司近 1 天、同街道 1 / 街道 2 / 城市 / 州、未取消的 SD 订单超过 3 单 |
| 12 | 特殊站点 SKU（whenSpecialSiteSkuOrderNeedConfirm） | TO_BE_CONFIRMED | 配置 `special_sku_order_need_confirm`，按公司 + SKU + 站点 |
| 13 | 买家定制单（whenCustomizedOrderNeedConfirm） | TO_BE_CONFIRMED | `GT_TransactionExt.extra.is_customized` 为真（如 Etsy 个性化订单） |
| 14 | POD 底衫缺货（whenPodBlankOutOfStockNeedPurchase） | POD_PENDING_PURCHASE | 能向 S&S 采购的底衫，美国可用数不够或查询失败 |

都没命中的订单行自动确认为 CONFIRMED。

### 9.2 面单来源（LabelProvidedBy）

枚举 `DB/ERP/Enum/LabelProvidedBy.php`，存在 `GT_TransactionExt.label_provided_by`（Y2 订单在 `app_oms_order_y2.label_provided_by`）。

| 值 | 常量 | 说明 |
|----|------|------|
| 1 | SYSTEM | 系统购买面单 |
| 2 | CUSTOMER | 客户提供面单（面单步骤走 ProvidedByCustomer 分支，分组时单独成组） |
| 3 | THIRD_PARTY | 第三方平台购买（如 TikTok、Veeqo） |

### 9.3 下发 WMS 的取包裹条件

`SyncToWmsRepository::indexByUnsyncedShipments`：

- `label_time` 在近 5 天内
- `submit_time IS NULL`（尚未出库扫描）
- `voided = 0` 且 `stop_shipping = 0`
- `agency_id <> 18`（排除 WesternPost）
- 在 `wms_shipment` 中不存在（未下发过）
- 不在 `app_vdm_fulfillment` 中（未转给 POD 供应商代发）
- 按 `trx_id` 分组，每个订单行一次只推一个包裹，避免死锁和重复

执行时（`storeBySync`）还会跳过 WesternPost 仓、Amazon FBA 仓的包裹，并把 POD 供应商代发仓的包裹转给 VDM。

### 9.4 分组规则

`GroupRepository`：

- 合并组号格式：`G` + md5(uniqid + trx_id 用 # 拼接)。
- **基础分组维度**（`convertTransactionGroup`）：国家、州、城市、街道 1、街道 2、姓名（后三项比较密文）、公司、站点、仓库优先级、发货类别、店铺账号（`ebay_username`）、是否 Prime、整箱 `box_id`、面单来源、已有追踪号。
- **再按顺序拆分**（`updateTransactionGroup`）：FedEx 2 Day → 客户提供面单单独成组 → 单独成组的情况（超尺寸、UPS 航空、配置不合并、Prime 走 Amazon Buy Shipping、整箱 / 包装标准、MCF、缺货、地址不完整）→ 按仓 → 按自定义包装 → POD 商品 → POD 自提 → POD 承运商 → POD 供应商 → 按订单 → Shein 平台面单按订单 → 按包裹尺寸。
- **默认不跨订单合并**：按订单拆分这一步会把不同 `order_id` 拆开；只有公司配置了 `group_cross_order`（配置服务 11）才允许同地址的不同订单合在一组。
- FedEx 2 Day（SKU 锁定或公司锁定）三种情况置 ERROR：面单不是系统生成；一组里有多个订单行；单行数量大于 1。
- 分组结果写入 `GT_TransactionGroup`（combine_group_id, trx_id），每个订单行记一条 GROUP 操作。

---

## 十、模块调用链路

**页面操作**：

```
前端（client/ShipSage）
      | HTTP：/api/shipsage/oms/orders、/api/biz/orders
Application/ShipSage/OMS/Http/Controllers/OrderController、Business/BIZ/Http/Controllers/OrderController
      |
OMS OrderService / BIZ OrderService
      | rs()
OMS / BIZ 的 OrderRepository → DB/ERP 仓库类 → Production 库
```

**SD 自动处理**：

```
app/Console/Kernel.php（scheduleSmartDistribution）
      | 定时执行 biz:smart-distribution:store.by-*-queue
SmartDistributionQueueService（按状态取单，ds() 推入队列）
      | Laravel Queue
Business/BIZ/Jobs/SmartDistribution/*Job（按锁键去重，执行对应 artisan 命令）
      | biz:smart-distribution:store.by-*
Business/BIZ/Console/Commands/SmartDistribution/*Command
      | sv('BIZ/SmartDistribution', 'store', ...)
SmartDistributionService
      | rs('BIZ/SmartDistribution\…')
Business/BIZ/Repositories/SmartDistribution/*Repository
      | rs('ERP/…')
DB/ERP/Repositories/*Repository → Production 库
```

各步骤命令执行完都会调 `store.by-save-order-action` 记订单操作。

跨模块调用用 `rs()`（调仓库类）和 `sv()`（调服务类），定义在 `app/Foundation/Core/Traits/ServiceAwareTrait.php`：

- `rs()` 第 4 个参数 `$ignoreGlobal` 为 true 时，先清掉当前请求里的参数（保留 app_id、company_id、module、oe_company_id、srm_vendor_id、env）再调用，避免外层请求参数串进内部调用。它不是"绕过权限检查"。
- `sv()` 第 4 个参数是 `$transaction`，默认 true。

---

## 十一、枚举文件索引

路径前缀 `app/Modules/`。

| 枚举类 | 路径 | 内容 |
|--------|------|------|
| TransactionStatus | DB/ERP/Enum/TransactionStatus.php | 订单处理状态（20 个）、展示状态（10 个）、订单级需处理类型 |
| ShipmentStatus | DB/ERP/Enum/ShipmentStatus.php | 包裹数字状态（1、2、3、4、5、9）、字符串状态、包裹级需处理类型 |
| LabelProvidedBy | DB/ERP/Enum/LabelProvidedBy.php | 面单来源 1 / 2 / 3 |
| OrderY2Status | DB/ERP/Enum/OrderY2Status.php | Y2 订单状态 1–10 |
| OrderQueueStatus / OrderQueueType | DB/ERP/Enum/ | 订单队列状态 0 / 1 / 2，类型 1 同步 / 2 取消 |
| Agency | DB/ERP/Enum/Agency.php | 面单来源机构（25 个常量，最大值 27） |
| PackingMaterialCategory | DB/ERP/Enum/PackingMaterialCategory.php | 包材类型 0–8，其中 8 = FEDEX_2_DAYS；取自 `GT_Catalog.overpack` |
| Site | DB/ERP/Enum/Site.php | 销售站点（43 个常量） |
| ErrorCodeType | DB/ERP/Enum/ErrorCodeType.php | SD 步骤错误码（决定重试间隔） |

---

*原始生成：2026-03-17 | 2026-12-01 按 app.gaatu.com 2026-11-24 版逐条核对改正，dennis.he*
