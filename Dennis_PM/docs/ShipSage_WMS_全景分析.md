# ShipSage WMS 全景分析（基于 wms.shipsage.com 代码库）

<!-- 核查结论 2026-11-30 -->
> ## 核查结论（2026-11-30）：部分过期
>
> 这份文档 2026-11-30 对代码（app.gaatu.com 11-24 版）和生产只读库抽查过关键事实。**先看这一块再用下面的正文**；正文没有逐句改，和这一块冲突时以这一块为准。完整的逐条依据在 `核查记录-20261130/07-系统文档-WMS-POD-审批合同.md`。
>
> 本地 WMS 代码停在 2026-10-21，只能对到那时；文档自称的基准提交是 07-01 的，写的时候就已经偏旧。
>
> **字典型内容基本可信**：实体常量、状态机、库存公式、盘点容差。**不要直接用于设计**：§3.3 上架推荐（含 §9.1 第 5 条）、§2.3 / §5.3 的盘点品质范围、§1.8 / §4.5.3 / §9.3 的仓库硬编码名单；全文的代码行号都已漂移，只认方法名。
>
> 已确认的错误：
>
> - "系统没有基于分类的上架策略、从不推荐空库位"不成立：现在有按 ABC 分类定库位等级的上架推荐，会推荐同等级空库位。旧的"找同款已在位"逻辑仍被部分功能调用，两套并存。
> - "盘点覆盖全新、开箱、二手"不成立：现在只盘全新品。
> - "7 个仓库纯规则引擎"现在是 9 个（多了 SG-IAH3、SG-SJC2）。
> - 补货多了"库位调优移库"类型；Prime 库位的隔离依据已被库位等级取代。
>
> 文档没覆盖的新增：分级上架推荐、库位调优移库、拣货路线图、Buy Shipping 专属拣货优先级、打包视频片段。

---


> 分析对象：`d:/code/wms.shipsage.com`（Symfony 3 / PHP，Doctrine ORM，MySQL）
> 分析时间：2026-08-17
> 说明：本文所有结论均来自代码实读，关键处标注了文件路径与行号，可直接跳转核对。文末列出「代码事实 vs 需业务确认」的清单。

---

## 目录

- [第 0 章 系统与代码结构](#第-0-章-系统与代码结构)
- [第 1 章 主数据与库位模型（含库位类型）](#第-1-章-主数据与库位模型含库位类型)
- [第 2 章 库存模型（四层库存 + 批次 + 分配 + 流水）](#第-2-章-库存模型四层库存--批次--分配--流水)
- [第 3 章 入库域](#第-3-章-入库域)
- [第 4 章 出库域](#第-4-章-出库域)
- [第 5 章 盘点域（6 种盘点）](#第-5-章-盘点域6-种盘点)
- [第 6 章 库内作业域](#第-6-章-库内作业域)
- [第 7 章 库存调整与审批](#第-7-章-库存调整与审批)
- [第 8 章 业务类型总表](#第-8-章-业务类型总表)
- [第 9 章 认知要点与坑](#第-9-章-认知要点与坑)

---

## 第 0 章 系统与代码结构

### 0.1 技术栈

| 项 | 内容 |
|---|---|
| 框架 | Symfony 3（注解路由，Twig 模板，Assetic 打包，无 webpack） |
| ORM | Doctrine 2，双 EntityManager：`default`（WMS 主库）+ `legacy`（旧 ERP 库） |
| DB | MySQL（AWS RDS），下划线命名策略 |
| 迁移 | `database/migrations/` 下的裸 SQL 文件（只有 37 个，说明大量表结构变更走了别的通道 —— 见第 9 章坑#1） |
| 测试 | PHPUnit + Behat（`features/` 下有 receiving/picking/cycle_count 等场景） |
| PII | 收件人姓名等字段 AES 加密存库，查询用 `AES_DECRYPT(UNHEX(field), :key)` |

### 0.2 Bundle 职责与业务域映射

```
src/Gaatu/
├── CoreBundle/          领域实体（~114 个）、库存核心引擎、批次引擎、主数据
├── ReceivingBundle/     入库域：ASN/Headway、上架、Go Back、QA
├── ShippingBundle/      出库域：拣货、打包、Final Scan、WOP 工单、VAS
├── ToolBundle/          盘点域 + 库内作业域：6 种盘点、移库、SKU Finder、库存调整
├── ReplenishmentBundle/ 补货域
├── ApiBundle/           OAuth2 REST API（/api/*），含机器人（AMR）接口
├── JobBundle/           后台任务
├── WebhookBundle/       出站 Webhook
├── ElasticBundle/       ES 集成
├── UserBundle/          认证/MFA/SSO、作业活动日志（Activity）
├── MigrationBundle/     一次性数据迁移命令
└── DocumentationBundle/ 站内帮助
```

**关键洞察：盘点不在 CoreBundle 而在 ToolBundle**。这意味着盘点在架构上被当作「工具/管理动作」，而不是与出入库并列的一等业务流。这也解释了为什么盘点有 6 套几乎平行、代码高度重复的实现（见第 5 章）。

### 0.3 菜单结构（= 产品功能地图）

来自 `app/Resources/views/base.html.twig:95-290`：

```
Dashboard
Shipments / Shipments(BETA)
Inbound 入库
├── Advanced Shipment Notice (ASN)   ← 主入库单
├── Go Backs                          ← 回库（加回/客退/供应商退货）
├── Containers                        ← 容器回库
└── QA Tasks                          ← 质检任务（中国仓）
Outbound 出库
├── Picking / Packing / Final Scan
├── Final Scan RFID v1 / v2
├── Pending
├── Wayfair Orders                    ← 渠道专用流
├── Carrier Pickup Logs
├── Work Order Plans (WOP)            ← 工单出库：FBA/B2B/调拨/组装
└── Bulk Shipments                    ← 大货/整柜出库
Inventory 库存
├── Capacity                          ← 库容看板（按库位类型统计）
├── Products / Packing Material
├── Carton Inventory / Pallet Inventory  ← 按箱/按托库存
├── Physical Count                    ← 全盘（PI）
├── Cycle Counts 循环盘点
│   ├── Product Cycle Counts (PCC)    ← 按 SKU 触发
│   ├── Request Cycle Counts (RCC)    ← 人工申请
│   ├── ASN Cycle Counts (HCC)        ← 收货后抽盘
│   ├── Prime Cycle Counts            ← SFP/Prime 专用
│   ├── Location Cycle Counts (LCC)   ← 按库位
│   └── Quarter Cycle Counts (QCC)    ← 季度盘
├── Request PCC (Bucket)
├── Replenishments                    ← 补货
├── Inventory Log                     ← 库存流水（审计核心）
├── Inventory Export / Clearance Inventory
├── FBA Shipping Plan / Warehouse Transfer
├── SKU Finder                        ← 找货
├── Inventory Transfer                ← 库内移库
├── Assembly Plans                    ← 组装
├── Value Added Service (VAS)         ← 增值服务
├── Nested Containers
└── Put Back                          ← 放回
Configuration 配置
├── Pick Assignments                  ← 拣货分区
├── Pick Strategies                   ← 拣货策略规则
├── Location Assignments / Locations / Virtual Locations / Areas
Reports / Labels / System / Documentation
```

---

## 第 1 章 主数据与库位模型（含库位类型）

### 1.1 库位坐标模型

`Location`（表 `location`，`CoreBundle/Entity/Location.php`）是五维坐标 + 仓库：

```
Aisle（巷道，1-800）→ Bay（货架列）→ Level（层）→ SubLevel（子层，1 字符）→ Position（位）
```

条码有三套并存（这是历史债务）：

| 字段 | 格式 | 示例 | 说明 |
|---|---|---|---|
| `barcode` | 纯数字定长拼接 | `001001001A001002` | 老条码，`Location.php:214-221` |
| `barcode_v2` | 带前缀字母 | `A001B001L001AP001W002` | 新条码，`Location.php:224-230` |
| `barcode_alias` | 别名 | — | 人工别名 |
| `getFormattedBarcode()` | 展示用 | `001-001-001A-001` | PA 仓另有 `0101A` 格式特例，`Location.php:236-263` |

> ⚠️ **PA 仓特例硬编码在实体里**：`if ($this->getWarehouse()->getCode() == 'PA' && $this->getPosition() == 1)` 时 Level 数字转字母 A-E。这是仓库定制逻辑下沉到领域实体的典型味道。

**物理属性**（单位 cm）：`width` / `depth` / `height` / `top_height` / `available_volume`（cm³）。
- `top_height` 是**离地高度**，补货策略靠它区分「高位/低位」（第 6.2 节）。
- `available_volume` 在拣货扣减时会被回加（`InventoryManager.php:358-361`）。

**状态标志**：
- `exist` — 库位是否物理存在
- `occupied` — 是否有货（`2021_05_07` 迁移里用 `inventory.qty > 0 AND status <> 'inactive'` 初始化）
- `is_prime` — **Prime 专用库位**（Amazon SFP 相关，见 1.4）

### 1.2 库位类型（`location.type`）—— 业务功能分类

`Location.php:26-39` 定义 13 种。这是**最重要的一组枚举**，几乎所有库存查询都带 `location.type = :type` 条件：

| 类型常量 | 值 | 业务含义 | 谁在用 |
|---|---|---|---|
| `TYPE_PICKING` | `picking` | **拣货位**（默认类型） | 拣货主查询、上架推荐、补货 |
| `TYPE_STORAGE` | `storage` | 存储位 | — |
| `TYPE_RECEIVING` | `receiving` | **收货暂存位** | ASN 收货落地（`HeadwayController:3186`校验 area 必须叫 `receiving`） |
| `TYPE_MOBILE` | `mobile` | **移动位/周转位** | 移库中转（第 6.1 节）、拣货车 |
| `TYPE_ASSEMBLY` | `assembly` | 组装位 | WOP/VAS 拣货后落地（`InventoryManager.php:263,292`） |
| `TYPE_PACKING` | `packing` | 打包位 | 包材（`PutAwayV2Manager.php:496` 包材移入 packing 区不受限制） |
| `TYPE_CONTAINER` | `container` | 容器位 | 拣货车/Tote 虚拟落位 |
| `TYPE_WORKING` | `working` | **作业位** | VAS/调拨作业中（`PickManager.php:2232` 有 linkObj 时用 working） |
| `TYPE_TESTING` | `testing` | 待检位（中国仓） | VDP 上架后待检（`InventoryLog` subtype 17 = TESTING） |
| `TYPE_SCRAP` | `scrap` | 报废位（中国仓） | QA 报废 |
| `TYPE_EXCHANGE` | `exchange` | 换货位（中国仓） | QA 换货 |
| `TYPE_SAMPLE` | `sample` | 样品位（中国仓） | — |
| `TYPE_BIGPO` | `bigpo` | **大 PO 专用位** | 大单独立存储区（`PickManager.php:2237`） |

**`Area`（表 `area`）** 是库位的分组，`Area.php:18-31` 有 14 种类型 —— 比 Location 多一个 `TYPE_REWORK`（返工），但 Location 侧没有对应常量。**Area 的类型不是自己存的字段，而是从它下面第一个 Location 的 type 反推**（`Area.php:108-115`）：

```php
public function getType() {
    $locations = $this->getLocations();
    if (sizeof($locations)>0) {
        return $this->getLocations()[0]->getType();   // 取第一个库位的类型
    }
}
```

> ⚠️ 这意味着**一个 Area 下混放不同 type 的库位时，Area 类型显示会不准**。是设计缺陷。

### 1.3 库位存储类型（`storage_type`）—— 物理容器形态分类

这是**与 `location.type` 正交的第二个维度**：type 说「这个位干什么用」，storage_type 说「这个位是什么形态」。

表 `storage_type`（`2021_05_07_create_storage_type_table_and_add_storage_type_id_to_location_table.sql`）：

| ID | 名称 | `show_in_capacity_counts` | 说明 |
|---|---|---|---|
| 1 | Bin | 1 | 料箱位 |
| 2 | **Pallet** | 1 | **托盘位** —— 拣货侧唯一被硬编码判断的类型 |
| 3 | Tires | 1 | 轮胎位（特殊品类） |
| 4 | Other | 0 | 其他（不进库容统计） |
| 5 | Obsolete | 0 | 废弃（不进库容统计） |
| 6 | Small Bin | ? | 后期追加，迁移文件里没有，仅见于 `CapacityController.php:46` 注释 |
| 7 | Medium Bin | ? | 同上 |
| 8 | Large Bin | ? | 同上 |
| 9 | Shelf | ? | 同上 |

**导入时的名称标准化映射**（`ImportLocationStorageTypeDataCommand.php:162-186`）—— 这段代码直接揭示了历史数据脏在哪：

```
tire / tires                                    → Tires
pallet / pallets / pallet location              → Pallet
bin / bins / bin/handstack / bins/handstack
  / shelf/bin                                   → Bin
dead / don't exist / don't exist(花体撇号)
  / remove / remove/delete / obsolete
  / southaven                                   → Obsolete
no category                                     → null（清空）
其他一切                                          → Other
```

**storage_type 唯一的强业务逻辑：整托拣货判定**（`PickV2Manager.php:1755-1760`）：

```php
$locationTypeId = $each['location_storage_type_id']; // 2: 托盘位
$isPalletPick = $inventory->getQuantity() == $totalQtyNeedPick   // 该库位库存被本次全部拣走
             && $lotInvQtyAllocated == 0                          // 且没有被别的单占用
             && $locationTypeId == 2                              // 且是托盘位
             ? 1 : 0;
```

判定为 `is_pallet_pick` 的拣货任务会被单独分组（`palletPicks` vs `partialPicks`），整托优先排序。**这是本系统里唯一真正意义上的「按库位形态差异化拣货」逻辑。**

### 1.4 Prime 库位（`location.is_prime`）

Amazon SFP（Seller Fulfilled Prime）专用隔离。规则在上架推荐里（`InventoryRepository.php:1126-1192`）：

- `product.is_prime = true` 的商品：**可以**上到 prime 位，且 `ORDER BY location.isPrime DESC` —— **优先 prime 位**
- `product.is_prime = false` 的商品：查询硬加 `location.isPrime = FALSE` —— **禁止**进 prime 位

即：**Prime 位单向隔离**（Prime 货可溢出到普通位，普通货不能进 Prime 位）。

### 1.5 虚拟库位（`LocationVirtual`）

表 `location_virtual`，主键是 `physical_barcode`（指向真实 Location 的 barcode）。作用：给物理库位挂一个**独立编号体系**，用于**拣货路径排序**。

证据在拣货取下一个任务时（`PickGroupRepository.php:82,94`）：

```php
->leftJoin('LocationVirtual', 'lv', 'WITH', 'location.barcode = lv.physicalBarcode')
...
->orderBy("lv.barcode", "ASC")   // ← 按虚拟条码排序，而不是物理坐标
```

**这就是拣货行走路径的实现方式**：运维通过维护 `location_virtual.barcode` 的字典序来定义拣货员的行走顺序（S 型/Z 型/单向），不用改物理库位编码。菜单里叫「Location Assignments」（`virtual_locations` 路由）。

> ⚠️ 这是 `LEFT JOIN`，没配虚拟库位的库位 `lv.barcode` 为 NULL，MySQL 升序时 NULL 最前 —— **未配置虚拟条码的库位会被排到最先拣**。

### 1.6 容器体系（`Container` 继承树）

`CoreBundle/Entity/Container/`，单表继承，`Container.php:26-32`：

| 类型 | 用途 |
|---|---|
| `Bin` | 料箱（Bin 拣货策略的载体） |
| `Cart` | 拣货车 |
| `Shelf` | 货架（Prepack 用 shelfTraceId） |
| `Tote` | 周转箱 |
| `ToteCart` | 周转箱车（多 Tote 的车） |
| `NestedContainer` | 嵌套容器（可套多层，`Inventory.container` 指向它） |
| `Unknown` | — |

**ToteCartSize 智能匹配**（`ToteCartSizeRepository.php:9-29`）：按 Shipment 三边尺寸降序，找到「三边都能装下」且 Tote 格数最多的车型：

```php
$dims = [length, width, height]; rsort($dims);
WHERE t.length >= $dims[0] AND t.width >= $dims[1] AND t.height >= $dims[2]
  AND t.cartType = :cartType
ORDER BY t.noOfTotes DESC LIMIT 1
```

车型二分：`CART_TYPE_HAND_CART`（手推车）/ `CART_TYPE_MACHINE_CART`（机械车）—— 由 `low_pick_assignment` 标志决定（`PickManager.php:2652`）。

**其他物理载具编号**：`Pallet` / `PalletNumber` / `Carton` / `CartonNumber` / `GaylordBarcode`（大纸箱）/ `StowTagBarcode` / `SerialNumber` / `ToteBarcode` / `RfidLabel`，每个都有对应的 `*Range` 表做号段管理。

### 1.7 操作单位（`HandlingUnit`）—— 影响库存粒度

`HandlingUnit.php:18-24`：

| ID | 值 | 含义 |
|---|---|---|
| 1 | `SKU` | 按件管理（最常见，代码里大量 `findOneById(1)` 硬编码） |
| 2 | `CARTON` | 按箱管理 |
| 3 | `PALLET` | 按托管理 |

`Inventory` / `Lot` / `WarehouseInventory` / `LotInventoryV2` 都带 `handling_unit_id`。按箱/按托时，`Inventory.trace_id`（箱号）和 `mu_id`（托号）参与库存唯一性判定 —— 见 `InventoryRepository.php:1886-1892`：

```php
if ($hUnit == 'carton') {  匹配 inventory.traceId  }
else                      {  匹配 inventory.muId   }
```

### 1.8 仓库（`Warehouse`）

字段很薄：`code` / `erp_id` / 地址 / `time_zone_name` / `b2la`（布尔）/ `printnode_api_key` / `inventory_days`（盘点周期天数）。

代码里的仓库常量只有 5 个（`Warehouse.php:18-22`）：`CA` Milpitas / `MS` Southaven / `SZ` 深圳 / `NB` 宁波 / `PA` Pennsylvania。

> ⚠️ **仓库差异化逻辑大量以硬编码 ID 散落在业务代码里**，这是本系统最大的可维护性问题。已发现的：
> - `PickManager.php:2551` — `if(in_array($warehouse->getId(), [12, 13, 16, 43, 46, 47, 51]))` 走独立的策略保存分支（注释：ABE1, SMF1, MDW1, ONT5, SMF2, CHS1, CHS2）
> - `PutAwayV2Manager.php:474` — `if ($warehouse->getId() == '2') return false;`（Southaven 无库位限制）
> - `InventoryManager.php:137-139` — 仓库 3/4/5（中国仓）不做 freeze
> - `GoBackController.php:295` — 仓库 4/5 走不同 Go Back 分支
> - `Location::TYPE_*` 里 5 个类型注释为 "China warehouse"

---

## 第 2 章 库存模型（四层库存 + 批次 + 分配 + 流水）

这是**理解整个系统的钥匙**。系统同时维护 4 张库存表 + 1 张分配表 + 1 张流水表，任何库存动作都要同步多张。

### 2.1 四层库存表

```mermaid
graph TD
    A["warehouse_inventory<br/>仓库级汇总<br/>(warehouse × product × condition × handlingUnit × muId × traceId)"]
    B["lot_warehouse_inventory<br/>仓库级批次汇总<br/>(warehouse × lot × product × condition ...)"]
    C["inventory<br/>库位级库存<br/>(location × product × condition × container)"]
    D["lot_inventory_v2<br/>库位级批次库存<br/>(location × lot × product × condition)"]

    A -.按批次拆分.-> B
    A -.按库位拆分.-> C
    C -.按批次拆分.-> D
    B -.按库位拆分.-> D
```

**四张表都有同一组数量字段**（这是核心不变式）：

| 字段 | 含义 |
|---|---|
| `qty` | 在库总量 |
| `qty_allocated` | 已分配（被订单/WOP/VAS 占用，未拣走） |
| `qty_hold` | 保留量 |
| `qty_frozen` | 冻结量（盘点中） |
| `qty_pending` | 待入量（仅 `inventory` 表有，`Inventory.php:83`） |

**可用量公式**（`LotInventoryV2Repository.php:106-113`）：

```sql
-- 默认（不减冻结）
qty - qty_allocated - qty_hold > 0
-- 普通订单拣货（subtractFrozen=true，减冻结）
qty - qty_allocated - qty_hold - qty_frozen > 0
```

> ⚠️ **关键差异**：`PickManager::createPicks()` 里，普通订单传 `subtractFrozen=true`（`PickManager.php:2263`），而 **WOP/VAS/调拨波次不传**（`PickManager.php:2242`）。即 **WOP 出库会占用盘点冻结中的库存**，普通订单不会。这是刻意的业务口径（WOP 是计划性大单，不能被盘点卡住），但会造成盘点期间 WOP 与盘点争抢同一批货。

### 2.2 库存状态与类型

`Inventory.php:17-27`：

| `status` | 含义 |
|---|---|
| `active` | 正常 |
| `inactive` | 空位（qty=0 但保留 product-location 绑定，用于「二次推荐上架」，见 3.2） |
| `frozen` | 冻结（盘点中） |
| `reserved` | 保留 |

| `type` | 含义 |
|---|---|
| `picking` / `storage` / `receiving` / `mobile` / `reserved` | 与 location.type 对应但**独立维护**，容易不一致 |

### 2.3 库存品质（`InventoryConditionType`）

`CoreBundle/Enum/InventoryConditionType.php:7-16`：

| ID | 值 | 含义 |
|---|---|---|
| 1 | `NEW` | 全新（**绝大多数逻辑默认 conditionId=1**） |
| 2 | `OPEN_BOX` | 开箱 |
| 3 | `USED` | 二手 |
| 4 | `CUSTOMIZED` | 定制 |
| 5 | `PARTS` | 配件 |
| 6 | `DAMAGED` | 损坏 |
| 7 | `DISPOSAL` | 待处置 |
| 8 | `QUARANTINE` | 隔离 |
| 9 | `STORED` | 存储 |
| 10 | `UNCLAIMED` | 无主 |

**盘点只覆盖 condition 1/2/3**（`ProductCycleCountManager.php:313`：`if (! in_array($condition->getId(), [1,2,3])) return null;`）——**4-10 品质的库存永远不会被自动盘点**。这是重要业务事实。

**移库只允许 condition=1**（`InventoryLogController.php:498`：`Can not transfer SKU with condition is not new.`）。

### 2.4 批次模型（Lot V2）

`LotV2`（表 `lot`）是**批次主档**，字段极其宽：

**固定字段**：`company_id` / `product_id` / `mu_id`(托号) / `trace_id`(箱号) / `display_code` / `handling_unit_id` / `aged_date` / **`receive_date`** / `action_type_id` / `doc_id` / `doc_line_id` / `fifo` / `packing_standard_detail_id` / `po_number` / `vendor_id` / 尺寸 / `condition_id`

**动态字段**：`lot_attr_01` ~ `lot_attr_30`（30 个通用属性槽）

已知的槽位语义（散落在代码注释里）：

| 槽位 | 语义 | 出处 |
|---|---|---|
| `lot_attr_01` | customer_name | `InventoryManager.php:496` |
| `lot_attr_03` | **ASIN** | `PickManager.php:2410` |
| `lot_attr_04` | **FNSKU** | `PickManager.php:2411` |
| `lot_attr_07` | case_packed_qty (qty_in_box) | `PickManager.php:2412` |
| `lot_attr_09` | **有效期（Expiration Date）** | `LotInventoryV2Repository.php:124-126` |

**批次分类（`LotCategory`）**驱动出库顺序，已确认的 ID：

| ID | 含义 | 证据 |
|---|---|---|
| 3 | FIFO | `LotV2Manager.php:1303-1305`（`in_array($category->getId(), [3,4])` 注释 "if no FIFO/FEFO then allow"） |
| 4 | **FEFO** | `LotV2Manager.php:2317`（`'category' => 4, // FEFO`） |

**`LotCategoryDetail.critical`** 是关键标志位：标记为 `critical=1` 的 lot 属性，在**跨库位移动时必须一致**，否则禁止合库。这是「批次隔离」的实现（`LotV2Manager.php:1254-1287` `compareAttrs()`）。

**`LotActionType`** 标识批次来源，已知：

| 值/ID | 含义 |
|---|---|
| `HWI` | Headway 入库（`PutAwayV2Manager.php:307`） |
| `VDP` | 中国仓待检入库（`InventoryManager.php:411`） |
| `GB` | Go Back 回库（`InventoryManager.php:418`） |
| ID=7 | RETURN 退货（`LotInventoryV2Repository.php:120`） |

### 2.5 库存分配（`InventoryAllocation`）

表 `inventory_allocation`，记录「谁占了哪一批货多少」：

`company_id` / `warehouse_id` / **`allocation_type_id`** / `doc_id` / `doc_line_id` / `product_id` / `mu_id` / `trace_id` / `pick_id` / `lot_inventory_id` / `inventory_id` / `lot_id` / `qty` / `qty_picked` / `wave_id`

`allocation_type_id`（`InventoryAllocation.php:18-22`）：

| ID | 类型 | 触发场景 |
|---|---|---|
| 1 | `TYPE_ORDER` | 普通订单 |
| 2 | `TYPE_WOP` | 工单出库（FBA/B2B/调拨/组装） |
| 3 | `TYPE_VAS` | 增值服务 |

分配/释放的 4 个入口（`InventoryManager.php`）：
- `allocateInventory()` L4061 — 分配（同步更新 lot_inventory + lot_warehouse_inventory + warehouse_inventory）
- `releaseInventory()` L4103
- `releaseAllocatedInventoryByShipment()` L4136
- `releaseAllocatedInventoryByPick()` L4161

### 2.6 库存流水（`InventoryLog`）—— 全部业务类型的权威清单

表 `inventory_log`，字段含 `type` + `subtype_id` + `qty_changed` + `product_qty_after` + `shipment_id` + `inventory_id` + `user_id` + comments。

`InventoryLog.php:16-70` 有一段极有价值的注释，把**新旧两套 action type 体系**都写清了：

#### 旧体系（2020-11-19 之前，仅历史数据）

```
PUT AWAY / REPLENISHMENT / REPLENISHMENT PICK / PICK
FBA WOP PICK / TRANSFER WOP PICK / ASB WOP PICK / DRAGON WOP PICK
WOP ASSEMBLY / WOP SHIPPED / WOP PUT AWAY
WAREHOUSE TRANSFER / CYCLE COUNT / PHYSICAL COUNT
TRANSFER FROM / TRANSFER TO / ADJUST INVENTORY / RECEIVE
EXCHANGE / SCRAP
```

#### 新体系（type + subtype_id 二维）

| `type` | 含义 | 可用 `subtype_id` |
|---|---|---|
| `ADJUSTMENTS` | 库存调整 | 1=NONE(手工调整) / 12=CYCLE COUNT / 13=PHYSICAL COUNT / 14=ADD BACK / 18=PACKING MATERIAL / 20=INCOMPLETE SHIPMENT PICK |
| `RECEIPTS` | 收货 | 8=TRANSFER(HW 收货) / 17=TESTING(VDP 上架到待检位) / 9=TRANSIT(QA 上架) |
| `SHIPMENTS` | 发货（含普通拣货 + Bulk 出库） | 1=NONE(普通) / 7=RESHIP / 2=WOP FBA / 3=WOP TRANSFER / 4=WOP DRAGONBOAT / 5=WOP ASSEMBLY |
| `CARTON/PALLET PICK` | 整箱/整托拣货 | 2=WOP FBA / 3=WOP TRANSFER / 4=WOP DRAGONBOAT / 5=WOP ASSEMBLY / 6=DISASSEMBLY(WOP 回库) / 19=VAS |
| `CARTON/PALLET SHIP` | 整箱/整托发货 | 同上 |
| `ASSEMBLY_PICK` / `ASSEMBLY` | 组装 | 21=DISASSEMBLY(拆解组件) |
| `MOVE FROM` / `MOVE TO` | 移库 | 1=NONE（注：QA 上架用 RECEIPTS/TRANSIT，不用 MOVE TO） |
| `RETURNS` | 退货 | 15=CUSTOMER RETURN / 16=VENDOR RETURN / 21=RETURN |
| `QA TEST` | 质检 | 10=SCRAP / 11=EXCHANGE |
| `DISPOSE` | 处置 | 22=DISPOSE |

**subtype_id 全表（1-22）反推**：

| ID | 名称 |
|---|---|
| 1 | NONE |
| 2 | WOP FBA |
| 3 | WOP TRANSFER |
| 4 | WOP DRAGONBOAT |
| 5 | WOP ASSEMBLY |
| 6 | DISASSEMBLY (WOP go back) |
| 7 | RESHIP |
| 8 | TRANSFER (HW receive) |
| 9 | TRANSIT (QA put away) |
| 10 | SCRAP |
| 11 | EXCHANGE |
| 12 | CYCLE COUNT |
| 13 | PHYSICAL COUNT |
| 14 | ADD BACK |
| 15 | CUSTOMER RETURN |
| 16 | VENDOR RETURN |
| 17 | TESTING |
| 18 | PACKING MATERIAL |
| 19 | VAS |
| 20 | INCOMPLETE SHIPMENT PICK |
| 21 | DISASSEMBLY (component) / RETURN |
| 22 | DISPOSE |

> ⚠️ **subtype 21 在注释里出现了两个含义**（`ASSEMBLY` 下写 "21- DISASSEMBLY (component)"，`RETURNS` 下 `InventoryManager.php:441` 写 `$subtypeId = 21; // RETURN`）。需要查 `inventory_log_subtype` 表实际数据确认。

**这张表就是「本系统有哪些库存业务类型」的唯一权威答案** —— 做数据分析/对账时以 `inventory_log.type + subtype_id` 为口径，不要用别的表。

---

## 第 3 章 入库域

### 3.1 入库单据体系（两代并存）

系统有**两套 ASN 模型同时在跑**，这是最容易混淆的地方：

| 代次 | 主表 | 实体 | 状态 |
|---|---|---|---|
| **V1** | `headway` | `ReceivingBundle/Entity/Headway.php` | 老模型，仍是主力（`HeadwayController` 有 4000+ 行） |
| **V2** | `app_wms_asn` | `ReceivingBundle/Entity/AppWmsAsn.php` | 新模型（`app_wms_*` 前缀 = 来自 ShipSage App 平台的表） |

**`Headway`（V1）关键字段**：

`asn_no` / `asn_type` / `asn_id`(业务号) / `closed` + `close_time` / `title` / `carrier` / `tracking_number` / `ship_container_size` / **一组时间戳**（`shipped_date` / `estimate_start_date` / `expected_date` / `scheduled_start_time` / `scheduled_finish_time` / `actual_start_time` / `actual_finish_time` / `arrival_date` / `putaway_start_date`）/ `warehouse_id` / `creator_user_id` / `received_by` / **`headway_type_id`** / `handling_unit_id` / `company_id`

**`HeadwayType`**：只有 `headway_type_id` + `headway_type_name` 两列，无常量定义。代码里唯一硬编码判断（`PutAwayV2Manager.php:390`）：

```php
if ($headway->getHeadwayType()->getId() == 2) {   // type 2 = Xdock 越库
    $result = $this->getHeadwayXdockPutAwayRepository()->getNext($putAwayRun);
} else {
    $result = $this->getHeadwayPutAwayRepository()->getNext($putAwayRun);
}
```

推断：**headway_type 1 = 普通入库，2 = Xdock 越库**（`2021_06_16_create_xdock_tables.sql:6` 加字段时默认值 1 也印证）。

**`AppWmsAsn`（V2）状态**：`status_id` 是整数，无常量。从 `AsnManager::refreshStatus()`（L64-96）反推：
- 明细 `status != 3` → ASN `status = 4`（进行中）
- 明细全部 `status = 3`（已关闭）→ 设置 `actual_finish_time`，触发抽盘

明细状态：`1` = 部分上架，`3` = 已关闭（`AsnManager.php:174-181`）。

**入库单据全表**（`ReceivingBundle/Entity/`，共 43 个）：

```
V1 主链:  Headway → HeadwayDetail → HeadwayPutAway → HeadwayPutAwayRun
         HeadwayCarton / HeadwayPallet / HeadwayManifest / HeadwayCustomerCode
         HeadwayDetailAttr / HeadwayDetailAdjust / HeadwayShipmentInfo
         HeadwayPreReceive（预收货）/ HeadwayLink（关联 WOP/VAS）
         HeadwayXdockDetail / HeadwayXdockDetailCarton / HeadwayXdockPutAway
V2 主链:  AppWmsAsn → AppWmsAsnDetail → AppWmsAsnAction
         AppWmsAsnCarton / AppWmsAsnPallet / AppWmsAsnManifest
         AppWmsAsnDetailAttr / AppWmsAsnStowTag / AppWmsAsnUnicargoPalletizing
老 ASN:   ASN / ASNManifest（更早一代，几乎废弃）
回库:     GoBackPutAway → GoBackPutAwayRun → GoBackPutAwayRunActivity
质检:     QATasks / QAResult / QAReason / QAScrap / QAExchange
         QAPutAway → QAPutAwayRun → QAPutAwayRunActivity
退货:     ReturnDetail / ReturnProductLog
工单回库:  WOPPutAway → WOPPutAwayRun
```

### 3.2 ASN 收货流程

```mermaid
flowchart TD
    A["ASN 创建<br/>（ERP/App 推送 或 WMS 手工建）"] --> B["预收货 Pre-Receive<br/>headway.receive_time + received_by<br/>HeadwayPreReceive"]
    B --> C{"已预收货?"}
    C -- 否 --> C1["拦截：Please pre-receive<br/>this headway before<br/>starting receiving"]
    C -- 是 --> D{"设了 handling_unit?"}
    D -- 否 --> D1["拦截：has not set<br/>handling unit"]
    D -- 是 --> E["扫收货库位<br/>asn_start_receiving"]
    E --> F{"库位 area.name == 'receiving'?"}
    F -- 否 --> F1["拦截：Please scan<br/>receiving location"]
    F -- 是 --> G["收货扫描 receiving_scan<br/>（按 SKU/箱/托，按 handling_unit）"]
    G --> H["库存落到 receiving 位<br/>InventoryLog: RECEIPTS/8-TRANSFER<br/>创建 Lot（action_type=HWI）"]
    H --> I["Verify 核对<br/>headway_verify<br/>（tracking# + 运费）"]
    I --> J["上架 Put Away<br/>见 3.3"]
    J --> K{"明细全部 status=3?"}
    K -- 否 --> K1["ASN status=4 进行中"]
    K -- 是 --> L["ASN 关闭<br/>actual_finish_time"]
    L --> M{"handling_unit == 1 (SKU)?"}
    M -- 是 --> N["随机抽 10% 明细<br/>触发 ASN 抽盘 HCC<br/>见 5.4"]
    M -- 否 --> O["结束"]
```

**关键代码**：
- 预收货校验：`HeadwayController.php:3168-3171`
- 收货库位必须属于名为 `receiving` 的 Area：`HeadwayController.php:3186-3189`
- 10% 抽盘：`AsnManager.php:88-94` + `selectRandomAsnDetails($asn, 0.1)` L99-112

```php
if ($asn->getHandlingUnit()->getId() == 1) {          // 只有按 SKU 管理的 ASN 才抽盘
    $selectedHeadwayDetails = $this->selectRandomAsnDetails($asn, 0.1);   // 10%
    foreach ($selectedHeadwayDetails as $d) { $this->triggerCycleCounts($d); }
}
```

- 抽盘还有 2 个前置开关（`AsnManager.php:118-126`）：
  1. `appClient->getWarehouseCycleCountTriggers($warehouseId)` 返回真（**仓库级开关，配置在外部 App 服务**）
  2. `warehouse.inventory_days !== null`

### 3.3 上架（Put Away）与上架策略 ★

这是**入库最核心的算法**。有两代实现：`PutAwayManager`（708 行）和 `PutAwayV2Manager`（643 行），V2 是重构版。

#### 3.3.1 上架任务的 6 种来源

`PutAwayManager` 里有 6 个 `create*PutAwayRun()`：

| 方法 | Run 实体 | 业务类型 |
|---|---|---|
| `createHeadwayPutAwayRun()` | `HeadwayPutAwayRun` | **ASN 上架** |
| `createAsnPutAwayRun()` | `HeadwayPutAwayRun` | ASN V2 上架 |
| `createGoBackPutAwayRun()` | `GoBackPutAwayRun` | **回库上架**（4 个子类型，见 3.4） |
| `createTransInventoryPutAwayRun()` | `TransInventoryPutAwayRun` | **移库上架** |
| `createQAPutAwayRun()` | `QAPutAwayRun` | **质检后上架** |
| `createReceiveInventoryPutAwayRun()` | — | 收货库存上架 |
| `createWOPPutAwayRun()` | `WOPPutAwayRun` | **工单回库上架** |
| `createContainerPutAwayRun()` | — | 容器上架 |

#### 3.3.2 上架库位推荐算法 ★★★

**核心思路：不是「找空位」，而是「找同款货已经在的位」**。这是本系统上架策略最反直觉、也最关键的设计。

```mermaid
flowchart TD
    A["需要上架 product P 到 warehouse W"] --> B["主推荐<br/>getRecommendedPutAwayLocation()"]
    B --> C["查 inventory 表：<br/>product=P AND warehouse=W<br/>AND status='active' AND qty>0<br/>AND location.type = picking/bigpo<br/>AND location.aisle < 800<br/>AND condition=1"]
    C --> D{"P.is_prime?"}
    D -- 是 --> E["不加 isPrime 过滤<br/>ORDER BY location.isPrime DESC,<br/>location.level ASC,<br/>inventory.qty DESC"]
    D -- 否 --> F["加 location.isPrime = FALSE<br/>ORDER BY location.level ASC,<br/>inventory.qty DESC"]
    E --> G["得到候选列表（多个）"]
    F --> G
    G --> H["逐个跑批次合法性校验<br/>lotV2Manager.allowTransferToLocation()"]
    H --> I{"有通过的?"}
    I -- 是 --> J["取第一个 → 推荐库位"]
    I -- 否 --> K["降级：二次推荐<br/>getSecondaryPutAwayLocation()"]
    K --> L["同样查询但 status='INACTIVE'<br/>（= 该 SKU 曾经放过、现已清空的位）<br/>ORDER BY location.level ASC,<br/>inventory.inactiveTime DESC"]
    L --> M{"找到?"}
    M -- 是 --> N["推荐该历史库位"]
    M -- 否 --> O["无推荐 → 人工扫任意合法库位"]
```

**排序规则解读**（`InventoryRepository.php:1167-1172, 1219-1222`）：

| 排序键 | 方向 | 业务意图 |
|---|---|---|
| `location.isPrime` | DESC | Prime 货优先进 Prime 位（仅 is_prime 商品） |
| `location.level` | ASC | **优先低层** —— 人工可及性优先，减少上高位 |
| `inventory.qty` | DESC | **优先库存多的位** —— 集中存放，减少货位碎片 |

二次推荐用 `inventory.inactiveTime DESC` —— **最近才空出来的位优先**（越近的位越可能还留着标签/货架布局记忆）。

**过滤条件解读**：

| 条件 | 意图 |
|---|---|
| `location.aisle < 800` | **800+ 巷道被保留为特殊区**（不参与常规上架） |
| `location.type = picking`（或 `bigpo`） | 只往拣货位上架，不往 storage/receiving 上 |
| `qty > 0` + `status = active` | 主推荐只找「已有同款货」的位 |
| `condition = 1` | 只推荐全新品质的位 |
| 有效期匹配（`lot_attr_09`） | 非虚拟 SKU 且传入了 lotAttr 时，**强制同有效期才推荐**（`InventoryRepository.php:1156-1165`） |

> ⚠️ **重要结论：本系统没有基于库位容积/重量/ABC 分类的上架策略。** 推荐纯粹基于「同 SKU 历史位置 + 层高 + 现存量」。容积（`available_volume`）只在拣货时回加，从不参与上架决策。库容（`getCapacityQty()`）只在**补货**里算（第 6.2 节）。

#### 3.3.3 上架库位禁止规则（Forbidden Location）

扫描库位后有两道校验：

**A. `checkForbiddenLocation()`（`PutAwayV2Manager.php:471-491`）—— 防串位**

```php
if ($warehouse->getId() == '2') return false;   // Southaven 豁免
// 同 aisle 同 bay，且 level 相差恰好 1（上下相邻层）已有同 SKU → 禁止
if ($location->getAisle() == $aisle && $location->getBay() == $bay) {
    if (abs($location->getLevel() - $level) == 1) return true;  // FORBIDDEN
}
```

**业务意图**：同一个 SKU 不能放在**上下紧邻的两层**，防止拣货时看错层拿错货。

**B. `IsForbiddenLocation()`（`PutAwayV2Manager.php:493-548`）—— 品质/包材规则**

已确认的豁免：包材（`packingMaterialCategoryId` 或 category ∈ {779, 780}）移入 `packing` 区不受限。

**C. 批次合法性 `allowTransferToLocation()`（`LotV2Manager.php`）**

```mermaid
flowchart TD
    A["检查 product 能否上到 location L"] --> B{"有 LotCategoryProduct 配置?"}
    B -- 无且是虚拟SKU --> Z1["允许"]
    B -- 有 --> C{"category ∈ {3-FIFO, 4-FEFO}?"}
    C -- 否 --> Z2["允许（不做批次隔离）"]
    C -- 是 --> D["取 LotCategoryDetail<br/>where critical=1 and deleted=0"]
    D --> E{"有 critical 属性?"}
    E -- 无 --> Z3["允许"]
    E -- 有 --> F{"有 docId + docLineId?"}
    F -- 无 --> Z4["允许"]
    F -- 有 --> G["按 docId/docLineId 取本次入库的 lotAttrs"]
    G --> H{"lotAttrs 为空?"}
    H -- 是 --> Z5["允许"]
    H -- 否 --> I["compareAttrs()<br/>比对目标库位现有批次的<br/>critical 属性是否全部一致"]
    I --> J{"一致?"}
    J -- 是 --> Z6["允许"]
    J -- 否 --> Z7["禁止（批次不可混放）"]
```

> ⚠️ 注意这个函数有 **5 个「默认允许」的短路出口**。任何配置缺失（没配 LotCategory、没配 critical 属性、没传 docId）都会**放行**。批次隔离是「配置驱动的可选约束」，不是默认约束。

#### 3.3.4 上架执行与库存变更

`PutAwayManager::putAway()` → `InventoryManager::putAway()`（L378-503）：

```
1. inventory.qty += quantity
2. inventory.company = product.company
3. inventory.display_code = (虚拟SKU ? scannedCode : product.sku)
4. inventory.handling_unit = 1 (SKU)   ← 硬编码
5. updateStatus(inventory)              ← 由 qty 决定 active/inactive
6. 按上架来源决定 InventoryLog type/subtype：
   ├── HeadwayPutAway  → RECEIPTS / 17 TESTING（lotActionType=VDP）
   └── GoBackPutAway   → 按 run.type 分支：
       ├── 'addBack'          → ADJUSTMENTS / 14 ADD BACK
       ├── 'shipmentAddBack'  → ADJUSTMENTS / 20 INCOMPLETE SHIPMENT GO BACK
       ├── 'vendorReturn'     → RETURNS / 16 VENDOR RETURN
       ├── 'return'           → RETURNS / 21 RETURN
       └── 其他（默认）        → RETURNS / 15 CUSTOMER RETURN
7. createInventoryLog(...)
8. lotV2Manager.updateLot(inventoryLog, lotData)   ← 创建/更新批次
```

> ⚠️ **`HeadwayPutAway` 一律写 subtype 17 = TESTING**（`InventoryManager.php:400-401`，注释 "New to CN warehouse (VDP) waiting for testing"）。但这个分支对**所有仓库**的 ASN 上架都生效，不只中国仓。所以美国仓 ASN 上架的流水 subtype 也是 TESTING —— 这在报表口径上是个陷阱。

#### 3.3.5 上架的「跳到下一个库位」机制

`nextLocation()`（`PutAwayV2Manager.php:428-445`）：当一个库位放不下全部数量时，用「剩余数量」重新调一次 `createPutAway()`，即**重新跑一次推荐算法**。所以一次上架任务可以拆成多条 `HeadwayPutAway` 记录，各自对应一个库位。

### 3.4 Go Back 回库（4 种子类型）

`GoBackPutAwayRun.type` 有 4 个值（`GoBackController.php` / `GoBackNewController.php` / `InventoryManager.php:417-448`）：

| `type` | 中文 | InventoryLog | 业务场景 |
|---|---|---|---|
| `addBack` | 加回 | `ADJUSTMENTS` / 14 ADD BACK | 库内货物重新入架（非退货） |
| `shipmentAddBack` | 未完成拣货回库 | `ADJUSTMENTS` / 20 | 拣货未完成、已分配的货回架 |
| `vendorReturn` | 供应商退货 | `RETURNS` / 16 VENDOR RETURN | 退给供应商前的入库 |
| `return`（默认） | 客户退货 | `RETURNS` / 21 RETURN 或 15 CUSTOMER RETURN | 客退入库 |

**回库流程**：

```mermaid
flowchart TD
    A["选择 Go Back 类型"] --> B["建 GoBackPutAwayRun<br/>createGoBackPutAwayRun(user, type)"]
    B --> C["Build Cart<br/>扫描待回库商品/容器<br/>GoBackManager.buildCart()"]
    C --> C1["4 种 buildCart 变体：<br/>buildCart / buildContainerCart /<br/>buildContainerProductCart / buildCartonCart"]
    C1 --> D["对每个 SKU 跑上架推荐<br/>createPutAway()"]
    D --> E["扫库位 + 扫数量<br/>putaway_scan"]
    E --> F{"库位合法?"}
    F -- 否 --> E
    F -- 是 --> G["InventoryManager.putAway()<br/>按 type 写不同 InventoryLog"]
    G --> H{"还有 SKU?"}
    H -- 是 --> D
    H -- 否 --> I["finish() → run.endTime<br/>Activity: GO_BACK_PUT_AWAY_FINISH"]
```

**特殊处理**：
- 客退带序列号时，comments 里写入可点击的退货序列号链接（`InventoryManager.php:450-459`）
- `shipmentAddBack`（subtype 20）会把回库拆到具体批次：`lotData['lot_references'][] = ['lot_id'=>..., 'qty'=>...]`，并把关联的 shipment id 列表写进 comments（`InventoryManager.php:472-483`）
- 中国仓的 Go Back UI 允许**人工选择批次**（`getSelectedLot()`，`InventoryManager.php:461-470`）

### 3.5 QA 质检（中国仓为主）

`QATasks`（表 `qa_tasks`，`QATasks.php:18-29`）：

**状态机**：

```mermaid
stateDiagram-v2
    [*] --> OPEN: 收货/上架后生成质检任务
    OPEN --> PROCESSING: 质检员开始
    PROCESSING --> PENDING: 提交结果，待审批
    PENDING --> PUTAWAY: 审批通过 → 待上架
    PENDING --> REJECTED: 审批驳回
    PUTAWAY --> CLOSED: 上架完成
    OPEN --> VOIDED: 作废
    PROCESSING --> VOIDED: 作废
    REJECTED --> [*]
    CLOSED --> [*]
    VOIDED --> [*]
```

**任务类型**（`type`）：`TEST` 检测 / `REWORK` 返工 / `EXCHANGE` 换货 / `SCRAP` 报废

**`QAResult`（质检结果）字段** —— 一次质检拆成 5 个数量：

```
test_qty      送检数
├── good_qty      良品数
├── rework_qty    返工数     + rework_reason_id  + rework_instr  + rework_fee
├── exchange_qty  换货数     + exchange_reason_id + exchange_instr
└── scrap_qty     报废数     + scrap_reason_id   + scrap_instr
```

`QAReason` 是原因主档，三类原因共用一张表。

**质检后库存流向**：
- 良品 → `QAPutAway` 上架到 picking 位，`InventoryLog: RECEIPTS / 9 TRANSIT`（注释明确说不用 MOVE TO）
- 报废 → `QAScrap`，落 `scrap` 类型库位，`InventoryLog: QA TEST / 10 SCRAP`
- 换货 → `QAExchange`，落 `exchange` 类型库位，`InventoryLog: QA TEST / 11 EXCHANGE`
- 返工 → Area `rework`（注意 Location 侧无此 type 常量）

**关联链**：`QATasks.headway_detail_id` → 质检任务必须挂在 ASN 明细上（`nullable=false`）。这说明**质检只覆盖入库场景，不覆盖库内/退货场景**。

### 3.6 Xdock 越库

独立的一整套实体（`CoreBundle/Entity/Xdock*` + `ReceivingBundle/Entity/Headway*Xdock*`）：

```
XdockInventory / XdockConsolidatedInventory   ← 独立库存表，不走 inventory
XdockCarton / XdockCartonDetail
XdockPick / XdockPickRun
XdockSerialNumber / XdockSerialNumberRange
HeadwayXdockDetail / HeadwayXdockDetailCarton / HeadwayXdockPutAway
BulkShipmentXdockDetail / WorkOrderPlanXdockItem / WorkOrderPlanXdockItemDetail
```

**特征**：
- 由 `headway_type_id = 2` 标识入库单为越库单
- 有独立的 `XdockInventoryManager`（`CoreBundle/Util/Inventory/XdockInventoryManager.php`，137 行）
- 越库上架走 `HeadwayXdockPutAway`，`nextXdockLocation()` 不跑推荐算法，直接用同一个 `headwayXdockDetail` 建下一条（`PutAwayV2Manager.php:410-426`）—— **越库不做库位推荐**
- `Activity::EVENT_HEADWAY_XDOCK_PUT_AWAY`
- 出库侧走 `WorkOrderPlan.CLIENT_XDOCK`

**越库是一条平行的最小闭环**：收货 → 直接分配到出库单 → 出货，不进常规库存池。

---

## 第 4 章 出库域

### 4.1 出库单据层级

```
Order（订单，legacy ERP 同步过来）
 └── Shipment（发货单 —— 一个订单可拆多个）
      └── ShipmentDetail（明细，1 行 = 1 SKU）
           └── Pick（拣货任务，1 行 = 1 SKU × 1 库位）
                ├── PickGroup（按库位分组 —— 拣货员一次走到一个库位拿的所有货）
                └── PickRun（拣货批次 —— 拣货员一次任务）
```

外加：
- `ShipmentExt`（扩展表，存 `picking_strategy_id` / `pick_strategy_rule_id`）
- `BulkShipment` + `BulkShipmentDetail`（大货出库）
- `WorkOrderPlan` + `WorkOrderPlanItem` + `WorkOrderPlanItemDetail`（工单出库）
- `VasTask` + `VasTaskItem` + `VasTaskItemDetail`（增值服务）
- `Pack` / `PackLog` / `PackVerifyDetail`（打包）
- `FinalScan` / `FinalScanError`（发货扫描）

### 4.2 Shipment 状态机

`Shipment.php:30-42`：

```mermaid
stateDiagram-v2
    [*] --> SYNCED: 从 ERP 同步
    SYNCED --> PROCESSED: 订单处理
    PROCESSED --> CREATED: createPicks() 成功<br/>库存已分配
    PROCESSED --> UNFULFILLABLE: 库存不足<br/>且无进行中盘点
    PROCESSED --> NEEDS_INVENTORY_CHECK: 库存不足<br/>但该 SKU 有进行中盘点
    PROCESSED --> VERY_DANGER: 无任何 pick 生成<br/>(全是包材或 0 可用)
    CREATED --> PRINTED: 打面单
    CREATED --> PICKED: 拣货完成
    PRINTED --> PICKED
    PICKED --> PACKED: 打包完成
    PACKED --> FINAL_SCANNED: 发货扫描
    FINAL_SCANNED --> [*]
    CREATED --> PENDING: 挂起
    UNFULFILLABLE --> CREATED: 补货/盘点后重排
    NEEDS_INVENTORY_CHECK --> CREATED: 盘点完成后重排
    CREATED --> ROBOT_PICK_DATA_PENDING: AMR 机器人数据缺失
    CREATED --> VOIDED: 取消
    PICKED --> VOIDED
    PACKED --> VOIDED
```

**状态语义**（`PickManager::createPicks()` L2321-2360）：

| 状态 | 触发条件 | 后续 |
|---|---|---|
| `UNFULFILLABLE` | 缺货 + 该 SKU **没有**未完成盘点 | 走 auto-reship |
| `NEEDS_INVENTORY_CHECK` | 缺货 + 该 SKU **有**未完成盘点（`getUnfinishedInvCycleCountForProduct`） | 等盘点完成后消化 |
| `VERY_DANGER` | 一个 pick 都没生成（全是包材 / 可用量真为 0） | 需要人工介入 |

> 注意 L2337-2346 有一段被注释掉的「释放已分配数量」代码，注释说明：这两个状态下**故意不释放已分配量**，因为分配量分别由 auto-reship 和盘点后流程消化。

### 4.3 库存分配（createPicks）★★

`PickManager::createPicks()`（L2151-2377）是**出库最核心的方法**。

```mermaid
flowchart TD
    A["createPicks(shipment)"] --> B["清理旧 picks<br/>并 releaseAllocatedInventoryByPick()"]
    B --> C["确定 allocationType<br/>无 waveId → 1 ORDER<br/>有 waveId + VasTaskItem → 3 VAS<br/>有 waveId 其他 → 2 WOP"]
    C --> D["遍历 ShipmentDetail"]
    D --> E{"是包材?"}
    E -- "company∈{2862,2875} 且有包材分类<br/>或 非CN仓的包材" --> E1["不建 pick<br/>只 shipment.packingMaterial = product"]
    E -- 否 --> F{"pickingStrategy ∈<br/>{transfer, wave, ltl}?"}
    F -- "是（波次类）" --> G["查 WorkOrderPlanItem by waveId<br/>取 client / requestedAisle / flexiblePicking"]
    G --> G1{"HeadwayLink 存在?"}
    G1 -- 是 --> G2["locationType = working"]
    G1 -- 否 --> G3["locationType = bigpo(大PO) 或 picking"]
    G2 --> H
    G3 --> H
    H{"flexiblePicking?"}
    H -- 否 --> H1["getPickInventories(multiLocation=true)<br/>可跨多库位"]
    H -- 是 --> H2["getPickInventories(multiLocation=false)<br/>只取 1 个库位（LIMIT 1）"]
    F -- "否（普通订单）" --> I["locationType = picking<br/>getPickInventories(<br/>multiLocation=true,<br/>condition=明细品质,<br/>container=明细容器,<br/>subtractFrozen=TRUE)"]
    H1 --> J
    H2 --> J
    I --> J["遍历返回的 LotInventoryV2 列表"]
    J --> K{"requestedAisle 指定<br/>且库位巷道不符?"}
    K -- 是 --> J
    K -- 否 --> L{"可用量 <= 0?"}
    L -- 是 --> J
    L -- 否 --> M["pickQty = min(可用量, 待拣量)<br/>（flexiblePicking 时直接 = 待拣量）"]
    M --> N["createPick()<br/>allocateInventory()<br/>四层库存 qty_allocated += pickQty"]
    N --> O["待拣量 -= 可用量"]
    O --> P{"待拣量 <= 0?"}
    P -- 否 --> J
    P -- 是 --> Q{"还有明细?"}
    Q -- 是 --> D
    Q -- 否 --> R["写 Shipment 状态"]
```

> ⚠️ **一个明显的数量 bug 隐患**（L2296）：循环里用 `$quantityNeeded -= $invQty`（减的是**该库位全部可用量**），而实际分配的是 `$pickQuantity = min($invQty, $quantityNeeded)`。当 `$invQty > $quantityNeeded` 时，`$quantityNeeded` 会变负数并跳出循环 —— 结果正确。但语义上不对称，一旦有人改这段逻辑很容易出错。

**`flexiblePicking`（弹性拣货）**（L2231, 2283-2285）：WOP 上开的开关。开启后：
- 只取 1 个库位（`multiLocation=false`）
- `pickQuantity` 直接设为**需求量**，不受该库位可用量限制 → **允许超拣/负库存**

这是给「先出货后核账」的大单场景开的后门。

### 4.4 出库取货顺序策略（FIFO / FEFO / FRFO）★★★

`PickManager::getPickInventories()`（L2390-2437）→ `LotInventoryV2Repository::getFromProductAndWarehouseAndTypeByLot()`（L39-144）。

**三种顺序策略**：

| 策略 | 全称 | 开关来源 | 排序 |
|---|---|---|---|
| **FIFO**（默认） | First In First Out | 兜底 | `lot.receiveDate ASC`, `location.level ASC` |
| **FEFO** | First Expiration First Out | `lotV2Manager->isFefoProduct($product)`（查 `lot_category_product.category = 4`） | `lot.lotAttr09 ASC`（有效期）, `location.level ASC` |
| **FRFO** | First Return First Out | `appClient->getReturnFirstPickConfig($companyId)`（**外部 App 服务的公司级配置**） | 退货批次优先，再 `lot.receiveDate ASC`, `location.level ASC` |

**优先级：FEFO > FRFO > FIFO**（`LotInventoryV2Repository.php:117-131`）：

```php
// FRFO 只在非 FEFO 时生效
if ($frfo && !$fefo) {
    $qb->andWhere('IDENTITY(inventory.handlingUnit) = 1');       // 只对按件管理的 SKU
    $qb->addSelect("CASE WHEN IDENTITY(lot.actionType) = 7 THEN 0 ELSE 1 END AS HIDDEN frfo_order");
    $qb->orderBy('frfo_order', 'ASC');                            // 退货批次(actionType=7)排前
}

if ($fefo) {
    $qb->orderBy('lot.lotAttr09', 'ASC');                         // 有效期升序
    $qb->addOrderBy('location.level', 'ASC');
} else {
    $frfo ? $qb->addOrderBy('lot.receiveDate','ASC') : $qb->orderBy('lot.receiveDate','ASC');
    $qb->addOrderBy('location.level', 'ASC');
}
```

**次级排序永远是 `location.level ASC`（优先低层）** —— 与上架推荐一致，都在优化人工可及性。

**额外的属性维度匹配**（`PickManager.php:2405-2414`）：当公司开启「按商品+扩展批次属性管理库存」时（`isManageInventoryByProductAndExtraLotAttr($companyId)`），还会强制匹配：

- `lotAttr03` = ASIN
- `lotAttr04` = FNSKU
- `lotAttr07` = case_packed_qty

即**同一个 SKU 不同 ASIN/FNSKU 的库存被当作不同库存池**，不能互相顶替。这是 FBA 多渠道场景的必需。

### 4.5 拣货策略（Picking Strategy）★★★

这是本系统**概念最容易混淆**的地方，因为「拣货策略」实际上是 **3 个独立的东西**：

```
① 策略枚举         Shipment::PICKING_STRATEGY_*  （17 个值，硬编码常量）
② 策略规则引擎      pick_strategy_rule 表 + getFirstMatching() SQL
③ 策略执行器        ShippingBundle/Util/Pick/Strategy/*.php （13 个类，只管 UI 表单/模板）
外加：
④ 策略主档（新）    picking_strategy / app_wms_picking_strategy_type / picking_strategy_warehouse
```

#### 4.5.1 ① 17 种拣货策略枚举

`Shipment.php:44-60`：

| 常量 | 值 | 业务含义 |
|---|---|---|
| `PICKING_STRATEGY_DEFAULT` | `single_serial_number` | 默认（= 单序列号） |
| `SINGLE_SERIAL_NUMBER` | `single_serial_number` | **单件单序列号**（1 行订单，需扫序列号） |
| `MULTI_SERIAL_NUMBER` | `multi_serial_number` | 多序列号（会分配 ToteCart） |
| `PALLET_MULTI_SERIAL_NUMBER` | `pallet_multi_serial_number` | 整托多序列号 |
| `BIN` | `bin` | **料箱批量拣**（批处理，一车多单，每单一个 Bin） |
| `PREPACKED` | `prepacked` | **预包装**（拣完即打包，打印预包装标签） |
| `EXPEDITED` | `expedited` | 加急 |
| `TRANSFER` | `transfer` | **调拨波次**（WOP） |
| `WAVE` | `wave` | **波次拣货**（WOP 主用） |
| `LTL` | `ltl` | **零担整车**（大货） |
| `HEAVY` | `heavy` | **重货**（> 50 lb） |
| `USER` | `user` | 用户指定 |
| `WAYFAIR` | `wayfair` | Wayfair 渠道专用 |
| `SHRINK_WRAP` | `shrink_wrap` | 收缩膜包装（SKU 211754 触发） |
| `BATCH_PICKING` | `batch_picking` | 批量拣货 |
| `SINGLES` | `singles` | 单品 |
| `SINGLE_PACK` | `single_pack` | 单包装 |

#### 4.5.2 ② 策略规则引擎（配置驱动）★

表 `pick_strategy_rule`（`ShippingBundle/Entity/PickStrategyRule.php`），是**一张规则表**：

| 字段 | 类型 | 作用 |
|---|---|---|
| `warehouse_id` | FK | 仓库（规则按仓隔离） |
| `strategy` | string | 命中后赋予的策略值（对应 4.5.1 的枚举） |
| `picking_strategy_id` | FK → `picking_strategy` | 新策略主档 ID |
| `name` | string | 规则名 |
| **`priority`** | int | **优先级（DESC 排序，大者胜）** |
| `max_lines` | int | 最大行数（条件：`max_lines >= 实际行数`） |
| `max_qty` | int | 最大数量（条件：`max_qty >= 实际数量`） |
| `packing_needs` | int | 包装需求（0 预包装 / 1 气泡袋 / 2 纸箱 / 3 收缩膜） |
| `weight_restrictions` | JSON | `{"min":x,"max":y}` |
| `size_restrictions` | JSON | `{"max_first":x,"max_second":y}` |
| `volume_restrictions` | JSON | `{"min":x,"max":y}` |
| `category_id` | FK | 品类 |
| `product_id` | FK | 具体 SKU |
| `factory_id` | FK | 工厂 |
| `is_pod` | int | POD 标志（0/1/2） |

**规则匹配 SQL**（`PickStrategyRuleRepository::getFirstMatching()` L57-146，裸 SQL）：

```sql
SELECT pick_strategy_rule_id, picking_strategy_id, strategy
FROM pick_strategy_rule
WHERE deleted = 0
  AND warehouse_id = :wh
  AND max_lines >= :实际行数
  AND max_qty   >= :实际数量
  AND is_pod    = :is_pod
  AND (
        is_pod IN (1,2)                          -- POD 单跳过所有物理限制
     OR (
          (  重量在 [weight.min, weight.max)
             AND (size_restrictions IS NULL OR 最长边 < size.max_first)
             AND packing_needs = 0        -- isPrepacked 时
                 / != 0                   -- 非 isPrepacked 时
          )
       OR (  最长边 <= size.max_first AND 次长边 <= size.max_second
             AND 体积 在 [volume.min, volume.max)  )
       OR product_id  IN (...)            -- 附加：SKU 精确匹配
       OR category_id IN (...)            -- 附加：品类匹配
       OR packing_needs = :pn             -- 附加：包装需求匹配
                                          --   （气泡袋时额外校验尺寸）
       OR (  全部限制字段都是 NULL  )        -- 兜底规则
     )
  )
ORDER BY priority DESC
LIMIT 1
```

> ⚠️ **这段 SQL 有 SQL 注入风险**：`$productIds` / `$categoryIds` / `$weight` / `$sizeFirst` 等全部**字符串拼接**进 SQL，没用参数绑定（L76-135）。虽然这些值都来自内部实体，但一旦上游有用户可控输入就会被利用。

**注意 `OR` 的逻辑陷阱**：`$additionalFilters` 用 `OR` 拼接（L92），所以 `product_id IN (...)` 是**独立命中条件**，不是「与其他条件同时满足」。这意味着**只要 SKU 匹配，重量/尺寸限制全部失效**。

#### 4.5.3 setPickingStrategy() 完整决策流 ★

`PickManager::setPickingStrategy()`（L2439-2634）：

```mermaid
flowchart TD
    A["setPickingStrategy(shipment)"] --> B{"当前策略 ∈<br/>{transfer, wave, ltl}?"}
    B -- 是 --> B1["直接 return<br/>（波次单不重设策略）"]
    B -- 否 --> C{"有 warehouse?"}
    C -- 否 --> C1["return"]
    C -- 是 --> D["默认策略 = single_serial_number"]
    D --> E["收集判断数据：<br/>detailCount 行数 / detailQty 总量<br/>productIds / categoryIds<br/>三边降序 sizeFirst/sizeSecond<br/>weight / volume<br/>hasPrepacked / hasRecommendPackingMaterial"]
    E --> F["计算 isPrepacked：<br/>hasPrepacked<br/>OR (companyId != 1 AND<br/>无推荐包材)"]
    F --> G["validatePrepackedConditions()<br/>二次校验"]
    G --> H["★ 调规则引擎<br/>getFirstMatching(params)"]
    H --> I{"命中规则?"}
    I -- 是 --> J["strategy / strategyId /<br/>pickStrategyRuleId 全部取规则值"]
    I -- 否 --> K["保持默认"]
    J --> L
    K --> L{"warehouse_id ∈<br/>[12,13,16,43,46,47,51]?<br/>(ABE1/SMF1/MDW1/ONT5/SMF2/CHS1/CHS2)"}
    L -- 是 --> M["★ 只信规则引擎结果<br/>写 shipment.pickingStrategy<br/>+ ShipmentExt(strategyId, ruleId)<br/>→ return（跳过后续所有硬编码）"]
    L -- 否 --> N{"detailCount == 1<br/>（单行订单）?"}
    N -- 否 --> S
    N -- 是 --> O{"companyId != 1?"}
    O -- 是 --> P["查 requires_serial_number_scan<br/>配置（外部 App 服务）"]
    P --> P1{"有推荐包材<br/>OR SKU 在需扫序列号名单?"}
    P1 -- 是 --> P2["single_serial_number"]
    P1 -- 否 --> P3{"weight > 50?"}
    P3 -- 是 --> P4["heavy"]
    P3 -- 否 --> P5["prepacked"]
    O -- 否 --> Q{"companyId==1<br/>AND hasPrepacked?"}
    Q -- 是 --> Q1{"weight > 50?"}
    Q1 -- 是 --> Q2["heavy"]
    Q1 -- 否 --> Q3["prepacked"]
    Q --> R{"companyId==1<br/>AND 有推荐包材<br/>AND 当前 ∈ {prepacked, heavy}?"}
    R -- 是 --> R1["改回 single_serial_number"]
    P2 --> S
    P4 --> S
    P5 --> S
    Q2 --> S
    Q3 --> S
    R1 --> S
    S{"包材 SKU == 211754<br/>(SHRINK_WRAP_SKU)?"}
    S -- 是 --> S1["shrink_wrap"]
    S -- 否 --> T
    S1 --> T
    T{"当前 ∈ {prepacked, heavy}?"}
    T -- 是 --> U["查 packing inserts 配置<br/>getPackingInserts(company, site, sku)"]
    U --> U1{"有 inserts 且 sku != 224597?"}
    U1 -- 是 --> U2["★ 回退到默认策略<br/>single_serial_number<br/>（有插页就不能预包装）"]
    U1 -- 否 --> V
    T -- 否 --> V
    U2 --> V
    V["写 shipment.pickingStrategy<br/>Activity: PICK_CREATE"]
```

> ⚠️⚠️ **这是本系统技术债最集中的一个方法**。同一个决策存在**两条互斥路径**：
> - 7 个仓库（12/13/16/43/46/47/51）**纯规则引擎驱动**，L2551 处提前 `return`
> - 其他所有仓库：规则引擎结果**会被后续 5 段硬编码 if 覆盖**（单行订单/包材/重量50磅/收缩膜SKU/插页）
>
> 结果：**同一个订单在不同仓库会得到不同策略，且原因不在配置里，而在代码里**。这也解释了为什么会有 `picking_strategy` 新主档表 —— 那是正在进行的收敛尝试。

#### 4.5.4 ③ 策略执行器（只管 UI）

`ShippingBundle/Util/Pick/Strategy/` 下 13 个类，全部实现 `PickingStrategyInterface`（L10-77）：

```php
interface PickingStrategyInterface {
    getStartTemplate();          // 开始页模板
    getStartForm($pickRun, $user);
    getScanTemplate();           // 扫描页模板
    getScanForm($pickGroup);
    getFinishTemplate();
    getFinishForm();
    addShipmentNotFoundError($form);
    getMaxShipmentCount($pickRun);   // 一次拣多少单
    validate($pickRun, $form);
    onStart($shipment, $pickRun);
    needsAssembly($shipments);       // 是否需要组装
    isBatch();                       // ★ 批处理 or 单件
    getContinuousCount();            // ★ 连续拣货批量
}
```

**这些类里没有库存选择逻辑**，纯粹是 UI 分发 + 两个关键行为标志：

| 策略类 | `isBatch()` | `getMaxShipmentCount()` |
|---|---|---|
| `BinStrategy` | **true** | Bin 列表长度（扫几个 Bin 就拣几单） |
| `SingleStrategy` / `SingleSerialNumberStrategy` | false | 1（一次一单） |
| 其他 | 各异 | 各异 |

`getNextPickGroup()` 里的分支（`PickManager.php:862-887`）：
- `isBatch() == false` → 一次只取 1 个 shipment
- `isBatch() == true` 且 `getContinuousCount() !== null` → 一次取一批 shipments

#### 4.5.5 ④ 策略主档（新体系，收敛中）

| 表 | 实体 | 字段 |
|---|---|---|
| `picking_strategy` | `PickingStrategy` | `strategy_id` / `strategy_name` / **`strategy_code`**（对应枚举值）/ `strategy_abbr` / `parent_id`（**支持父子策略**）/ `position` / `picking_strategy_type_id` / 软删标志 |
| `app_wms_picking_strategy_type` | `PickingStrategyType` | `name` / `position` / 常量 `TYPE_SINGLE = 'Single'`, `TYPE_TOTE = 'Tote'` |
| `picking_strategy_warehouse` | `PickingStrategyWarehouse` | 策略 × 仓库启用关系 |

`PickRun.pickingStrategyIds`（`PickFactory.php:51`）支持**子策略数组**，说明新体系是「主策略 + 多子策略」组合模型。

### 4.6 拣货分区、优先级、路径

#### 4.6.1 拣货分区（`PickAssignment`）—— 按巷道/货架/层划分作业区

表 `pick_assignment`（`PickAssignment.php`）：

| 字段 | 作用 |
|---|---|
| `name` / `description` | — |
| `sort_order` | 分配顺序 |
| **`min_aisle` / `max_aisle`** | 巷道范围（1-800） |
| **`additional_aisle`** | 额外巷道（字符串，逗号分隔） |
| **`min_bay` / `max_bay`** | 货架列范围（1-100） |
| **`min_level` / `max_level`** | 层范围（1-100） |
| `category_id` | 限定品类 |
| `is_one_day_handling` | 是否 1 日达专区 |
| `expedited` | 是否加急专区 |
| `tag` | 标记 |
| `warehouse_id` | 仓库 |

`User.pickAssignment` 把拣货员绑到分区。Shipment 也会被赋 `pick_assignment_id`（`PickManager::setPickAssignment()` L2638）。

`low_pick_assignment` 标志决定车型（手推车 vs 机械车）—— 推断为「低位分区用手推车」。

#### 4.6.2 拣货优先级（`PickPriority` / `PickPriorityMethod`）

`PickPriority.php:12-16` 五种方法：

| 常量 | 值 | 业务含义 |
|---|---|---|
| `METHOD_ONE_DAY_HANDLING` | `one_day_handling` | 1 日达 |
| `METHOD_ONE_DAY_AND_SAME_DAY_HANDLING` | `one_day_and_same_day_handling` | 1 日达 + 当日达 |
| **`METHOD_SAME_DAY_HANDLING`** | `same_day_handling` | **当日达（系统默认兜底）** |
| `METHOD_SHIP_BY_TOMORROW` | `ship_by_tomorrow` | 次日发 |
| `METHOD_ALL` | `all` | 全部 |

`PickPriorityMethod` 实体额外携带筛选维度：`shipByDate` / `sku`（逗号分隔）/ `company` / `carrier` / `serviceTypes` / `isGlobal` / `warehouse` / `disabled`。

**优先级方法解析（3 层兜底）**（`PickManager::getDefaultPickPriority()` L707-720）：

```
1. 按今天日期查 pick_priority 表 → 取其 method
2. 查不到 → 用 SAME_DAY_HANDLING
3. method 被 disable，或 isGlobal=0 且不属于当前仓 → 强制回退 SAME_DAY_HANDLING
```

相关表还有 `PickPriorityUser`（用户级覆盖）和 `PickPriorityUserLog`。

#### 4.6.3 拣货路径（PickGroup 排序）

见 1.5 节：**唯一的路径排序键是 `location_virtual.barcode ASC`**（`PickGroupRepository::getUnfinished()` L94）。

同时该查询会排除**进行中全盘（PI）的公司**（L89-92）：

```php
if (count($physicalCountCompanyIds) > 0) {
    $qb->andWhere($qb->expr()->notIn("inventory.company", ":companyIds"));
}
```

> ⚠️ **全盘对拣货的影响是「按公司整体屏蔽」**，不是按库位或 SKU。一个公司只要有进行中的 PI 子任务，该公司**全部**库存都不能被拣。

另有 `PickRange`（`pick_run_id` + `start_location_id` / `end_location_id` / `current_location_id`）—— 记录拣货区间和当前位置，用于断点续拣。

### 4.7 拣货执行流程

```mermaid
flowchart TD
    A["拣货员登录选策略<br/>pick_index"] --> B{"有未完成 PickRun?"}
    B -- 是 --> B1["继续该 PickRun"]
    B -- 否 --> C["createPickRun(user, strategy,<br/>pickPriorityUser, subStrategyIds)<br/>绑定 pickAssignment + pickPriorityMethod"]
    C --> D["start(pickRun)<br/>+ 策略专属 StartForm<br/>（如 Bin 策略要扫 Bin 列表）"]
    D --> E["getNextPickGroup(pickRun, warehouse)"]
    E --> F{"有未完成 PickGroup?"}
    F -- 是 --> J
    F -- 否 --> G{"isBatch()?"}
    G -- "false（单件）" --> G1["getShipmentToPick()<br/>取 1 单"]
    G -- "true + continuousCount" --> G2["getShipmentsToPick()<br/>取一批"]
    G1 --> H["groupShipmentPicks()<br/>★ 按 location 分组建 PickGroup"]
    G2 --> H
    H --> I["Activity: PICK_START"]
    I --> J["库存复核：<br/>逐 pick 检查 inventory.qty<br/>是否够本组累计需求"]
    J --> K{"不够?"}
    K -- 是 --> K1["missing(pick)<br/>见 4.8"]
    K -- 否 --> L["按 lv.barcode 排序<br/>取第一个 PickGroup"]
    L --> M["getPickGroupForPicking()<br/>设 startTime<br/>标记 shipmentPartialPicked /<br/>shipmentLastPick"]
    M --> N["扫库位 → 扫 SKU/序列号<br/>→ 扫数量 → 扫 Bin/Tote"]
    N --> O["pick(pickGroup)<br/>→ InventoryManager.pick()"]
    O --> P{"波次单(wave/ltl)?"}
    P -- 是 --> P1["transfer 到 assembly 位<br/>回写 WorkOrderPlanItemDetail<br/>.quantityPicked<br/>或 VasTaskItem.qtyPicked"]
    P -- 否 --> P2["transfer 到 picking container 位<br/>InventoryLog: SHIPMENTS/1(或7 RESHIP)<br/>traceId = 车条码|pickRunId"]
    P2 --> P3{"源库位 qty <= 0?"}
    P3 -- 是 --> P4["★ freeze(inventory)<br/>触发 PCC 盘点<br/>注释：something fishy, better count"]
    P3 -- 否 --> Q
    P4 --> Q
    P1 --> Q["回加 location.availableVolume"]
    Q --> R{"还有 PickGroup?"}
    R -- 是 --> E
    R -- 否 --> S["finish(pickRun, containerTransfer)"]
    S --> T{"prepacked 策略?"}
    T -- 是 --> T1["renderPrepackLabels()<br/>createPackForPrepacks()<br/>→ 直接生成 Pack，跳过打包工位"]
    T -- 否 --> U["ContainerTransfer<br/>交接到打包区"]
```

**关键点**：

1. **拣货不是直接扣库存，而是「移库到拣货容器位」**（`InventoryManager::pick()` L352）：

```php
$pickingContainerLocation = $this->getLocationRepository()->getPickingContainerLocation($warehouse);
$pickingTraceId = $pickingCart->getBarcode().'|'.$pickRun->getId();
$toInventory = $this->transfer($product, $inventory, $pickingContainerLocation, $quantity, $user, NULL, $shipment, $lotData);
```

**真正的库存扣减在打包时**（`InventoryManager::subtractShipmentPickOnPack(Pack $pack)` L1705）。这是**在途库存可见**的设计 —— 拣到车上的货仍在库存里，只是换了库位。

2. **拣空即触发盘点**（L355-357）：源库位 qty <= 0 时调 `freeze()`，注释直白写着 `//something fishy, better count`。但受 `getWarehouseCycleCountTriggers()` 仓库开关控制。

3. **PESSIMISTIC_WRITE 行锁**（L244）：`find($inventory_id, LockMode::PESSIMISTIC_WRITE)`，注释指向 KAB-1957/KAB-1965 —— 曾经的并发扣减问题。

### 4.8 缺货处理（Missing）

`PickManager::missing()` L1100 起，是一条完整的补救链：

```mermaid
flowchart TD
    A["拣货员报 Missing"] --> B["建 Missing 记录<br/>(shipmentDetail, inventory, user)"]
    B --> C["freeze(inventory) → 触发 PCC 盘点"]
    C --> D["otherLocationFound?<br/>系统找该 SKU 的其他库位"]
    D -- 找到 --> E["otherLocationFound()<br/>L1211"]
    E --> F["allocatedUsingNewFulfillmentInventory()<br/>L1261<br/>改 pick 指向新库位"]
    F --> G["Activity:<br/>PICK_MISSING_SUCCESSFUL"]
    D -- 没找到 --> H["otherLocationNotFound()<br/>L1305"]
    H --> I["updateShipmentAndPicksforMissing()<br/>L1337"]
    I --> J["Shipment → UNFULFILLABLE<br/>或 NEEDS_INVENTORY_CHECK"]
    J --> K["Activity:<br/>PICK_MISSING_UNSUCCESSFUL"]
    K --> L["ShipmentIncompletePick<br/>+ saveIncompletePicks()<br/>已拣部分需 Go Back 回库<br/>(type=shipmentAddBack)"]
```

相关实体：`Missing` / `ShipmentMissed` / `ShipmentIncompletePick` / `CycleCountMissed`。

### 4.9 打包 → Final Scan → 发货

```mermaid
flowchart TD
    A["ContainerTransfer 到打包区"] --> B["扫 Shipment/Tote<br/>pack_index"]
    B --> C{"needsVerification()?"}
    C -- 是 --> D["pack_verify / pack_verify_y2 /<br/>pack_verify_special<br/>逐 SKU 复核<br/>PackVerifyDetail"]
    C -- 否 --> E
    D --> E["选包材<br/>checkPackingMaterial<br/>convertUPCToSKU"]
    E --> F["称重量尺<br/>getPackingRateLabel()<br/>Remeasure"]
    F --> G["createLabel<br/>printShippingLabel()<br/>（PrintNode / Printer）"]
    G --> H["ShipmentManager.pack(Pack)"]
    H --> I["shipment.status = PACKED<br/>shipment.container = null（释放容器）<br/>PackLog<br/>Activity: PACK"]
    I --> J["★ subtractShipmentPickOnPack(pack)<br/>真正扣减库存<br/>InventoryLog: SHIPMENTS"]
    J --> K["updatePackMaterialQuantity()<br/>扣包材库存<br/>InventoryLog: ADJUSTMENTS/18"]
    K --> L["Final Scan<br/>扫运单号"]
    L --> M{"重复扫描?"}
    M -- 是 --> M1["duplicate_final_scan<br/>FinalScanError"]
    M -- 否 --> N["shipment.status = FINAL_SCANNED<br/>Activity: FINAL_SCAN"]
    N --> O["Carrier Pickup<br/>CarrierPickup / DoorScan"]
```

**Final Scan 有 3 个版本**：普通（`final_scan_index`）、RFID v1（`final_scan_rfid`）、RFID v2（`final_scan_check`）。Wayfair 有独立的 `WayfairFinalScan` + `WayfairFinalScanDetail` + `WayfairShipmentDocument`。

### 4.10 WOP 工单出库

`WorkOrderPlan`（`CoreBundle/Entity/WorkOrderPlan.php`）是**大单/计划性出库**的主单据。

**主状态**（L22-29）：

```mermaid
stateDiagram-v2
    [*] --> OPEN
    OPEN --> APPROVED: 审批
    OPEN --> PENDING_FOR_INVENTORY: 库存不足挂起
    PENDING_FOR_INVENTORY --> OPEN: 补货到位
    APPROVED --> IN_PROGRESS: 开始作业
    IN_PROGRESS --> CLOSED: 完成
    OPEN --> EXPIRED: 过期
    OPEN --> CANCELLED: 取消
    APPROVED --> CANCELLED
    IN_PROGRESS --> CANCELLED
```

**子状态（作业阶段）**（L31-38）：

```
OPEN → PICKED → LABELED → SHIPMENT ID/LABEL PENDING → PALLETIZING
     → BOL/LABEL PENDING → READY FOR PICKUP → SHIPPED
```

**客户/渠道类型**（L40-51）：

| 字符串常量 | 数字常量 |
|---|---|
| `CLIENT_FBA` = 'FBA' | `CLIENT_AMAZON_FBA` = 1 (Amazon-FBA) |
| `CLIENT_B2B` = 'B2B' | `CLIENT_AMAZON_VC` = 2 (Amazon-VC) |
| `CLIENT_TRANSFER` = 'TRANSFER' | `CLIENT_HOMEGOODS` = 3 |
| `CLIENT_ASSEMBLY` = 'ASSEMBLY' | `CLIENT_WFS` = 4 (Walmart-WFS) |
| `CLIENT_DRAGONBOAT` = 'DRAGONBOAT' | `CLIENT_BESTBUY_B2B` = 5 |
| `CLIENT_XDOCK` = 'XDOCK' | |

> ⚠️ 两套 client 常量并存（字符串 + 数字），说明有过一次渠道模型重构，旧的没清。

**WOP 出库特有机制**：

| 机制 | 字段/方法 | 说明 |
|---|---|---|
| **指定巷道拣货** | `workOrderPlan.getRequestedAisle()` | `PickManager.php:2271-2273` 跳过所有非指定巷道的库存 |
| **弹性拣货** | `getFlexiblePicking()` | 允许超拣（见 4.3） |
| **目的仓过滤** | 源仓是 SZ/NB 时按 `workOrderPlanItem.destinationWarehouse` 过滤 `location.destination_warehouse_id` | `PickManager.php:2232-2235` |
| **大 PO 专区** | `getBigPo()` → `Location::TYPE_BIGPO` | `PickManager.php:2237` |
| **组装位落地** | 拣完 transfer 到 `getAssemblyLocation(warehouse, destWarehouse, client)` | `InventoryManager.php:292` |
| **ShipSage WOP 标志** | `isShipsageWop()` | 区分自营 vs 客户 WOP |

**相关管理器**：`DistributeManager`（2155 行，分货）/ `WorkOrderPlanManager`（967 行）/ `AssembleManager`（728 行）/ `TransferManager`（280 行）/ `ValueAddedServiceManager`（673 行）。

### 4.11 VAS 增值服务

两代模型：`VasTask`（老）+ `AppWmsVas`（新）。

**VAS 类型**（`CoreBundle/Enum/VasType.php:7-15`）：

| ID | 类型 | 中文 |
|---|---|---|
| 1 | `TYPE_GENERAL` | 通用 |
| 2 | `TYPE_LABEL` | 贴标 |
| 3 | `TYPE_REMEASURE` | 重新量尺 |
| 4 | `TYPE_ASSEMBLY` | 组装 |
| 5 | `TYPE_SPLIT` | 拆分 |
| 6 | `TYPE_DISPOSAL` | 处置 |
| 7 | `TYPE_PHOTO` | 拍照 |
| 8 | `TYPE_REPACKAGING` | 重新包装 |
| 9 | `TYPE_CYCLE_COUNT` | 盘点 |

**VasTask 状态**（`VasTask.php:26-33`）：`DRAFT`(1) → `OPEN`(2) → `IN_PROGRESS`(3) → `CLOSED`(4) → `CHARGE`(5)，另有 `EXPIRED`(6) / `CANCELLED`(7) / `PENDING_FOR_INVENTORY`(18)。

**AppWmsVas 状态**（`AppWmsVas.php:21-28`）：`DRAFT`(1) → `REVIEW`(2) → `PENDING`(3) → `OPEN`(4) → `IN_PROGRESS`(5) → `BILLING_AUDIT`(6) → `COMPLETED`(7) / `CANCELLED`(8)。

> 新模型多了 `REVIEW`（复核）和 `BILLING_AUDIT`（计费审核）两个阶段 —— 说明 VAS 计费流程被正式化了。

VAS 拣货落到 `getAssemblyLocation(warehouse, vas.warehouse, 'ASSEMBLY')`，`InventoryLog: CARTON/PALLET PICK / 19 VAS`。

### 4.12 调拨（AppWmsTransfer）状态机

`AppWmsTransfer.php:22-34`，13 个状态 —— **本系统最长的状态机**：

```mermaid
stateDiagram-v2
    [*] --> Draft: 1
    Draft --> Review: 2
    Review --> Pending: 3
    Pending --> Open: 4
    Open --> InProgress: 5 作业中
    InProgress --> PendingShipmentId: 6 待Shipment ID
    PendingShipmentId --> InProgressPalletize: 7 打托中
    InProgressPalletize --> PendingLabelBOL: 8 待Label/BOL
    PendingLabelBOL --> InProgressFinalize: 9 收尾中
    InProgressFinalize --> ReadyPickup: 10 待提货
    ReadyPickup --> BillingAudit: 11 计费审核
    BillingAudit --> Completed: 12
    Draft --> Cancelled: 13
    Review --> Cancelled
    Pending --> Cancelled
    Open --> Cancelled
```

### 4.13 Bulk Shipment 大货出库

`BulkShipment.php:26-42`：

**状态**：`CREATED` → `PACKED` → `INFO EDITED` → `CONTENT SUBMITTED` → `LABELED` → `SHIPPED`；另有 `VOIDED` / `IN_PROGRESS`(仅 Xdock) / `COMPLETED`。

**运输方式**：`METHOD_LTL`（零担）/ `METHOD_SPD`（小包）。

**Best Buy B2B 专用状态**：`B2B_STATUS_SHIPPED` = 'Shipped' / `B2B_STATUS_INVOICED` = 'Invoiced'（Orderful EDI 集成）。

相关：`BulkShipmentDetail` / `BulkShipmentPreparation` / `BulkShipmentXdockDetail` / `BulkShippingPlan`。

### 4.14 AMR 机器人拣货

`ApiBundle/Controller/RobotController.php` + `PickManager` 里一组方法：

| 方法 | 行 | 作用 |
|---|---|---|
| `createRobotPickRun($warehouseId, $strategy, $rules)` | 3244 | 建机器人拣货批次 |
| `robotPick(Pick $pick, $user, $serialNumber)` | 3400 | 机器人拣货 |
| `robotMissing(Pick $pick, $user)` | 3475 | 机器人报缺 |
| `robotDropoff($pickRun, $destContainer, $user, $startContainer)` | 3481 | 机器人卸货 |
| `robotFixPick($shipment, $user, $serialNumber)` | 3267 | 数据修复 |
| `saveDataPendingShipment()` | 3621 | AMR 满载/丢数据时挂起 |

`Shipment::FORWARDX_ROBOT = 1`（`Shipment.php:64`）—— 供应商是 ForwardX（灵动科技）。
`Shipment::STATUS_ROBOT_PICK_DATA_PENDING` 是机器人专用状态。

---

## 第 5 章 盘点域（6 种盘点）

**这是本系统最庞杂的部分**：6 套几乎平行的实现，各有自己的 Run/Scan/Group/Manager，共 30+ 张表。

### 5.1 六种盘点总览

| # | 名称 | 缩写 | 表前缀 | Manager | 触发方式 | 盘点对象 |
|---|---|---|---|---|---|---|
| 1 | Product Cycle Count | **PCC** | `product_cycle_count_*` | `ProductCycleCountManager`(497行) | **系统自动**（拣空/缺货/异常触发） | SKU × 库位 |
| 2 | Request Cycle Count | **RCC** | 同 PCC（`bucket` 字段区分） | 同上 | **人工申请**（Bucket） | SKU × 库位 |
| 3 | SKU Finder Cycle Count | **SFCC** | 同 PCC（`from_sku_finder=1`） | 同上 | SKU Finder 找货触发 | SKU × 库位 |
| 4 | ASN / Headway Cycle Count | **HCC** | `headway_cycle_count_*` | `HeadwayCycleCountManager`(269行) | **ASN 关闭后随机抽 10%** | 上架后的 SKU × 库位 |
| 5 | Prime Cycle Count | — | `prime_cycle_count_*` | `PrimeCycleCountManager`(223行) | Prime/SFP 库位 | Prime SKU × 库位 |
| 6 | Location Cycle Count | **LCC** | `cycle_count_*` | `CycleCountManager`(163行) | 人工按库位盘 | **库位**（先扫位再扫 SKU） |
| 7 | Quarterly Cycle Count | **QCC** | `quarterly_cycle_count_*` | `QuarterlyCycleCountManager`(344行) | **季度定期** | SKU × 库位 |
| 8 | Physical Count (全盘) | **PI** | `physical_count_*` | `PhysicalCountManager`(416行) | **人工建 Task/Subtask** | 库位范围 × 公司 × 品类 |

> 注：PCC/RCC/SFCC 共用 `product_cycle_count_scan` 表，靠 `product_cycle_count_bucket_id`（非空 = RCC）和 `from_sku_finder`（=1 → SFCC）区分（`ProductCycleCountManager.php:442-475` 的统计口径可证）。

### 5.2 盘点通用生命周期

所有 6 种盘点的 Scan 记录都有同一组时间戳字段，构成统一的生命周期：

```mermaid
stateDiagram-v2
    [*] --> Created: 创建 Scan<br/>（记录 expectedQuantity）
    Created --> Assigned: 分配给 Run/用户<br/>addScans()
    Assigned --> Scanned: scan_time<br/>记录 quantity（实盘数）
    Scanned --> AutoApplied: apply_time<br/>autoApplyManager.applyIfNeeded()<br/>差异在容差内
    Scanned --> PendingReview: 差异超容差<br/>等人工审核
    PendingReview --> Applied: apply_time<br/>人工过账（+ appliedBy）
    PendingReview --> Rejected: reject_time + rejectedBy<br/>→ 自动生成新 Scan 重盘
    Created --> Obsolete: obsolete_time<br/>库存已变动，本次作废
    Assigned --> Obsolete
    Scanned --> Obsolete
    Rejected --> [*]
    Applied --> [*]
    AutoApplied --> [*]
    Obsolete --> [*]
```

**关键字段**：`expected_quantity`（系统账面）/ `quantity`（实盘）/ `apply_quantity`（实际过账数）/ `scan_time` / `apply_time` / `reject_time` / `rejected_by` / `obsolete_time` / `expected_completion_date`

**`obsolete` 的级联**（`ProductCycleCountManager::obsoleteAll()` L293-300）—— 重盘时会作废**全部 5 种**盘点的未完成任务：

```php
public function obsoleteAll(Inventory $inventory) {
    $this->obsolete($inventory);                      // PCC
    $this->primeCycleCountManager->obsolete(...);      // Prime
    $this->quarterlyCycleCountManager->obsolete(...);  // QCC
    $this->cycleCountManager->obsolete(...);           // LCC
    $this->headwayCycleCountManager->obsolete(...);    // HCC
}
```

### 5.3 PCC（商品循环盘点）—— 最核心的一种

#### 触发点（代码里的调用方）

| 触发场景 | 代码位置 |
|---|---|
| **拣货把库位拣空** | `InventoryManager::pick()` L355 → `freeze()` → `createFromInventory()` |
| **缺货报 Missing** | `PickManager::missing()` L1100 |
| SKU Finder 找货 | `fromSkuFinder=true` |
| 人工申请（Bucket） | `ProductCycleCountBucket` |
| 库存调整前置检查 | `getUnfinishedInvCycleCountForProduct()` |

#### 创建的前置过滤（`createFromInventory()` L306-340）

```php
if (! in_array($inventory->getCondition()->getId(), [1, 2, 3])) return null;  // 只盘 NEW/OPEN_BOX/USED
if ($inventory->getProduct()->getIsVirtual() == 1)             return null;  // 不盘虚拟 SKU
$existing = getUnfinished($inventory);
if ($existing && $existing->getId() != $scanId)                 return $existing;  // 幂等
```

`create()`（批量版，L148-205）额外过滤：
- `inventory.status == INACTIVE` 且**同库位同 SKU 还有其他 active 品质库存** → 跳过（避免重复盘）
- 已有未完成 scan 的 inventory → 跳过

#### freeze 与 PCC 的耦合（`InventoryManager::freeze()` L132-166）★

```php
if ($location->getType() == 'picking'
    && in_array($inventory->getCondition()->getId(), [1,2,3])
    && !in_array($location->getWarehouse()->getId(), [3,4,5]))   // 中国仓不 freeze
{
    if ($createProductCycleCount) {
        $pcc = $this->productCycleCountManager->createFromInventory($inventory, ...);
        if ($pcc) {
            $inventory->setStatus(Inventory::STATUS_FROZEN);   // ← 只在成功建 PCC 时才冻结
            $inventory->setInactiveTime(NULL);
        }
    }
    // 建不出 PCC 且 qty<=0 → 标 INACTIVE
    if ((!$createProductCycleCount || $pcc === null) && $inventory->getQuantity() <= 0) {
        $inventory->setStatus(Inventory::STATUS_INACTIVE);
        $inventory->setInactiveTime(new \DateTime);
    }
}
```

**三个重要结论**：
1. **只有 `picking` 类型库位会被冻结/触发盘点**。storage/receiving/mobile/assembly 位的库存异常不会触发盘点。
2. **中国仓（3/4/5）完全不走 freeze 逻辑**。
3. `FROZEN` 状态与 PCC 是一对一绑定的 —— 建不出 PCC 就不冻结。

#### 自动过账规则（AutoApply）★★

`ToolBundle/Util/AutoApplyManager.php` + `auto_apply_rule` 表（单表继承）：

```
AutoApplyRule（抽象）
├── min_qty / max_qty       系统数量区间
├── min_price / max_price   商品单价区间
├── AutoApplyQuantityRule → tolerance_quantity（绝对容差，件）
└── AutoApplyPercentRule  → tolerance_percent（相对容差，%）
```

**判定流程**（`needsAutoApply()` L70-127）：

```mermaid
flowchart TD
    A["Scan 完成，得到<br/>systemQty（账面）+ countedQty（实盘）"] --> B{"是 PrimeCycleCountScan?"}
    B -- 是 --> C{"systemQty >= 10<br/>AND 差异 == 0?"}
    C -- 是 --> C1["★ 自动过账<br/>（return true，无 rule）"]
    C -- 否 --> C2["不自动过账<br/>（return null）"]
    B -- 否 --> D["取商品单价 product.usdCost"]
    D --> E["按 (systemQty, price) 查规则<br/>getFromSystemQuantityAndProductPrice()"]
    E --> F{"命中规则?"}
    F -- 否 --> G["maxDifference = 0<br/>（零容差）"]
    F -- "QuantityRule" --> H["maxDifference =<br/>rule.toleranceQuantity"]
    F -- "PercentRule" --> I["maxDifference =<br/>floor(rule.tolerancePercent × systemQty)"]
    G --> J
    H --> J
    I --> J["actualDifference =<br/>abs(systemQty - countedQty)"]
    J --> K{"maxDifference >=<br/>actualDifference?"}
    K -- 是 --> L["★ 自动过账<br/>applyXxxCycleCountScan(scan, user, rule)"]
    K -- 否 --> M["挂起等人工审核"]
```

> **Prime 盘点是特例**：不查规则表，硬编码「账面 ≥10 件且零差异才自动过账」。逻辑很怪 —— 账面 <10 件即使零差异也要人工审核。

**Rescan（重盘）的三种自动过账策略**（都硬编码用 `user_id = 3` = WMS System）：

| 方法 | 行 | 条件 |
|---|---|---|
| `autoApplyRescansIfNeeded()` | 129 | 全部重盘完成 **且 差异总和 == 0** → 全部过账 |
| `applyRescansWithNoVariance()` | 158 | 全部重盘完成 → 只过账**零差异**的那些 |
| `applyRescansIfNeeded()` | 186 | 全部重盘完成 且 **重盘总量 + 未盘库存 == 三个月流水推算的最大可能库存** → 全部过账 |

第 3 种最有意思，它调 `inventoryAdjustmentManager->calculateCanMaxAddQty()` —— 用流水反推理论库存上限做交叉验证。

### 5.4 HCC（ASN 收货抽盘）

见 3.2。要点：
- **只有 `handling_unit_id = 1`（按 SKU）的 ASN 才抽盘**（按箱/按托 ASN 不抽）
- 随机 **10%** 明细（`array_rand`，`ceil(total × 0.1)`）
- 双重开关：仓库级 `getWarehouseCycleCountTriggers()`（外部 App 配置）+ `warehouse.inventory_days !== null`
- 盘的对象是「该明细上架产生的所有 inventory」

### 5.5 LCC（库位盘点）

`CycleCountManager` 是最简单的一个。**关键在条码长度识别**（`getScannedObject()` L57-92）：

```php
switch (strlen($barcode)) {
    case 6:  case 10:            // 6位 或 10位 → SKU（10位截掉后4位）
        $obj = $sku = $barcode;  break;
    case 9:  case 12:            // 9位 或 12位 → 库位（9位补仓库ID）
        $obj = $location = findOneByBarcode($barcode);  break;
    default:
        error('Barcode must be a valid location or sku');
}
if (!$location && $sku) error('Location must be scanned before scanning SKU.');
```

> ⚠️ **靠条码长度判断类型是脆弱设计**。一旦有 6/9/10/12 位以外的条码规则（或 SKU 恰好 9 位）就会误判。

流程：**先扫库位 → 再逐个扫 SKU（每扫一次 quantity+1）**。这是「逐件计数」模式，不是输入总数。

### 5.6 QCC（季度盘点）

`QuarterlyCycleCountManager`（344 行）+ `QuarterlyCycleCountGroup` / `Run` / `Scan` / `Summary`。走标准盘点生命周期，走 AutoApply。有专门的 `qcc_report`（QCC Variance 差异报表）。

### 5.7 PI 全盘（Physical Count）—— 最复杂的一种

#### 数据结构（4 层）

```
PhysicalCountTask（盘点任务，仓库级）
 └── PhysicalCountSubtask（子任务）
      ├── company_id（单公司）
      ├── PhysicalCountSubtaskCompany（多公司，关联表）
      ├── category（品类）
      ├── PhysicalCountRange（库位范围，可多个）
      └── PhysicalCountGroup（按库位分组）
           └── PhysicalCountScan（初盘）
                └── PhysicalCountRescan（复盘，4 种 type）
PhysicalCountReport（报表）
```

#### Subtask 状态机（11 状态）

`PhysicalCountSubtask.php:17-27`：

```mermaid
stateDiagram-v2
    [*] --> CREATED: 创建子任务
    CREATED --> LOCATION_COMPLETED: 范围内所有库位都盘完<br/>checkCompletion()
    LOCATION_COMPLETED --> VARIANCE_IN_PROGRESS: createVarianceRescans()<br/>生成差异复盘
    VARIANCE_IN_PROGRESS --> VARIANCE_COMPLETED: 差异复盘完成
    VARIANCE_COMPLETED --> AUDIT_IN_PROGRESS: createAuditRescans()<br/>生成审计复盘
    AUDIT_IN_PROGRESS --> AUDIT_COMPLETED
    LOCATION_COMPLETED --> REQUEST_IN_PROGRESS: 人工申请复盘
    REQUEST_IN_PROGRESS --> REQUEST_COMPLETED
    LOCATION_COMPLETED --> RECOUNT_IN_PROGRESS: 重新盘点
    RECOUNT_IN_PROGRESS --> RECOUNT_COMPLETED
    AUDIT_COMPLETED --> APPLIED: 过账
    VARIANCE_COMPLETED --> APPLIED
    REQUEST_COMPLETED --> APPLIED
    RECOUNT_COMPLETED --> APPLIED
    APPLIED --> [*]
```

**Rescan 4 种 type**（`PhysicalCountRescan.php:13-16`）：`variance`（差异）/ `request`（申请）/ `audit`（审计）/ `rescan`（重盘）。

#### 差异复盘触发规则（阶梯容差）★★

**这是全系统最精细的容差规则**。有**两套并存**：

**当前使用：`checkIfNeedRescan()`（L215-241，注释 KAB-1621 "Variance rules for Sunstar Shocks"）**

| 单价 | 账面数量 | 触发复盘的差异阈值 |
|---|---|---|
| **≥ $25** | 任意 | 差异 > 0（零容忍） |
| **≥ $20** | > 1000 | ≥ 3 |
| | > 100 | ≥ 2 |
| | > 50 | ≥ 1 |
| | > 0 | > 0 |
| | ≤ 0 | > 0 |
| **< $20** | > 1000 | ≥ 10 |
| | > 100 | ≥ 5 |
| | > 50 | ≥ 3 |
| | > 20 | ≥ 2 |
| | > 10 | ≥ 1 |
| | > 0 | > 0 |
| | ≤ 0 | > 0 |

**已废弃：`checkIfNeedRescanOriginal()`（L244-277，注释 KAB-1370 "ABCD classes"）** —— 原本是 ABCD 分级（$50/$25/$10 三档），容差更宽松（<$10 时 >1000 件容差 25）。

> ⚠️ 现行规则被改成了**为某一个客户（Sunstar Shocks）定制的口径**，并直接替换了通用规则。所有客户现在都在用 Sunstar 的严格标准。这是明显的产品化缺失。

**额外的强制规则**（L315-316, L370-371）：

```php
if ($this->checkIfNeedRescan($usdCost, $originalQuantity, $variance)
    || ($product->getCompany()->getId() > 1 && $variance > 0))     // ← 第三方客户零容忍
{ 生成复盘 }
```

**即：`company_id > 1`（所有第三方客户）的任何差异都必须复盘**，容差表只对 `company_id = 1`（自营）生效。

#### 审计复盘的免检规则（L354-364）★

```php
$secondLastScan = $scan->getSecondLastScan();
if ($secondLastScan) {
    // 最近两次盘点：不同人 且 数量相同 → 免审计
    if ($secondLastScan->getQuantity() == $quantity && $lastUser != $secondLastUser) {
        continue;
    }
}
```

**「两人独立盘出同一个数就认」** —— 这是很经典的双人盲盘互证逻辑。

#### PI 对其他业务的阻塞

| 被阻塞的操作 | 代码位置 | 粒度 |
|---|---|---|
| **拣货** | `PickGroupRepository::getUnfinished()` L89-92 | 排除有进行中 PI 的**公司**的全部库存 |
| **移库** | `InventoryLogController.php:487-494` `hasActivePhysicalCount(companyId, warehouseId)` | 按公司 + 仓库拦截 |

`checkCompletion()` 里还有个细节（L73-78）：**纯包材库位不计入 PI 应盘范围**（`checkIsPackingMaterialLocation()`）。

### 5.8 盘点过账（Apply）—— 库存实际变更

`InventoryManager` 里 6 个 apply 方法，一一对应 6 种盘点：

| 方法 | 行 | InventoryLog |
|---|---|---|
| `applyProductCycleCountScan()` | 881 | `ADJUSTMENTS` / 12 CYCLE COUNT |
| `applyLocationCycleCountScan()` | 1036 | 同上 |
| `applyPrimeCycleCountScan()` | 1183 | 同上 |
| `applyQuarterlyCycleCountScan()` | 1300 | 同上 |
| `applyHeadwayCycleCountScan()` | 1388 | 同上 |
| `applyPhysicalCountScan()` | 1523 | `ADJUSTMENTS` / 13 PHYSICAL COUNT |
| `applyPhysicalCountRescan()` | 1616 | 同上 |

盘点过账时还会**释放多余的已分配量**（`releaseQtyAllocatedWhenApplyCycleCountScanIfNeeded()` L4436）—— 盘亏后账面量小于已分配量时必须回滚分配。

盘点差异为负（盘亏）时可能新建 inventory 记录（`createNewInventory()` L1163）。

---

## 第 6 章 库内作业域

### 6.1 库内移库（Inventory Transfer）★

路由 `multi_transfer`（`ToolBundle/Controller/InventoryLogController.php:361`）。

**两阶段移库模型**：

```mermaid
flowchart TD
    A["填移库单<br/>（多行：fromLocation + SKU + qty）"] --> B["扫 mobile 类型库位<br/>（作为周转载具）"]
    B --> C{"库位 type == 'mobile'?"}
    C -- 否 --> C1["拦截：Invalid mobile location"]
    C -- 是 --> D["逐行校验"]
    D --> E{"源库位 type ∈<br/>{receiving, working, testing}?"}
    E -- 是 --> E1["拦截：Do not allow to<br/>transfer items from<br/>{type} location"]
    E -- 否 --> F{"该公司在本仓<br/>有进行中 PI?"}
    F -- 是 --> F1["拦截：Cannot transfer SKU<br/>with active Physical Count"]
    F -- 否 --> G{"inventory.condition == 1?"}
    G -- 否 --> G1["拦截：Can not transfer SKU<br/>with condition is not new"]
    G -- 是 --> H{"qty > 0 且<br/>qty <= availableQty?"}
    H -- 否 --> H1["拦截：System unable to move<br/>requested quantity...<br/>(可能被订单/调拨/VAS占用)"]
    H -- 是 --> I{"非虚拟SKU：<br/>该库位该SKU<br/>有多个有效期?"}
    I -- 是 --> I1["拦截：Product has multiple<br/>expiration dates<br/>→ 联系主管"]
    I -- 否 --> J["★ 阶段1：移到 mobile 位<br/>InventoryLog: MOVE FROM / 1"]
    J --> K["建 TransInventoryPutAwayRun<br/>+ TransInventoryPutAway"]
    K --> L["★ 阶段2：上架<br/>multi_trans_putaway_scan<br/>跑上架推荐算法<br/>扫目标库位"]
    L --> M{"批次合法?<br/>allowTransferInventory()"}
    M -- 否 --> L
    M -- 是 --> N["InventoryLog: MOVE TO / 1<br/>Activity:<br/>TRANS_INVENTORY_PUT_AWAY"]
    N --> O["finish → run.endTime"]
```

**关键约束汇总**（这些是移库的全部业务规则）：

| # | 约束 | 理由 |
|---|---|---|
| 1 | 必须经过 `mobile` 类型库位中转 | 保证移库过程中库存可见、可追溯 |
| 2 | 源库位不能是 `receiving`/`working`/`testing` | 这些位的货有专门流程（收货/作业/待检），不能走通用移库 |
| 3 | 只能移 `condition = 1`（全新） | 其他品质走 QA/处置流程 |
| 4 | 数量必须 ≤ `availableQty`（扣已分配/hold/冻结） | 不能挪走别人占的货 |
| 5 | 该公司在该仓不能有进行中 PI | 全盘期间账面锁定 |
| 6 | 非虚拟 SKU：**同库位同 SKU 只能有单一有效期** | FEFO 完整性，多有效期时禁止操作并要求上报 |
| 7 | 目标库位必须通过批次 critical 属性比对 | 批次隔离 |
| 8 | 用户不能有未完成的移库上架任务 | 强制串行，防止半途而废 |

**另有 `PositionAssignmentType`**（`doing != 'transfer'` 时的表单）—— 库位分配/调整功能。
**另有 `trans_to_mobile_location`** 路由 —— 只做阶段 1。

**其他移库入口**：
- `ContainerTransfer`（拣货车交接）
- `LtlContainerTransfer`
- `TransContainerPutAway` / `TransContainerPutAwayRun`（整容器移库）
- `MovingSchedule`（`2020_07_31_create_moving_schedule.sql`，计划性搬库）
- `CartonMoveLog`（整箱移动日志）
- `InventoryManager::transferReturnGaylordInventory()` L2000（Gaylord 大箱专用）

### 6.2 补货（Replenishment）★

`ReplenishmentBundle/Util/ReplenishmentManager.php`（297 行）。

**核心概念：高位 → 低位补货**（`TYPE_HIGHTOLOW`，另有 `TYPE_LOWTOHIGH` 但代码里未见使用）。

**高低位分界线硬编码**（L67）：

```php
$pickLocationLowLevel = 170; // cm  ← location.top_height 阈值
```

**补货量计算算法**（`createReplenishments()` L57-187）：

```mermaid
flowchart TD
    A["按仓库 + SKU 取出货速率<br/>getShipOutRate()"] --> B["qtyShipout =<br/>shipout_rate × average_day_type"]
    B --> C{"qtyShipout < minimumQty?"}
    C -- 是 --> C1["跳过该 SKU"]
    C -- 否 --> D["averageQty = ceil(shipout_rate)<br/>safetyQty = averageQty × 5<br/>suggestMoveQty = averageQty × 10"]
    D --> E{"该 SKU 是 FEFO?<br/>(lot_category = 4)"}
    E -- 是 --> E1["★ 跳过<br/>FEFO 商品不做补货"]
    E -- 否 --> F["getPickInventories(<br/>subtractFrozen=true)<br/>按 FIFO/FEFO 顺序取库存"]
    F --> G["遍历库存，按 top_height 分类：<br/>index==0 且 top_height>170 且 qty>0<br/>→ firstHighInv（补货源）<br/>找到 high 后所有 top_height<=170<br/>→ lowInvs[]（补货目标）"]
    G --> H{"firstHighInv 存在?"}
    H -- 否 --> H1["不生成补货任务"]
    H -- 是 --> I["highInvQty = qty - qtyAllocated<br/>replenishmentQty =<br/>min(highInvQty, suggestMoveQty)"]
    I --> J["按巷道找拣货分区<br/>getPickAssignmentByAisle()"]
    J --> K{"lowInvs 为空?"}
    K -- 是 --> K1["建「任意库位」补货任务<br/>（无明细）"]
    K -- 否 --> L["asort(lowInvs) 按现存量升序<br/>（最空的位先补）"]
    L --> M["逐个低位算可补量：<br/>capacityQty = getCapacityQty()<br/>canMoveQty =<br/>capacityQty - lowInvQty<br/>recommendQty =<br/>min(剩余需补, canMoveQty)"]
    M --> N["建 Replenishment（头）<br/>+ ReplenishmentDetail（每个低位一条）"]
    K1 --> O["status = CREATED"]
    N --> O
```

> ⚠️ **两处逻辑被注释掉了**：
> - L135-137：`if ($lowQty > $safetyQty) continue;` —— **安全库存判断被禁用了**。现在只要有高位库存就补，不管低位是否够。
> - L180-183：剩余量补到「任意库位」的兜底任务被禁用。

**`getCapacityQty()` 库容计算（L252-296）—— 全系统唯一按体积算容量的地方**：

```
库位容积 = width × depth × height（cm³）
本 SKU 单件体积 = product.length × width × height
库位已占体积 = Σ(该库位所有 active/frozen 库存的 product 体积)
              ★ 注意：只按「品类体积」求和，没有乘各自的数量！
剩余容积 = 库位容积 - 已占体积
可放件数 = ceil(剩余容积 / 单件体积)
```

> ⚠️ **这里有 bug**（L279-287）：`$ptCapacity += $lengthPt*$widthPt*$heightPt;` 只累加了单件体积，**没有乘 `$each->getQuantity()`**。所以库位「已占体积」被严重低估，`canMoveQty` 会偏大。

**Replenishment 状态**（`Replenishment.php:12-19`）：`CREATED` / `IN PROGRESS` / `COMPLETED` / `SKIP` / `OBSOLETED`。

**每日作废机制**（`ObsoleteUnfinishedReplenishment()` L36-52）：跑批把当日未完成的补货单标 `OBSOLETED`，第二天重新生成。**补货任务是「日清」的**。

**执行侧**（`InventoryManager`）：
- `replenishmentFrom(Replenishment)` L505 —— 高位拣出
- `replenishmentTo(Replenishment, $replenishmentTo)` L542 —— 低位放入
- `ReplenishmentTo` 实体记录实际放入的位

**依赖分析工具**：`ReplenishmentBundle/Util/Analysis/ExponentialMovingAverage`（指数移动平均）—— 用于出货速率预测。

### 6.3 SKU Finder（找货）

`ToolBundle/Util/SkuFinderManager.php`（102 行）+ 3 张表：

| 实体 | 作用 |
|---|---|
| `SkuFinderProduct` | 待找的 SKU |
| `SkuFinderLocation` | 建议查找的库位列表 |
| `SkuFinderException` | 找货异常 |

找货过程会触发 SFCC 盘点（`fromSkuFinder = true` 的 ProductCycleCountScan）。

### 6.4 Product Locator（商品定位）

`ToolBundle/Util/ProductLocator.php`（150 行）+ `ProductLocatorGroup` / `ProductLocatorRun`。有 Behat 测试（`features/tools/product_locator.feature`）。

### 6.5 Put Back（放回）

`ToolBundle/Entity/PutBack.php`，路由 `put_back`。用于把临时取出的货放回原位。

### 6.6 组装/拆解（Assembly / Disassembly）

`InventoryManager::inventoryAssemblyDisassembly()` L2855（235 行，最长的方法之一）：

```
参数：bundleSku, bundleQty, basics[], locationId, userId,
      objectType, objectId, traceId, handlingUnitId, action
```

**组装**：扣减 basics（组件），增加 bundle（成品）
**拆解**：扣减 bundle，增加 basics —— `InventoryLog: ASSEMBLY / 21 DISASSEMBLY (component)`

相关：`Assemble` / `AssembleGroup` / `AssembleRun` / `AssembleManager`(728行) / `AssembleFactory`
WOP 侧：`createAssembledWOPBundle()` L2554 / `subtractAssembledWOPBundle()` L2617 / `subtractAssembledWOPBasic()` L2392

### 6.7 重贴标（Relabel）

`ShippingBundle/Entity/Relabel.php` + `RelabelController` + `InventoryManager::updateInventoryForRelabel()` L4844。
VAS 场景：`subtractRelabelProductByVAS()` L2796。
`InventoryLog: RELABEL` / `Activity: EVENT_RELABEL`。

### 6.8 处置（Dispose）

`InventoryManager::dispose()` L576 / `updateInventoryForDispose()` L4771。
`InventoryLog: DISPOSE / 22`，默认 condition 变为 `DISPOSAL`(7)。

### 6.9 其他库内工具

| 功能 | 实体/路由 |
|---|---|
| Door Scan（月台扫描） | `Door` / `DoorScan` / `doors` |
| Carrier Pickup（承运商提货） | `CarrierPickup` / `CarrierPickupTimes` |
| Count Assignment（盘点分工） | `CountAssignment` / `count_assignment` |
| Team / Timesheet / TimeClock | 人力管理 |
| Equipment（设备） | `Equipment` / `EquipmentCheck` / `EquipmentMaintenance` / `EquipmentType` |
| Remeasure（重新量尺） | `Remeasure` |
| Hot Products（热销品） | `hot` 路由 |
| Restriction（限制） | `Restriction` 实体 |

---

## 第 7 章 库存调整与审批

### 7.1 调整入口

| 方法 | 行 | InventoryLog | 场景 |
|---|---|---|---|
| `adjust(InventoryLog $log, $extraInfo)` | 642 | `ADJUSTMENTS` / 1 | 手工调整 |
| `deduct($inv, $qty, $shipment, $user, ...)` | 605 | `ADJUSTMENTS` / 1（可传） | 扣减 |
| `dispose($inv, $qty, ...)` | 576 | `DISPOSE` / 22 | 处置 |
| `incompleteShipmentPickGoBack()` | 1786 | `ADJUSTMENTS` / 20 | 未完成拣货回库 |
| `updatePackMaterialQuantity()` | 1763 | `ADJUSTMENTS` / 18 | 包材扣减 |
| 盘点过账 | 见 5.8 | `ADJUSTMENTS` / 12 或 13 | 盘点差异 |

### 7.2 财务审批流

`InventoryAdjustmentRequest`（`ToolBundle/Entity/InventoryAdjustmentRequest.php:12-16`）：

```mermaid
stateDiagram-v2
    [*] --> REQUESTED: 提交调整申请
    REQUESTED --> PENDING: 待财务审批<br/>（|qty| > APPROVAL_QTY=5）
    REQUESTED --> APPROVED: 小额自动通过<br/>（|qty| <= 5）
    PENDING --> APPROVED: 财务批准<br/>FinanceApproveInventoryAdjustment()
    PENDING --> REJECTED: 财务驳回
    APPROVED --> [*]
    REJECTED --> [*]
```

**关键阈值**：`const APPROVAL_QTY = 5;` —— 注释 "large than this value should let Finance approval"。**调整量超过 5 件必须财务审批**。

执行方法：`InventoryManager::FinanceApproveInventoryAdjustment($data)` L6006。

### 7.3 调整量合理性交叉验证 ★

`InventoryAdjustmentManager`（`ToolBundle/Util/InventoryAdjustmentManager.php`）用**三个月流水反推理论库存上限**，防止盘盈过头：

**`calculateCanMaxAddQty()`（L37-56）—— 只算入库来源**

```
基线 = 3个月前最接近的 inventory_log.product_qty_after
     （SQL: WHERE product_id AND warehouse_id AND condition_id=1
              AND create_time >= 3个月前 ORDER BY create_time ASC LIMIT 1）
+ 3个月内 headway_put_away 累计（ASN 上架）
+ 3个月内 go_back_put_away 累计（回库上架，condition_id=1）
+ 3个月内所有扣减（负数）
= 理论最大可加数量
```

**`calculateCanMaxAddQtyForCC()`（L63-82）—— 算所有增减**

```
基线 + 3个月内所有增加 + 3个月内所有减少 = 理论最大
```

这个值被 `AutoApplyManager::applyRescansIfNeeded()`（L212-213）用作重盘自动过账的判据。

---

## 第 8 章 业务类型总表

### 8.1 入库业务类型

| # | 业务类型 | 单据 | 上架 Run | InventoryLog | 是否跑库位推荐 |
|---|---|---|---|---|---|
| 1 | ASN 普通收货上架 | `Headway`(type=1) / `AppWmsAsn` | `HeadwayPutAwayRun` | `RECEIPTS` / 17 TESTING | ✅ |
| 2 | ASN 越库上架 | `Headway`(type=2) | `HeadwayPutAwayRun` → `HeadwayXdockPutAway` | 走 `XdockInventoryManager` | ❌ |
| 3 | 加回（Add Back） | — | `GoBackPutAwayRun`(addBack) | `ADJUSTMENTS` / 14 | ✅ |
| 4 | 未完成拣货回库 | `ShipmentIncompletePick` | `GoBackPutAwayRun`(shipmentAddBack) | `ADJUSTMENTS` / 20 | ✅ |
| 5 | 客户退货 | `ReturnDetail` | `GoBackPutAwayRun`(return) | `RETURNS` / 21 或 15 | ✅ |
| 6 | 供应商退货 | — | `GoBackPutAwayRun`(vendorReturn) | `RETURNS` / 16 | ✅ |
| 7 | 质检后上架 | `QATasks` | `QAPutAwayRun` | `RECEIPTS` / 9 TRANSIT | ✅ |
| 8 | 移库上架 | — | `TransInventoryPutAwayRun` | `MOVE TO` / 1 | ✅ |
| 9 | 工单回库上架 | `WorkOrderPlan` | `WOPPutAwayRun` | `CARTON/PALLET PICK` / 6 DISASSEMBLY | ✅ |
| 10 | 容器上架 | `NestedContainer` | `TransContainerPutAwayRun` | — | — |
| 11 | 补货放入 | `Replenishment` | `ReplenishmentTo` | `REPLENISHMENT`（旧）| ❌（目标位已定） |

### 8.2 出库业务类型

| # | 业务类型 | 单据 | 拣货策略 | 分配类型 | InventoryLog |
|---|---|---|---|---|---|
| 1 | 普通 B2C 订单 | `Order` → `Shipment` | 规则引擎决定（17 种） | 1 ORDER | `SHIPMENTS` / 1 |
| 2 | 重发（Reship） | `Shipment.isReship` | 同上 | 1 ORDER | `SHIPMENTS` / 7 RESHIP |
| 3 | FBA 发货 | `WorkOrderPlan`(FBA) | `wave` | 2 WOP | `SHIPMENTS` / 2 或 `CARTON/PALLET *` / 2 |
| 4 | 仓间调拨 | `WorkOrderPlan`(TRANSFER) / `AppWmsTransfer` | `transfer` | 2 WOP | `SHIPMENTS` / 3 |
| 5 | B2B 出货 | `WorkOrderPlan`(B2B) / `BulkShipment` | `ltl` | 2 WOP | `CARTON/PALLET SHIP` |
| 6 | 组装工单 | `WorkOrderPlan`(ASSEMBLY) | `wave` | 2 WOP | `SHIPMENTS` / 5 + `ASSEMBLY` |
| 7 | Dragonboat | `WorkOrderPlan`(DRAGONBOAT) | `wave` | 2 WOP | `SHIPMENTS` / 4 |
| 8 | 越库出货 | `WorkOrderPlan`(XDOCK) | — | — | `XdockPick` |
| 9 | 增值服务 | `VasTask` / `AppWmsVas` | `wave` | 3 VAS | `CARTON/PALLET PICK` / 19 |
| 10 | 补货取出 | `Replenishment` | — | — | `REPLENISHMENT PICK`（旧） |
| 11 | 报废/处置 | `QAScrap` / — | — | — | `QA TEST` / 10 或 `DISPOSE` / 22 |
| 12 | 机器人拣货 | `Shipment` + AMR | 任意 | 1 ORDER | `SHIPMENTS` / 1 |
| 13 | Wayfair | `WayfairFinalScan` | `wayfair` | 1 ORDER | `SHIPMENTS` / 1 |

### 8.3 盘点业务类型

见 5.1 表。

### 8.4 库内业务类型

| # | 业务类型 | 入口 | InventoryLog |
|---|---|---|---|
| 1 | 库内移库（2 阶段） | `multi_transfer` | `MOVE FROM` / 1 + `MOVE TO` / 1 |
| 2 | 容器移库 | `TransContainerPutAway` | — |
| 3 | 补货（高→低） | 定时任务 | `REPLENISHMENT` |
| 4 | 组装 | `AssembleRun` | `ASSEMBLY` |
| 5 | 拆解 | `inventoryAssemblyDisassembly(action=disassembly)` | `ASSEMBLY` / 21 |
| 6 | 重贴标 | `Relabel` | `RELABEL` |
| 7 | 处置 | `dispose()` | `DISPOSE` / 22 |
| 8 | 手工调整 | `adjust()` | `ADJUSTMENTS` / 1 |
| 9 | 冻结/解冻 | `freeze()` / `updateStatus()` | — （只改 status） |
| 10 | 放回 | `PutBack` | — |
| 11 | 找货 | `SkuFinder` | 触发 SFCC |
| 12 | 计划搬库 | `MovingSchedule` | — |

---

## 第 9 章 认知要点与坑

### 9.1 必须先理解的 8 个核心事实

1. **拣货不扣库存，打包才扣。** 拣货是「移库到拣货容器位」（`InventoryManager::pick()` L352），真正扣减在 `subtractShipmentPickOnPack(Pack)` L1705。所以在途库存全程可见。做库存报表时必须明确口径包不包含拣货车上的货。

2. **四层库存必须同步。** 任何库存动作要同时改 `inventory` / `lot_inventory_v2` / `warehouse_inventory` / `lot_warehouse_inventory`。这是最容易产生数据不一致的地方，代码里有专门的 `LotLog` / `LotTransactionLog` / `LotException` 表在追这类问题（`PickManager.php:2300-2310` 有专门的对账日志）。

3. **`inventory_log.type + subtype_id` 是业务类型的唯一权威口径。** 不要用 `location.type`、`shipment.picking_strategy` 或别的字段推断业务类型。

4. **`location.type` 和 `storage_type` 是两个正交维度。** type = 功能用途（13 种），storage_type = 物理形态（9 种）。日常运营讲的「库位类型」通常指前者，库容统计讲的指后者。

5. **上架推荐是「找同款货已在的位」，不是「找空位」。** 主推荐只查 `qty > 0 AND status = active` 的库存记录，二次推荐查 `status = INACTIVE`（曾放过、已清空）。**系统从不主动推荐从未放过该 SKU 的空位** —— 那种情况只能人工扫。

6. **出库顺序优先级：FEFO > FRFO > FIFO，次级永远按库位层高升序。** FEFO 靠 `lot_category_product.category = 4`，FRFO 靠外部 App 的公司级配置 `getReturnFirstPickConfig()`。

7. **盘点只覆盖 `condition ∈ {1,2,3}` 且 `location.type = picking` 且非中国仓（3/4/5）的库存。** 其他所有库存永远不会被自动盘点。

8. **拣货策略有两条互斥决策路径。** 7 个特定仓库（12/13/16/43/46/47/51）纯规则引擎；其他仓规则引擎结果会被 5 段硬编码覆盖。

### 9.2 已发现的代码级问题（按严重度）

| # | 严重度 | 问题 | 位置 |
|---|---|---|---|
| 1 | 🔴 高 | **`getFirstMatching()` 裸字符串拼接 SQL**（productIds / categoryIds / weight / size 全部未参数绑定），有注入面 | `PickStrategyRuleRepository.php:76-135` |
| 2 | 🔴 高 | **补货库容计算漏乘数量**：`$ptCapacity += 体积` 没乘 `getQuantity()`，导致已占体积严重低估、可补量偏大 | `ReplenishmentManager.php:279-287` |
| 3 | 🔴 高 | **`Location::TYPE_RECEIVE` 常量不存在**（Location 里只有 `TYPE_RECEIVING`），PHP 7 下访问未定义类常量会 Fatal Error | `InventoryRepository.php:1309, 1363`；`InventoryLogController.php:2677` |
| 4 | 🟠 中 | **补货安全库存判断被注释掉了**：`if ($lowQty > $safetyQty) continue;` 失效，现在无条件补货 | `ReplenishmentManager.php:135-137` |
| 5 | 🟠 中 | **PI 差异容差被改成单客户定制口径**（Sunstar Shocks, KAB-1621）并替换了通用的 ABCD 分级规则，所有客户都在用最严标准 | `PhysicalCountManager.php:215-277` |
| 6 | 🟠 中 | **`Area::getType()` 从第一个 Location 反推**，Area 下混放不同 type 库位时显示错误 | `Area.php:108-115` |
| 7 | 🟠 中 | **LCC 靠条码长度（6/9/10/12）判断 SKU vs 库位**，脆弱 | `CycleCountManager.php:57-92` |
| 8 | 🟠 中 | **未配虚拟条码的库位会被排到最先拣**（LEFT JOIN + NULL 升序最前） | `PickGroupRepository.php:82, 94` |
| 9 | 🟠 中 | **HeadwayPutAway 一律写 subtype 17 TESTING**，美国仓 ASN 上架流水也是 TESTING，报表口径失真 | `InventoryManager.php:400-401` |
| 10 | 🟡 低 | **`subtype_id = 21` 在注释里有两个含义**（DISASSEMBLY component / RETURN） | `InventoryLog.php:47`, `InventoryManager.php:441` |
| 11 | 🟡 低 | **`createPicks()` 里 `$quantityNeeded -= $invQty`** 减的是全部可用量而非实际分配量，结果侥幸正确但语义不对称 | `PickManager.php:2296` |
| 12 | 🟡 低 | **`$shiprment` 拼写错误的变量**（VAS 拣货分支），运行到会 undefined variable | `InventoryManager.php:266` |
| 13 | 🟡 低 | **`storage_type` 6-9（Small/Medium/Large Bin, Shelf）只存在于注释**，迁移文件里没有 seed | `CapacityController.php:46` vs `2021_05_07_*.sql` |
| 14 | 🟡 低 | **两套 WOP client 常量并存**（字符串 FBA/B2B/... + 数字 1-5） | `WorkOrderPlan.php:40-51` |
| 15 | 🟡 低 | **多处硬编码 `user_id = 3`（WMS System）和 `handlingUnit id = 1`** | `AutoApplyManager.php:145,169,214`；`InventoryManager.php:393` |
| 16 | 🟡 低 | `PickManager::getNextPickGroup()` 里有个空的 `if ($pickGroup) { }` 块和 `//TODO jerryz for new rule` | `PickManager.php:852-861` |

### 9.3 仓库差异化硬编码清单（做多仓产品化必须先解决）

| 仓库 ID / Code | 差异逻辑 | 位置 |
|---|---|---|
| 12, 13, 16, 43, 46, 47, 51<br/>(ABE1/SMF1/MDW1/ONT5/SMF2/CHS1/CHS2) | 拣货策略只信规则引擎，跳过所有硬编码分支 | `PickManager.php:2551` |
| 2 (Southaven/MS) | 上架无库位相邻层限制 | `PutAwayV2Manager.php:474` |
| 3, 4, 5 (中国仓) | 不执行 freeze / 不触发 PCC | `InventoryManager.php:137-139` |
| 4, 5 | Go Back 走不同分支 | `GoBackController.php:295` |
| PA | 库位条码额外格式（Level 转字母 A-E） | `Location.php:239-255` |
| SZ, NB | WOP 拣货按 `destination_warehouse_id` 过滤库位 | `PickManager.php:2232-2235` |
| 非 CN 仓 | 包材不建 pick | `PickManager.php:2214` |

### 9.4 公司/客户差异化硬编码清单

| 条件 | 差异逻辑 | 位置 |
|---|---|---|
| `companyId = 1` | 自营，拣货策略走 hasPrepacked 分支；PI 差异走容差表 | `PickManager.php:2597-2608`；`PhysicalCountManager.php:316` |
| `companyId > 1` | 第三方，**PI 任何差异都要复盘**（零容忍） | `PhysicalCountManager.php:316, 371` |
| `companyId ∈ {2862, 2875}` | 有包材分类时不建 pick | `PickManager.php:2214` |
| `isManageInventoryByProductAndExtraLotAttr(companyId)` | 库存按 SKU + ASIN + FNSKU + 装箱数 四维隔离 | `PickManager.php:2405-2414` |
| `getReturnFirstPickConfig(companyId)` | 启用 FRFO 退货优先出库 | `PickManager.php:2426` |

### 9.5 商品级硬编码

| SKU / 值 | 含义 | 位置 |
|---|---|---|
| `211754` | `SHRINK_WRAP_SKU`，包材是这个 SKU 时策略强制 `shrink_wrap` | `Shipment.php:62`, `PickManager.php:2612` |
| `224597` | 插页 SKU 白名单（其他插页会把预包装策略降级） | `PickManager.php:2621` |
| category `779`, `780` | 包材品类，移入 packing 区免限制 | `PutAwayV2Manager.php:496` |
| 重量 `> 50` | 触发 `heavy` 策略（单位应为磅） | `PickManager.php:2589, 2603` |
| `top_height > 170` cm | 补货高低位分界 | `ReplenishmentManager.php:67` |
| `aisle < 800` | 上架推荐的巷道上限 | `InventoryRepository.php:1133, 1180` |
| `APPROVAL_QTY = 5` | 库存调整财务审批阈值 | `InventoryAdjustmentRequest.php:16` |

### 9.6 外部依赖（`GaatuAppClientService`）—— 配置在代码外

`CoreBundle/Util/App/GaatuAppClientService.php`（764 行）是对外部 ShipSage App 平台的 HTTP 客户端。**以下业务规则不在 WMS 数据库里，在外部服务的配置中**：

| 方法 | 控制什么 |
|---|---|
| `getWarehouseCycleCountTriggers($warehouseId)` | **仓库级盘点触发总开关**（关掉则拣空/收货都不触发盘点） |
| `getReturnFirstPickConfig($companyId)` | **FRFO 退货优先出库开关** |
| `getProductSerialNumber([])` → `configuration.requires_serial_number_scan` | **需扫序列号的 SKU 名单** |
| `getPackingInserts($companyId, $siteId, $sku)` | **包装插页配置**（影响策略降级） |
| `isManageInventoryByProductAndExtraLotAttr($companyId)` | **多维库存隔离开关** |
| `getScheduledFinishTime('cc', $warehouse, ...)` | 盘点预期完成时间 |

> ⚠️ **排查「为什么这个订单走了这个策略」/「为什么没触发盘点」时，光看 WMS 库是不够的，必须同时查 App 平台的配置。**

### 9.7 建议的下一步了解顺序

如果要继续深入，建议按这个顺序读代码：

1. **`InventoryManager::transfer()`**（L1809-2000，191 行）—— 所有库存移动的最底层实现，四层库存同步的真相都在这里
2. **`LotV2Manager::updateLot()`** —— 批次创建/合并/拆分逻辑，理解 `lot` 表怎么长出来
3. **`InventoryManager::createInventoryLog()`**（L704-844）—— 流水写入的完整参数含义（14 个参数）
4. **`PickV2Manager`**（2083 行）—— 新一代拣货（整托/整箱拣货、POD 拣货），是未来方向
5. **`DistributeManager`**（2155 行）—— WOP 分货算法，本文未展开
6. **`app/config/services.yml`** + `parameters.yml.dist` —— 确认哪些阈值是可配置参数而非硬编码

---

## 附录 A：实体清单（按域）

### CoreBundle（114 个，节选关键）

**主数据**：`Warehouse` / `Area` / `Location` / `LocationVirtual` / `StorageType` / `Category` / `Product` / `Company` / `Factory` / `HandlingUnit` / `ProductMaterial` / `ProductCustomerCode`

**库存**：`Inventory` / `WarehouseInventory` / `InventoryAllocation` / `InventoryLog` / `InventoryLogSubtype` / `InventoryConditionType` / `ProductConditionHistory`

**批次**：`LotV2` / `Lot` / `LotInventoryV2` / `LotInventory` / `LotWarehouseInventory` / `LotCategory` / `LotCategoryDetail` / `LotCategoryProduct` / `LotActionType` / `LotReference` / `LotReferenceV2` / `LotLog` / `LotTransactionLog` / `LotException`

**容器/载具**：`Container/{Container,Bin,Cart,Shelf,Tote,ToteCart,NestedContainer,ContainerRange}` / `Pallet` / `PalletDetail` / `PalletNumber(Range)` / `Carton` / `CartonDetail` / `CartonLtl` / `CartonNumber(Range)` / `CartonMoveLog` / `GaylordBarcode(Range)` / `StowTagBarcode(Range)` / `SerialNumber(Range)` / `ToteBarcode` / `ToteCartSize` / `RfidLabel` / `FNSKU`

**出库**：`Order` / `Shipment` / `ShipmentDetail` / `ShipmentExt` / `ShipmentExtToteCartSize` / `ShipmentInterception` / `BulkShipment` / `BulkShipmentDetail` / `BulkShipmentPreparation` / `BulkShippingPlan` / `ErpShipmentDetail` / `ShippingService` / `ShippingServicePackage` / `ShippingWay`

**策略**：`PickingStrategy` / `PickingStrategyType` / `PickingStrategyWarehouse`

**工单/VAS**：`WorkOrderPlan` / `WorkOrderPlanItem` / `WorkOrderPlanItemDetail` / `WorkOrderPlanAttachment` / `WorkOrderPlanXdockItem(Detail)` / `VasTask` / `VasTaskItem` / `VasTaskItemDetail` / `VasManifest` / `AppWmsVas` / `AppWmsVasItem` / `AppWmsVasItemDetail` / `AppWmsVasActionResult`

**调拨**：`AppWmsTransfer` / `AppWmsTransferItem` / `AppWmsTransferItemDetail`

**越库**：`XdockInventory` / `XdockConsolidatedInventory` / `XdockCarton` / `XdockCartonDetail` / `XdockPick` / `XdockPickRun` / `XdockSerialNumber(Range)`

**其他**：`Equipment*` / `TimeClock` / `Remeasure` / `Restriction` / `HeadwayPalletizingLog` / `PackingStandardDetail` / `AsnContainerSize` / `CommonAttachment` / `CommonFeedback` / `CommonStatus` / `CommonType` / `UserNotifyConfig` / `AppWmsStowTag`

### ReceivingBundle（43 个）/ ShippingBundle（48 个）/ ToolBundle（50 个）/ ReplenishmentBundle（4 个）

见第 3、4、5、6 章正文列举。

---

## 附录 B：本文的确定性标注

| 结论 | 依据 | 确定性 |
|---|---|---|
| 13 种 location.type / 14 种 area.type | 实体常量 | ✅ 代码确证 |
| storage_type 1-5 及名称 | 迁移文件 seed | ✅ 代码确证 |
| storage_type 6-9 | 仅 CapacityController 注释 | ⚠️ 需查库确认 |
| headway_type 1=普通 / 2=Xdock | 从 `getId() == 2` 分支 + 迁移默认值推断 | ⚠️ 需查 `headway_type` 表确认 |
| lot_category 3=FIFO / 4=FEFO | `LotV2Manager.php:2317` 注释 + `in_array([3,4])` | ✅ 高置信 |
| inventory_log subtype 1-22 | `InventoryLog.php:16-70` 注释 | ⚠️ 注释可能滞后，建议查 `inventory_log_subtype` 表核对，尤其 21 |
| AppWmsAsn 状态 1/3/4 语义 | 从 `AsnManager::refreshStatus()` 反推 | ⚠️ 完整状态集需查库 |
| 补货高低位分界 170cm | 代码硬编码 | ✅ 代码确证 |
| PI 容差表 | `checkIfNeedRescan()` | ✅ 代码确证（但注意有废弃的第二版） |
| 外部 App 配置项清单 | `GaatuAppClientService` 方法名 | ✅ 方法存在；⚠️ 实际返回值需查 App 端 |
| 仓库 ID → 仓库名映射 | 仅 `PickManager.php:2551` 注释 | ⚠️ 需查 `warehouse` 表确认 |
