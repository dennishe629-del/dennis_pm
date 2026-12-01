# 核查记录：ShipSage_WMS_库存移动引擎深度分析.md（2026-12-01）

> 核查人：dennis.he（由只读核查代理执行，逐条对代码）。
> 被核文档：`Dennis_PM/docs/ShipSage_WMS_库存移动引擎深度分析.md`（核查前约 1021 行，已通读）。
> 核对基准：本地 `d:/code/wms.shipsage.com`，HEAD `3b13ed344`（2026-10-21，develop）。文档原基准 `32d957b4c`（2026-07-01）。10-21 之后的代码没有核对。代码仓库只读，没有做任何 git 写操作；没有查数据库。
> 参考了 `核查记录-20261130/07-系统文档-WMS-POD-审批合同.md` 第二节，但每条都重新对了代码。
> 依据一栏的路径都相对 `d:/code/wms.shipsage.com/`，行号是 2026-10-21 版的行号（正文已不写行号）。

**汇总：核对 166 条；成立 97 条，改正 52 条，补充 13 条，删除 2 条，未核实 2 条。**

常用文件缩写：
- `IM` = `src/Gaatu/CoreBundle/Util/Inventory/InventoryManager.php`
- `LM` = `src/Gaatu/CoreBundle/Util/Lot/LotV2Manager.php`
- `LIR` = `src/Gaatu/CoreBundle/Repository/LotInventoryV2Repository.php`
- `IR` = `src/Gaatu/CoreBundle/Repository/InventoryRepository.php`
- `ILC` = `src/Gaatu/ToolBundle/Controller/InventoryLogController.php`

---

## 一、文档头

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| 1 | 开头"核查结论（2026-11-30）"块，正文未改 | 改正 | 换成 2026-12-01 核查说明，列出仍未核实事项 | 本记录 |
| 2 | "分析时间 2026-08-17，行号对应 HEAD（`00179a3` 之后的 WMS 仓 `32d957b4c`）" | 改正：`32d957b4c` 提交日期 2026-07-01 | 写明初稿基准和本次基准 `3b13ed344`（10-21），作者 dennis.he | `git log -1 32d957b4c`；`git log -1` |
| 3 | 全文行号（`transfer` L1809-1997 等） | 改正：整体漂移，`transfer` 现在 1845 起 | 全部去掉，改成"文件 + 方法名" | `IM:1845` |

## 二、§1 方法签名与调用方

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| 4 | 签名注释"`$fromInventory` 可为 null（凭空创建库存）" | 改正：类型声明 `Inventory $fromInventory` 无默认 null，传 null 报类型错误；基准版同样如此（2020 年起） | 注释改为"类型声明不允许 null" | `IM:1845`；`git show 32d957b4c` 同方法 |
| 5 | "它被 29 处调用" | 改正 | 35 处（IM 内部 13，外部 22） | `grep -rnE -- "->transfer\(" src/Gaatu`（排除 `LotManager::transfer` 自身） |
| 6 | `pick()` 三处：普通拣货、VAS、WOP | 成立；VAS/WOP 仅波次/LTL 策略 | 补"仅波次/LTL" | `IM:254, 268, 302, 355` |
| 7 | `replenishmentFrom()` / `replenishmentTo()`，`user_action`='replenishment' | 成立 | 补 to_picking_container 取值 | `IM:521-531, 556-566` |
| 8 | `transferReturnGaylordInventory()`，returnGaylordTransfer | 成立 | 补 `lot_type`='AI'、info_in_* | `IM:2064-2078` |
| 9 | `inventoryUpdateForCartonPalletWopPick()`，`lot_type`=CARTON_PALLET_PICK | 成立 | 补 subtype 3 | `IM:3254-3263` |
| 10 | `robotPick()`、`pickV2()` 同普通拣货 | 成立 | — | `IM:4286-4294, 4602-4613` |
| 11 | `updateInventoryAfterStowTagPutAway()`，STOWTAGPUTAWAY | 补充：单据类型为 ASN 时用 HWI | 表中注明 | `IM:4673-4678, 4699` |
| 12 | `PickV2CartonPallet()` "`lot_type`='XDOCKPICK'" | 改正：键是 `lot_action_type` | 改键名 | `IM:4760, 4772` |
| 13 | `PickV2CartonPalletFinish()` lotData "—" | 改正：同样带 `lot_action_type`='XDOCKPICK' | 补上 | `IM:4806-4826` |
| 14 | `AsnManager::getAsnPutAwayInventory()` HWI | 成立 | — | `src/Gaatu/ReceivingBundle/Util/Asn/AsnManager.php:351-364` |
| 15 | `HeadwayManager` ASN V1 上架 HWI | 成立 | 补方法名 `getHeadwayPutAwayInventory()` | `src/Gaatu/ReceivingBundle/Util/Headway/HeadwayManager.php:887-899` |
| 16 | `PickManager` "Prepack 拣货" | 改正：调用处是 `robotFixPick()`，机器人数据丢失补记（单件/收缩膜）；prepacked 走 `pickSubtract`，不调 transfer | 改描述 | `src/Gaatu/ShippingBundle/Util/Pick/PickManager.php:3444, 3488-3505` |
| 17 | `PickV2Manager` → working 位 | 成立 | 补方法名 `finish()` | `src/Gaatu/ShippingBundle/Util/Pick/PickV2Manager.php:1266, 1356-1365` |
| 18 | `VasManager` VAS 上架 VASPUTAWAY | 成立 | 补方法名 `putAwayFinish()` | `src/Gaatu/ShippingBundle/Util/WorkOrder/VasManager.php:133-171` |
| 19 | `QATasksController` 质检上架 subtype 9 | 成立；`batchPutaway()` 不传 subtype，由 transfer 自动设 9 | 补说明 | `src/Gaatu/ReceivingBundle/Controller/QATasksController.php:1053-1060, 1553-1555`；`IM:1992-1997` |
| 20 | `GoBackController` 回库（含 bundle）无 lotData | 成立；两处源都是 assembly 位（WOP 组装品回库、VAS 回库） | 补说明 | `src/Gaatu/ReceivingBundle/Controller/GoBackController.php:726-744` |
| 21 | `InventoryLogController` 移库阶段 1（→ mobile） | 成立 | 方法 `transToMobileLocation()` | `ILC:432, 642` |
| 22 | 移库阶段 2（mobile → 目标位）3 处 | 成立 | 方法 `transScan()` | `ILC:716, 838, 864, 874` |
| 23 | 库位分配"`fromInventory` 可为 null" | 改正：null 分支走不通（先在 `$fromInventory->getQuantity()` 报错，transfer 也不接受 null） | 改描述 | `ILC:1058-1066`；`IM:1845` |
| 24 | BulkTransferCommand 系列"有 lotData" | 成立；lotData 是 `user_action`='containerTransfer' | 补取值 | `src/Gaatu/CoreBundle/Command/BulkTransferCommand.php:61-84`；`BulkTransferBySkuQtyCommand.php:57-67` |
| 25 | 调用表未列 | 补充：`slottingTransfer()`、`containerLocationTransfer()`、`ont5Transfer()`×2、`containerScan()`、`ILC::transfer()` | 加进表 | `IM:588`；`ILC:1265, 1461, 1471, 1707, 1860` |
| 26 | "差异 100% 由 `user_action` / `lot_action_type` / `lot_type` / `to_picking_container` 四个键决定" | 改正：还有 `lot_inventory_id`、`info_in_*`、`subtype_id`、操作单位、区域名；且 `lot_type` 只在 transfer 用，批次层只认 `lot_action_type` | 改写并加说明 | `IM:1898-1925, 1973-1977`；`LM:1867` |
| 27 | "这就是为什么这个方法有 6 层嵌套判断" | 删除：无法对应到具体结构 | 删掉 | `IM:1845-2037` |
| 28 | 未提 | 补充：不经 transfer 的"从指定库位起移"API 路径及 IT-16364 | §1 末尾补一段 | `IM:5056, 5246, 5317-5325, 5365-5373, 5804-5834`；`src/Gaatu/ApiBundle/Controller/InventoryController.php:237`；提交 `13ad46407`（2026-09-30） |

## 三、§2 调用图与写入矩阵

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| 29 | 调用图 ①-⑧ 各步 | 补充：HWI 非 SKU 的 qty_hold 块、目标侧批次仓库级行预建、后置补丁 | 图中补节点，去行号 | `IM:2007-2009`；`LM:713-743, 777-803` |
| 30 | `inventory` 总是写 2 行 | 成立 | — | `IM:1869-1880, 1945-1954` |
| 31 | `inventory_log` 2 条，testing 源时第二条 RECEIPTS/9 | 成立 | — | `IM:1985, 1995, 2011` |
| 32 | `warehouse_inventory` 仅当 `isUpdateWarehouseInventory` | 改正：补丁块和 `slottingTransfer()` 收尾另外直接调用 | 写明 | `IM:855-860, 2026, 591-593` |
| 33 | `lot_inventory_v2` 总是 | 成立 | — | `LM:760, 775` |
| 34 | `lot_warehouse_inventory` 仅当开关 true | 改正：目标侧分组行每次预建/刷新（含 qty_frozen 置 0）；行不存在时也新建；后置补丁不看开关 | 改写矩阵和 §3.3 | `LM:713-743, 977-1027, 777-803` |
| 35 | `lot_transaction_log` 2×N | 成立 | — | `LM:1958-1959` |
| 36 | 业务理由"库位间移动不改变仓库总量、traceId 时才更新" | 成立 | — | `IM:1969` 注释 |

## 四、§3 三个开关

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| 37 | `isTransferBetweenLocation` 代码（三种 user_action） | 改正：多了 slottingTransfer，并设 `user_action_type`='SlottingTransfer' | 更新代码 | `IM:1853-1861`；基准 diff |
| 38 | "判定为 true 的 4 种情况"（只列了 3 条） | 改正 | 改为 3 类，第 3 类含 4 个 user_action | 同上 |
| 39 | 控制 4 件事 | 成立；第 1 项补"containerTransfer / slottingTransfer 随后清零" | 补注 | `IM:1873-1877, 1979, 2015, 2032` |
| 40 | "`?:` 写法在本文件出现 4 次（L1835、L1991、updateLotQty L958、L997）" | 改正：transfer 内 2 处，updateLotQty 内 3 处（不在同一文件） | 改写 | `IM:1873, 2032`；`LM:958, 995, 1019` |
| 41 | 业务语义"仓内搬运占用继续保留" | 改正：containerTransfer / slottingTransfer 是清零并重排 | 分三类写 | `IM:1875-1877, 597`；`ILC:1263` |
| 42 | `isUpdateWarehouseInventory` 代码与"4 种 true" | 改正：多了 slottingTransfer，共 5 种；箱/托级 toTraceId 取 info_in_trace_id 或源箱号 | 更新 | `IM:1970, 1917` |
| 43 | CARTON_PALLET_PICK 强制 false | 成立 | — | `IM:1975-1977` |
| 44 | WI 分组键 `$aWhere` | 成立；另有虚拟 SKU 加 displayCode、muId 非空加 muId | 补注 | `IM:3504-3522` |
| 45 | "普通库内移库（无容器）完全不写 WI" | 改正：只对 SKU 级成立，箱/托级带箱号通常会写 | 限定 SKU 级 | `IM:1917, 1970` |
| 46 | `transferToLocation` 开关代码 | 成立 | — | `LM:751-754` |
| 47 | 品质 8/9 "强制不更新批次仓库级"（`= false`） | 改正：现在 `= true`，强制更新。基准版是 false，IT-14973（2026-07-15）改 | 改代码和说明 | `LM:912-915`；提交 `576ff0b4a` |
| 48 | 未提 | 补充：开关只管已存在行的数量/分配量 | §3.3 末尾补 | `LM:713-743, 979-982, 1001-1027` |
| 49 | 对照表 移库阶段 1/2 | 成立（SKU 级）；箱/托级 WI 通常为 true | 加备注 | `IM:1898-1918, 1970`；`LM:752` |
| 50 | 普通拣货 全 6 表 | 成立 | — | `IM:353-355, 1970`；`LM:751` |
| 51 | WOP/VAS 拣货 | 成立；另有目标侧批次仓库级预建行 | 补注 | `IM:261-302`；`LM:713-743` |
| 52 | ASN 上架 | 成立（SKU 级）；箱/托级不同 | 补注 | `IM:1970, 2007-2026`；`LM:751, 777-783` |
| 53 | 补货 全 6 表 | 成立 | — | `IM:1970, 2032`；`LM:752` |
| 54 | Stow Tag / VAS 上架 全 6 表 | 成立；Stow Tag 单据是 ASN 时按 HWI | 补注 | `IM:4673-4678` |
| 55 | 整箱整托 WOP 拣货 | 成立 | — | `IM:1975-1977` |
| 56 | 质检后上架 | 成立；补"不走补丁块，批次层后置补丁调整" | 补注 | `IM:1992-2000`；`LM:777-792` |
| 57 | Gaylord 行：WI false、批次仓库级"强制 false（condition 8/9）" | 改正：WI 视源 trace_id（Gaylord 库存带退货条码时为 true）；批次仓库级为 true（TBW，且 8/9 强制 true） | 改行 | `IM:1920-1923, 1970`；`LM:645-647, 752, 912-915` |
| 58 | 未列 | 补充：containerTransfer、库位调优移库两行 | 加行 | `IM:1853-1877, 1970` |
| 59 | 表下注释"WOP/VAS 拣货、ASN 上架、质检上架靠 L1975 补丁块和 qty_hold 间接维护" | 改正：只有 ASN 上架（SKU 级）走补丁块；质检上架不经补丁块；WOP/VAS 拣货源在拣货位，补丁块不触发 | 改写注释 | `IM:1992-2027` |

## 五、§4 逐段走读

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| 60 | 段② 代码 | 改正：清零条件加 slottingTransfer | 更新 | `IM:1875` |
| 61 | 超转静默纠正 | 成立 | — | `IM:1867-1884` |
| 62 | `updateUnconfirmedStatus()` qty<=0 → FROZEN（受盘点开关控制）；非 New → INACTIVE | 改正描述：两条件都不满足时保持原状态 | 改表 | `IM:2182-2198` |
| 63 | "拣空状态改两次，最终 FROZEN" | 改正：中间还有 `freeze()`；最终态取决于仓库盘点配置和品质 | 改写 | `IM:132-167, 357-361, 2167-2198` |
| 64 | `fromInventory` 可为 null，库位分配凭空创建库存，无 MOVE FROM | 改正：死代码，走不通 | 改写第 3 点 | `IM:1845, 1849, 1886-1888, 1988`；`ILC:1059-1066` |
| 65 | 段④ qtyPending 推导表 | 成立 | 加"MOVE TO 可带 qty_hold" | `IM:851-854, 1979, 2002-2012` |
| 66 | 拣货 MOVE FROM 让 WI allocated -= qty | 成立 | 加"仅开关为 true 时" | `IM:851-860` |
| 67 | 段⑥ testing 特例代码与业务意图 | 成立 | — | `IM:1991-2000` |
| 68 | 未提 | 补充：HWI 且非 SKU 级时 MOVE TO 带 qty_hold=-qty（2023-05 ST-15210 加入，基准版已有） | 段⑥补代码和说明 | `IM:2007-2009`；提交 `78e810338` |
| 69 | "中国仓 VDP 两次 RECEIPTS：ASN 上架 17 + 质检 9" | 改正：`putAway()` 对所有 ASN 上架单一律写 17；另补美国仓收货 RECEIPTS/8 | 改写陷阱说明 | `IM:401-403, 3639-3649, 1994` |
| 70 | 段⑦ 补丁块代码 | 成立 | — | `IM:2004-2027` |
| 71 | 补丁块作用（释放 hold/allocated、qty 传 0） | 成立 | 补"GoBack 回库可能走第三分支" | `IM:2019-2026` |
| 72 | 变量名与取值不符 | 成立 | — | `IM:2004-2005` |
| 73 | `Area.name` 自由文本 varchar(255) | 成立（实体定义）；线上命名未查数据 | 注明 | `src/Gaatu/CoreBundle/Entity/Area.php:41-43` |
| 74 | NPE："L1963 和 L1985 直接 getArea()->getName()" | 改正：取目标区域名在所有非 testing 分支都执行，不只在补丁块；取源区域名只在补丁块第三分支 | 改写 | `IM:2005, 2023`；`src/Gaatu/CoreBundle/Entity/Location.php:217-222` |

## 六、§5 匹配策略

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| 75 | container 分支：位+SKU+容器 | 成立；不比品质 | 补注 | `IM:1894-1896`；`IR:138-157` |
| 76 | SKU 分支 E1/E2 | 成立；E1 在箱号为空时不比箱号 | 补注 | `IM:1898-1905`；`IR:26-107` |
| 77 | STOWTAG 清空托号/箱号 | 成立 | 流程图拆成两个判断 | `IM:1907-1918` |
| 78 | Gaylord 取源托号/箱号 | 成立 | — | `IM:1920-1923` |
| 79 | carton/pallet 匹配"不含 condition" | 改正：未传品质，仓库方法默认 `conditionId = 1`，固定按全新匹配 | 改写 | `IM:1925`；`IR:1963-1991` |
| 80 | 新建时继承字段 | 成立 | 补 type=working | `IM:1929-1944` |
| 81 | 无条件覆盖字段 | 成立；company 取商品所属公司 | 补注 | `IM:1945-1950` |
| 82 | displayCode 无条件继承 | 成立 | — | `IM:1948` |
| 83 | "同位同 SKU 同箱号不同品质会合并到一行" | 改正：非全新品质每次新建一行；目标有同箱号全新行时才会合并进全新行 | 改写后果 | `IR:1968-1979` |
| 84 | 未提 | 补充：IT-16561 打包扣减按托号找拣货容器行 | §5 末尾补 | `IM:1757-1761`；提交 `3e15c965d`（2026-10-08） |

## 七、§6 分配量

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| 85 | 6.1 规则表"containerTransfer 清零" | 改正：slottingTransfer 也清零 | 更新 | `IM:1875` |
| 86 | 新建时构造函数初始化 0，to 侧不赋值 | 成立 | — | `src/Gaatu/CoreBundle/Entity/Inventory.php:185` |
| 87 | 未提 | 补充：库位调优移库完整分支（入口校验、transfer、仓库级释放、订单重排、取消其他任务） | §6.1 新增一段 | `IM:569-598`；`src/Gaatu/ReplenishmentBundle/Controller/ReplenishmentController.php:416-572`；`src/Gaatu/ShippingBundle/Util/ShipmentManager.php:117-170`；`LM:794-803, 1934`；`src/Gaatu/ReplenishmentBundle/Entity/Replenishment.php:22` |
| 88 | 6.2 transferToLocation 代码 | 成立 | — | `LM:748, 760, 769-775` |
| 89 | updateLotQty 特殊位、只 SKU 写分配 | 成立；补分配量越界校验 | 补代码 | `LM:917-920, 939-952, 958` |
| 90 | 判定表 上架类 | 成立 | 补注清零补丁 | `LM:748` |
| 91 | 拣货类 | 成立 | — | `LM:748, 917-920` |
| 92 | WOP 拣货 | 成立 | — | 同上 |
| 93 | 质检上架 | 成立 | — | `LM:769-772, 917-920` |
| 94 | 拣货位→拣货位直接移库"净释放 qty" | 改正：源批次分配量 < qty 时 SKU 级抛 Invalid quantity | 改行 | `LM:920, 939-951` |
| 95 | carton/pallet 不写分配量 | 成立 | — | `LM:958, 995, 1019` |
| 96 | 6.3 TBW 及原注释 | 成立 | — | `IM:2031-2032` |
| 97 | "不经 mobile 的直接移库（例如 BulkTransferCommand、GoBackController:742）" | 改正：BulkTransfer 带 containerTransfer，属于仓内搬运；GoBack 两处源是 assembly 位。实际这类调用方是 `ILC::transfer()`、`assignPosition()`、`containerScan()` | 改写 | `BulkTransferCommand.php:61-64`；`GoBackController.php:726-744`；`ILC:1066, 1707, 1860` |
| 98 | "两层都释放 → inventory_allocation 还在 → 可用量虚高" | 改正为有条件：分配量够扣时成立，不够扣时整笔报错；transfer 不碰 inventory_allocation | 改写 | `IM:1873`；`LM:939-951` |
| 99 | 未提 | 补充：`ILC::transfer()` 捕获异常回滚后仍提示成功 | §6.3 补一句 | `ILC:1857-1866` |
| 100 | 6.4 WI 分配量计算、SKU+traceId 清零、clamp | 成立（上次未核） | 补新建行只 SKU 级设分配、qty_hold 累加 | `IM:3539-3582` |
| 101 | 6.5 lot WH 分配量公式 | 成立（上次未核） | 补新建行分支 | `LM:987-995, 1003` |
| 102 | 补丁 HWI/testing 释放 qty_hold | 成立 | 补"不低于 0" | `LM:777-783` |
| 103 | 补丁 回拣货区 | 成立 | — | `LM:786-792` |
| 104 | 补丁 SingleInventoryTransfer | 改正：加 SlottingTransfer | 更新 | `LM:794-803` |
| 105 | `inventoryMonitor()` 调用被注释 | 成立；全代码无其他调用 | — | `LM:1034, 2193` |
| 106 | LotLog / LotException 设施 | 成立（实体存在） | — | `src/Gaatu/CoreBundle/Entity/LotLog.php`、`LotException.php` |

## 八、§7 批次层与事务

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| 107 | updateLot 移库分支代码 | 改正：`qty_only` 条件加 SlottingTransfer；补 muId/traceId/操作单位过滤 | 更新 | `LM:1914-1963` |
| 108 | 批次按 `lot.receiveDate ASC` | 成立 | — | `LIR:443` |
| 109 | 出库拣货 FEFO 按 lotAttr09 | 成立；其后按 location.level、location.id | 补注 | `LIR:118-133`；`PickManager.php:2497-2500`；`PickV2Manager.php:1218-1221` |
| 110 | 多有效期禁止移库的拦截 | 成立（在 `transToMobileLocation()`，同一次多件移库同 SKU 不同有效期也拦） | 改方法名 | `ILC:545-600` |
| 111 | 可用量三档 | 成立 | — | `LIR:401-407` |
| 112 | 7.2 静默截断 | 成立；10-21 前未改，IT-16364 改的是另一条路径 | 补注；补"指定单批次也会截断" | `LM:1939-1962`；`IM:5317-5373` |
| 113 | 7.3 负数三种处理 | 成立；补批次仓库级仍截到 0 | 补注 | `LM:922-934, 993` |
| 114 | 层间后果 | 成立；updateLot 会重新包装异常 | 补注 | `LM:2030-2032` |
| 115 | Invalid quantity 校验 | 成立 | — | `LM:939-951` |
| 116 | transfer 无事务、多次 flush | 成立 | — | `IM:1845-2037`（仅 1954 处 flush，其余在被调方法） |
| 117 | InventoryLogController 11 | 成立 | — | `grep -c beginTransaction` |
| 118 | HeadwayController 14 | 成立 | — | 同上 |
| 119 | PickController 6（含 rollBack） | 改正：5（rollback 5），基准版也是 5 | 改数 | 同上；`git show 32d957b4c:` 同文件 |
| 120 | QATasksController 6 | 成立 | — | `QATasksController.php:445…1522` |
| 121 | PickV2Controller 3 | 成立 | — | `grep -c` |
| 122 | GoBackController 2"需核对是否都在事务内" | 改正（已核）：两处 transfer 都在 `scan()` 的同一事务内 | 改为 ✅ | `GoBackController.php:669, 728, 744, 753` |
| 123 | AsnController 2"同上" | 改正（已核）：调 `getAsnPutAwayInventory()` 处在事务内 | 改为 ✅ | `src/Gaatu/ReceivingBundle/Controller/AsnController.php:490, 499` |
| 124 | AsnManager 0 | 成立 | — | `grep -c` |
| 125 | PickManager 0 | 成立 | — | `grep -c` |
| 126 | InventoryManager 2 | 改正：真正开事务的只有 1 处，另 1 处是注释 | 改数 | `IM:228, 986` |
| 127 | 未列 | 补充：ReplenishmentController 3、BulkTransfer 系列各 1 | 加行 | `ReplenishmentController.php:549, 731, 854`；两个 Command 文件 |

## 九、§8 副作用

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| 128 | createInventoryLog 副作用代码 | 成立 | — | `IM:751-767` |
| 129 | 触发条件 qty<=0 且 traceId 空，豁免 assembly/container | 成立；补 `freeze()` 内部条件 | 补注 | `IM:138-140` |
| 130 | transfer 三处传 createCycleCount=false | 成立 | — | `IM:1985-1986, 1995-1996, 2011-2012` |
| 131 | 盘点由 `pick()` 显式 `freeze()` | 改正补全：`pickV2()` 同样拣空时调；`robotPick()`、`replenishmentFrom()` 只在超扣时调 | 改写 | `IM:357-359, 4614-4617, 4296-4299, 534-536` |
| 132 | 副作用 B 无条件；查 CREATED 且有 pick 指向该 inventory | 成立；另排除包材 | 补注 | `IM:759-766`；`src/Gaatu/CoreBundle/Repository/ShipmentRepository.php:2176-2197` |
| 133 | SYNCED 会重新 createPicks | 成立 | 补 CreatePicksCommand | `src/Gaatu/ShippingBundle/Command/CreatePicksCommand.php:47, 61`；`ShipmentRepository.php:3070-3077` |
| 134 | 两个现场现象（Missing 后任务消失又重现、移库高峰拣货队列不稳） | 未核实：是运行现象，代码只能说明机制存在 | 保留原文 | — |

## 十、§9 数量口径

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| 135 | DB 口径不限库位类型（13 种） | 成立；另按品质、箱级按箱号、托级/多维隔离按托号过滤 | 补注 | `IM:776-789`；`IR:914-949`；`src/Gaatu/CoreBundle/Entity/Location.php:27-41` |
| 136 | Webhook 口径 7 种 | 成立 | — | `IM:832-866` |
| 137 | 差异表 | 成立 | — | 同上 |
| 138 | bigpo 是可发库存（PickManager 会从 bigpo 拣） | 成立 | 改为方法名 `createPicks()` | `PickManager.php:2235, 2322` |
| 139 | `is_container=1` "推测是 8/9" | 改正：迁移脚本设的是 Customized(4)、Parts(5)；当前库里取值未查 | 改写 | `database/migrations/2020_11_11_update_inventory_condition_type.sql:2` |

## 十一、§10 风险清单

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| R1 | 批次数量不足静默截断 | 成立 | 位置改方法名，补指定单批次 | `LM:1939-1962` |
| R2 | 层间负数不一致 + 事务不保证 | 成立 | — | `IM:1869`；`LM:922-934` |
| R3 | 直接移库释放分配量（BulkTransferCommand、GoBackController:742） | 改正：例子不对；分配量不够时整笔报错；工具页吞异常 | 改写 | 见 #94、#97、#98、#99 |
| R4 | 未挂 Area Fatal，"走到补丁块"时 | 改正：所有非 testing 分支都会取目标区域名 | 改触发条件 | `IM:2005, 2023` |
| R5 | 补丁块依赖区域名字面量 | 成立 | — | `IM:2017` |
| R6 | 移库批次恒为 FIFO | 成立 | — | `LIR:443` |
| R7 | WI 匹配 muId 为空不约束 | 成立 | 补多维隔离公司影响 | `IM:3515-3524` |
| R8 | VDP 两次 RECEIPTS | 成立 | 改写来源描述 | `IM:401-403, 1994` |
| R9 | DB 与 Webhook 口径不同 | 成立；补箱/托级 DB 口径 | 补注 | `IM:789, 833` |
| R10 | 加锁顺序：拣货先锁 inventory，移库直接锁 WI → 交叉 | 改正：移库在 transfer 里先 flush inventory 的更新，事务内同样先持 inventory 行锁；可能的死锁面是方向相反的并发移动。均为推断 | 改写 | `IM:244, 1954, 3530`；`LM:902, 978` |
| R11 | carton/pallet 分配量永不更新 | 成立 | — | `LM:958, 995, 1019` |
| R12 | carton/pallet 匹配不含 condition | 改正：固定按品质 1 | 改写 | `IR:1963-1979` |
| R13 | displayCode 继承 | 成立 | — | `IM:1948` |
| R14 | fromInventory=null 凭空造库存 | 改正：该分支报错走不通 | 改写 | `ILC:1059-1066`；`IM:1845` |
| R15 | 常量 'SKU' 8 处 vs 字面量 'sku' 60 处 | 改正：常量（含 HANDLING_UNITS）引用 12 处；与 'sku' 做 ==/!= 比较约 53 处（grep 粗计）；抽查未见控制流误用，未逐处核 | 改数并注明粗计 | `src/Gaatu/CoreBundle/Entity/HandlingUnit.php:18-30`；`grep -rn "HANDLE_BY_SKU_NAME\|HandlingUnit::HANDLING_UNITS"`；`grep -rnoE "[=!]=\s*'sku'\|'sku'\s*[=!]="` |
| R16 | inventoryMonitor 被注释 | 成立 | — | `LM:1034` |
| R17 | 未提 | 补充：每次移动把目标侧批次行 qty_frozen 置 0（影响未核实） | 新增第 17 条 | `LM:706, 736` |

## 十二、§11 时序图

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| 157 | 普通拣货时序 | 改正小处：to 侧 updateLotQty 传的是 +qty（被特殊位强制为 0）而非 +0；`updateUnconfirmedStatus` 不一定 FROZEN；补预建行；其余成立 | 更新图 | `PickController.php:982-988`；`PickManager.php:1116`；`IM:244, 345-361`；`LM:772-775, 917-920` |

## 十三、§12 实操结论

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| 158 | 问题 1"搬货但订单不受影响必须经 mobile 或显式传 user_action" | 改正：containerTransfer / slottingTransfer 会清零占用并重排订单 | 改写 | `IM:1875`；`ShipmentManager.php:137-170` |
| 159 | 问题 2-5 | 成立（第 4 条补"固定按品质 1 匹配"） | 小改 | 见前文 |
| 160 | 入库量"17 与 9 是同一批货两个阶段" | 改正：补子类型 8；17 与 9"可能"是同一批 | 改写 | `IM:401-403, 3639-3640, 1994` |
| 161 | 出库量"subtype 1 普通 / 7 重发 / 2-5 各类 WOP" | 删除：打包扣减只看到 subtype 1；7 是在拣货时赋值但拣货记 MOVE；2-5 的含义要查 `inventory_log_subtype` 表数据，本次不查 | 删掉子类型列举，注明未核实 | `IM:1772-1775, 340-351` |
| 162 | 其他口径行（总库存、可售、移库、批次、分配量） | 成立（总库存行补"箱/托级只是单箱/单托"） | 小改 | 见 §9 |
| 163 | 排查路径 | 补充：重排订单、直接移库报错、工具页吞异常 | 加两行、改一行 | 见前文 |
| 164 | P1"3 处补丁 + 2 个 hack" | 改正：3 个 hack | 改数 | `LM:794-803` |
| 165 | 一句话总结"9 类动作、2 个 hack" | 改正 | 10 类以上、3 个 hack | 见 §1 表 |

## 十四、未核实事项（正文已标注）

1. §7.1 多有效期拦截是否"为了规避 FIFO 排序缺陷"：代码没有注释说明，保留为推断。
2. §8 两个现场现象：运行现象，代码只能证明机制存在。

另有几处正文已改正、但其中的数据部分没查（只允许查表结构）：区域命名是否规范、有没有未挂区域的库位、`is_container` 当前取值、`inventory_log_subtype` 各子类型名称。运行时推断（§6.3 直接移库报错、R10 死锁面、R17 冻结量清零影响）没有在运行环境验证。

## 十五、代码里看到但正文没有展开的改动（2026-07-01 之后）

- IT-15541（2026-08-11）：`LM::allowTransferToLocation()` 对 HWI 且无批次品类的商品直接放行（移库前置校验，不在 transfer 内）。
- IT-14547（2026-08）：`IM::inventoryAssemblyDisassembly()` 改按商品 ID 传参。
- `IM::returnPutaway()` 加数量时同步置 ACTIVE；`findReturnInventory()` 去掉 active 过滤。
- `LIR::getFromProductAndWarehouseAndTypeByLot()` 排序加 `location.id ASC`（IT-15875）。
