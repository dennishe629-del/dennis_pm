# ShipSage Billing 模块系统文档

> **核对说明（2026-12-01）**：本文已按代码（app.gaatu.com 2026-11-24 版，HEAD `8168ecd7`）和生产只读库逐条核对并直接改正正文；2026-03 版里的错误已改掉，缺失的账单、余额、计费方式、4PL、4PL Lite、POD 计费已补上。每条的依据（文件路径和行号、SQL 原文和结果）见 `docs/核查记录-20261201/02-计费.md`。
>
> 仍未核实的事项：
> - 4PL 计费的付款方向（ShipSage 付给合作仓）是从审批流程和流水方向推断的，代码里没有直接写明（§13.2）。
> - 各附加费的具体触发条件写在每个服务的 `fee_type` JSON 里，随服务而变，本文只写判断机制，没有逐条列条件（§5.2）。
> - 操作费 US 方式里"超重按磅加收"的细节、入库费 / 退货费 / 包材费的逐项公式只核对到方法入口，没有逐行展开（§5.5、§5.6）。
> - 越库（xdock）费用表还在，但当前每日计费不计算它，是否已停用要问业务（§11.2）。
> - 每日计费里 CN / US 按小时跳过的判断用的是应用时区（`APP_TIMEZONE`，默认 UTC），生产环境的取值在环境变量里，没有读（§11.1）。

---

> **文档版本**: v2.0
> **创建日期**: 2026-03-17
> **最后修订**: 2026-12-01
> **适用对象**: 产品经理、业务分析师、开发人员
> **作者**: dennis.he
> **范围**: ShipSage 计费：报价配置、运费计算、仓内费计算、费用入账与余额、账单、冻结、4PL 计费、4PL Lite、POD 计费

---

## 目录

1. [文档概述](#一文档概述)
2. [系统架构](#二系统架构)
3. [核心业务流程](#三核心业务流程)
4. [数据模型](#四数据模型)
5. [费用类型与计算规则](#五费用类型与计算规则)
6. [报价配置体系](#六报价配置体系)
7. [运费计算流程](#七运费计算流程)
8. [系统枚举与配置](#八系统枚举与配置)
9. [实体关系图（ERD）](#九实体关系图erd)
10. [关键业务规则](#十关键业务规则)
11. [费用入账、余额与账单](#十一费用入账余额与账单)
12. [预付、账期与冻结](#十二预付账期与冻结)
13. [4PL 计费（合作仓）](#十三4pl-计费合作仓)
14. [4PL Lite（客户自营仓免收名单）](#十四4pl-lite客户自营仓免收名单)
15. [POD 计费](#十五pod-计费)
16. [常见问题](#十六常见问题)

下文代码路径省略前缀 `app.gaatu.com/app/Modules/`。

---

## 一、文档概述

### 1.1 文档目的

帮助产品、业务分析和开发理解 ShipSage 计费：

- 报价怎么配（报价模式、VIP 等级、费用版本、服务、带日期的价格、客户价）
- 每种费用怎么算、什么时候算、算完写到哪里
- 余额、账单、冻结怎么运转
- 4PL、4PL Lite、POD 这三条特殊链路和标准链路的区别

### 1.2 术语表

| 术语 | 英文 / 字段 | 说明 |
|------|----------|------|
| 报价模式 | quote mode（`quote_mode_id`） | 现行只用 10（CN）和 11（US）；1–9 是历史模式 |
| VIP 等级 | `vip_level_id` | 报价模式下的客户等级；运费版本名里能看出来，如 S1-CN-VIP、S2-CN-SVIP、US-WHOLESALE |
| 费用类型 | fee type | 运费、仓储费、入库费、操作费、包材费、退货费、杂费 7 类（`app_shipsage_fee_type`）；每日计费另算 POD 费 |
| 费用版本 | fee version | 某个费用类型的一版标准报价。客户为每个费用类型各选一个版本 |
| 计费方式 | fee charge method | 费用版本用哪种算法计费（§6.4） |
| 服务 | service（`service_id`） | 价格挂靠的对象。仓内费：一个版本就是一个服务；运费：一个版本下有多个服务 |
| 费用组 | service group | 一组渠道，客户界面上叫"渠道产品"，如 FedEx Ground |
| 渠道 | service code | 具体的发货方式，如 FEDEX_GROUND_204；客户界面上叫"发货方式" |
| 承运商 | carrier | 渠道上的承运商，如 FedEx、UPS |
| 客户价 | company 表 | 同一个服务下对某个客户的覆盖价，和 VIP 等级无关 |
| 分区表 | zone chart | 发货仓 + 目的邮编区间 → 分区 |
| 附加费 | surcharge（`fee_code`） | 运费的组成部分，不是独立费用类型 |
| 计费重 | billed weight | 实重与体积重取大，再按价表单位向上取整（§5.1） |
| 4PL | 合作仓计费 | 2023 年起的合作仓链路，计费方式 100–108（§13） |
| 4PL Lite | 客户自营仓 | 名单内的"客户 × 仓"不收仓内费、照收运费（§14） |

### 1.3 计费范围

每日计费命令按客户跑 8 项（§11.1），另有 4PL 和 POD 小 B / 小 C 两条独立链路：

| 费用 | 说明 | 计算方式（详见第五节） |
|----------|------|----------|
| 运费 | 含基础运费、附加费、燃油附加费 | 按渠道服务的价表，按计费重和分区查一行；附加费按条件匹配；燃油按承运商费率 |
| 操作费 | 订单出库、调拨 / VAS 的拣货包装 | 三种计费方式：CN 按包裹计费重档位、CN 按包装标准、US 按首件 + 续件 |
| 包材费 | 打包用的箱、袋等 | 包材个数 × 该包材单价 |
| 仓储费 | 在库库存 | 三种计费方式：按库龄、按立方英尺、按储位类型 |
| 入库费 | ASN 收货 | 按柜型、托盘、箱；CN 另有按件 |
| 退货费 | 退货处理 | 按退货来源 × 按包裹 / 按 SKU |
| 杂费 | 换标、拍照、重测、销毁、盘点、序列号扫描、拦截、Amazon Buy Shipping、理赔检查、赔付等 | 各项目各自的单位 |
| POD 费 | 大 B 客户的 POD 订单 | 底衫 + 印刷 + 多面附加 + 运费，按包裹（§15） |
| 4PL 费用 | 合作仓的操作、入库、仓储、退货、杂费 | 独立的 WMS PL4 链路（§13） |

---

## 二、系统架构

### 2.1 计费系统模块划分

计费不是独立系统，是 app.gaatu.com 里的业务模块：

```
ShipSage 计费
├── 报价配置（APP 库，app_shipsage_*）
│   ├── 报价模式 / VIP 等级 / 客户报价版本（company_quote_vip）
│   ├── 费用版本、计费方式、费用类型
│   ├── 服务、费用组、渠道配置（service_config / _company / _template）
│   └── 价格：运费价表、附加费、服务报价项（service_quote），各有客户覆盖表
│
├── 运费计算：Business/BIZ/Repositories/ShippingRepository.php
│   ├── 比价出价 storeByGetShipSageShippingRate
│   ├── 单个渠道算价 storeByGetShippingFees
│   ├── 分区 getZone、计费重 getBilledWeightByService
│   └── 附加费 getFeesByService / getAdditionalShippingFees / filterAdditionalShippingFees、燃油 getFuelSurchargeRate
│
├── 每日计费：Application/ShipSage/OMS/Repositories/Fees/
│   ├── Shipping / Handling / PackingMaterial / Storage / Receiving / Return / Misc / Pod FeesRepository
│   └── FeesRepository（公共：取版本、取价、写明细、写流水、改余额、4PL Lite 剔除）
│
├── 余额与账单：OMS/Services/BalanceService.php、BalanceQueueService.php
│   ├── 余额 app_shipsage_balance、流水 app_shipsage_balance_log、各费用明细表
│   ├── 账单 app_shipsage_balance_financial_statement_log
│   └── 冻结 Foundation/Core/Traits/CompanyAwareTrait::checkCompanyCanFreeze
│
├── 4PL 计费：Application/ShipSage/WMS/Repositories/PL4/、表 app_wms_4pl_billing_*
└── POD 小 B / Shopify 商家扣款：Application/ShipSage/POD/Repositories/PodBillingRepository.php、B2C/BillingRepository.php
```

### 2.2 数据流向

```
报价配置（客户报价版本 → 各费用类型的费用版本 → 服务 → 价格；客户价覆盖）
    ↓
业务发生（出面单、发货、入库完成、库存快照、退货处理、杂项作业）
    ↓
每日计费命令按客户逐费用类型计算（滚动取最近几天的业务，防重表去重）
    ↓
费用明细表（app_shipsage_balance_*_fees）+ 余额流水（app_shipsage_balance_log）
    ↓
余额 app_shipsage_balance.balance 实时扣减
    ↓
按客户账单周期出账单（app_shipsage_balance_financial_statement_log）
```

### 2.3 数据库

三个库在同一个 MySQL 实例上，可跨库关联：

| 库 | 代码里的连接 | 计费相关的表 |
|--------|------|----------------|
| `app.shipsage.com` | APP | 报价配置（`app_shipsage_fee_version`、`app_shipsage_service*`、`app_shipsage_*fee_rate*`、`app_shipsage_zone_chart*`、`app_shipsage_area_surcharge*`、`app_shipsage_company_quote_vip` 等）；余额、流水、各费用明细、账单（`app_shipsage_balance*`）；物流商账单（`app_shipsage_logistics_invoice*`）；4PL 计费（`app_wms_4pl_billing_*`）；付款条款（`app_system_company_payment`） |
| `Production` | ERP | 面单 `GT_USPSShipping`（含打单时的预估运费 `shipping_fee_shipsage_estimated`）；防重复计费表 `GT_Charge`；渠道 `GT_Shipping_Service_Names`；仓库 `GT_Warehouse` |
| `wms` | WMS | 入库单和入库费 `app_wms_asn`、`app_wms_asn_fee`；防重复计费表 `charge_log` |

---

## 三、核心业务流程

### 3.1 报价配置流程

ADMIN 没有新建服务、新建费用版本、维护标准价的页面，标准报价全部改库（导入流程见 `quote-import/00_报价导入流程说明.md`）。页面上能做的是：客户报价（选版本、上传客户价）、分区和偏远邮编导入。

```mermaid
flowchart TD
    A[改库: 新建服务和材积系数] --> B[改库: 费用组 / 组仓库 / 渠道配置 service_config 和可选清单 template]
    B --> C[导入标准运费价表和附加费]
    C --> D[分区和偏远邮编: 改库导入或 ADMIN 页面导入]
    D --> E[改库: 费用版本登记到 报价模式 × VIP 等级]
    E --> F[ADMIN 设置客户报价: 选报价模式和 VIP 等级, 各费用类型选版本]
    F --> G[ADMIN 设置客户报价: 上传客户价或调整渠道]
```

### 3.2 运费计算流程

```mermaid
flowchart TD
    A[订单 SD 报价 / 打单] --> B[取客户当前报价版本里的运费版本]
    B --> C{客户在该版本下有生效的渠道配置?}
    C -->|有| D[整套用客户配置 service_config_company]
    C -->|没有| E[用标准配置 service_config]
    D --> F[按费用组 × 仓过滤]
    E --> F
    F --> G[逐个渠道: 按渠道的分区类型查分区]
    G --> H[按服务的材积系数算计费重]
    H --> I[查基础运费: 标准价, 客户价按格覆盖]
    I --> J[匹配附加费: 标准价, 客户价按编码覆盖]
    J --> K[燃油附加费]
    K --> L[比价选最便宜, 写入面单预估运费]
    L --> M[每日计费按预估运费入账, 物流商账单对账后补收]
```

### 3.3 每日计费流程

```mermaid
flowchart TD
    A[每天 3:03 / 16:03 / 21:03 洛杉矶时间] --> B[逐个客户: 跳过已关闭 / 免收名单 / 无报价模式 / POD 刷卡商家 / POD 平台和供应商]
    B --> C[加余额锁]
    C --> D[入库 → 包材 → 退货 → 杂费 → 操作 → 仓储 → 运费 → 运费对账 → POD]
    D --> E[每项: 写费用明细 + 防重记录 + 一条余额流水, 扣余额]
    E --> F[解锁, 生成每日活动汇总]
    F --> G[投入冻结检查队列]
    G --> H[每天 6:53 按账单周期出账单]
```

---

## 四、数据模型

### 4.1 核心表概览

表都在 `app.shipsage.com`。行数见附录（注明查询日期）。

| 实体 | 表名 | 说明 |
|------|------|------|
| 报价模式 | `app_shipsage_quote_mode` | 1–11，现行 10（CN）、11（US） |
| 费用类型 | `app_shipsage_fee_type` | 7 类 |
| 计费方式 | `app_shipsage_fee_charge_method` | 1–12 标准链路，100–108 4PL 链路（无 107） |
| 费用版本 | `app_shipsage_fee_version` | 每个费用类型的一版标准报价 |
| 版本可选范围 | `app_shipsage_quote_vip_fee_version` | 报价模式 × VIP 等级 × 费用类型 → 可选的费用版本 |
| 客户报价版本 | `app_shipsage_company_quote_vip` | 客户在某段时间用的报价模式、VIP 等级和 7 个费用版本 |
| 服务 | `app_shipsage_service` | 价格挂靠对象 |
| 费用组 | `app_shipsage_service_group` | 一组渠道 |
| 费用组 × 仓 | `app_shipsage_service_group_warehouse` | 某仓能用哪些费用组，带日期 |
| 标准渠道配置 | `app_shipsage_service_config` | 运费版本下"渠道 → 服务"的标准配置，计费用这张 |
| 可选渠道清单 | `app_shipsage_service_config_template` | 设置客户报价时可选的渠道全集，比标准配置多 |
| 客户渠道配置 | `app_shipsage_service_config_company` | 某客户在某运费版本下的整套渠道配置，带日期 |
| 服务报价项 | `app_shipsage_service_quote` | 仓内费单价、材积系数等，按 `index` 取 |
| 客户服务报价项 | `app_shipsage_service_quote_company` | 按 `index` 覆盖标准报价项 |
| 运费价表 | `app_shipsage_shipping_fee_rate` | 服务 × 重量 × 分区 → 运费 |
| 客户运费价表 | `app_shipsage_shipping_fee_rate_company` | 按格覆盖 |
| 附加费 | `app_shipsage_fee_rate` | 服务 × 附加费编码 → 金额和触发条件 |
| 客户附加费 | `app_shipsage_fee_rate_company` | 按编码覆盖金额 |
| 附加费编码说明 | `app_shipsage_fee_code_condition_desc` | 编码 + 条件的中英文说明 |
| 燃油费率 | `app_shipsage_fuel_surcharge_rate` | 按承运商、按周 |
| 分区表 | `app_shipsage_zone_chart` | 仓 × 分区类型 × 邮编区间 → 分区 |
| 分区类型 | `app_shipsage_zone_chart_type` | 16 种 |
| 偏远邮编 | `app_shipsage_area_surcharge_zip` | 偏远类型 × 邮编 → 偏远附加费编码 |
| 偏远类型 | `app_shipsage_area_surcharge_type` | 9 种 |
| 渠道 → 偏远类型 | `app_shipsage_area_surcharge_type_service_code` | 渠道用哪个偏远类型，带日期 |

余额、账单、4PL、4PL Lite、POD 的表见第十一至十五节。

### 4.2 费用版本表 (app_shipsage_fee_version)

**用途**：某个费用类型的一版标准报价。VIP 等级体现在运费版本的名字里。

| 字段名 | 类型 | 可空 | 说明 |
|--------|------|------|------|
| fee_version_id | int unsigned | NOT NULL | 主键，自增 |
| fee_version_name | varchar(255) | NOT NULL | 版本名称，如 `Shipping Fee-S1-2025010601-CN-VIP` |
| display_name | varchar(128) | NOT NULL | 显示名称 |
| fee_charge_method_id | int | NOT NULL | 计费方式 ID（§6.4） |
| service_id | int | NOT NULL | 仓内费版本：对应的唯一服务；运费版本：0，服务在渠道配置里 |
| display_notice | text | NULL | 显示说明 |
| hidden / disabled / deleted | tinyint unsigned | NOT NULL | 隐藏 / 停用 / 软删除 |
| deleted_at、created_at、created_by、updated_at、updated_by | | | 管理字段 |

**索引**：PRIMARY(fee_version_id)、idx_fee_charge_method_id、idx_service_id、idx_deleted、idx_created_at、idx_updated_at

### 4.3 服务表 (app_shipsage_service)

**用途**：价格挂靠的对象。运费服务名为"{费用组}-{版本名}"，如 3349 = `SG Ground-Shipping Fee-S1-2025010601-CN-VIP`；仓内费服务名 = 版本名。

| 字段名 | 类型 | 可空 | 说明 |
|--------|------|------|------|
| service_id | int unsigned | NOT NULL | 主键，自增 |
| service_name | varchar(255) | NOT NULL | 服务名称 |
| service_code | varchar(255) | NOT NULL | 服务编码，不是渠道。运费服务里是费用组简称，如 `SG Ground`；部分旧仓内费服务是数字，如 `1` |
| comments | mediumtext | NULL | 备注 |
| hidden / disabled / deleted | tinyint unsigned | NOT NULL | |
| 管理字段 | | | |

**索引**：PRIMARY(service_id)、idx_service_name、idx_service_code

### 4.4 费用组表 (app_shipsage_service_group)

**用途**：一组渠道。客户界面上叫"渠道产品"。

| 字段名 | 类型 | 可空 | 说明 |
|--------|------|------|------|
| service_group_id | int unsigned | NOT NULL | 主键，自增 |
| group_name | varchar(255) | NOT NULL | 组名称，如 `SG Parcel-WarehosueBase`（库里原样拼写） |
| display_name | varchar(255) | NOT NULL | 显示名称，如 `DHL Expedited` |
| description | varchar(255) | NOT NULL | 描述 |
| sort | int | NOT NULL | 排序 |
| hidden / disabled / deleted | tinyint unsigned | NOT NULL | |
| 管理字段 | | | |

### 4.5 标准渠道配置表 (app_shipsage_service_config)

**用途**：运费版本下"渠道 → 服务"的标准配置。客户没有自己的渠道配置时，运费计算用这张表（`ShippingRepository::getServiceConfigByWarehouseId`）。

| 字段名 | 类型 | 可空 | 说明 |
|--------|------|------|------|
| service_config_id | int unsigned | NOT NULL | 主键 |
| service_code | varchar(255) | NOT NULL | 渠道 |
| service_group_id | int | NOT NULL | 费用组 |
| package_type_id | int | NOT NULL | 渠道的包裹类型 ID，计算时按它匹配渠道 |
| fee_version_id | int | NOT NULL | 运费版本 |
| service_id | int | NOT NULL | 服务 |
| shipping_fee_code | varchar(255) | NOT NULL | 基础运费在结果里的编码 |
| shipping_fee_weight_rate | decimal(14,4) | NOT NULL | 计费重换算系数：0.0625 表示价表按磅，1 表示按盎司 |
| ship_config | json | NULL | 发货限制配置 |
| hidden / disabled / deleted | tinyint unsigned | NOT NULL | |
| 管理字段 | | | |

没有 start_date / end_date。

### 4.6 可选渠道清单表 (app_shipsage_service_config_template)

**用途**：设置客户报价时，某个运费版本下每个费用组可选的渠道全集（比标准配置多，例：版本 62 标准配置 40 行 / 9 个费用组，清单 52 行 / 14 个费用组，2026-12-01）。客户在页面上增加或更换渠道时，从这里取渠道和 `ship_config`（`BIZ/Repositories/PricingRepository::storeByAddServiceConfig`）。

| 字段名 | 类型 | 可空 | 说明 |
|--------|------|------|------|
| template_id | int unsigned | NOT NULL | 主键 |
| service_code | varchar(255) | NOT NULL | 渠道 |
| service_group_id | int | NOT NULL | 费用组 |
| package_type_id | int | NOT NULL | 包裹类型 |
| fee_version_id | int | NOT NULL | 运费版本 |
| service_id | int | NOT NULL | 服务 |
| ship_config | json | NULL | 发货限制配置 |
| hidden / disabled / deleted | tinyint unsigned | NOT NULL | |
| 管理字段 | | | |

没有 start_date / end_date，也没有 shipping_fee_code / shipping_fee_weight_rate。

**索引**：PRIMARY(template_id)、idx_service_id、idx_service_code、idx_package_type_id、idx_fee_version_id

### 4.7 客户渠道配置表 (app_shipsage_service_config_company)

**用途**：某客户在某运费版本下的整套渠道配置。只要有一行生效，就**整张替换**标准配置（不是逐行合并）。客户第一次改渠道时，系统先把标准配置整套复制给客户再改（`PricingRepository::copyServiceConfigCompanyFromCommon`）。

| 字段名 | 类型 | 可空 | 说明 |
|--------|------|------|------|
| service_config_company_id | int unsigned | NOT NULL | 主键 |
| company_id | int | NOT NULL | 客户 |
| service_code | varchar(255) | NOT NULL | 渠道 |
| service_group_id | int | NOT NULL | 费用组 |
| package_type_id | int | NOT NULL | 包裹类型 |
| fee_version_id | int | NOT NULL | 运费版本 |
| service_id | int | NOT NULL | 服务 |
| shipping_fee_code | varchar(255) | NOT NULL | 基础运费编码 |
| shipping_fee_weight_rate | decimal(14,4) | NOT NULL | 计费重换算系数 |
| ship_config | json | NULL | 发货限制配置 |
| start_date / end_date | datetime | NULL | 生效期，长期有效存 2099-12-31 23:59:59 |
| hidden / disabled / deleted | tinyint unsigned | NOT NULL | |
| 管理字段 | | | |

**索引**：PRIMARY、idx_company_fee_version_service_group(company_id, fee_version_id, service_group_id)、idx_service_id、idx_service_group_id、idx_service_code、idx_package_type_id、idx_fee_version_id、idx_start_date、idx_end_date

### 4.8 运费价表 (app_shipsage_shipping_fee_rate)

**用途**：标准运费：服务 × 重量 × 分区 → 运费。

| 字段名 | 类型 | 可空 | 说明 |
|--------|------|------|------|
| rate_id | int unsigned | NOT NULL | 主键 |
| service_id | int | NOT NULL | 服务 |
| weight | int unsigned | NOT NULL | 计费重（整数），单位见 `unit` |
| unit | varchar(10) | NOT NULL | `lb` 或 `oz`，查价时按渠道配置的换算系数带上 |
| zone | int unsigned | NOT NULL | 分区。取值随分区表，不限于 2–8（库里最小 1、最大 309，2026-12-01） |
| fee | decimal(10,2) | NOT NULL | 运费 |
| start_date / end_date | datetime | NULL | 生效期 |
| hidden / disabled / deleted | tinyint unsigned | NOT NULL | |
| 管理字段 | | | |

**索引**：PRIMARY(rate_id)、zone、idx_service_id、idx_start_date、idx_end_date、idx_weight、idx_deleted、idx_service_id_weight_zone(service_id, weight, zone)

### 4.9 客户运费价表 (app_shipsage_shipping_fee_rate_company)

**用途**：客户运费价，按"服务 × 重量 × 分区 × 单位"这一格覆盖标准价。

字段同 4.8，主键为 `rate_company_id`，多一列 `company_id`。

**索引**：PRIMARY(rate_company_id)、idx_company_id、idx_service_id、idx_start_date、idx_end_date、idx_zone、idx_weight、idx_deleted、idx_service_id_weight_zone(service_id, weight, zone)

另有 `app_shipsage_shipping_fee_rate_company_version`（客户运费价的版本记录）。

### 4.10 附加费表 (app_shipsage_fee_rate)

**用途**：标准附加费，挂在服务上。

| 字段名 | 类型 | 可空 | 说明 |
|--------|------|------|------|
| rate_id | int unsigned | NOT NULL | 主键 |
| service_id | int | NOT NULL | 服务 |
| fee_group | varchar(500) | NULL | 费用分组，如 `Additional Handling Charge` |
| fee_code | varchar(255) | NULL | 附加费编码，多数带后缀，如 `AHW-2`、`LLC-3T4` |
| fee_code_carrier | varchar(128) | NOT NULL | 承运商编码（去掉后缀），如 `AHW`、`LLC`；计算结果按它输出 |
| fee_type | mediumtext | NULL | 触发条件 JSON；为空表示无条件收 |
| commercial / residential | tinyint(1) | NULL | 是否适用于商业 / 住宅地址 |
| additional | tinyint | NOT NULL | 1 = 附加费；0 = 基础运费项 |
| rate_shopping | tinyint unsigned | NOT NULL | 是否参与比价；比价和对账只取 1 的行 |
| fee | decimal(10,2) | NULL | 金额 |
| start_date / end_date | datetime | NULL | 生效期 |
| hidden / disabled / deleted | tinyint unsigned | NOT NULL | |
| 管理字段 | | | |

**索引**：PRIMARY(rate_id)、fee_code、idx_service_id、idx_fee_code_carrier、idx_start_date、idx_end_date

### 4.11 客户附加费表 (app_shipsage_fee_rate_company)

**用途**：按 `fee_code` 覆盖标准附加费金额。标准表里没有的编码，客户表里配了也不生效。

字段：rate_company_id、company_id、service_id、fee_group、fee_code、fee、start_date、end_date、hidden、disabled、deleted、管理字段。没有 fee_code_carrier、fee_type、commercial、residential、additional、rate_shopping。

### 4.12 附加费编码说明表 (app_shipsage_fee_code_condition_desc)

**用途**：附加费编码和条件的中英文说明，客户报价页按"编码 + 条件"匹配显示。不参与算价。

| 字段名 | 类型 | 可空 | 说明 |
|--------|------|------|------|
| condition_desc_id | int unsigned | NOT NULL | 主键 |
| fee_group / fee_group_cn | varchar(500) | NOT NULL | 费用分组（英 / 中） |
| fee_code | varchar(255) | NOT NULL | 附加费编码 |
| fee_code_carrier | varchar(128) | NOT NULL | 承运商编码 |
| fee_type | mediumtext | NULL | 条件 |
| condition_desc_cn / condition_desc_en | varchar(128) | NOT NULL | 条件说明（中 / 英） |
| hidden / disabled / deleted | tinyint unsigned | NOT NULL | |
| 管理字段 | | | |

**索引**：PRIMARY(condition_desc_id)、fee_code、idx_fee_code_carrier

### 4.13 分区表 (app_shipsage_zone_chart)

| 字段名 | 类型 | 可空 | 说明 |
|--------|------|------|------|
| zone_chart_id | int unsigned | NOT NULL | 主键 |
| zip_range_start / zip_range_end | varchar(32) | NOT NULL | 邮编区间（按分区类型的邮编位数） |
| warehouse_id | int unsigned | NOT NULL | 发货仓（ERP 仓库 ID） |
| zone_chart_type_id | tinyint(1) | NULL | 分区类型，默认 1；导入漏了会挂到类型 1 下 |
| zone | int unsigned | NOT NULL | 分区 |
| start_date / end_date | datetime | NULL | 生效期 |
| hidden / disabled / deleted | tinyint unsigned | NOT NULL | |
| 管理字段 | | | |

**索引**：PRIMARY、warehouse_id、zip_range_start、zip_range_end、idx_start_end_date(start_date, end_date)、idx_end_date、idx_warehouse_type_zip_range_end(warehouse_id, zone_chart_type_id, zip_range_end)

### 4.14 偏远邮编表 (app_shipsage_area_surcharge_zip)

| 字段名 | 类型 | 可空 | 说明 |
|--------|------|------|------|
| zip_id | int unsigned | NOT NULL | 主键 |
| type_id | int | NOT NULL | 偏远类型，对应 `app_shipsage_area_surcharge_type`（§8.2），不是承运商 |
| zip_code | varchar(25) | NOT NULL | 邮编（单个，不是区间） |
| fee_code_commercial / fee_code_residential | varchar(25) | NOT NULL | 商业 / 住宅地址命中时用的附加费编码 |
| start_date / end_date | datetime | NULL | 生效期 |
| hidden / disabled / deleted | tinyint unsigned | NOT NULL | |
| 管理字段 | | | |

**索引**：PRIMARY、zip_code、idx_carrier(type_id)、fee_code_commercial、fee_code_residential、idx_start_end_date、idx_end_date

### 4.15 服务报价项表 (app_shipsage_service_quote / _company)

| 字段名 | 类型 | 说明 |
|--------|------|------|
| service_quote_id（客户表为 service_quote_vip_id） | int unsigned | 主键 |
| company_id | int unsigned | 仅客户表 |
| service_id | int unsigned | 服务 |
| name | varchar(255) | 报价项名称 |
| index | varchar(255) | 报价项的键，计费代码按它取价，如 `each_carton`、`101_days120`、`Dimension Weight Divisor` |
| quote | decimal(14,4) | 单价 |
| unit | varchar(255) | 单位 |
| start_date / end_date | datetime | 生效期 |

客户表只能覆盖标准表里已有的 `index`，不能新增（`FeesRepository::getCurrentQuotes`、`ShippingRepository::getServiceQuoteByServiceIds`）。

### 4.16 客户报价版本表 (app_shipsage_company_quote_vip)

| 字段名 | 类型 | 说明 |
|--------|------|------|
| quote_vip_id | int unsigned | 主键 |
| company_id | int | 客户 |
| quote_mode_id | int | 报价模式 |
| vip_level_id | int | VIP 等级 |
| name | varchar(255) | 版本名（通常是生效时间） |
| fee_version | json | 7 个费用版本，键为 `shipping_fee_version_id`、`storage_fee_version_id`、`handling_fee_version_id`、`receiving_fee_version_id`、`return_fee_version_id`、`packing_material_fee_version_id`、`misc_fee_version_id` |
| referral | decimal(14,4) | 面单对账公司用的系数（§11.4） |
| start_date / end_date | datetime | 生效期 |

计费时按业务日期取生效的一行，再按费用类型取版本（`FeesRepository::getFeesServiceId`）。

---

## 五、费用类型与计算规则

### 5.1 运费

**入口**：`BIZ/Repositories/ShippingRepository::storeByGetShipSageShippingRate`（比价）→ 每个渠道 `storeByGetShippingFees`。

**步骤**：

1. **取渠道配置**：客户当前运费版本下，有生效的客户渠道配置就整套用客户的，否则用标准配置 `service_config`；仓在"费用组 × 仓"表里有记录时，只保留这些费用组（`getServiceConfigByWarehouseId`）。
2. **分区**：分区类型取自渠道（`Production.GT_Shipping_Service_Names.zone_chart_type_id`）；按分区类型的邮编位数截取目的邮编，查"仓 + 分区类型 + 邮编落在区间内 + 业务日期在生效期内"的一行（`getZone`）。查不到就不出价。
3. **计费重**（`getBilledWeightByService`，内部单位是盎司）：
   - 体积重 = 长 × 宽 × 高 ÷ 材积系数 × 16。材积系数是该服务的报价项 `Dimension Weight Divisor`（客户可覆盖）。配了 `Dimension Weight Divisor: Standard Volume` 的服务，体积达到这个值用 `>= Standard Volume` 的系数，否则用 `< Standard Volume` 的系数。
   - 计费重 = max(实重, 体积重)。配了 `USPS Priority Minimum volume` 的服务，体积不超过该值时只用实重。
   - 写死的最低计费重，只对费用组 2、6、7、9、15、16、25、26、27、33 生效：最长边 > 96 in 或 长 + 2 × (宽 + 高) > 130 in 或体积 > 17280 立方英寸（16、33 不看体积这一条）时，不足 90 lb 按 90 lb；除费用组 16 外，运费版本 ID > 60 且业务日期在 2024-01-06 之后，最长边 48–96 in、次长边 > 30 in、长 + 2 × (宽 + 高) > 105 in 或体积 > 10368 立方英寸时，不足 40 lb 按 40 lb。
4. **取整**：计费重 × 渠道配置的 `shipping_fee_weight_rate` 后向上取整（0.0625 换成磅，1 保持盎司），对应价表的 `unit`（`storeByGetShippingFees`）。
5. **基础运费**：按"服务 + 单位 + 重量 + 分区 + 业务日期"精确查一行标准价；客户价表有同一格就覆盖。都没有就不出价（`getBaseShippingFee`）。
6. **附加费**：见 5.2。
7. **燃油附加费**：见 5.3。
8. **合计**为 0 也不出价。

**例**：渠道系数 0.0625（按磅），实重 30 oz，体积 1,000 立方英寸，材积系数 166：体积重 = 1000 ÷ 166 × 16 = 96.4 oz，计费重 96.4 oz × 0.0625 = 6.02 → 向上取整 7 lb，按 7 lb + 分区查价。

### 5.2 附加费

**匹配**（`getFeesByService`）：取该服务 `rate_shopping = 1`、并按地址取 `commercial = 1` 或 `residential = 1` 的附加费行；`fee_type` 为空或 `additional = 0` 直接计入，否则按 `fee_type` JSON 条件判断（对象内各条件同时满足，数组满足任一）。条件里的重量单位是盎司。偏远附加费先按渠道查偏远类型（`app_shipsage_area_surcharge_type_service_code`），再按"偏远类型 + 邮编"查出命中的编码（`getFeeCodeByAreaSurchargeZip`）。

**取金额**（`getAdditionalShippingFees`）：标准附加费（`additional = 1`、业务日期生效），客户附加费按 `fee_code` 覆盖金额；结果按 `fee_code_carrier` 输出。

**互斥**（`filterAdditionalShippingFees`，按承运商编码判断）：

| 组 | 承运商编码 | 规则 |
|---|---|---|
| 操作 / 大包裹 | AHW、AHL、AHS、AHG、AHV、AHC、LLC、LLR、LPS、LPR、LVS、LVR、LWS、LWR | 只收最大一项；有 AHW 时不收 AHL/AHS/AHG/AHV/AHC；有 AHL/AHS/AHG/AHV 时不收 AHC；有这一组任一项时不收 NLL |
| 超限 | OML、OVR、OVX | 只收最大一项 |
| 旺季 | SLP、SAH | 只收最大一项；SAH 只在有操作附加费时收，SLP 只在有大包裹附加费时收 |
| 偏远住宅 | CAR、LDR、RDR、HIR、AKR | 只收最大一项 |
| 偏远商业 | CAC、LDC、RDC、HIC、AKC | 只收最大一项 |

常见附加费（承运商编码，条件以各服务的 `fee_type` 为准）：

| 附加费 | 承运商编码 | 说明 |
|------------|----------|------|
| 燃油附加费 | FSC | 不在附加费表里算，见 5.3 |
| 偏远地区 | RDC / RDR | 商业 / 住宅，按偏远邮编命中 |
| 超偏远地区 | LDC / LDR | 同上 |
| 住宅附加费 | RES | 住宅地址 |
| 操作附加费 | AHW / AHL / AHG / AHC 等 | 重量、长度、围长、包装等条件 |
| 大包裹附加费 | LLC / LLR 等 | 商业 / 住宅 |
| 超限 | OML / OVR / OVX | 超过承运商上限 |
| 非标准长度 | NLL | 有操作附加费时不收 |
| 签名 | DCS / CSG / ADS | 需要签名服务 |
| 申报价值 | EVS | `EVS-G3` 按申报价值超过 300 的部分每 100 加收 |

### 5.3 燃油附加费

- 金额 = round(除 EVS、NPW、ASW、SCC、BPI、EPI、IRW、ISW、DHS、FSC 外的各项合计 × 燃油费率, 2)（`storeByGetShippingFees`）。
- 费率：`app_shipsage_fuel_surcharge_rate` 中该承运商 `action_date <= 业务日期` 的最新一行（按 rate_id 倒序）；默认用 `ground_surcharge`，UPS 次日达 / 两日达类渠道用 `domestic_air_surcharge`（`getFuelSurchargeRate`、`pickFuelSurchargeRateBySide`）。
- 不收燃油：没有承运商、运费版本 24–29、费用组 1、3、8、10、11、13、20、21、23、24、28、31、32、34、35、渠道 M4（`isFuelSurchargeExempt`）。
- 费率来源：命令 `app:shipping-fee:store.by-fuel-surcharge-rate` 每周六 00:09 跑一次，FedEx 每周日 00:09，OnTrac 每天 00:19（洛杉矶时间，`app/Console/Kernel.php`）。

### 5.4 仓储费

三种计费方式（`OMS/Repositories/Fees/StorageFeesRepository.php`），每天随每日计费计算，按天写明细：

| 计费方式 | 方法 | 计算 |
|---|---|---|
| 4 按库龄 | `storeByCalcStorageFeesV22WithInventoryAge` | 日费 = Σ 长 × 宽 × 高(cm) ÷ 1,000,000 × 该库龄段数量 × 该段单价。报价项键 = `{仓库ID}_{库龄段}`，单价是每 CBM 每天 |
| 3 按立方英尺 | `storeByCalcStorageFeesV22WithCubicFeet` | 日费 = 月单价 ÷ 30 × 在库立方英尺。报价项键 = 仓库 ID |
| 5 按储位类型 | `storeByCalcStorageFeesV22WithStorageType` | 日费 = 月单价 ÷ 30 × 占用储位数。报价项键 = `{仓库ID}_{储位类型}` |

库龄段：0–15、16–30、31–45、46–60、61–90、91–120、121–180、181–270、271–365、365 天以上。代码里没有免租期；"前 30 天免费"是把 0–15、16–30 两段单价配成 0 实现的。某仓没配价格时这几天不收。

**例**（按库龄）：某 SKU 单件 0.06 CBM，当天 31–45 天段 100 件，单价 0.42：日费 = 0.06 × 100 × 0.42 = 2.52。

### 5.5 操作费

三种计费方式（`OMS/Repositories/Fees/HandlingFeesRepository.php`），按面单提交时间（`submit_time`）逐包裹算，调拨和 VAS 在单据完成时算：

| 计费方式 | 方法 | 构成 |
|---|---|---|
| 11 CN 按包装标准（现行 CN） | `storeByCalcHandlingFeesV22WithCNPackingStandard` | 包裹按计费重档位取价；超出起算种类数的 SKU 种类附加（`shipment_additional_sku_*`）；电池附加；不用 ShipSage 面单的包裹收 dropship 附加；SFP 附加。调拨按箱规计 |
| 8 CN 旧版 | `storeByCalcHandlingFeesV22WithCN` | 订单同 11；调拨按件计 |
| 7 US | `storeByCalcHandlingFeesV22WithUS` | 首件 + 续件（`getFirstAndAdditionalPickMoneyForUS`）+ dropship 附加 + SFP 附加 |

原文列的"贴标、质检、拍照、换包装"不属于操作费：换标、拍照、重测等在杂费里（5.6）。

### 5.6 入库、包材、退货、杂费

| 费用 | 计费方式 | 什么时候算 | 怎么算 |
|---|---|---|---|
| 入库费 | 6（按柜 / 托 / 箱）、12（按件） | ASN 完成：WMS 在完成时算出入库费写 `wms.app_wms_asn_fee`，每日计费取完成的 ASN 入账（`FeesRepository::getAsns`、`ReceivingFeesRepository`） | 报价项按柜型、`each_pallet`、`each_pallet_cbm`、`each_carton`，加 SKU 种类、超重箱等附加 |
| 包材费 | 2 | 打包、复核、调拨 / VAS 用到包材 | 包材个数 × 单价；报价项键 = 包材名称 |
| 退货费 | 9 | 退货单处理完成 | 买家退货、第三方退货、FBA 退货 × 按包裹 / 按 SKU，共 6 个报价项 |
| 杂费 | 10 | 各项目各自的业务动作 | 依次算序列号扫描、理赔检查、面单类杂费（自带箱、捆绑、Amazon Buy Shipping）、ASN / 调拨 / VAS 单据上的杂项、拦截、退货销毁、赔付（`MiscFeesRepository::storeByCalcMiscFees`）。报价项如 `relabel_surcharge`、`take_photo_surcharge`、`remeasure_surcharge`、`destroy_sku_surcharge`、`cycle_count_surcharge`、`serial_number_scanning`、`min_interception_price`、`amazon_buy_shipping_surcharge` |

---

## 六、报价配置体系

### 6.1 报价结构

```
报价模式（CN / US）× VIP 等级
  └─ 每个费用类型可选的费用版本（app_shipsage_quote_vip_fee_version）
       └─ 客户报价版本（app_shipsage_company_quote_vip）：为 7 个费用类型各选一个版本，带生效期
            ├─ 仓内费版本：1 个版本 = 1 个服务；价格是服务报价项（service_quote，按 index）
            └─ 运费版本：1 个版本 = 一组"渠道 → 服务"配置（service_config）
                 └─ 服务：基础运费（shipping_fee_rate）、附加费（fee_rate）、材积系数（service_quote）
客户价：同一个服务下对某个客户的覆盖价（*_company 表），和 VIP 等级无关
```

- S1 / S2 / S3、VIP / SVIP、WHOLESALE / BEST SELLER 等是**标准费用版本名字里**的等级。
- 每个渠道对应一个服务，但同一费用组里的多个渠道共用一个服务。
- 价格都带生效期。标准价变化有两种做法：新建版本和服务再切换客户；或在同一服务下按日期新增一段价格、截止旧段。

### 6.2 费用版本示例

运费版本都用计费方式 1（2026-12-01 查询）。

**CN**：

| fee_version_id | 版本名称 | VIP 等级 |
|----------------|----------|------|
| 62 | Shipping Fee-S1-2025010601-CN-VIP | S1 |
| 63 | Shipping Fee-S2-2025010601-CN-SVIP | S2 |
| 64 | Shipping Fee-S3-2025010601-CN-SVIP-Plus | S3 |
| 65 | Shipping Fee-OE-2025010601-CN-SVIP-Plus | OE |
| 66 | Shipping Fee-S1-2025010602-CN-VIP | S1 |
| 67 | Shipping Fee-S2-2025010602-CN-SVIP | S2 |

**US**：

| fee_version_id | 版本名称 | 等级 |
|----------------|----------|------|
| 87 | Shipping Fee-20250226-US-WHOLESALE | WHOLESALE |
| 88 | Shipping Fee-20250226-US-BEST SELLER | BEST SELLER |
| 89 | Shipping Fee-20250226-US-VIP | VIP |
| 90 | Shipping Fee-20250226-US-Ultra price | Ultra price |

原文"S1 标准价格 / 小件折扣 / 批发价 / 畅销价"等说明在库里没有依据，已删去。

### 6.3 费用组配置示例

运费版本 62 下 FedEx Ground 费用组（service_group_id 2）的 13 个渠道共用一个服务 3349（2026-12-01 查询）：

```
费用版本 62（Shipping Fee-S1-2025010601-CN-VIP）
└── 费用组 2 FedEx Ground
    ├── 渠道 FEDEX_GROUND_204、GROUND_HOME_DELIVERY_204
    ├── 渠道 FEDEX_GROUND_206、GROUND_HOME_DELIVERY_206
    ├── 渠道 FEDEX_GROUND_208、GROUND_HOME_DELIVERY_208
    ├── 渠道 FEDEX_SMALL_212、FEDEX_BIG_212、FEDEX_212_03、FEDEX_212_04
    ├── 渠道 FEDEX_213、FEDEX_219、C
    └── 全部 → 服务 3349（SG Ground-Shipping Fee-S1-2025010601-CN-VIP）
```

版本 63、64、65 下同一费用组分别对应服务 3350、3351、3352（服务名 `SG Ground-Shipping Fee-S2-…`、`-S3-…`、`-OE-…`）。

### 6.4 计费方式

`app_shipsage_fee_charge_method.method` 是代码里的接口名，每日计费按客户所选版本的计费方式调用对应的计算方法（`OMS/Services/QuoteMode/QuoteModeV10Service::commonDistribute`）。代码里没有对应的枚举类。

| ID | 名称 | 方法（method） | 费用类型 |
|---|---|---|---|
| 1 | Shipping Fee-CN | store.by-calc-shipping-fees-by-estimated | 运费（CN、US 都用） |
| 2 | Packing Material Fee | store.by-calc-packing-material-fees-v2_2 | 包材费 |
| 3 | Storage Fee-Cubic Feet | store.by-calc-storage-fees-v2_2-with-cubic-feet | 仓储费 |
| 4 | Storage Fee-Inventory Age | store.by-calc-storage-fees-v2_2-with-inventory-age | 仓储费 |
| 5 | Storage Fee-Bin/Pallet/Shelf | store.by-calc-storage-fees-v2_2-with-storage-type | 仓储费 |
| 6 | Receiving Fee | store.by-calc-receiving-fees-v2_2 | 入库费 |
| 7 | Handling Fee-US | store.by-calc-handling-fees-v2_2-with-us | 操作费 |
| 8 | Handling Fee-CN | store.by-calc-handling-fees-v2_2-with-cn | 操作费（旧） |
| 9 | Return Fee | store.by-calc-return-fees-v2_2 | 退货费 |
| 10 | Misc Fee | store.by-calc-misc-fees | 杂费 |
| 11 | Handling Fee-CN-Packing-Standard | store.by-calc-handling-fees-v2_2-with-cn-packing-standard | 操作费 |
| 12 | Receiving Fee By Piece | store.by-calc-receiving-fees-with-piece | 入库费 |
| 100–108（无 107） | 4PL 计费方式 | store.by-calc-*-fee-v1 / v2 / booking | 4PL 链路，见 §13 |

### 6.5 维护入口

| 要做的事 | 入口 |
|---|---|
| 新建服务、费用版本、标准价、附加费、材积系数、费用组、渠道配置 | 无页面，改库（`quote-import/00_报价导入流程说明.md`） |
| 分区表导入 | ADMIN 计费 › 分区：上传后自动截止同类型同仓的旧数据，生效时间不能早于当前，已有未生效数据时不能再导（`ADMIN/Services/Billing/ZoneChartService::storeByUpload`） |
| 偏远邮编导入 | ADMIN 计费 › 偏远地址邮编：同样自动截止旧数据（`DeliveryAreaSurchargeZipService::storeByUpload`） |
| 客户报价（选版本、客户价、渠道） | ADMIN 设置客户报价（`ADMIN/Services/PricingService.php`）：上传客户运费 / 附加费 / 报价项，增删渠道；OE 端也有设置客户报价 |

---

## 七、运费计算流程

### 7.1 计算步骤

```mermaid
sequenceDiagram
    participant SD as SD报价 / 打单
    participant Cfg as 渠道配置
    participant Zone as 分区
    participant Rate as 价表
    participant Calc as 计算

    SD->>Cfg: 1. 客户当前运费版本 + 仓 + 业务日期
    Cfg-->>SD: 渠道配置（客户的整套或标准的）+ 各服务报价项
    SD->>Zone: 2. 仓 + 渠道的分区类型 + 目的邮编
    Zone-->>SD: 分区
    SD->>Calc: 3. 计费重（材积系数、最低计费重、向上取整）
    Calc-->>SD: 计费重和单位
    SD->>Rate: 4. 基础运费（服务 + 单位 + 重量 + 分区，客户价覆盖）
    Rate-->>SD: 基础运费
    SD->>Rate: 5. 附加费（按条件匹配，客户价覆盖，互斥取大）
    Rate-->>SD: 附加费
    SD->>Calc: 6. 燃油附加费、合计
    Calc-->>SD: 各渠道报价，比价选定
```

所有查询用的都是**业务日期**（`action_date`，打单时为当前时间，对账时为发货日期），不是查询时的 NOW()。

### 7.2 分区查询逻辑

```sql
-- 等价写法（ShipsageZoneChartRepository::filter）
SELECT zone
FROM `app.shipsage.com`.app_shipsage_zone_chart
WHERE warehouse_id = {warehouse_id}
  AND zone_chart_type_id = {渠道的 zone_chart_type_id}
  AND zip_range_start <= {按分区类型位数截取的邮编}
  AND zip_range_end >= {同上}
  AND start_date <= {业务日期}
  AND end_date >= {业务日期}
ORDER BY zip_range_end
LIMIT 1;
```

注意：分区查询**不过滤 `deleted`**。`ShipsageZoneChartRepository` 没有设置 `hasDeletedColumn`（`BaseRepository` 默认 false），而价表、附加费、报价项、偏远邮编等 Repository 都设了 true。要让一批分区失效，要改 `end_date`，只把 `deleted` 置 1 不起作用。

### 7.3 运费查询逻辑

```sql
-- 标准价（ShipsageShippingFeeRateRepository::filter）
SELECT fee
FROM `app.shipsage.com`.app_shipsage_shipping_fee_rate
WHERE service_id = {service_id}
  AND unit = {lb 或 oz}
  AND weight = {取整后的计费重}
  AND zone = {zone}
  AND start_date <= {业务日期}
  AND end_date >= {业务日期}
  AND deleted = 0;

-- 客户价：有结果就覆盖上面的标准价
SELECT fee
FROM `app.shipsage.com`.app_shipsage_shipping_fee_rate_company
WHERE company_id = {company_id}
  AND service_id = {service_id}
  AND unit = {lb 或 oz}
  AND weight = {取整后的计费重}
  AND zone = {zone}
  AND start_date <= {业务日期}
  AND end_date >= {业务日期}
  AND deleted = 0;
```

### 7.4 附加费查询逻辑

```sql
-- 匹配阶段：取参与比价、适用地址类型的行，再按 fee_type 条件判断
SELECT fee_code, fee_code_carrier, fee_group, fee_type, additional, fee
FROM `app.shipsage.com`.app_shipsage_fee_rate
WHERE service_id = {service_id}
  AND rate_shopping = 1
  AND residential = 1          -- 商业地址改为 commercial = 1
  AND start_date <= {业务日期}
  AND end_date >= {业务日期}
  AND deleted = 0;

-- 取金额阶段：additional = 1 的标准金额，客户表按 fee_code 覆盖
SELECT fee_code, fee
FROM `app.shipsage.com`.app_shipsage_fee_rate_company
WHERE company_id = {company_id}
  AND service_id = {service_id}
  AND start_date <= {业务日期}
  AND end_date >= {业务日期}
  AND deleted = 0;
```

---

## 八、系统枚举与配置

以下是配置表数据，会随新渠道上线增加，用时到库里查。下表为 2026-12-01 生产只读库查询结果。

### 8.1 分区类型 (app_shipsage_zone_chart_type)

| zone_chart_type_id | 类型名称 | 目的国 | 邮编位数 |
|--------------------|----------|------------|----------|
| 1 | UPS & Amazon Shipping | US | 5 |
| 2 | USPS & UPS M4 | US | 5 |
| 3 | FEDEX | US | 5 |
| 4 | UPS Next Day Air | US | 5 |
| 5 | UPS 2nd Day Air | US | 5 |
| 6 | GlobalPost Internationl | CA | 1 |
| 7 | DHL | US | 5 |
| 8 | OnTrac | US | 5 |
| 9 | GOFO | US | 5 |
| 10 | UniUni | US | 5 |
| 11 | GOFO Ground | US | 5 |
| 12 | Fimile | US | 5 |
| 13 | Yanwen | US | 5 |
| 14 | Yanwen Air | US | 5 |
| 15 | SpeedX | US | 5 |
| 16 | OnTrac Ground | US | 5 |

渠道用哪个分区类型，看 `Production.GT_Shipping_Service_Names.zone_chart_type_id`。

### 8.2 偏远类型 (app_shipsage_area_surcharge_type)

偏远邮编表的 `type_id` 对应这张表，不是承运商编号。渠道用哪个偏远类型看 `app_shipsage_area_surcharge_type_service_code`。

| type_id | 名称 |
|---------|--------|
| 1 | Amazon Shipping |
| 2 | FedEx |
| 3 | OnTrac |
| 4 | UPS |
| 5 | FedEx Ground Economy |
| 6 | GOFO Ground |
| 7 | GOFO Parcel |
| 8 | SpeedX |
| 9 | OnTrac Ground |

### 8.3 附加费编码

- `fee_code` 是报价里的编码，多数带后缀表示分区段或版本，如 `AHW-2`、`AHW-3T4`、`LLC-5M`、`LLC72-2`、`NLL-3S2`、`RDC-1`。
- `fee_code_carrier` 是去掉后缀的承运商编码，计算结果和互斥规则都按它。
- 2026-12-01：说明表里有 840 个 `fee_code`、143 个承运商编码、44 个费用分组。没有 `OS` 这个编码；LLC、LLR、AHG 在 `fee_code` 里只有带后缀的形式，承运商编码是不带后缀的。

| 附加费 | 承运商编码（商业 / 住宅） | fee_code 示例 |
|------------|--------------|--------------|
| Delivery Area Surcharge | RDC / RDR | RDC、RDC-1、RDR-2 |
| Delivery Area Surcharge - Extended | LDC / LDR | LDC、LDC-1、LDR-2 |
| Large Package Surcharge | LLC / LLR | LLC-2、LLR-3T4、LLC72-2 |
| Additional Handling（重量） | AHW | AHW、AHW-2、AHW-5M |
| Additional Handling（长度） | AHL | AHL、AHL-2、AHL47-2 |
| Non-Standard Extra Length | NLL | NLL、NLL-3S2 |

---

## 九、实体关系图 (ERD)

```mermaid
erDiagram
    COMPANY_QUOTE_VIP }o--|| QUOTE_MODE : "报价模式"
    COMPANY_QUOTE_VIP }o--o{ FEE_VERSION : "7 个费用版本(json)"
    QUOTE_VIP_FEE_VERSION }o--|| FEE_VERSION : "可选版本"
    FEE_VERSION }o--|| FEE_CHARGE_METHOD : "计费方式"
    FEE_VERSION ||--o{ SERVICE_CONFIG : "运费版本的渠道配置"
    FEE_VERSION ||--o{ SERVICE_CONFIG_TEMPLATE : "可选渠道"
    FEE_VERSION ||--o{ SERVICE_CONFIG_COMPANY : "客户渠道配置"
    SERVICE ||--o{ SERVICE_CONFIG : "配置"
    SERVICE_GROUP ||--o{ SERVICE_CONFIG : "分组"
    SERVICE_GROUP ||--o{ SERVICE_GROUP_WAREHOUSE : "可用仓"

    SERVICE ||--o{ SHIPPING_FEE_RATE : "基础运费"
    SERVICE ||--o{ SHIPPING_FEE_RATE_COMPANY : "客户运费"
    SERVICE ||--o{ FEE_RATE : "附加费"
    SERVICE ||--o{ FEE_RATE_COMPANY : "客户附加费"
    SERVICE ||--o{ SERVICE_QUOTE : "报价项"
    SERVICE ||--o{ SERVICE_QUOTE_COMPANY : "客户报价项"

    ZONE_CHART_TYPE ||--o{ ZONE_CHART : "类型"
    AREA_SURCHARGE_TYPE ||--o{ AREA_SURCHARGE_ZIP : "类型"
    AREA_SURCHARGE_TYPE ||--o{ AREA_SURCHARGE_TYPE_SERVICE_CODE : "渠道"

    COMPANY_QUOTE_VIP {
        int quote_vip_id PK
        int company_id
        int quote_mode_id
        int vip_level_id
        json fee_version
        datetime start_date
        datetime end_date
    }

    FEE_VERSION {
        int fee_version_id PK
        varchar fee_version_name
        int fee_charge_method_id FK
        int service_id
    }

    SERVICE {
        int service_id PK
        varchar service_name
        varchar service_code
    }

    SERVICE_GROUP {
        int service_group_id PK
        varchar group_name
        varchar display_name
    }

    SERVICE_CONFIG {
        int service_config_id PK
        varchar service_code
        int service_group_id FK
        int package_type_id
        int fee_version_id FK
        int service_id FK
        decimal shipping_fee_weight_rate
    }

    SERVICE_CONFIG_TEMPLATE {
        int template_id PK
        varchar service_code
        int service_group_id FK
        int fee_version_id FK
        int service_id FK
        json ship_config
    }

    SERVICE_CONFIG_COMPANY {
        int service_config_company_id PK
        int company_id
        varchar service_code
        int fee_version_id FK
        int service_id FK
        datetime start_date
        datetime end_date
    }

    SHIPPING_FEE_RATE {
        int rate_id PK
        int service_id FK
        int weight
        varchar unit
        int zone
        decimal fee
    }

    SHIPPING_FEE_RATE_COMPANY {
        int rate_company_id PK
        int company_id
        int service_id FK
        int weight
        varchar unit
        int zone
        decimal fee
    }

    FEE_RATE {
        int rate_id PK
        int service_id FK
        varchar fee_code
        varchar fee_code_carrier
        mediumtext fee_type
        decimal fee
    }

    FEE_RATE_COMPANY {
        int rate_company_id PK
        int company_id
        int service_id FK
        varchar fee_code
        decimal fee
    }

    SERVICE_QUOTE {
        int service_quote_id PK
        int service_id FK
        varchar index
        decimal quote
    }

    SERVICE_QUOTE_COMPANY {
        int service_quote_vip_id PK
        int company_id
        int service_id FK
        varchar index
        decimal quote
    }

    ZONE_CHART {
        int zone_chart_id PK
        varchar zip_range_start
        varchar zip_range_end
        int warehouse_id
        int zone_chart_type_id FK
        int zone
    }

    ZONE_CHART_TYPE {
        int zone_chart_type_id PK
        varchar zone_chart_type
        tinyint zip_length
    }

    AREA_SURCHARGE_ZIP {
        int zip_id PK
        int type_id FK
        varchar zip_code
        varchar fee_code_commercial
        varchar fee_code_residential
    }
```

`app_shipsage_fee_code_condition_desc` 只用于报价页显示说明，和价表没有外键关系，图中不画。

---

## 十、关键业务规则

### 10.1 数据隔离

- 客户价、客户渠道配置、客户报价版本、余额、费用明细都带 `company_id`，查询要自己带公司条件。
- 计费按"自己 + OEM 子公司"取数；OEM 母公司按自己的报价重算一份子公司的运费（`ShippingFeesRepository::calcEstimatedShippingFeeWithFulfillment` 中 `checkIsOemParentCompany`）。
- 仓库是业务维度，不是隔离键；没有"公司 + 仓库 + 服务三维隔离"这回事。

### 10.2 时间有效性

- 带生效期的表：价表（运费、附加费、服务报价项及其客户表）、客户渠道配置、客户报价版本、分区、偏远邮编、费用组 × 仓、渠道 → 偏远类型。
- 不带生效期的表：费用版本、服务、费用组、标准渠道配置 `service_config`、可选渠道清单 `template`。
- 查询按业务日期判断 `start_date <= 业务日期 <= end_date`。
- 长期有效存 `2099-12-31 23:59:59`（客户渠道配置里 30,622 行是这个值，2026-12-01）。
- 历史价格靠 `end_date` 截止保留，不是靠软删除；`deleted = 1` 的行在查价时被排除（价表 Repository 的 `hasDeletedColumn = true`）。分区表例外，查询不排除 `deleted = 1` 的行（§7.2）。

### 10.3 取价优先级

只有两级：

```
1. 客户价（*_company 表，同一个服务下）
   - 运费：同一格（服务、单位、重量、分区）有客户价就覆盖
   - 附加费：同一 fee_code 有客户价就覆盖金额；标准表没有的编码不生效
   - 报价项：同一 index 有客户价就覆盖；标准表没有的 index 不生效
2. 标准价
都没有：不出价（运费返回错误码 999；仓内费这一项不收）
```

渠道配置另算：客户在该运费版本下有任一生效的渠道配置，就整套用客户的，否则整套用标准的。

### 10.4 分区查询

- 按"仓 + 渠道的分区类型 + 邮编 + 业务日期"查询。
- 邮编按分区类型的 `zip_length` 截取后做区间匹配。
- 查不到分区，这个渠道不出价。

### 10.5 计费重

```
1. 体积重 = 长 × 宽 × 高 ÷ 材积系数 × 16（盎司）；材积系数按服务配置，可按体积分档
2. 计费重 = max(实重, 体积重)；USPS Priority 类服务体积不超过阈值时只用实重
3. 写死的最低计费重：固定费用组的大件不足 90 lb 按 90 lb；新版本的超尺寸件不足 40 lb 按 40 lb
4. 乘以渠道的换算系数后向上取整（磅或盎司），用这个值查价表
```

---

## 十一、费用入账、余额与账单

### 11.1 每日计费

- **命令**：`shipsage:balance:store.by-calc-fees`（`OMS/Console/Commands/Balance/StoreByCalcFeesCommand.php`），cron `3 3,16,21 * * *`，洛杉矶时间。
- **跳过的客户**：已关闭；在"全部不收费"配置名单里；没有报价模式；合作模式为 Shopify 应用或 PrintSage B2C 的 POD 刷卡商家；POD 平台公司和供应商。报价模式 10（CN）在 `date('H') < 15` 时跳过，11（US）在 `date('H') > 15` 时跳过（按应用时区的小时，应用时区未核实）。另有按费用类型的免收名单。
- **顺序**：加余额锁（Redis `shipsage_balance_lock`）→ 入库 → 包材 → 退货 → 杂费 → 操作 → 仓储 → 运费 → 运费对账 → POD → 解锁 → 每日活动汇总 → 投入冻结检查队列 `shipsage:company:freeze-queue`。
- **分发**：`QuoteModeV{报价模式}Service`；V10 / V11 按客户所选版本的计费方式取 `method`，调到对应的 `{X}FeesRepository`（`commonDistribute`）；POD 费直接调 `PodFeesRepository`。
- **取数窗口**：默认取"2 天前 至 明天"的业务（`FeesRepository::initGlobalParams`），靠防重表避免重复计费，所以一笔业务会在发生后的几次运行里被计到。
- **防重**：`Production.GT_Charge`（多数费用）或 `wms.charge_log`，按业务单据 ID 记一条。

### 11.2 明细、流水与余额

| 表 | 内容 |
|---|---|
| `app_shipsage_balance` | 每个客户一行，`balance`（当前余额）、`statement_forward_balance`、`overdue_start_date` |
| `app_shipsage_balance_log` | 余额流水：`balance_type`（Shipping / Handling / Packing / Return / Receiving / Storage / Misc / Pod Fees，见 `DB/APP/Enum/BalanceType.php`）、`action_type`（Subtract、Add 等）、`amount`、`balance_before`、`balance_after`、`bill_date`、`financial_statement_log_id` |
| `app_shipsage_balance_shipping_fees` 等 | 各费用明细：`_shipping_fees`、`_handling_fees`、`_packing_fees`、`_storage_fees`、`_receiving_fees`、`_return_fees`、`_misc_fees`、`_pod_fees`，每行带 `balance_log_id` |
| `app_shipsage_balance_daily_activity` | 每日活动汇总 |
| `app_shipsage_balance_xdock_*` | 越库费表，当前每日计费不再计算，只在账单汇总里读取（是否停用未核实） |
| `*_TF_2022`、`*_TF_2023` | 历史归档表 |

写入流程（`FeesRepository`）：

1. `initBalanceLog` 先插一条金额为 0 的流水。
2. 每页明细写入费用明细表（带 `balance_log_id`），同时写防重表（`saveFeesAndCharge`）。
3. 累加本次金额。
4. `storeBalanceLog`：`balance = balance + 本次金额`（费用为负数），回写流水的金额和前后余额。

费用在计算当时就从余额扣掉，没有"月底结算"这一步。

**开放 API 买面单**：通过开放 API（`Version/V202206/Repositories/LabelRepository`）出面单时写余额队列 `app_shipsage_balance_queue`，命令 `balance:store.by-push-balance-queue` 每分钟派发，出面单实时扣、作废实时退（`OMS/Services/BalanceQueueService::chargeLabel`）。

### 11.3 运费入账

- **预估入账**：计费方式 1（`store.by-calc-shipping-fees-by-estimated`）取面单上打单时的预估运费 `GT_USPSShipping.shipping_fee_shipsage_estimated` 入账，按面单提交时间取数，流水类型 OUTBOUND（`ShippingFeesRepository::calcEstimatedShippingFeeWithFulfillment`）。OEM 母公司按自己的报价重算。POD 平台底衫的包裹不在这里收，算进 POD 费。
- **运费流水类型**（`DB/APP/Enum/ShippingFeeType.php`）：OUTBOUND、ISS、RS、RTS、ZONE、SCC、RADJ、ADC、ADJ、IRW、ISW。代码写入的只有 OUTBOUND（预估）和 ADJ（对账补收、人工上传调整）。
- **ADJ 不是报价表里的附加费**，是物流商账单对账或人工调整产生的流水类型，所以滞后。

### 11.4 物流商账单对账（只补不退）

- 每日计费里的"运费对账"一步：`ShippingFeesRepository::reconcile`，数据源是物流商账单明细 `app_shipsage_logistics_invoice_detail`（`getInvoiceDetails`）。
- 面单对账客户走 `reconcileOnlyLabel`：物流商账单费用 × 客户报价版本上的 `referral` 系数。
- 其他客户走 `reconcileExceptLabel`：用账单上的重量、尺寸、分区按报价重算，记 `app_shipsage_shipping_fee_adjust`；重算结果比已收的多才补收，少了不退。
- 每天 16:03 另有 `shipsage:balance:store.by-reconcile-invoice` 生成已对账 / 未对账运费 Excel，写 `app_shipsage_balance_reconcile_invoice`。

### 11.5 账单

- **命令**：`shipsage:balance:store.by-calc-financial-statement`，每天 06:53（洛杉矶时间），依次排期、出账单（`OMS/Services/BalanceService.php`）。
- **周期**：按客户付款条款的 `statement_period`（Monthly、BiWeekly、Weekly、Daily），排期写 `app_shipsage_balance_invoice_schedule`。
- **账单**：汇总周期内各费用类型（运费带燃油费率展示），写 `app_shipsage_balance_financial_statement_log`（账单号、增减金额、期初期末余额、到期日 = 结束日 + `net_term`），回写流水的 `financial_statement_log_id`，发邮件。OEM 母公司的账单隐藏。
- 子账号合并账单命令 `store.by-calc-statement-with-sub-company` 只能手动执行。
- 账单付款状态（`StatementPaid`）：0 UNPAID、1 PAID、2 PARTIALLY_PAID、3 PROCESSING。

### 11.6 其他

- 自动扣款：`shipsage:payment:store.by-company-auto-debit`，cron `13 4,6,8,10,12,17,19,22 * * *`。
- 已关闭客户申请退余额：`app_oms_balance_apply`，走审批（`BalanceApplyService`）。
- 线下人民币到账申请开票：`app_oms_invoice_apply`（`InvoiceApplyService`）。

---

## 十二、预付、账期与冻结

### 12.1 付款条款

表 `app_system_company_payment`：`payment_term`（0 无条款、1 预付 PAY_AS_GO、2 账期 PAY_PERIODIC_BILLING，`PaymentTerm` 枚举）、`statement_period`、`net_term`、`minimum_balance`、`minimum_replenish_balance`、`auto_debit`、`allowance`（信用额度）、`allowance_expiration_date`、`statement_emails`。

### 12.2 冻结规则

入口 `OMS/Services/CompanyService::storeByFreezeCompany`，判断在 `Foundation/Core/Traits/CompanyAwareTrait::checkCompanyCanFreeze`：

- 不冻结：在冻结白名单（`app_system_company_freeze_whitelist`）；子账号的子公司；TheWayO 的 OEM 子公司；状态不是 READY；无付款条款；已开自动扣款。
- 账期客户：有未付或部分付、且已过到期日的账单时冻结（`checkCompanyPaymentStatementsFullyPaid`）。
- 预付客户：余额 + 信用额度 − 预估待扣 < 0 时冻结。预估待扣 = 近 7 天已出面单但还没扣费的预估运费 + 调拨 + 退货面单运费 + VAS（`BIZ/Repositories/FeeRepository::storeByCheckEstimatedBalanceInsufficient`、`getEstimatedFees`）。信用额度过期按 0 算。
- OEM 母公司或子账号主账号冻结时，子公司一起冻结。
- `minimum_balance` 只用于余额提醒邮件，不用于冻结。

---

## 十三、4PL 计费（合作仓）

### 13.1 是什么

2023 年起的合作仓链路，在 WMS 的 PL4 模块里，和客户侧的每日计费是两套。计费方式 100–108（没有 107），对应费用版本 1000–1008。BI 里的"PL4"指它。**和 4PL Lite 无关。**

### 13.2 数据和对象

| 表（APP 库） | 内容 |
|---|---|
| `app_wms_4pl_billing_fee_version` | 每个 4PL 仓一行，`fee_version` JSON 存各费用类型的版本，带生效期 |
| `app_wms_4pl_billing_warehouse_quote` | 仓库报价，按"公司 + 仓 + 服务"覆盖标准报价里 `index` 相同的项 |
| `app_wms_4pl_billing_handling_fee` / `_storage_fee` / `_receiving_fee` / `_return_fee` / `_misc_fee` | 费用明细，`source_company_id` 是实际发货的客户 |
| `app_wms_4pl_billing_balance` / `_balance_log` | 余额和流水 |
| `app_wms_4pl_billing_charge` | 防重 |
| `app_wms_4pl_billing_invoice` / `_payment_order` | 月度发票和付款单 |

- 计费对象：4PL 仓所属公司（`GT_Warehouse.company_id`，`WMS/Services/WarehouseService::indexByBillingFeeVersion`）。
- 付款方向：发票审批顺序为 ShipSage 审批 → 仓库服务商审批 → 未付；付款单记为余额减少、费用入账记为增加。由此推断是 ShipSage 向合作仓支付，**代码里没有直接写明，未与业务确认**。

### 13.3 怎么算

- **命令**：`wms:4pl:billing:store.by-billing-fee` 每天 03:17；`wms:4pl:billing:store.by-billing-invoice` 每月 1 日 06:46（洛杉矶时间）。
- 只算 `pl4 = 1`、启用的仓；跳过配置里的免收公司（`WMS/Console/Commands/PL4/StoreByBillingFeeCommand.php`）。
- 费用类型：操作、入库、FBA 退货、仓储、Gaatu 入库、杂费。
- 取价：报价模式固定 CN；按仓的费用版本取计费方式，标准报价取 `app_shipsage_service_quote`，再用仓库报价覆盖同 `index` 的项（`WMS/Repositories/PL4/FeesRepository::initQuotes`、`updateCurrentQuotes`）。仓库报价里 `index` 对不上标准报价的行不生效。

| 计费方式 | 费用版本 → 服务 | 方法 |
|---|---|---|
| 100 Storage by Bin/Pallet/Shelf | 1000 → 3000 | store.by-calc-storage-fee-v1 |
| 101 Return | 1001 → 3001 | store.by-calc-return-fee-v1 |
| 102 Receiving | 1002 → 3002 | store.by-calc-receiving-fee-v2 |
| 103 Handling（LTL 不收拣货，调拨按箱） | 1003 → 3003、1006 → 3006 | store.by-calc-handling-fee-v1 |
| 104 Handling | 1004 → 3004 | store.by-calc-handling-fee-v2 |
| 105 Storage By Age | 1005 → 3000 | store.by-calc-storage-fee-v2 |
| 106 Receiving - Gaatu | 1007 → 3002 | store.by-calc-receiving-fee-booking |
| 108 Misc Special Service | 1008 → 3005 | store.by-calc-misc-fee-v1 |

---

## 十四、4PL Lite（客户自营仓免收名单）

### 14.1 是什么

客户自己运营仓库，ShipSage 提供系统和尾程承运商账户。系统里目前只有一张"客户 × 仓"名单，名单内的客户在该仓不收仓内费、照收运费。没有维护页面：ADMIN 客户列表的"设置仓库"弹窗只读显示名单（`BIZ/Repositories/CompanyRepository.php`、前端 `admin/company/list/dialog/v-dialog-warehouse.vue`），增删靠改库。目前没有软件服务费。

### 14.2 数据

表 `app_shipsage_company_self_operated_warehouse`（IT-16553，migration `DB/APP/database/migrations/2026/10/2026_10_08_66_APP2026100866.php`）：`self_operated_warehouse_id`、`company_id`、`warehouse_id`（ERP 仓库 ID）、`comments` 和管理字段。**没有生效期**；名单和客户可用仓库的分配相互独立，只有删掉这一行才恢复计费。

2026-12-01 名单 6 行：3027 → 135（SG-SJC2）、3032 → 135、2716 → 132（SG-SMF2）/ 133（SG-CHS1）/ 134（SG-CHS2）、3040 → 136（SG-LAX1）。

### 14.3 怎么剔除

公共方法在 `OMS/Repositories/Fees/FeesRepository`：`getSelfOperatedWarehouseMap`（取当前公司及 OEM 子公司的名单）、`isSelfOperatedWarehouse`、`excludeSelfOperatedRows`（WMS 仓库 ID 先转 ERP ID）。被剔除的行不写防重记录，所以名单删掉后还会补收窗口内的费用。

| 费用 | 4PL Lite 客户在其自营仓 | 剔除位置 |
|---|---|---|
| 运费 | 照收 | `ShippingFeesRepository` 不做判断 |
| 操作费 | 不收（订单、调拨、VAS） | `HandlingFeesRepository::doFulfillmentWithCN`、`doFulfillmentWithUS`、`calcNewProcessHandlingFee` |
| 包材费 | 不收 | `PackingMaterialFeesRepository::calcNewProcessPackingMaterialFee`、`calcFulfillmentPackingMaterialFee` |
| 入库费 | 不收（ASN 整单跳过） | `ReceivingFeesRepository::calcReceivingFeeForNewAsn` |
| 仓储费 | 不收（三种方式） | `StorageFeesRepository` 三个计算方法 |
| 退货费 | 不收 | `ReturnFeesRepository::storeByCalcReturnFeesV22` |
| 杂费：序列号扫描、ASN / 调拨 / VAS 单据杂项、拦截、退货销毁、自带箱、捆绑 | 不收（单据整单跳过，含审核员手工新增的费用） | `MiscFeesRepository::calcSerialNumberScanningFee`、`calcNewProcessMiscFee`、`calcShipmentInterception`、`calcReturnDestroyFee`、`calcUspsShippingMiscFee` |
| 杂费：Amazon Buy Shipping（ShipSage 代买）、理赔检查、赔付 | 照收 | `calcUspsShippingMiscFee`、`calcShippingClaimFee`、`calcCompensationFee` 不做判断 |

---

## 十五、POD 计费

POD 有两种扣费方式，按客户类型分：

### 15.1 大 B（OMS 客户）：发货后按包裹计 POD 费

- **代码**：`OMS/Repositories/Fees/PodFeesRepository::storeByCalcPodFees`（IT-14890），由每日计费命令最后一步调用。
- **什么时候算**：包裹发出后，按面单提交时间 `GT_USPSShipping.submit_time` 取数并取价。
- **收谁**：只对底衫属于 ShipSage 平台（公司 2）或 POD 供应商的订单收；客户自有底衫的 POD 订单按普通仓内费收，不收 POD 费。已经刷卡实时扣过的小 B / 小 C 订单剔除。
- **怎么算**：按包裹（`usps_id`）收底衫费 + 印刷费 + 多面附加费 + 运费。底衫、印刷、多面取 `app_pod_base_fee_rate`，运费取 `app_pod_fee_rate`，不走费用版本那套。运费按包裹合并，按发货渠道选标准 / UPS 次日达 / UPS 两日达档。
- **写到哪**：`app_shipsage_balance_pod_fees`（每个订单一行），流水 `Pod Fees` / `Subtract`，扣余额，随普通账单出。防重键是 `usps_id`，重发是新包裹，会再收一次。

### 15.2 小 B / 小 C / Shopify 应用商家：扣款成功才放行生产

订单状态（`DB/ERP/Enum/TransactionStatus.php`）：`POD_PENDING_PAYMENT`（待支付）→ `POD_PAYING`（扣款中）→ `SYNCED`（放行进入 SD 履约）或 `POD_BILLING_FAILED`（扣款失败）。未支付的订单 SD 不处理。

**Shopify 应用商家**（按商家公司扣，`POD/Repositories/PodBillingRepository.php`）：

1. `pod:billing:aggregate-and-charge`（cron `15 3,6-15,21 * * *`）：只处理 Shopify 应用商家；取 `POD_PENDING_PAYMENT` 的订单算价（`findPendingPodTrxs`），建 `app_shipsage_service_order`（status = 3）和 `app_shipsage_pod_charge_snapshot`，订单置为 `POD_PAYING`（`bookFeeBatch`），创建 Stripe 支付（`initiateStripeCharge`）。这一步不写余额。
2. `pod:billing:stripe-payment-poll`（cron `*/20 * * * *`，代码注释写每 2 分钟，与 cron 不一致）：成功时把快照落成 `app_shipsage_balance_pod_fees` 和流水（先 Subtract 再 Payment，净额为 0），订单置为 `SYNCED`（`finalizeSuccess`）；失败时订单置为 `POD_BILLING_FAILED`、写待处理提醒，7 天内失败 3 次自动封禁（`finalizeFailure`、`maybeAutoBlockForRepeatedFailures`）。商家手动重试（`storeByRetryServiceOrder`）。
3. 取消订单退款：`pod:billing:refund-poll` 每 10 分钟。

**小 B / 小 C**（按买家 `user_id` 扣，`POD/Repositories/B2C/BillingRepository.php`）：

- 小 B：`pod:b2c-billing:aggregate-and-charge`（cron `30 3,6-15,21 * * *`）聚合扣款，`pod:b2c-billing:stripe-payment-poll` 每 2 分钟确认；扣款记录写 `app_pod_order_payment` 和 `app_pod_order_payment_item`，成功后订单置为 `SYNCED`，失败置为 `POD_BILLING_FAILED`。
- 小 C：下单结账时通过 Stripe Checkout 付款，`pod:b2c-checkout:store.by-poll-payments` 每 2 分钟兜底对账。

---

## 十六、常见问题

### Q1：怎么给客户配专属报价？

在 ADMIN 设置客户报价里操作（`ADMIN/Services/PricingService.php`）：

1. 选报价模式和 VIP 等级，各费用类型选费用版本（写 `app_shipsage_company_quote_vip`）。
2. 需要客户价时上传：客户运费写 `app_shipsage_shipping_fee_rate_company`，客户附加费写 `app_shipsage_fee_rate_company`，客户报价项写 `app_shipsage_service_quote_company`。客户价只能覆盖标准里已有的格 / 编码 / index。
3. 需要调整渠道时在页面上增删：客户第一次改渠道，系统先把标准渠道配置整套复制到 `app_shipsage_service_config_company`。
4. 每条记录有生效期，长期有效为 2099-12-31 23:59:59。

### Q2：怎么更新标准运费？

没有页面，改库，按 `quote-import/00_报价导入流程说明.md`：

1. 确认要更新的 service_id。
2. 生成新运费 / 附加费 Excel，沿用原 service_id，start_date = 新生效时间；日期必须是 Excel 日期单元格。
3. 先运行"截止旧行"SQL，把旧行的 end_date 改为新生效时间前 1 秒。**旧价不会自动过期**，不截止会出现同一时刻两行同时生效。
4. 导入新 Excel，逐行核对。

大改（新一批 VIP 等级）的做法是新建费用版本和服务，再把客户的报价版本切过去。

### Q3：分区表怎么更新？

- 少量改动走 ADMIN 计费 › 分区导入：系统自动把同分区类型、同仓的旧数据截止到新生效时间，生效时间不能早于当前。
- 直接导库：先用截止模板截止旧数据，再导入；`zone_chart_type_id` 必须导（默认值 1）。
- 导入后核对邮编覆盖完整。

### Q4：附加费编码怎么对应？

- `app_shipsage_fee_rate.fee_code`：报价里的编码，多数带后缀。
- `app_shipsage_fee_rate.fee_code_carrier`：去掉后缀的承运商编码，计算结果和互斥规则按它。
- `app_shipsage_fee_code_condition_desc`：编码 + 条件的中英文说明，只用于报价页显示。

### Q5：怎么查某个包裹收了多少运费？

运费入账以面单上的预估运费为准，不是用价表现查。按以下顺序查：

```sql
-- 1. 面单上的预估运费（打单时算好的）
SELECT usps_id, tracking_number, shipping_fee_shipsage_estimated, submit_time
FROM Production.GT_USPSShipping
WHERE tracking_number = {tracking_number};

-- 2. 入账明细：fee_type 区分 OUTBOUND（预估入账）和 ADJ（对账补收 / 调整）；tracking_number 有索引
SELECT shipping_fees_id, company_id, tracking_number, fee_type, fee_action, amount, fees, action_date, balance_log_id, financial_statement_log_id
FROM `app.shipsage.com`.app_shipsage_balance_shipping_fees
WHERE tracking_number = {tracking_number} AND deleted = 0;

-- 3. 对账重算记录（重算金额、已收金额、差异原因）
SELECT adjust_id, tracking_number, fee_action, fees, fee_adj_reason, amount, total_amount, charged_amount
FROM `app.shipsage.com`.app_shipsage_shipping_fee_adjust
WHERE tracking_number = {tracking_number} AND deleted = 0;
```

---

## 附录：数据表汇总

行数为 2026-12-01 生产只读库查询。小表为 `COUNT(*)` 精确值，大表为 `information_schema.tables.table_rows` 估算值（标"约"）。会持续变化，用时重新查。

| 表名 | 用途 | 行数 |
|------|------|--------|
| app_shipsage_fee_version | 费用版本 | 99 |
| app_shipsage_service | 服务 | 847 |
| app_shipsage_service_group | 费用组 | 38 |
| app_shipsage_service_config | 标准渠道配置 | 699 |
| app_shipsage_service_config_template | 可选渠道清单 | 891 |
| app_shipsage_service_config_company | 客户渠道配置 | 约 34,065 |
| app_shipsage_service_quote | 服务报价项 | 约 8,394 |
| app_shipsage_service_quote_company | 客户报价项 | 约 83,584 |
| app_shipsage_shipping_fee_rate | 标准运费 | 约 418,258 |
| app_shipsage_shipping_fee_rate_company | 客户运费 | 约 3,116,349 |
| app_shipsage_fee_rate | 标准附加费 | 约 27,566 |
| app_shipsage_fee_rate_company | 客户附加费 | 约 154,685 |
| app_shipsage_fee_code_condition_desc | 附加费说明 | 840 |
| app_shipsage_zone_chart | 分区表 | 约 2,845,915 |
| app_shipsage_zone_chart_type | 分区类型 | 16 |
| app_shipsage_area_surcharge_zip | 偏远邮编 | 约 239,940 |
| app_shipsage_area_surcharge_type | 偏远类型 | 9 |

---

**文档维护记录**：

| 版本 | 日期 | 修改人 | 修改内容 |
|------|------|--------|----------|
| v1.0 | 2026-03-17 | dennis.he | 初始版本，覆盖报价配置 |
| v2.0 | 2026-12-01 | dennis.he | 逐条对代码和生产只读库核对改正；补充计费方式、费用入账与余额、账单、冻结、4PL、4PL Lite、POD 计费；依据见 `docs/核查记录-20261201/02-计费.md` |
