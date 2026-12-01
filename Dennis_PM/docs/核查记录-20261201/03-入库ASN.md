# 核查记录：ShipSage_ASN_模块系统分析报告.md（2026-12-01）

**汇总：核对 94 条（原文事实 83 条 + 新增 11 条）。成立 42 条，改正 37 条，补充 11 条，删除 4 条，未核实 0 条。另有 3 项写在文档开头"仍未核实"里，是新写内容的边界说明，不计入条目。**

- 代码基准：`d:/code/app.gaatu.com` HEAD `8168ecd721`（2026-11-24）。下文路径省略前缀 `app.gaatu.com/app/Modules/`。行号指这个版本。
- 数据：生产只读实例，2026-12-01，用 `node d:/code/.dbprobe/pod_tsv.js` 执行，只跑了表结构、字典小表和带条件的分组计数。
- 已通读原文全文（528 行，含 11-30 的核查结论块）。11-30 的抽查报告只作参考，下面每条都重新对过代码或库。
- WMS 老代码 `d:/code/wms.shipsage.com` 没有用到。

## SQL 原文（生产只读，2026-12-01）

| 编号 | SQL | 结果摘要 |
|---|---|---|
| Q1 | 对 `app_wms_asn`、`app_wms_asn_detail`、`app_wms_asn_manifest`、`app_wms_asn_carton`、`app_wms_asn_action`、`app_wms_asn_fee` 各跑 `SELECT column_name, column_type FROM information_schema.columns WHERE table_schema='wms' AND table_name='<表>' ORDER BY ordinal_position` | 主表 46 列，比原文多 `reference_order_number`、`ssl_name`、`is_reopen`、`partial_delivery`；其余 5 表与原文一致；6 表都有 8 个审计字段 |
| Q2 | `SELECT table_name, table_rows FROM information_schema.tables WHERE table_schema='wms' AND table_name LIKE 'app_wms_asn%' ORDER BY 1` | 37 张 |
| Q3 | 对 `wms.app_wms_asn_status`、`app_wms_asn_detail_status`、`app_wms_asn_delivery_method`、`app_wms_asn_shipping_method`、`app_wms_asn_action_type`、`app_wms_inventory_action_type`、`app_wms_asn_photo_type`、`app_wms_asn_doc_type` 各跑 `SELECT * FROM wms.<表>` | 状态 1–6、明细状态 1–3、送货方式 1–4（SPD/LTL/FTL/FCL）、运输方式 1/2/3/7/8、操作类型 1–22、库存操作类型 1–9 |
| Q4 | `SELECT version, status_id, COUNT(*) n, SUM(is_reopen) reopen, SUM(partial_delivery) pd, MAX(created_at) mx FROM wms.app_wms_asn WHERE deleted=0 GROUP BY version, status_id ORDER BY 1,2` | version 1 约 2.2 万条（最后建于 2024-05-22）；version 2 草稿 483、运输中 1392、已开放 1、收货中 108、计费审核 24、已完成 19735；重开中 0；部分到货完成 6 |
| Q5 | `SELECT * FROM wms.handling_unit` | 1 sku、2 carton、3 pallet、4 sgy2 |
| Q6 | `SELECT /*+ MAX_EXECUTION_TIME(20000) */ status_id, COUNT(*), MAX(updated_at) FROM wms.app_wms_asn_detail GROUP BY status_id` | 1：85,233；3：308,881；2：10（最后 2026-03-22）；0：167 |
| Q7 | `SELECT SUM(fba_shipment_id<>'' AND fba_shipment_id IS NOT NULL) has_fba, SUM(source_warehouse_id>0) has_src, SUM(is_dc_stick_label=1) dc, COUNT(*) FROM wms.app_wms_asn WHERE version=2` | 3,481 / 5,298 / 0 / 24,471 |
| Q8 | `SELECT company_id, COUNT(*) n, MAX(created_at) FROM wms.app_wms_asn WHERE version=2 AND company_id IN (1,2) GROUP BY company_id` | 公司 1：6,648；公司 2：55 |
| Q9 | `SELECT table_schema FROM information_schema.tables WHERE table_name='booking_headway'` | scm.jootop.com |
| Q10 | `SELECT * FROM wms.app_wms_asn_container_size` | 柜型 3–18（20'/40'/45'/53'，含 HQ，打托与散装） |

## 逐条

结论：成立 / 改正 / 补充 / 删除。"改成"一栏写正文现在的说法。

### 开头与 §1 模块概述

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| A01 | §1：ASN 是 WMS 入库通知模块，连接上游发货与下游库存 | 成立 | 补了数据在 wms 库、客户在 OMS 建单、仓库在 WMS 作业、运营在 ADMIN 审核 | `Application/ShipSage/{OMS,WMS,ADMIN}/Http/Controllers/AsnController.php` |
| A02 | §1.1：Draft → Completed 完整生命周期 | 改正 | 已完成或计费审核中可以重开回收货中 | `Application/ShipSage/WMS/Repositories/AsnRepository.php:5116-5153`（storeByReopen） |
| A03 | §1.1：预收货扫描与数量确认 | 改正 | 到货扫描、到货点数：货到仓时扫追踪号、点托数和散箱数、拍照 | 同文件 `storeByPreReceivingScan`:3024-3330、`storeByPreReceivingCount`:3690-3812 |
| A04 | §1.1：实际收货扫描与入库 | 成立 | 补"每次扫描即在 WMS 生成库存" | 同文件 `storeByReceivingScan`:4131-4180 |
| A05 | §1.1：货件 manifest 管理 | 成立 | — | Q1 |
| A06 | §1.1：箱号追踪 | 成立 | 改称"箱（carton）信息" | Q1 |
| A07 | §1.1：异常处理与数量调整 | 成立 | 写明是新增 SKU、调整预期数量 | 同文件 `storeByDetailExceptionAdd`:2022、`storeByDetailExceptionAdjust`:2527 |
| A08 | §1.1：入库费用计算 | 成立 | 补"完成时计算，已完成后才扣费" | 同文件:4423-4430；`Application/ShipSage/OMS/Repositories/Fees/FeesRepository.php:681-697` |
| A09 | §1.1：与 FBA 集成 | 删除 | 从核心功能删掉；§7.3 写明只有 `fba_shipment_id` 字段 | 全库搜 `fba_shipment_id`：只在 `Version/V202206/Repositories/AsnV2Repository.php:334`、`:572` 写入，无同步逻辑；Q7 |
| A10 | 文档元信息：版本 1.0、无作者 | 改正 | 版本 1.1、修订日期 2026-12-01、作者 dennis.he | 用户要求 |

### §2 数据结构

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| A11 | §2.1 表关系：manifest 挂在 detail 下，carton 挂在 manifest 下，共 6 张 | 改正 | manifest 和 detail 都挂在主表下，detail 由 manifest 汇总生成；carton 通过 `manifest.carton_id` 关联；列出 37 张表 | Q1、Q2；`Business/BIZ/Repositories/Base/AsnBaseRepository.php:3073`（storeByMarkAsShipped，按 manifest 生成 detail） |
| A12 | §2.2 主表 34 个字段及类型 | 成立 | 原列字段名和类型全对 | Q1 |
| A13 | §2.2 主表缺字段 | 补充 | 补 `reference_order_number`、`ssl_name`、`is_reopen`、`partial_delivery` 及含义 | Q1；migration `DB/WMS/database/migrations/2026/11/2026_11_05_20_WMS2026110520.php`、`2026/08/2026_08_04_01_WMS2026080401.php`、`2026/09/2026_09_14_01_WMS2026091401.php` |
| A14 | handling_unit_id"作业单元ID" | 改正 | 收货单位：1 sku、2 carton、3 pallet、4 sgy2 | Q5 |
| A15 | shipping_method"发货方式"、delivery_method_id"配送方式ID" | 改正 | 写出取值：运输方式 1/2/3/7/8，送货方式 1–4 | Q3；`DB/WMS/Enum/AsnDeliveryMethodType.php:9-12` |
| A16 | source_warehouse_id"用于转库" | 成立 | 写成"转运生成的入库单才有" | `Business/BIZ/Repositories/Base/Transfer/InternalRepository.php:57-62` |
| A17 | 审计字段"所有表均包含" | 成立 | 限定为 6 张核心表 | Q1 |
| A18 | §2.3 明细表 19 个字段及类型 | 成立 | — | Q1 |
| A19 | extra"额外数量标记" | 改正 | 仓库异常新增的 SKU 行标记 1 | WMS `AsnRepository.php:2132`、`:2186`、`:2428`（storeByDetailExceptionAdd 写 `'extra' => 1`） |
| A20 | qty_original"原始数量"、qty_expected"预期数量" | 成立 | 补：标记发货时两者 = Σ(每箱数量 × 箱数)，异常调整改 qty_expected | `AsnBaseRepository.php:3172-3193`（storeByMarkAsShipped） |
| A21 | qty_linked"已关联数量" | 成立 | 写明是关联给增值服务或转运的数量 | `Application/ShipSage/OMS/Repositories/VasV2Repository.php:394`、`:943` |
| A22 | §2.4 manifest 14 个字段 | 成立 | 补 number_of_cartons_received 由 DWS 定时回写、note 在 sgy2 存订单号 | Q1；`app/Console/Kernel.php:4160`；`AsnBaseRepository.php:3099`（用 `note` 取订单号） |
| A23 | §2.5 carton 9 个字段 | 成立 | — | Q1 |
| A24 | §2.6 action 6 个字段 | 成立 | 补 22 种操作类型 | Q1、Q3 |
| A25 | §2.7 fee 4 个字段 | 成立 | 补 fee_id → `wms.app_wms_fee` | Q1；`DB/WMS/Repositories/FeeRepository.php:19`；`Business/BIZ/Repositories/Fees/FeesRepository.php:207`（saveToWmsFee） |

### §3 状态机

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| A26 | §3.1 主状态 1–6 | 成立 | 补字典表名、"已开放"的含义 | `DB/ERP/Enum/AsnStatus.php:9-14`；Q3 |
| A27 | §3.2 明细状态 1–3（DETAIL_*） | 成立 | 写明两处枚举；补"2 实际不用" | `DB/WMS/Enum/AsnDetailStatus.php:9-11`；`DB/ERP/Enum/AsnStatus.php:16-18`；Q6；全库搜不到写入 2 的代码 |
| A28 | （无） | 补充 | 明细关闭的 5 种时机 | `Application/ShipSage/WMS/Repositories/StowTagPutAwayRepository.php:530-554`；WMS `AsnRepository.php:2630-2634`、`:5190-5207`；`Business/BIZ/Repositories/AsnRepository.php:262` 起；WMS `AsnRepository.php:4181` 起（sgy2） |
| A29 | §3.3 流转图：1→2→3→4→5→6 单线 | 改正 | 画成带分支的流程图：只有整柜经过已开放；有跳过计费审核的分支；计费审核和已完成可重开；可退回草稿；并列出每步触发和代码 | `Business/BIZ/Repositories/Base/DriverCheckInBaseRepository.php:38-95`；WMS `AsnRepository.php:3305-3320`、`:3390-3402`、`:4432-4437`、`:5034-5040`、`:5116-5153`；ADMIN `Repositories/AsnRepository.php:264-328`、`:443-487`；`WMS/Repositories/ForecastRepository.php:1959-1975`、`:2012-2054` |

### §4 系统架构

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| A30 | §4.1 Controller → Service → AsnRepository → AsnBaseRepository | 改正 | Service 用 rs() 调 WMS 业务仓储和 BIZ 仓储，再到 DB/WMS 表镜像；其他端各有 Controller/Service | WMS `Services/AsnService.php:253-295`；`app/Foundation/Core/Traits/ServiceAwareTrait.php:73-122`、`:223-234`（rs 解析为 Repository） |
| A31 | AsnController 路径 | 成立 | — | 文件存在 |
| A32 | AsnService 路径 | 成立 | — | 文件存在 |
| A33 | AsnRepository 路径 | 成立 | 写明是业务仓储，继承 AsnBaseRepository | WMS `AsnRepository.php:23` |
| A34 | AsnBaseRepository 在 Business/BIZ/Repositories/Base/，DB/WMS 连接 | 成立 | — | `AsnBaseRepository.php:14-19` |
| A35 | AsnStatus 在 DB/ERP/Enum/ | 成立 | — | 文件存在 |
| A36 | ReceivingController"收货控制器" | 改正 | 旧版（ERP headway）收货，接口文档标 deprecated | `Application/ShipSage/WMS/Http/Controllers/ReceivingController.php` 的 `deprecated=true`；`Services/ReceivingService.php:155-185` 读 `ERP/HeadwayV2` |
| A37 | DockAppointmentScheduleController 在 WMS | 成立 | 补 ADMIN Logistics 下也有 | 文件存在 |
| A38 | （无） | 补充 | 关键组件表补 BIZ AsnService/AsnRepository、AsnFeeRepository、OMS/ADMIN/OE/SCM 的 Asn 组件、开放 API、WMS Enum | 文件列表 |

### §5 API

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| A39 | §5.1 标题"Service 层 API（通过 rs() 调用）" | 改正 | Service 接口走 HTTP `/api/shipsage/wms/asns`；rs() 调的是仓储 | `ServiceAwareTrait.php:96-100`、`:223-234` |
| A40 | 21 个 GET index 接口 | 成立 | 部分说明改准（如 index.by-check-tracking-number 是判断入库单还是退货） | WMS `Services/AsnService.php:21-83`；WMS `AsnRepository.php:1411-1470` |
| A41 | 6 个 GET show 接口 | 成立 | 补 show.by-unicargo-company 用途 | WMS `Services/AsnService.php:105-122`；WMS `AsnRepository.php:3933-3935` |
| A42 | 14 个 POST 接口存在 | 成立 | 说明改准：到货扫描三类、到货点数需拍照、get-receiving-location 不写库 | WMS `Services/AsnService.php:141-185` |
| A43 | store.by-adjust-receive-inventory"调整收货库存"（WMS） | 改正 | WMS 仓储层没有这个分支，会落到占位方法返回 `TODO.`；实际可用的是 ADMIN 同名接口 | WMS `Services/AsnService.php:1054-1068`；WMS `AsnRepository.php:154-224`（无此 case）、`:2010-2013`；ADMIN `Services/AsnService.php:394-403`；前端 `client/ShipSage/components/pages/admin/asn/detail/dialog/v-dialog-adjust-receiving-qty.vue:54` |
| A44 | update.by-detail-exception"更新异常" | 改正 | 手动关闭明细 | WMS `AsnRepository.php:5190-5207` |
| A45 | destroyByDefault"默认删除" | 改正 | 占位，返回 `TODO.`；删除走 OMS / ADMIN 的 store.by-batch-destroy | WMS `Services/AsnService.php:1226-1229`；OMS `Services/AsnService.php:115`；ADMIN `Services/AsnService.php:381` |
| A46 | （无） | 补充 | 9 个新接口：index.by-incomplete-products、index.by-detail-putaway-history、show.by-asn-dock-appointment-info、store.by-close-asn-detail-from-link、store.by-take-photo、store.by-delete-photo、store.by-partial-delivery、store.by-reopen、store.by-generate-asn-cc | WMS `Services/AsnService.php:84-89`、`:123`、`:165`、`:186-200` |
| A47 | §5.2 Repository 层 9 个方法存在 | 成立 | 改成"仓储层与 Service 不同的分支"表 | WMS `AsnRepository.php:30-224` |
| A48 | storeByGetReceivingLocation"获取收货库位存储" | 改正 | 只校验库位并返回库位 ID，不写库 | WMS `AsnRepository.php:3819-3894` |
| A49 | （无） | 补充 | §5.3 其他端（OMS / ADMIN / ADMIN 旧版 / OE / 开放 API）的接口 | 各端 `Services/AsnService.php` 的 switch；`client/ShipSage/api/{oms,admin,oe}.js` |

### §6 业务流程

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| A50 | 6.1 第 1 步：创建 ASN（Draft） | 成立 | 补来源；转运生成的直接为运输中 | OMS `Services/AsnService.php:638-678`；`InternalRepository.php:47-63` |
| A51 | 6.1 第 2 步：发货 → IN_TRANSIT | 成立 | 补：货件清单汇总生成明细；整柜必填 MBL 和船公司；快递草稿可被定时任务自动标记 | OMS `Services/AsnService.php:680-712`；OMS `Repositories/AsnRepository.php:1922-1944`；`ForecastRepository.php:2018-2054` |
| A52 | 6.1 第 3 步：货物到达 → OPEN | 改正 | 只有整柜在司机签到时匹配柜号置为已开放；其他跳过 | `DriverCheckInBaseRepository.php:38-95`；Q4 中已开放只有 1 条 |
| A53 | 6.1 第 4 步：开始收货 → IN_PROGRESS | 改正 | 到货扫描时置为收货中 | WMS `AsnRepository.php:3305-3320`、`:3390-3402` |
| A54 | 6.1 第 5 步：收货完成 → BILLING_AUDIT | 改正 | 补前置条件和跳过计费审核分支（公司 1/2 + SCM 订舱收货时间），首次完成生成盘点 | WMS `AsnRepository.php:4383-4451`、`:4490-4514`；Q8、Q9 |
| A55 | 6.1 第 6 步：计费审核通过 → COMPLETED | 成立 | 写明是 ADMIN"Approve Fees" | ADMIN `Services/AsnService.php:416-453`；`Business/BIZ/Repositories/Base/AdditionalBaseRepository.php:621-686`、`:712-726`；前端 `admin/asn/list/table/v-table.vue:215-223` |
| A56 | 6.2：预收货在实际到货前，按发货通知预先确认数量和 SKU | 改正 | 货到仓时的到货扫描和到货点数 | WMS `AsnRepository.php:3024-3330`、`:3690-3812` |
| A57 | 6.2：与预期比对、生成差异报告 | 删除 | 代码里没有 | 同上两个方法内无比对逻辑 |
| A58 | 6.3 收货步骤（扫箱号/产品、匹配明细、记实收、处理异常、完成、触发入库） | 改正 | 按代码重写：扫收货库位 → 扫产品 → 校验不超收 → 调 WMS 接口生成库存 → 已收累加；sgy2 例外 | WMS `AsnRepository.php:3819-3894`、`:3901-4180`、`:4181` 起 |
| A59 | 6.3"完成收货 → 触发库存入库" | 改正 | 库存在每次收货扫描时生成 | WMS `AsnRepository.php:4131-4180` |
| A60 | 6.4 异常类型缺失 / 残次 / 多送 | 成立 | — | WMS `AsnRepository.php:2538-2540` |
| A61 | 6.4"提交异常报告 → 等待审核 → 完成处理" | 改正 | 直接生效，没有审核；写出新预期公式、关闭条件、残次邮件 | WMS `AsnRepository.php:2527-2687` |
| A62 | （无） | 补充 | 6.5 分批到货 | WMS `AsnRepository.php:4979-5087`、`:5385-5412`、`:5441-5458`；migration `2026_09_14_01_WMS2026091401.php` |
| A63 | （无） | 补充 | 6.6 重开（WMS 与 ADMIN/OE 两个入口的差异） | WMS `AsnRepository.php:5096-5181`、`:1566-1594`；ADMIN `Repositories/AsnRepository.php:443-487`；前端 `admin/asn/list/table/v-table.vue:195-214`、`components/pages/wms/asn/detail/info/v-info.vue:202`；Q4 |
| A64 | （无） | 补充 | 6.7 关联增值服务和转运、自动关闭 | `Business/BIZ/Repositories/AsnRepository.php:262` 起；`StowTagPutAwayRepository.php:530-554`；单测 `Business/BIZ/tests/Unit/AsnCloseLinkedToVasTest.php`、`AsnCloseLinkedToTransferTest.php`；git `IT-16752`（2026-10-21）、`IT-15495`（2026-09-02） |
| A65 | （无） | 补充 | 6.8 照片可改到计费审核前、上架记录页、生成入库盘点 | WMS `AsnRepository.php:4961-4970`、`:5276-5290`；前端 `components/pages/wms/asn/detail/detail/putaway-record/table/v-table.vue:86`；git `IT-16695`（2026-11-04）、`IT-16397`（2026-10-08） |

### §7 关键业务规则

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| A66 | qty_received = qty_expected + qty_additional − qty_missing − qty_defective | 改正 | 已收按扫描累加；类似公式算的是新预期 | WMS `AsnRepository.php:4178-4180`、`:2571` |
| A67 | qty_put_away ≤ qty_received | 成立 | 改写为"待上架 = 已收 − 已上架 − 已关联" | WMS `AsnRepository.php:880`（indexByDetailReceivingProduct） |
| A68 | qty_linked ≤ qty_received | 改正 | qty_linked 是关联数量，明细关闭条件是 已上架 + 已关联 = 预期 | `StowTagPutAwayRepository.php:532-554` |
| A69 | 只有 IN_PROGRESS 才能收货扫描 | 改正 | 收货扫描接口不校验状态，靠"先到货扫描、扫收货库位"保证 | WMS `AsnRepository.php:3842-3844`、`:3901-3940`（无状态判断） |
| A70 | COMPLETED 状态不可逆 | 改正 | 可以重开 | WMS `AsnRepository.php:5116` |
| A71 | BILLING_AUDIT 需要计费审核通过才能完成 | 成立 | 补：公司 1/2 有 SCM 订舱收货时间的不经过计费审核 | WMS `AsnRepository.php:4432-4437`、`:4490-4514` |
| A72 | （无） | 补充 | 7.2 列出各接口自己的状态校验 | 见 A54、A63、A65、A55；ADMIN `Repositories/AsnRepository.php:274-278` |
| A73 | 7.3 支持 FBA Shipment ID 关联 | 成立 | 写明是客户填写字段 | Q1、Q7 |
| A74 | 7.3 自动同步 FBA 货件状态 | 删除 | 代码里没有 | 全库搜 `fba_shipment_id` 只有写入，无同步 |
| A75 | 7.3 支持 FBA 特有的标签要求 | 删除 | 代码里没有 | WMS `AsnRepository.php` 搜 `fba` 只有退货来源注释 |

### §8 与其他模块的关系

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| A76 | ASN 来源于采购订单或调拨单 | 改正 | 列出来源：OMS 建单 / 上传、开放 API、SCM 供应商订单、内部转运、对接同步 | OMS `Services/AsnService.php:627-678`；`Version/V202206/Repositories/AsnV2Repository.php`；`Application/ShipSage/SCM/Repositories/AsnRepository.php:416-426`、`:479`；`InternalRepository.php:47-63`；`Kernel.php:3284`、`:3431`、`:3438` |
| A77 | 入库完成后触发库存增加 | 改正 | 库存在收货扫描时生成 | 同 A59 |
| A78 | 收货完成后创建库存记录 | 改正 | 同上；上架移到存储库位；完成时生成盘点 | 同 A59；WMS `AsnRepository.php:4442-4450` |
| A79 | 支持批次（Lot）管理 | 成立 | — | WMS `AsnRepository.php:4136-4137`；Q1（asn_detail_attr_id） |
| A80 | 支持库位管理 | 成立 | — | WMS `AsnRepository.php:3849-3889` |
| A81 | 标签"计费模块（4PL/Billing）" | 改正 | 改成"计费模块" | 用户要求 |
| A82 | ASN 产生收货费用 | 成立 | 补计算时机、报价来源、写哪张表、扣费口径、不收费的两种情况 | `Business/BIZ/Repositories/Fees/AsnFeeRepository.php:54-98`；`StowTagPutAwayRepository.php:134-141`；OMS `Fees/FeesRepository.php:681-697`；`Fees/ReceivingFeesRepository.php:1358-1381`、`:2402-2428` |
| A83 | 计费审核是 ASN 完成的前置条件 | 改正 | 一般如此，但有跳过分支；扣费只扣已完成的 | 同 A54、A82 |
| A84 | ASN 与码头预约关联 | 成立 | 写明表和关联字段 | WMS `AsnRepository.php:1979-2003`；`DB/ERP/Repositories/DockAppointmentRepository.php:17-19` |
| A85 | 优化收货窗口安排 | 改正 | 改成可验证的事实：整柜入库单的预计到达日期用码头预约日期更新 | `ForecastRepository.php:2038-2059` |
| A86 | （无） | 补充 | 计费审核超 24 小时可筛 | `Business/BIZ/Repositories/AsnRepository.php:1195-1198` |

### §9–§12

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| A87 | §9 InventoryActionType 1–9 | 成立 | 补枚举路径和字典表；DISPOSAL 译为"销毁" | `Application/ShipSage/WMS/Enum/InventoryActionType.php:9-17`；Q3 |
| A88 | §10 Connection WMS、库 wms、主表 | 成立 | — | `DB/WMS/Repositories/AsnRepository.php:17-19` |
| A89 | §10 关联表 5 张 | 改正 | 37 张；补码头预约和 SCM 订舱所在库 | Q2、Q9 |
| A90 | §11.1 rs('ShipSage/WMS/Asn', …) 调 index.by-list、show.by-manifest、store.by-receiving-scan（传 sku、qty） | 改正 | 改成 HTTP 调用示例；rs 示例改为表镜像和仓储分支；收货扫描真实参数是 asn_id、location_id、code、data[]（input_qty 等） | `ServiceAwareTrait.php:223-234`；WMS `AsnRepository.php:262-276`（index.by-list 需要 data）、`:3906-3911`；`client/ShipSage/api/wms.js` |
| A91 | §11.2 参数用 snake_case；company_id 自动处理 | 成立 | 补跨公司要传 `company_id => false` | `app/Modules/CLAUDE.md`；WMS `AsnRepository.php` 多处 `'company_id' => false` |
| A92 | §11.2"状态流转需要遵循状态机规则""收货完成后自动触发库存入库" | 改正 | 状态校验分散在各接口；库存在收货扫描时生成；version 1 旧代码不要参考 | 同 A69、A59、Q4 |
| A93 | §12.1 三个相关文档链接 | 改正 | `ShipSage_WMS_模块系统分析报告.md`、`ShipSage_库存模块系统文档.md` 不存在，换成现有的 WMS 全景分析、库存移动引擎、Billing、Transfer；订单模块链接保留 | `d:/code/Dennis_PM/docs/` 目录列表 |
| A94 | §12.2 / §12.3 控制器和 Service 清单（ReceivingService"收货业务"、InventoryService BIZ 层） | 改正 | 补各端组件；ReceivingController / ReceivingService 标为旧版；InventoryService 在 `Business/BIZ/Services/` 成立；补 §12.4 定时任务 | 文件列表；`Kernel.php:2175`、`:4094`、`:4101`、`:4160` |

计数：

- 成立 42：A01 A04 A05 A06 A07 A08 A12 A16 A17 A18 A20 A21 A22 A23 A24 A25 A26 A27 A31 A32 A33 A34 A35 A37 A40 A41 A42 A47 A50 A51 A55 A60 A67 A71 A73 A79 A80 A82 A84 A87 A88 A91
- 改正 37：A02 A03 A10 A11 A14 A15 A19 A29 A30 A36 A39 A43 A44 A45 A48 A52 A53 A54 A56 A58 A59 A61 A66 A68 A69 A70 A76 A77 A78 A81 A83 A85 A89 A90 A92 A93 A94
- 补充 11：A13 A28 A38 A46 A49 A62 A63 A64 A65 A72 A86
- 删除 4：A09 A57 A74 A75

## 和业务规则技能（shipsage-business-rules/SKILL.md §五）的不一致

1. 技能写"有预约收货时间的入库单完成时直接到已完成"。代码只对**公司 1、2** 的入库单生效，"预约收货时间"是 **SCM 订舱**（scm.jootop.com 的 `booking.receive_time`，通过 `booking_headway.headway_sn = asn_id` 关联）里的收货时间，不是码头预约。依据：WMS `AsnRepository.php:4490-4514`。
2. 技能写"已完成或计费审核中可以重开，前提是还有没收完的产品"。这只对 WMS 的 `store.by-reopen` 成立；ADMIN 和 OE 的 `update.by-reopen` 按选中的 SKU 重开，后端不校验状态和未收完，前端在状态 ≥ 收货中就能点。依据：ADMIN `Repositories/AsnRepository.php:443-487`；`client/ShipSage/components/pages/admin/asn/list/table/v-table.vue:198-200`。
3. 技能把"整柜必须填提单号和船公司"写在送货方式后面。代码判断的是**运输方式** `shipping_method = 3`（海运整柜），在标记发货时校验，MBL 格式为 4 位字母 + 10 位数字。依据：OMS `Repositories/AsnRepository.php:1922-1944`。
4. 技能写"完成的前置条件：……所有明细已关闭"。普通完成成立；"部分到货完成"不要求明细全关，只要求每行 已收 = 已上架。依据：WMS `AsnRepository.php:4998-5023`。

## 写文件情况

只改了 `d:/code/Dennis_PM/docs/ShipSage_ASN_模块系统分析报告.md` 和本文件。没有在公司仓库写任何东西，没有 git 写操作。
