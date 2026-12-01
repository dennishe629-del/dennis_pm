# ShipSage BI 完整系统文档

> **核对说明（2026-12-01）**：本文已按代码（`d:/code/app.gaatu.com`，HEAD `8168ecd`，2026-11-24）和生产只读库逐条核对并直接改正正文，依据见 `核查记录-20261201/05-BI.md`。
>
> 仍未核实的事项：
>
> 1. Redshift 主表里 `tier_name`、`pricing_model_name` 实际出现哪些值。没有对大表 `shipsage_sales_fees` 做全表去重统计，只按维度表和代码推断（见 7.4、7.6）。
> 2. 各条管线写出的时间是否都按洛杉矶时区换算。代码里 `fees_time_desc` 写的是 `PT->UTC`，但应用时区取环境变量 `APP_TIMEZONE`，没有读环境配置文件。
> 3. 费用明细接口的分页总数：没核对前端是否带 `app_id`（不带时总数固定为 100000，见 11.1.2）。
> 4. 人工成本分摊没有用真实月份数据重算一遍，6.4.11 的算例是虚构数字。
> 5. `d:/code/lab.shipsage.com` 里另有一套直接人工和毛利报表，只确认了存在，口径没核对。

---

> **文档版本**：v3.0
> **创建日期**：2026-03-16
> **修订**：2026-12-01 按代码逐条核对改正，补充库内人工成本、调整成本、仓租、ETL 管线和成本重跑
> **作者**：dennis.he
> **适用对象**：产品经理、业务分析师、开发人员

---

## 目录

1. [范围和模块归属](#一范围和模块归属)
2. [术语](#二术语)
3. [整体架构和数据流](#三整体架构和数据流)
4. [功能和代码结构](#四功能和代码结构)
5. [主表和 ETL 管线](#五主表和-etl-管线)
6. [毛利分析口径](#六毛利分析口径)
7. [枚举和配置](#七枚举和配置)
8. [关键业务概念](#八关键业务概念)
9. [流程图](#九流程图)
10. [维度字段的来源](#十维度字段的来源)
11. [API 接口](#十一api-接口)
12. [数据字典](#十二数据字典)
13. [性能相关](#十三性能相关)
14. [常见问题](#十四常见问题)
15. [相关文件导航](#十五相关文件导航)

---

## 一、范围和模块归属

### 1.1 模块归属

| 模块 | 代码位置 | 归属 |
|------|----------|------|
| 毛利分析 Gross Margin | `app/Modules/Application/ShipSage/BI`（页面接口、ETL）+ `app/Modules/DB/BI/Repositories/ShipsageSalesFeesRepository.php`（查 Redshift 主表） | ShipSage BI |
| 4PL 合作仓成本（目录名 PL4） | `app/Modules/Application/ShipSage/BI/Repositories/ETL/PL4/` | ShipSage BI，向主表写成本行 |
| 库内人工成本、仓租、调整成本的录入 | `app/Modules/Application/ShipSage/ADMIN/`（WarehouseLaborCost、WarehouseRent、AdjustmentCost） | ADMIN 端页面，结果进 ShipSage BI |
| Sales Performance、Budget Sales、Source Task | `app/Modules/Application/ShipSage/BI` | ShipSage BI 的其他报表，本文不展开 |
| GMROI、Sales Clearance | `app/Modules/DB/BI`（`GmroiReportRepository`、`SalesClearance*Repository` 及对应 Controller、Service、Command） | Gaatu 自营业务的 BI，不属于 ShipSage BI |
| ASIN Performance | `app/Modules/DB/BI/Repositories/AsinPerformanceRepository.php`；ETL 在 `Application/ShipSage/BI/Repositories/ETL/AsinsPerformance/`，写 Redshift 表 `gaatu_amazon_asin_performance`（ETL 配置 106、109–111） | Gaatu 亚马逊 ASIN 数据，虽然 ETL 放在 ShipSage BI 目录下，但不属于 ShipSage 毛利 |

ETL 管线的调度和搬运代码不在 ShipSage BI 里，在 `app/Modules/Application/Gaatu/BI/Services/DataPipelineService.php`，是全公司共用的。

### 1.2 目录关系

```
app.gaatu.com/app/Modules/
├── Application/ShipSage/BI/          ShipSage BI 业务模块
│   └── Repositories/ETL/
│       ├── GrossMargin/              收入和自营仓成本 ETL
│       ├── PL4/                      4PL 合作仓成本 ETL
│       └── AsinsPerformance/         Gaatu ASIN 数据 ETL（不属毛利）
├── Application/ShipSage/ADMIN/       人工成本、仓租、调整成本的录入和校准
├── Application/Gaatu/BI/             ETL 管线调度（DataPipelineService）
└── DB/BI/Repositories/               Redshift 表的仓库类（含 ShipsageSalesFeesRepository）
```

`DB/BI` 不是纯数据层：除了各表的仓库类，还有 GMROI 和 Sales Clearance 的 Controller、Service、Command。`ShipsageSalesFeesRepository` 在这里，负责查 Redshift 主表；写入主表靠 ETL 管线，不经过它（客户经理回刷除外，见附录 A）。

### 1.3 本文范围

- 毛利分析：主表、收入口径、成本口径、页面接口
- 4PL 合作仓成本
- 库内人工成本的分摊和校准、仓租单价、调整成本
- ETL 管线和成本重跑

不含：GMROI、Sales Clearance、ASIN Performance，以及 Sales Performance、Budget Sales、Source Task 的口径。

---

## 二、术语

| 术语 | 说明 |
|------|------|
| BI | 本文指 ShipSage 毛利分析及其数据仓库（Redshift） |
| ETL | 把业务库数据抽出、算好后写入 Redshift。本系统由"ETL 配置表 + 管线"驱动，见 5.4 |
| 收入 sales | 向客户收的钱，取计费流水，正数 |
| 成本 cost | ShipSage 付出的成本，负数 |
| 成本报价 | BI 专用的成本单价，存在报价表里服务 2000–2005 下（见 6.4.2），不是给客户的报价 |
| PL4 | 4PL 合作仓成本（2023 年起的合作仓计费链路，计费方式 100–108）。不是"产品四级"，也不是 4PL Lite |
| 校准系数 | 库内人工成本的实际值 ÷ BI 里的预估值，用来改成本报价，见 6.4.11 |
| SCC | Shipping Charge Correction，UPS 账单里的运费更正（只出现在已停用的 UPS 对账管线里） |
| SPD / LTL | 调拨的发货方式：小包裹 / 零担托盘 |
| ASN | 入库预报单 |
| VAS | 增值服务单 |

---

## 三、整体架构和数据流

### 3.1 相关模块

```
app.gaatu.com
├── Application/ShipSage/BI      毛利页面接口、ETL 取数逻辑
├── Application/ShipSage/ADMIN   人工成本 / 仓租 / 调整成本录入
├── Application/ShipSage/OMS     计费（产生余额流水）、物流账单上传
├── Application/Gaatu/BI         ETL 管线调度和搬运（PHP → S3 → Redshift）
└── DB/BI                        Redshift 表访问
```

### 3.2 数据库

| 库 | 类型 | 连接名 | 和 BI 相关的表 |
|----|------|--------|---------------|
| `dev`（schema `public`） | Redshift | `bi` | `shipsage_sales_fees`（毛利主表） |
| `app.shipsage.com` | MySQL | `app` | `app_shipsage_balance_log` 和 `app_shipsage_balance_*_fees`（计费流水）、`app_shipsage_service_quote`（成本报价）、`app_common_etl_config` / `app_common_etl_pipeline`（管线）、`app_bi_warehouse_labor_cost`、`app_bi_adjustment_cost`、`app_bi_warehouse_storage_type`、`app_wms_4pl_billing_*`、`app_oms_return*`、`app_shipsage_logistics_invoice*` |
| `wms` | MySQL | `wms` | `app_wms_asn*`、`app_wms_transfer*`、`app_wms_vas*`、`inventory_history_*`、`warehouse_storage_type_history` |
| `Production` | MySQL | `erp` | `GT_USPSShipping`（出库面单）、`app_oms_service_label`（面单 API 的面单）、`GT_Warehouse`；`GT_UpsGround`、`GT_Usps`、`GT_UspsAdjustment` 只被已停用的对账管线用过 |

三个 MySQL 库在同一个实例上。

### 3.3 数据流

```mermaid
flowchart LR
    A[计费流水 app_shipsage_balance_*] --> E[ETL 取数方法 Application/ShipSage/BI/Repositories/ETL]
    B[WMS 作业数据 出库/调拨/VAS/ASN/包装/库存快照] --> E
    C[面单和物流账单] --> E
    D[4PL 合作仓账单 app_wms_4pl_billing_*] --> E
    F[调整成本表 app_bi_adjustment_cost] --> E
    Q[成本报价 服务 2000-2005] --> E
    E --> S3[S3 临时文件]
    S3 --> R[Redshift public.shipsage_sales_fees]
    R --> P[ShipsageSalesFeesRepository 查询]
    P --> G[GrossMarginService]
    G --> UI[BI 页面 /bi/gross-margin/overview 和 fees]
    L[ADMIN 人工成本 / 仓租] -->|改写成本报价| Q
```

管线由 `Application/Gaatu/BI` 的两条定时命令驱动（每分钟一次）：先按 ETL 配置生成待跑的管线记录，再逐条执行"Copy PHP To S3"（调 ETL 取数方法，结果写成制表符文件传到 S3）和"Copy S3 To BI"（按 `fees_id` 合并进 Redshift）。详见 5.4、5.5。

---

## 四、功能和代码结构

### 4.1 功能

| 功能 | 说明 | 数据更新 |
|------|------|----------|
| 毛利概览 | 按 16 种维度汇总收入、成本、毛利、毛利率（页面 `/bi/gross-margin/overview`） | 大部分管线每天一个窗口；物流账单对账每 7 天一个窗口 |
| 费用明细 | 逐行查主表（页面 `/bi/gross-margin/fees`） | 同上 |
| 4PL 合作仓成本 | 合作仓的操作、入库、退货、仓储、杂费成本写进主表 | 每天 |
| 库内人工成本校准 | ADMIN 录入每仓每月人工总额，按比例校准操作、入库、退货的成本报价并重跑成本 ETL | 每月 |
| 仓租单价 | ADMIN 录入仓租，每月 2 日算出每立方米每天的仓储成本单价 | 每月 |
| 调整成本 | ADMIN 录入一次性的成本调整，按费种进主表 | 每天抽一次 |

### 4.2 代码结构（2026-11-24）

```
app/Modules/Application/ShipSage/BI/
├── config.php
├── Console/Commands/
│   ├── StoreByRerunCostCommand.php              成本重跑（shipsage:bi:store.by-rerun-cost）
│   ├── StoreByUpdateShipsageSalesFeesCommand.php 回刷主表的客户经理
│   ├── StoreBySalesPerformanceCommand.php
│   └── StoreBySalesPerformanceReportCommand.php
├── Enum/
│   ├── Carrier.php  FeesEventName.php  FeesName.php
│   └── PricingModel.php  TeamName.php  TierName.php
├── Http/Controllers/
│   ├── GrossMarginController.php
│   ├── BudgetSalesController.php  SourceTaskController.php
│   └── SalesPerformanceController.php  SalesPerformanceReportController.php
├── Repositories/
│   ├── BudgetSalesRepository.php  SourceTaskRepository.php
│   ├── SalesPerformanceRepository.php  SalesPerformanceReportRepository.php
│   └── ETL/
│       ├── GrossMargin/
│       │   ├── GrossMarginRepository.php      公共基类：维度缓存、父公司、取流水、取成本报价
│       │   ├── ShippingRepository.php         运费收入、预估运费成本、对账成本
│       │   ├── HandlingRepository.php         操作费收入、出库/调拨/VAS 操作成本
│       │   ├── ReceivingRepository.php        入库收入、入库成本
│       │   ├── ReturnRepository.php           退货收入、退货成本
│       │   ├── StorageRepository.php          仓储收入、仓储成本
│       │   ├── PackingMaterialRepository.php  包材收入、包材成本
│       │   ├── MiscRepository.php             杂费收入（不产生成本）
│       │   └── AdjustmentCostRepository.php   调整成本
│       ├── PL4/
│       │   ├── GrossMarginRepository.php
│       │   └── HandlingRepository.php  ReceivingRepository.php  ReturnRepository.php
│       │       StorageRepository.php  MiscRepository.php
│       └── AsinsPerformance/AsinsPerformanceRepository.php
├── Services/
│   ├── GrossMarginService.php
│   ├── BudgetSalesService.php  SourceTaskService.php
│   └── SalesPerformanceService.php  SalesPerformanceReportService.php
└── routes/api.php  api-client.php  api-guest.php

app/Modules/Application/ShipSage/ADMIN/
├── Repositories/WarehouseLaborCostRepository.php   人工成本分摊和校准
├── Repositories/WarehouseRentRepository.php        仓租单价
├── Repositories/AdjustmentCostRepository.php       调整成本录入
└── Console/Commands/
    ├── WarehouseLaborCost/StoreByRerunEtlPipelineCommand.php
    ├── WarehouseLaborCost/StoreByBatchUpdateStatusCommand.php
    └── WarehouseRent/StoreByUnitWarehouseRentCommand.php

app/Modules/DB/BI/Repositories/ShipsageSalesFeesRepository.php  主表查询
app/Modules/Application/Gaatu/BI/Services/DataPipelineService.php 管线调度和搬运
```

前端页面：`client/ShipSage/pages/bi/gross-margin/overview.vue`、`fees.vue`；人工成本 `client/ShipSage/pages/admin/configuration/warehouse-labor-cost.vue`；调整成本 `client/ShipSage/pages/admin/setting/cost/index.vue`。

---

## 五、主表和 ETL 管线

### 5.1 主表 `public.shipsage_sales_fees`（Redshift）

共 69 列，完整字段见第十二节。核心字段：

| 字段 | 类型 | 说明 |
|------|------|------|
| `fees_id` | varchar(255) | 唯一键，前缀区分来源，见 5.3 |
| `fees_event_name` | varchar(255) | 业务事件：Fulfillment、Transfer、VAS、Return、Receiving、Storage、Label、Unspecified，或空（调整成本、无类型的杂费）。没有 "Shipping" 这个事件，运费是 `fees_name` |
| `fees_name` | varchar(255) | 费种：Shipping Fee、Handling Fee、Storage Fee、Receiving Fee、Return Fee、Packing Material Fee、Misc Fee |
| `fees_category` | varchar(255) | `sales` 或 `cost` |
| `fees_time` | timestamptz | 记账时间（收入取流水的 bill_date，成本各管线不同，见 `fees_time_desc`） |
| `action_date` | timestamptz | 业务发生时间 |
| `company_id` / `company_name` | integer / varchar | 归属公司，已归到顶层父公司（见 8.3） |
| `team_id` / `team_name` | smallint / varchar(32) | 团队 1 = US、2 = CN |
| `pricing_model_id` / `_name` | smallint / varchar(128) | 报价模式（取自 `app_shipsage_quote_mode`） |
| `tier_id` / `tier_name` | smallint / varchar(64) | VIP 等级（取自 `app_shipsage_vip_level`） |
| `fee_version_id` / `_name` | integer / varchar(128) | 该费种的费用版本 |
| `warehouse_id` / `warehouse_name` | integer / varchar(64) | ERP 仓库编号和名称 |
| `service_type` / `service_name` / `carrier` | varchar | 单据类型、渠道名、承运商 |
| `sales`、`cost`、`gross_profit` | numeric(12,2) | 总收入、总成本（负数）、毛利 = sales + cost |
| `detail` | varchar(1024) | JSON 字符串，不是 JSON 类型 |

### 5.2 收入和成本分列

每行只在一个费种的列上有值，`sales` / `cost` 等于该列，`gross_profit = sales + cost`。

| 收入列 | 成本列 | 费种 |
|--------|--------|------|
| `storage_sales` | `storage_cost` | Storage Fee |
| `handling_sales` | `handling_cost` | Handling Fee |
| `shipping_sales` | `shipping_cost` | Shipping Fee |
| `receiving_sales` | `receiving_cost` | Receiving Fee |
| `return_sales` | `return_cost` | Return Fee |
| `packing_material_sales` | `packing_material_cost` | Packing Material Fee |
| `misc_sales` | `misc_cost` | Misc Fee |

### 5.3 fees_id 前缀

| 前缀 | 来源 |
|------|------|
| `f-fs-sf-ab-s-` | 运费收入 |
| `ft-fth-hf-ab-s-` | 操作费收入 |
| `s-s-sf-ab-s-` | 仓储收入 |
| `r-ri-rf-ab-s-` | 入库收入 |
| `r-rh-rf-ab-s-` | 退货收入 |
| `pmf-ab-s-` | 包材收入 |
| `m-mf-ab-s-` | 杂费收入 |
| 以上收入前缀 + `-{仓库ID}` | 无仓库的手工计费按仓均摊后的拆分行（见 6.3.2） |
| `f-fse-sf-o-c-` / `t-tse-sf-o-c-` / `l-lse-sf-o-c-` | 出库 / 调拨 / 面单 API 的预估运费成本 |
| `f-fsr-sf-o-c-invoice-` | 物流账单对账运费成本 |
| `f-fsr-sf-o-c-ups-` / `-usps-` / `-uspsadj-` | UPS / USPS / USPS 调整对账（管线已停用） |
| `ft-fth-hf-o-c-` / `t-th-hf-o-c-` / `v-vh-hf-o-c-` | 出库 / 调拨 / VAS 操作成本 |
| `r-ri-rf-o-c-` / `r-ri-rf-o-c-b-` | 客户 ASN 入库成本 / Gaatu 订舱入库成本 |
| `r-ih-rf-o-c-` / `r-ph-rf-o-c-` | 退货按件 / 按包裹成本 |
| `s-s-sfv-o-c-`、`-carton-`、`-pallet-`、`-storage-type-` | 按体积的仓储成本（SKU / 箱 / 托 / Unicargo） |
| `s-saw-sf-o-c-{仓}-{日期}` | 按仓的仓储成本调整（空置库容） |
| `s-s-sf-o-c-` | 按库位类型的仓储成本（管线已停用） |
| `f-fpm-pmf-ab-c-` / `f-fpm-pmf-ab-c-pvd-` | 包材成本 |
| `a-ac-ac-c-` | 调整成本 |
| `4pl-h-hf-ab-c-`、`4pl-ri-rf-ab-c-`、`4pl-rt-rf-ab-c-`、`4pl-s-sf-ab-c-`、`4pl-m-mf-ab-c-` | 4PL 合作仓的操作、入库、退货、仓储、杂费成本 |

### 5.4 ETL 管线清单

配置在 `app.shipsage.com.app_common_etl_config`（`destination_table = 'shipsage_sales_fees'`），全部 `source_connection = php`、`destination_connection = bi`、`pipeline_mode = OVERWRITE_EXISTING`、`distribution_key = fees_id`。`source_table` 是 ETL 类，`source_query` 是调用的取数方法。2026-12-01 生产库查得 33 条，其中 5 条已删除（`deleted = 1`，近两个月没有生成管线）。

| 配置 ID | 取数方法（ETL 类 / source_query） | 写什么 | 窗口 | 状态 |
|---|---|---|---|---|
| 81 | Storage / `index.by-get-storage-sales` | 仓储收入 | 1 天 | 在用 |
| 82 | Handling / `index.by-get-handling-sales` | 操作费收入 | 1 天 | 在用 |
| 83 | Shipping / `index.by-get-shipping-sales` | 运费收入 | 1 天 | 在用 |
| 84 | Receiving / `index.by-get-receiving-sales` | 入库收入 | 1 天 | 在用 |
| 85 | Return / `index.by-get-return-sales` | 退货收入 | 1 天 | 在用 |
| 86 | PackingMaterial / `index.by-get-packing-material-sales` | 包材收入 | 1 天 | 在用 |
| 144 | Misc / `index.by-get-misc-sales` | 杂费收入 | 1 天 | 在用 |
| 87 | Shipping / `index.by-get-estimated-shipping-cost` | 预估运费成本（出库、调拨、面单 API） | 1 天 | 在用 |
| 159 | Shipping / `index.by-get-reconciliation-shipping-cost-with-logistics-invoice` | 物流账单对账运费成本 | 7 天 | 在用 |
| 88 | Shipping / `index.by-get-reconciliation-shipping-cost-with-ups` | UPS 对账成本 | 7 天 | 已删除 |
| 89 | Shipping / `index.by-get-reconciliation-shipping-cost-with-usps` | USPS 对账成本 | 7 天 | 已删除 |
| 90 | Shipping / `index.by-get-reconciliation-shipping-cost-with-usps-adj` | USPS 调整成本 | 7 天 | 已删除 |
| 95 | Handling / `index.by-get-handling-cost-with-fulfillment` | 出库操作成本 | 1 天 | 在用 |
| 96 | Handling / `index.by-get-handling-cost-with-transfer` | 调拨操作成本 | 1 天 | 在用 |
| 97 | Handling / `index.by-get-handling-cost-with-vas` | VAS 操作成本 | 1 天 | 在用 |
| 94 | Receiving / `index.by-get-receiving-cost-without-gaatu` | 客户 ASN 入库成本 | 1 天 | 在用 |
| 100 | Receiving / `index.by-get-receiving-cost-gaatu` | Gaatu 订舱入库成本 | 1 天 | 在用 |
| 92 | Return / `index.by-get-return-item-cost` | 退货按件成本 | 1 天 | 在用 |
| 93 | Return / `index.by-get-return-package-cost` | 退货按包裹成本 | 1 天 | 在用 |
| 154 | Storage / `index.by-get-storage-cost-by-volume` | 仓储成本（SKU 体积） | 1 天 | 在用 |
| 160 | Storage / `index.by-get-storage-cost-by-volume-for-carton` | 仓储成本（箱体积） | 1 天 | 在用 |
| 161 | Storage / `index.by-get-storage-cost-by-volume-for-pallet` | 仓储成本（托体积） | 1 天 | 在用 |
| 174 | Storage / `index.by-get-storage-cost-by-volume-unicargo` | 仓储成本（Unicargo 按库位类型折体积） | 1 天 | 在用 |
| 99 | Storage / `index.by-get-storage-cost-with-adjustment` | 按仓的仓储成本调整 | 1 天 | 在用 |
| 98 | Storage / `index.by-get-storage-cost` | 按库位类型的仓储成本 | 1 天 | 已删除 |
| 91 | PackingMaterial / `index.by-get-packing-material-cost` | 包材成本 | 1 天 | 在用 |
| 207 | PackingMaterial / `index.by-get-additional-packing-material-cost` | ASN / 调拨 / VAS 附加包材成本 | 1 天 | 已删除 |
| 197 | AdjustmentCost / `index.by-get-adjustment-cost` | 调整成本 | 1 天 | 在用 |
| 145–149 | PL4 的 Misc / Handling / Receiving / Return / Storage，均为 `index.by-get-cost` | 4PL 合作仓成本 | 1 天 | 在用 |

POD 费用流水表 `app_shipsage_balance_pod_fees` 没有对应管线，POD 收入不进这张主表。

### 5.5 管线怎么跑

1. **生成管线**：`gaatu:bi:pipeline:store.by-create-pipeline-schedule`，每分钟。对每条未删除的配置，从上一条管线的 `start_time` 按 `period` 往后推，只要窗口起点不晚于当前时间就生成一对记录：`Copy PHP To S3` 和 `Copy S3 To BI`（表 `app_common_etl_pipeline`，状态 `WAITING`）。
2. **执行管线**：`gaatu:bi:pipeline:store.by-running-pipeline`，每分钟，逐条取 `WAITING` 的管线执行，结束时改为 `FINISHED` 或 `FAILED`（写 `failed_reason`）。
   - `Copy PHP To S3`：以 `start_time`、`end_time` 为参数分页调用 ETL 取数方法（每页 1000），结果写成制表符文件上传 S3。
   - `Copy S3 To BI`：建临时表、从 S3 拷入，再按 `fees_id` 合并（同键先删后插）。
3. **抽数窗口**：大部分取数方法会把窗口起点再往前推 3 天（物流账单对账推 15 天），且不早于 2022-12-27。所以同一笔数据会在之后几天的管线里被重复抽到，按 `fees_id` 覆盖，不会重复。

注意：合并只覆盖本次抽到的 `fees_id`。如果某行重算后不再输出（例如入库成本算出来为 0 就跳过），主表里的旧行不会被删掉。

---

## 六、毛利分析口径

### 6.1 业务背景

对比向客户收的钱（收入）和 ShipSage 付出的成本，得出毛利和毛利率，按客户、团队、仓库、费种、时间等维度看。

### 6.2 核心公式

页面查询（`ShipsageSalesFeesRepository::indexByOverview`）：

```sql
total_sales        = SUM(TA.sales)          -- 等于七个 *_sales 列之和
total_cost         = SUM(TA.cost)           -- 等于七个 *_cost 列之和，负数
total_gross_profit = SUM(TA.gross_profit)   -- 每行 gross_profit = sales + cost

gross_margin = ROUND(CASE
    WHEN total_sales = 0 THEN
        CASE WHEN total_gross_profit > 0 THEN 1
             WHEN total_gross_profit = 0 THEN 0
             WHEN total_gross_profit < 0 THEN -1 END
    ELSE total_gross_profit / total_sales
END, 4)
```

概览接口在结果末尾再追加一行 `group_option = 'Total'`，各列求和，毛利率按同样规则重算（`GrossMarginService::indexByOverview`，直方图模式不加）。

算例：某客户当月收入 10,000，成本 -6,000，毛利 = 10,000 + (-6,000) = 4,000，毛利率 = 4,000 ÷ 10,000 = 0.4000。若收入为 0、成本 -50，则毛利 -50，毛利率显示 -1。

### 6.3 收入口径

#### 6.3.1 来源

七类收入都来自计费流水：`app_shipsage_balance_log`（TA）关联对应的费用表（TB），金额 = `TB.amount × -1`（流水里扣费是负数）。

| 收入列 | 费用表 | 取数方法 |
|--------|--------|----------|
| `shipping_sales` | `app_shipsage_balance_shipping_fees` | `ShippingRepository::indexByGetShippingSales` |
| `storage_sales` | `app_shipsage_balance_storage_fees` | `StorageRepository::indexByGetStorageSales` |
| `handling_sales` | `app_shipsage_balance_handling_fees` | `HandlingRepository::indexByGetHandlingSales` |
| `receiving_sales` | `app_shipsage_balance_receiving_fees` | `ReceivingRepository::indexByGetReceivingSales` |
| `return_sales` | `app_shipsage_balance_return_fees` | `ReturnRepository::indexByGetReturnSales` |
| `packing_material_sales` | `app_shipsage_balance_packing_fees` | `PackingMaterialRepository::indexByGetPackingMaterialSales` |
| `misc_sales` | `app_shipsage_balance_misc_fees` | `MiscRepository::indexByGetMiscSales` |

#### 6.3.2 取数条件和归属（`GrossMarginRepository::getBillingData` 及各取数方法）

1. 时间：`TA.bill_date` 在 [窗口起点 − 3 天, 窗口终点]，起点不早于 2022-12-27。
2. 报价模式：`TB.quote_mode_id IN (1, 10, 11)`，即流水行的报价模式是 CN V1.0、CN、US。2–9 这 8 个历史模式的流水不进 BI。
3. OEM 子公司：公司是某 OEM 合作方的子公司（合作模式 OEM）时，这行收入跳过。OEM 合作方自己作为付费方的流水照常进。
4. 公司：归到顶层父公司（见 8.3）。团队取流水所属公司自己的团队。
5. 时间字段：`fees_time` = 流水的 bill_date（当天 0 点），`action_date` = 费用行的 action_date，都按太平洋时间转 UTC 存。
6. `fees_desc`：流水的 `adjust_type = Others` 记 Auto Billing，其余记 Manual Billing。
7. 手工计费没有仓库时按仓均摊（运费、操作费、入库、退货、包材、杂费六类，仓储收入没有这一步）：取该公司开通的 SG 仓，金额平均分到这些仓，每仓一行，`fees_id` 后加 `-{仓库ID}`；其他 SG 美国仓也各生成一行 0 金额。

### 6.4 成本口径

#### 6.4.1 总览

| 成本列 | 来源和算法 | 取数方法（配置 ID） |
|--------|-----------|---------------------|
| `shipping_cost` | 两步：先记预估运费，物流账单到了再记差额。见 6.4.3 | 87、159 |
| `handling_cost` | 预估 = 件数或托数 × 成本报价；成本报价每月按仓库人工总额校准（6.4.11）。另有 4PL 合作仓操作成本 | 95、96、97；146 |
| `receiving_cost` | 预估 = 柜 / 托 / 箱 × 成本报价 + 超重箱附加；成本报价每月校准。另有 4PL 合作仓入库成本 | 94、100；147 |
| `return_cost` | 预估 = 件数 × 按件价 + 每单按包裹价；成本报价每月校准。另有 4PL 合作仓退货成本 | 92、93；148 |
| `storage_cost` | 体积 × 每立方米每天单价；单价每月按仓租算（6.4.7）。另有按仓空置库容调整、4PL 合作仓仓储成本 | 154、160、161、174、99；149 |
| `packing_material_cost` | 包装记录的包材数量 × 包材成本价 | 91 |
| `misc_cost` | 杂费收入管线不产生成本。只有调整成本（费种选 Misc Fee）和 4PL 合作仓杂费会写这一列 | 197、145 |
| 七列都可能 | 调整成本：按录入的费种落到对应一列 | 197 |

所有成本行的公司都归到顶层父公司，不做 OEM 子公司排除（按库位类型的旧仓储成本管线 98 例外，已停用）。团队取顶层父公司的团队。

#### 6.4.2 成本报价的结构

成本单价存在 `app.shipsage.com.app_shipsage_service_quote`，按服务区分：

| 服务 ID | 服务名 | 谁在用 |
|---|---|---|
| 2000 | Packing Material-Gross Margin V1.0 | 包材成本，`index` = 包材 SKU |
| 2001 | Storage-Gross Margin V1.0 | 仓储成本，`index` = `{仓}_unit_price`（每立方米每天） |
| 2002 | Receiving-Gross Margin V1.0 | 入库成本，`index` = `{仓}_carton`、`{仓}_pallet`、`{仓}_container_3` … `_container_18`、`{仓}_carton_overweight_price`、`{仓}_carton_overweight_min_lbs` |
| 2003 | Handling Fee-Gross Margin V1.0 | 操作成本，`index` = `{仓}_x > 0 & x <= 1.1` 等 10 个计费重档位、`{仓}_dimensional_weight_divisor`、`{仓}_palletizing`、`{仓}_pallet_outbound`、`{仓}_pallet_break_down`、`{仓}_pallet_loading`、`{仓}_pallet_additional_sku_min_skus` |
| 2004 | Misc Fee-Gross Margin V1.0 | 没有 ETL 使用 |
| 2005 | Return-Gross Margin V1.0 | 退货成本，`index` = `{仓}_item`、`{仓}_package` |

`{仓}` 是 ERP 仓库编号。每条报价带 `start_date`、`end_date`，ETL 按业务时间取当时有效的那条；同一 `index` 有多条同时有效时，取 `service_quote_id` 最大的一条（`GrossMarginRepository::getServiceQuoteByServiceId`）。长期有效的结束时间存 2099-12-31 23:59:59。

#### 6.4.3 运费成本

**第一步：预估**（配置 87，`ShippingRepository::indexByGetEstimatedShippingCost`，fees_event_desc 带 "- Estimated"）

| 来源 | 条件 | 成本 |
|---|---|---|
| 出库面单 `Production.GT_USPSShipping` | `submit_time` 在窗口内，有运单号，`shipping_fee_charge_needed = 1` | `shipping_fee_original × -1`；为 0 时用 ShipSage 预估运费 `shipping_fee_shipsage_estimated` |
| 调拨 `wms.app_wms_transfer` | 状态 Completed，`transfer_id >= 100000`，`updated_at` 在窗口内 | 每个有运单号的货件 `shipping_fee_original × -1` |
| 面单 API 的面单 `Production.app_oms_service_label` | `updated_at` 在窗口内，有运单号 | `shipping_fee × -1`；已作废记 0 |

`action_date` 优先取预估明细里的 `estimate_ship_date`。

**第二步：对账差额**（配置 159，`ShippingRepository::indexByGetReconciliationShippingCostWithLogisticsInvoice`）

数据来自 ADMIN 财务上传的物流账单（`app_shipsage_logistics_invoice` 类型 2 = BI 成本，明细 `app_shipsage_logistics_invoice_detail`）。

- 取明细的 `updated_at` 在 [窗口起点 − 15 天, 窗口终点] 的行。
- 同一运单号在 180 天内的第一条账单明细：成本 = `(账单金额 − 预估运费) × -1`，预估运费同第一步的取法，面单已作废则按 0。
- 之后的明细（补收、调整）：成本 = `账单金额 × -1`。
- 算出来为 0 的不写。
- 账单明细没有公司时，按运单号找被计费的公司，并用它的计费日期作为 `action_date`，让成本和收入落在同一天。

算例：预估运费 8.00，第一张账单 9.20，则对账行 = (9.20 − 8.00) × -1 = -1.20，加上预估行 -8.00，这票运费成本合计 -9.20。之后再来一张 1.50 的调整账单，再记 -1.50。

UPS、USPS、USPS 调整三条对账管线（88、89、90）已删除，代码仍在 `ShippingRepository`，不再运行。

#### 6.4.4 操作成本

成本报价用服务 2003，按仓取（`HandlingRepository::getCurrentQuotesByWarehouseId` 把 `{仓}_` 前缀去掉）。

**出库**（配置 95，`indexByGetHandlingCostWithFulfillment`）：取 `GT_USPSShipping` 中 `submit_time` 在窗口内且 `usps_id > 6142330` 的包裹，每个包裹一行。

```
体积重 = 长 × 宽 × 高 ÷ 除数（{仓}_dimensional_weight_divisor，没有时 260）
实重   = weight_lb + weight_oz ÷ 16
计费重 = max(体积重, 实重)，保留 2 位
成本   = 计费重落在哪个档位（x > 0 & x <= 1.1 … x > 110.23）就取哪个档位的价 × -1
```

**调拨**（配置 96，`indexByGetHandlingCostWithTransfer`）：Gaatu 名下非 4PL 的美国仓发出、状态 Completed 的调拨单。

- SPD：按件出库时按拣货明细匹配计费重档位（有包装标准的按包装标准拆成整箱和散件，分别匹配档位）；按箱出库时每箱按箱重匹配档位。
- LTL：托数 × `palletizing` + 出库托数 × `pallet_outbound` + 拆托数 × `pallet_break_down` + 装车数 × `pallet_loading`；按件出库时装车数 = max(拣到的 SKU 数, 托数) − 托数 × `pallet_additional_sku_min_skus`（不小于 0）。
- 成本 = (托盘部分 + 包裹部分) × -1。

**VAS**（配置 97，`indexByGetHandlingCostWithVas`）：同范围仓库里状态 Completed、拣货方式 1 或 2 的 VAS 单，每个拣出的商品按计费重档位 × 拣货数量。

`action_date`：出库取 `submit_time`；调拨和 VAS 取完成时间 `actual_finish_time`，没有时取 `updated_at`。

#### 6.4.5 入库成本

**客户 ASN**（配置 94，`ReceivingRepository::indexByGetReceivingCostWithoutGaatu`）：WMS 里状态 Completed、`company_id > 1`、2024-06-01 后有更新的 ASN，`updated_at` 或 `actual_finish_time` 落在窗口内都会取到。按 ASN 完成时间取成本报价（服务 2002），也按完成时间记 `action_date`。

```
有柜型：基础成本 = {仓}_container_{柜型} × -1（每个 ASN 一个柜）
无柜型：基础成本 = (散箱数 × {仓}_carton + 托数 × {仓}_pallet) × -1
超重箱：单箱重量 > {仓}_carton_overweight_min_lbs（没有时 50 磅）的箱数 × {仓}_carton_overweight_price × -1
入库成本 = 基础成本 + 超重箱附加；为 0 的 ASN 不写
```

按件收货的 ASN 用商品重量 × 每箱件数算箱重，其他按 ASN 箱表的重量。

**Gaatu 订舱**（配置 100，`indexByGetReceivingCostGaatu`）：SCM 订舱单按收货时间取数。整柜 = 柜型对应的价 × 柜数 × -1，柜型对应关系 20GP → `{仓}_container_4`、40GP → `_container_6`、40HQ → `_container_10`、45HQ → `_container_16`；散货 = 箱数 × `{仓}_carton` × -1。公司记为 Gaatu（公司 1）。

#### 6.4.6 退货成本

成本报价用服务 2005，`action_date` 取退货单创建时间，按 `updated_at` 在窗口内取数（不看状态）。

- 按件（配置 92，`ReturnRepository::indexByGetReturnItemCost`）：每条退货明细，`{仓}_item × 数量 × -1`。
- 按包裹（配置 93，`indexByGetReturnPackageCost`）：每个退货单，`{仓}_package × -1`。

#### 6.4.7 仓储成本和仓租单价

**按体积**（`StorageRepository::indexByGetStorageCostByVolume`）：Gaatu 名下非 4PL 的美国仓，每天的库存体积快照。

```
仓储成本 = {仓}_unit_price × 体积(立方厘米) ÷ 1,000,000 × -1
```

| 配置 | 快照表（wms） | 说明 |
|---|---|---|
| 154 | `inventory_history_product_dim` | 按 SKU，排除 Unicargo（公司 1241）的子公司 |
| 160 | `inventory_history_carton_dim` | 按箱，同上排除 |
| 161 | `inventory_history_pallet_dim` | 按托，同上排除 |
| 174 | `inventory_history_storage_type_dim` | 只算 Unicargo 子公司：库位数 × 库位类型体积（`app_bi_warehouse_storage_type.volume`，立方米） |

**按仓调整**（配置 99，`indexByGetStorageCostWithAdjustment`）：每仓每天一行，记到公共公司 1000（Public Company）。

```
库容(CBM) = Σ 库位数 × 库位类型体积 × 使用率（warehouse_storage_type_history × app_bi_warehouse_storage_type）
已用(CBM) = 当天四张快照表的体积合计 ÷ 1,000,000
调整成本 = {仓}_unit_price × (库容 − 已用) × -1
```

即空置库容的仓租也算成本，归到公共公司。

**仓租单价**（`WarehouseRentRepository::storeByUnitWarehouseRent`，命令 `shipsage:admin:warehouse-rent:store.by-unit-warehouse-rent`，每月 2 日 0:48 洛杉矶时间，默认取当月 1 日）：

```
单价 = (rent_fee + other_fee) ÷ 当月天数 ÷ 当月 1 日的库容(CBM)
```

只算 Gaatu 名下、仓库网络 1、非 4PL 的美国仓。旧的 `{仓}_unit_price` 报价截止到前一天 23:59:59，新报价从当月 1 日起、到 2099-12-31 23:59:59。仓租在 ADMIN 录入（接口 `/api/shipsage/admin/warehouse-rents`，表 `app_bi_warehouse_rent`，字段 `rent_fee`、`other_fee`、起止日期），当月没有仓租记录或找不到旧报价时命令报错。改价后不会自动重跑历史，要重跑用 6.4.12 的命令（`storage_cost`）。

按库位类型的旧仓储成本（配置 98，`inventory_history_storage_cost`）已删除。

#### 6.4.8 包材成本

配置 91，`PackingMaterialRepository::indexByGetPackingMaterialCost`：WMS 的包装记录（按 `create_time`）和包装核验明细（按 `created_at`），每条记录 = 包材 SKU 在服务 2000 下的成本价 × 数量 × -1，为 0 的不写，事件记 Fulfillment。

附加包材成本（配置 207，ASN / 调拨 / VAS 的附加包材）已删除。

#### 6.4.9 调整成本

用于录入 ETL 算不到的一次性成本或冲正。

- 录入：ADMIN 设置 → 成本（`/admin/setting/cost`，接口 `/api/shipsage/admin/adjustment-costs`），填公司、仓库、费种、业务日期、金额、参考号、备注，可附文件。表 `app.shipsage.com.app_bi_adjustment_cost`。
- 每次保存都把状态置为 `Unbilled`。
- 抽取（配置 197，`AdjustmentCostRepository::indexByGetAdjustmentCost`）：取 `updated_at` 在窗口内且状态 `Unbilled` 的记录，写进主表后改为 `Billed`。
- 金额：`amount × -1`，按费种落到七个成本列之一，`fees_event_name` 为空，`fees_event_desc = Adjustment Cost`。
- 公司归到顶层父公司，团队取该公司的团队（2026-11-19 IT-17353 起）。
- 页面筛选服务类型选 Unspecified 时，同时匹配空事件名，所以调整成本能被筛出来。

录入正数表示多出的成本（主表里成为负数）；录入负数可冲减成本。

#### 6.4.10 4PL 合作仓成本（PL4）

4PL 是 2023 年起的合作仓计费链路（业务规则里对应计费方式 100–108）。货在合作方的仓里，WMS 的 4PL 计费模块按这条链路算出的合作仓费用，BI 记为 ShipSage 的成本。不是 4PL Lite（客户自营仓），也不是"产品四级"。

- 来源：`app.shipsage.com.app_wms_4pl_billing_balance_log` 关联 `app_wms_4pl_billing_handling_fee / receiving_fee / return_fee / storage_fee / misc_fee`。
- 条件：bill_date 在 [窗口起点 − 3 天, 窗口终点]，`quote_mode_id IN (1, 10, 11)`。
- 金额：`amount × -1`，写到对应成本列（杂费写 `misc_cost`），`fees_desc` 如 "4pl Handling Fee"。
- 公司：归到货主 `source_company_id` 的顶层父公司。报价模式、VIP 等级、费用版本都记 0。
- 配置 145–149，每天一个窗口；重跑类型 `4pl_cost`。

#### 6.4.11 库内人工成本的分摊和校准

**为什么要校准。** 6.4.4–6.4.6 的操作、入库、退货成本都是"数量 × 成本报价"算出的预估。自营仓的真实成本是仓库人工。财务每月录入每个仓的人工总额后，系统按收入比例把人工总额分到这三类，算出"实际 ÷ 预估"的系数，用它改写成本报价，再重跑这三类成本 ETL。重跑后，主表里这三类成本接近实际人工。

代码：`app/Modules/Application/ShipSage/ADMIN/Repositories/WarehouseLaborCostRepository.php`；表 `app.shipsage.com.app_bi_warehouse_labor_cost`（人工）、`app_bi_warehouse_labor_cost_etl_pipeline`（人工记录和管线的关联）。

**第 1 步：财务录入**（ADMIN 配置 → Warehouse Labor Cost，接口 `/api/shipsage/admin/warehouse-labor-costs`）

| 字段 | 说明 |
|---|---|
| `warehouse_id` | ERP 仓库编号 |
| `start_date` / `end_date` | 期间，通常是一个自然月 |
| `labor_cost` | 直接人工（页面列名 Direct Labor Cost），decimal(8,2) |
| `temp_labor_cost` | 临时工（Temp Labor Cost），decimal(8,2) |

保存时校验：开始日期必须早于结束日期；同一仓已有（除本条外）状态为 Created、Awaiting ETL、Running ETL、ETL Failed 的记录时不能保存。页面上只有 Created 状态显示编辑和计算按钮。代码里还有一条"开始日期必须晚于上一期结束日期"的校验，但它找的是 Finished 状态的记录，库里没有这个状态（完成是 Completed），所以实际不生效。

**第 2 步：计算**（页面上点 Calculate，接口 `store.by-rerun-gross-margin`，`doRerunGrossMargin`）

只有 Created 状态能算；同一条记录 10 分钟内加锁，防止重复点击写出两份报价。按 `action_date` 在 [开始日, 结束日 23:59:59] 从 Redshift 主表汇总该仓的数据（主表时间是 UTC）：

```
人工总额 L = (labor_cost + temp_labor_cost) × -1                 （转成负数，和 cost 同号）

收入（该仓该期间 fees_name 对应的 sales 合计）：
  S_h = Handling Fee 收入，S_r = Receiving Fee 收入，S_t = Return Fee 收入
  S   = S_h + S_r + S_t
收入占比（四舍五入 4 位）：
  p_h = S_h ÷ S，p_r = S_r ÷ S，p_t = S_t ÷ S
实际人工成本（四舍五入 2 位）：
  A_h = L × p_h，A_r = L × p_r，A_t = L × p_t

BI 里的预估成本（该仓该期间 cost 合计）：
  E_h = Handling Fee 成本，只取事件 Fulfillment、Transfer、VAS
  E_r = Receiving Fee 成本（不限事件）
  E_t = Return Fee 成本（不限事件）
  O   = 超重箱附加 = Σ 入库成本明细里的 超重箱数 × 超重单价 × -1

校准系数（四舍五入 4 位）：
  k_h = A_h ÷ E_h
  k_r = (A_r − O) ÷ (E_r − O)       超重箱附加是固定价，不参与缩放
  k_t = A_t ÷ E_t
```

入库的分子或分母扣完超重附加后不是负数（即人工成本还不够覆盖超重附加）时，计算报错中止。任一除数为 0（例如该仓该期间三类收入合计为 0）时计算也会报错。

E_r、E_t 不限事件，所以调整成本表里同仓同期、费种为 Receiving Fee / Return Fee 的调整也算进预估；E_h 只取三种事件，费种为 Handling Fee 的调整成本（事件为空）不算进去。

**第 3 步：改成本报价**（`updateServiceQuoteByRate`）

对三个服务分别处理该仓的这些档位：

| 服务 | 被缩放的 index |
|---|---|
| 2003 操作 | `{仓}_x > 0 & x <= 1.1` 到 `{仓}_x > 110.23` 共 10 个计费重档位 |
| 2002 入库 | `{仓}_carton`、`{仓}_pallet`、`{仓}_container_3` 到 `_container_18` |
| 2005 退货 | `{仓}_package`、`{仓}_item` |

- 取覆盖整个期间的有效报价，同一 index 多条时以 `service_quote_id` 最大的为准。
- 该 index 所有有效报价的结束时间改为期间开始前一秒（如 2026-09-30 23:59:59）。
- 新插一条：价格 = 旧价 × 系数，开始 = 期间开始日，结束 = 2099-12-31 23:59:59。
- 计算过程（收入、占比、实际、预估、超重附加、系数）写进记录的 `extra` 字段，状态改为 Awaiting ETL。

不被缩放的：调拨 LTL 的托盘单价（palletizing 等）、体积重除数、超重箱单价。所以有 LTL 调拨的仓，重跑后操作成本不会精确等于分摊到的实际人工。

**第 4 步：重跑成本 ETL**（命令 `shipsage:admin:warehouse-labor-cost:store.by-rerun-etl-pipeline`，`storeByRerunEtlPipeline`）

- 定时：每月 3–7 日，每两小时的第 23 分（洛杉矶时间，cron `23 */2 3-7 * *`）。
- 期间：默认取上个月 1 日；也可手工带 `--action_date=YYYY-MM-01`。
- 前提：`start_date` 等于该日期、状态为 Awaiting ETL 的记录**正好 4 条**，否则报错"Must set all the 4 warehouse labor cost"，等下一次。生产数据里这 4 个仓是 100 SG-MDW1、101 SG-SMF1、109 SG-ABE1、130 SG-ONT5（自营仓）；代码只校验条数，不校验是哪 4 个。
- 重跑范围：期间开始日 0 点到 max(期间结束日, 昨天) 23:59:59。延到昨天，是因为新报价从期间开始一直生效到下次校准，下个月已进 BI 的几天也要换成新价，保证下个月的预估都基于同一份报价。
- 重跑哪些管线：操作 95、96、97，入库 94、100，退货 92、93。每个配置取按 ID 倒序的第 3、第 4 条管线记录（一对 Copy PHP To S3 / Copy S3 To BI），改回 WAITING 并换成上面的时间范围。
- 把 4 条人工记录和这些管线写进关联表，状态改为 Running ETL。
- 如果录入或计算拖到 7 日以后，定时任务不会再触发，要手工执行带 `--action_date` 的命令。

**第 5 步：状态回写**（命令 `shipsage:admin:warehouse-labor-cost:store.by-batch-update-status`，每 5 分钟）

对 Running ETL 和 ETL Failed 的记录检查关联管线：仍有 WAITING 或 RUNNING 就跳过；全部结束且有 FAILED 记 ETL Failed，否则记 Completed。ETL Failed 也会被反复检查，失败的管线手工重跑成功后会变成 Completed。

**状态流转**

```mermaid
stateDiagram-v2
    [*] --> Created: 财务录入
    Created --> Created: 编辑
    Created --> AwaitingETL: 点 Calculate，改写成本报价
    AwaitingETL --> RunningETL: 当月 4 个仓都已计算，定时任务重设管线
    RunningETL --> Completed: 关联管线全部成功
    RunningETL --> ETLFailed: 有管线失败
    ETLFailed --> Completed: 失败管线重跑成功
```

（图中 AwaitingETL、RunningETL、ETLFailed 对应库里的 Awaiting ETL、Running ETL、ETL Failed。表结构注释里写的 "Created, Running, Completed" 已过时。）

**算例**（虚构数字，只演示公式）

某仓 2026-10 录入：直接人工 30,000，临时工 10,000。

| 项目 | 操作 | 入库 | 退货 | 合计 |
|---|---|---|---|---|
| BI 收入 | 40,000 | 9,000 | 1,000 | S = 50,000 |
| 收入占比 | 40,000 ÷ 50,000 = 0.8000 | 0.1800 | 0.0200 | |
| 实际人工成本 | -40,000 × 0.8 = -32,000 | -7,200 | -800 | L = -40,000 |
| BI 预估成本 | -30,000 | -8,000（其中超重附加 O = -500） | -1,000 | |
| 系数 | -32,000 ÷ -30,000 = 1.0667 | (-7,200 + 500) ÷ (-8,000 + 500) = -6,700 ÷ -7,500 = 0.8933 | -800 ÷ -1,000 = 0.8000 | |

改报价：操作档位 `109_x > 0 & x <= 1.1` 旧价 0.2810 → 0.2810 × 1.0667 = 0.2997（报价列 4 位小数），旧价截止 2026-09-30 23:59:59，新价 2026-10-01 起。

重跑后入库成本 ≈ 超重附加 -500 + (-7,500 × 0.8933) = -500 + (-6,700) = -7,200，等于分到的实际人工。

#### 6.4.12 成本重跑命令

```bash
php artisan shipsage:bi:store.by-rerun-cost {type} {start_time} {end_time}
# 例：php artisan shipsage:bi:store.by-rerun-cost storage_cost "2026-10-01 00:00:00" "2026-10-31 23:59:59"
```

| type | 重跑的配置 |
|---|---|
| `storage_cost` | 154、174、99、160、161 |
| `labor_cost` | 92、93、94、95、96、97、100 |
| `4pl_cost` | 145、146、147、148、149 |

做法：每个配置、每种管线名（Copy PHP To S3、Copy S3 To BI）各取一条"按创建时间倒序第 2 条、且不是 RUNNING / WAITING"的管线记录，改为 WAITING 并换成给定的时间范围，在 APP 库事务里一次改完，输出被改的管线 ID。2026-03-17 加入（IT-13776）。

### 6.5 分组维度

`ShipsageSalesFeesRepository::indexByGetGroupOption`，共 16 个。时间类分组在后端按 `America/Los_Angeles` 换算（年除外），时间列由 `date_type` 决定：`action_date` 用 `TA.action_date`，其他（页面默认 Bill Date）用 `TA.fees_time`。

| 维度 | 实现 |
|------|------|
| Customer | `TA.company_id`（再补 company_name） |
| Team | `TA.team_name` |
| Service Type | `TA.fees_event_name` |
| Fee Type | `TA.fees_name` |
| Carrier | `TA.carrier` |
| Warehouse | `TA.warehouse_name` |
| Year | `TO_CHAR(TO_DATE(时间列, 'YYYY'), 'YYYY')`，不换时区 |
| Month | 洛杉矶时间的 `YYYY-MM` |
| Week | 洛杉矶时间的 ISO 周 `IYYY"W"IW` |
| Day | 洛杉矶时间的 `YYYY-MM-DD` |
| Quarter | 洛杉矶时间的 `年 Q季` |
| Customer, Month | 公司 + 月 |
| Team, Month | 团队 + 月 |
| Customer, Quarter | 公司 + 季 |
| Customer, Warehouse, Month | 公司 + 仓库 + 月 |
| Service Type, Fee Type, Warehouse, Week | 事件 + 费种 + 仓库 + `年W周`（`DATE_PART(week)`） |

不传 `group_option` 时按 Customer。

---

## 七、枚举和配置

枚举在 `app/Modules/Application/ShipSage/BI/Enum/`，主要用于页面筛选下拉（`GrossMarginService::indexByGetFilterData` 用反射取常量值）。

### 7.1 费用事件 FeesEventName

```php
const RECEIVING     = 'Receiving';
const RETURN        = 'Return';
const FULFILLMENT   = 'Fulfillment';
const STORAGE       = 'Storage';
const TRANSFER      = 'Transfer';
const VAS           = 'VAS';
const LABEL         = 'Label';
const NOT_SPECIFIED = 'Unspecified';
```

运费、操作费、包材、杂费的收入行，事件名取计费流水类型表 `app_shipsage_balance_fees_type` 的名称（Fulfillment、Transfer、VAS、Return、Asn、Label），所以主表里可能出现枚举外的 `Asn`；调整成本和没有类型的杂费事件名为空。

### 7.2 费种 FeesName

```php
const RETURN_FEE           = 'Return Fee';
const PACKING_MATERIAL_FEE = 'Packing Material Fee';
const SHIPPING_FEE         = 'Shipping Fee';
const STORAGE_FEE          = 'Storage Fee';
const HANDLING_FEE         = 'Handling Fee';
const RECEIVING_FEE        = 'Receiving Fee';
const MISC_FEE             = 'Misc Fee';
```

### 7.3 承运商 Carrier（9 个）

```php
const UPS             = 'UPS';
const USPS            = 'USPS';
const FEDEX           = 'FedEx';
const ONTRAC          = 'OnTrac';
const UNIUNI          = 'UniUni';
const GOFO            = 'GOFO';
const YANWEN          = 'Yanwen';      // 2026-04-07 加入
const AMAZON_SHIPPING = 'Amazon Shipping';
const GLOBAL_POST     = 'GlobalPost';
```

只是筛选下拉的选项；主表的 `carrier` 取面单或流水上的原值。

### 7.4 报价模式 PricingModel

```php
const CN            = 'CN';
const US            = 'US';
const NOT_SPECIFIED = 'Unspecified';
```

主表的 `pricing_model_name` 取自报价模式表 `app_shipsage_quote_mode`，按客户在业务日期有效的报价配置（`app_shipsage_company_quote_vip`）找。报价模式 1 的名称是 "CN V1.0"，而下拉里只有 CN / US，所以按 CN 筛选时不含 CN V1.0 的行。筛 Unspecified 等于筛空值。

### 7.5 团队 TeamName

```php
const CN            = 'CN';
const US            = 'US';
const NOT_SPECIFIED = 'Unspecified';
```

团队表 `app_system_company_team`：1 = US，2 = CN。

### 7.6 VIP 等级 TierName

```php
const SVIP_PLUS             = 'SVIP+';
const VIP                   = 'VIP';
const SVIP                  = 'SVIP';
const IMPORTANT_BEST_SELLER = 'Important(BEST SELLER)';
const IMPORTANT_WHOLESALE   = 'Member(WHOLESALE)';
const NOT_SPECIFIED         = 'Unspecified';
```

主表的 `tier_name` 取自 `app_shipsage_vip_level.level_name`，2026-12-01 库里是：1 S2、2 VIP、3 Important(BEST SELLER)、4 Member(WHOLESALE)、5 S3、6 S1。下拉里的 SVIP+、SVIP 和库里的 S1 / S2 / S3 对不上，按它们筛选可能筛不到数据（主表实际值没有统计，见文首未核实事项）。

### 7.7 报价模式 ID

收入和 4PL 成本只取流水行 `quote_mode_id IN (1, 10, 11)`：

| ID | 名称 |
|----|------|
| 1 | CN V1.0 |
| 10 | CN |
| 11 | US |

另有 2–9 共 8 个历史模式（US V1.0、CN V2.0、CN V1.1、US V2.0、US V2.1、US V1.1、US V1.2、CN V3.0），它们的流水不进 BI。

---

## 八、关键业务概念

### 8.1 符号规则

| 类型 | 符号 | 说明 |
|------|------|------|
| Sales | 正 | 收入 = 流水金额 × -1 |
| Cost | 负 | 成本 = 单价或金额 × -1 |
| Gross Profit | 正 / 负 / 零 | sales + cost |

### 8.2 时间

- 主表的 `fees_time`、`action_date`、`created_at`、`updated_at` 是 timestamptz，ETL 把业务库里的太平洋时间转成 UTC 写入（`fees_time_desc` 记录了各行用的是哪个时间字段，如 `bill_date[PT->UTC]`）。
- 页面按月、周、日、季分组时，后端固定换算成洛杉矶时间；按年分组不换算。明细接口按 UTC 原样返回。
- 页面的开始、结束日期直接拿来和 UTC 的时间列比较（`>= 开始日 00:00:00`、`<= 结束日 23:59:59`），不换算时区。
- "向前推 3 天"只发生在 ETL 抽数时（物流账单对账推 15 天），页面查询不推。
- ETL 抽数起点不早于 2022-12-27。

### 8.3 公司归属

```
顶层父公司
    ├── 子公司（任一合作关系：子账户、OEM、面单 API、Shopify 应用等）
    │   └── 孙公司
    └── 子公司
```

- **归到顶层父公司**：所有收入和成本行都按 `app_system_company_cooperation` 一路往上找父公司，记到最顶层（`GrossMarginRepository::getTopParentCompany`）。找不到公司时记为 1000 "Public Company"。这里用的是全部合作关系，不只是 OEM。
- **OEM 子公司的收入跳过**：七类收入在归属之前先判断，公司是 OEM 子公司（合作模式 OEM）的流水不进 BI，避免和 OEM 合作方自己的流水重复。
- **成本不跳过**：成本行不做这个判断，OEM 子公司的成本归到 OEM 合作方（顶层父公司）。
- 页面"排除 Gaatu"= `company_id != 1`；"排除面单对账公司"= 排除合作模式为面单 API（LABEL_API）的公司。

### 8.4 报价版本

- **客户侧**：每行记录客户在业务日期有效的报价模式、VIP 等级和该费种的费用版本（取自 `app_shipsage_company_quote_vip`，费用版本按 `{费种}_fee_version_id`），只作维度，不参与成本计算。
- **成本侧**：成本报价按 `start_date` / `end_date` 分段，ETL 按业务时间取当时有效的价。人工成本校准和仓租每月截断旧价、插入新价，所以历史价格保留在报价表里，可追溯。

### 8.5 关联单据查询（relation_type）

费用明细页按单号查询时用：

| relation_type | 字段 | 说明 |
|---------------|------|------|
| Shipment ID | `shipment_id` | 出库单 |
| Trx ID | `fulfillment_transaction_id` | 交易号 |
| Tracking Number | `tracking_number` | 运单号（页面默认） |
| Order ID | `fulfillment_order_id` | 订单号 |
| Transfer Order ID | `transfer_order_id` | 调拨单 |
| ASN # | `asn_id` | ASN |
| VAS # | `vas_number` | VAS 单 |
| Inventory Code | `inventory_code` | 库存编码 / 库位类型 |
| Return ID | `return_id` | 退货单 |

---

## 九、流程图

### 9.1 收入进 BI

BI 不接收业务系统推送，所有数据都由 ETL 定时从业务库拉。

```mermaid
flowchart TD
    A[仓库作业完成 出库/入库/退货/仓储日结] --> B[计费模块算费 扣客户余额]
    B --> C[余额流水 app_shipsage_balance_log + 各费用表]
    C --> D{ETL 每天一个窗口 向前多取 3 天}
    D -->|报价模式不是 1/10/11| X[不进 BI]
    D -->|OEM 子公司| X
    D --> E[金额 x -1 归到顶层父公司 补维度]
    E --> F[写入 shipsage_sales_fees 按 fees_id 覆盖]
```

### 9.2 运费成本：预估加对账

```mermaid
flowchart TD
    A[出库面单 / 调拨货件 / 面单 API 面单] --> B[配置 87 预估运费成本 = 原始运费 x -1]
    B --> R[shipsage_sales_fees]
    C[财务在 ADMIN 上传物流账单 类型 BI 成本] --> D[配置 159 每 7 天一个窗口 向前多取 15 天]
    D --> E{是否该运单 180 天内的第一条账单明细}
    E -->|是| F[成本 = 账单金额 - 预估运费 再 x -1]
    E -->|否| G[成本 = 账单金额 x -1]
    F --> H{结果为 0}
    G --> H
    H -->|是| Y[不写]
    H -->|否| R
```

### 9.3 库内人工成本校准

```mermaid
flowchart TD
    A[财务录入每仓当月人工总额 状态 Created] --> B[点 Calculate]
    B --> C[取 BI 里该仓当月 操作/入库/退货 收入 算占比]
    C --> D[人工总额 x 占比 = 三类实际人工成本]
    D --> E[实际 / BI 预估 = 系数 入库先扣超重附加]
    E --> F[旧成本报价截止到期间开始前一秒 新报价 = 旧价 x 系数]
    F --> G[状态 Awaiting ETL]
    G --> H{每月 3-7 日每两小时检查 当月 4 个仓都已计算}
    H -->|否| H
    H -->|是| I[重设管线 92-97 和 100 范围到 期间开始 至 max 期末 昨天]
    I --> J[状态 Running ETL]
    J --> K{每 5 分钟检查管线}
    K -->|有失败| L[ETL Failed]
    K -->|全部成功| M[Completed]
    L -->|失败管线重跑成功| M
```

### 9.4 ETL 管线

```mermaid
flowchart LR
    A[app_common_etl_config] -->|每分钟 按 period 生成窗口| B[app_common_etl_pipeline 一对 WAITING 记录]
    B -->|每分钟 逐条执行| C[Copy PHP To S3 分页调用取数方法]
    C --> D[S3 制表符文件]
    D --> E[Copy S3 To BI 临时表 + 按 fees_id 合并]
    E --> F[FINISHED 或 FAILED]
    G[成本重跑命令 / 人工成本校准] -->|把旧管线改回 WAITING 换时间范围| B
```

---

## 十、维度字段的来源

Redshift 主表没有外键。各维度字段在 ETL 写入时从业务库取好，冗余存在每一行里：

| 主表字段 | 来源 |
|---|---|
| `company_id`、`company_name`、`developer_*`、`manager_*`、`customer_service_*` | `app_system_company`（顶层父公司），人名取 `app_system_user` |
| `team_id`、`team_name` | `app_system_company.team_id` → `app_system_company_team` |
| `pricing_model_*`、`tier_*`、`fee_version_*` | `app_shipsage_company_quote_vip` 在业务日期有效的那条 → `app_shipsage_quote_mode`、`app_shipsage_vip_level`、`app_shipsage_fee_version.display_name` |
| `warehouse_id`、`warehouse_name` | ERP 仓库（`Production.GT_Warehouse`，美国仓）；WMS 来源的数据用 WMS 仓号换成 ERP 仓号 |
| `relation_table`、`relation_id` | 这行数据的源表和主键，如 `app_shipsage_balance_shipping_fees`、`GT_USPSShipping`、`app_wms_asn`、`app_bi_adjustment_cost` |
| `shipment_id`、`tracking_number`、`asn_id` 等 | 源单据上的单号，用于 8.5 的关联查询 |

客户经理变了时，主表里的 `manager_id`、`manager_name` 由附录 A 的回刷命令更新；其他维度只在重跑时更新。

---

## 十一、API 接口

路由：`app/Modules/Application/ShipSage/BI/routes/api.php`（`gross-margins` → `GrossMarginController` → `GrossMarginService`），需要登录。前端调用见 `client/ShipSage/api/bi.js`。前端传驼峰参数，axios 插件统一转成下划线。

### 11.1 毛利接口

```http
GET /api/shipsage/bi/gross-margins?api=index.by-overview
GET /api/shipsage/bi/gross-margins?api=index.by-fees
GET /api/shipsage/bi/gross-margins?api=index.by-get-filter-data
```

#### 11.1.1 概览 index.by-overview

| 参数 | 必填 | 说明 |
|------|------|------|
| `group_option` | 否 | 6.5 的 16 个之一，不传按 Customer |
| `date_type` | 否 | `action_date` 用业务时间；其他值（页面默认 `bill_date`）用 `fees_time` |
| `start_date` / `end_date` | 否 | 日期，按 `>= 开始日 00:00:00`、`<= 结束日 23:59:59` 过滤 |
| `customer_id` | 否 | 公司 ID，单个或数组 |
| `manager_id` | 否 | 客户经理 ID，单个或数组 |
| `fees_event_name` | 否 | 事件，含 Unspecified 时同时匹配空值 |
| `fees_name` | 否 | 费种 |
| `fees_category` | 否 | `sales` / `cost` |
| `team_name`、`service_name`、`carrier`、`pricing_model_name`、`tier_name`、`warehouse_name` | 否 | Unspecified 换成空值匹配 |
| `gaatu_excluded` | 否 | 为真时 `company_id != 1` |
| `label_excluded` | 否 | 为真时排除面单 API 合作模式的公司 |
| `relation_type` + `relation_id` | 否 | 见 8.5 |
| `is_histogram` | 否 | 为真时不追加 Total 行（页面图表用） |

返回：`data.items` 为分组结果，每行有 `group_option`、拆开后的分组列（如 `customer`、`month`）、`total_sales`、七个 `*_sales`、`total_cost`、七个 `*_cost`、`total_gross_profit`、`gross_margin`；按公司分组时另有 `company_id`、`company_name`。非直方图模式最后一行是 `group_option = 'Total'`。`data.headers` 为分组列的表头，`text` 形如 `BI.Gross Margin.Customer`。

#### 11.1.2 费用明细 index.by-fees

参数同概览（不用 `group_option`），另加 `page`、`items_per_page`（默认 50）。按 `fees_id` 倒序返回主表整行，另加 `bill_date_to_date`、`action_date_to_date`，以及从 `detail` 里解出的 `misc_type`、`comments`。分页是 Laravel 的分页对象；请求里不带 `app_id` 时不做计数，总数固定为 100000（前端是否带 `app_id` 未核实）。

#### 11.1.3 筛选项 index.by-get-filter-data

返回 `group_options`（16 个）、`operation_types`（7.1）、`fee_types`（7.2）、`teams`（7.5）、`pricing_models`（7.4）、`tiers`（7.6）、`carriers`（7.3 的 9 个）、`warehouses`（美国且 sg = 1 的仓库名，加 Unspecified）、`managers`（所有公司的客户经理 `{id, name}`，查不到名字的记 Unspecified）、`service_names`（`ERP/ShippingServiceName` 中 `STATUS = 1` 的渠道名）。

### 11.2 返回码

外层结构 `{ "errcode": ..., "errmsg": ..., "data": ... }`。

| errcode | 含义 |
|---------|------|
| 0 | 成功，`errmsg = ok` |
| 99999 | 业务校验失败，`errmsg` 是给用户看的提示 |
| 其他非 0 | 异常，取异常代码，没有时为 50000 |

---

## 十二、数据字典

`public.shipsage_sales_fees`，Redshift，2026-12-01 查 `information_schema.columns`。只有 `fees_id` 不允许为空，各列都没有默认值，值由 ETL 写入。

| # | 字段 | 类型 | 说明 |
|---|------|------|------|
| 1 | `fees_id` | varchar(255) | 唯一键（DISTKEY），见 5.3 |
| 2 | `fees_event_name` | varchar(255) | 事件 |
| 3 | `fees_event_desc` | varchar(255) | 事件说明，如 Fulfillment Shipping - Estimated、Adjustment Cost |
| 4 | `fees_name` | varchar(255) | 费种 |
| 5 | `fees_desc` | varchar(255) | 收入：Auto Billing / Manual Billing；成本：Operation 或 4pl xxx Fee |
| 6 | `fees_category` | varchar(255) | sales / cost |
| 7 | `fees_time` | timestamptz | 记账时间（UTC） |
| 8 | `fees_time_desc` | varchar(255) | 记账时间取自哪个字段，如 `bill_date[PT->UTC]` |
| 9 | `action_date` | timestamptz | 业务时间（UTC） |
| 10 | `company_id` | integer | 顶层父公司 |
| 11 | `company_name` | varchar(255) | |
| 12 | `team_id` | smallint | |
| 13 | `team_name` | varchar(32) | |
| 14 | `pricing_model_id` | smallint | 报价模式 ID |
| 15 | `pricing_model_name` | varchar(128) | |
| 16 | `tier_id` | smallint | VIP 等级 ID |
| 17 | `tier_name` | varchar(64) | |
| 18 | `fee_version_id` | integer | |
| 19 | `fee_version_name` | varchar(128) | |
| 20 | `warehouse_id` | integer | ERP 仓库编号 |
| 21 | `warehouse_name` | varchar(64) | |
| 22 | `service_type` | varchar(64) | 单据类型，如 Fulfillment Order、Transfer Order、Storage Type、Carton |
| 23 | `service_type_desc` | varchar(64) | 单号含义，如 Shipment ID、ASN ID |
| 24 | `service_number` | varchar(128) | 单号 |
| 25 | `service_name` | varchar(128) | 渠道名（运费行） |
| 26 | `carrier` | varchar(64) | 承运商 |
| 27 | `fulfillment_transaction_id` | varchar(1024) | |
| 28 | `fulfillment_order_id` | varchar(1024) | |
| 29 | `transfer_order_id` | varchar(64) | |
| 30 | `shipment_id` | varchar(64) | |
| 31 | `tracking_number` | varchar(255) | |
| 32 | `asn_id` | varchar(64) | |
| 33 | `vas_number` | varchar(64) | |
| 34 | `return_id` | varchar(64) | |
| 35 | `inventory_manage_level` | varchar(64) | 仓储行的管理粒度（SKU / Carton / Pallet / Storage Type xx） |
| 36 | `inventory_code` | varchar(64) | 仓储行的编码 |
| 37 | `relation_table` | varchar(255) | 源表 |
| 38 | `relation_id` | varchar(255) | 源表主键 |
| 39–45 | `storage_sales`、`handling_sales`、`shipping_sales`、`receiving_sales`、`return_sales`、`packing_material_sales`、`misc_sales` | numeric(12,2) | 分费种收入 |
| 46 | `sales` | numeric(12,2) | 总收入 |
| 47–53 | `storage_cost`、`handling_cost`、`shipping_cost`、`receiving_cost`、`return_cost`、`packing_material_cost`、`misc_cost` | numeric(12,2) | 分费种成本（负数） |
| 54 | `cost` | numeric(12,2) | 总成本（负数） |
| 55 | `detail` | varchar(1024) | JSON 字符串：`service_detail`（数量、重量等）+ `fee_detail`（Total、unit_cost / detail） |
| 56 | `gross_profit` | numeric(12,2) | sales + cost |
| 57 | `developer_id` | integer | 公司的开发负责人 |
| 58 | `developer_name` | varchar(255) | |
| 59 | `manager_id` | integer | 客户经理 |
| 60 | `manager_name` | varchar(255) | |
| 61 | `customer_service_id` | integer | 客服 |
| 62 | `customer_service_name` | varchar(255) | |
| 63 | `hidden` | smallint | ETL 写 0 |
| 64 | `disabled` | smallint | ETL 写 0 |
| 65 | `deleted` | smallint | ETL 写 0 |
| 66 | `created_at` | timestamptz | ETL 运行时间（UTC） |
| 67 | `created_by` | integer | ETL 写 1 |
| 68 | `updated_at` | timestamptz | ETL 运行时间（UTC） |
| 69 | `updated_by` | integer | ETL 写 1 |

---

## 十三、性能相关

### 13.1 维度缓存

ETL 基类用静态变量缓存公司维度（团队、VIP 等级、报价模式、费用版本、客户报价配置、仓库、合作关系、公司、用户），一次命令只查一次库：

```php
public static $dimensions = [];

public function getDimensions()
{
    if (! self::$dimensions) {
        self::$dimensions = $this->getCompanyDimensions();
    }

    return self::$dimensions;
}
```

### 13.2 Redshift 表设计

主表在 Redshift，没有 MySQL 式的索引。`fees_id` 是 DISTKEY；排序键是 35 列的复合排序键，前几位依次是 `fees_event_name`、`action_date`、`fees_event_desc`、`fees_name`、`fees_desc`、`fees_category`、`fees_time`、`company_id`（2026-12-01 查 `pg_table_def`）。查询时尽量带事件名和 `action_date` 条件。

### 13.3 ETL 分页

`Copy PHP To S3` 每页取 1000 条，每页之间停 1 秒；取数方法里逐行之间也有 1 毫秒的停顿，避免压垮业务库。

---

## 十四、常见问题

### Q1：Sales 和 Cost 的符号？

Sales 正，Cost 负，Gross Profit = Sales + Cost。

### Q2：为什么某些收入没有进 BI？

1. 流水的报价模式不是 1 / 10 / 11（CN V1.0、CN、US）。
2. 公司是 OEM 子公司（只影响收入）。
3. 数据在 2022-12-27 之前。
4. 属于 POD 费用：POD 流水没有进主表的管线。
5. 管线还没跑到或失败：查 `app_common_etl_pipeline` 对应配置的状态和 `failed_reason`。

### Q3：毛利率为什么显示 -1、0、1？

收入为 0 时：毛利 > 0 显示 1，= 0 显示 0，< 0 显示 -1。

### Q4：操作、入库、退货的成本为什么月初和月中不一样？

月中看到的是用上个月校准后的成本报价算的预估；次月 3–7 日该月人工录完并计算后，会用新系数改报价并重跑，数字会变（见 6.4.11）。

### Q5：某个仓的仓储成本为什么记在 Public Company？

那是按仓调整（配置 99）：空置库容的仓租成本，归公共公司 1000。

### Q6：手工改了成本报价，怎么让历史数据生效？

用 6.4.12 的 `shipsage:bi:store.by-rerun-cost` 按类型和时间范围重跑。

---

## 十五、相关文件导航

| 文件 | 作用 |
|------|------|
| `app/Modules/DB/BI/Repositories/ShipsageSalesFeesRepository.php` | 主表查询：筛选、分组维度、概览、明细 |
| `app/Modules/Application/ShipSage/BI/Services/GrossMarginService.php` | 毛利接口：概览加 Total 行、明细解 detail、筛选项 |
| `app/Modules/Application/ShipSage/BI/Repositories/ETL/GrossMargin/GrossMarginRepository.php` | ETL 基类：维度、父公司、OEM 判断、取流水、取成本报价 |
| `.../ETL/GrossMargin/ShippingRepository.php` | 运费收入、预估运费成本、物流账单对账成本 |
| `.../ETL/GrossMargin/HandlingRepository.php` | 操作费收入、出库 / 调拨 / VAS 操作成本 |
| `.../ETL/GrossMargin/ReceivingRepository.php` | 入库收入、客户 ASN 和 Gaatu 订舱入库成本 |
| `.../ETL/GrossMargin/ReturnRepository.php` | 退货收入、按件和按包裹退货成本 |
| `.../ETL/GrossMargin/StorageRepository.php` | 仓储收入、按体积仓储成本、按仓调整 |
| `.../ETL/GrossMargin/PackingMaterialRepository.php` | 包材收入、包材成本 |
| `.../ETL/GrossMargin/MiscRepository.php` | 杂费收入 |
| `.../ETL/GrossMargin/AdjustmentCostRepository.php` | 调整成本 |
| `.../ETL/PL4/*.php` | 4PL 合作仓成本 |
| `app/Modules/Application/ShipSage/ADMIN/Repositories/WarehouseLaborCostRepository.php` | 人工成本分摊、校准、重跑、状态 |
| `app/Modules/Application/ShipSage/ADMIN/Repositories/WarehouseRentRepository.php` | 仓租单价 |
| `app/Modules/Application/ShipSage/ADMIN/Repositories/AdjustmentCostRepository.php` | 调整成本录入 |
| `app/Modules/Application/ShipSage/BI/Console/Commands/StoreByRerunCostCommand.php` | 成本重跑命令 |
| `app/Modules/Application/ShipSage/BI/Console/Commands/StoreByUpdateShipsageSalesFeesCommand.php` | 回刷主表客户经理（不是 ETL） |
| `app/Modules/Application/Gaatu/BI/Services/DataPipelineService.php` | 管线生成和执行 |
| `app/Console/Kernel.php` | 定时任务：管线、客户经理回刷、人工成本（`scheduleWarehouseLaborCost`）、仓租（`scheduleWarehouseRent`） |

---

## 附录

### A. 命令

```bash
# 管线（每分钟，洛杉矶时间）
php artisan gaatu:bi:pipeline:store.by-create-pipeline-schedule [etl_config_id]
php artisan gaatu:bi:pipeline:store.by-running-pipeline [etl_config_id]

# 成本重跑（手工）
php artisan shipsage:bi:store.by-rerun-cost {storage_cost|labor_cost|4pl_cost} {start_time} {end_time}

# 人工成本：重设管线（每月 3-7 日每两小时）、状态回写（每 5 分钟）
php artisan shipsage:admin:warehouse-labor-cost:store.by-rerun-etl-pipeline [--action_date=YYYY-MM-01]
php artisan shipsage:admin:warehouse-labor-cost:store.by-batch-update-status

# 仓租单价（每月 2 日 0:48）
php artisan shipsage:admin:warehouse-rent:store.by-unit-warehouse-rent [--action_date=YYYY-MM-01]

# 回刷主表的客户经理（每天 17:20 洛杉矶时间）：公司的客户经理变了时，把该公司所有行的 manager_id / manager_name 改掉
php artisan shipsage:bi:shipsage-sales-fees:store.by-update
```

各条 ETL 的取数方法名（`index.by-get-*`）不是命令，是 ETL 配置里的 `source_query`，清单见 5.4。

### B. 数据库连接

| 连接名 | 数据库 | 用途 |
|--------|--------|------|
| `DBConnections::BI`（`bi`） | Redshift `dev` | BI 主表 |
| `DBConnections::APP`（`app`） | MySQL `app.shipsage.com` | 计费流水、成本报价、管线配置、人工成本等 |
| `DBConnections::WMS`（`wms`） | MySQL `wms` | 仓内作业、库存快照 |
| `DBConnections::ERP`（`erp`） | MySQL `Production` | 出库面单、仓库 |

---

*文档结束*
