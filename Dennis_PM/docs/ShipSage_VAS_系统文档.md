# ShipSage 增值服务（VAS）系统文档

<!-- 核查说明 2026-12-01 -->
> **2026-12-01 已按代码（app.gaatu.com 2026-11-24 版，HEAD 8168ecd）和生产只读库逐条核对改正**，每条的依据（文件:行号、SQL、运行结果）见 `核查记录-20261201/07-增值服务.md`。2026-11-30 的抽查记录在 `核查记录-20261130/06-系统文档-BI-转运-增值服务-上下游.md` 第一节，旧版（2026-03）已归档到 `../archive/ShipSage_VAS_系统文档-2026-03-不准确.md`，不要再参考。
>
> 仍未核实的事项：
>
> - 对外 API 的完整 URL 前缀按模块自动前缀规则推断为 `/api/version/v202608/…`，没有实际请求验证。
> - 计费审核通过后费用记入客户余额的调用链，中间几跳没有逐跳追（见 7.5）。

作者：dennis.he　更新：2026-12-01

## 1. 是什么

增值服务是仓库按客户要求对库存做的额外加工，例如换标、贴标、拍照、重测尺寸、组装、拆分、换包装、销毁、盘点。

谁来发起：

- 客户在 OMS 创建（可先存草稿，再提交审核）。
- 内部人员在 ADMIN 代客户创建（复用 OMS 的创建弹窗和接口）。
- 客户系统通过对外版本 API（V202608）创建，创建后直接进入审核。
- 系统定时任务自动创建"重测"类增值服务，直接进入开放状态（见 4.5）。

谁来处理：ADMIN 或 OE（OEM 合作方门户）审核，WMS 仓库执行，ADMIN 或 OE 在计费审核里确认费用。

## 2. 类型（10 种）

枚举 `VasType`，维表 `wms.app_wms_vas_type`，两边一致。

| 编号 | 枚举 | 维表名称 | 说明 |
|---|---|---|---|
| 1 | TYPE_GENERAL | General (incl conditioned SKU) | 通用，不换 SKU；非良品库存只能建这一类 |
| 2 | TYPE_RELABEL_CHANGE_SKU | Relabel (Change SKU Number) | 换标并换成另一个 SKU |
| 3 | TYPE_REMEASURE | Remeasure | 重测尺寸重量 |
| 4 | TYPE_ASSEMBLY | Assembly | 按产品里配的组合关系，用基础 SKU 组装成组合 SKU |
| 5 | TYPE_SPLIT | Split | 把组合 SKU 拆成基础 SKU |
| 6 | TYPE_DISPOSAL | Disposal | 销毁 |
| 7 | TYPE_PHOTO | Photo | 拍照 |
| 8 | TYPE_REPACKAGING | Repackaging | 换包装 |
| 9 | TYPE_CYCLE_COUNT | Cycle Count | 盘点 |
| 10 | TYPE_LABEL | Label (No Change SKU) | 贴标，不换 SKU |

没有"质检"类型，也没有"库存调拨"类型。主表没有优先级字段。

## 3. 状态（8 个）

枚举 `VasStatus`，维表 `wms.app_wms_vas_status`，两边一致。

| 编号 | 状态 | 怎么进入 | 谁能把它往下推 |
|---|---|---|---|
| 1 | Draft 草稿 | OMS 存草稿；ADMIN 退回草稿 | 客户编辑后提交 → 审核 |
| 2 | Review 审核 | 客户提交；对外 API 创建 | ADMIN 或 OE 审核 → 待处理或开放 |
| 3 | Pending 待处理 | 审核时关联的入库单还在草稿或运输中 | 入库单开始收货时自动 → 开放 |
| 4 | Open 开放 | 审核通过；入库单开始收货；系统建的重测 | 仓库点开始 → 处理中（**只有开放能开始**） |
| 5 | In Progress 处理中 | 仓库开始 | 仓库完成 → 计费审核或已完成 |
| 6 | Billing Audit 计费审核 | 仓库完成并已算费 | ADMIN 或 OE 确认费用 → 已完成 |
| 7 | Completed 已完成 | 计费审核通过；不收费的情形直接到这里 | 终态 |
| 8 | Cancelled 已取消 | 取消 | 终态 |

没有"暂停（On Hold）"状态。

状态流：

```mermaid
flowchart LR
  D[草稿] -->|客户提交| R[审核]
  R -->|审核：无关联入库单，或入库单已开放及以后| O[开放]
  R -->|审核：关联入库单还在草稿或运输中| P[待处理]
  P -->|入库单开始收货| O
  O -->|仓库开始| I[处理中]
  I -->|仓库完成，美国仓算费| B[计费审核]
  I -->|仓库完成，深圳或宁波仓，或系统建的重测| C[已完成]
  B -->|确认费用| C
  R -->|取消| X[已取消]
  P -->|取消| X
  O -->|取消| X
```

### 3.1 取消（按端）

| 端 | 能取消的状态 | 说明 |
|---|---|---|
| ADMIN、OE | 审核、待处理、开放 | 走 `BIZ/Vas` 的 `store.by-cancel`，先校验状态再调 `store.by-batch-cancel` |
| 对外 API | 状态编号不超过开放（4），且不是已取消 | 直接调 `store.by-batch-cancel`；API 建的单不会停在草稿 |
| OMS（客户） | 不能取消 | 客户只能删除草稿（`store.by-batch-destroy`，只限草稿） |

取消时会：释放占用的在库库存，或退回关联入库单明细上被占的数量（`qty_linked`）并删掉入库单关联；把关联的调拨单一并改成已取消；记操作日志 CANCEL。重测类不占库存，取消时不做释放。

`store.by-batch-cancel` 本身不校验状态，状态校验在各端入口做。

### 3.2 退回草稿（ADMIN）

- 没有关联入库单：页面上草稿到开放都能点（后端不再校验状态）。
- 关联了入库单：只限审核、待处理、开放三个状态，并且不能是重测类。
- 退回时：退回入库单上被占的数量并解除入库单关联（没关联入库单的释放在库库存）；关联的调拨单改回草稿并解除关联；明细的 `qty_linked` 清零；记操作日志 SET_TO_DRAFT。

## 4. 库存来源和关键流程

### 4.1 库存来源（三种）

枚举 `VasInventorySource`（字段 `app_wms_vas.inventory_type`）：

| 编号 | 名称 | 说明 |
|---|---|---|
| 1 | ON_HAND 在库 | 用仓里已上架的库存。提交时按仓内实物库存校验（在库数减冻结、保留、已分配），并占用库存 |
| 3 | ASN 入库单 | 货还在入库途中或收货中，加工完再上架。创建时必须选一个入库单 |
| 5 | CONDITIONED 非良品 | 只能配"通用"类型 |

注意转运（调拨）的库存来源是另一个枚举：1 在库、2 增值服务、3 入库单。

### 4.2 创建和提交

- OMS 创建时 `status_id` 由前端传：存草稿是 1，提交是 2（不传默认 2）。对外 API 一律是 2。
- 在库来源、非草稿、非盘点和重测时，先按实物库存校验，不够就返回校验失败；提交时再占用库存。组装类按组件的实物库存算能组多少（IT-15114）。
- 入库单来源：提交时检查入库单上可占的数量并加到入库单明细的 `qty_linked`，再写入库单关联表 `app_wms_asn_vas_link`。
- 创建后给内部发待审核邮件。
- 只有草稿能编辑、能删除。
- 创建时**不做余额检查**；余额检查在审核时做（见 4.3）。

### 4.3 审核

入口 `BIZ/Vas` 的 `store.by-batch-approve`（ADMIN 和 OE 列表都有批量审核按钮）。

1. 只能审核"审核"状态的单。
2. 定新状态：没关联入库单 → 开放；关联的入库单还在草稿或运输中 → 待处理；入库单已开放及以后 → 开放。
3. 按仓库排期算计划开始和完成时间（关联入库单且新状态是待处理的不算，等入库单开始收货时再算），记操作日志 SLA_UPDATE。
4. 余额检查（`checkPayAsGoCompanyIfInsufficient` → `BIZ/Fee` 的 `store.by-check-estimated-balance-insufficient`）：公司 1 不查；销毁类或非良品来源、并且公司已关闭的不查；冻结白名单、账期付款、设了自动扣款的公司不查。其余公司算"余额 + 授信 − 预估待扣金额"（预估取近 7 天的四块：出库面单运费、调拨费、退货面单运费、增值服务费；调拨和增值服务按算费逻辑只算不存，见 `FeeRepository::getEstimatedFees`），小于 0 就报"余额不足"，并把公司放进冻结队列。这一步在改状态之后执行；HTTP 调用时整个请求在 sso、app、erp、wms、scm 五个连接上包了事务（`BaseApiController` → `BaseService::bizStore`），报错会回滚状态和排期，但已发出的冻结队列消息不会撤回。
5. 记操作日志 APPROVE。

### 4.4 仓库执行（WMS）

- 开始 `store.by-start`：只有开放能开始，改为处理中并记实际开始时间。
- 完成 `store.by-complete`：只有处理中能完成。校验：
  - 除盘点外，拣货数要等于要求数（关联入库单的，拣货数等于入库单预期数也算完成）；换标（换 SKU）要已指定目标 SKU；工作库位里还有货、又没关联调拨的，要先上架完；关联了调拨的，工作库位里的数量要正好等于调拨数量。
  - 重测类要每个 SKU 都已测完。
  - 通用、换标、换包装、贴标、拍照五类至少要有一张照片。
- 完成后的去向：
  - 仓库是深圳（4）或宁波（5）→ 直接已完成，不算费。
  - 重测类且是系统账号建的 → 直接已完成，不算费。
  - 其余 → 调 `BIZ/Fee` 的 `store.by-calc-vas-fees` 算费，状态改为计费审核，同时写实际完成时间和计费审核开始时间。
- 完成后如果有关联的调拨单，调 `ShipSage/WMS/Transfer` 的 `store.by-open` 把调拨单从待处理改为开放（见第 6 节）。
- 批量关闭 `store.by-batch-close`（WMS 列表上的按钮当前隐藏）：只限处理中，校验同上，一律算费并改为计费审核，**不区分深圳宁波仓**。
- 进入计费审核、已完成、已取消后照片不能再改。

**不支持部分完成**：完成时要求全部拣完、全部处理完；唯一的放宽是关联入库单时可以按入库单实际预期数完成。

### 4.5 系统自动创建的重测

| 来源 | 调度 | 状态 |
|---|---|---|
| 产品重测草稿 | `wms:product:store.by-create-remeasure-vas`，每天 18:00（洛杉矶时间） | 直接开放 |
| 入库单里的新产品 | `wms:product:store.by-create-remeasure-asn`，3 点到 23 点每 6 分钟 | 直接开放 |

重测和增值服务的对应关系存在 `wms.remeasure_vas`（字段名仍叫 `vas_task_id`，实际存的是 `app_wms_vas.vas_id`）。系统建的重测完成时不收费。

### 4.6 计费审核

- 页面：ADMIN 和 OE 的增值服务详情 → 附加信息页。可以手工增、改、删费用行（`BIZ/Addition` 的 `store.by-fee`、`store.by-batch-destroy-fee`），然后点确认费用。
- 确认费用：`BIZ/Addition` 的 `store.by-approve-fee`（type = vas），把状态改为已完成，记操作日志 FEE APPROVE。后端不再校验状态，按钮只在计费审核状态显示。
- ADMIN 服务里还有一个 `store.by-batch-close`（计费审核 → 已完成，记 CLOSE），前端没有调用。

## 5. 和入库单（ASN）的联动

- 关联表 `wms.app_wms_asn_vas_link`（asn_id、vas_id）。2026-12-01 生产库：未删除的关联 183 条，每个入库单只关联 1 个增值服务，每个增值服务也只关联 1 个入库单。
- **一个入库单只能挂一个增值服务或一个调拨**：OMS 和 ADMIN 选入库单时，已经挂了别的增值服务或调拨的入库单不出现在可选列表里；对外 API 直接报错。IT-15495 只是让 WMS 入库单页面能显示一个入库单下的多个增值服务，并没有放开创建。
- 可选的入库单状态：客户只能选运输中、已开放；ADMIN 还能选收货中（IT-15093）。入库单必须和增值服务同一个仓。
- 入库单开始收货（WMS 预收货扫描，`storeByPreReceivingScan`）时：入库单改为收货中；关联的增值服务如果是待处理，改为开放并重算计划时间，记操作日志 ASN_OPEN；关联的调拨单同样改为开放。
- 增值服务上架后（上架标签上架和 WMS 普通上架都会触发），检查关联的入库单明细：入库单预期数 = 已上架数 + 拣进增值服务的数（不超过被占数）时，把这一行关闭；入库单所有明细都关闭后自动完成入库单（IT-16752，`AsnBaseRepository::closeAsnDetailsLinkedToVas`）。失败只记日志，不回滚上架。
- **关联入库单的增值服务不收拣货打包的操作费**（只收杂费附加和包材）。

## 6. 和转运（调拨）的联动

- 关联表 `wms.app_wms_vas_transfer_link`（vas_id、transfer_id）。调拨单的库存来源选"增值服务"（`TransferInventorySource::VAS = 2`）时，由 OMS 创建调拨写入关联；一个增值服务只能被一个调拨单引用。
- 对外 API 建调拨时，引用的增值服务必须在审核、待处理、开放三个状态之一。
- 调拨审核后的状态（`BIZ/TransferRepository::getStatusIdByReviewAction`）：增值服务已在计费审核 → 调拨直接开放；否则调拨待处理。
- 增值服务仓库完成（单个或批量）后，调 `ShipSage/WMS/Transfer` 的 `store.by-open`（带 `linked_vas_ids`），把调拨从待处理改为开放并排期。调拨不是待处理时什么都不做。
- WMS 调拨详情"从库位开始"选增值服务来源（v2t）时，读的是增值服务的工作库位库存（`index.by-working-inventory`）。
- 增值服务取消 → 关联调拨改为已取消；增值服务退回草稿 → 关联调拨改回草稿并解除关联。
- 引用了增值服务或入库单的调拨，算调拨费时不收拣货打包费（`TransferFeeRepository::checkIfLinked`）。

## 7. 计费

### 7.1 什么时候算、算给谁

- 仓库完成时调 `BIZ/Fee` 的 `store.by-calc-vas-fees` → `BIZ/Fees/VasFeeRepository::storeByCalcVasFees`。上架标签上架时原本也会算，代码已注释掉。
- **只有美国仓收费**（`chargeNeeded`：仓库国家是 US）。
- 按 OEM 关系把公司本身和它所有上级父公司都找出来（`getAllOemCompanyIdsWithMultipleLevel(..., 'parent')`），每一级各按自己的报价算一套费用。
- 每家公司按"报价 VIP 记录"（`app_shipsage_company_quote_vip.fee_version`）里的三个费用版本各算一次：操作（`handling_fee_version_id`）、包材（`packing_material_fee_version_id`）、杂费（`misc_fee_version_id`）。费用版本对应一个服务（service_id）和一个计算方法（`app_shipsage_fee_charge_method.method`）。单价取该服务在动作日期生效的标准报价，公司级报价（`app_shipsage_service_quote_company`）有同名 index 的覆盖标准价。
- 算出的费用写 `wms.app_wms_fee`，用 `wms.app_wms_vas_fee` 关联到增值服务。同一公司同一增值服务已有费用就不再重算。

### 7.2 三部分怎么算

| 部分 | 计算方法 | 怎么算 |
|---|---|---|
| 操作费 Handling | 美国版 `store.by-calc-handling-fees-v2_2-with-us`（另有中国版两种，按 SKU 拣货打包算） | 用服务里 `transfer_` 前缀的报价（和调拨共用）。取拣货记录里计费重最大的一件；首件费 = 按计费重匹配的阶梯价 + 超过 `transfer_additional_weight_charge_min_lbs`（默认 20 磅）的每磅 × `transfer_additional_weight_lb_price`；续件费 = （拣货件数 − `transfer_additional_picks_charge_min_picks`）× `transfer_additional_picks_price`；体积重除数取 `transfer_dimensional_weight_divisor`。**关联入库单的不算操作费** |
| 包材费 Packing Material | `store.by-calc-packing-material-fees-v2_2` | 仓库在"附加耗材"里登记的包材（`app_wms_vas_additional_material_used`），按包材产品的 short_desc 找同名报价 × 数量 |
| 杂费 Misc | `store.by-calc-misc-fees` | 见下表 |

杂费各项：

| 项目 | 报价 index | 数量怎么来 | 哪些单会收 |
|---|---|---|---|
| 拍照 | `take_photo_surcharge` | 该增值服务的照片张数 | **任何有照片的单**。通用、换标、换包装、贴标、拍照五类完成时必须至少一张照片，所以这五类至少收一张 |
| 换标（换 SKU） | `relabel_surcharge` | 操作结果里换标类的处理数合计 | 类型 2 |
| 贴标（不换 SKU） | `relabel_surcharge`（和换标同一个价） | 明细数量合计 | 类型 10 |
| 重测 | `remeasure_surcharge` | 处理数大于 0 的 SKU 个数 | 类型 3（系统建的不算费） |
| 销毁 | `destroy_sku_surcharge` | 产品重量（克 ÷ 1000）× 处理数，按公斤 | 类型 6 |
| 盘点 | `cycle_count_surcharge` | 操作结果里盘点的处理数合计 | 类型 9 |

### 7.3 当前单价（示例，会变）

单价属于费用版本，随版本和客户不同，用的时候**到库里查当前生效的**。下面是 2026-12-01 在生产只读库查到的标准报价（服务 1009–1011、1123–1126、3374–3376、3380–3382），只作示例：

| index | 单位 | 当前值 |
|---|---|---|
| take_photo_surcharge | 每张 | 0.50 / 0.60 / 0.70 |
| relabel_surcharge | 每标 | 0.50 / 0.60 / 0.70 |
| remeasure_surcharge | 每 SKU | 5 / 6 / 7 |
| destroy_sku_surcharge | 每公斤 | 0.50 |
| cycle_count_surcharge | 每件 | 0.20 |
| transfer_additional_picks_price | 每个续件 | 0.40 / 0.50 / 0.60 |
| transfer_additional_weight_lb_price | 每磅 | 0.14 / 0.16 / 0.18 |
| transfer_additional_weight_charge_min_lbs | 磅 | 20 |
| transfer_dimensional_weight_divisor | 体积重除数 | 260 |

另有服务 3005（4PL-Misc-Fee，service_code = `4PL`）按托计价，它属于 4PL 合作仓计费链路，不是增值服务的报价。

### 7.4 附加成本、附加工时、费用预估

- **附加成本**（`app_wms_vas_additional_cost`）和**附加工时**（`app_wms_vas_additional_labour_hour`）只登记和展示，**不参与算费**。
- **附加耗材**（`app_wms_vas_additional_material_used`）参与算包材费。
- **费用预估**（`app_wms_vas_fee_estimation` 和主表 `total_estimation_fee`）是 ADMIN 手工填的预估行（`update.by-fee-estimation`），不参与算费；审核时"必须有预估"的检查已注释掉。2026-12-01 生产库只有 3 行预估、1 个增值服务填了预估总额，基本没人用。
- 审核时的余额检查不用这张表，而是用算费逻辑只算不存（`only_calc`）得出预估金额（`FeeRepository::getEstimatedTransferOrVasFees`）。

### 7.5 记入客户账单

已完成或已取消的增值服务，由余额计费任务（`shipsage:balance:store.by-calc-fees`，每天洛杉矶时间 3:03、16:03、21:03）逐公司处理，OMS 的操作费、杂费、包材费三个计费仓储各自按 `updated_at` 时间窗取增值服务（`FeesRepository::getVases`），从 `app_wms_vas_fee` → `app_wms_fee` 取费用记账。中间调用链没有逐跳追。

## 8. 接口清单（按端）

只列 `api` 分支名。没列分支的方法走 `*.by-default`。

### 8.1 OMS（客户）

`/api/shipsage/oms/vas-v2s` → `OMS/Services/VasV2Service`（当前用的）：

| 方法 | api |
|---|---|
| index | `index.by-list`、`index.by-document`、`index.by-items`、`index.by-photoes`、`index.by-linkable-asn` |
| show | `show.by-link-events`、`show.by-attachments`、默认（详情） |
| store | 默认（提交，默认审核状态）、`store.by-save-as-draft`、`store.by-upload`、`store.by-upload-attachment`、`store.by-link-events`、`store.by-create-remeasure-vas`、`store.by-create-vas-update-remeasures`、`store.by-batch-destroy`（只限草稿） |
| update | `update.by-save-as-draft`、默认（只限草稿） |

`/api/shipsage/oms/vases` → `OMS/Services/VasService`：**旧版 V1**，读写旧表 `wms.vas_task*` 和 `work_order_plan*`，只有隐藏菜单"OMS > Work Order > VAS"的页面在用。分支：index `index.by-join`、`index.by-qa-list`、`index.by-link-asn`；show `show.by-join`；store `store.by-add-message`、`store.by-upload`、`store.by-batch-destroy`、`store.by-create-transfer-wop`、`store.by-create-remeasure-vas`、`store.by-create-vas-update-remeasures`。

### 8.2 ADMIN（内部）

`/api/shipsage/admin/vases` → `ADMIN/Services/VasService`：

| 方法 | api |
|---|---|
| index | `index.by-list`、`index.by-items`、`index.by-document`、`index.by-photoes` |
| show | `show.by-link-events`、`show.by-attachments`、默认（带费用预估） |
| store | `store.by-cancel`、`store.by-batch-close`（计费审核 → 已完成，前端未用）、`store.by-link-events`、`store.by-upload-attachment` |
| update | `update.by-fee-estimation`、`update.by-sla`（改计划时间和说明）、`update.by-set-to-draft`、`update.by-approve-fee`（指向的方法 `updateByApproveFee` 在代码里不存在，调用会报错；前端没有调用，确认费用实际走 BIZ 的 `store.by-approve-fee`） |

`/api/shipsage/admin/logistics/vas-tasks` → `ADMIN/Services/Logistics/VasTaskService`：**旧版 V1**，读写 `wms.vas_task*`，对应菜单"Admin > Service > VAS-V1.0(Disbaled)"。分支：index `index.by-list`；store `store.by-vas-batch-review`、`store.by-get-scheduled-finish-time`、`store.by-get-next-working-day`；update `update.by-cancel`、`update.by-reschedule`。

### 8.3 OE（OEM 合作方门户）

`/api/shipsage/oe/vases` → `OE/Services/VasService`：index `index.by-list`、`index.by-items`、`index.by-photoes`、`index.by-status`、`index.by-document`；show `show.by-link-events`、`show.by-join`；store `store.by-cancel`；update `update.by-description`。OE 页面的审核和确认费用调的是 BIZ 接口（下面）。

### 8.4 WMS（仓库）

`/api/shipsage/wms/vases` → `WMS/Services/VasService`：

| 方法 | api |
|---|---|
| index | `index.by-list`、`index.by-additional-material-used`、`index.by-picking-items`、`index.by-picking-slip`、`index.by-picking-slip-details`、`index.by-working-inventory`、`index.by-working-location`、`index.by-stow-tag`、`index.by-document`、`index.by-photoes` |
| show | `show.by-link-events`、`show.by-attachments` |
| store | `store.by-start`、`store.by-complete`、`store.by-batch-close`、`store.by-operation-comments`、`store.by-upload-attachment`、`store.by-take-photo`、`store.by-delete-photo`、`store.by-sync-old-data` |

`WMS/Services/VasItemService`、`VasItemDetailService` 没有路由，只有默认分支，供内部 `rs()` 调用。

### 8.5 BIZ（跨端共用）

`/api/biz/vases` → `BIZ/Services/VasService`：index `index.by-status`（状态时间线）；store `store.by-batch-approve`（审核）。业务逻辑在 `BIZ/Repositories/VasRepository`，另有内部分支 `store.by-cancel`、`store.by-batch-cancel`、`store.by-link-events`、`store.by-action`、`index.by-link-events` 等供各端 `rs()` 调用。

`/api/biz/additions` → `BIZ/Services/AdditionService`（增值服务、调拨、入库单共用的附加信息和费用）：index `index.by-material-used`、`index.by-labour-hour`、`index.by-cost`、`index.by-fee`、`index.by-fee-type`；show `show.by-get-service-object-from-id-and-type`、`show.by-get-parent-company-info`；store `store.by-material-used`、`store.by-batch-destroy-material-used`、`store.by-labour-hour`、`store.by-batch-destroy-labour-hour`、`store.by-cost`、`store.by-batch-destroy-cost`、`store.by-fee`、`store.by-batch-destroy-fee`、`store.by-approve-fee`。

### 8.6 对外版本 API（V202608）

路由资源 `vas`、`vas-docs`（`Version/V202608/routes/api.php` 和 `api-client.php` 都注册），完整前缀按规则推断为 `/api/version/v202608/`：

| 资源 | 方法 | 说明 |
|---|---|---|
| vas | GET 列表 | 带分页令牌；费用只在计费审核、已完成时返回 |
| vas | POST 创建 | 直接进审核；入库单来源必须给 asn_id，入库单要同仓、未挂别的增值服务或调拨；非良品来源只能配通用类型；组装和拆分的 SKU 必须是组合产品 |
| vas | DELETE 取消 | 状态不超过开放且未取消 |
| vas | PUT | 不提供（空操作），要改就取消重建 |
| vas-docs | GET / POST / DELETE | 单据列表、上传、删除；已取消的不能改；只能删客户自己上传的 |

### 8.7 页面上的批量操作

| 端 | 页面 | 批量按钮 | 条件 |
|---|---|---|---|
| ADMIN | /admin/vas/list | 批量审核 | 只能勾选审核状态的行 |
| OE | /oe/vas/list | 批量审核 | 同上 |
| OMS | /oms/vas/list | 批量删除 | 只限草稿 |
| WMS | /wms/vas/list | 批量关闭（处理中 → 计费审核） | 按钮当前隐藏 |

## 9. 数据在哪

都在 **wms 库**。

- 主表 `app_wms_vas`，主键 `vas_id`。字段：company_id、warehouse_id、title、type_id、description、status_id、inventory_type、scheduled_start_time / scheduled_finish_time、actual_start_time / actual_finish_time、billing_audit_start_time、order_id、picking_method、put_away_method、working_location_id、version、total_estimation_fee，加审计字段。`warehouse_id` 存的是 WMS 仓库 ID。
- `app_wms_vas` 开头的表共 22 张（含主表）：

| 表 | 内容 |
|---|---|
| app_wms_vas_item / _item_detail | 明细 / 明细详情（组装拆分时 item 是组合 SKU，detail 是基础 SKU；含 qty_picked、qty_put_away、qty_linked、target_product_id） |
| app_wms_vas_item_wave_pick | 拣货波次，算操作费用的拣货数据来自这里 |
| app_wms_vas_picking_slip / _stow_tag | 拣货单 / 上架标签 |
| app_wms_vas_action / _action_type | 操作日志 / 类型（CREATE、APPROVE、LINK EVENT、DC START、DC COMPLETE、FEE APPROVE、CLOSE、CANCEL、SLA Updates、ASN_OPEN、SET_TO_DRAFT 等） |
| app_wms_vas_action_result | 操作结果（处理数 qty_processed，杂费的数量从这里取） |
| app_wms_vas_photo | 照片 |
| app_wms_vas_doc / _doc_type / _doc_owner | 单据；类型 6 种，归属 1 客户 / 2 仓库 |
| app_wms_vas_fee | 增值服务和 `app_wms_fee` 的关联 |
| app_wms_vas_fee_estimation | 手工费用预估 |
| app_wms_vas_additional_cost / _labour_hour / _material_used | 附加成本 / 工时 / 耗材 与公共附加表的关联 |
| app_wms_vas_transfer_link | 和调拨的关联 |
| app_wms_vas_status / _type | 状态、类型维表 |
| app_wms_vas_inventory | 空表，代码里没有对应的仓储类，没在用 |

- 不以 `app_wms_vas` 开头但相关的表：`app_wms_asn_vas_link`（和入库单的关联）、`app_wms_fee`（费用明细，增值服务、调拨、入库单共用）、`remeasure_vas`（重测和增值服务的对应）。
- **旧表**：`vas_task*`、`vas_run`、`vas_manifest` 是旧版 V1 增值服务，2024-05-28 起停写（`vas_task` 最后创建 2024-05-27，2026-12-01 查询）。代码里仍有旧页面和 ADMIN 重测、退货、工具几处读它。`work_order_plan*` 不是增值服务的表，是旧版调拨（WOP），截至 2026-11-30 仍有新写入。
- BI 的 ETL 配置 97 名称里写着 `vas_task`，实际取数已改读 `app_wms_vas` 已完成的单（`BI/ETL/GrossMargin/HandlingRepository::getVasMainData`）。
- **容易认错的表**：`app_oms_service_label*`、`app_oms_label_tracking` 是买面单和物流轨迹，和增值服务的贴标无关；它们在 Production 库。

## 10. 代码在哪

| 用途 | 路径（前缀 `app/Modules/`） |
|---|---|
| 枚举 | `DB/WMS/Enum/VasStatus.php`、`VasType.php`、`VasInventorySource.php`、`VasActionType.php`、`VasDocType.php`、`VasDocOwner.php` |
| 跨端业务（审核、取消、关联） | `Business/BIZ/Repositories/VasRepository.php`、`Base/VasBaseRepository.php` |
| OMS 创建、编辑 | `Application/ShipSage/OMS/Repositories/VasV2Repository.php` |
| ADMIN（退回草稿、费用预估） | `Application/ShipSage/ADMIN/Repositories/VasRepository.php` |
| 仓库端（开始、完成、照片） | `Application/ShipSage/WMS/Repositories/VasRepository.php` |
| 上架和关闭入库单明细 | `Application/ShipSage/WMS/Repositories/StowTagPutAwayRepository.php`、`Business/BIZ/Repositories/Base/AsnBaseRepository.php` |
| 算费 | `Business/BIZ/Repositories/Fees/VasFeeRepository.php`（父类 `FeesRepository.php`） |
| 附加信息和确认费用 | `Business/BIZ/Repositories/Base/AdditionalBaseRepository.php` |
| 对外 API | `Version/V202608/Repositories/VasRepository.php`、`VasDocRepository.php` |
| 前端 | `client/ShipSage/pages/{oms,admin,oe,wms}/vas/`，组件 `client/ShipSage/components/pages/{oms,admin,oe,wms}/vas/` |

## 11. 2026-03 之后的主要变化

- 对外版本 API V202608 增加增值服务和单据接口（IT-15599）。
- ADMIN 可以把增值服务挂到收货中的入库单上（IT-15093）。
- WMS 入库单页面支持显示一个入库单下的多个增值服务（IT-15495）；创建入口仍限制一个入库单只挂一个。
- 在库来源按仓内实物库存校验，组装类按组件实物库存校验（IT-15114）。
- 关联入库单的增值服务可以退回草稿（IT-15168）。
- 上架后自动关闭关联的入库单明细（IT-16752）。
- 上传文件全站改存私有桶（IT-17090），增值服务附件随之改。
- 增值服务、入库单、调拨上传图片做清晰度校验，PDF 不校验（IT-13365）。
- 取消时重测类不再释放库存（IT-15767）。
