# ShipSage Return（退货）模块系统分析报告

> 2026-12-01 已按代码（app.gaatu.com 2026-11-24 版，HEAD 8168ecd7）和生产只读库逐条核对并改正正文，依据见 `核查记录-20261201/04-退货.md`。
>
> 仍未核实的事项：
>
> - 退货来源"买家 / FBA / 第三方"的业务含义。代码里它只是仓库扫描时选的标签（也可来自客户上传），用于选退货费单价，没有和 FBA 系统的对接；三类各指什么场景没有问业务方。
> - 退货上架写库存时 WMS 端（wms.shipsage.com）的处理，以及 2026-11 的"退货上架库存推送 WMS webhook"（IT-16850）具体改了什么，没有逐行读。
> - `Production` 库里也有一张 `app_oms_return`（约 14.8 万行）和 `app_oms_return_detail`。代码读写的是 `app.shipsage.com` 里的那张；Production 那份是什么、是否还在更新没有查。写查询时注意别连错库。

---

> 文档版本: 1.1
> 生成日期: 2026-03-17；修订日期: 2026-12-01
> 作者: dennis.he
> 用途: 需求分析参考

---

## 1. 模块概述

**Return（退货）** 管理退回仓库的包裹：仓库扫描建退货单、验货定品质、按品质上架，认不出归属的进入"失物招领"等客户认领（索赔），最后按退货费报价收费。数据在 `app.shipsage.com` 库，WMS 作业，OMS 客户查看和认领，ADMIN 审批认领。

**退货单在仓库扫描包裹时才建立**，不是从退货授权（RA）开始。扫描时按追踪号依次去匹配：客户在 OMS 买的退货面单 → 原出库面单 → 退货授权 → 客户上传的退货预报。匹配到就归到对应客户；都匹配不到就挂在公共公司 1000 下，作为"未认领"等客户认领。

### 1.1 核心功能

- 退货扫描建单（WMS 退货扫描页、PDA，或入库单的到货扫描里选"退货"）
- 退货面单（客户在 OMS 为订单买退货面单）
- 验货：逐件扫描、定品质（condition）、拍照、打印退货标签
- 上架：按退货标签条码上架，全新进库位，隔离 / 暂存进 Gaylord
- 认领（索赔）：客户在 OMS 认领未知归属的物品 → ADMIN 审批 → 仓库按认领结果重新验货上架
- 超期处理：未认领或审批超 7 天，未认领物品改为销毁
- 退货预报上传（客户提前上传追踪号和 SKU），带状态和 90 天过期
- 退货费计算（已处理的退货单）

### 1.2 退货来源（ReturnFrom）

枚举 `DB/APP/Enum/ReturnFrom.php`，字典表 `app_oms_return_from`。

| 值 | 常量 | 名称 |
|----|--------|------|
| 1 | BUYER | Buyer |
| 2 | FBA | FBA |
| 3 | THIRD_PARTY | Third Party |

来源在扫描时由仓库选，匹配到退货面单、原出库面单或退货授权时默认为 1，客户上传的退货预报自带来源。退货费按来源取不同单价（报价项前缀 `buyer_` / `fba_` / `3rd_`）。现网还有 43 条来源为 0 的历史数据。

---

## 2. 数据结构

### 2.1 核心表关系

```
app_oms_return（退货主表）
├── app_oms_return_detail（明细，验货时逐件写入）
│   └── app_oms_return_detail_images（明细照片）
├── app_oms_return_put_away_detail（上架明细，带 return_id 和 return_detail_id）
├── app_oms_return_action（操作日志）
├── app_oms_return_claim（认领记录，每次认领一条）
│   └── app_oms_return_claim_detail（认领明细，按 return_detail_id 对应）
└── upload_id → app_oms_return_upload（客户上传的退货预报）
                └── app_oms_return_upload_detail（预报明细）

app_oms_return_shipping_label（退货面单，按 tracking_number 与退货单匹配，没有外键）
```

字典表：`app_oms_return_status`（4 行）、`app_oms_return_claim_status`（7 行）、`app_oms_return_from`（3 行）、`app_oms_return_action_type`（8 行）、`app_oms_return_shipping_label_status`（2 行）、`app_oms_return_upload_status`（4 行）。品质字典在 `wms.inventory_condition_type`。

### 2.2 主表: app_oms_return

| 字段 | 类型 | 说明 |
|------|------|------|
| return_id | int unsigned | 主键 |
| company_id | int | 公司ID；认不出归属时为公共公司 1000 |
| warehouse_id | int | 仓库ID（WMS 仓库ID） |
| tracking_number | varchar(100) | 追踪号（显示时会做规范化，原始值仍保留，IT-14847） |
| upload_id | int | 匹配到的退货预报ID |
| return_from_id | tinyint(1) | 退货来源 |
| return_status_id | tinyint(1) | 退货状态 |
| claim_status_id | tinyint(1) | 认领状态 |
| claim_status_id_first | tinyint(1) | 建单时的认领状态（1 = 扫描时已认出归属，2 = 未认出） |
| trx_id | varchar(100) | 原订单ID |
| ra_id | int | 退货授权ID（`Production.GT_ReturnAuthorization`） |
| full_return | int | 是否全部退回 |
| is_reviewed | int | 客户是否已查看（OMS `update.by-is-reviewed` 写） |
| shipping_cost | double | 退货运费（来自退货面单运费或退货授权） |
| shipping_cost_paid_by | varchar(100) | 运费承担方：`Gaatu` 或 `Buyer` |
| reason_code | varchar(255) | 退货原因 |
| expired_time | timestamp | 扫描建单时间 + 7 天 |
| scheduled_start_time | timestamp | SLA 计划开始时间 |
| scheduled_finish_time | timestamp | SLA 计划完成时间 |
| actual_start_time | timestamp | 实际开始时间（扫描时间） |
| actual_finish_time | timestamp | 实际完成时间（认领审批通过时清空） |
| notes | text | 备注 |
| expected_completion_date | timestamp | 预期完成日期（仓库 KPI 用） |

**审计字段**：hidden, disabled, deleted, deleted_at, created_at, created_by, updated_at, updated_by

### 2.3 明细表: app_oms_return_detail

| 字段 | 类型 | 说明 |
|------|------|------|
| return_detail_id | int unsigned | 主键 |
| company_id | int | 公司ID（认不出的物品为 1000） |
| return_id | int | 退货单ID |
| catalog_id | int | 产品ID |
| customer_sku | varchar(100) | 客户SKU |
| fnsku | varchar(100) | FNSKU |
| sku | int | SKU ID；认不出的物品为空 |
| lpn | varchar(100) | LPN（License Plate Number），来自客户上传的退货预报，不是库位号；现网只有 44 行有值 |
| qty | int | 数量 |
| serial_number | varchar(255) | 验货时打印的退货标签条码，上架时扫它 |
| return_label_url | varchar(255) | 退货标签文件地址 |
| condition_id | int | 品质（见 §3.4） |
| vas_task_id | int | 增值服务任务ID；现网没有任何一行大于 0 |
| put_away_id | int | 最近一次上架记录ID |
| verify_qty | int | 验货数量（写入时与 qty 相同） |
| put_away_qty | int | 已上架数量 |
| is_open | tinyint(1) | 1 = 待上架；0 = 已上架完，或品质为销毁、未认领不需上架 |
| is_virtual | tinyint(1) | 是否虚拟SKU（认不出的物品挂在公共公司的虚拟SKU下） |
| virtual_barcode | varchar(100) | 虚拟条码 |
| slip_barcode | varchar(100) | 随货单据条码 |
| scan_barcode | varchar(100) | 扫到的产品条码 |
| reason_code | varchar(100) | 原因代码 |
| notes | varchar(500) | 备注 |

验货过程中明细的 `disabled = 1`，点"完成"后统一置 0。

### 2.4 退货面单表: app_oms_return_shipping_label

| 字段 | 类型 | 说明 |
|------|------|------|
| shipping_label_id | int unsigned | 主键 |
| company_id | int | 公司ID |
| warehouse_id | int | 退回仓库ID |
| tracking_number | varchar(100) | 追踪号 |
| trx_id | varchar(100) | 原订单ID |
| agency_id | int | 面单代理 |
| package_type_id | int | 包裹类型ID |
| carrier | varchar(100) | 承运商 |
| service_code | varchar(100) | 渠道 |
| service_name | varchar(100) | 渠道名称 |
| label_url | varchar(500) | 面单地址 |
| label_img | varchar(500) | 面单图片 |
| pre_paid | tinyint(1) | 是否预付 |
| shipping_fee_original | decimal(12,2) | 原始运费 |
| shipping_fee | decimal(10,2) | 运费 |
| shipping_fee_detail / shipping_fee_estimated / shipping_fee_detail_estimated | varchar(500) / decimal / json | 运费明细、预估运费及明细 |
| length_in / width_in / height_in / weight_lb / weight_oz | double | 尺寸重量 |
| sender / street1 / street2 / phone | varchar(500) | 寄件人、地址、电话（加密存储） |
| city / state / country / zip_code | varchar | 地址 |
| notes | text | 备注 |
| status_id | tinyint(1) | 1 Created、2 Cancelled |

### 2.5 认领表: app_oms_return_claim

| 字段 | 类型 | 说明 |
|------|------|------|
| claim_id | int unsigned | 主键 |
| company_id | int | 认领的客户公司ID |
| return_id | int | 退货单ID |
| claim_status_id | tinyint(1) | 认领状态（写入时为 6 待审批；上架完成置 3；超期置 5） |
| notes | text | 备注 |

每次认领新建一条；被拒后再认领是另一条。认领明细在 `app_oms_return_claim_detail`（claim_id、return_detail_id、customer_sku、sku、fnsku、lpn、qty）。

### 2.6 操作日志表: app_oms_return_action

| 字段 | 类型 | 说明 |
|------|------|------|
| action_id | int unsigned | 主键 |
| company_id | int | 公司ID |
| action_type_id | int | 操作类型 |
| return_id | int | 退货单ID |
| return_detail_id | int | 明细ID |
| notes | varchar(500) | 备注 |

操作类型（`app_oms_return_action_type`）：1 Created、2 Scanned、3 Verified、4 Claimed、5 Approval Agree、6 Approval Reject、7 Processed、9 SLA Adjustment。认领时间 / 认领人、审批时间 / 审批人都从这张表的 4、5 类记录取，不是主表字段。

### 2.7 退货预报上传表: app_oms_return_upload

| 字段 | 类型 | 说明 |
|------|------|------|
| upload_id | int unsigned | 主键 |
| company_id | int | 公司ID |
| tracking_number | varchar(100) | 追踪号 |
| return_from_id | tinyint | 退货来源 |
| reference_id | varchar(100) | 参考ID |
| return_action | varchar(50) | 客户希望的处理方式（现网绝大多数是 Putaway，其次 Disposal） |
| upload_status_id | tinyint unsigned | 预报状态（见 §3.5，2026-08 新增） |
| expires_at | datetime | 过期时间，默认建单 + 90 天（2026-08 新增） |

---

## 3. 状态

### 3.1 退货状态（ReturnStatus）

枚举 `DB/APP/Enum/ReturnStatus.php`，字典表 `app_oms_return_status`。

| 值 | 常量 | 说明 |
|----|--------|------|
| 1 | SCANNED | 已扫描 |
| 2 | VERIFIED | 已验货，有物品待上架 |
| 3 | PROCESSED | 已处理 |
| 4 | CANCELLED | 已取消 |

### 3.2 认领状态（ReturnClaimStatus）

枚举 `DB/APP/Enum/ReturnClaimStatus.php`，字典表 `app_oms_return_claim_status`。

| 值 | 常量 | 说明 |
|----|--------|------|
| 1 | NO_NEED | 无需认领 |
| 2 | UNCLAIMED | 未认领 |
| 3 | CLAIMED | 已认领 |
| 4 | APPROVED | 已批准。**已停用**：字典表 2026-10-14 标为删除，代码不再写入；现网 3,752 条是 2026-04 之前的历史数据 |
| 5 | REJECTED | 已拒绝。现在只写在认领记录（`app_oms_return_claim`）上，退货主表不再写 5 |
| 6 | PENDING_APPROVAL | 待审批：客户在 OMS 认领后，等 ADMIN 审批（2026-09 新增） |
| 7 | PENDING_PUTAWAY | 待上架：ADMIN 批准后，等仓库重新验货上架（2026-09 新增） |

### 3.3 退货状态流转

```mermaid
flowchart TD
    S[已扫描 1] -->|验货完成，有全新/隔离/暂存物品| V[已验货 2]
    S -->|验货完成，没有需要上架的物品| P[已处理 3]
    V -->|全部上架完| P
    S -->|仓库取消| C[已取消 4]
    V -->|删除全部验货明细| S
    P -->|ADMIN 批准认领：重置为已扫描，重算 SLA| S
```

- **取消**：只有已扫描的退货单能取消，其他状态调用取消接口直接返回、不做处理（WMS `ReturnService::updateByCancel`）。
- **验货完成**（`store.by-verify` 点"完成"）：有品质为全新（1）、隔离（8）、暂存（9）的明细就到已验货，否则直接到已处理并写实际完成时间。
- **上架完**：所有明细 `is_open = 0` 时置为已处理（WMS `ReturnPutAwayRepository::updateReturnStatusIfComplete`）。
- **删除验货明细**（`store.by-verify-batch-destroy`）：删完没有明细时退回已扫描；还有明细时按剩余明细重判是否已处理。
- **已处理不是终点**：ADMIN 批准认领时，如果退货单已有实际完成时间，会把状态重置为已扫描、清空实际完成时间、重算 SLA 计划时间，并删掉原来的仓库 KPI 记录（ADMIN `ReturnService::getClaimSlaReset`）。

### 3.4 品质（condition）

字典表 `wms.inventory_condition_type`，枚举 `DB/WMS/Enum/InventoryConditionType.php`。

| 值 | 名称 | 验货后去向 |
|---|---|---|
| 1 | New 全新 | 待上架，上架到库位 |
| 2 | Open Box 开箱 | 不计入"需要上架"；可放入对应品质的 Gaylord |
| 3 | Used 二手 | 同上 |
| 4 | Customized 定制 | 同上 |
| 5 | Parts 配件 | 同上 |
| 6 | Damaged 破损 | 同上 |
| 7 | Disposal 销毁 | 不上架（`is_open = 0`） |
| 8 | Quarantine 隔离 | 待上架，放入该客户的隔离 Gaylord |
| 9 | Stored 暂存 | 待上架，放入暂存 Gaylord |
| 10 | Unclaimed 未认领 | 不上架（`is_open = 0`），等客户认领 |

### 3.5 退货预报状态（ReturnUploadStatus，2026-08）

枚举 `DB/APP/Enum/ReturnUploadStatus.php`，字典表 `app_oms_return_upload_status`。

| 值 | 常量 | 说明 |
|---|---|---|
| 1 | PENDING | 等待包裹到仓匹配 |
| 2 | MATCHED | 已匹配，生成了退货单 |
| 3 | CANCELLED | 客户在包裹到仓前取消（开放 API V202608） |
| 4 | EXPIRED | 90 天内包裹没到 |

- 只有待匹配的可以改或取消，也只有它会过期；状态只会从 1 变出去，不会变回 1。
- 过期任务 `shipsage:oms:return-upload:store.by-expire-pending` 每天 16:30（洛杉矶时间）把 `expires_at` 已过的待匹配预报置为过期。
- 置为已匹配只发生在**入库单到货扫描里选"退货"**的路径（WMS `AsnRepository::storeInboundReturn`）；WMS 退货扫描页和 PDA 走的 `store.by-scan` 不会把预报置为已匹配。
- 现网（2026-12-01）2026-09-22 之后新建的预报 `expires_at` 都是空的（待匹配 760 条），过期任务只处理 `expires_at` 非空的行，这些预报不会过期。开放 API V202608 建的预报会写 `expires_at`（+90 天），其他入口没有写。

---

## 4. 系统架构

### 4.1 层级结构

```
各端 ReturnController（HTTP 入口）
    ↓
各端 ReturnService（WMS 的 ReturnService 里直接写了大量业务逻辑）
    ↓ rs()
BIZ/ReturnRepository（列表过滤、关联、组装，跨端共用）
各端业务仓储（WMS ReturnRepository / ReturnPutAwayRepository，ADMIN ReturnRepository 等）
    ↓ rs()
DB/APP/OmsReturn*Repository（表镜像，连接 APP）
```

### 4.2 各端分工

| 端 | 组件 | 说明 |
|------|------|------|
| **WMS** | ReturnController、ReturnService | 退货扫描、验货、取消、SLA 日志 |
| **WMS** | ReturnPutAwayController、ReturnPutAwayService / Repository | 按退货标签条码上架 |
| **WMS** | ReturnGaylordInventoryController、Service / Repository | Gaylord 里的退货库存列表和删除 |
| **WMS** | Operation/ReturnController、ReturnService | 运营看板（退货上架、回退） |
| **WMS** | AsnRepository::storeInboundReturn | 入库单到货扫描里选"退货"时建退货单 |
| **OMS** | ReturnController、ReturnService | 客户查看、失物招领、认领、超期处理 |
| **OMS** | ReturnShippingLabelController、Service | 退货面单 |
| **OMS** | ReturnUploadController、Service | 退货预报上传、匹配、过期 |
| **ADMIN** | ReturnController、ReturnService | 退货列表、认领审批、SLA 调整 |
| **ADMIN** | ReturnUploadController、Service | 退货预报查看 |
| **OE** | ReturnController、ReturnUploadController | OEM 合作方门户查看、SLA 调整 |
| **BIZ** | ReturnRepository、ReturnUploadRepository、ReturnUploadService | 跨端共用的查询 |

### 4.3 关键组件

路径前缀均为 `app/Modules/`。

| 组件 | 路径 | 说明 |
|------|------|------|
| WMS/ReturnController | Application/ShipSage/WMS/Http/Controllers/ | WMS 退货入口 `/api/shipsage/wms/returns` |
| WMS/ReturnService | Application/ShipSage/WMS/Services/ | 扫描、验货、取消 |
| WMS/ReturnPutAwayRepository | Application/ShipSage/WMS/Repositories/ | 上架 |
| OMS/ReturnController | Application/ShipSage/OMS/Http/Controllers/ | `/api/shipsage/oms/returns` |
| OMS/ReturnService | Application/ShipSage/OMS/Services/ | 失物招领、认领、超期处理 |
| OMS/ReturnShippingLabelService | Application/ShipSage/OMS/Services/ | `/api/shipsage/oms/return-shipping-label` |
| OMS/ReturnUploadService | Application/ShipSage/OMS/Services/ | `/api/shipsage/oms/return-uploads` |
| ADMIN/ReturnService | Application/ShipSage/ADMIN/Services/ | `/api/shipsage/admin/returns`，认领审批 |
| BIZ/ReturnRepository | Business/BIZ/Repositories/ | 列表查询（BIZ 层没有 ReturnService） |
| BIZ/ReturnUploadService、ReturnUploadRepository | Business/BIZ/Services/、Business/BIZ/Repositories/ | 预报查询、下载 |
| ReturnStatus、ReturnFrom、ReturnClaimStatus、ReturnUploadStatus | DB/APP/Enum/ | 枚举 |

---

## 5. API 接口

### 5.1 WMS（`/api/shipsage/wms/returns`）

来自 `Application/ShipSage/WMS/Services/ReturnService.php`。

| API | 说明 |
|-----|------|
| index.by-list | 退货列表；待上架、待审批的排在前面，附"距销毁还有几天" |
| index.by-inbound-list | 到货列表 |
| index.by-return-detail-put-away | 退货上架明细 |
| index.by-receiving-detail | 验货明细（附认领信息） |
| index.by-transaction-list | 订单列表 |
| index.by-sla-log | SLA 日志：未认领的 48 小时窗口和审批后的新窗口 |
| show.by-view-detail | 查看详情 |
| store.by-scan | 扫描建退货单 |
| store.by-verify | 验货（逐件写明细；type = 2 为"完成"） |
| store.by-verify-batch-destroy | 删除验货明细及照片，并重判状态 |
| store.by-missing-sla | 补齐 2024-12-08 之后缺 SLA 计划时间的退货单（也有同名命令，未排定时任务） |
| store.by-take-photo | 拍照 |
| update.by-cancel | 取消（只对已扫描有效） |

上架（`/api/shipsage/wms/return-put-aways`）：`index.by-scan-barcode`（扫退货标签条码取明细）、`store.by-return-put-away`（上架）。Gaylord 库存（`/api/shipsage/wms/inventory/gaylord`）：`index.by-list`、`store.by-batch-destroy`。

### 5.2 OMS（`/api/shipsage/oms/returns`）

| API | 说明 |
|-----|------|
| index.by-list | 退货列表 |
| index.by-list-detail | 退货明细列表 |
| index.by-lost-found | 失物招领：近 7 天内未认领或被拒的退货 |
| index.by-list-customer-sku | 认领时可选的客户SKU |
| show.by-detail-all | 全部明细 |
| store.by-claim-detail | 客户认领（发起认领） |
| store.by-auto-expire-claim | 超期处理（由定时任务调用） |
| update.by-is-reviewed | 标记已查看 |
| update.by-default | 补订单号；公共公司的退货补了订单号后归到订单所属公司 |

### 5.3 退货面单（`/api/shipsage/oms/return-shipping-label`）

| API | 说明 |
|-----|------|
| index.by-list | 面单列表 |
| show.by-detail | 面单详情 |
| show.by-trx-id | 按订单ID查询 |
| show.by-sku | 按 SKU 查询 |
| store.by-shipping-label | 买退货面单 |
| update.by-cancel | 取消面单（status_id 置 2） |

### 5.4 ADMIN（`/api/shipsage/admin/returns`）

| API | 说明 |
|-----|------|
| index.by-list / index.by-list-detail | 列表、明细（附认领公司、认领 SKU） |
| index.by-return-log | 操作日志 |
| index.by-claim-approval / index.by-claim-approve | 待审批的认领 |
| index.by-return-order-info | 原订单信息 |
| show.by-detail-all | 全部明细 |
| store.by-claim-approve | 批准认领（只有批准，没有驳回） |
| store.by-get-scheduled-finish-time | 计算 SLA 完成时间 |
| update.by-reschedule | 调整 SLA |

### 5.5 退货预报（`/api/shipsage/oms/return-uploads`）

| API | 说明 |
|-----|------|
| store.by-upload | 上传 Excel 预报 |
| store.by-return-upload-batch-destroy | 删除预报 |
| store.by-mark-matched | 置为已匹配（扫描建单时内部调用） |
| store.by-expire-pending | 过期处理（由定时任务调用） |

查询走 BIZ `/api/biz/return-uploads`（index.by-return-upload、index.by-return-upload-detail、index.by-return-upload-download、store.by-order）。

---

## 6. 业务流程

### 6.1 标准流程

```
（可选）客户在 OMS 为订单买退货面单；或客户上传退货预报
   ↓
1. 包裹到仓，仓库扫描追踪号 → 建退货单，已扫描（1）
   按 退货面单 → 原出库面单 → 退货授权 → 退货预报 依次匹配归属
   认出：归到客户，认领状态 1（无需认领）
   认不出：挂在公共公司 1000，认领状态 2（未认领）
   ↓
2. 验货：逐件扫产品条码、选品质、拍照、打印退货标签
   认不出的产品用虚拟SKU，品质记为未认领（10）
   点"完成" → 有全新/隔离/暂存物品则已验货（2），否则已处理（3）
   ↓
3. 上架：扫退货标签条码
   全新 → 扫库位；隔离 → 扫该客户的隔离 Gaylord；暂存 → 扫暂存 Gaylord
   调用 WMS 接口写库存；全部上架完 → 已处理（3）
   ↓
4. 未认领物品进入失物招领，等客户认领（见 6.5）
   ↓
5. 已处理的退货单按退货费报价收费；原订单状态按退回情况更新为"已退货"或"部分签收"
```

### 6.2 退货扫描

```
1. 扫追踪号（或输入订单号、退货授权号），选退货来源
2. 校验后按 6.1 第 1 步的顺序匹配归属
3. 写退货单：已扫描、扫描建单时间 + 7 天写入 expired_time、SLA 计划时间、运费及承担方
4. 写操作日志（2 Scanned）
```

入口有两个：WMS 退货扫描页 / PDA（`store.by-scan`），和入库单到货扫描里选"退货"（WMS `AsnRepository::storeInboundReturn`，只有这条路径会把匹配到的预报置为已匹配）。同一追踪号已有退货单时，到货扫描会拒绝。

产品不在扫描这一步录入，而在验货时录。

### 6.3 验货

```
1. 扫产品条码，系统识别产品；认不出的要拍照
2. 选品质；全新、隔离、暂存要打印并扫退货标签（serial_number），扫错标签会被拒
3. 一个追踪号只能验同一个公司的 SKU（公共公司除外）
4. 写明细（qty = verify_qty），写照片；更新退货单的公司、原因、来源和认领状态
5. 点"完成"：按 3.3 的规则置为已验货或已处理
```

限制：
- 认领待审批（6）的退货单不能验货。
- 已处理的退货单不再接受验货，除非处于认领待上架（7）。
- 认领待上架时，必须扫完所有认领的物品、数量与认领数量一致才能完成；扫到的物品复用原来的未认领明细行，不新增。
- 已扫描之后的退货单如果同时有已识别物品和未认领物品，在未认领物品被认领前不能完成；在已扫描阶段可以先完成，让已识别物品去上架。

### 6.4 上架

1. 扫退货标签条码，找到 `is_open = 1` 的明细；校验退货单在当前仓。
2. 按品质扫目的地：全新扫库位（不能是 ShipBob 区，要满足库位规则）；其他品质扫对应品质的 Gaylord（隔离 Gaylord 条码须含 `QUARANTINE-客户号`，暂存须含 `STORED-0`，隔离和暂存放在仓库的 return 区库位）。
3. 调用 WMS 接口 `/api/inventories/returnputaways` 写库存。
4. 写上架记录和 `app_oms_return_put_away_detail`，明细 `put_away_qty` 累加，满了 `is_open` 置 0。
5. 全部明细关闭 → 退货单已处理；如果认领状态是待上架，同时改为已认领，认领记录也改为已认领，并写 4 Claimed 日志。

### 6.5 认领（索赔）流程（2026-09 上线，IT-15711、IT-16257、IT-16225）

```mermaid
flowchart TD
    U[未认领 2 / 已拒绝 5] -->|客户在 OMS 失物招领认领全部物品| PA[待审批 6]
    PA -->|ADMIN 批准| PP[待上架 7]
    PA -->|7 天内 ADMIN 未处理| X[未认领物品改为销毁；认领记录置为已拒绝；没有剩余未认领物品时退货单认领状态置为无需认领 1]
    PP -->|仓库重新验货，全部销毁| CL[已认领 3]
    PP -->|仓库重新验货并上架完| CL
    U -->|已归属客户且完成 7 天仍未认领| X2[未认领物品改为销毁；退货单认领状态置为无需认领 1]
```

- **认领**：只有未认领、已拒绝的退货单可以认领；退货单属于公共公司或当前客户才行；必须给每一行选 SKU。每次认领新建一条认领记录（待审批），退货单认领状态改为待审批，明细不动。
- **审批**：ADMIN 只能批准，没有驳回。批准后退货单认领状态改为待上架，写 5 Approval Agree 日志；如果退货单已完成过，按 3.3 重置为已扫描并重算 SLA（新窗口 48 小时，按工作日）。
- **仓库重新验货上架**：见 6.3、6.4。
- **超期处理**：`shipsage:oms:return:store.by-auto-expire-claim` 每小时第 13 分钟（洛杉矶时间）运行，处理两类：
  1. 已归属客户（公司 ≠ 1000）、认领状态未认领、实际完成时间超过 7 天、仍有公共公司未认领物品的退货单；
  2. 认领待审批、最近一次认领提交超过 7 天的退货单（被拒后重新认领重新计时）。
  
  未认领（10）明细改为销毁（7），没有剩余未认领物品时退货单认领状态改为无需认领（1）；第 2 类同时把认领记录改为已拒绝，日志记 6 Approval Reject。WMS 列表上显示的"距销毁天数"按同样规则算。
- **失物招领**：OMS 只显示近 7 天内、未认领或已拒绝、属于公共公司或本客户的退货（仓库只保留 7 天）。完全挂在公共公司下、没人认领的退货单不在上面两类超期处理范围内。

---

## 7. 关键业务规则

### 7.1 数量关系

- **qty**：验货时录入的数量，必须大于 0。
- **verify_qty**：写入时与 qty 相同。
- **put_away_qty ≤ verify_qty**：上架时已上架数达到验货数就不能再上架，`is_open` 置 0。

### 7.2 状态控制

- 取消只对已扫描有效。
- 认领待审批的不能验货；已处理的只有在认领待上架时才能重新验货。
- 已验货不是"处理"的前提：没有需要上架的物品时验货完成直接到已处理。
- 已处理不是终点：ADMIN 批准认领会把它重置为已扫描。
- 上架接口按明细的 `is_open` 和已上架数控制，不检查退货单状态。

### 7.3 费用

- **shipping_cost**：退货运费，来自退货面单运费或退货授权。
- **shipping_cost_paid_by**：`Gaatu` 或 `Buyer`。匹配到退货授权且其 `return_label = 1` 时为 `Gaatu`，其余情况默认 `Buyer`。现网约 3.97 万条 Gaatu、11.2 万条 Buyer。
- **退货费**：计费任务取已处理、有实际完成时间、更新时间落在计费区间的退货单，按退货来源取报价单价（OMS `Fees/ReturnFeesRepository::storeByCalcReturnFeesV22`）。
- 认领（索赔）是认领物品归属，不是向谁索要运费；代码里没有"运费索赔"的逻辑。

---

## 8. 与其他模块的关系

### 8.1 订单模块

- `trx_id` 关联原订单；扫描时可以直接输入订单号建单。
- `ra_id` 关联 ERP 的退货授权（`Production.GT_ReturnAuthorization`），本模块只读取它来匹配归属和运费。
- 订单状态联动：定时任务 `shipsage:oms:order:store.by-switch-order-state-to-return` 每 35 分钟运行，原订单有已处理的退货单时，退回的 SKU 与发出的一致则订单状态置为"已退货"，否则置为"部分签收"（OMS `OrderRepository::handleReturnOrder`）。

### 8.2 库存

- 上架时调用 WMS 接口写库存；全新进库位，隔离、暂存进 Gaylord。
- Gaylord 里的退货库存有单独的列表和删除功能，删除同步 WMS。

### 8.3 增值服务

明细有 `vas_task_id`，ADMIN 有 `store.by-vas-relabel` 分支，但 OMS 里调它的方法已经没有调用点，现网也没有任何明细关联了增值服务任务。目前退货不会生成增值服务任务。

### 8.4 计费模块

- 退货费：见 7.3。
- 退货费报表：OMS 余额导出的退货费页（`Application/ShipSage/OMS/Exports/Balance/ReturnFeeSheet.php`）。

### 8.5 FBA

退货来源 2（FBA）只是标签，影响退货费单价，没有和 FBA 系统的对接。

---

## 9. 核心枚举

| 枚举 | 路径 | 值 |
|---|---|---|
| ReturnStatus | DB/APP/Enum/ | 1 SCANNED、2 VERIFIED、3 PROCESSED、4 CANCELLED |
| ReturnClaimStatus | DB/APP/Enum/ | 1 NO_NEED、2 UNCLAIMED、3 CLAIMED、4 APPROVED（停用）、5 REJECTED、6 PENDING_APPROVAL、7 PENDING_PUTAWAY |
| ReturnFrom | DB/APP/Enum/ | 1 BUYER、2 FBA、3 THIRD_PARTY |
| ReturnUploadStatus | DB/APP/Enum/ | 1 PENDING、2 MATCHED、3 CANCELLED、4 EXPIRED |
| InventoryConditionType | DB/WMS/Enum/ | 1–10，见 3.4 |
| InventoryActionType | Application/ShipSage/WMS/Enum/ | 2 RETURN 为退货 |

状态流转见 §3.3 和 §6.5。

---

## 10. 数据库连接

- **Connection**：APP
- **数据库**：app.shipsage.com
- **主表**：app_oms_return
- **核心关联表**：app_oms_return_detail、app_oms_return_detail_images、app_oms_return_put_away_detail、app_oms_return_claim、app_oms_return_claim_detail、app_oms_return_action、app_oms_return_shipping_label、app_oms_return_upload、app_oms_return_upload_detail
- 注意：`Production` 库也有同名的 `app_oms_return`、`app_oms_return_detail`，代码不用它们。

---

## 11. 开发注意事项

### 11.1 调用方式

前端和其他系统走 HTTP：

```
POST /api/shipsage/wms/returns  { api: store.by-scan, tracking_number, return_from_id, ra_id, trx_id }
POST /api/shipsage/wms/returns  { api: store.by-verify, data: { return_id, scan_barcode, qty, condition_id, serial_number, photo, type } }
POST /api/shipsage/wms/return-put-aways  { api: store.by-return-put-away, scanned_return_barcode, qty, condition_id, location_barcode / gaylord_barcode, ... }
POST /api/shipsage/oms/return-shipping-label  { api: store.by-shipping-label, trx_id, warehouse_id, service_code, ... }
```

代码内部用 `rs()` 调的是仓储，不是 Service。例如读退货单：

```php
$return = $this->rs(
    'APP/OmsReturn',
    'show',
    [
        'api'        => 'show.by-default',
        'company_id' => false,
        'item_id'    => $returnId,
    ]
);
```

### 11.2 注意事项

1. 所有参数使用 snake_case。
2. `company_id` 由 BaseRepository 自动按当前公司过滤；退货常跨公司（公共公司 1000），仓库侧查询大多传 `'company_id' => false`。
3. `tracking_number` 是匹配退货面单、出库面单、预报的核心字段。
4. 认不出的物品用公共公司 1000 的虚拟SKU（`is_virtual = 1`）。
5. 认领状态由多处写入（WMS 验货、上架，OMS 认领和超期任务，ADMIN 审批），改流程时要一起看。

---

## 12. 附录

### 12.1 相关文档

- [ShipSage WMS 全景分析](./ShipSage_WMS_全景分析.md)
- [ShipSage 订单模块](./ShipSage_订单模块系统文档.md)
- [ShipSage ASN 模块](./ShipSage_ASN_模块系统分析报告.md)
- [ShipSage Billing 系统文档](./ShipSage_Billing_系统文档.md)

### 12.2 相关控制器

- WMS：ReturnController、ReturnPutAwayController、ReturnGaylordInventoryController、Operation/ReturnController
- OMS：ReturnController、ReturnShippingLabelController、ReturnUploadController
- ADMIN：ReturnController、ReturnUploadController
- OE：ReturnController、ReturnUploadController
- BIZ：ReturnUploadController

### 12.3 相关 Service

- WMS：ReturnService、ReturnPutAwayService、ReturnGaylordInventoryService、Operation/ReturnService
- OMS：ReturnService、ReturnShippingLabelService、ReturnUploadService
- ADMIN：ReturnService、ReturnUploadService
- OE：ReturnService、ReturnUploadService
- BIZ：ReturnUploadService

### 12.4 Return 模块表清单（app.shipsage.com）

| 表名 | 说明 |
|------|------|
| app_oms_return | 退货主表 |
| app_oms_return_detail | 退货明细 |
| app_oms_return_detail_images | 明细照片 |
| app_oms_return_put_away_detail | 上架明细 |
| app_oms_return_action | 操作日志 |
| app_oms_return_action_type | 操作类型 |
| app_oms_return_claim | 认领记录 |
| app_oms_return_claim_detail | 认领明细 |
| app_oms_return_claim_status | 认领状态 |
| app_oms_return_status | 退货状态 |
| app_oms_return_from | 退货来源 |
| app_oms_return_shipping_label | 退货面单 |
| app_oms_return_shipping_label_status | 面单状态 |
| app_oms_return_upload | 退货预报 |
| app_oms_return_upload_detail | 预报明细 |
| app_oms_return_upload_status | 预报状态 |

### 12.5 相关定时任务（`app/Console/Kernel.php`）

| 命令 | 频率（洛杉矶时间） | 作用 |
|---|---|---|
| shipsage:oms:return:store.by-auto-expire-claim | 每小时第 13 分钟 | 认领超期处理 |
| shipsage:oms:return-upload:store.by-expire-pending | 每天 16:30 | 预报过期 |
| shipsage:oms:order:store.by-switch-order-state-to-return | 每 35 分钟 | 按退货更新原订单状态 |
