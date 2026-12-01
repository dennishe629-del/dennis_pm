# ShipSage 上下游系统架构

> **核查说明（2026-12-01）**：已按代码（app.gaatu.com 2026-11-24 版，HEAD `8168ecd`）和生产只读库逐条核对改正，每条的依据见 `核查记录-20261201/08-上下游架构.md`。另参考了 print.shipsage.com（本地停在 2026-10-29）、wms.shipsage.com（本地停在 2026-10-21）、lab.shipsage.com（本地停在 2026-11-03）。
>
> 仍未核实的事项：
>
> - DHL 对接的是哪条业务线（只确认有面单接口，渠道全部停用）。
> - CallNovo、AI、JuShuiTan、Teapplix、Acenda 等集成现在是否还在用、服务哪家公司（只确认代码存在）。
> - 平台库存改数队列 `Production.GT_AutoReviseQty` 由哪段代码写入（只确认各平台的上传命令从这张表取数）。
> - FedEx 账单有没有专门的对账（只确认 UPS、USPS 有专门对账，其他承运商走物流发票上传）。
> - Shopify POD 应用的前端代码不在本地，只核对了后端接口。

| 项目 | 内容 |
|---|---|
| 作者 | dennis.he |
| 创建日期 | 2026-03-16 |
| 最近核对 | 2026-12-01 |
| 依据 | 代码仓库 app.gaatu.com、print.shipsage.com、wms.shipsage.com、lab.shipsage.com；生产只读库 |

---

## 一、ShipSage 系统定位

ShipSage 是仓盛（深圳仓盛科技有限公司）北美仓配业务的业务系统，负责：

- 接收销售平台和客户系统的订单、入库单、调拨单，选仓、买面单，下发仓库执行；
- 仓内作业（入库、上架、拣货、打包、发运、调拨、增值服务、退货）；
- 按报价计费、扣余额、出账单；
- 经营数据分析（BI，毛利、成本）。

### 1.1 代码仓库和站点

ShipSage 不是一个单体站点，由下面几部分组成：

| 系统 | 代码仓库 | 技术 | 作用 |
|---|---|---|---|
| 主应用 | app.gaatu.com | Laravel 5.7 + Nuxt 2 | ShipSage 的各个端和后台都在这里；同一个应用里还有 Gaatu（自营电商）和 Jootop 的模块 |
| 老 WMS | wms.shipsage.com | Symfony 3 | 老的仓库系统，仍在用（发货、拣货、打包、打印面单等）。和主应用的 WMS 模块共用 `wms` 库；主应用通过 HTTP 调它的接口改库存、建波次；主应用的菜单里有 96 条（2026-12-01，未删除的菜单）外链到它的页面，多数用 iframe 嵌入 WMS / WMS PDA |
| PrintSage | print.shipsage.com | React Router 7 | POD 买家站点：选品、设计、上架、下单。业务接口调主应用 POD 模块的 `b2c/*`（转发买家的登录会话），登录注册调主应用的 `system/auth`、`oms/sign-up`；自己不存业务数据（Prisma 里没有定义数据模型） |
| LAB | lab.shipsage.com | Laravel 12 | 内部数据查询和分析工具，只读连接 `app.shipsage.com`、`Production`、`wms` 三个库 |

### 1.2 主应用里的 ShipSage 模块

以 `app/Modules/Application/ShipSage/` 目录为准，共 11 个模块：

| 模块 | 是什么 | 前端页面 | 说明 |
|---|---|---|---|
| ADMIN | 内部运营后台 | `pages/admin` | 客户、报价、计费、财务（含物流发票上传）、入库、调拨、增值服务、4PL 合作仓、POD 后台等 |
| OE | OEM 合作方门户 | `pages/oe` | OEM 主公司用自己的子域名（如 `xxx.shipsage.com`）登录，管理下游子公司的订单、库存、入库单、调拨、增值服务、账单和报价。前端 `client/ShipSage/CLAUDE.md` 把 OE 写成 "Order entry"，是错的 |
| OMS | 直客自助端 | `pages/oms` | 订单、入库单、库存、调拨、增值服务、退货、账单、发票申请；POD 菜单是指向 PrintSage 的外链 |
| WMS | 仓库作业（新） | `pages/wms`、`pages/wms-pda` | 入库、上架、调拨、增值服务、盘点、工时、4PL 合作仓计费等；发货拣货仍有一部分在老 WMS |
| BI | 经营分析 | `pages/bi` | 毛利、成本等，明细在 Redshift |
| POD | 按需印刷 | `pages/oms/pod`、`pages/admin/pod` | 底板、设计方案、商品、计费；对 PrintSage 买家开放 `b2c/*` 接口，对 Shopify POD 应用开放客户端接口 |
| VDM | POD 供应商代发 | `pages/vdm` | 分到供应商虚拟仓的 POD 订单推给供应商下单，同步供应商的款式、库存 |
| SCM | 供应链 | `pages/scm` | 供应商、产品、采购单、由采购单生成入库单、补货管道报表；库 `scm.shipsage.com` |
| DAS | 数据服务 | — | Amazon BuyBox、财务报表、评论；物流索赔 |
| MMS | 消息通知 | `pages/mms` | 通知和订阅 |
| WOS | 工单 | `pages/wos` | 客户工单、问题 |

前端 `client/ShipSage/pages/` 下还有 `bi`、`developer`、`help`、`iframe`、`iframe-pda`、`public`、`smart-report`、`system`。

### 1.3 对外版本 API

客户系统通过 `app/Modules/Version/` 下的版本化接口对接，地址形如 `/api/v202608/transfers`。

| 版本 | 资源 |
|---|---|
| V202105 | 订单 orders（含取消）、商品 products、库存 inventories、面单 shippings、账户 accounts |
| V202206 | 入库单 asns 及箱 / 托 / 商品、入库单据 asn-docs、调拨 transfers 及按商品 / 箱 / 托调拨、面单 labels、USPS Scan Form、轨迹 trackings、文件 files、仓库 warehouses、库存（商品 / 箱 / 托） |
| V202608（2026-08-17 起） | 调拨 transfers、调拨单据 transfer-docs、增值服务 vas、增值服务单据 vas-docs、退货 returns、退货上传 return-uploads、批次库存 lot-inventories、库存快照、批次库存快照、库存流水 inventory-logs |

认证：请求带 Bearer Token 时走 `api-client.php` 路由，中间件组 `api.client` 校验 OAuth 客户端凭据；不带时走 `api.php`，要求登录会话。V202608 返回的文件地址是有时效的预签名链接。

---

## 二、上游系统（数据来源）

集成代码全部在 `app/Modules/Integration/`，下面以这个目录为准。目录里有一部分只服务 Gaatu 自营业务，单独列在 2.6。

### 2.1 销售平台（订单来源）

"销售平台"指 Amazon、TikTok 等，不叫"渠道"（渠道 = service code）。

| 平台 | 集成目录 | 对接内容 |
|---|---|---|
| Amazon | `Amazon` | SP-API：订单、库存、商品和刊登、财务、FBA 入库、多渠道配送（MCF）、退货报告；另有老 MWS 接口、广告 API、Vendor Direct Fulfillment |
| Walmart | `Walmart` | 订单、取消、退货、库存上传和快照、回传运单号 |
| TikTok Shop | `TikTok` | 订单、取消、库存、FBT 库存和入库单、回传运单号、平台面单 |
| Temu | `Temu` | 两种模式：① 卖家模式：下载订单、上传库存、平台面单、回传运单号；② 合作仓模式：Temu 主动调我方接口（路由前缀 `bg/certified/warehouse/`，见 `Temu/routes/api-temu.php`）建单、取消、建退货单、查商品和库存、查物流产品、算运费，我方回传库存流水 |
| SHEIN | `Shein` | 订单、库存、回传运单号 |
| Shopify | `Shopify` | 订单、取消、库存、回传运单号 |
| eBay | `Ebay` | 订单、库存下载、回传运单号 |
| Chewy | `Chewy` | 订单、库存、回传运单号 |
| Wayfair | `Wayfair` | 订单、库存 |
| Etsy | `Order/Official/Etsy`（2026-06 起） | 订单、库存、回传运单号 |
| WooCommerce | `Order/Official/WooCommerce`（2026-09 起） | 订单、订单状态、回传运单号 |
| Veeqo | `Order/ThirdParty/Veeqo` | 第三方订单管理平台：订单、库存 |
| Wish | `Wish` | 订单、库存、回传运单号 |
| Acenda | `Acenda`、`AcendaV2` | 订单、商品、库存、回传运单号 |
| Teapplix | `Teapplix` | 第三方多平台订单管理：订单、库存、面单 |
| DropStream | `DropStream` | 第三方订单管理：订单、库存、发货 |

原文的 "Y2" 不是外部平台，已删除。代码里的 Y2 是 OMS 的一类批量导入订单（页面 `/oms/order/list-y2`，菜单名 "Order SGY2"，表 `Production.app_oms_order_y2`），先买面单再随入库单到仓。2026-12-01 查这张表只有 6 行，最后一条是 2025-09-04。

### 2.2 EDI

| 系统 | 集成目录 | 对接内容 |
|---|---|---|
| Orderful | `Orderful` | 商超 EDI：下载订单、回传确认和状态、上传库存和发票、装箱单。代码里出现的交易伙伴有 Target、Best Buy、Kohl's、GNC、Lowe's、Home Depot、Rebelution、SPS Commerce |

Amazon 不经 EDI 对接（Orderful 代码里没有 Amazon）。

### 2.3 客户系统

客户自己的 ERP、OMS 通过 1.3 的对外版本 API 对接：下订单、建入库单和调拨、查库存和轨迹、取面单。客户系统没有走 EDI 的通道。

### 2.4 承运商和面单

买面单由智能分仓（BIZ SmartDistribution）调用下面的集成；承运商 = 渠道上的 carrier。

**直接对接（Integration/Shipping/Services）**

| 承运商 / 服务 | 说明 |
|---|---|
| UPS、FedEx、USPS | 面单、作废、轨迹；USPS 另有 Endicia、Scan Form |
| OnTrac | 老接口在 Shipping；2026-11-12 起另有官方直连 `Label/Official/OnTrac` |
| Amazon Shipping | 面单、轨迹 |
| DHL | 面单、轨迹、Manifest。渠道表里 5 个 DHL 渠道全部停用，2026-11 没有 DHL 面单 |
| Ezeeship、Winit、Visible、Vite、CVAS | 第三方面单服务 |

**官方直连（Integration/Label/Official）**：GOFO、UniUni、Fimile、Yanwen（2026-05 起）、OnTrac（2026-11 起）。

**第三方面单商（Integration/Label/ThirdParty）**：Shipber、Mingteng、Vistalook、Shopline、Ship123、Awesung、Paramount。

**平台面单**：Temu、TikTok、Amazon（Merchant Fulfillment）由平台出面单。

2026-11 未作废面单数排前几位的承运商：FedEx、GOFO、CBT、USPS、Amazon Shipping、UPS、SpeedX（查询见核查记录）。CBT、SpeedX、CBS、SwiftX 这些承运商没有单独的集成目录，经第三方面单商出单。

GlobalPost 没有集成模块，代码里只作为承运商名出现（国外地址的默认识别、报表），渠道表里唯一一个 GlobalPost 渠道已停用，已从承运商清单删除。

**承运商账单**：UPS、USPS 有专门的实际运费对账（BI 成本 ETL 和 ERP 的 UPS Ground 实际运费命令）；其他承运商的账单在 ADMIN「物流发票」上传（`app.shipsage.com.app_shipsage_logistics_invoice`）。

### 2.5 其他外部服务

| 类别 | 集成目录 | 内容 |
|---|---|---|
| 支付 | `Stripe` | 客户充值和自动扣款（OMS）、POD 结账和扣款 |
| 轨迹 | `Track17` | 面单注册、拉取和推送轨迹 |
| 拖车 / 头程 | `DrayEasy` | 拖车询价、订舱、回调 |
| 头程 / 调拨平台 | `Unicargo` | 入库单、调拨、库存同步（调拨平台类型 2 = Unicargo） |
| 调拨面单 | `ParcelJet`（2026-10 起） | B2C 调拨按货件买面单、轮询运单号 |
| POD 底衫供应商 | `Vendor`（Riin、S&S Activewear） | VDM 调用：同步款式和库存、下单 |
| POD 设计 AI | `Lingtu` | 灵图 AIGC，生成设计和样图 |
| POD 推广分佣 | `PartnerStack`（2026-08 起） | POD 推广归因和佣金交易 |
| 第三方海外仓 | `Eccang`（易仓）、`WesternPost`（西邮） | 推送订单，下载入库单、库存、库龄、费用。这些仓的订单不下发我方 WMS |
| 仓内设备 | `Forwardx`、`Machine/JiHe` | Forwardx 机器人拣货；JiHe 测量称重（DWS） |

### 2.6 主要服务 Gaatu 自营业务的集成

`GaatuEbay`（Gaatu 自己的 eBay 店铺：刊登、反馈、纠纷）、`JuShuiTan`（聚水潭）、`CallNovo`、`AI`、`Eccang` 的一部分。这些是否还在用、是否涉及 ShipSage 客户，未逐个核实。

---

## 三、内部数据库和下游

### 3.1 数据库清单

以 `app/Foundation/Enum/DBConnections.php` 和 `config/database.php` 为准；库名用生产只读库的 `information_schema` 和表所在位置核对。

| 连接名 | 库 | 类型 | 放什么 |
|---|---|---|---|
| APP | `app.shipsage.com` | MySQL | 公司、用户、权限；报价和计费配置；余额、费用明细和余额流水（`app_shipsage_balance*`）；退货；BI 配置；POD 平台租户 |
| ERP | `Production` | MySQL | 订单（`GT_Transaction`）、面单（`GT_USPSShipping`）、渠道（`GT_Shipping_Service_Names`）、商品、仓库、库存汇总（`app_oms_inventory_summary`）、出库单同步表（`wms_shipment`）、已扣费记录（`GT_Charge`）、POD 和 VDM 的业务表 |
| WMS | `wms` | MySQL | 仓内作业：出库单（`gaatu_order`、`shipment`）、库存（`inventory`、`warehouse_inventory`、`inventory_log`）、入库单 `app_wms_asn*`、调拨 `app_wms_transfer*`、增值服务 `app_wms_vas*` |
| SGSCM | `scm.shipsage.com` | MySQL | ShipSage SCM 模块：供应商、采购单、补货管道 |
| SCM | `scm.jootop.com` | MySQL | Gaatu / Jootop 供应链：头程（`headways`）、SKU 基础信息。ShipSage 的调拨在公司 1（Gaatu）的 SKU 发货时会写头程 |
| PII | `pii.gaatu.com` | MySQL | 收件人隐私字段分表（如 `GT_Transaction_pii`） |
| DAS | `das.gaatu.com` | MySQL | DAS 模块数据 |
| MANTIS、IOT | `mantis.gaatu.com`、`iot.gaatu.com` | MySQL | 缺陷跟踪、IoT 设备，和 ShipSage 业务无关 |
| SSO | 推断为 `security` | MySQL | 单点登录的公司和用户（`company_user` 在 `security` 库） |
| BI | Redshift | Redshift（pgsql 驱动） | BI 明细，主表 `public.shipsage_sales_fees`，成本为负数 |
| CH | ClickHouse | ClickHouse | 只有 Gaatu 的 BI 和广告在用，ShipSage 模块不用 |

- 业务库都在同一个 MySQL 实例上，可以跨库关联。
- "ERP" 只是 `Production` 库的连接名，不是独立的 ERP 系统。
- 表名前缀不决定在哪个库，如 `app_oms_inventory_summary`、`wms_shipment` 在 `Production`。不确定时查 `information_schema.tables`。
- 枚举里的 ADMIN、CORE、CRAWLER 在 `config/database.php` 里没有对应的连接配置，代码里也没有用到；`app-sync`、`erp-sync`、`wms-sync` 等 `*-sync` 连接是另配的同步连接，用途未核实。

### 3.2 计费、支付、发票（不是独立系统）

都是主应用里的功能，没有独立的 Billing / Payment / Invoice 系统。

| 功能 | 在哪 | 内容 |
|---|---|---|
| 计费模块 | BIZ 的 Fee、OMS 的 Fees、ADMIN 的 Billing；数据在 APP 库 | 按报价算仓租、操作、入库、退货、包材、杂费、运费、POD 费，写费用明细表 `app_shipsage_balance_*_fees` 和余额流水 `app_shipsage_balance_log`，扣余额 `app_shipsage_balance`；`Production.GT_Charge` 记已扣费，防重复扣 |
| 账单 | OMS / OE 的 statements | 客户账单和对账单 |
| 支付 | OMS / OE 的 payments，Integration/Stripe | 支付方式维表：Paypal、Stripe、Wired（电汇）、Offline Payment；Stripe 用于充值、自动扣款、POD 结账 |
| 发票 | OMS 的 invoice-apply（`app_oms_invoice_apply*`） | 客户申请开票 |
| 4PL 合作仓计费 | WMS 的 PL4（`app_wms_4pl_billing_*`，在 APP 库） | 2023 年起的合作仓链路，和 4PL Lite 不是一回事 |

### 3.3 BI

ETL 按 `app.shipsage.com.app_common_etl_config` 的配置，从 APP、Production、wms 抽数，经 S3 写入 Redshift。BI 页面只读明细，不回写订单、库存、计费数据。

---

## 四、系统架构图

### 4.1 整体架构

```mermaid
flowchart LR
    subgraph 上游
        P[销售平台<br/>Amazon Walmart TikTok Temu SHEIN<br/>Shopify eBay Chewy Wayfair Etsy 等]
        EDI[Orderful EDI<br/>Target Best Buy Kohls 等商超]
        CS[客户系统<br/>经对外版本 API]
        C[承运商和面单商<br/>UPS FedEx USPS GOFO UniUni<br/>Amazon Shipping 第三方面单商]
        X[其他服务<br/>Stripe Track17 DrayEasy<br/>Unicargo ParcelJet]
    end

    subgraph 主应用 app.gaatu.com
        ADMIN[ADMIN 内部运营]
        OE[OE OEM 合作方门户]
        OMS[OMS 直客自助]
        WMSM[WMS 模块]
        BIZ[BIZ 智能分仓 计费 库存]
        POD[POD]
        VDM[VDM 供应商代发]
        SCM[SCM 供应链]
        BI[BI]
        VAPI[对外版本 API]
    end

    PS[PrintSage<br/>print.shipsage.com]
    OLDWMS[老 WMS<br/>wms.shipsage.com]
    VEND[POD 供应商<br/>S&S Riin]
    TPW[第三方海外仓<br/>易仓 西邮]

    subgraph 数据库
        APPDB[(app.shipsage.com)]
        PROD[(Production)]
        WMSDB[(wms)]
        SGSCM[(scm.shipsage.com)]
        RS[(Redshift BI)]
    end

    P --> BIZ
    EDI --> BIZ
    CS --> VAPI --> BIZ
    PS --> POD
    BIZ --> C
    BIZ --> WMSDB
    BIZ --> VDM --> VEND
    BIZ --> TPW
    WMSM --> OLDWMS
    OLDWMS --> WMSDB
    ADMIN --- APPDB
    OMS --- PROD
    OE --- APPDB
    WMSM --- WMSDB
    POD --- PROD
    SCM --- SGSCM
    APPDB --> BI
    PROD --> BI
    WMSDB --> BI
    BI --> RS
    X --- BIZ
```

图中连线只表示主要方向，各端对三个主库都有读写，见 5.1。

### 4.2 数据流向

```mermaid
flowchart TB
    A[销售平台 EDI 客户 API OMS 导入] --> B[订单写入 Production<br/>GT_Transaction]
    B --> C[智能分仓<br/>确认 选仓 买面单]
    C --> D{仓库归属}
    D -->|自营和合作仓| E[下发 WMS<br/>写 wms.gaatu_order shipment]
    D -->|FBA 仓 MCF| F[Amazon 履约 不进 WMS]
    D -->|易仓 西邮仓| G[推给第三方海外仓]
    D -->|POD 供应商虚拟仓| H[VDM 推给供应商]
    E --> I[仓内拣货 打包 发运]
    I --> J[回传运单号给平台]
    I --> K[计费模块<br/>写 app.shipsage.com 费用明细 扣余额]
    K --> L[账单]
    K --> M[ETL 到 Redshift<br/>毛利 成本]
```

---

## 五、系统依赖关系

### 5.1 数据库依赖

下表的引用次数是 2026-12-01 在各模块代码里统计 `'APP/…'`、`'ERP/…'`、`'WMS/…'` 等资源名出现的次数，只用来看依赖轻重，不是精确调用量。

| 模块 | 依赖的库（引用次数） | 主要用途 |
|---|---|---|
| OMS | Production（约 1,300）、app.shipsage.com（约 600）、wms（约 470） | Production：订单、面单、商品、库存汇总；APP：公司、报价、余额和费用、退货；wms：入库单、调拨、增值服务 |
| WMS 模块 | wms（约 1,470）、app.shipsage.com（约 280）、Production（约 190） | wms：仓内作业；APP：计费、公司；Production：仓库、商品、订单 |
| ADMIN | wms（约 550）、Production（约 400）、app.shipsage.com（约 320） | 三个库都大量读写，不只是 APP 库 |
| POD | Production（约 680）、app.shipsage.com（约 110） | Production：POD 商品、设计、订单；APP：平台租户、计费 |
| VDM | Production（约 200） | 供应商、虚拟仓、订单 |
| SCM | scm.shipsage.com（约 50）、Production、wms | 采购、补货 |
| BI | app.shipsage.com、wms、Production（ETL 源），Redshift（明细） | 收入和成本 ETL |

### 5.2 外部接口依赖

| 调用方 | 外部系统 | 用途 |
|---|---|---|
| Integration 各平台模块的定时任务 | 各销售平台 | 下载订单、上传库存、回传运单号。不在 OMS 模块里 |
| BIZ 智能分仓（经 Integration/Shipping、Label） | 承运商、第三方面单商 | 询价、买面单、作废 |
| Integration/Track17、Shipping 的轨迹命令 | 17Track、承运商 | 轨迹 |
| WMS 模块 | USPS、DHL | USPS Scan Form、DHL Manifest。承运商取件页面只记录取件视频和未到场，没有调用承运商预约取件接口 |
| WMS 模块、ADMIN、BIZ | 老 WMS（wms.shipsage.com） | 改库存、建和取消波次 |
| OMS、POD | Stripe | 充值、自动扣款、POD 结账 |
| VDM | S&S Activewear、Riin | POD 底衫下单、款式和库存同步 |

---

## 六、关键集成点

### 6.1 订单流

1. 订单来源：销售平台集成下载、Orderful EDI、对外版本 API、OMS 页面导入。
2. 订单写入 `Production.GT_Transaction`（每个商品行一条），进订单队列。
3. 智能分仓：确认、选仓、买面单（面单在 `Production.GT_USPSShipping`）。
4. 下发：已贴标、未作废、未同步的包裹写入 `wms.gaatu_order`、`wms.shipment`、`wms.shipment_detail`，并在 `Production.wms_shipment` 记一条。例外：FBA 仓（MCF）、易仓和西邮的仓、POD 供应商虚拟仓不进 WMS。
5. 仓内拣货、打包、发运后回传运单号给平台。
6. 计费写 APP 库，ETL 到 Redshift。

原文写的"OMS → DB/ERP（ASN/Order）→ DB/WMS"不对：入库单（ASN）在 `wms` 库，不在 `Production`。

### 6.2 库存流

- WMS 库存（`wms` 库）是实物库存的来源。
- `Production.app_oms_inventory_summary` 是定时重算的库存汇总：在库类数量从 WMS 库存算，入库类数量从入库单明细算。
- 推给平台：各平台集成的"上传库存"命令从 `Production.GT_AutoReviseQty` 队列按销售账号取数推送。
- Temu 合作仓模式反过来，由 Temu 主动来拉库存。
- BI 的仓储成本从 `wms` 的库存历史表算。

### 6.3 费用流

计费模块按报价算费 → 写 `app.shipsage.com` 的费用明细和余额流水、扣余额 → 账单 → ETL 到 Redshift 做毛利分析。

### 6.4 POD

- 买家在 PrintSage 设计、下单、付款（Stripe），PrintSage 调主应用 POD 的 `b2c/*` 接口。
- Shopify POD 应用商家走 POD 的客户端接口（按平台租户识别）。
- POD 订单进入同一套订单流；分到供应商虚拟仓的由 VDM 推给供应商代发，其余下发 WMS 印刷发货。

### 6.5 OE

OE 是 OEM 主公司的门户，数据和 OMS 共用同一套库，按 OEM 主子公司关系取数；计费里子公司的单据按每一级父公司各算一套费用。

---

## 七、需求分析关注点

### 7.1 上游变更影响

| 上游 | 变更场景 | 影响范围 | 应对 |
|---|---|---|---|
| 销售平台（如 Amazon SP-API） | 接口升级 | 订单下载、库存上传、回传运单号 | 改对应 Integration 模块 |
| 承运商 | 价格调整 | 运费成本和客户运费 | 更新成本报价和客户报价（见 quote-import 流程） |
| 承运商 / 面单商 | 接口或账号变化 | 买面单 | 改 Integration/Shipping 或 Label 下对应模块 |
| 客户系统 | 字段变化 | 对外 API 下单、建单 | 新需求放新版本 API，老版本保持兼容 |

### 7.2 下游变更影响

| 下游 | 变更场景 | 影响范围 | 应对 |
|---|---|---|---|
| wms 库 | 库存相关表结构变化 | 库存汇总重算、平台库存上传、BI 仓储成本 | 同步改重算逻辑和 ETL |
| Redshift BI | 新报表需求 | `shipsage_sales_fees` 数据模型和 ETL 配置 | 评估数据需求 |
| 老 WMS | 接口变化 | 主应用调它改库存、建波次 | 两边同时改 |
