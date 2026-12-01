# ShipSage ASN（入库单）模块系统分析报告

> 2026-12-01 已按代码（app.gaatu.com 2026-11-24 版，HEAD 8168ecd7）和生产只读库逐条核对并改正正文，依据见 `核查记录-20261201/03-入库ASN.md`。
>
> 仍未核实的事项：
>
> - `fba_shipment_id` 只是客户填写的字段，代码里没有用它做任何同步；业务上是否还在用没有问（现网 version 2 的入库单约 3,481 条有值）。
> - 收货扫描时 WMS 端（wms.shipsage.com，本地代码停在 2026-10-21）怎么写库存没有逐行读，正文只写到 app.gaatu.com 调用 WMS 接口为止。
> - Eccang、Unicargo 对接的入库单同步任务是否会新建入库单，没有逐个核实。

---

> 文档版本: 1.1
> 生成日期: 2026-03-17；修订日期: 2026-12-01
> 作者: dennis.he
> 用途: 需求分析参考

---

## 1. 模块概述

**ASN（Advanced Shipping Notification，入库单）** 是 ShipSage 的入库模块，管理从客户建单、发货、到仓收货上架、计费审核到完成的流程。数据在 `wms` 库，客户在 OMS 建单，仓库在 WMS 作业，运营在 ADMIN 审核计费、重开。

入库单有新旧两版，用 `app_wms_asn.version` 区分：

| version | 说明 | 现网数据（生产，2026-12-01） |
|---|---|---|
| 1 | 旧版（ERP headway 体系），只剩历史数据 | 约 2.2 万条，最后一条建于 2024-05 |
| 2 | 现行版本，本文档以它为准 | 约 2.4 万条 |

### 1.1 核心功能

- 入库单创建与管理：草稿 → 运输中 → 已开放 → 收货中 → 计费审核 → 已完成；**已完成或计费审核中可以重开回收货中**
- 到货扫描（Pre-Receiving Scan）与到货点数（Pre-Receiving Count）：货到仓时扫追踪号或柜号、点托数和散箱数、拍照
- 收货扫描（Receiving Scan）：逐 SKU 扫描收货到收货库位，每次扫描即在 WMS 生成库存
- 上架（Put-Away）：按 Stow Tag 或普通上架，上架数量回写入库单明细
- 货件清单（manifest）管理、箱（carton）信息
- 异常处理：新增 SKU、调整预期数量（多到 / 少到 / 残次）
- 分批到货：部分到货先完成，剩余到货后重开
- 入库费计算：完成时计算，入库单"已完成"后才扣费
- 关联增值服务（可多个）或转运；关联部分的明细在对方作业后自动关闭

---

## 2. 数据结构

### 2.1 核心表关系

```
app_wms_asn（主表）
├── app_wms_asn_manifest（货件清单，客户填写，按箱 × SKU）
│   └── carton_id → app_wms_asn_carton（箱信息）
├── app_wms_asn_detail（明细，标记发货时按 SKU 汇总 manifest 生成）
│   └── app_wms_asn_detail_attr（批次属性）
├── app_wms_asn_action（操作日志，action_type_id → app_wms_asn_action_type）
├── app_wms_asn_fee（入库单与费用的关联，fee_id → app_wms_fee）
├── app_wms_asn_pre_receiving_scan / app_wms_asn_pre_receiving_count（到货扫描 / 到货点数）
├── app_wms_asn_photo / app_wms_asn_doc（照片 / 附件）
├── app_wms_asn_detail_adjust（异常调整记录）
├── app_wms_asn_stow_tag（Stow Tag）
├── app_wms_asn_vas_link / app_wms_asn_transfer_link（关联增值服务 / 转运）
└── app_wms_asn_detail_history / app_wms_asn_history（历史快照）
```

`wms` 库里 `app_wms_asn` 开头的表共 37 张（生产，2026-12-01）。除上面列出的，还有字典表（`app_wms_asn_status`、`app_wms_asn_detail_status`、`app_wms_asn_delivery_method`、`app_wms_asn_shipping_method`、`app_wms_asn_container_size`、`app_wms_asn_container_size_category`、`app_wms_asn_doc_type`、`app_wms_asn_photo_type`）、托盘相关（`app_wms_asn_pallet`、`app_wms_asn_palletize`、`app_wms_asn_palletize_config`）、Unicargo 对接（`app_wms_asn_unicargo`、`app_wms_asn_unicargo_palletizing`）、附加成本（`app_wms_asn_additional_cost`、`app_wms_asn_additional_labour_hour`、`app_wms_asn_additional_material_used`）、`app_wms_asn_comment`、`app_wms_asn_detail_gaatu`、`app_wms_asn_manifest_attr`。

### 2.2 主表: app_wms_asn

| 字段 | 类型 | 说明 |
|------|------|------|
| asn_id | int unsigned | 主键 |
| company_id | int | 公司ID |
| warehouse_id | int | 仓库ID（WMS 仓库ID） |
| source_warehouse_id | int | 源仓库ID（转运生成的入库单才有） |
| fba_shipment_id | varchar(255) | FBA 货件ID，客户填写（开放 API 可传） |
| status_id | tinyint | 状态（见 §3.1） |
| title | varchar(255) | 入库单标题 |
| reference_order_number | varchar(255) | 参考订单号（客户自己的单号）。开放 API 建单时同一公司内唯一，重复提交返回已有入库单（IT-16782，2026-11） |
| handling_unit_id | tinyint | 收货单位：1 = sku，2 = carton，3 = pallet，4 = sgy2（`wms.handling_unit`） |
| shipping_method | int | 运输方式：1 快递、2 空运、3 海运整柜、7 卡车、8 海运拼柜（`app_wms_asn_shipping_method`） |
| delivery_method_id | int | 送货方式：1 快递 SPD、2 散货 LTL、3 整车 FTL、4 整柜直送 FCL（`app_wms_asn_delivery_method`） |
| is_palletized | tinyint | 是否打托 |
| number_of_pallets | int | 托盘数量 |
| estimated_arrival_date | date | 预计到达日期（定时任务会按物流轨迹或码头预约更新） |
| fifo | tinyint | 是否 FIFO |
| container_size | int | 柜型 |
| container_number | varchar(255) | 柜号 |
| hbl | varchar(255) | House Bill of Lading |
| mbl | varchar(255) | Master Bill of Lading（海运整柜标记发货时必填，格式 4 位字母 + 10 位数字） |
| ssl_name | varchar(255) | 船公司（海运整柜标记发货时必填，IT-15299，2026-08） |
| tracking_info | varchar(255) | 追踪号 |
| date_shipped | datetime | 发货日期 |
| is_dc_stick_label | tinyint | 是否 DC 贴标（sgy2 收货时用） |
| received_by | int | 到货扫描人ID |
| receive_time | datetime | 到货扫描时间 |
| receiving_location_id | int unsigned | 收货库位ID |
| putaway_start_time | datetime | 上架开始时间 |
| comments | varchar(255) | 备注 |
| scheduled_start_time | datetime | SLA 计划开始时间 |
| scheduled_finish_time | datetime | SLA 计划完成时间 |
| actual_start_time | datetime | 实际开始时间 |
| actual_finish_time | datetime | 实际完成时间（重开时清空） |
| billing_audit_start_time | datetime | 进入计费审核的时间 |
| version | tinyint unsigned | 版本：1 旧版，2 现行 |
| postpone_date | date | 延期日期 |
| sla_comments | text | SLA 调整备注 |
| is_reopen | tinyint(1) | 是否重开中：重开时置 1，再次完成时清 0（2026-09） |
| partial_delivery | tinyint(1) | 是否按部分到货完成：分批到货完成时置 1，重开时清 0（2026-09） |

**审计字段**（6 张核心表都有）：hidden, disabled, deleted, deleted_at, created_at, created_by, updated_at, updated_by

### 2.3 明细表: app_wms_asn_detail

每个 SKU（或箱、托）一行，记录预期、实收、上架数量。客户"标记发货"时按 SKU 汇总货件清单生成：`qty_original = qty_expected = Σ(units_per_carton × number_of_cartons)`（`Business/BIZ/Repositories/Base/AsnBaseRepository.php` 的 `storeByMarkAsShipped`）。

| 字段 | 类型 | 说明 |
|------|------|------|
| asn_detail_id | int unsigned | 主键 |
| asn_detail_attr_id | int unsigned | 批次属性ID |
| company_id | int unsigned | 公司ID |
| asn_id | int unsigned | 入库单ID |
| status_id | tinyint | 明细状态（见 §3.2） |
| product_id | int | 产品ID |
| sku | int | SKU ID |
| display_code | varchar(255) | 显示编码 |
| extra | tinyint | 是否为仓库异常新增的 SKU 行（新增时置 1） |
| qty_original | int | 原始预期数量（标记发货时的数量） |
| qty_expected | int | 当前预期数量（异常调整会改它） |
| qty_additional | int | 多到数量 |
| qty_missing | int | 少到数量 |
| qty_defective | int | 残次数量（累计） |
| qty_received | int | 已收数量（每次收货扫描累加） |
| qty_put_away | int | 已上架数量 |
| qty_linked | int | 已关联给增值服务或转运的数量 |
| closed_by | int | 关闭人ID |
| closed_time | datetime | 关闭时间 |

### 2.4 货件清单表: app_wms_asn_manifest

客户填写的装箱清单，按箱 × SKU 记录。

| 字段 | 类型 | 说明 |
|------|------|------|
| manifest_id | int unsigned | 主键 |
| manifest_attr_id | int unsigned | 属性ID |
| asn_id | int unsigned | 入库单ID |
| pallet_id | varchar(255) | 托盘ID |
| carton_id | int | 箱ID（→ app_wms_asn_carton） |
| product_id | int | 产品ID |
| sku | int | SKU ID |
| display_code | varchar(255) | 显示编码 |
| number_of_cartons | int | 箱数 |
| number_of_cartons_received | int | 已收箱数（DWS 扫描数据由定时任务每 5 分钟回写） |
| units_per_carton | int | 每箱数量 |
| tracking_number | varchar(255) | 追踪号 |
| content | varchar(255) | 描述 |
| note | varchar(255) | 备注（sgy2 入库单里存订单号） |

### 2.5 箱表: app_wms_asn_carton

| 字段 | 类型 | 说明 |
|------|------|------|
| carton_id | int unsigned | 主键 |
| asn_id | int unsigned | 入库单ID |
| barcode | varchar(100) | 箱条码 |
| carton_number_start | int | 箱号起始 |
| carton_number_end | int | 箱号结束 |
| length | decimal(10,2) | 长度 |
| width | decimal(10,2) | 宽度 |
| height | decimal(10,2) | 高度 |
| weight | decimal(10,2) | 重量 |

### 2.6 操作日志表: app_wms_asn_action

| 字段 | 类型 | 说明 |
|------|------|------|
| asn_action_id | int unsigned | 主键 |
| company_id | int unsigned | 公司ID |
| action_type_id | int unsigned | 操作类型（`app_wms_asn_action_type`，22 种） |
| asn_id | int unsigned | 入库单ID |
| asn_detail_id | int unsigned | 明细ID |
| description | mediumtext | 操作内容（JSON） |

操作类型（`wms.app_wms_asn_action_type`，枚举 `DB/WMS/Enum/AsnActionType.php`）：1 到货扫描、2 到货点数、3 收货扫描、4 异常新增、5 异常调整、6 Stow Tag 上架、7 普通上架、8 存草稿、9 标记发货、10 编辑明细、11 重开、12 完成审核、13 退回草稿、14 SLA 调整、15 删除、16 关联、17 取消关联、18 其他、19 进入计费审核、20 自动收货（内部转运）、21 调整收货数量、22 司机签到。

### 2.7 费用关联表: app_wms_asn_fee

| 字段 | 类型 | 说明 |
|------|------|------|
| asn_fee_id | int unsigned | 主键 |
| company_id | int unsigned | 公司ID |
| asn_id | int unsigned | 入库单ID |
| fee_id | int unsigned | 费用ID（→ `wms.app_wms_fee`） |

---

## 3. 状态

### 3.1 入库单主状态（AsnStatus）

枚举 `DB/ERP/Enum/AsnStatus.php`，字典表 `wms.app_wms_asn_status`。

| 值 | 常量 | 说明 |
|----|--------|------|
| 1 | DRAFT | 草稿 |
| 2 | IN_TRANSIT | 运输中 |
| 3 | OPEN | 已开放（整柜司机签到后） |
| 4 | IN_PROGRESS | 收货中 |
| 5 | BILLING_AUDIT | 计费审核 |
| 6 | COMPLETED | 已完成 |

### 3.2 明细状态

枚举有两处，值相同：`DB/WMS/Enum/AsnDetailStatus.php`（OPEN / IN_PROGRESS / CLOSED）和 `DB/ERP/Enum/AsnStatus.php` 里的 DETAIL_* 常量。

| 值 | 常量 | 说明 |
|----|--------|------|
| 1 | OPEN | 未关闭 |
| 2 | IN_PROGRESS | 进行中。app.gaatu.com 里没有写入 2 的代码，查询时和 1 一起当"未关闭"；生产只有 10 行，最后更新于 2026-03 |
| 3 | CLOSED | 已关闭 |

明细关闭的时机：

- 上架后 `已上架 + 已关联 = 预期` 且关联的增值服务或转运已把货拿走（`Application/ShipSage/WMS/Repositories/StowTagPutAwayRepository.php`）。
- 异常调整后预期数量为 0，或等于已上架数量（WMS `AsnRepository::storeByDetailExceptionAdjust`）。
- 仓库手动关闭（WMS 接口 `update.by-detail-exception`）。
- 关联的增值服务或转运作业完成后自动关闭（`store.by-close-asn-detail-from-link`，IT-16752）。
- sgy2 入库单收货扫描时直接关闭。

### 3.3 状态流转

```mermaid
flowchart TD
    D[草稿 1] -->|客户标记发货 / 快递件定时任务按轨迹自动标记| T[运输中 2]
    T -->|整柜：司机签到匹配柜号| O[已开放 3]
    T -->|到货扫描| P[收货中 4]
    O -->|到货扫描| P
    P -->|完成：普通入库单| B[计费审核 5]
    P -->|完成：公司 1/2 且有 SCM 订舱收货时间| C[已完成 6]
    B -->|ADMIN 审核费用| C
    B -->|重开| P
    C -->|重开| P
    P -->|ADMIN 退回草稿| D
```

各步由谁触发：

| 流转 | 触发 | 代码 |
|---|---|---|
| 草稿 → 运输中 | 客户在 OMS 标记发货；快递件草稿由每天 02:37 的预测任务按 17Track 轨迹自动标记 | OMS `AsnService::storeByMarkAsShipped`；`WMS/Repositories/ForecastRepository.php` 的 `getUpdateAsns` |
| 运输中 → 已开放 | 司机签到，按柜号匹配运输中的入库单（只有整柜走这一步） | `Business/BIZ/Repositories/Base/DriverCheckInBaseRepository.php` |
| 运输中 / 已开放 → 收货中 | 仓库到货扫描 | WMS `AsnRepository::storeByPreReceivingScan` |
| 收货中 → 计费审核 / 已完成 | 仓库点"完成"或"部分到货完成" | WMS `AsnRepository::storeByComplete`、`storeByPartialDelivery` |
| 计费审核 → 已完成 | ADMIN 列表"Approve Fees"（只对状态 5 可点） | ADMIN `AsnService::storeByApproveFee` → `BIZ/Base/AdditionalBaseRepository::storeByApproveFee` |
| 计费审核 / 已完成 → 收货中 | 重开（见 §6.6） | WMS `AsnRepository::storeByReopen`；ADMIN / OE `update.by-reopen` |
| → 草稿 | ADMIN 退回草稿（前端在状态 ≤ 收货中时可点），删除明细；关联了增值服务或转运的不能退 | ADMIN `AsnRepository::updateByEditStatus` |

---

## 4. 系统架构

### 4.1 层级结构

```
WMS AsnController（HTTP 入口 /api/shipsage/wms/asns）
    ↓
WMS AsnService（按 api 参数分发，只做编排）
    ↓ rs()
ShipSage/WMS/AsnRepository（业务仓储，继承 BIZ 的 AsnBaseRepository）
BIZ/AsnRepository（列表关联、组装，跨端共用）
BIZ/Base/AsnBaseRepository（标记发货、生成盘点、关闭关联明细等共用逻辑，连接 WMS）
    ↓ rs()
DB/WMS/Asn*Repository（一表一类的表镜像，如 WMS/Asn、WMS/AsnDetail）
```

OMS、ADMIN、OE、SCM 各有自己的 AsnController / AsnService，分别服务客户、运营、OEM 合作方门户和供应商。

### 4.2 关键组件

路径前缀均为 `app/Modules/`。

| 组件 | 路径 | 说明 |
|------|------|------|
| AsnController | Application/ShipSage/WMS/Http/Controllers/ | WMS 入口 |
| AsnService | Application/ShipSage/WMS/Services/ | WMS 接口分发 |
| AsnRepository | Application/ShipSage/WMS/Repositories/ | WMS 业务逻辑（到货、收货、完成、重开等） |
| AsnBaseRepository | Business/BIZ/Repositories/Base/ | 共用逻辑，连接 WMS、表 app_wms_asn |
| AsnRepository / AsnService | Business/BIZ/Repositories/、Business/BIZ/Services/ | 列表关联组装、关联增值服务和转运 |
| AsnFeeRepository | Business/BIZ/Repositories/Fees/ | 入库费计算 |
| AsnController / AsnService | Application/ShipSage/OMS/ | 客户建单、标记发货、上传 |
| AsnController / AsnService | Application/ShipSage/ADMIN/ | 运营：审核费用、重开、退回草稿、SLA 调整、调整收货数量 |
| Logistics/ASNController | Application/ShipSage/ADMIN/ | 旧版（version 1）入库单的重开等 |
| AsnController / AsnService | Application/ShipSage/OE/ | OEM 合作方门户查看、重开 |
| AsnService / AsnRepository | Application/ShipSage/SCM/ | 供应商订单生成入库单 |
| AsnV2Repository | Version/V202206/Repositories/ | 开放 API 建单 |
| AsnStatus | DB/ERP/Enum/ | 主状态枚举 |
| AsnDetailStatus、AsnActionType 等 | DB/WMS/Enum/ | 明细状态、操作类型、送货方式、运输方式、照片和附件类型 |
| DockAppointmentScheduleController | Application/ShipSage/WMS/Http/Controllers/、ADMIN/Http/Controllers/Logistics/ | 码头预约 |
| ReceivingController / ReceivingService | Application/ShipSage/WMS/ | 旧版（ERP headway）收货，接口文档已标 deprecated |

---

## 5. API 接口

### 5.1 WMS 入库单接口

HTTP 入口：`/api/shipsage/wms/asns`，用 `api` 参数选分支。接口清单来自 `Application/ShipSage/WMS/Services/AsnService.php` 的 `index` / `show` / `store` / `update` / `destroy`。

> 注意：代码内部用 `rs('ShipSage/WMS/Asn', ...)` 调的是**仓储** `Application/ShipSage/WMS/Repositories/AsnRepository.php`，不是这里的 Service。两者的 api 分支大部分同名但不完全相同（见 §5.2）。

#### GET 列表查询

| API | 说明 |
|-----|------|
| index.by-list | 入库单列表 |
| index.by-detail-exception | 异常明细 |
| index.by-detail-receiving | 收货明细 |
| index.by-detail-receiving-location | 收货库位 |
| index.by-detail-receiving-scan-lot-attrs | 收货扫描批次属性 |
| index.by-detail-receiving-scan-list | 收货扫描列表 |
| index.by-detail-receiving-product | 收货产品（含待上架数 = 已收 − 已上架 − 已关联） |
| index.by-detail-receiving-inventory | 收货库存 |
| index.by-detail-receiving-inventory-list | 收货库存列表 |
| index.by-detail-receiving-stow-tags | 收货 Stow Tag |
| index.by-detail-pre-receiving-asn | 到货扫描用的入库单 |
| index.by-detail-pre-receiving-scan | 到货扫描记录 |
| index.by-detail-pre-receiving-count | 到货点数记录 |
| index.by-detail-docs | 附件 |
| index.by-detail-general-photo | 照片 |
| index.by-detail-linked-qty | 已关联数量 |
| index.by-auto-receiving | 自动收货（内部转运） |
| index.by-palletize | 打托 |
| index.by-print-palletize | 打印托盘标 |
| index.by-check-tracking-number | 按追踪号判断是入库单还是退货 |
| index.by-drop-to-buttons | 下拉按钮 |
| index.by-incomplete-products | 未收完的产品（预期 > 已收且明细未关闭），分批到货和重开用 |
| index.by-detail-putaway-history | 上架记录页 |

#### GET 单条查询

| API | 说明 |
|-----|------|
| show.by-manifest | 货件清单 |
| show.by-unicargo-company | 是否 Unicargo 公司（是则收货必须扫 Stow Tag） |
| show.by-lot-management-company | 是否批次管理公司 |
| show.by-link-events | 关联的增值服务、转运 |
| show.by-detail-receiving-putaway-history | 单个明细的上架历史 |
| show.by-asn-internal-info | 入库单内部信息 |
| show.by-asn-dock-appointment-info | 码头预约信息（`Production.dock_appointment.headway_id = asn_id`） |

#### POST 创建 / 操作

| API | 说明 |
|-----|------|
| store.by-pre-receiving-scan | 到货扫描（入库单 / 退货 / 未知三类；入库单首次扫描置为收货中） |
| store.by-pre-receiving-count | 到货点数（托数、散箱数，至少一张照片） |
| store.by-get-receiving-location | 校验收货库位并返回库位ID（不写库） |
| store.by-receiving-scan | 收货扫描 |
| store.by-upload-doc | 上传附件 |
| store.by-detail-exception-add | 异常新增 SKU |
| store.by-detail-exception-adjust | 异常调整数量 |
| store.by-complete | 完成 |
| store.by-close-asn-detail-from-link | 关联的增值服务或转运作业后关闭明细 |
| store.by-auto-receiving | 内部转运自动收货 |
| store.by-inventory-content | 库存内容 |
| store.by-adjust-receive-inventory | WMS 仓储层没有这个分支，调用会走到占位方法返回 `TODO.`；实际可用的是 ADMIN 同名接口 |
| store.by-duplicate-receive | 重复收货 |
| store.by-asn-manifest-pre-receiving-count | 用 DWS 扫描数据回写已收箱数（定时任务也调用） |
| store.by-manage-palletize | 管理打托 |
| store.by-take-photo | 拍照（计费审核、已完成后不能再改，IT-16695） |
| store.by-delete-photo | 删除照片（同上） |
| store.by-partial-delivery | 部分到货完成 |
| store.by-reopen | 重开 |
| store.by-generate-asn-cc | 对选定明细生成入库盘点 |

#### PUT 更新

| API | 说明 |
|-----|------|
| update.by-detail-exception | 手动关闭明细（状态置 3，记关闭人和时间） |

#### DELETE

`destroyByDefault` 是占位方法，直接返回 `TODO.`，WMS 端没有删除入库单的功能。客户删除走 OMS `store.by-batch-destroy`，运营删除走 ADMIN `store.by-batch-destroy`。

### 5.2 WMS 仓储层分支

`Application/ShipSage/WMS/Repositories/AsnRepository.php` 的方法，供 Service 和其他模块通过 `rs('ShipSage/WMS/Asn', ...)` 调用。和 Service 不同的分支：

| 分支 / 方法 | 说明 |
|-----|------|
| index.by-list-filter（indexByListFilter） | 列表过滤条件 |
| index.by-list（indexByList） | 列表数据，需传入 list-filter 的结果 |
| index.by-list-associate / index.by-list-assemble | 关联、组装（Service 实际调的是 BIZ/Asn 的同名分支） |
| index.by-api-v202206（indexByApiV202206） | 开放 API 查询 |
| store.by-action | 写操作日志（ADMIN、OMS 都通过它记日志） |

收货、到货、完成、重开等方法名与 §5.1 一一对应，如 `storeByReceivingScan`、`storeByPreReceivingScan`、`storeByGetReceivingLocation`、`storeByComplete`、`storeByPartialDelivery`、`storeByReopen`。

### 5.3 其他端的入库单接口

| 端 | 入口 | 主要分支 |
|---|---|---|
| OMS（客户） | `/api/shipsage/oms/asns` | store.by-draft、store.by-mark-as-shipped、store.by-upload、store.by-link-events、store.by-batch-destroy、update.by-edit |
| ADMIN（运营） | `/api/shipsage/admin/asns` | store.by-approve-fee、store.by-adjust-receive-inventory、store.by-batch-destroy、update.by-edit-status（退回草稿）、update.by-edit-sla、update.by-reopen |
| ADMIN 旧版 | `/api/shipsage/admin/logistics/asns` | update.by-reopen、update.by-reschedule（version 1） |
| OE（OEM 合作方门户） | `/api/shipsage/oe/asns` | 查询类、update.by-edit-status；前端有重开对话框 |
| 开放 API | Version/V202206 | 建单、查询（可按 reference_order_number 查） |

---

## 6. 业务流程

### 6.1 标准流程

```
1. 客户建单（草稿 1）
   来源：OMS 页面建单或上传、开放 API、SCM 供应商订单、内部转运自动生成（直接为运输中）
   ↓
2. 标记发货 → 运输中（2）
   货件清单按 SKU 汇总生成明细；海运整柜必须填 MBL 和船公司
   ↓
3. 整柜：司机签到匹配柜号 → 已开放（3），并写入 SLA 计划时间
   其他：跳过此步
   ↓
4. 到货扫描 → 收货中（4），记录到货人、到货时间，写 SLA 计划时间
   到货点数：点托数和散箱数、拍照
   ↓
5. 收货扫描（扫收货库位 → 扫产品 → 输入数量，可链 Stow Tag）
   每次扫描调用 WMS 接口在收货库位生成库存，已收数量累加
   ↓
6. 上架（Stow Tag 上架或普通上架），已上架数量累加，满足条件的明细关闭；每次 Stow Tag 上架重算一次入库费
   ↓
7. 完成：前置条件是 状态 = 收货中、有到货点数记录、所有明细已关闭
   计算入库费 → 计费审核（5）；首次完成时写实际完成时间并生成入库盘点
   公司 1 / 2 且在 SCM 订舱里有收货时间的，直接到已完成（6）
   ↓
8. ADMIN 审核费用（Approve Fees）→ 已完成（6）
   ↓
9. 已完成的 version 2 入库单由计费任务扣入库费
```

### 6.2 到货扫描与到货点数（Pre-Receiving）

货到仓时做，不是到货前的预确认。

- **到货扫描**（`store.by-pre-receiving-scan`）：扫追踪号，选类型（入库单 / 退货 / 未知）。选入库单时校验追踪号属于所选入库单（只在运输中、已开放、收货中的入库单里找），写到货扫描记录和照片，首次扫描把入库单置为收货中。选退货时直接建退货单（见退货文档）。
- **到货点数**（`store.by-pre-receiving-count`）：录托数、散箱数、柜号、柜型，至少一张照片。完成入库单前必须有到货点数记录。

### 6.3 收货扫描（Receiving）

```
1. 扫收货库位：必须先做过到货扫描；库位必须是当前仓的收货库位；同一入库单只能用一个收货库位
2. 扫产品条码，输入数量；Unicargo 公司必须扫 Stow Tag
3. 校验：每次数量不能超过 预期 − 已收
4. 调用 WMS 接口（wms.shipsage.com /api/inventorys/receivings）在收货库位生成库存并写库存日志、批次库存
5. 明细已收数量累加
（sgy2 入库单不生成库存，改为把对应 Y2 订单置为已打包，明细直接关闭）
```

接口本身不校验入库单状态，靠"必须先到货扫描、扫收货库位"来保证是在收货中做。

### 6.4 异常处理

两种操作，都要填说明、拍照，直接生效，没有审核环节：

- **异常新增**（`store.by-detail-exception-add`）：清单里没有的 SKU，新增一行明细，`extra = 1`，`qty_original = qty_expected = 新增数量`。
- **异常调整**（`store.by-detail-exception-adjust`）：录入多到、少到、残次数量。
  - 新预期 = 原预期 + 多到 − 少到 − 残次，不能小于已收、已上架数量。
  - 残次数量累计；多到、少到数量按"新预期 + 累计残次"与原始数量的差重算。
  - 新预期为 0 或等于已上架数量时明细关闭。
  - 有残次时发邮件通知。
  - 每次调整记一行 `app_wms_asn_detail_adjust`。

### 6.5 分批到货（部分到货完成）

货没到齐但要先结单时用（`store.by-partial-delivery`，2026-09 上线）：

- 前置条件：状态是收货中；所有明细 已收 = 已上架；有到货点数记录。不要求明细全部关闭。
- 和完成一样计算入库费、进入计费审核（或按 §6.1 第 7 步直接已完成），另把 `partial_delivery` 置 1。
- 发邮件给 success@gaatu.com，列出未收完的产品。

### 6.6 重开

| 入口 | 条件 | 做什么 |
|---|---|---|
| WMS `store.by-reopen` | 状态是计费审核或已完成；还有未收完的产品（预期 > 已收且明细未关闭） | 状态回收货中，`is_reopen = 1`、`partial_delivery = 0`，清空实际完成时间，按当前时间重算 SLA 计划完成时间，记重开日志，邮件通知 success@gaatu.com |
| ADMIN / OE `update.by-reopen` | 必须选要重开的 SKU；前端在状态 ≥ 收货中时可点，后端不再校验状态和未收完 | 状态回收货中，选中的已关闭明细重新打开，记重开日志 |

重开后再次完成时 `is_reopen` 清 0。生产目前（2026-12-01）没有处于重开中的入库单，有 6 条以部分到货完成。

### 6.7 关联增值服务和转运

客户可以把在途入库单里的货预先关联给增值服务（可多个，IT-15495）或转运，关联数量记在 `qty_linked`。待上架数 = 已收 − 已上架 − 已关联；对方作业把货拿走后，满足条件的明细自动关闭（IT-16752）。关联了增值服务或转运的入库单不能退回草稿。

### 6.8 照片和上架记录

- 照片在计费审核、已完成之前可以增删（IT-16695）。
- 入库单详情有"上架记录"页（`index.by-detail-putaway-history`），可对选定明细生成入库盘点（`store.by-generate-asn-cc`）。

---

## 7. 关键业务规则

### 7.1 数量关系

- **qty_expected**：标记发货时 = Σ(每箱数量 × 箱数)；异常调整后 = 原预期 + 多到 − 少到 − 残次。
- **qty_received**：每次收货扫描累加，单次不能超过 预期 − 已收。
- **待上架** = qty_received − qty_put_away − qty_linked。
- **明细关闭**：qty_put_away + qty_linked = qty_expected（且关联的作业已拿货）。
- 代码里没有 `qty_received = qty_expected + qty_additional − qty_missing − qty_defective` 这个等式；类似的公式算的是新预期数量。

### 7.2 状态控制

没有集中的状态机，每个接口自己校验：

- 完成、部分到货完成：只能从收货中。
- 重开：WMS 端只能从计费审核或已完成，且有未收完的产品；ADMIN / OE 端见 §6.6。
- 审核费用：ADMIN 前端只对计费审核开放。
- 照片增删：计费审核、已完成后不能改。
- 退回草稿：关联了增值服务或转运的不能退。
- 已完成不是终点，可以重开。
- 计费审核不是必经：公司 1（Gaatu）、2（ShipSage）的入库单，如果在 SCM 订舱（`scm.jootop.com` 的 `booking_headway.headway_sn = asn_id` → `booking.receive_time`）里有收货时间，完成时直接到已完成（WMS `AsnRepository::getBookingReceiveTime`）。

### 7.3 FBA 相关

主表有 `fba_shipment_id`，由客户填写（开放 API 可传）。代码里没有自动同步 FBA 货件状态或处理 FBA 标签要求的逻辑。

---

## 8. 与其他模块的关系

### 8.1 订单和上游来源

入库单的来源：

- 客户在 OMS 建单或上传（`Application/ShipSage/OMS/Services/AsnService.php` 的 `storeByDraft`、`storeByUpload`）
- 开放 API（`Version/V202206/Repositories/AsnV2Repository.php`）
- SCM 供应商订单（`Application/ShipSage/SCM/Repositories/AsnRepository.php`）
- 内部转运自动生成，直接为运输中（`Business/BIZ/Repositories/Base/Transfer/InternalRepository.php`）
- Eccang、Unicargo 对接另有入库单同步的定时任务（是否会新建入库单没有逐个核实）

sgy2（handling unit 4）入库单的清单对应 Y2 订单，收货时把订单置为已打包。

### 8.2 库存

- 库存在**每次收货扫描**时生成（在收货库位），不是完成时一次性入库；上架时移到存储库位。
- 支持批次管理（`app_wms_asn_detail_attr`、lot 系列表）和库位管理。
- 完成入库单时首次生成入库盘点。

### 8.3 计费模块

- 完成（含部分到货完成）时计算入库费（`BIZ/Fee` 的 `store.by-calc-asn-fees` → `Business/BIZ/Repositories/Fees/AsnFeeRepository.php`），按客户及其上级 OEM 公司的入库费、杂费报价计算，写入 `wms.app_wms_fee` 并用 `app_wms_asn_fee` 关联；Stow Tag 上架时也会重算。
- 扣费：计费任务只取**已完成**、version 2、更新时间落在计费区间的入库单（`Application/ShipSage/OMS/Repositories/Fees/FeesRepository.php` 的 `getAsns`，`ReceivingFeesRepository::calcReceivingFeeForNewAsn`）。所以计费审核中的入库单不扣费，ADMIN 审核费用后才扣。
- 公司 1 的、在 SCM 订舱里的入库单不收入库费；客户自营仓（4PL Lite 名单）的入库单不收入库费。
- 计费审核超过 24 小时的入库单可以在列表里筛出来（BIZ `AsnRepository` 的 `is_billing_audit_exceed`）。

### 8.4 码头预约

- 预约记录在 `Production.dock_appointment`，`headway_id` 存入库单ID，时段在 `dock_appointment_schedule`。
- 海运整柜入库单的预计到达日期，每天由预测任务用码头预约日期更新。

---

## 9. 相关枚举

### 9.1 库存操作类型（InventoryActionType）

枚举 `Application/ShipSage/WMS/Enum/InventoryActionType.php`，字典表 `wms.app_wms_inventory_action_type`。

| 值 | 常量 | 说明 |
|----|--------|------|
| 1 | ASN_RECEIVING | 入库收货 |
| 2 | RETURN | 退货 |
| 3 | ORDER_SHIPMENT | 订单发货 |
| 4 | TRANSFER_SHIPMENT | 转运发货 |
| 5 | ADJUSTMENT | 调整 |
| 6 | RELABEL_CHANGE_SKU | 换标改 SKU |
| 7 | ASSEMBLY | 组装 |
| 8 | SPLIT | 拆分 |
| 9 | DISPOSAL | 销毁 |

---

## 10. 数据库连接

- **Connection**：WMS
- **数据库**：wms
- **主表**：app_wms_asn
- **关联表**：见 §2.1，`app_wms_asn*` 共 37 张
- 码头预约表在 Production 库（ERP 连接），SCM 订舱表在 scm.jootop.com

---

## 11. 开发注意事项

### 11.1 调用方式

前端和其他系统走 HTTP：

```
GET  /api/shipsage/wms/asns?api=index.by-list&warehouse_id=...
GET  /api/shipsage/wms/asns/{asn_id}?api=show.by-manifest
POST /api/shipsage/wms/asns  { api: store.by-receiving-scan, asn_id, location_id, code, data: [{ asn_detail_id, product_id, input_qty }], stow_tag, link_stow_tag }
```

代码内部用 `rs()` 时调的是仓储：

```php
// 查单个入库单（表镜像）
$asn = $this->rs(
    'WMS/Asn',
    'show',
    [
        'api'        => 'show.by-default',
        'company_id' => false,
        'item_id'    => $asnId,
    ]
);

// 调 WMS 业务仓储的分支
$items = $this->rs(
    'ShipSage/WMS/Asn',
    'index',
    [
        'api'    => 'index.by-incomplete-products',
        'asn_id' => $asnId,
    ]
);
```

### 11.2 注意事项

1. 所有参数使用 snake_case。
2. `company_id` 由 BaseRepository 自动按当前公司过滤；跨公司查询（仓库、运营场景）要传 `'company_id' => false`。
3. 状态校验分散在各接口里（见 §7.2），改流程时要逐个接口看。
4. 库存在收货扫描时生成，不在完成时；完成只算费、改状态、生成盘点。
5. `version = 1` 的旧入库单走 ADMIN Logistics 和 ReceivingController 那套旧代码，新需求不要参考。

---

## 12. 附录

### 12.1 相关文档

- [ShipSage WMS 全景分析](./ShipSage_WMS_全景分析.md)
- [ShipSage 订单模块](./ShipSage_订单模块系统文档.md)
- [ShipSage WMS 库存移动引擎深度分析](./ShipSage_WMS_库存移动引擎深度分析.md)
- [ShipSage Billing 系统文档](./ShipSage_Billing_系统文档.md)
- [ShipSage Transfer 模块](./ShipSage_Transfer_模块系统分析报告.md)

### 12.2 相关控制器

- WMS AsnController：仓库作业
- OMS AsnController：客户建单
- ADMIN AsnController：运营审核、重开
- OE AsnController：OEM 合作方门户
- WMS DockAppointmentScheduleController、ADMIN Logistics/DockAppointmentScheduleController：码头预约
- WMS ReceivingController：旧版收货，已标 deprecated

### 12.3 相关 Service

- WMS / OMS / ADMIN / OE / SCM 的 AsnService
- BIZ AsnService：跨端共用
- BIZ InventoryService：库存操作
- WMS ReceivingService：旧版收货

### 12.4 相关定时任务（`app/Console/Kernel.php`）

| 命令 | 频率（洛杉矶时间） | 作用 |
|---|---|---|
| shipsage:wms:forecast:asn:update.by-asn-data | 每天 02:37 | 更新预计到达日期；快递草稿按轨迹自动标记发货 |
| shipsage:wms:forecast:asn:store.by-notice | 每天 02:57 | 入库单提醒邮件 |
| shipsage:wms:asn:store.by-asn-manifest-pre-receiving-count | 每 5 分钟 | 用 DWS 扫描数据回写已收箱数、散箱数 |
| shipsage:close-useless-asn | 每天 05:20 | 关闭旧版（ERP headway）里没有到货记录的入库单 |
