# ShipSage WMS 库存移动引擎深度分析

<!-- 核查结论 2026-12-01 -->
> ## 核查说明（2026-12-01）
>
> 2026-12-01 已按 WMS 代码（`d:/code/wms.shipsage.com`，HEAD `3b13ed344`，2026-10-21 版）逐条核对并直接改正正文。逐条依据见 [核查记录-20261201/10-WMS库存移动引擎.md](./核查记录-20261201/10-WMS库存移动引擎.md)。本地代码只到 10-21，之后的改动没有核对。
>
> 这次改动较大的地方：品质 8/9 的批次仓库级开关改为"强制更新"；补上第 4 种仓内搬运"库位调优移库"；调用方从 29 处改为 35 处；§10 第 3、4、10、12、14 条风险的结论改写；全文去掉行号，改成"文件 + 方法名"。
>
> **仍未核实的事项**：
> - 库存数据层面的事实：线上有没有未挂区域的库位、区域名是否都是小写标准名、`inventory_condition_type.is_container` 当前取值（代码迁移脚本写的是品质 4、5）、`inventory_log_subtype` 各子类型名称。只能查数据，本次只允许查表结构，没有查。
> - 运行时行为：§6.3 直接移库抛"Invalid quantity"、§10 第 10 条死锁面、第 17 条 `qty_frozen` 被清零的影响，都是读代码得出的推断，没有在运行环境验证。
> - 2026-10-21 之后的代码改动。

---

> 本文是 [ShipSage_WMS_全景分析.md](./ShipSage_WMS_全景分析.md) 的配套深读，聚焦 `InventoryManager::transfer()` 及其调用链。
> 作者：dennis.he。初稿 2026-08-17（当时依据 WMS 提交 `32d957b4c`，2026-07-01）；2026-12-01 按 WMS 代码 2026-10-21 版（`3b13ed344`）逐条修订。
> 文中代码路径都相对 `d:/code/wms.shipsage.com/src/Gaatu/`，只写"文件 + 方法名"，不写行号。

---

## 目录

- [1. 为什么这个方法是系统的心脏](#1-为什么这个方法是系统的心脏)
- [2. 完整调用图与六表写入责任矩阵](#2-完整调用图与六表写入责任矩阵)
- [3. 三个决定一切的开关](#3-三个决定一切的开关)
- [4. 逐段走读](#4-逐段走读)
- [5. toInventory 匹配策略 —— 决定「合并」还是「新建库存行」](#5-toinventory-匹配策略--决定合并还是新建库存行)
- [6. qty_allocated 的迁移语义（最难的部分）](#6-qty_allocated-的迁移语义最难的部分)
- [7. 批次层：FIFO 拆分与两条流水](#7-批次层fifo-拆分与两条流水)
- [8. 两个隐藏副作用](#8-两个隐藏副作用)
- [9. 数量口径陷阱：product_qty_after 有两个值](#9-数量口径陷阱product_qty_after-有两个值)
- [10. 一致性风险清单](#10-一致性风险清单)
- [11. 完整时序图](#11-完整时序图)
- [12. 给 PM 的实操结论](#12-给-pm-的实操结论)

---

## 1. 为什么这个方法是系统的心脏

`transfer()` 的方法签名（`CoreBundle/Util/Inventory/InventoryManager.php` 的 `transfer()`）：

```php
public function transfer(
    Product   $product,
    Inventory $fromInventory,     // 类型声明不允许 null（见 §4 段②第 3 点）
    Location  $toLocation,
    $quantity,
    User      $user,
    $container = null,            // NestedContainer
    $shipment  = null,
    $lotData   = null             // ★ 行为差异主要靠这个数组驱动
)
```

**它被 35 处调用**（`InventoryManager` 内部 13 处，其他文件 22 处），覆盖几乎所有库存动作：

| 调用方（文件 + 方法） | 业务动作 | 关键 `lotData` |
|---|---|---|
| `InventoryManager::pick()`（普通拣货分支） | **普通拣货** → 拣货容器位 | `to_picking_container` = 车条码\|pickRunId，`lot_inventory_id` |
| `InventoryManager::pick()`（VAS 分支，仅波次/LTL 策略） | VAS 拣货 → assembly 位 | `subtype_id`=1，`lot_inventory_id` |
| `InventoryManager::pick()`（WOP 分支，仅波次/LTL 策略） | WOP 拣货 → assembly 位 | `subtype_id`=1，`lot_inventory_id` |
| `InventoryManager::replenishmentFrom()` | **补货取出** → 拣货容器位 | `user_action`='replenishment'，`to_picking_container` = 车条码\|RP-补货单号 |
| `InventoryManager::replenishmentTo()` | **补货放入** | `user_action`='replenishment' |
| `InventoryManager::slottingTransfer()` | **库位调优移库**（2026-07 之后新增） | `user_action`='slottingTransfer'，`lot_action_type`='ST'（会被改成 TBW） |
| `InventoryManager::transferReturnGaylordInventory()` | Gaylord 退货箱移库 | `user_action`='returnGaylordTransfer'，`lot_type`='AI'，`info_in_mu_id` / `info_in_trace_id` |
| `InventoryManager::inventoryUpdateForCartonPalletWopPick()` | 整箱/整托 WOP 拣货 → assembly 位 | `lot_type`=CARTON/PALLET PICK，`subtype_id`=3 |
| `InventoryManager::robotPick()` | **AMR 机器人拣货** | 同普通拣货 |
| `InventoryManager::pickV2()` | **新版拣货** | 同普通拣货 |
| `InventoryManager::updateInventoryAfterStowTagPutAway()` | Stow Tag 上架 | `lot_action_type`='STOWTAGPUTAWAY'；单据类型为 ASN 时是 'HWI' |
| `InventoryManager::PickV2CartonPallet()` | 调拨整箱整托拣货（虚拟 SKU）→ 拣货容器位 | `lot_action_type`='XDOCKPICK'，`info_in_mu_id` 或 `info_in_trace_id` |
| `InventoryManager::PickV2CartonPalletFinish()` | 同上收尾：拣货容器位 → working 位 | `lot_action_type`='XDOCKPICK' |
| `ReceivingBundle/Util/Asn/AsnManager::getAsnPutAwayInventory()` | **ASN V2 上架** | `lot_action_type`='HWI' |
| `ReceivingBundle/Util/Headway/HeadwayManager::getHeadwayPutAwayInventory()` | **ASN V1 上架** | `lot_action_type`='HWI' |
| `ShippingBundle/Util/Pick/PickManager::robotFixPick()` | 机器人拣货数据丢失后补记（单件/收缩膜策略）→ 目的容器 | `to_picking_container`，`lot_inventory_id` |
| `ShippingBundle/Util/Pick/PickV2Manager::finish()` | 拣货容器位 → working 位 | `to_picking_container` |
| `ShippingBundle/Util/WorkOrder/VasManager::putAwayFinish()` | **VAS 上架**（working 位 → 目标位） | `lot_action_type`='VASPUTAWAY' |
| `ReceivingBundle/Controller/QATasksController::qaScan()`、`::batchPutaway()` | **质检后上架**（testing 位 → 目标位） | qaScan 传 `subtype_id`=9；batchPutaway 不传，由 transfer 在源为 testing 位时自动设 9 |
| `ReceivingBundle/Controller/GoBackController::scan()`（2 处） | WOP 组装品回库、VAS 回库（都是 assembly 位 → 目标位） | **无 lotData** |
| `ToolBundle/Controller/InventoryLogController::transToMobileLocation()` | **移库阶段 1**（→ mobile 位） | **无 lotData** |
| `ToolBundle/Controller/InventoryLogController::transScan()`（3 处） | **移库阶段 2**（mobile → 目标位） | **无 lotData** |
| `ToolBundle/Controller/InventoryLogController::assignPosition()`（2 处） | 库位分配 | **无 lotData**；其中一处传 null 作源库存，见 §4 段② |
| `ToolBundle/Controller/InventoryLogController::containerLocationTransfer()` | 单库存移库（SKU/箱/托） | `user_action`='containerTransfer' |
| `ToolBundle/Controller/InventoryLogController::ont5Transfer()`（2 处） | ONT5 临时整位移库 | `user_action`='containerTransfer' |
| `ToolBundle/Controller/InventoryLogController::containerScan()` | 嵌套容器整体上架 | 传 `$container`，无 lotData |
| `ToolBundle/Controller/InventoryLogController::transfer()` | 工具页直接移库（不经 mobile） | **无 lotData** |
| `CoreBundle/Command/BulkTransferCommand`、`BulkTransferBySkuQtyCommand`（`executeCommand()`） | 批量移库脚本（ONT5） | `user_action`='containerTransfer' |

> **关键认知**：拣货、上架、补货、移库、库位调优、质检、Gaylord、Stow Tag、VAS、机器人 —— **全部走同一个方法**。差异主要由 `$lotData` 里的 `user_action` / `lot_action_type` / `lot_type` / `to_picking_container` 四个键决定，另有 `lot_inventory_id`、`info_in_mu_id` / `info_in_trace_id`、`subtype_id` 等辅助键，以及源/目标库位的 `type`、目标库位所属区域的名称、操作单位（SKU / 箱 / 托）。
>
> 注意 `lot_type` 和 `lot_action_type` 是两个键：`transfer()` 只用 `lot_type` 判断"整箱整托拣货不更新仓库级"；批次层（`LotV2Manager::updateLot()`）只认 `lot_action_type`。

> 另有一套**不经 `transfer()`** 的移库：API `ApiBundle/Controller/InventoryController::postInventoriesTransfersAction()` → `InventoryManager::updateInventoryForStartFromLocation()` → `transferForStartFromLocation()`，自己分别改库位级、批次级、仓库级各表。IT-16364（2026-09-30）改了这条路径：批次实际数量为 0 时跳过、移动数量不足时抛错（调用方整单回滚）；VAS 的已拣数量改按实际移动数回写（`updateVasItemQtyPicked()`）。本文其余部分只讲 `transfer()`。

---

## 2. 完整调用图与六表写入责任矩阵

### 2.1 调用图

```mermaid
flowchart TD
    T["InventoryManager::transfer()"]

    T --> S1["① 计算 isTransferBetweenLocation"]
    S1 --> S2["② 扣减 fromInventory<br/>【写 inventory】"]
    S2 --> S3["③ 定位/新建 toInventory，flush<br/>【写 inventory】"]
    S3 --> S4["④ 计算 isUpdateWarehouseInventory"]
    S4 --> S5["⑤ createInventoryLog(MOVE FROM)"]
    S5 --> S6["⑥ createInventoryLog(MOVE TO)<br/>或 RECEIPTS/9（源为 testing 位）<br/>HWI 且非 SKU 级时带 qty_hold 释放"]
    S6 --> S7["⑦ 非拣货区→拣货区 补丁块<br/>（仅非 testing 分支）"]
    S7 --> S8["⑧ LotV2Manager::updateLot()<br/>（仓内搬运时 lot_action_type 先改成 TBW）"]

    S5 --> CIL["createInventoryLog()"]
    S6 --> CIL
    CIL --> CIL1["副作用A：qty<=0 且 traceId 为空<br/>→ freeze() 触发 PCC（transfer 里关闭）"]
    CIL --> CIL2["副作用B：把依赖该 inventory 的<br/>CREATED shipment 打回 SYNCED"]
    CIL --> CIL3["【写 inventory_log】"]
    CIL --> UOW["updateOrCreateWarehouseInventory()<br/>【写 warehouse_inventory】<br/>⚠ 仅当 isUpdateWarehouseInventory"]
    CIL --> WH["webhookManager.trigger(SET_INVENTORY)"]

    S7 --> UOW

    S8 --> UL["LotV2Manager::updateLot()"]
    UL --> UL1["上游指定 lot_inventory_id 时直接用该批次；<br/>否则按 lot.receiveDate ASC 取源批次<br/>LotInventoryV2Repository::getFromLocationAndProductLotAttrs()"]
    UL1 --> TTL["逐批次 transferToLocation()"]
    TTL --> TTL0["预建/刷新目标侧 lot_warehouse_inventory 行<br/>【写 lot_warehouse_inventory】"]
    TTL --> ULQ1["updateLotQty(from, -qty, -alloc)<br/>【写 lot_inventory_v2】<br/>【写 lot_warehouse_inventory】⚠ 受开关控制"]
    TTL --> ULQ2["updateLotQty(to, +qty, +alloc)<br/>【写 lot_inventory_v2】<br/>【写 lot_warehouse_inventory】⚠ 受开关控制"]
    TTL --> PATCH["3 处后置补丁（qty_hold / qty_allocated）<br/>【写 lot_inventory_v2 / lot_warehouse_inventory】"]
    UL --> CLTL["createLotTransactionLog × 2<br/>（MOVE FROM + MOVE TO）<br/>【写 lot_transaction_log】"]
```

### 2.2 六表写入责任矩阵 ★

| # | 表 | 由谁写 | 写入条件 | 每次 transfer 写几行 |
|---|---|---|---|---|
| 1 | `inventory` | `transfer()` 直接 | **总是** | 2 行（from 更新 + to 更新/新建） |
| 2 | `inventory_log` | `createInventoryLog()` | **总是** | **2 条**（MOVE FROM + MOVE TO；源为 testing 位时第二条变 RECEIPTS/9） |
| 3 | `warehouse_inventory` | `updateOrCreateWarehouseInventory()` | ⚠ 由 `createInventoryLog()` 调用时**仅当 `$isUpdateWarehouseInventory = true`**；另外 §4 段⑦补丁块、`slottingTransfer()` 收尾会单独调用 | 0 至 3 行 |
| 4 | `lot_inventory_v2` | `updateLotQty()`（经 `transferToLocation()`） | **总是** | 2×N 行（N = 涉及批次数） |
| 5 | `lot_warehouse_inventory` | `transferToLocation()` + `updateLotQty()` | 数量和分配量的常规更新⚠ **仅当 `$isUpdateLotWarehouseInventory = true` 且该行已存在**；但目标侧分组行每次都会被预建或刷新（含 `qty_frozen` 置 0），行不存在时 `updateLotQty()` 也会新建，后置补丁不看开关 | 视情况 |
| 6 | `lot_transaction_log` | `createLotTransactionLog()` | **总是**（`updateLot()` 的移库分支） | **2×N 条** |

**这张表是理解「四层库存为什么会不一致」的关键**：

- `inventory` 和 `lot_inventory_v2` 是**无条件**同步的（库位级两层）
- `warehouse_inventory` 和 `lot_warehouse_inventory` 是**有条件**同步的（仓库级两层）

条件的业务理由：**库位间移动不改变仓库总量**，所以仓库级两层默认不动。只有当移动**改变了仓库级的分组键**（主要是 `trace_id`，即货进了容器）或属于几类指定动作时才更新。

> ⚠️ 但两个开关的条件**不一致**（见第 3 章），仓库级两层可能只有一层被更新。

---

## 3. 三个决定一切的开关

### 3.1 `$isTransferBetweenLocation` —— 「这是仓内搬运，还是消耗」

`InventoryManager::transfer()` 开头：

```php
$mobileLocation = [Location::TYPE_MOBILE];
$isTransferBetweenLocation = in_array($toLocation->getType(), $mobileLocation)
                          || in_array($fromInventory->getLocation()->getType(), $mobileLocation);

$userAction = $lotData['user_action'] ?? '';
if ($userAction == 'replenishment' || $userAction == 'containerTransfer'
    || $userAction == 'returnGaylordTransfer' || $userAction == 'slottingTransfer') {
    $isTransferBetweenLocation = true;
    if ($userAction == 'containerTransfer') {
        $lotData['user_action_type'] = 'SingleInventoryTransfer';
    }
    if ($userAction == 'slottingTransfer') {
        $lotData['user_action_type'] = 'SlottingTransfer';
    }
}
```

**判定为 true 的 3 类情况**：
1. 目标库位是 `mobile` 类型（移库阶段 1）
2. 源库位是 `mobile` 类型（移库阶段 2）
3. `user_action ∈ {replenishment, containerTransfer, returnGaylordTransfer, slottingTransfer}`

**它控制 4 件事**：

| 影响点 | 位置 | true 时的行为 |
|---|---|---|
| **不按数量释放 `fromInventory.qty_allocated`** | 段② | 跳过 `setQuantityAllocated()`（但 containerTransfer / slottingTransfer 随后会整行清零，见 §6.1） |
| MOVE FROM 的 `qtyPending` 传数组 `['qty_pending'=>0]` 而非标量 `0` | 段④ | → 让 `createInventoryLog` 内部 `qtyPending = 0` |
| 强制 `lot_action_type = 'TBW'` | 段⑦之后、调 `updateLot()` 之前 | → 批次层进入 TBW 分支（源为 testing 位的分支不改） |
| 跳过「非拣货区→拣货区」补丁块 | 段⑦ | — |

**PHP 惯用法要特别注意**：

```php
$isTransferBetweenLocation ?: $fromInventory->setQuantityAllocated(max(0, $newQuantityAllocated));
```

`A ?: B` 在 A 为真时**不执行** B。所以：**`isTransferBetweenLocation = true` → 不释放分配量**。

> 这种"条件为真时跳过"的写法在 `transfer()` 里有 2 处（释放分配量、改 TBW：`!$isTransferBetweenLocation ?: ... = 'TBW'`），在 `LotV2Manager::updateLotQty()` 里有 3 处（非 SKU 级不写 `qty_allocated` 的三处）。`InventoryManager` 其他方法里还有多处同类写法。读代码时极易读反。

**业务语义**：
- **只搬位置、保留占用**（mobile 两段式移库 / 补货 / Gaylord 移库）：货只是换了位置，订单占用**继续保留**。
- **搬位置并重新分配**（containerTransfer 单库存移库、slottingTransfer 库位调优移库）：源库存的占用**整行清零**，相关订单打回重新分配（见 §6.1、§8）。
- **消耗性移动**（拣货等）：货离开可分配池，占用按数量**释放**。

### 3.2 `$isUpdateWarehouseInventory` —— 「仓库级要不要动」

`InventoryManager::transfer()` 段④：

```php
// Trace id is not empty, There will be new warehouse_inventory
$isUpdateWarehouseInventory = !empty($toTraceId)
                           || 'replenishment' == $userAction
                           || 'slottingTransfer' == $userAction
                           || in_array($lotActionType, ['STOWTAGPUTAWAY', 'VASPUTAWAY']);

// Do not update warehouse inventory if only picking
$lotType = !empty($lotData['lot_type']) ? $lotData['lot_type'] : '';
if (InventoryLog::TYPE_CARTON_PALLET_PICK == $lotType) {
    $isUpdateWarehouseInventory = false;   // ★ 整箱整托拣货强制不更新
}
```

**true 的 5 种情况**：
1. `$toTraceId` 非空 —— SKU 级时取 `to_picking_container`（拣到车/Tote 里）；箱/托级时取 `info_in_trace_id`，没有就沿用源库存的 trace_id（箱号）
2. 补货
3. 库位调优移库
4. Stow Tag 上架
5. VAS 上架

**为什么 traceId 非空就必须更新**：`warehouse_inventory` 的分组键包含 `trace_id`（`InventoryManager::updateOrCreateWarehouseInventory()`）：

```php
$aWhere = ['product', 'warehouse', 'condition', 'traceId', 'handlingUnit', 'container'];
// 虚拟 SKU 再加 displayCode；muId 非空时再加 muId（SKU 级 muId 一律按空处理，品质 8/9 除外）
```

货从「无容器」变成「在 XX 车里」，仓库级就出现了一行**新的分组**，必须建/更新。

**结论：SKU 级的普通库内移库（无容器、不带上述 user_action）不写 `warehouse_inventory`。** 这是设计意图 —— 仓库级总量确实没变。箱/托级库存因为带箱号，移库时通常会写（同一分组行一减一加，数量净变 0）。

### 3.3 `$isUpdateLotWarehouseInventory` —— 批次仓库级要不要动

`LotV2Manager::transferToLocation()`：

```php
$isUpdateLotWarehouseInventory = !empty($traceId);
if (in_array($lotType, ['TBW', 'STOWTAGPUTAWAY', 'VASPUTAWAY'])) {
    $isUpdateLotWarehouseInventory = true;
}
```

这里的 `$lotType` 是 `lot_action_type`；`$traceId` 优先取 `to_picking_container`，为空时按动作类型取源批次的 trace_id 或置空。

另外在 `LotV2Manager::updateLotQty()` 里有一处按品质强制打开：

```php
if (in_array($lotInventory->getCondition()->getId(), ["8", "9"])) {   // QUARANTINE / STORED
    $lotWarehouseInventoryMuId = $lotInventory->getMuId();
    $isUpdateLotWarehouseInventory = true;    // ★ 隔离/存储品质强制更新批次仓库级
}
```

> 这一处在 2026-07-01 的版本里是 `false`（强制不更新），2026-07-15 的提交 IT-14973（"subtract from gaylord inventory"）改成了 `true`。

**这个开关只管"已存在的批次仓库级行要不要改数量和分配量"**。下面三种写入不看它：
- `transferToLocation()` 每次都会按（批次、仓库、托号、箱号）查找目标侧的 `lot_warehouse_inventory` 行，没有就新建（数量 0），有就刷新字段并把 `qty_frozen` 置 0，然后立即 flush。
- `updateLotQty()` 找不到对应行时直接新建一行。
- `transferToLocation()` 末尾的 3 处后置补丁（§6.5）直接改 `qty_hold` / `qty_allocated`。

### 3.4 三个开关的对照表 ★★

下表按 SKU 级库存写，箱/托级的差异写在备注里。

| 场景 | `isTransferBetween` | `isUpdateWarehouseInv` | `isUpdateLotWarehouseInv` | 实际写入的表 |
|---|---|---|---|---|
| 移库阶段1（→ mobile） | ✅ true | ❌ false（无 traceId；箱/托级通常为 true） | ✅ **true**（lotType 被改成 TBW） | inventory, inventory_log, lot_inventory_v2, **lot_warehouse_inventory**, lot_transaction_log |
| 移库阶段2（mobile → 目标位） | ✅ true | ❌ false（同上） | ✅ **true**（TBW） | 同上 |
| 单库存移库 containerTransfer | ✅ true | ❌ false（同上） | ✅ true（TBW） | 同上；源库存占用清零 |
| **库位调优移库** slottingTransfer | ✅ true | ✅ **强制 true** | ✅ true（TBW） | **全 6 张表**；收尾再释放一次仓库级分配量并重排订单（§6.1） |
| **普通拣货**（→ 拣货车） | ❌ false | ✅ **true**（有 to_picking_container） | ✅ **true**（traceId 非空） | **全 6 张表** |
| WOP/VAS 拣货（→ assembly 位） | ❌ false | ❌ false（无 traceId） | ❌ **false** | inventory, inventory_log, lot_inventory_v2, lot_transaction_log（+ 目标侧 lot_warehouse_inventory 预建行） |
| ASN 上架（HWI，receiving → 目标位） | ❌ false | ❌ false（箱级通常为 true） | ❌ **false**（箱/托级为 true） | 同上 + 段⑦补丁块写 warehouse_inventory 释放 qty_hold；批次层后置补丁释放 qty_hold |
| 补货 | ✅ true | ✅ **true** | ✅ **true**（TBW） | **全 6 张表** |
| Stow Tag / VAS 上架 | ❌ false | ✅ **true** | ✅ **true** | **全 6 张表**（Stow Tag 单据是 ASN 时按 HWI 走，不属此行） |
| 整箱整托 WOP 拣货 | ❌ false | ❌ **强制 false** | 视 traceId（箱级通常为 true） | inventory, inventory_log, lot_inventory_v2, lot_transaction_log，视情况 + lot_warehouse_inventory |
| 质检后上架（testing → 目标位） | ❌ false | ❌ false | ❌ false | 同上（且 log 类型变 RECEIPTS/9）；不走段⑦补丁块，批次层后置补丁释放 qty_hold 和 qty_allocated |
| Gaylord 退货箱移库 | ✅ true | 视源库存 trace_id（Gaylord 库存带退货条码时为 true） | ✅ **true**（TBW，且品质 8/9 也强制 true） | 源有 trace_id 时**全 6 张表** |

> ⚠️ **注意 WOP/VAS 拣货、ASN 上架（SKU 级）、质检上架三行**：这三个高频动作的 `warehouse_inventory` 都不按常规路径更新。ASN 上架靠段⑦补丁块释放 `qty_hold`；质检上架不经过补丁块，仓库级 `warehouse_inventory` 完全不动，只有批次仓库级靠后置补丁调整；WOP/VAS 拣货源在拣货位，补丁块也不触发。这是仓库级库存最容易失真的地方。

---

## 4. 逐段走读

### 段 ② 扣减 fromInventory

```php
if (!is_null($fromInventory)) {
    $currentQuantity = $fromInventory->getQuantity();
    $newQuantity     = $fromInventory->getQuantity() - $quantity;
    $fromInventory->setQuantity($newQuantity <= 0 ? 0 : $newQuantity);     // ← 静默归零

    $newQuantityAllocated = $fromInventory->getQuantityAllocated() - $quantity;
    $isTransferBetweenLocation ?: $fromInventory->setQuantityAllocated(max(0, $newQuantityAllocated));

    if ($userAction == 'containerTransfer' || $userAction == 'slottingTransfer') {
        $fromInventory->setQuantityAllocated(0);   // 清零（相关 shipment 会重新排队分配）
    }

    $this->updateStatus($fromInventory);           // qty<=0 → INACTIVE，否则 ACTIVE
    $this->em->persist($fromInventory);

    if ($newQuantity < 0) {
        $quantity = $currentQuantity;              // ★★ 超转自动纠正
    }
    $hUnit = $fromInventory->getHandlingUnit();
} else {
    $hUnit = $this->getHandlingUnitRepository()->find(1);   // 死代码，见第 3 点
}
```

**三个要点**：

1. **超转静默纠正**：要求转 10 件但源只有 6 件时 → 源归零，`$quantity` 被改成 6，实际只转 6 件。**不抛错、不告警**。这掩盖了上游数量校验缺失。

2. **`updateStatus()` vs `updateUnconfirmedStatus()`** 的区别（都在 `InventoryManager`）：

| 方法 | qty <= 0 时 |
|---|---|
| `updateStatus()`（transfer 用） | `INACTIVE` + 记 `inactiveTime` |
| `updateUnconfirmedStatus()`（普通拣货在 transfer 之后额外调用） | 仓库开了盘点触发配置 → `FROZEN`；品质名不是 'New' → `INACTIVE`；两者都不满足则保持原状态 |

所以**拣货拣空一个库位时，状态会被改多次**：先 `INACTIVE`（transfer 内）；`pick()` 随后调 `freeze()`（拣货位、品质 1/2/3、非中国仓 3/4/5 时建盘点任务并置 `FROZEN`）；最后 `updateUnconfirmedStatus()`。最终态取决于仓库盘点配置和品质：仓库开了盘点触发且品质为 New 时是 `FROZEN`，品质不是 New 时是 `INACTIVE`。

3. **`fromInventory` 传 null 的分支是死代码**：方法签名写的是 `Inventory $fromInventory`（没有 `= null`），传 null 会直接报类型错误；而且方法里多处无条件调用 `$fromInventory->getLocation()`。`InventoryLogController::assignPosition()`「库位分配」在 SKU 不在原库位时会传 null（注释写 "add new SKU without from_location"），但在那之前它已经执行了 `$fromInventory->getQuantity()`，源库存为空时先报错。也就是说这条"凭空创建库存"的路径在当前代码里走不通，`transfer()` 里 `'Create ... when position assignment to ...'` 那段注释文字也不会被用到。

### 段 ④ 上下文与开关

```php
$containerStr = '';
if ($container) { $containerStr = 'Nested container '.$container->getBarcode().' location '; }

$qaPutaway = '';
if ($fromInventory->getLocation()->getType() == Location::TYPE_TESTING) {
    $qaPutaway = ' after testing';
}

$extra_comments = !empty($lotData['extra_comments']) ? $lotData['extra_comments'] : '';
$subtypeId      = 1;
// ... 两个开关计算见第 3 章
$qtyPending = $isTransferBetweenLocation ? ['qty_pending' => 0] : 0;   // 只用于 MOVE FROM
```

**`$qtyPending` 的类型差异是个隐藏机关**。看 `InventoryManager::createInventoryLog()`：

```php
$qtyPending = is_array($qtyPendings)
    ? ($qtyPendings['qty_pending'] ?? 0)                        // 数组 → 取键
    : (in_array($type, [RECEIPTS, ADJUSTMENTS, RETURNS])
        ? 0
        : ($qtyPendings ?: $quantityChanged));                  // ★ 标量 0 → 落到 $quantityChanged！
$qtyHold = $qtyPendings['qty_hold'] ?? 0;
```

推导：

| 场景 | 传入 | type | 计算出的 qtyPending |
|---|---|---|---|
| 仓内搬运 MOVE FROM | `['qty_pending'=>0]` | MOVE FROM | **0** |
| 拣货等 MOVE FROM | 标量 `0` | MOVE FROM | `0 ?: -quantity` = **-quantity** |
| 所有 MOVE TO | `$qtyPendingDetails`（数组，`qty_pending` 固定 0；HWI 且非 SKU 级时另带 `qty_hold = -quantity`） | MOVE TO | **0** |

**所以拣货时：MOVE FROM 让 `warehouse_inventory.qty_allocated -= quantity`，MOVE TO 加 0。** 这是不对称的 —— 但业务上正确：拣货就是「从可分配池取出」，仓库级分配量应该净减少。（这只在 `isUpdateWarehouseInventory = true` 时生效。）

### 段 ⑥ MOVE TO 的 testing 位特例 ★

```php
if ($fromInventory->getLocation()->getType() == Location::TYPE_TESTING) {
    // If SKU move from testing location, then use RECEIPTS as type, TRANSIT as subtype instead of MOVE_TO
    $subtypeId    = 9;   // TRANSIT (QA put away)
    $inventoryLog = $this->createInventoryLog($toInventory, $user, InventoryLog::TYPE_RECEIPTS, $quantity, ..., 9, $qtyPending, ...);
    $lotData['subtype_id']         = 9;
    $lotData['from_inventory']     = $fromInventory;
    $lotData['from_inventory_log'] = $fromInventoryLog;
    $this->lotV2Manager->updateLot($inventoryLog, $lotData);
} else {
    $qtyPendingDetails['qty_pending'] = 0;
    if ('HWI' == $lotActionType && $hUnit->getHandlingUnitName() != 'sku') {
        $qtyPendingDetails['qty_hold'] = -1 * $quantity;     // 箱/托级 ASN 上架：随 MOVE TO 释放仓库级 qty_hold
    }
    $inventoryLog = $this->createInventoryLog($toInventory, ..., InventoryLog::TYPE_MOVE_TO, ..., $qtyPendingDetails, ...);
    // ... 段⑦补丁块、改 TBW、updateLot()
}
```

**业务意图**：待检位（`testing`）的库存不算「正式在库」，检完上架才算真正入库，所以记 `RECEIPTS` 而不是 `MOVE TO`。testing 分支不走段⑦补丁块，也不把 `lot_action_type` 改成 TBW。

箱/托级 ASN 上架释放 `qty_hold` 的那一段（2023-05 的 ST-15210 加入）：箱/托级上架时目标通常带箱号，`isUpdateWarehouseInventory = true`，段⑦补丁块不会触发，所以在 MOVE TO 里直接释放。

> ⚠️⚠️ **报表陷阱**：入库相关的 `RECEIPTS` 流水至少有三个来源：
> 1. 美国仓 ASN 收货 → `RECEIPTS / 8`（`InventoryManager::asnReceivingUpdate()`，同时给仓库级记 `qty_hold`）
> 2. `InventoryManager::putAway()` 处理 ASN 上架单（`HeadwayPutAway`）→ 一律 `RECEIPTS / 17 TESTING`（代码注释：中国仓 VDP 待检）
> 3. 质检后上架 → `RECEIPTS / 9 TRANSIT`（本处）
>
> 同一批货先经 2 进待检位、再经 3 上架时，会有两条 `RECEIPTS`。做「入库量」统计时如果只按 `type = RECEIPTS` 聚合，**同一批货会被算两遍**。必须按 subtype 区分，或只取其中一个口径。哪些仓、哪些流程走 `putAway()`，本次没有逐一核实。

### 段 ⑦ 「非拣货区 → 拣货区」补丁块 ★

```php
$fromInventoryLocationType = $fromInventory->getLocation()->getType();          // location.type
$toInventoryLocationType   = $toInventory->getLocation()->getArea()->getName(); // ★ 其实是 area.name！（非 testing 分支每次都执行）

// ...（MOVE TO 流水）

if (!$isTransferBetweenLocation && !$isUpdateWarehouseInventory
    && $fromInventoryLocationType != Location::TYPE_PICKING
    && in_array($toInventoryLocationType, [AREA::TYPE_PICKING, AREA::TYPE_WORKING, AREA::TYPE_STORAGE, AREA::TYPE_PACKING]))
{
    if ('HWI' == $lotActionType) {
        $qtyPendingDetails['qty_hold'] = -1 * $quantity;                        // ASN 上架：释放 hold
    } else if (!in_array($lotActionType, ['STOWTAGPUTAWAY','VASPUTAWAY']) && $toArea == working) {
        $qtyPendingDetails['qty_pending'] = -1 * $quantity;                     // 进 working 区：释放分配
    } else if ($fromInventory->getLocation()->getArea()->getName() == AREA::TYPE_ASSEMBLY) {
        $qtyPendingDetails['qty_pending'] = -1 * $quantity;                     // 深圳组装上架
    }
    $this->updateOrCreateWarehouseInventory($toInventory, 0, $user, $qtyPendingDetails);
    //                                                    ↑ qty 传 0：只改 hold/allocated，不改总量
}
```

**作用**：ASN 上架（SKU 级）/ 组装品上架 / 进 working 区时，仓库级的 `qty_hold` 或 `qty_allocated` 需要释放（货从「待处理」变成「可用」），但**总量不变**（收货时已经计入）。所以 `qty` 传 0。`GoBackController::scan()` 的两处 assembly 位回库，在源库位区域名为 `assembly`、目标区域名符合条件时走第三个分支。

**三个问题**：

| 问题 | 说明 |
|---|---|
| ⚠️ **变量名与实际取值不符** | `$toInventoryLocationType` 取的是 `getArea()->getName()`（区域名），`$fromInventoryLocationType` 取的是 `getType()`（库位类型）。两个变量在做**不同维度**的比较，但命名让人以为是同一维度 |
| ⚠️ **依赖 Area 名称与常量恰好同名** | `Area.name` 是自由文本（实体定义 `string(255)`，无枚举约束）。这段代码把它和 `Area::TYPE_PICKING`（= `'picking'`）比。**区域必须命名成小写 `picking`/`working`/`storage`/`packing` 才生效**，改个大小写或加空格就静默失效。线上区域实际命名本次未查数据 |
| ⚠️ **空指针风险** | `Location.area` 是可空的多对一关联（`CoreBundle/Entity/Location.php` 的 `$area`，JoinColumn 未声明非空）。**取目标区域名那一行在所有非 testing 分支的 transfer 里都会执行**，不只在补丁块里；取源区域名只在补丁块第三个分支执行。目标库位未挂区域时直接报错 |

---

## 5. toInventory 匹配策略 —— 决定「合并」还是「新建库存行」

`InventoryManager::transfer()` 段③：

```mermaid
flowchart TD
    A["定位 toInventory"] --> B{"传了 container？"}
    B -- 是 --> B1["getFromLocationAndProductAndContainer<br/>(toLocation, product, container)<br/>匹配键：位 + SKU + 容器（不比品质）"]
    B -- 否 --> C{"源操作单位是 sku<br/>且 userAction 不是 returnGaylordTransfer?"}
    C -- 是 --> D["toTraceId = lotData['to_picking_container'] ?? ''"]
    D --> E{"公司开启多维库存隔离?<br/>isManageInventoryByProductAndExtraLotAttr()"}
    E -- 是 --> E1["getFromLocationAndProductAndMuId<br/>(位, SKU, condition, muId=from.muId, toTraceId)<br/>匹配键：位+SKU+品质+托号（+箱号，箱号为空时不比）"]
    E -- 否 --> E2["getFromLocationAndProduct<br/>(位, SKU, condition, toTraceId)<br/>匹配键：位+SKU+品质+箱号"]
    C -- 否 --> F["carton / pallet / Gaylord 分支"]
    F --> F1{"lotActionType == STOWTAGPUTAWAY<br/>且源 hUnit==2(carton)?"}
    F1 -- 是 --> F2["muId = ''（清空托号）"]
    F1 -- 否 --> F3["muId = lotData['info_in_mu_id'] ?? from.muId"]
    F --> F6{"lotActionType == STOWTAGPUTAWAY<br/>且源 hUnit==3(pallet)?"}
    F6 -- 是 --> F4["toTraceId = ''（清空箱号）"]
    F6 -- 否 --> F5["toTraceId = lotData['info_in_trace_id'] ?? from.traceId"]
    F2 --> G
    F3 --> G
    F4 --> G
    F5 --> G
    G{"userAction == returnGaylordTransfer?"}
    G -- 是 --> G1["muId = from.muId（Gaylord 箱条码）<br/>toTraceId = from.traceId（退货条码）"]
    G -- 否 --> H
    G1 --> H["getFromLocationProductMuIdTraceId<br/>(位, SKU, muId, toTraceId)<br/>⚠ 未传品质 → 固定按品质 1 匹配"]
    B1 --> I{"找到了?"}
    E1 --> I
    E2 --> I
    H --> I
    I -- 是 --> J["复用该行，qty += quantity"]
    I -- 否 --> K["★ new Inventory()<br/>继承 from 的 condition/content<br/>目标是 working 位时 type='working'"]
    K --> J
    J --> L["无条件覆盖：company（取商品所属公司）/ muId / traceId /<br/>displayCode（取 from）/ handlingUnit（取 from）"]
```

以上查询都不过滤库存状态，所以会复用已 INACTIVE 的旧行。

**⚠️ 关键不对称：SKU 级匹配用源库存的品质，carton/pallet 级固定按品质 1（全新）匹配。**

- SKU 级：`getFromLocationAndProduct($toLocation, $product, $fromInventory->getCondition(), $toTraceId)`
- carton/pallet 级：`getFromLocationProductMuIdTraceId($toLocation, $product, $muId, $toTraceId)` —— 第 5 个参数品质没传，仓库方法里默认 `conditionId = 1`

后果有两种：
1. 源是非全新品质（如 Gaylord 的 8/9、损坏品）时，永远匹配不到已有行 → **每次都新建一行**，同位同箱号可能出现多行。
2. 源是非全新品质、目标恰好有同托号同箱号的全新行时 → 会**合并进全新那一行**，品质被吞掉。箱号唯一所以概率低，但这是设计漏洞。

**新建时设置的字段**：`product` / `location` / `qty=0` / `condition`（继承 from）/ `content`（继承 from）/ `container`（有就设）/ `type`（目标是 working 位时）。
**无条件覆盖的字段**：`company`（商品所属公司）/ `muId` / `traceId` / `displayCode`（继承 from）/ `handlingUnit`（= from 的）。

> ⚠️ **`displayCode` 无条件从 from 继承**。如果 to 是已存在的行且原本 displayCode 不同（虚拟 SKU 场景），会被静默改写。

> 补充（IT-16561，2026-10-08）：多维库存隔离的公司，拣货时目标拣货容器行是按托号匹配的（上图 E1）。打包扣减 `InventoryManager::subtractShipmentPickOnPack()` 原来只按位+SKU+品质+箱号找拣货容器行，可能扣到别的托号那一行；这次改成对这类公司同样按托号找。

---

## 6. qty_allocated 的迁移语义（最难的部分）

分配量在 **4 张表里各有一套规则**，且互相不完全一致。这是本引擎最容易出错的地方。

### 6.1 `inventory.qty_allocated`（库位级）

在 `transfer()` 段②处理：

| 条件 | 行为 |
|---|---|
| `isTransferBetweenLocation = true` | **不动**（跳过） |
| `userAction ∈ {containerTransfer, slottingTransfer}` | **清零** |
| 其他（拣货等） | `max(0, allocated - quantity)` |

**注意：目标侧 `toInventory.qty_allocated` 全程不被赋值。** 新建时 `Inventory::__construct()` 初始化为 0（`CoreBundle/Entity/Inventory.php` 构造函数），复用已有行时保持原值。**即：分配量在 `inventory` 表层面只减不增，不做「跟着货走」的迁移。**

**库位调优移库（`InventoryManager::slottingTransfer()`）的完整处理**，入口是 `ReplenishmentBundle/Controller/ReplenishmentController::slottingTransferStart()`（补货单类型 `slotting_transfer`，在一个事务里）：

1. 页面先校验：源库存为 0 或被冻结时任务直接置为跳过；数量不能超过源库存；目标位过一遍禁放校验和批次校验（按 SKU 级校验）。
2. 记下源库存当前的 `qty_allocated`，调 `transfer()`，`user_action`='slottingTransfer'：
   - 算作仓内搬运；源库存 `qty_allocated` 清零；
   - `warehouse_inventory` 强制更新（SKU 级源和目标同一分组，数量一减一加）；
   - 批次层 `lot_action_type` 被改成 TBW，取源批次时忽略占用（`qty_only`），源批次的 `qty_allocated` 清零、源批次仓库级分配量减去源批次原分配量（§6.5 第 3 个补丁）。
3. 如果原分配量大于 0，再调一次 `updateOrCreateWarehouseInventory(源库存, 0, ['qty_pending' => -原分配量])`，把仓库级分配量释放掉。
4. 调 `ShippingBundle/Util/ShipmentManager::shipmentsRequeueForNewQtyAllocated(源库存)`：指向源库存的 CREATED 订单打回 SYNCED；PROCESSED 订单里还没有任何拣货开始的也打回 SYNCED 并解除拣货组。这些订单会重新分配到新位置。
5. 控制器随后把这条源库存上其他未完成的调优任务取消。

`containerTransfer`（`InventoryLogController::containerLocationTransfer()`）是同一思路，但重排订单是在调 `transfer()` 之前由控制器做的，且没有第 3 步的仓库级释放。

### 6.2 `lot_inventory_v2.qty_allocated`（库位+批次级）

在 `LotV2Manager::transferToLocation()` 计算，`updateLotQty()` 落地。

```php
// transferToLocation
$qtyAllocated = in_array($lotType, ['HWI','TBW','STOWTAGPUTAWAY','VASPUTAWAY']) ? 0 : $qty;

// from 侧扣减
updateLotQty($fromLotInventory, -qty, $user, -1 * $qtyAllocated, $isUpdateLotWarehouseInv);

// 是否「回到拣货区」
$moveToPickingArea = in_array($from.type, [picking, testing, assembly])
                  && in_array($to.type,   [picking, bigpo]);
$qtyAllocated = $moveToPickingArea ? 0 : $qtyAllocated;      // ★ 回拣货区 → to 侧不加分配

// to 侧增加
updateLotQty($lotInventory, +qty, $user, $qtyAllocated, $isUpdateLotWarehouseInv);
```

**`updateLotQty()` 内部的三道额外限制**：

```php
// 特殊库位类型不持有分配量
$isSpecialLocationType = in_array($locationType, [assembly, container, testing, sample, working]);
$newPendingQty = $isSpecialLocationType ? 0 : $lotInventory->getQtyAllocated() + $qtyPending;

// 分配量校验：传了 qtyPending 且新分配量 > 新数量或 < 0 时，SKU 级抛 'Invalid quantity'（包材除外）
if ($qtyPending && ($newPendingQty > $newQty || $newPendingQty < 0)) { ... throw ... }

// 只有 SKU 级才写 qty_allocated
$handlingUnitName != 'sku' ?: $lotInventory->setQtyAllocated($newPendingQty);
```

**汇总成一张判定表**（SKU 级）：

| 场景 | from 侧扣分配 | to 侧加分配 | 净效果 |
|---|---|---|---|
| 上架类 / 仓内搬运（HWI / TBW / STOWTAG / VAS） | 0（不扣） | 0（不加） | 分配量原地不动（containerTransfer / slottingTransfer 另由补丁清零源批次） |
| 拣货类（picking → container 位） | -qty | 0（container 是特殊位） | **净释放 qty** |
| WOP 拣货（picking → assembly 位） | -qty | 0（moveToPickingArea 不成立，但 assembly 是特殊位） | **净释放 qty** |
| 质检上架（testing → picking） | 0（testing 是特殊位，源批次分配量被直接置 0） | 0（moveToPickingArea = true） | 不动 |
| **拣货位 → 拣货位直接移库**（不经 mobile、不带 user_action） | -qty；源批次分配量不足 qty 时抛异常 | **0（moveToPickingArea = true）** | ⚠️ **净释放 qty 或整笔报错** |
| carton / pallet 级任意动作 | 不写 | 不写 | 永不变 |

### 6.3 ⚠️ 层间矛盾：拣货位→拣货位移库

```
两段式移库（picking A → mobile → picking B）：

inventory 层：
  isTransferBetweenLocation = true  →  qty_allocated 不动 ✅（保留订单占用）

lot_inventory_v2 层：
  from 侧：lotType 被强制改成 'TBW' → $qtyAllocated = 0 → 不扣 ✅
  ↑ 幸好 transfer() 把 lot_action_type 改成了 TBW，这一层才对上
```

**TBW 这个 hack 正是为了修这个矛盾**。代码注释写得很直白（`transfer()` 调 `updateLot()` 之前）：

```php
// TBW means: Transfer sku between warehouse location,
// It's really hard to control the w_lot_inventory, lot_warehouse_inventory's qty_allocated
!$isTransferBetweenLocation ?: $lotData['lot_action_type'] = 'TBW';
```

> **"It's really hard to control"** —— 开发者自己承认这层控制不住。

**不经 mobile 位、也不带 `user_action` 的直接移库**不会走 `isTransferBetweenLocation = true`。当前代码里这类调用方是：`InventoryLogController::transfer()`（工具页直接移库）、`assignPosition()`（库位分配）、`containerScan()`（嵌套容器上架）；`GoBackController::scan()` 的两处也属于这类，但源是 assembly 位（特殊位，源批次不扣分配，见补丁块第三分支）。`BulkTransferCommand` 系列带 `containerTransfer`，不属于这类。

对源在拣货位/存储位的 SKU 级直接移库，读代码推断：
- `inventory.qty_allocated` 被扣 `max(0, allocated - quantity)`
- `lot_inventory_v2` from 侧扣 qty：源批次分配量 ≥ qty 时照扣；**源批次分配量 < qty 时 `updateLotQty()` 抛 `Invalid quantity`**（未分配的库存走这个页面会整笔失败）；to 侧因 `moveToPickingArea` 加 0

**分配量够扣时，两层都释放了 → 订单的分配凭据丢失，但 `inventory_allocation` 表里的记录还在**（`transfer()` 不碰这张表）。结果：可用量虚高，同一批货可能被二次分配。分配量不够时整笔报错；而 `InventoryLogController::transfer()` 捕获异常回滚后仍然提示 "Transferred items successfully"，用户看不到失败。以上是代码推断，未在运行环境验证。

### 6.4 `warehouse_inventory.qty_allocated`（仓库级）

`InventoryManager::updateOrCreateWarehouseInventory()`：

```php
$newQtyAllocated = max($originalQtyAllocated + $qtyPending, 0);   // 新建行时为 max($qtyPending, 0)
if ($traceId && 1 == $handlingUnit->getId()) {
    $newQtyAllocated = 0;          // ★ SKU 级 + 有容器号 → 强制清零
}
$warehouseInventory->setQtyAllocated($newQtyAllocated);           // 新建行时仅 SKU 级或 CARTON/PALLET PICK 才设

$warehouseInventory->setQtyHold($warehouseInventory->getQtyHold() + $qtyHold);

// 保护性 clamp
if ($newQty < $newQtyAllocated) {
    $warehouseInventory->setQtyAllocated($newQty);   // 注释: "Fix for multiple cycle count"
}
```

`$qtyPending` 的来源见 §4 段④的推导表。数量同样 `max(…, 0)`，不会变负。

**「SKU 级 + 有 traceId → 分配量强制 0」的业务含义**：货已经在拣货车里了，不可能再被分配，所以清零。

### 6.5 `lot_warehouse_inventory.qty_allocated`

`LotV2Manager::updateLotQty()`（仅当该行已存在且开关为 true；行不存在时新建，新建行分配量 = 特殊位 ? 0 : max(0, qtyPending)）：

```php
$newLotWarehouseQtyAllocated = $isSpecialLocationType && $traceId
    ? $lotWarehouseInventory->getQtyAllocated()          // 特殊位 + 有容器 → 保持原值
    : max(0, $lotWarehouseInventory->getQtyAllocated() + $qtyPending);

$handlingUnitName != 'sku' ?: $lotWarehouseInventory->setQtyAllocated($newLotWarehouseQtyAllocated);
```

品质 8/9 时开关被强制为 true（见 §3.3），这类批次仓库级行每次都会更新。

外加 `transferToLocation()` 里 3 处后置补丁（**不看开关**）：

| 补丁 | 条件 | 动作 |
|---|---|---|
| HWI / testing 出库 | `lotType='HWI'` 或 from 是 testing 位 | `fromLotInv.qtyHold -= qty`（不低于 0）；`toLotWarehouseInv.qtyHold -= qty`（不低于 0） |
| 回拣货区 | `moveToPickingArea` 且 `lotType != 'TBW'` | `toLotWarehouseInv.qtyAllocated -= qty`（不低于 0） |
| SingleInventoryTransfer / SlottingTransfer | `user_action_type ∈ {SingleInventoryTransfer, SlottingTransfer}` | `fromLotInv.qtyAllocated = 0`；`fromLotWarehouseInv.qtyAllocated -= 源批次原分配量` |

> **4 张表 × 各自的 qty_allocated 规则 + 3 处后置补丁 + 3 个 hack（TBW / SingleInventoryTransfer / SlottingTransfer）** —— 这就是为什么系统里有 `LotLog` / `LotException` 实体和 `inventoryMonitor()` 这类专门追分配量对不上的设施。`LotV2Manager::inventoryMonitor()` 在 `updateLotQty()` 末尾的调用被**注释掉了**，全代码没有其他调用。

---

## 7. 批次层：FIFO 拆分与两条流水

### 7.1 源批次的选取与拆分

`LotV2Manager::updateLot()` 的移库分支：

```php
$transferTypes = [InventoryLog::TYPE_MOVE_FROM, InventoryLog::TYPE_MOVE_TO];
if (in_array($inventoryLogType, $transferTypes) || $subTypeId == 9) {
    // subTypeId = 9 是 QA 上架的特殊 move to
    if ($lotInventory) {
        $fromLotInventories[] = $lotInventory;              // ① 上游明确指定了批次（lot_inventory_id，拣货类都会传）
    } else {
        if ($lotType == 'HWI') {
            // ② ASN 上架：按 docId/docLineId 精确定位本次入库的批次
            $fromLotInventories = getFromLocationAndProductLotAttrs(位, SKU, hUnit, muId, traceId, [], doc_id, doc_line_id);
        } else {
            // ③ 其他：按品质取该库位该 SKU 的全部批次
            $hasQty = in_array($lotData['user_action_type'], ['SingleInventoryTransfer', 'SlottingTransfer']) ? 'qty_only' : true;
            $fromLotInventories = getFromLocationAndProductLotAttrs(位, SKU, hUnit, muId, traceId, [], 0, 0, $hasQty, ['conditionId' => ...]);
        }
    }

    $remainQty = $quantityChanged;
    foreach ($fromLotInventories as $fromLotInventory) {
        if ($remainQty <= 0) break;
        $qty = min($remainQty, $fromLotInventory->getQty());
        $remainQty -= $qty;
        list($toLotInv, , ,) = $this->transferToLocation($fromLotInventory, $toInventory, $user, $toTraceId, $qty, $lotType, $lotData);
        // ★ 写两条流水
        $this->createLotTransactionLog($toLotInv, $qty, $fromInventoryLog, $user, $params, null, $fromLotInventory);  // MOVE FROM
        $this->createLotTransactionLog($toLotInv, $qty, $inventoryLog,     $user, $params, null, $fromLotInventory);  // MOVE TO
    }
    return $lotReturnData;
}
```

查询条件里的 muId、traceId 取自源库存，非空时才参与过滤；操作单位按批次的操作单位过滤。

**批次列表的排序**（`CoreBundle/Repository/LotInventoryV2Repository.php` 的 `getFromLocationAndProductLotAttrs()`）：

```php
return $qb->orderBy('lot.receiveDate', 'ASC')->getQuery()->getResult();
```

> ⚠️⚠️ **移库/上架的批次消耗顺序永远是 FIFO（按收货日期升序），与商品是否配置了 FEFO 无关。**
>
> 对比：出库拣货（`PickManager` / `PickV2Manager` 取拣货库存时）会先调 `LotV2Manager::isFefoProduct()`，再调 `LotInventoryV2Repository::getFromProductAndWarehouseAndTypeByLot()`，FEFO 商品按 `lot.lotAttr09`（有效期）排序，其后按 `location.level`、`location.id`。
>
> **结果**：FEFO 商品在库内移库时，被搬走的是「最早收货」的批次，而不是「最早过期」的批次。如果收货日期与有效期不同序（常见于同一 SKU 不同供应商/不同生产批），移库会打乱 FEFO 的库位布局。
>
> 这可能正是 `InventoryLogController::transToMobileLocation()` 里那条「同库位同 SKU 有多个有效期就禁止移库并要求联系主管」的硬拦截的原因（同一次多件移库里同 SKU 不同有效期也会被拦）—— **用前置拦截规避后端排序缺陷**。这是推断，代码里没有注释说明。

**可用量过滤的三档**（同一个仓库方法）：

| `$hasQty` | 过滤条件 | 用于 |
|---|---|---|
| `true`（默认） | `qty - qtyAllocated > 0` | 一般移库、ASN 上架（**跳过已被完全占用的批次**） |
| `false` | `qty - qtyAllocated <= 0` | 反向查询 |
| `'qty_only'` | `qty > 0` | SingleInventoryTransfer / SlottingTransfer（**忽略占用**） |

### 7.2 数量不足时静默截断 ⚠️

```php
$remainQty = $quantityChanged;
foreach ($fromLotInventories as $fromLotInventory) {
    if ($remainQty <= 0) break;
    ...
}
return $lotReturnData;      // ← $remainQty 若 > 0，直接返回，不抛错
```

**如果候选批次的数量总和 < `$quantityChanged`，循环结束后 `$remainQty > 0` 被丢弃。** 上游指定了单个批次（`lot_inventory_id`）而该批次数量不够时同样如此。

此时：
- `inventory` 层已经扣了完整的 `$quantity`（段②，且已 flush）
- `lot_inventory_v2` 层只扣了批次实际有的部分

**→ 两层永久不一致，无任何告警。** 截至 2026-10-21 这段没有改动；IT-16364 修的是另一条不经 `transfer()` 的路径（见 §1 末尾）。

触发条件：`qty - qtyAllocated > 0` 的过滤会整批跳过已被完全占用的批次。所以只要源库位有批次被别的订单占满，就可能出现「inventory 有 10 件可搬，但候选批次只有 6 件」的情况。

### 7.3 `updateLotQty()` 的负数处理 —— 与 inventory 层不一致 ⚠️

`LotV2Manager::updateLotQty()`：

```php
if ($newQty < 0) {
    if (in_array($inventory->getProduct()->getCategory()->getId(), [779, 780])) {
        $newQty = 0;                          // 包材：归零
    } else if ($handlingUnitName == 'sku') {
        throw new \Exception('Insufficient quantity for location ' . ... );   // ★ SKU 级：抛异常
    }
    // carton / pallet 级：既不归零也不抛错 → 静默写入负数
}
```

**三种品类三种行为**：

| 类型 | newQty < 0 时 |
|---|---|
| 包材（category 779/780） | 归零 |
| SKU 级 | **抛异常** |
| carton / pallet 级 | **`lot_inventory_v2` 静默允许负数**（`lot_warehouse_inventory` 仍按 `max(0, …)` 截到 0） |

对比 `inventory` 层（transfer 段②）：**一律静默归零**。

**层间矛盾的后果**：

```
一次超转（要转 10，源实际 6）：
  段② inventory：  qty → 0，$quantity 被改为 6，flush   ← 已写入当前事务
  段⑧ lot 层：     若某批次算出 newQty < 0 且是 SKU 级 → 抛异常
  ↓
  异常向上抛（updateLot 会把异常重新包装成 \Exception 再抛）。若调用方没有事务包裹 → inventory 已改、lot 未改，永久不一致
```

同理，`qty_allocated` 校验也会抛 `Invalid quantity for location ...`（见 §6.2）。

### 7.4 事务覆盖情况

`transfer()` **本身没有 `beginTransaction`/`commit`**，内部有多次 `flush()`（`transfer()` 自身 1 次，以及 `createInventoryLog` 副作用 B、`updateOrCreateWarehouseInventory`、`transferToLocation`、`updateLotQty`、`createLotTransactionLog` 各自的 flush）。

各相关文件里 `beginTransaction` 出现次数（2026-10-21 代码，`grep -c`）：

| 文件 | `beginTransaction` 次数 | 评估 |
|---|---|---|
| `ToolBundle/Controller/InventoryLogController` | 11 | ✅ 各移库入口都有覆盖（`transfer()` 页面会吞掉异常并提示成功，见 §6.3） |
| `ReceivingBundle/Controller/HeadwayController` | 14 | ✅ ASN V1 上架入口有覆盖 |
| `ShippingBundle/Controller/PickController` | 5（rollback 5） | ✅ 拣货路径有覆盖 |
| `ReceivingBundle/Controller/QATasksController` | 6 | ✅ |
| `ShippingBundle/Controller/PickV2Controller` | 3 | ✅ |
| `ReceivingBundle/Controller/GoBackController` | 2 | ✅ `scan()` 的两处 transfer 调用都在同一事务内 |
| `ReceivingBundle/Controller/AsnController` | 2 | ✅ 调 `AsnManager::getAsnPutAwayInventory()` 的那处在事务内 |
| `ReplenishmentBundle/Controller/ReplenishmentController` | 3 | ✅ 补货取出、补货放入、库位调优三个入口都有覆盖 |
| `CoreBundle/Command/BulkTransferCommand` 系列 | 各 1 | ✅ 每笔一个事务 |
| `ReceivingBundle/Util/Asn/AsnManager` | **0** | ⚠️ 依赖上层 |
| `ShippingBundle/Util/Pick/PickManager` | **0** | ⚠️ 依赖 `PickController` |
| `CoreBundle/Util/Inventory/InventoryManager` | 1（另 1 处是注释） | ⚠️ 只有 `applyProductCycleCountScan()` 自己开事务，其他方法裸跑 |

**结论：事务边界靠约定，不靠代码结构保证。** Manager 层普遍不开事务，全靠 Controller 记得包。上表之外的调用入口（如 `VasManager::putAwayFinish()`、Stow Tag 上架、调拨整箱整托拣货的上层）本次没有逐个追到 Controller；任何新增的调用点（尤其 Command / API）都可能漏掉。

---

## 8. 两个隐藏副作用

这两个副作用藏在 `InventoryManager::createInventoryLog()` 开头，**每次 transfer 都会经过它两次**（MOVE FROM + MOVE TO），极易被忽略。

```php
if ($inventory->getQuantity() <= 0 && $inventory->getTraceId() == '') {
    // ★ 副作用 A：冻结 + 触发盘点
    if ($createCycleCount) {
        if (!in_array($inventory->getLocation()->getType(), [Location::TYPE_ASSEMBLY, Location::TYPE_CONTAINER])) {
            $this->freeze($inventory, $this->getWarehouseCycleCountTriggers($warehouseId));
        }
    }

    // ★ 副作用 B：把依赖该库位的订单打回重排
    $affectedShipments = $this->getShipmentRepository()->getCreatedPicksWithInventory($inventory);
    foreach ($affectedShipments as $affectedShipment) {
        $affectedShipment->setStatus(Shipment::STATUS_SYNCED);
        $affectedShipment->setUpdateTime(new \DateTime());
        $this->em->persist($affectedShipment);
    }
    $this->em->flush();
}
```

### 副作用 A：清空库位 → 冻结 + 触发 PCC 盘点

触发条件：`qty <= 0` **且** `traceId == ''`（不在容器里）。
豁免库位：`assembly` / `container`。`freeze()` 内部还只对拣货位、品质 1/2/3、非中国仓（仓库 3/4/5）生效。

但注意 `transfer()` 调 `createInventoryLog` 时第 7 个参数 `$createCycleCount` 传的是 **`false`**（MOVE FROM、MOVE TO、RECEIPTS/9 三处都是）：

```php
$fromInventoryLog = $this->createInventoryLog($fromInventory, $user, InventoryLog::TYPE_MOVE_FROM, -1 * $quantity, $comments,
        false,   // $flush
        false,   // $createCycleCount   ← 关闭
        $shipment, NULL, 1, $qtyPending, $isUpdateWarehouseInventory);
```

**所以 transfer 路径不会触发副作用 A 的盘点部分。** 拣货拣空的盘点是由调用方在 transfer 之后单独显式调用 `freeze()` 实现的（`InventoryManager::pick()` 普通拣货分支、`pickV2()` 在源库存拣空时调；`robotPick()` 和 `replenishmentFrom()` 只在要扣的数量超过源库存时调）：

```php
if ($inventory->getQuantity() <= 0) {
    $this->freeze($inventory, $this->getWarehouseCycleCountTriggers($warehouse->getId()));  // something fishy, better count
}
```

**结论：拣货拣空会触发盘点；库内移库搬空不会。** 这是刻意的 —— 移库是计划性动作，搬空是预期结果。

### 副作用 B：级联把订单打回 SYNCED ★★

**这个副作用不受 `$createCycleCount` 控制，无条件执行。**

`ShipmentRepository::getCreatedPicksWithInventory($inventory)` 查出所有「状态为 CREATED、有 pick 指向该 inventory 行、商品不是包材」的 shipment，全部改回 `SYNCED`。

`SYNCED` 是 Shipment 状态机的起点（见全景分析 §4.2），`ShippingBundle/Command/CreatePicksCommand` 会取 SYNCED 的订单重新跑 `PickManager::createPicks()` —— **重新分配库存、重新算拣货策略**。

**影响范围**：任何一次把某库位搬空的操作（移库、拣货、调整、报废），只要该库存行不在容器里，就会把**所有指向该库存行的 CREATED 订单打回重排**。

**这解释了两个现场现象**：
1. 拣货员报 Missing 后，其他订单的拣货任务会「消失又重现」（被打回 SYNCED 再重建 pick，可能落到别的库位）
2. 库内移库高峰期，`shipment` 表状态跳变频繁，拣货队列不稳定

> 💡 **给 PM 的启示**：如果业务反馈「拣货单老是变」、「刚生成的拣货任务又没了」，先查同期是否有大量移库/调整操作把库位搬空。containerTransfer 和库位调优移库还会主动重排相关订单（§6.1）。这不是 bug，是设计如此，但对现场体验影响很大 —— 值得考虑加「重排通知」或「批量移库时段禁止重排」。

---

## 9. 数量口径陷阱：product_qty_after 有两个值

`InventoryManager::createInventoryLog()` 算了**两次** `productQuantityAfter`，用**两套口径**，一个存库、一个发 webhook：

### 口径 1：存进 `inventory_log.product_qty_after`

```php
$productQuantityAfter = $this->getInventoryRepository()
    ->getWarehouseProductQuantity($product, $warehouse, $condition, [], $traceId, $muId) ?: 0;
//                                                                   ↑ 第4个参数（location types）传空数组 = 不限库位类型
```

**包含全部 13 种库位类型**：picking / storage / receiving / mobile / assembly / packing / container / working / testing / scrap / exchange / sample / bigpo。

另外两点：按该库存行的品质过滤；箱级库存再按箱号过滤、托级库存或多维库存隔离的公司再按托号过滤。所以箱/托级的这个值是"该箱/该托在仓内的数量"，不是整个 SKU 的数量。

### 口径 2：发给外部系统的 webhook

```php
$webHookRequestInventoryLog = clone $inventoryLog;
$productQuantityAfter = $this->getInventoryRepository()->getWarehouseProductQuantity($product, $warehouse, $inventory->getCondition(), [
    Location::TYPE_STORAGE,
    Location::TYPE_PICKING,
    Location::TYPE_MOBILE,
    Location::TYPE_ASSEMBLY,
    Location::TYPE_PACKING,
    Location::TYPE_CONTAINER,
    Location::TYPE_WORKING,
]) ?: 0;
$webHookRequestInventoryLog->setProductQuantityAfter($productQuantityAfter);

if (! $product->getIsVirtual()) {
    $this->webhookManager->trigger(Webhook::EVENT_SET_INVENTORY, $webHookRequestInventoryLog);
}
```

**只含 7 种库位类型**，排除了：`receiving` / `testing` / `scrap` / `exchange` / `sample` / **`bigpo`**。这里不传箱号、托号，是按 SKU + 品质汇总。

### 差异对照 ★

| 库位类型 | 计入 DB `product_qty_after` | 计入 Webhook 库存 |
|---|---|---|
| picking | ✅ | ✅ |
| storage | ✅ | ✅ |
| mobile | ✅ | ✅ |
| assembly | ✅ | ✅ |
| packing | ✅ | ✅ |
| container | ✅ | ✅ |
| working | ✅ | ✅ |
| **receiving（收货暂存）** | ✅ | ❌ |
| **testing（待检）** | ✅ | ❌ |
| **scrap（报废）** | ✅ | ❌ |
| **exchange（换货）** | ✅ | ❌ |
| **sample（样品）** | ✅ | ❌ |
| **bigpo（大 PO 专区）** | ✅ | ❌ |

> ⚠️⚠️ **这是做库存对账最大的陷阱**：
> - 用 `inventory_log.product_qty_after` 追溯历史库存 → 得到的是「含待检/报废/大 PO 的全口径」（箱/托级还只是单箱/单托）
> - 外部系统（ERP / 电商平台）收到的 webhook 库存 → 是「可售/可作业口径」
>
> **两者天然不等**，SKU 级的差额 = receiving + testing + scrap + exchange + sample + bigpo 位的库存。
>
> **`bigpo` 被排除在 webhook 之外这一点特别值得确认** —— 大 PO 专区的货是真实可发的库存（`PickManager::createPicks()` 对大 PO 工单会从 bigpo 位取货），但不推给外部系统。这可能是刻意的（大 PO 已锁定给特定客户，不参与通用可售），也可能是加 `bigpo` 类型时漏了更新这个数组。**建议向研发确认。**

### 另一处：容器品质的特殊处理

两个口径后面都有同一段：

```php
if ($inventory->getCondition()->getIsContainer() == 1) {
    $productQuantityAfter = $quantityChanged > 0 ? 1 : 0;    // 容器类库存按「有/无」计，不按件
}
```

`condition.is_container = 1` 的品质**库存量只记 0 或 1**。数据库迁移脚本 `database/migrations/2020_11_11_update_inventory_condition_type.sql` 把 `Customized`（4）和 `Parts`（5）设成了 1；当前库里的取值本次没有查（只允许查表结构），未核实。

---

## 10. 一致性风险清单

按严重度排序。**这些都是从代码读出的推断，未在运行环境验证，建议向研发确认后再行动。** 位置一栏写"文件 + 方法名"，文件都在 `src/Gaatu/` 下。

| # | 严重度 | 风险 | 位置 | 触发条件 | 后果 |
|---|---|---|---|---|---|
| 1 | 🔴 | **批次数量不足时静默截断** | `CoreBundle/Util/Lot/LotV2Manager::updateLot()` | 候选批次（未被占满的批次，或上游指定的单个批次）总量 < 移动量 | `inventory` 扣满、`lot_inventory_v2` 少扣 → 两层永久不一致，无告警 |
| 2 | 🔴 | **层间负数处理不一致 + 事务不保证** | `InventoryManager::transfer()` 段② vs `LotV2Manager::updateLotQty()` | 超转且 SKU 级 | inventory 已 flush、lot 层抛异常。无事务包裹时永久不一致 |
| 3 | 🔴 | **不经 mobile、不带 user_action 的直接移库会释放分配量，或整笔报错** | `InventoryManager::transfer()` 段② + `LotV2Manager::transferToLocation()` / `updateLotQty()` | `InventoryLogController::transfer()` / `assignPosition()` / `containerScan()` 从拣货位、存储位直接移出 SKU 级库存 | 源批次分配量够扣：两层 `qty_allocated` 都减、`inventory_allocation` 仍在 → 可用量虚高，可能二次分配；不够扣：抛 `Invalid quantity`，`transfer()` 页面回滚后仍提示成功 |
| 4 | 🟠 | **目标库位未挂区域时报错** | `InventoryManager::transfer()` 取目标区域名那一行；补丁块第三分支取源区域名 | 源不是 testing 位、目标库位 `area_id` 为空（第三分支另需源库位无区域） | `->getArea()->getName()` 对空对象调用，整笔失败。线上有没有未挂区域的库位未查 |
| 5 | 🟠 | **补丁块依赖 Area 名称字面量** | `InventoryManager::transfer()` 段⑦ | 区域被命名成 `Picking` / `picking ` 等 | 静默失效，`qty_hold` / `qty_allocated` 不释放 → 仓库级可用量偏低 |
| 6 | 🟠 | **移库/上架批次消耗恒为 FIFO，无视 FEFO** | `Repository/LotInventoryV2Repository::getFromLocationAndProductLotAttrs()` | FEFO 商品移库 | 搬走的是最早收货批次而非最早过期批次，打乱 FEFO 布局。现由「多有效期禁止移库」前置拦截缓解 |
| 7 | 🟠 | **`warehouse_inventory` 匹配键在 muId 为空时不约束该列** | `InventoryManager::updateOrCreateWarehouseInventory()` | SKU 级（`muId` 被置 `''`，品质 8/9 除外） | `findOneBy` 不带 `muId` 键 → 可能匹配到任意 muId 的行，错误合并（多维库存隔离公司的 SKU 级库存带托号，影响最大） |
| 8 | 🟠 | **同一批货可能有两条 RECEIPTS** | `InventoryManager::putAway()`（subtype 17）+ `InventoryManager::transfer()` testing 分支（subtype 9） | ASN 上架进待检位 → 质检上架 | 按 `type=RECEIPTS` 聚合入库量会重复计算 |
| 9 | 🟠 | **DB 与 Webhook 库存口径不同**（差 6 种库位类型，含 bigpo；箱/托级 DB 口径还按箱/托过滤） | `InventoryManager::createInventoryLog()` | 总是 | 内外对账天然不等 |
| 10 | 🟡 | **并发移动的加锁顺序可能相反，有死锁面** | `InventoryManager::pick()`（锁 inventory）/ `updateOrCreateWarehouseInventory()`（锁 warehouse_inventory）/ `LotV2Manager::updateLotQty()`（锁两张批次表） | 两笔方向相反或交叉的移动并发（如 A→B 与 B→A） | 各自先锁源侧行再锁目标侧行，可能交叉等待。原文"拣货先锁 inventory、移库直接锁 warehouse_inventory 所以交叉"不成立：移库在 `transfer()` 里先 flush 了 inventory 的更新，事务内同样先持有 inventory 行锁 |
| 11 | 🟡 | **carton/pallet 级 `qty_allocated` 永不更新** | `LotV2Manager::updateLotQty()` 三处 `!= 'sku' ?:` | 按箱/按托管理的库存 | 整箱整托库存没有分配量概念，靠别处（`inventory_allocation`）追踪 |
| 12 | 🟡 | **carton/pallet 匹配 toInventory 时固定按品质 1** | `InventoryManager::transfer()` 段③ → `InventoryRepository::getFromLocationProductMuIdTraceId()` | 非全新品质的箱/托/Gaylord 移库 | 非全新品质每次新建一行（同位同箱号多行）；目标恰有同箱号全新行时会合并进全新行 |
| 13 | 🟡 | **`displayCode` 无条件从 from 继承** | `InventoryManager::transfer()` 段③ | 虚拟 SKU，to 已存在且 displayCode 不同 | 静默改写目标行的 displayCode |
| 14 | 🟡 | **「库位分配」新增 SKU 的分支走不通** | `InventoryLogController::assignPosition()` 传 null 给 `transfer()` | 分配的 SKU 原本不在该库位 | 先在 `$fromInventory->getQuantity()` 报错（即使走到 transfer 也会因类型声明报错），整笔失败。原文"凭空造库存、无来源可溯"不成立 |
| 15 | 🟡 | **`handling_unit_name` 大小写双轨** | 常量 `HandlingUnit::HANDLE_BY_SKU_NAME`='SKU' 和 `HANDLING_UNITS`（大写）在 src 中被引用 12 处；代码里与小写 `'sku'` 做 `==` / `!=` 比较约 53 处（grep 粗计） | 若有人用常量做控制流比较 | PHP `==` 大小写敏感 → 静默走错分支。抽查的几处常量用法（拼流水备注、表单占位、显示）没有用于控制流，未逐处核实 |
| 16 | 🟡 | **`inventoryMonitor()` 被注释掉** | `LotV2Manager::updateLotQty()` 末尾 | — | 批次库存自检机制未启用 |
| 17 | 🟡 | **每次移动都把目标侧批次行的 `qty_frozen` 置 0** | `LotV2Manager::transferToLocation()` | 目标侧已存在的 `lot_inventory_v2` / `lot_warehouse_inventory` 分组行有冻结量 | 冻结量被清掉。是否有业务依赖这两个字段的冻结量未核实 |

---

## 11. 完整时序图

以**普通订单拣货**（最复杂的路径，6 张表全写）为例：

```mermaid
sequenceDiagram
    autonumber
    participant PC as PickController<br/>(beginTransaction)
    participant PM as PickManager::pick()
    participant IM as InventoryManager::pick()
    participant TR as InventoryManager::transfer()
    participant CIL as createInventoryLog()
    participant UOW as updateOrCreate<br/>WarehouseInventory()
    participant LM as LotV2Manager::updateLot()
    participant TTL as transferToLocation()
    participant ULQ as updateLotQty()

    PC->>PM: pick(pickGroup)
    PM->>IM: pick(pickGroup)
    Note over IM: find(inventoryId,<br/>PESSIMISTIC_WRITE) 🔒
    IM->>IM: 组装 lotData<br/>to_picking_container = 车条码\|pickRunId<br/>subtype_id = 1 (或 7 RESHIP)<br/>lot_inventory_id = pick.lotInventory
    IM->>TR: transfer(product, inv, pickingContainerLocation, qty, ...)

    Note over TR: isTransferBetweenLocation = false<br/>（源/目标都不是 mobile）
    TR->>TR: fromInventory.qty -= qty<br/>fromInventory.qtyAllocated -= qty<br/>updateStatus() → INACTIVE if 0
    Note over TR: toTraceId = 车条码\|pickRunId<br/>→ isUpdateWarehouseInventory = TRUE
    TR->>TR: 定位/新建 toInventory<br/>(位+SKU+品质+车条码)
    TR->>TR: toInventory.qty += qty<br/>flush()

    rect rgb(240,248,255)
    Note over TR,UOW: ① MOVE FROM 分支
    TR->>CIL: createInventoryLog(fromInv, MOVE FROM, -qty,<br/>createCycleCount=false, qtyPending=0(标量))
    CIL->>CIL: 副作用B：若源行已空，把依赖该 inv 的<br/>CREATED shipment 打回 SYNCED ⚠️
    CIL->>CIL: 算 product_qty_after（全库位口径）
    CIL->>CIL: 【写 inventory_log】
    Note over CIL: qtyPending = 0 ?: quantityChanged<br/>= -qty
    CIL->>UOW: updateOrCreateWarehouseInventory(fromInv, -qty, {qty_pending:-qty, qty_hold:0})
    Note over UOW: find(id, PESSIMISTIC_WRITE) 🔒
    UOW->>UOW: qty = max(orig - qty, 0)<br/>qtyAllocated = max(orig - qty, 0)<br/>【写 warehouse_inventory】
    CIL->>CIL: webhook SET_INVENTORY<br/>（可作业库位口径，数值不同！）
    end

    rect rgb(255,248,240)
    Note over TR,ULQ: ② MOVE TO 分支
    TR->>CIL: createInventoryLog(toInv, MOVE TO, +qty,<br/>qtyPending={qty_pending:0}(数组))
    CIL->>CIL: 【写 inventory_log】
    CIL->>UOW: updateOrCreateWarehouseInventory(toInv, +qty, {qty_pending:0})
    Note over UOW: traceId 非空 且 hUnit=1<br/>→ qtyAllocated 强制 0
    UOW->>UOW: 【写 warehouse_inventory】<br/>（新建或更新带车条码的分组行）
    end

    rect rgb(248,255,240)
    Note over TR,ULQ: ③ 批次层
    TR->>LM: updateLot(inventoryLog, lotData)
    Note over LM: lot_inventory_id 已指定<br/>→ 直接用该批次，不做 FIFO 查询
    LM->>TTL: transferToLocation(fromLotInv, toInv, ..., qty, lotType='')
    Note over TTL: 预建/刷新目标侧 lot_warehouse_inventory 行<br/>qtyAllocated = qty（非上架类）<br/>isUpdateLotWarehouseInventory = true（traceId 非空）<br/>moveToPickingArea = false（目标是 container 位）
    TTL->>ULQ: updateLotQty(fromLotInv, -qty, -qty, true)
    Note over ULQ: find(id, PESSIMISTIC_WRITE) 🔒<br/>newQty<0 或分配量越界 且 sku 级 → 抛异常 ⚠️
    ULQ->>ULQ: 【写 lot_inventory_v2】(from)<br/>【写 lot_warehouse_inventory】(from) 🔒
    TTL->>ULQ: updateLotQty(toLotInv, +qty, +qty, true)
    Note over ULQ: container 位是特殊库位<br/>→ newPendingQty 强制 0
    ULQ->>ULQ: 【写 lot_inventory_v2】(to)<br/>【写 lot_warehouse_inventory】(to)
    LM->>LM: createLotTransactionLog × 2<br/>【写 lot_transaction_log】
    end

    TR-->>IM: return toInventory
    IM->>IM: if inv.qty<=0 → freeze()<br/>（拣货位、品质 1/2/3、非中国仓时建 PCC 并 FROZEN）
    IM->>IM: updateUnconfirmedStatus(inv)<br/>（qty<=0：仓库开盘点触发 → FROZEN；品质非 New → INACTIVE）
    IM->>IM: location.availableVolume += product.volume × qty
    IM-->>PM: (done)
    PM-->>PC: commit()
```

---

## 12. 给 PM 的实操结论

### 12.1 做需求时必须问的 5 个问题

任何涉及库存移动的需求，都要先明确这 5 点，否则一定会返工：

1. **走不走 mobile 位、带不带 `user_action`？** → 决定 `isTransferBetweenLocation`，进而决定**订单占用如何处理**：mobile 两段式、补货、Gaylord 保留占用；containerTransfer、库位调优移库清零占用并重排订单；直接移库按数量释放（且可能报错）。「搬货但订单不受影响」要走 mobile 两段式或补货这类保留占用的方式。
2. **目标有没有容器号（traceId）？** → 决定 `warehouse_inventory` / `lot_warehouse_inventory` 是否更新，进而决定**仓库级可用量是否变化**。
3. **源/目标库位的 `type` 和目标区域的 `Area.name` 分别是什么？** → 多处分支依赖它（testing 特例、特殊库位类型、moveToPickingArea、补丁块）。
4. **`handling_unit` 是 SKU 还是 carton/pallet？** → carton/pallet 级的 `qty_allocated` 永不更新，负数不报错，匹配目标行固定按品质 1。
5. **商品是不是 FEFO？** → 是的话移库会走 FIFO 消耗批次，与预期不符，需要额外设计。

### 12.2 库存报表口径速查

| 想统计 | 用什么 | 不要用 |
|---|---|---|
| 某时点某 SKU 在某仓总库存 | SKU 级用 `inventory_log.product_qty_after`（全库位口径，按品质分） | webhook 推送值（少 6 种库位）；箱/托级的 `product_qty_after`（只是单箱/单托） |
| 可售/可作业库存 | webhook 口径，或自己按 `location.type ∈ {storage,picking,mobile,assembly,packing,container,working}` 聚合 | `product_qty_after` |
| 入库量 | `inventory_log` 按 `type=RECEIPTS` **且区分 subtype**（8 美国仓收货、17 待检入库、9 质检上架；17 与 9 可能是同一批货的两个阶段） | 只按 `type=RECEIPTS` 聚合 |
| 出库量 | `type=SHIPMENTS`（普通拣货在打包时由 `subtractShipmentPickOnPack()` 从拣货容器行扣减，记 subtype 1；其他子类型的含义未核实，需查 `inventory_log_subtype` 表） | `shipment.status` |
| 移库量 | `type IN (MOVE FROM, MOVE TO)`，**注意一次移库产生 2 条**；拣货到车也记 MOVE FROM/TO | 只数 1 条 |
| 批次级追溯 | `lot_transaction_log`（含 from/to 的位、批次、托号、箱号全信息） | `inventory_log`（无批次维度） |
| 分配量 | `inventory_allocation` 表（有 doc_id / doc_line_id / allocation_type_id） | 各库存表的 `qty_allocated`（有多套不一致规则） |

### 12.3 现场问题的排查路径

| 现象 | 先查什么 |
|---|---|
| 「拣货任务刚生成又没了」 | 同期是否有移库/调整把库位搬空 → 触发副作用 B 把订单打回 SYNCED（§8）；或有单库存移库 / 库位调优移库主动重排（§6.1） |
| 「系统说有货但拣不到」 | ① `inventory` vs `lot_inventory_v2` 数量是否一致（§10 风险 1、2）；② `qty_allocated` 是否虚高（风险 3） |
| 「仓库级可用量和库位加总不等」 | 该动作的 `isUpdateWarehouseInventory` 是否为 false（§3.4 对照表中 WOP/VAS 拣货、ASN 上架、质检上架三行） |
| 「移库后 FEFO 顺序乱了」 | 移库走 FIFO 消耗批次（§7.1） |
| 「上架后 `qty_hold` 没释放」 | 目标库位的 `Area.name` 是否恰好等于 `picking`/`working`/`storage`/`packing`（§4 段⑦、风险 5） |
| 「入库量对不上 ERP」 | 是否把 subtype 17 和 9 都算进去了（风险 8） |
| 「移库报错 / 库位报 Fatal Error」 | 目标库位是否未挂 Area（风险 4）；直接移库是否因源批次分配量不足报 `Invalid quantity`（风险 3） |
| 「工具页提示移库成功但库存没变」 | `InventoryLogController::transfer()` 吞掉了异常（风险 3） |

### 12.4 如果要提技术债治理需求，优先级建议

| 优先级 | 事项 | 理由 |
|---|---|---|
| P0 | **批次数量不足时抛错而非静默截断**（风险 1） | 这是**静默数据损坏**，比崩溃更糟。目前无任何监控能发现 |
| P0 | **给 `transfer()` 加内建事务或强制要求调用方传事务上下文**（风险 2） | 层间不一致的根因。Manager 层裸跑是结构性问题 |
| P1 | **统一 `qty_allocated` 迁移规则**（风险 3、11） | 4 张表 + 3 处补丁 + 3 个 hack（TBW / SingleInventoryTransfer / SlottingTransfer），已经没人能完整推理。建议抽成单一策略对象 |
| P1 | **`Area.name` 改为枚举 + `Location.area` 改为非空**（风险 4、5） | 消除自由文本依赖和空指针。数据迁移量可控 |
| P2 | **统一 DB / Webhook 库存口径，或明确文档化差异**（风险 9） | 对账成本长期存在。至少先确认 `bigpo` 被排除是有意还是漏的 |
| P2 | **移库/上架批次选取支持 FEFO**（风险 6） | 现在靠「多有效期禁止移库」硬拦截，是用限制换正确性，影响现场效率 |
| P3 | **启用 `inventoryMonitor()` 或建独立对账任务**（风险 16） | 让不一致可被发现，而不是等业务投诉 |

### 12.5 一句话总结

> `transfer()` 是一个**由 `$lotData` 里几个键 + 源/目标库位类型 + 操作单位驱动的、无事务保证的、跨 6 张表的多分支状态机**。它承载 10 类以上不同的业务动作，用 3 个布尔开关和 3 个 hack（TBW、SingleInventoryTransfer、SlottingTransfer）来区分。**它能跑，但没人能完整推理它** —— 这既是系统最核心的资产，也是最大的风险敞口。
