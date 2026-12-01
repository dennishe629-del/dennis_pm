# ShipSage WMS 库存移动引擎深度分析

<!-- 核查结论 2026-11-30 -->
> ## 核查结论（2026-11-30）：部分过期
>
> 这份文档 2026-11-30 对代码（app.gaatu.com 11-24 版）和生产只读库抽查过关键事实。**先看这一块再用下面的正文**；正文没有逐句改，和这一块冲突时以这一块为准。完整的逐条依据在 `核查记录-20261130/07-系统文档-WMS-POD-审批合同.md`。
>
> 本地 WMS 代码停在 2026-10-21。移库方法的结构和大部分推理仍成立。三处要改：
>
> - **一处开关语义反了**：品质为隔离、暂存时，文档写"强制不更新批次仓库级"，现在是强制更新。§3.4 对照表和 §6.5 要相应修正。
> - 仓内搬运的类型从三种变成四种，多了"库位调优移库"。
> - 全文行号漂移约 +36；"被 29 处调用"现在是 35 处。只认方法名。

---


> 本文是 [ShipSage_WMS_全景分析.md](./ShipSage_WMS_全景分析.md) 的配套深读，聚焦 `InventoryManager::transfer()`（L1809-1997）及其调用链。
> 分析时间：2026-08-17。所有行号对应 `d:/code/wms.shipsage.com` 当前 HEAD（`00179a3` 之后的 WMS 仓 `32d957b4c`）。

---

## 目录

- [1. 为什么这个方法是系统的心脏](#1-为什么这个方法是系统的心脏)
- [2. 完整调用图与六表写入责任矩阵](#2-完整调用图与六表写入责任矩阵)
- [3. 三个决定一切的开关](#3-三个决定一切的开关)
- [4. 逐段走读（7 段）](#4-逐段走读7-段)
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

`transfer()` 的方法签名（[InventoryManager.php:1809](../../wms.shipsage.com/src/Gaatu/CoreBundle/Util/Inventory/InventoryManager.php#L1809)）：

```php
public function transfer(
    Product   $product,
    Inventory $fromInventory,     // 可为 null（凭空创建库存）
    Location  $toLocation,
    $quantity,
    User      $user,
    $container = null,            // NestedContainer
    $shipment  = null,
    $lotData   = null             // ★ 全部行为差异都靠这个数组驱动
)
```

**它被 29 处调用**，覆盖几乎所有库存动作：

| 调用方 | 行 | 业务动作 | 关键 `lotData` |
|---|---|---|---|
| `InventoryManager::pick()` | 355 | **普通拣货** | `to_picking_container` = 车条码\|pickRunId |
| `InventoryManager::pick()` | 268 | VAS 拣货 → assembly 位 | `subtype_id`=1 |
| `InventoryManager::pick()` | 302 | WOP 拣货 → assembly 位 | `subtype_id`=1 |
| `InventoryManager::replenishmentFrom()` | 531 | **补货取出** | `user_action`='replenishment' |
| `InventoryManager::replenishmentTo()` | 566 | **补货放入** | 同上 |
| `InventoryManager::transferReturnGaylordInventory()` | 2039 | Gaylord 退货箱移库 | `user_action`='returnGaylordTransfer' |
| `InventoryManager::inventoryUpdateForCartonPalletWopPick()` | 3205 | 整箱/整托 WOP 拣货 | `lot_type`=CARTON_PALLET_PICK |
| `InventoryManager::robotPick()` | 4236 | **AMR 机器人拣货** | 同普通拣货 |
| `InventoryManager::pickV2()` | 4555 | **新版拣货** | 同普通拣货 |
| `InventoryManager::updateInventoryAfterStowTagPutAway()` | 4641 | Stow Tag 上架 | `lot_action_type`='STOWTAGPUTAWAY' |
| `InventoryManager::PickV2CartonPallet()` | 4720 | 整箱整托拣货（虚拟 SKU） | `lot_type`='XDOCKPICK' |
| `InventoryManager::PickV2CartonPalletFinish()` | 4768 | 同上收尾 → working 位 | — |
| `AsnManager::getAsnPutAwayInventory()` | 363 | **ASN V2 上架** | `lot_action_type`='HWI' |
| `HeadwayManager` | 881 | **ASN V1 上架** | `lot_action_type`='HWI' |
| `PickManager` | 3328 | Prepack 拣货 | — |
| `PickV2Manager` | 1351 | → working 位 | — |
| `VasManager` | 167 | **VAS 上架** | `lot_action_type`='VASPUTAWAY' |
| `QATasksController` | 1000, 1495 | **质检后上架** | `subtype_id`=9 TRANSIT |
| `GoBackController` | 726, 742 | 回库（含 bundle） | **无 lotData** |
| `InventoryLogController` | 629 | **移库阶段1**（→ mobile 位） | **无 lotData** |
| `InventoryLogController` | 828/854/864 | **移库阶段2**（mobile → 目标位） | **无 lotData** |
| `InventoryLogController` | 1035/1037 | 库位分配（`fromInventory` 可为 null） | **无 lotData** |
| `BulkTransferCommand` / `BulkTransferBySkuQtyCommand` | 84 / 67 | 批量移库脚本 | 有 lotData |

> **关键认知**：拣货、上架、补货、移库、质检、Gaylord、Stow Tag、VAS、机器人 —— **全部走同一个方法**。差异 100% 由 `$lotData` 里的 `user_action` / `lot_action_type` / `lot_type` / `to_picking_container` 四个键，以及源/目标库位的 `type` 决定。这就是为什么这个方法有 6 层嵌套判断。

---

## 2. 完整调用图与六表写入责任矩阵

### 2.1 调用图

```mermaid
flowchart TD
    T["InventoryManager::transfer()<br/>L1809-1997"]

    T --> S1["① 计算 isTransferBetweenLocation<br/>L1811-1823"]
    S1 --> S2["② 扣减 fromInventory<br/>L1825-1849<br/>【写 inventory】"]
    S2 --> S3["③ 定位/新建 toInventory<br/>L1851-1911<br/>【写 inventory】"]
    S3 --> S4["④ 计算 isUpdateWarehouseInventory<br/>L1913-1941"]
    S4 --> S5["⑤ createInventoryLog(MOVE FROM)<br/>L1943-1950"]
    S5 --> S6["⑥ createInventoryLog(MOVE TO)<br/>或 RECEIPTS/9（源为 testing 位）<br/>L1952-1974"]
    S6 --> S7["⑦ 非拣货区→拣货区 补丁<br/>L1975-1988"]
    S7 --> S8["⑧ lotV2Manager::updateLot()<br/>L1966 或 L1993"]

    S5 --> CIL["createInventoryLog()<br/>L704-838"]
    S6 --> CIL
    CIL --> CIL1["副作用A：qty<=0 且 traceId=''<br/>→ freeze() 触发 PCC"]
    CIL --> CIL2["副作用B：把依赖该 inventory 的<br/>CREATED shipment 打回 SYNCED"]
    CIL --> CIL3["【写 inventory_log】"]
    CIL --> UOW["updateOrCreateWarehouseInventory()<br/>L3434-3540<br/>【写 warehouse_inventory】<br/>⚠ 仅当 isUpdateWarehouseInventory"]
    CIL --> WH["webhookManager.trigger(SET_INVENTORY)"]

    S7 --> UOW

    S8 --> UL["LotV2Manager::updateLot()<br/>L1864-2035"]
    UL --> UL1["按 lot.receiveDate ASC 取源批次列表<br/>getFromLocationAndProductLotAttrs()"]
    UL1 --> TTL["逐批次 transferToLocation()<br/>L633-810"]
    TTL --> ULQ1["updateLotQty(from, -qty, -alloc)<br/>L894-1035<br/>【写 lot_inventory_v2】<br/>【写 lot_warehouse_inventory】"]
    TTL --> ULQ2["updateLotQty(to, +qty, +alloc)<br/>【写 lot_inventory_v2】<br/>【写 lot_warehouse_inventory】"]
    TTL --> CLTL["createLotTransactionLog × 2<br/>（MOVE FROM + MOVE TO）<br/>L1704-1764<br/>【写 lot_transaction_log】"]
```

### 2.2 六表写入责任矩阵 ★

| # | 表 | 由谁写 | 写入条件 | 每次 transfer 写几行 |
|---|---|---|---|---|
| 1 | `inventory` | `transfer()` 直接（L1830, L1911） | **总是** | 2 行（from 更新 + to 更新/新建） |
| 2 | `inventory_log` | `createInventoryLog()` | **总是** | **2 条**（MOVE FROM + MOVE TO；源为 testing 位时第二条变 RECEIPTS/9） |
| 3 | `warehouse_inventory` | `updateOrCreateWarehouseInventory()` | ⚠ **仅当 `$isUpdateWarehouseInventory = true`** | 0 或 1~2 行 |
| 4 | `lot_inventory_v2` | `updateLotQty()`（经 `transferToLocation()`） | **总是** | 2×N 行（N = 涉及批次数） |
| 5 | `lot_warehouse_inventory` | `updateLotQty()` | ⚠ **仅当 `$isUpdateLotWarehouseInventory = true`** | 0 或 2×N 行 |
| 6 | `lot_transaction_log` | `createLotTransactionLog()` | **总是**（仅移库分支） | **2×N 条** |

**这张表是理解「四层库存为什么会不一致」的关键**：

- `inventory` 和 `lot_inventory_v2` 是**无条件**同步的（库位级两层）
- `warehouse_inventory` 和 `lot_warehouse_inventory` 是**有条件**同步的（仓库级两层）

条件的业务理由：**库位间移动不改变仓库总量**，所以仓库级两层默认不动。只有当移动**改变了仓库级的分组键**（主要是 `trace_id`，即货进了容器）时才更新。

> ⚠️ 但两个开关的条件**不一致**（见第 3 章），这意味着存在「库位级仓库级只有一层被更新」的窗口。

---

## 3. 三个决定一切的开关

### 3.1 `$isTransferBetweenLocation` —— 「这是仓内搬运，还是消耗」

[L1813-1823](../../wms.shipsage.com/src/Gaatu/CoreBundle/Util/Inventory/InventoryManager.php#L1813)：

```php
$mobileLocation = [Location::TYPE_MOBILE];
$isTransferBetweenLocation = in_array($toLocation->getType(), $mobileLocation)
                          || in_array($fromInventory->getLocation()->getType(), $mobileLocation);

$userAction = $lotData['user_action'] ?? '';
if ($userAction == 'replenishment' || $userAction == 'containerTransfer' || $userAction == 'returnGaylordTransfer') {
    $isTransferBetweenLocation = true;
    if ($userAction == 'containerTransfer') {
        $lotData['user_action_type'] = 'SingleInventoryTransfer';
    }
}
```

**判定为 true 的 4 种情况**：
1. 目标库位是 `mobile` 类型（移库阶段 1）
2. 源库位是 `mobile` 类型（移库阶段 2）
3. `user_action ∈ {replenishment, containerTransfer, returnGaylordTransfer}`

**它控制 4 件事**：

| 影响点 | 行 | true 时的行为 |
|---|---|---|
| **不释放 `fromInventory.qty_allocated`** | 1835 | 跳过 `setQuantityAllocated()` |
| `qtyPending` 传数组 `['qty_pending'=>0]` 而非标量 `0` | 1941 | → 让 `createInventoryLog` 内部 `qtyPending = 0` |
| 强制 `lot_action_type = 'TBW'` | 1991 | → 批次层进入 TBW 分支 |
| 跳过「非拣货区→拣货区」补丁块 | 1976 | — |

**L1835 的 PHP 惯用法要特别注意**：

```php
$isTransferBetweenLocation ?: $fromInventory->setQuantityAllocated(max(0, $newQuantityAllocated));
```

`A ?: B` 在 A 为真时**不执行** B。所以：**`isTransferBetweenLocation = true` → 不释放分配量**。

> 这个写法在本文件里出现 4 次（L1835、L1991、`updateLotQty` L958、L997），全部是「条件为真时跳过」的反向语义。读代码时极易读反。

**业务语义**：
- **仓内搬运**（移库/补货/容器转移）：货只是换了位置，订单占用**继续保留**。搬完还是那张订单的货。
- **消耗性移动**（拣货/发货）：货离开可分配池，占用要**释放**（因为已经变成 pick 的实物了）。

### 3.2 `$isUpdateWarehouseInventory` —— 「仓库级要不要动」

[L1931-1938](../../wms.shipsage.com/src/Gaatu/CoreBundle/Util/Inventory/InventoryManager.php#L1931)：

```php
// Trace id is not empty, There will be new warehouse_inventory
$isUpdateWarehouseInventory = !empty($toTraceId)
                           || 'replenishment' == $userAction
                           || in_array($lotActionType, ['STOWTAGPUTAWAY', 'VASPUTAWAY']);

// Do not update warehouse inventory if only picking
$lotType = $lotData['lot_type'] ?? '';
if (InventoryLog::TYPE_CARTON_PALLET_PICK == $lotType) {
    $isUpdateWarehouseInventory = false;   // ★ 整箱整托拣货强制不更新
}
```

**true 的 4 种情况**：
1. `$toTraceId` 非空 —— 目标有容器号（拣到车/Tote 里）
2. 补货
3. Stow Tag 上架
4. VAS 上架

**为什么 traceId 非空就必须更新**：`warehouse_inventory` 的分组键包含 `trace_id`（[L3443-3450](../../wms.shipsage.com/src/Gaatu/CoreBundle/Util/Inventory/InventoryManager.php#L3443)）：

```php
$aWhere = ['product', 'warehouse', 'condition', 'traceId', 'handlingUnit', 'container'];
```

货从「无容器」变成「在 XX 车里」，仓库级就出现了一行**新的分组**，必须建/更新。

**结论：普通库内移库（无容器）完全不写 `warehouse_inventory`。** 这是设计意图 —— 仓库级总量确实没变。

### 3.3 `$isUpdateLotWarehouseInventory` —— 批次仓库级要不要动

[transferToLocation L748-752](../../wms.shipsage.com/src/Gaatu/CoreBundle/Util/Lot/LotV2Manager.php#L748)：

```php
$isUpdateLotWarehouseInventory = !empty($traceId);
if (in_array($lotType, ['TBW', 'STOWTAGPUTAWAY', 'VASPUTAWAY'])) {
    $isUpdateLotWarehouseInventory = true;
}
```

另外在 `updateLotQty` L913-915 有一处强制关闭：

```php
if (in_array($lotInventory->getCondition()->getId(), ["8", "9"])) {   // QUARANTINE / STORED
    $lotWarehouseInventoryMuId = $lotInventory->getMuId();
    $isUpdateLotWarehouseInventory = false;    // ★ 隔离/存储品质强制不更新批次仓库级
}
```

### 3.4 三个开关的对照表 ★★

| 场景 | `isTransferBetween` | `isUpdateWarehouseInv` | `isUpdateLotWarehouseInv` | 实际写入的表 |
|---|---|---|---|---|
| 移库阶段1（→ mobile） | ✅ true | ❌ false（无 traceId） | ✅ **true**（lotType 被改成 TBW） | inventory, inventory_log, lot_inventory_v2, **lot_warehouse_inventory**, lot_transaction_log |
| 移库阶段2（mobile → picking） | ✅ true | ❌ false | ✅ **true**（TBW） | 同上 |
| **普通拣货**（→ 拣货车） | ❌ false | ✅ **true**（有 to_picking_container） | ✅ **true**（traceId 非空） | **全 6 张表** |
| WOP/VAS 拣货（→ assembly 位） | ❌ false | ❌ false（无 traceId） | ❌ **false** | inventory, inventory_log, lot_inventory_v2, lot_transaction_log |
| ASN 上架（HWI，receiving → picking） | ❌ false | ❌ false | ❌ **false** | 同上 + L1975 补丁块可能触发 warehouse_inventory |
| 补货 | ✅ true | ✅ **true** | ✅ **true**（TBW） | **全 6 张表** |
| Stow Tag / VAS 上架 | ❌ false | ✅ **true** | ✅ **true** | **全 6 张表** |
| 整箱整托 WOP 拣货 | ❌ false | ❌ **强制 false** | 视 traceId | inventory, inventory_log, lot_inventory_v2, lot_transaction_log |
| 质检后上架（testing → picking） | ❌ false | ❌ false | ❌ false | 同上（且 log 类型变 RECEIPTS/9） |
| Gaylord 退货箱移库 | ✅ true | ❌ false | ❌ **强制 false**（condition 8/9） | inventory, inventory_log, lot_inventory_v2, lot_transaction_log |

> ⚠️ **注意第 4、5、9 行**：WOP/VAS 拣货、ASN 上架、质检上架这三个高频动作，**仓库级两层（`warehouse_inventory` / `lot_warehouse_inventory`）都不更新**。它们靠 L1975 的补丁块和批次层的 `qty_hold` 调整来间接维护。这是仓库级库存最容易失真的地方。

---

## 4. 逐段走读（7 段）

### 段 ② 扣减 fromInventory（L1825-1849）

```php
if (!is_null($fromInventory)) {
    $currentQuantity = $fromInventory->getQuantity();
    $newQuantity     = $fromInventory->getQuantity() - $quantity;
    $fromInventory->setQuantity($newQuantity <= 0 ? 0 : $newQuantity);     // ← 静默归零

    $newQuantityAllocated = $fromInventory->getQuantityAllocated() - $quantity;
    $isTransferBetweenLocation ?: $fromInventory->setQuantityAllocated(max(0, $newQuantityAllocated));

    if ($userAction == 'containerTransfer') {
        $fromInventory->setQuantityAllocated(0);   // 容器转移：清零（所有 shipment 会重新同步）
    }

    $this->updateStatus($fromInventory);           // qty<=0 → INACTIVE，否则 ACTIVE
    $this->em->persist($fromInventory);

    if ($newQuantity < 0) {
        $quantity = $currentQuantity;              // ★★ 超转自动纠正
    }
    $hUnit = $fromInventory->getHandlingUnit();
} else {
    $hUnit = $this->getHandlingUnitRepository()->find(1);   // 凭空创建库存时默认按 SKU
}
```

**三个要点**：

1. **超转静默纠正**（L1846-1848）：要求转 10 件但源只有 6 件时 → 源归零，`$quantity` 被改成 6，实际只转 6 件。**不抛错、不告警**。这掩盖了上游数量校验缺失。

2. **`updateStatus()` vs `updateUnconfirmedStatus()`** 的区别（L2128 / L2143）：

| 方法 | qty <= 0 时 |
|---|---|
| `updateStatus()`（transfer 用） | `INACTIVE` + 记 `inactiveTime` |
| `updateUnconfirmedStatus()`（`pick()` 在 transfer 之后额外调用，L363） | `FROZEN`（受仓库盘点开关控制）；若 condition != 'New' 则 `INACTIVE` |

所以**拣货拣空一个库位时，状态会被改两次**：先 `INACTIVE`（transfer 内），再 `FROZEN`（pick 内）。最终态是 FROZEN。

3. **`fromInventory` 可为 null**：`InventoryLogController:1035` 的「库位分配」功能会传 null，等于**凭空创建库存**（comments 写 `'Create ... when position assignment to ...'`，L1950）。这条路径**不产生 MOVE FROM 流水**，只有 MOVE TO —— 是一个无来源的库存增加口子。

### 段 ④ 上下文与开关（L1913-1941）

```php
$containerStr = '';
if ($container) { $containerStr = 'Nested container '.$container->getBarcode().' location '; }

$qaPutaway = '';
if ($fromInventory->getLocation()->getType() == Location::TYPE_TESTING) {
    $qaPutaway = ' after testing';
}

$extra_comments = $lotData['extra_comments'] ?? '';
$subtypeId      = 1;
// ... 两个开关计算见第 3 章
$qtyPending = $isTransferBetweenLocation ? ['qty_pending' => 0] : 0;
```

**`$qtyPending` 的类型差异是个隐藏机关**。看 `createInventoryLog` L818-821：

```php
$qtyPending = is_array($qtyPendings)
    ? ($qtyPendings['qty_pending'] ?? 0)                        // 数组 → 取键
    : (in_array($type, [RECEIPTS, ADJUSTMENTS, RETURNS])
        ? 0
        : ($qtyPendings ?: $quantityChanged));                  // ★ 标量 0 → 落到 $quantityChanged！
```

推导：

| 场景 | 传入 | type | 计算出的 qtyPending |
|---|---|---|---|
| 移库（between location） | `['qty_pending'=>0]` | MOVE FROM/TO | **0** |
| 拣货 MOVE FROM | 标量 `0` | MOVE FROM | `0 ?: -quantity` = **-quantity** |
| 拣货 MOVE TO | `$qtyPendingDetails`（数组，默认 `['qty_pending'=>0]`） | MOVE TO | **0** |

**所以拣货时：MOVE FROM 让 `warehouse_inventory.qty_allocated -= quantity`，MOVE TO 加 0。** 这是不对称的 —— 但业务上正确：拣货就是「从可分配池取出」，仓库级分配量应该净减少。

### 段 ⑥ MOVE TO 的 testing 位特例（L1952-1966）★

```php
if ($fromInventory->getLocation()->getType() == Location::TYPE_TESTING) {
    // If SKU move from testing location, then use RECEIPTS as type, TRANSIT as subtype instead of MOVE_TO
    $subtypeId    = 9;   // TRANSIT (QA put away)
    $inventoryLog = $this->createInventoryLog($toInventory, $user, InventoryLog::TYPE_RECEIPTS, $quantity, ..., 9, ...);
    $lotData['subtype_id']         = 9;
    $lotData['from_inventory']     = $fromInventory;
    $lotData['from_inventory_log'] = $fromInventoryLog;
    $this->lotV2Manager->updateLot($inventoryLog, $lotData);
}
```

**业务意图**：待检位（`testing`）的库存不算「正式在库」，检完上架才算真正入库，所以记 `RECEIPTS` 而不是 `MOVE TO`。

> ⚠️⚠️ **报表陷阱**：中国仓 VDP 流程会产生**两次 RECEIPTS**：
> 1. ASN 上架 → `RECEIPTS / 17 TESTING`（`InventoryManager::putAway()` L400-401）
> 2. 质检后上架 → `RECEIPTS / 9 TRANSIT`（本处）
>
> 做「入库量」统计时如果只按 `type = RECEIPTS` 聚合，**同一批货会被算两遍**。必须按 subtype 区分，或只取其中一个口径。

### 段 ⑦ 「非拣货区 → 拣货区」补丁块（L1975-1988）★

```php
$fromInventoryLocationType = $fromInventory->getLocation()->getType();          // location.type
$toInventoryLocationType   = $toInventory->getLocation()->getArea()->getName(); // ★ 其实是 area.name！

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

**作用**：ASN 上架 / 组装上架时，仓库级的 `qty_hold` 或 `qty_allocated` 需要释放（货从「待处理」变成「可用」），但**总量不变**（收货时已经计入）。所以 `qty` 传 0。

**三个问题**：

| 问题 | 说明 |
|---|---|
| ⚠️ **变量名与实际取值不符** | `$toInventoryLocationType` 取的是 `getArea()->getName()`（区域名），`$fromInventoryLocationType` 取的是 `getType()`（库位类型）。两个变量在做**不同维度**的比较，但命名让人以为是同一维度 |
| ⚠️ **依赖 Area 名称与 Location 类型常量恰好同名** | `Area.name` 是自由文本（`varchar(255)`，无枚举约束）。这段代码把它和 `Area::TYPE_PICKING`（= `'picking'`）比。**运维必须把区域命名成小写 `picking`/`working`/`storage`/`packing` 才生效**，改个大小写或加空格就静默失效 |
| ⚠️ **NPE 风险** | `Location.area` 是 nullable ManyToOne（[Location.php:196-199](../../wms.shipsage.com/src/Gaatu/CoreBundle/Entity/Location.php#L196)）。L1963 和 L1985 直接 `->getArea()->getName()`，**未挂区域的库位会 Fatal Error** |

---

## 5. toInventory 匹配策略 —— 决定「合并」还是「新建库存行」

[L1855-1889](../../wms.shipsage.com/src/Gaatu/CoreBundle/Util/Inventory/InventoryManager.php#L1855)：

```mermaid
flowchart TD
    A["定位 toInventory"] --> B{"传了 container？"}
    B -- 是 --> B1["getFromLocationAndProductAndContainer<br/>(toLocation, product, container)<br/>匹配键：位 + SKU + 容器"]
    B -- 否 --> C{"hUnit == 'sku'<br/>且 userAction != returnGaylordTransfer?"}
    C -- 是 --> D["toTraceId = lotData['to_picking_container'] ?? ''"]
    D --> E{"公司开启多维库存隔离?<br/>isManageInventoryByProductAndExtraLotAttr()"}
    E -- 是 --> E1["getFromLocationAndProductAndMuId<br/>(位, SKU, condition, muId=from.muId, toTraceId)<br/>匹配键：位+SKU+品质+托号+箱号"]
    E -- 否 --> E2["getFromLocationAndProduct<br/>(位, SKU, condition, toTraceId)<br/>匹配键：位+SKU+品质+箱号"]
    C -- 否 --> F["carton / pallet 分支"]
    F --> F1{"lotActionType == STOWTAGPUTAWAY?"}
    F1 -- "是 且 hUnit==2(carton)" --> F2["muId = ''（清空托号）"]
    F1 -- 否 --> F3["muId = lotData['info_in_mu_id'] ?? from.muId"]
    F1 -- "是 且 hUnit==3(pallet)" --> F4["toTraceId = ''（清空箱号）"]
    F1 -- 否 --> F5["toTraceId = lotData['info_in_trace_id'] ?? from.traceId"]
    F2 --> G
    F3 --> G
    F4 --> G
    F5 --> G
    G{"userAction == returnGaylordTransfer?"}
    G -- 是 --> G1["muId = from.muId（Gaylord 箱条码）<br/>toTraceId = from.traceId（退货条码）"]
    G -- 否 --> H
    G1 --> H["getFromLocationProductMuIdTraceId<br/>(位, SKU, muId, toTraceId)<br/>⚠ 匹配键不含 condition！"]
    B1 --> I{"找到了?"}
    E1 --> I
    E2 --> I
    H --> I
    I -- 是 --> J["复用该行，qty += quantity"]
    I -- 否 --> K["★ new Inventory()<br/>继承 from 的 condition/content<br/>目标是 working 位时 type='working'"]
    K --> J
    J --> L["无条件覆盖：company / muId / traceId /<br/>displayCode / handlingUnit"]
```

**⚠️ 关键不对称：SKU 级匹配带 `condition`，carton/pallet 级不带。**

- SKU 级：`getFromLocationAndProduct($toLocation, $product, $fromInventory->getCondition(), $toTraceId)`
- carton/pallet 级：`getFromLocationProductMuIdTraceId($toLocation, $product, $muId, $toTraceId)` —— **无 condition 参数**

理论后果：同一个库位、同一 SKU、同一箱号，但不同品质（如一箱 NEW 一箱 DAMAGED）的库存**会被合并到同一行**。实际上箱号唯一所以概率低，但这是设计漏洞。

**新建时继承的字段**（L1891-1905）：`product` / `location` / `qty=0` / `condition`（继承 from）/ `content`（继承 from）/ `container`。
**无条件覆盖的字段**（L1904-1910）：`company` / `muId` / `traceId` / `displayCode`（继承 from）/ `handlingUnit`（= from 的）。

> ⚠️ **`displayCode` 无条件从 from 继承**（L1907）。如果 to 是已存在的行且原本 displayCode 不同（虚拟 SKU 场景），会被静默改写。

---

## 6. qty_allocated 的迁移语义（最难的部分）

分配量在 **4 张表里各有一套规则**，且互相不完全一致。这是本引擎最容易出错的地方。

### 6.1 `inventory.qty_allocated`（库位级）

只在 `transfer()` L1834-1839 处理：

| 条件 | 行为 |
|---|---|
| `isTransferBetweenLocation = true` | **不动**（跳过） |
| `userAction = containerTransfer` | **清零** |
| 其他（拣货等） | `max(0, allocated - quantity)` |

**注意：目标侧 `toInventory.qty_allocated` 全程不被赋值。** 新建时 `Inventory::__construct()` 初始化为 0（[Inventory.php:177](../../wms.shipsage.com/src/Gaatu/CoreBundle/Entity/Inventory.php#L177)），复用已有行时保持原值。**即：分配量在 `inventory` 表层面只减不增，不做「跟着货走」的迁移。**

### 6.2 `lot_inventory_v2.qty_allocated`（库位+批次级）

在 `transferToLocation()` L746 + L771-780 计算，`updateLotQty()` L920/957 落地。

```php
// transferToLocation L746
$qtyAllocated = in_array($lotType, ['HWI','TBW','STOWTAGPUTAWAY','VASPUTAWAY']) ? 0 : $qty;

// from 侧扣减（L757）
updateLotQty($fromLotInventory, -qty, $user, -1 * $qtyAllocated, $isUpdateLotWarehouseInv);

// L771-773：是否「回到拣货区」
$moveToPickingArea = in_array($from.type, [picking, testing, assembly])
                  && in_array($to.type,   [picking, bigpo]);
$qtyAllocated = $moveToPickingArea ? 0 : $qtyAllocated;      // ★ 回拣货区 → to 侧不加分配

// to 侧增加（L776）
updateLotQty($lotInventory, +qty, $user, $qtyAllocated, $isUpdateLotWarehouseInv);
```

**`updateLotQty()` 内部的两道额外限制**：

```php
// L918：特殊库位类型不持有分配量
$isSpecialLocationType = in_array($locationType, [assembly, container, testing, sample, working]);
$newPendingQty = $isSpecialLocationType ? 0 : $lotInventory->getQtyAllocated() + $qtyPending;

// L958：只有 SKU 级才写 qty_allocated
$handlingUnitName != 'sku' ?: $lotInventory->setQtyAllocated($newPendingQty);
```

**汇总成一张判定表**：

| 场景 | from 侧扣分配 | to 侧加分配 | 净效果 |
|---|---|---|---|
| 上架类（HWI / TBW / STOWTAG / VAS） | 0（不扣） | 0（不加） | 分配量原地不动 |
| 拣货类（picking → container 位） | -qty | 0（container 是特殊位） | **净释放 qty** |
| WOP 拣货（picking → assembly 位） | -qty | 0（assembly 是特殊位 + moveToPickingArea 不成立但 special 拦住） | **净释放 qty** |
| 质检上架（testing → picking） | 0（testing 是特殊位，from 的 newPendingQty 被强制 0） | 0（moveToPickingArea = true） | 不动 |
| **拣货位 → 拣货位移库** | -qty | **0（moveToPickingArea = true）** | ⚠️ **净释放 qty** |
| carton / pallet 级任意动作 | 不写（L958 拦住） | 不写 | 永不变 |

### 6.3 ⚠️ 层间矛盾：拣货位→拣货位移库

这是我在代码里发现的**最实质的一致性问题**：

```
移库（picking A → mobile → picking B）：

inventory 层：
  isTransferBetweenLocation = true  →  qty_allocated 不动 ✅（保留订单占用）

lot_inventory_v2 层：
  from 侧：-qtyAllocated（lotType 被强制改成 'TBW' → $qtyAllocated = 0）→ 不扣 ✅
  ↑ 幸好 L1991 把 lot_action_type 改成了 TBW，这一层才对上
```

**TBW 这个 hack 正是为了修这个矛盾**。代码注释写得很直白（L1990）：

```php
// TBW means: Transfer sku between warehouse location,
// It's really hard to control the w_lot_inventory, lot_warehouse_inventory's qty_allocated
!$isTransferBetweenLocation ?: $lotData['lot_action_type'] = 'TBW';
```

> **"It's really hard to control"** —— 开发者自己承认这层控制不住。

但**不经 mobile 位的直接移库**（例如 `BulkTransferCommand`、`GoBackController:742`）不会走 `isTransferBetweenLocation = true`，于是：
- `inventory.qty_allocated` 被扣（`max(0, allocated - quantity)`）
- `lot_inventory_v2.qty_allocated` from 侧扣 qty、to 侧因 `moveToPickingArea` 加 0

**两层都释放了 → 订单的分配凭据丢失，但 `inventory_allocation` 表里的记录还在。** 结果：可用量虚高，同一批货可能被二次分配。

### 6.4 `warehouse_inventory.qty_allocated`（仓库级）

`updateOrCreateWarehouseInventory()` L3479-3487 / L3504-3512：

```php
$newQtyAllocated = max($originalQtyAllocated + $qtyPending, 0);
if ($traceId && 1 == $handlingUnit->getId()) {
    $newQtyAllocated = 0;          // ★ SKU 级 + 有容器号 → 强制清零
}
$warehouseInventory->setQtyAllocated($newQtyAllocated);

// ... L3520 保护性 clamp
if ($newQty < $newQtyAllocated) {
    $warehouseInventory->setQtyAllocated($newQty);   // 注释: "Fix for multiple cycle count"
}
```

`$qtyPending` 的来源见 4.段④ 的推导表。

**「SKU 级 + 有 traceId → 分配量强制 0」的业务含义**：货已经在拣货车里了，不可能再被分配，所以清零。

### 6.5 `lot_warehouse_inventory.qty_allocated`

`updateLotQty()` L985-999：

```php
$newLotWarehouseQtyAllocated = $isSpecialLocationType && $traceId
    ? $lotWarehouseInventory->getQtyAllocated()          // 特殊位 + 有容器 → 保持原值
    : max(0, $lotWarehouseInventory->getQtyAllocated() + $qtyPending);

$handlingUnitName != 'sku' ?: $lotWarehouseInventory->setQtyAllocated($newLotWarehouseQtyAllocated);
```

外加 `transferToLocation()` 里 3 处后置补丁：

| 补丁 | 行 | 条件 | 动作 |
|---|---|---|---|
| HWI / testing 出库 | 780-785 | `lotType='HWI'` 或 from 是 testing 位 | `fromLotInv.qtyHold -= qty`；`toLotWarehouseInv.qtyHold -= qty` |
| 回拣货区 | 788-794 | `moveToPickingArea` 且 `lotType != 'TBW'` | `toLotWarehouseInv.qtyAllocated -= qty` |
| SingleInventoryTransfer | 797-804 | `user_action_type = 'SingleInventoryTransfer'` | `fromLotInv.qtyAllocated = 0`；`fromLotWarehouseInv.qtyAllocated -= 原始值` |

> **6 张表 × 各自的 qty_allocated 规则 + 3 处后置补丁 + 2 个 hack（TBW / SingleInventoryTransfer）** —— 这就是为什么系统里有 `LotLog` / `LotException` / `inventoryMonitor()` 这些专门追分配量对不上的设施。`inventoryMonitor()`（LotV2Manager L2195）在 `updateLotQty` 末尾被**注释掉了**（L1030）。

---

## 7. 批次层：FIFO 拆分与两条流水

### 7.1 源批次的选取与拆分

`LotV2Manager::updateLot()` L1915-1968：

```php
$transferTypes = [InventoryLog::TYPE_MOVE_FROM, InventoryLog::TYPE_MOVE_TO];
if (in_array($inventoryLogType, $transferTypes) || $subTypeId == 9) {
    // subTypeId = 9 是 QA 上架的特殊 move to
    if ($lotInventory) {
        $fromLotInventories[] = $lotInventory;              // ① 上游明确指定了批次
    } else {
        if ($lotType == 'HWI') {
            // ② ASN 上架：按 docId/docLineId 精确定位本次入库的批次
            $fromLotInventories = getFromLocationAndProductLotAttrs(..., $lotData['doc_id'], $lotData['doc_line_id']);
        } else {
            // ③ 其他：按品质取该库位该 SKU 的全部批次
            $hasQty = ($lotData['user_action_type'] === 'SingleInventoryTransfer') ? 'qty_only' : true;
            $fromLotInventories = getFromLocationAndProductLotAttrs(..., 0, 0, $hasQty, ['conditionId' => ...]);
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

**批次列表的排序**（[LotInventoryV2Repository.php:441](../../wms.shipsage.com/src/Gaatu/CoreBundle/Repository/LotInventoryV2Repository.php#L441)）：

```php
return $qb->orderBy('lot.receiveDate', 'ASC')->getQuery()->getResult();
```

> ⚠️⚠️ **移库/上架的批次消耗顺序永远是 FIFO（按收货日期升序），与商品是否配置了 FEFO 无关。**
>
> 对比：出库拣货走 `getFromProductAndWarehouseAndTypeByLot()`，会判断 `isFefoProduct()` 并按 `lot.lotAttr09`（有效期）排序。
>
> **结果**：FEFO 商品在库内移库时，被搬走的是「最早收货」的批次，而不是「最早过期」的批次。如果收货日期与有效期不同序（常见于同一 SKU 不同供应商/不同生产批），移库会打乱 FEFO 的库位布局。
>
> 这可能正是 `InventoryLogController:520-534` 里那条「同库位同 SKU 有多个有效期就禁止移库并要求联系主管」的硬拦截的真正原因 —— **用前置拦截规避后端排序缺陷**。

**可用量过滤的三档**（L399-405）：

| `$hasQty` | 过滤条件 | 用于 |
|---|---|---|
| `true`（默认） | `qty - qtyAllocated > 0` | 一般移库（**跳过已被占用的批次**） |
| `false` | `qty - qtyAllocated <= 0` | 反向查询 |
| `'qty_only'` | `qty > 0` | SingleInventoryTransfer（容器转移，**忽略占用**） |

### 7.2 数量不足时静默截断 ⚠️

```php
$remainQty = $quantityChanged;
foreach ($fromLotInventories as $fromLotInventory) {
    if ($remainQty <= 0) break;
    ...
}
return $lotReturnData;      // ← $remainQty 若 > 0，直接返回，不抛错
```

**如果源库位的批次可用量总和 < `$quantityChanged`，循环结束后 `$remainQty > 0` 被丢弃。**

此时：
- `inventory` 层已经扣了完整的 `$quantity`（段②，且已 persist + flush）
- `lot_inventory_v2` 层只扣了批次实际有的部分

**→ 两层永久不一致，无任何告警。**

触发条件：`qty - qtyAllocated > 0` 的过滤会跳过已被占用的批次。所以只要源库位有部分库存被别的订单占着，就可能出现「inventory 有 10 件可搬，但未被占用的批次只有 6 件」的情况。

### 7.3 `updateLotQty()` 的负数处理 —— 与 inventory 层不一致 ⚠️

[L921-934](../../wms.shipsage.com/src/Gaatu/CoreBundle/Util/Lot/LotV2Manager.php#L921)：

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
| carton / pallet 级 | **静默允许负数** |

对比 `inventory` 层（transfer L1830）：**一律静默归零**。

**层间矛盾的后果**：

```
一次超转（要转 10，源实际 6）：
  段② inventory：  qty → 0，$quantity 被改为 6，persist + flush   ← 已落库
  段⑧ lot 层：     若某批次算出 newQty < 0 且是 SKU 级 → 抛异常
  ↓
  异常向上抛。若调用方没有事务包裹 → inventory 已改、lot 未改，永久不一致
```

同理，`qty_allocated` 校验（L939-953）也会抛 `Invalid quantity for location ...`。

### 7.4 事务覆盖情况（实测）

`transfer()` **本身没有 `beginTransaction`/`commit`**，内部有 5+ 次 `flush()`（L1911、以及 `createInventoryLog`、`updateLotQty`、`updateOrCreateWarehouseInventory`、`createLotTransactionLog` 各自的 flush）。

实测各调用方的事务覆盖：

| 调用方 | `beginTransaction` 出现次数 | 评估 |
|---|---|---|
| `ToolBundle/Controller/InventoryLogController` | 11 | ✅ 移库路径有覆盖 |
| `ReceivingBundle/Controller/HeadwayController` | 14 | ✅ ASN 路径有覆盖 |
| `ShippingBundle/Controller/PickController` | 6（含 rollBack） | ✅ 拣货路径有覆盖 |
| `ReceivingBundle/Controller/QATasksController` | 6 | ✅ |
| `ShippingBundle/Controller/PickV2Controller` | 3 | ✅ |
| `ReceivingBundle/Controller/GoBackController` | 2 | ⚠️ 有 2 处 transfer 调用（L726/742），需核对是否都在事务内 |
| `ReceivingBundle/Controller/AsnController` | 2 | ⚠️ 同上 |
| `ReceivingBundle/Util/Asn/AsnManager` | **0** | ⚠️ 依赖上层 |
| `ShippingBundle/Util/Pick/PickManager` | **0** | ⚠️ 依赖 `PickController` |
| `CoreBundle/Util/Inventory/InventoryManager` | 2 | ⚠️ 大部分方法裸跑 |

**结论：事务边界靠约定，不靠代码结构保证。** Manager 层普遍不开事务，全靠 Controller 记得包。任何新增的调用点（尤其 Command / API）都可能漏掉。

---

## 8. 两个隐藏副作用

这两个副作用藏在 `createInventoryLog()` 里（L718-735），但**每次 transfer 都会经过它两次**（MOVE FROM + MOVE TO），极易被忽略。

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
豁免库位：`assembly` / `container`。

但注意 `transfer()` 调 `createInventoryLog` 时传的是 **`$createCycleCount = false`**（L1948、L1963、L1972 第 7 个参数都是 `false`）：

```php
$fromInventoryLog = $this->createInventoryLog($fromInventory, $user, InventoryLog::TYPE_MOVE_FROM, -1 * $quantity, $comments,
        false,   // $flush
        false,   // $createCycleCount   ← 关闭
        $shipment, NULL, 1, $qtyPending, $isUpdateWarehouseInventory);
```

**所以 transfer 路径不会触发副作用 A 的盘点部分。** 盘点是由 `InventoryManager::pick()` L355-357 单独显式调用 `freeze()` 实现的：

```php
if ($inventory->getQuantity() <= 0) {
    $this->freeze($inventory, $this->getWarehouseCycleCountTriggers($warehouse->getId()));  // something fishy, better count
}
```

**结论：拣货拣空会触发盘点；库内移库搬空不会。** 这是刻意的 —— 移库是计划性动作，搬空是预期结果。

### 副作用 B：级联把订单打回 SYNCED ★★

**这个副作用不受 `$createCycleCount` 控制，无条件执行。**

`getCreatedPicksWithInventory($inventory)` 查出所有「状态为 CREATED 且有 pick 指向该 inventory」的 shipment，全部改回 `SYNCED`。

`SYNCED` 是 Shipment 状态机的起点（见全景分析 §4.2），意味着这些订单会被重新跑一次 `createPicks()` —— **重新分配库存、重新算拣货策略**。

**影响范围**：任何一次把某库位搬空的操作（移库、拣货、调整、报废），只要该库位不在容器里，就会把**所有依赖该库位的其他订单打回重排**。

**这解释了两个现场现象**：
1. 拣货员报 Missing 后，其他订单的拣货任务会「消失又重现」（被打回 SYNCED 再重建 pick，可能落到别的库位）
2. 库内移库高峰期，`shipment` 表状态跳变频繁，拣货队列不稳定

> 💡 **给 PM 的启示**：如果业务反馈「拣货单老是变」、「刚生成的拣货任务又没了」，先查同期是否有大量移库/调整操作把库位搬空。这不是 bug，是设计如此，但对现场体验影响很大 —— 值得考虑加「重排通知」或「批量移库时段禁止重排」。

---

## 9. 数量口径陷阱：product_qty_after 有两个值

`createInventoryLog()` 算了**两次** `productQuantityAfter`，用**两套 location type 口径**，一个存库、一个发 webhook：

### 口径 1：存进 `inventory_log.product_qty_after`（L757）

```php
$productQuantityAfter = $this->getInventoryRepository()
    ->getWarehouseProductQuantity($product, $warehouse, $condition, [], $traceId, $muId) ?: 0;
//                                                                   ↑ 第4个参数（location types）传空数组 = 不限库位类型
```

**包含全部 13 种库位类型**：picking / storage / receiving / mobile / assembly / packing / container / working / testing / scrap / exchange / sample / bigpo

### 口径 2：发给外部系统的 webhook（L800-810）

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

**只含 7 种库位类型**，排除了：`receiving` / `testing` / `scrap` / `exchange` / `sample` / **`bigpo`**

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
> - 用 `inventory_log.product_qty_after` 追溯历史库存 → 得到的是「含待检/报废/大 PO 的全口径」
> - 外部系统（ERP / 电商平台）收到的 webhook 库存 → 是「可售/可作业口径」
>
> **两者天然不等**，差额 = receiving + testing + scrap + exchange + sample + bigpo 位的库存。
>
> **`bigpo` 被排除在 webhook 之外这一点特别值得确认** —— 大 PO 专区的货是真实可发的库存（`PickManager.php:2237` 明确会从 bigpo 位拣货），但不推给外部系统。这可能是刻意的（大 PO 已锁定给特定客户，不参与通用可售），也可能是加 `bigpo` 类型时漏了更新这个数组。**建议向研发确认。**

### 另一处：容器品质的特殊处理

两个口径后面都有同一段（L758-764 / L811-817）：

```php
if ($inventory->getCondition()->getIsContainer() == 1) {
    $productQuantityAfter = $quantityChanged > 0 ? 1 : 0;    // 容器类库存按「有/无」计，不按件
}
```

`condition.is_container = 1` 的品质（推测是 8 QUARANTINE / 9 STORED，即 Gaylord 大箱）**库存量只记 0 或 1**。

---

## 10. 一致性风险清单

按严重度排序。**⚠️ 标注的是我从代码读出的推断，未在运行环境验证，建议向研发确认后再行动。**

| # | 严重度 | 风险 | 位置 | 触发条件 | 后果 |
|---|---|---|---|---|---|
| 1 | 🔴 | **批次数量不足时静默截断** | `LotV2Manager.php:1943-1963` | 源库位部分批次已被占用，未占用批次总量 < 移动量 | `inventory` 扣满、`lot_inventory_v2` 少扣 → 两层永久不一致，无告警 |
| 2 | 🔴 | **层间负数处理不一致 + 事务不保证** | `transfer` L1830 vs `updateLotQty` L921-934 | 超转且 SKU 级 | inventory 已 flush、lot 层抛异常。无事务包裹时永久不一致 |
| 3 | 🔴 | **不经 mobile 位的直接移库会释放分配量** | `transfer` L1835 + `transferToLocation` L771-773 | `BulkTransferCommand`、`GoBackController:742` 等直接 picking→picking | `inventory_allocation` 记录仍在但两层 `qty_allocated` 已减 → 可用量虚高，同批货可能二次分配 |
| 4 | 🟠 | **未挂 Area 的库位会 Fatal Error** | `transfer` L1963、L1985 | `location.area_id` 为 NULL 且走到补丁块 | `->getArea()->getName()` on null |
| 5 | 🟠 | **补丁块依赖 Area 名称字面量** | `transfer` L1976-1979 | 运维把区域命名成 `Picking` / `picking ` 等 | 静默失效，`qty_hold` / `qty_allocated` 不释放 → 仓库级可用量偏低 |
| 6 | 🟠 | **移库/上架批次消耗恒为 FIFO，无视 FEFO** | `LotInventoryV2Repository.php:441` | FEFO 商品移库 | 搬走的是最早收货批次而非最早过期批次，打乱 FEFO 布局。现由「多有效期禁止移库」前置拦截缓解 |
| 7 | 🟠 | **`warehouse_inventory` 匹配键在 muId 为空时不约束该列** | `updateOrCreateWarehouseInventory` L3456-3462 | SKU 级（`muId` 被置 `''`） | `findOneBy` 不带 `muId` 键 → 可能匹配到任意 muId 的行，错误合并 |
| 8 | 🟠 | **VDP 流程产生两次 RECEIPTS** | `putAway` L400（subtype 17）+ `transfer` L1955（subtype 9） | 中国仓 ASN → 待检 → 质检上架 | 按 `type=RECEIPTS` 聚合入库量会重复计算 |
| 9 | 🟠 | **DB 与 Webhook 库存口径不同**（差 6 种库位类型，含 bigpo） | `createInventoryLog` L757 vs L800-810 | 总是 | 内外对账天然不等 |
| 10 | 🟡 | **加锁顺序不一致，有死锁面** | `pick` L244 / `updateOrCreateWarehouseInventory` L3471 / `updateLotQty` L903, L977 | 并发拣货 + 并发移库 | 拣货路径先锁 `inventory`；移库路径不锁 `inventory` 直接锁 `warehouse_inventory` → 交叉等待 |
| 11 | 🟡 | **carton/pallet 级 `qty_allocated` 永不更新** | `updateLotQty` L958, L997 | 按箱/按托管理的库存 | 整箱整托库存没有分配量概念，靠别处（`inventory_allocation`）追踪 |
| 12 | 🟡 | **carton/pallet 匹配 toInventory 时不含 condition** | `transfer` L1885 | 同位同 SKU 同箱号不同品质 | 理论上会合并不同品质到一行 |
| 13 | 🟡 | **`displayCode` 无条件从 from 继承** | `transfer` L1907 | 虚拟 SKU，to 已存在且 displayCode 不同 | 静默改写目标行的 displayCode |
| 14 | 🟡 | **`fromInventory = null` 可凭空造库存，无 MOVE FROM 流水** | `InventoryLogController:1035` | 「库位分配」功能 | 库存增加无来源可溯 |
| 15 | 🟡 | **`handling_unit_name` 大小写双轨** | 常量 `'SKU'`（8 处）vs 字面量 `'sku'`（60 处） | 若有人用常量做控制流比较 | PHP `==` 大小写敏感 → 静默走错分支。**当前 8 处常量用法都只用于拼接日志字符串，无实际 bug**，但是定时炸弹 |
| 16 | 🟡 | **`inventoryMonitor()` 被注释掉** | `LotV2Manager.php:1030` | — | 批次库存自检机制未启用 |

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
    CIL->>CIL: 副作用B：把依赖该 inv 的<br/>CREATED shipment 打回 SYNCED ⚠️
    CIL->>CIL: 算 product_qty_after（全库位口径）
    CIL->>CIL: 【写 inventory_log】
    Note over CIL: qtyPending = 0 ?: quantityChanged<br/>= -qty
    CIL->>UOW: updateOrCreateWarehouseInventory(fromInv, -qty, {qty_pending:-qty})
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
    UOW->>UOW: 【写 warehouse_inventory】<br/>（新建一行：带车条码的分组）
    end

    rect rgb(248,255,240)
    Note over TR,ULQ: ③ 批次层
    TR->>LM: updateLot(inventoryLog, lotData)
    Note over LM: lot_inventory_id 已指定<br/>→ 直接用该批次，不做 FIFO 查询
    LM->>TTL: transferToLocation(fromLotInv, toInv, ..., qty, lotType='')
    Note over TTL: qtyAllocated = qty（非上架类）<br/>isUpdateLotWarehouseInventory = true（traceId 非空）<br/>moveToPickingArea = false（目标是 container 位）
    TTL->>ULQ: updateLotQty(fromLotInv, -qty, -qty, true)
    Note over ULQ: find(id, PESSIMISTIC_WRITE) 🔒<br/>newQty<0 且 sku 级 → 抛异常 ⚠️
    ULQ->>ULQ: 【写 lot_inventory_v2】(from)<br/>【写 lot_warehouse_inventory】(from) 🔒
    TTL->>ULQ: updateLotQty(toLotInv, +qty, +0, true)
    Note over ULQ: container 位是 specialLocationType<br/>→ newPendingQty 强制 0
    ULQ->>ULQ: 【写 lot_inventory_v2】(to)<br/>【写 lot_warehouse_inventory】(to)
    LM->>LM: createLotTransactionLog × 2<br/>【写 lot_transaction_log】
    end

    TR-->>IM: return toInventory
    IM->>IM: if inv.qty<=0 → freeze() 触发 PCC 盘点
    IM->>IM: updateUnconfirmedStatus(inv) → FROZEN
    IM->>IM: location.availableVolume += product.volume × qty
    IM-->>PM: (done)
    PM-->>PC: commit()
```

---

## 12. 给 PM 的实操结论

### 12.1 做需求时必须问的 5 个问题

任何涉及库存移动的需求，都要先明确这 5 点，否则一定会返工：

1. **走不走 mobile 位？** → 决定 `isTransferBetweenLocation`，进而决定**订单占用是否保留**。「搬货但订单不受影响」必须经 mobile 位或显式传 `user_action`。
2. **目标有没有容器号（traceId）？** → 决定 `warehouse_inventory` / `lot_warehouse_inventory` 是否更新，进而决定**仓库级可用量是否变化**。
3. **源/目标库位的 `type` 和 `Area.name` 分别是什么？** → 至少 6 处分支依赖它（testing 特例、specialLocationType、moveToPickingArea、补丁块）。
4. **`handling_unit` 是 SKU 还是 carton/pallet？** → carton/pallet 级的 `qty_allocated` 永不更新，负数不报错。
5. **商品是不是 FEFO？** → 是的话移库会走 FIFO 消耗批次，与预期不符，需要额外设计。

### 12.2 库存报表口径速查

| 想统计 | 用什么 | 不要用 |
|---|---|---|
| 某时点某 SKU 在某仓总库存 | `inventory_log.product_qty_after`（全库位口径） | webhook 推送值（少 6 种库位） |
| 可售/可作业库存 | webhook 口径，或自己按 `location.type ∈ {storage,picking,mobile,assembly,packing,container,working}` 聚合 | `product_qty_after` |
| 入库量 | `inventory_log` 按 `type=RECEIPTS` **且区分 subtype**（17 TESTING 与 9 TRANSIT 是同一批货的两个阶段） | 只按 `type=RECEIPTS` 聚合 |
| 出库量 | `type=SHIPMENTS`（subtype 1 普通 / 7 重发 / 2-5 各类 WOP） | `shipment.status` |
| 移库量 | `type IN (MOVE FROM, MOVE TO)`，**注意一次移库产生 2 条** | 只数 1 条 |
| 批次级追溯 | `lot_transaction_log`（含 from/to 的位、批次、托号、箱号全信息） | `inventory_log`（无批次维度） |
| 分配量 | `inventory_allocation` 表（有 doc_id / doc_line_id / allocation_type_id） | 各库存表的 `qty_allocated`（有多套不一致规则） |

### 12.3 现场问题的排查路径

| 现象 | 先查什么 |
|---|---|
| 「拣货任务刚生成又没了」 | 同期是否有移库/调整把库位搬空 → 触发副作用 B 把订单打回 SYNCED（§8） |
| 「系统说有货但拣不到」 | ① `inventory` vs `lot_inventory_v2` 数量是否一致（§10 风险 1、2）；② `qty_allocated` 是否虚高（风险 3） |
| 「仓库级可用量和库位加总不等」 | 该动作的 `isUpdateWarehouseInventory` 是否为 false（§3.4 对照表第 4/5/9 行） |
| 「移库后 FEFO 顺序乱了」 | 移库走 FIFO 消耗批次（§7.1） |
| 「上架后 `qty_hold` 没释放」 | 目标库位的 `Area.name` 是否恰好等于 `picking`/`working`/`storage`/`packing`（§4 段⑦、风险 5） |
| 「入库量对不上 ERP」 | 是否把 subtype 17 和 9 都算进去了（风险 8） |
| 「某库位报 Fatal Error」 | 该库位是否未挂 Area（风险 4） |

### 12.4 如果要提技术债治理需求，优先级建议

| 优先级 | 事项 | 理由 |
|---|---|---|
| P0 | **批次数量不足时抛错而非静默截断**（风险 1） | 这是**静默数据损坏**，比崩溃更糟。目前无任何监控能发现 |
| P0 | **给 `transfer()` 加内建事务或强制要求调用方传事务上下文**（风险 2） | 层间不一致的根因。Manager 层裸跑是结构性问题 |
| P1 | **统一 `qty_allocated` 迁移规则**（风险 3、11） | 4 张表 + 3 处补丁 + 2 个 hack（TBW / SingleInventoryTransfer），已经没人能完整推理。建议抽成单一策略对象 |
| P1 | **`Area.name` 改为枚举 + `Location.area` 改为非空**（风险 4、5） | 消除自由文本依赖和 NPE。数据迁移量可控 |
| P2 | **统一 DB / Webhook 库存口径，或明确文档化差异**（风险 9） | 对账成本长期存在。至少先确认 `bigpo` 被排除是有意还是漏的 |
| P2 | **移库/上架批次选取支持 FEFO**（风险 6） | 现在靠「多有效期禁止移库」硬拦截，是用限制换正确性，影响现场效率 |
| P3 | **启用 `inventoryMonitor()` 或建独立对账任务**（风险 16） | 让不一致可被发现，而不是等业务投诉 |

### 12.5 一句话总结

> `transfer()` 是一个**由 `$lotData` 四个键 + 源/目标库位类型驱动的、无事务保证的、跨 6 张表的多分支状态机**。它同时承载 9 类完全不同的业务动作，用 3 个布尔开关和 2 个 hack（TBW、SingleInventoryTransfer）来区分。**它能跑，但没人能完整推理它** —— 这既是系统最核心的资产，也是最大的风险敞口。
