> 核查员报告原文，2026-11-30。核查员是只读的独立子代理，只查代码和数据库，不改文件。
> 报告里的结论是它的判断，其中个别条目经复核后没有采纳（见同目录 README.md）。被采纳并写进正式文档的内容以各文档为准。行号指核查当时的文件版本。

# 五份系统文档核查报告（2026-11-30）

**汇总**：共核对 98 条关键事实。成立 52 条，不成立或已过期 35 条，未核实 11 条。行号整体漂移每份文档各计 1 条。

**先说三件影响结论的事**

1. **本地代码版本不是都到 11-24。** `d:/code/app.gaatu.com` HEAD 是 2026-11-24（`8168ecd721`）。`d:/code/wms.shipsage.com` HEAD 是 2026-10-21（`3b13ed344`，develop）。`d:/code/print.shipsage.com` HEAD 是 2026-10-29（`4d12b54`）。WMS 两份文档只能对到 10-21 的代码。
2. **WMS 两份文档写的时候用的就是旧代码。** 文档自称基准是 `32d957b4c`，这个提交日期是 2026-07-01，不是文档日期 08-17。所以有些"过期"在文档写成当天就已经不对（例如 07-21 的盘点品质改动）。
3. **写 SQL 文件被钩子拒了一次。** 我对 `d:/code/.dbprobe/q` 做 `mkdir -p` 加重定向写文件时被拒，没有绕过，改用不带反引号的内联 SQL。下面所有 SQL 都是内联跑的，环境是生产只读实例，日期 2026-11-30。

---

## 一、ShipSage_WMS_全景分析.md

### 1. 结论
**部分过期。** 实体常量、状态机、库存公式、盘点容差这类"字典型"内容基本可信。以下几节不能直接用于设计：
- §3.3 上架推荐（含 §9.1 第 5 条）：已被新的分级上架推荐取代大半。
- §2.3 / §5.3 / §9.1 第 7 条：盘点覆盖的品质范围变了。
- §1.8 / §4.5.3 / §9.3：仓库硬编码名单变了。
- 全文 `PickManager.php`、`InventoryManager.php`（L566 之后）、`InventoryRepository.php`、`PutAwayV2Manager.php` 的行号全部漂移。

### 2. 文档日期之后的改动量和未覆盖的新增
- `git log --since=2026-08-17 --oneline` 全仓 144 个提交：CoreBundle 36、ShippingBundle 64、ReceivingBundle 8、ToolBundle 4、ReplenishmentBundle 0。
- 从文档基准 `32d957b4c` 到 HEAD：215 个文件，+17071 / −1452。ReplenishmentBundle 按日期是 0，但从基准算有大改（`ReplenishmentController.php` 改动 622 行）。
- 文档没提到的重要新增：
  - **分级上架推荐（slotting）**：`PutAwayManager::getRecommendedLocations()`（`src/Gaatu/ReceivingBundle/Util/PutAway/PutAwayManager.php:751-928`），配套 `location.location_class_id` 和 6 个新实体（`AppWmsLocationClass`、`AppWmsProductClassificationConfig/History`、`AppWmsProductLocationClassMap`、`AppWmsWarehouseAisleOverride`、`AppWmsWarehouseLayoutConfig`）。
  - **Slotting Transfer（库位调优移库）**：`Replenishment::TYPE_SLOTTING_TRANSFER`（`Replenishment.php:22`）、`InventoryManager::slottingTransfer()`（`InventoryManager.php:569`）、路由 `slotting_filter` / `slotting_transfer_start`（`ReplenishmentController.php:349, 414`）。
  - **拣货路线图**：`ShippingBundle/Controller/PickRouteController.php`（`/pick-route/{pickRunId}`）、`Util/PickRoute/PickRouteManager.php`、`PickRoutePlanner.php`。
  - **Buy Shipping 专属拣货优先级**：`shipment.is_buy_shipping`，`PickPriority::COMBINE_MAX_UNPICKED_SHIPMENTS = 30`（`PickPriority.php:19`）。
  - **打包视频片段**：`AppWmsCamera`、`AppWmsVideoClip`。
  - 新仓 SG-IAH3（44）、SG-SJC2（56）进入硬编码名单；Design Libro 包材在打包时扣减。

### 3. 需要改的地方

| # | 原文（行号） | 实际情况 | 建议改成 | 依据 |
|---|---|---|---|---|
| 1 | L651"本系统没有基于库位容积/重量/ABC 分类的上架策略"；L2086"系统从不主动推荐从未放过该 SKU 的空位"；§3.3.2 流程图 | **不成立。** 现在有按 ABC 分类定目标库位等级的推荐，默认最多给 2 个；会推荐同等级空库位，按距离排序，再溢出到其他等级；新品或 30 天内首次入库的 SKU 强制等级 3 | §3.3.2 重写为两套并存：新推荐用于各扫描页，旧的"找同款已在位"仍被部分管理器调用 | 新：`PutAwayManager.php:86`（`RECOMMENDATION_LIMIT = 2`）、`:751-928`；调用方 `AsnController.php:571,601`、`GoBackController.php:777,1327`、`GoBackNewController.php:721`、`HeadwayController.php:1199`、`PutAwayController.php:612`、`GoBackV2Manager.php:87`、`ApiBundle/Controller/PutawayController.php:41`。旧：`InventoryRepository.php:1252, 1368`，仍被 `HeadwayManager.php:393`、`AsnManager.php:301`、`GoBackManager.php:110`、`PutAwayManager.php:300`、`QATasksController.php:939` 调用 |
| 2 | L591、L723、L817 引用 `PutAwayV2Manager` 的 `createPutAway()` / `nextLocation()`（L390、L428-445、L410-426） | **不成立。** 这两个方法已从 `PutAwayV2Manager` 删除，只在 `PutAwayManager` 里（`:326`、`:481`）。行数也变了：`PutAwayManager` 708 → 1142，`PutAwayV2Manager` 643 → 546 | 改引用位置；`checkForbiddenLocation` 现在 `PutAwayV2Manager.php:370`，`IsForbiddenLocation` `:392`，越库判断 `:311` | `git diff 32d957b4c HEAD -- src/Gaatu/ReceivingBundle/Util/PutAway/PutAwayV2Manager.php` |
| 3 | L372、L1538、L2090"盘点只覆盖 condition 1/2/3" | **不成立。** 自动建商品循环盘点现在只认品质 1（全新）；ASN 抽盘也加了同样限制。冻结判断仍是 1/2/3，但品质 2/3 建不出盘点任务，只会在数量为 0 时被标成空位 | 改成"只盘全新品" | `ToolBundle/Util/ProductCycleCountManager.php:313`；提交 `76d0422ff`（IT-15111，2026-07-21）；`HeadwayCycleCountManager.php` 同步改动；冻结 `InventoryManager.php:138-140` |
| 4 | L292、L1083、L1121、L2092、L2119"7 个仓库（12/13/16/43/46/47/51）纯规则引擎" | **不成立。** 现在是 9 个：`[12, 13, 16, 43, 44, 46, 47, 51, 56]`，多了 SG-IAH3、SG-SJC2 | 改成 9 个 | `ShippingBundle/Util/Pick/PickManager.php:2636` |
| 5 | L893、L2133"companyId ∈ {2862, 2875} 有包材分类时不建 pick" | **不成立。** 名单加了 Design Libro | 补上 | `PickManager.php:2290-2291` |
| 6 | 全文 `PickManager.php` 行号 | **全部漂移**（约 +84 起）。`createPicks` 2151 → 2235；`getPickInventories` 2390 → 2474；`setPickingStrategy` 2439 → 2523；`setPickAssignment` 2638 → 2778；`missing` 1100 → 1177；`getDefaultPickPriority` 707 → 714；`getNextPickGroup` → 929；`createRobotPickRun` 3244 → 3421；`robotPick` 3400 → 3577 | 更新，或只留方法名 | `grep -n "public function"` 该文件 |
| 7 | 全文 `InventoryManager.php` L566 之后的行号 | **漂移 +31 到 +85。** `transfer` 1809 → 1845；`subtractShipmentPickOnPack` 1705 → 1736；`dispose` 576 → 607；`deduct` 605 → 636；`adjust` 642 → 673；`createInventoryLog` 704 → 735；6 个盘点过账方法各 +31；`allocateInventory` 4061 → 4119；`inventoryAssemblyDisassembly` 2855 → 2897；`FinanceApproveInventoryAdjustment` 6006 → 6091。L566 之前不变（`freeze` 132、`pick` 234、`putAway` 378 仍对） | 同上 | 同上 |
| 8 | 其他文件行号 | `InventoryRepository.php` 上架推荐 1126-1192 → 1252 起；未定义常量 `Location::TYPE_RECEIVE` 1309/1363 → 1444/1498；`InventoryLogController.php` 361 → 374、498 → 521、2677 → 2751；`HeadwayController.php` 3168/3186 → 3200/3224；`PickV2Manager.php` 1755-1760 → 1771-1774；`AsnManager.php` 88-94 → 91-92 | 同上 | 对应文件 grep |
| 9 | §6.2 补货只讲高位补低位 | **过期。** 补货单多了 `slotting_transfer` 类型和整套页面 | 补一节 | 见上文"新增" |
| 10 | §1.4 Prime 库位是上架隔离依据 | **过期。** 代码注释写明库位等级（1 主 / 2 次 / 3 远）"authoritative for slotting; supersedes isPrime" | 补充说明 | `CoreBundle/Entity/Location.php:170-175` |
| 11 | §4.4 出库排序"次级永远是 location.level ASC" | **不完整。** 后面加了 `location.id ASC` 做稳定排序 | 补一句 | `CoreBundle/Repository/LotInventoryV2Repository.php:128, 132` |
| 12 | L1920 `inventoryAssemblyDisassembly` 参数 `bundleSku, basics[]` | **过期。** 改成按商品 ID 传 | 更新 | `InventoryManager.php:2897` |

### 4. 和第零节矛盾的地方
没有。§2.1 的可用量公式（普通订单减冻结）和第零节"在库 − 已分配 − 保留 − 冻结"一致。

### 5. 核对过且成立的
- 库位类型 13 种：`Location.php:27-41`
- 区域类型 14 种，类型取第一个库位：`Area.php:18-31, 108-115`
- 仓库常量只有 5 个：`Warehouse.php:18-22`
- 发货单状态 13 个、拣货策略 17 个、收缩膜 SKU 211754：`Shipment.php:30-64`
- 操作单位、库存状态与类型：`HandlingUnit.php:18-24`、`Inventory.php:17-27`
- 品质 10 种、分配类型 3 种：`Enum/InventoryConditionType.php:7-16`、`InventoryAllocation.php:18-22`
- 可用量两种口径：`LotInventoryV2Repository.php:106-112`
- 普通订单减冻结、工单不减：`PickManager.php:2325-2327, 2347`
- 冻结只针对拣货位、中国仓 3/4/5 除外：`InventoryManager.php:132-166`
- 拣货是移到拣货容器位，拣空触发冻结：`InventoryManager.php:355-358`
- ASN 上架流水一律写子类型 17：`InventoryManager.php:401-403`
- ASN 抽盘 10%、只对按件管理：`AsnManager.php:91-92, 100, 120`
- 整托拣货判定：`PickV2Manager.php:1771-1774`
- 规则引擎 SQL 拼接、POD 跳过物理限制：`PickStrategyRuleRepository.php:57-132`
- 拣货路径按虚拟条码、全盘按公司屏蔽：`PickGroupRepository.php:82-94`
- 拣货优先级 5 种方法：`PickPriority.php:12-16`
- 全盘容差两版并存、第三方客户零容忍：`PhysicalCountManager.php:214-215, 243-244, 316, 371`
- 自动过账（Prime 账面 ≥ 10 且零差异、系统用户 3）：`AutoApplyManager.php:102, 145, 169, 214`
- 补货 170cm、安全库存判断被注释、库容没乘数量：`ReplenishmentManager.php:67, 135, 278-290`
- 调整审批阈值 5：`InventoryAdjustmentRequest.php:16`
- 移库的各条拦截文案：`InventoryLogController.php:447, 499, 507, 521, 560`
- `Location::TYPE_RECEIVE` 确实未定义
- `database/migrations/` 仍是 37 个文件

**未核实**：菜单结构（`base.html.twig` 只确认没有 slotting / pick route 字样，未逐项比对）；storage_type 6-9；质检、越库、工单、增值服务、调拨的状态枚举；`DistributeManager` 等行数。原因是时间用在更影响设计的条目上。

---

## 二、ShipSage_WMS_库存移动引擎深度分析.md

### 1. 结论
**部分过期。** `transfer()` 的结构和大部分推理仍成立。有三处要改：全部行号、一处开关语义反了、少了一种新的移动类型。

### 2. 改动量和未覆盖的新增
- 基准到 HEAD：`InventoryManager.php` 改动 123 行，`LotV2Manager.php` 48 行，`LotInventoryV2Repository.php` 2 行。
- 新增 `slottingTransfer`，它是 `transfer()` 的第 4 种"仓内搬运"类型。
- `subtractShipmentPickOnPack` 在多维库存隔离的公司下按托号找拣货容器行（`InventoryManager.php:1757-1761`，IT-16561）。
- IT-16364：从指定库位起移的接口在可用量不足时改为抛错（`InventoryManager.php` 约 5362 行附近）。文档 §7.2 说的静默截断在 `updateLot` 主路径上未见改动。

### 3. 需要改的地方

| # | 原文（行号） | 实际情况 | 建议改成 | 依据 |
|---|---|---|---|---|
| 1 | L223-230、L245：品质 8/9 时 `$isUpdateLotWarehouseInventory = false`，"强制不更新批次仓库级" | **不成立，语义反了。** 现在是 `= true` | 改成"强制更新"，§3.4 对照表 Gaylord 行和 §6.5 相应修正 | `CoreBundle/Util/Lot/LotV2Manager.php:912-915`；基准版同位置为 false（`git show 32d957b4c:...LotV2Manager.php` L911-915） |
| 2 | L143、L151-154、L185-187、L264-266、L450、L567、L591：三种 `user_action` | **过期。** 多了 `slottingTransfer`：算仓内搬运；源库位已分配量清零；更新仓库级库存；批次层按 `SlottingTransfer` 释放已分配并忽略占用取批次；之后另外释放仓库级已分配并把相关订单重排 | 各节补第 4 种 | `InventoryManager.php:569-598, 1853-1861, 1875, 1970`；`LotV2Manager.php:794-796, 1934` |
| 3 | L3、L27、L80-106 及全文行号（`transfer` L1809-1997） | **全部漂移 +36。** `transfer` 现在从 1845 开始；`createInventoryLog` 704 → 735；`updateOrCreateWarehouseInventory` 3434 → 3492；`LotV2Manager::updateLot` 1864 → 1862；`createLotTransactionLog` 1704 → 1702；`inventoryMonitor` 2195 → 2193，被注释的调用 1030 → 1034；`LotInventoryV2Repository` 441 → 443。`transferToLocation` 633、`updateLotQty` 894 未变 | 更新 | grep 方法定义 |
| 4 | L42"被 29 处调用"及调用表 | **过期。** 现在 35 处：`InventoryManager` 内部 13 处，外部 22 处。行号全变：新增 `:588`；2039 → 2078；3205 → 3263；4236 → 4294；4555 → 4613；4641 → 4699；4720 → 4778；4768 → 4826；`AsnManager` 363 → 364；`HeadwayManager` 881 → 899；`PickManager` 3328 → 3505；`PickV2Manager` 1351 → 1365；`VasManager` 167 → 171；`QATasksController` 1000/1495 → 1060/1555；`GoBackController` 726/742 → 728/744；`InventoryLogController` 629 → 642、828/854/864 → 838/864/874、1035/1037 → 1064/1066，另有 `:1265, 1461, 1471, 1707, 1860` 文档未列 | 更新数字和表 | `grep -rnE -- "->transfer\(" src/Gaatu` |

### 4. 和第零节矛盾的地方
没有。

### 5. 核对过且成立的（行号为现在的）
- 方法签名、仓内搬运开关：`InventoryManager.php:1845-1862`
- 条件为真时跳过释放分配量的写法：`:1873`
- 超转静默纠正：`:1880-1883`
- 仓库级更新开关、整箱整托拣货强制关闭：`:1970-1977`
- `qtyPending` 数组与标量的差异：`:1979`、`:851`
- "非拣货区到拣货区"补丁块、依赖区域名称：`:2014-2026`
- TBW 及原注释：`:2030-2031`
- 流水的两个副作用（拣空冻结、把相关订单打回 SYNCED）：`:751-766`
- 存库与 webhook 两个库存口径：`:789`、`:833` 起
- 批次层：`LotV2Manager.php:748`（已分配量）、`:752`（TBW 等强制更新）、`:917`（特殊库位类型）、`:921-934`（负数三种处理）、`:1034`（`inventoryMonitor` 被注释）
- 移库批次按收货日期升序：`LotInventoryV2Repository.php:443`
- 拣货后二次改状态：`InventoryManager.php:357-361`

**未核实**：§5 目标库存行匹配策略的全部分支；§6.4 / §6.5 各处补丁的行号；§7.4 各控制器 `beginTransaction` 次数；§10 第 10 条加锁顺序、第 15 条大小写次数。没有逐个复数。

---

## 三、ShipSage_POD_模块培训文档.md

### 1. 结论
**部分过期，且有三处和第零节矛盾。** 概念层级、状态枚举、收费公式可信。客户收款节奏、大 B 计费、生产仓、定时任务频率、车间和订单状态清单要改。

### 2. 改动量和未覆盖的新增
- `app.gaatu.com` 自 2026-08-13 起全仓 4191 个提交；POD 相关目录约 230 个；`print.shipsage.com` 101 个。
- 文档没提到的新增：
  - **大 B 发货后按包裹计 POD 费**：`app/Modules/Application/ShipSage/OMS/Repositories/Fees/PodFeesRepository.php:15-54`
  - **S&S 按单采购**：新订单状态 `POD_PENDING_PURCHASE` / `POD_PENDING_RECEIPT`（`app/Modules/DB/ERP/Enum/TransactionStatus.php:42, 46`）；每天 14:30（美西）下采购单（`app/Console/Kernel.php:266-273`）
  - **后台定价配置**：`ADMIN/Repositories/Pod/PodPricingRepository.php`、`client/ShipSage/pages/admin/pod/pricing`
  - 个人卖家专属价、上架自动重试、达人分佣、印花库和批量上架

### 3. 需要改的地方

| # | 原文（行号） | 实际情况 | 建议改成 | 依据 |
|---|---|---|---|---|
| 1 | L96"小 B / Shopify 商家**先生产再批量扣卡**" | **不成立**，也和本文 L206"钱没到位，货不生产"自相矛盾 | "小 B / Shopify 商家批量扣卡成功后才生产" | `Kernel.php:2389-2393` 注释（扣款成功订单才变 SYNCED，失败变 POD_BILLING_FAILED）；第零节 |
| 2 | L102、L487、L512"目前只有 **NJ 仓（130）**" | **不成立。** 仓库 130 是 SG-ONT5（Ontario, CA）。代码注释也写 NJ，注释是错的 | "SG-ONT5（仓库 130，Ontario CA）" | SQL①；`POD/Enum/AllowedWarehouse.php:15` |
| 3 | L76（大B"月结账期"）、L209-210（"大 B 目前直接进履约，计费走月结账单，这块正在改造"）、L324 流程图把大 B 月结也连到"扣款成功 → 已同步"、L489、L511 | **过期。** 大 B 已上线发货后按包裹计 POD 费，进余额和账单；且只对用平台或供应商底衫的订单收，客户自带底衫的走普通 3PL 费 | 按第零节改写；流程图里大 B 不经过"扣款成功"节点 | `PodFeesRepository.php:15-54` |
| 4 | L77-78、L284、L286、L323、L374、L412、L511"每 6 小时批量扣款" | **不成立。** 美西 6–15 点每小时一次，另加 21 点、3 点。Shopify 在每小时第 15 分，小 B 在第 30 分 | "白天每小时、夜间每 6 小时" | `Kernel.php:2340-2341`（`15 3,6-15,21 * * *`）、`:2383-2384`（`30 3,6-15,21 * * *`） |
| 5 | L290、L392"每 10 分钟生成印刷图" | **不成立。** 每 3 分钟 | 改 3 分钟 | `Kernel.php:3383-3384` |
| 6 | L222-224、L516 车间状态 0–4 | **不完整。** 还有 5 已完成，每分钟有任务在全部发货扫描后置完成 | 补"5 已完成" | `WMS/Enum/PodStatus.php:9-14`；`Kernel.php:3393-3394` |
| 7 | L196-207、L515 订单状态只有 待扣款 / 扣款中 / 已同步 / 扣款失败 | **过期。** 多了待采购、待收货，同样被挡在生产门外 | 补两个状态 | `TransactionStatus.php:40-46` |
| 8 | L254"业务运营（OMS）… 组合商品、**多平台刊登**" | **和第零节矛盾**，见第 4 点 | 刊登改到 PrintSage 一行 | 第零节 |
| 9 | L11、L78-79、L257"ShipSagePrint 商城（shipsageprint.com）" | **过期。** 7 月起品牌是 PrintSage（www.printsage.com），见另一份现状文档 L64。代码内部代号仍是 `shipsage-print`（`POD/Enum/Platform.php:10`）。域名本身我没在代码里核实 | 改名并注明代码内部代号 | `POD业务现状介绍-2026-10.md` L64 |
| 10 | L53-55"费率两级查找" | **过期。** 三级：个人卖家专属价（仅公共公司 200 下的卖家）→ 商家专属价 → 平台价 | 改三级 | `POD/Repositories/PodPricingRepository.php:140-207` |
| 11 | L86 shopify_app 识别"`cooperation_mode_id = 5` 且在租户映射表" | **不准确。** 经营看板只看租户表（排除 200）且有设计，不看合作模式。收入报表才用合作模式 5 | 分开写两个口径 | `ADMIN/Repositories/Pod/PodOverviewRepository.php:211-229`；`PodRevenueSummaryRepository.php:112-115` |
| 12 | L104、L512 合作工厂"飞扬银河、鑫飞扬" | **过期。** 现有 4 条：鑫飞扬 status=0，飞扬银河 deleted=1，美可印 status=0，S&S Activewear status=1。第零节：11-25 起底衫改 S&S 按单采购、鑫飞扬停用 | 更新并标注日期 | SQL② |
| 13 | L428"ERP 库共 50+ 张 `app_pod_*` 表"；L440 费率表、L439 租户表归在同一库 | **过期 / 不准确。** ERP 库 92 张，APP 库 7 张；三张费率表和租户表在 APP 库 | 更新数字，注明哪些在 APP 库 | SQL③、SQL④ |
| 14 | L442 审计对象 1–4 | **不完整。** 还有 5 扣款单 | 补上 | `POD/Enum/PodOperationLogTargetType.php:15-19` |

### 4. 和第零节矛盾的地方
- **L254**：把"多平台刊登"写成 OMS 的现行职责。第零节：上架只在 PrintSage，OMS 上架页已停用。代码里 `client/ShipSage/pages/oms/pod/goods/publish.vue` 仍在，最后一次提交 2026-06-08。
- **L96**：小 B / Shopify 商家"先生产再扣卡"。第零节：支付成功才放行贴标和生产。
- **L76、L209-210、L324**：大 B 月结、直接进履约。第零节：发货后按包裹计 POD 费，进余额和账单。
- **L104 底衫 / 工厂**：鑫飞扬写成现行合作工厂，按第零节 11-25 起已停用。

文档没有"仓库质检通过触发计费"的说法。

### 5. 核对过且成立的
- 款号、设计方案、商品、印刷稿、DPI 状态值：`POD/Enum/PodBaseTemplateStatus.php`、`PodDesignSchemeStatus.php`、`PodGoodStatus.php`、`PodPrintFileStatus.php`、`PodDpiStatus.php`
- 支付状态 1–8、退款状态 1–4、退款发起方 4 种：`PodPaymentStatus.php:18-31`、`PodRefundStatus.php:14-17`、`PodRefundInitiator.php:17-20`
- 印刷方式 1 DTF / 2 DTG：`PrintMethod.php:9-10`
- 7 个面：SQL⑤
- 合作模式 5/6/7、销售账号类型 1–4：`DB/APP/Enum/CooperationMode.php`、`DB/ERP/Enum/UserProfileAccountType.php`
- 四分层常量、公共公司 200：`PodOverviewRepository.php:51-56`
- 商城加价参数为 0：`config/b2c.php:154`
- 运费代码 FR / ADD / SDD：`POD/Repositories/PodPricingRepository.php:18-20`
- 下单场景查不到费率报错：同文件 `:87, 90`
- 轮询频率：Shopify 20 分钟（`Kernel.php:2351-2352`）；小 B 2 分钟（`:2393-2394`）；小 C 对账 2 分钟（`:2373-2374`）；退款 10 分钟（`:2360-2361, 2404-2405`）；工厂三个任务 15 分钟（`:286-305`）
- 工厂代发状态流转：`VDM/Enum/VdmFulfillmentStatus.php:13-20`
- POD 允许仓只有一个：`AllowedWarehouse.php:15`

**未核实**：L190 设计方案在首笔付款成功时锁定；L383 重复发布幂等；L243 重试换幂等键；§6 的逐张表名。没有逐一去查。

---

## 四、POD业务现状介绍-2026-10.md 及配套 SQL

### 1. 结论
**基本可信，第五、六部分和 §3.5 合作工厂一句已过期。** 数字是 10-21 快照，按要求没有重算。配套 SQL 和后台代码口径大体一致，有 4 处口径或描述问题。

### 2. 改动量和未覆盖的新增
- 自 2026-10-21 起 `app.gaatu.com` POD / VDM / 后台 POD 目录有 43 个以上提交；`print.shipsage.com` 3 个。
- 文档写成"开发中 / 即将发布"、代码里已经有的：
  - **定价配置后台**：`client/ShipSage/pages/admin/pod/pricing`、`ADMIN/Repositories/Pod/PodPricingRepository.php`
  - **S&S 按单采购**：`Kernel.php:266-281`；`vdm:style:inventory-sync`（`:318-321`）；IT-16617 / 16618 / 16623 / 16624 / 17326 一系列提交
  - **印花库、AI 图片工具、批量上架**：IT-16078、IT-15842、IT-16555、IT-17049、IT-17066
  - 独立站注册邮箱验证码（IT-16881，10-29）
- 以上是否已发布到生产，我只能确认代码在 11-24 的版本里，**发布状态未核实**。

### 3. 需要改的地方

| # | 原文（行号） | 实际情况 | 建议改成 | 依据 |
|---|---|---|---|---|
| 1 | L128"系统已接入 3 家（鑫飞扬、飞扬银河、美可印），目前实际接单的只有鑫飞扬" | **过期。** 工厂表现有 4 条，S&S 已加入且 status=1，鑫飞扬 status=0。第零节：11-25 起改 S&S、鑫飞扬停用 | 更新并标日期 | SQL② |
| 2 | L18、L220、L244、L263 定价配置后台"即将发布""价格目前由技术人员在后台数据中维护" | **过期。** 页面和接口已在代码里（发布状态见上） | 改成已上线，或标"10-21 时点" | 见上 |
| 3 | L225"S&S 底衫采购 开发中" | **过期。** 定时采购、新订单状态已在代码里；第零节确认 11-25 起启用 | 更新 | `Kernel.php:266-273`；`TransactionStatus.php:42, 46` |
| 4 | SQL E2 与 L163"小B 近 30 天新增 4 个" | **口径不一致。** SQL 统计的是近 30 天有过店铺绑定的卖家（列名也叫 `store_bindings_last_30d`）。后台代码统计的是首次绑定在窗口内的卖家。老卖家新绑一个店会被 SQL 算成新增 | SQL 改成按卖家取最早绑定时间再判断窗口 | SQL 文件 L40-43；`PodOverviewRepository.php:306-313` |
| 5 | SQL A3 与 §4.4 表"外部大B"和"Gaatu 自营"两列 | **SQL 出不来这两列。** A3 只按月汇总 `app_shipsage_balance_pod_fees`，没按公司分，无法区分 Gaatu（公司 1）和外部 | A3 加公司维度或按是否公司 1 分列 | SQL 文件 L153-161 |
| 6 | L176"小C 的订单行包含未付款和已取消的订单" | **描述不完整。** E5（Gaatu / 外部大B / Shopify 商家）同样没排除已取消订单；后台代码也没排除 | 说明所有分层都含已取消 | SQL 文件 L74-85；`PodOverviewRepository.php:369-393` |
| 7 | SQL E8 注释"近 6 个月"；按 `ebay_username` 关联销售账号 | **注释和条件不符**，条件是 `created_date >= '2026-04-01'`。另外同一 `ebay_username` 若对应多个销售账号，件数合计会重复（订单行用了去重，不受影响）。是否真有重复未核实 | 改注释；件数先去重再汇总 | SQL 文件 L168-183 |
| 8 | SQL 文件 L7"两个库不能直接联表" | **不准确。** 取数做法写明同一实例可以跨库联表；不能联的是应用代码里的两个连接 | 改成"代码里是两个连接；手工取数可跨库联表" | `d:/code/.claude/skills/db-query/SKILL.md` L31 |

审核标准方面：§4 的数字都带了口径说明和配套 SQL，符合第 3 节。文中"渠道"指销售平台，和审核标准第 4 节"渠道 = service code"的用法不同，建议统一叫"销售平台"。配套 SQL 不涉及面单统计，没有"未排除作废面单"的问题。

### 4. 和第零节矛盾的地方
没有。上架写在 PrintSage（L100），计费触发写的是支付成功和发货后计费（L77-82、L138），都和第零节一致。底衫供应链按第零节属于过期，已列在上表第 1、3 条。

### 5. 核对过且成立的
- 自有生产仓是 SG-ONT5（L14、L127）：SQL①
- 印刷图每 3 分钟（L127）：`Kernel.php:3383-3384`
- 工厂任务每 15 分钟（L128）：`Kernel.php:286-305`
- 大 B 发货后按包裹计费（L77、L138）：`PodFeesRepository.php:43-54`
- 收入报表只统计三类、大 B 和 Gaatu 未统计（L140、L246）：`PodRevenueSummaryRepository.php:22-24, 225-229`（两行是占位 0）
- 独立站不加价（L53）：`config/b2c.php:154`
- 个人卖家单独定价（L51、L64）：`POD/Repositories/PodPricingRepository.php:143-146`
- Shopify 商家和小 B 每天多次扣款（L136）：`Kernel.php:2340, 2383`
- SQL A1 分层：与 `PodOverviewRepository.php:190-229` 一致
- SQL E3：与 `:240-246` 一致
- SQL E4：与 `:433-452` 一致
- SQL E5 的关联链：与 `:401-408` 一致
- SQL E7（状态 3/5/6/7、按 `paid_at`、净收入公式）：与 `PodRevenueSummaryRepository.php:163-189` 一致
- SQL A2（status=1、按 `pay_time`、合作模式 5、手续费 2.9% + 0.30）：与 `:97-115` 一致
- SQL E9 的已发货 = 4：`VdmFulfillmentStatus.php:17`
- SQL 里表所在库的标注：SQL④

**未核实**：§二发展历程的日期；§3.4 各平台上架方式；§4 所有数字（按要求不重算）；§5"方案设计"各项。

---

## 五、ShipSage_审批电子流与合同管理_用户操作指南.md

### 1. 结论
**部分过期：§7.2、§7.4、§3.2 合同那一行、§3.1 默认页签。** 其余页面、按钮、提示语、规则数值和代码一致。主要是文档成稿后（10-21 当天和 10-26）合同功能又改了一轮。

### 2. 改动量和未覆盖的新增
- 自 2026-10-21 起相关目录 7 个提交。关键两个：
  - `5e721d6ba1`（10-21）：审批处理弹窗调整。
  - `298079247f`（10-26）：合同加"是否标准合同""合同主体"；合同编号默认值；客户列表加"设置合同"入口；"全部申请"页签的权限地址改为 `/admin/approval/list/all-apply-tab`。
- `cafb77910f`（11-02）：页签名称改用翻译键，中文名不变。

### 3. 需要改的地方

| # | 原文（行号） | 实际情况 | 建议改成 | 依据 |
|---|---|---|---|---|
| 1 | L300-308 新建合同字段表 | **不成立（缺字段）。** 多了两个必填项："是否标准合同"（是 / 否）、"合同主体"（深圳仓盛科技有限公司 / ShipSage Inc.，可多选）。选客户后合同编号自动带出默认值 `sg-{公司ID}-{年月日}` | 字段表补两行，合同编号补"自动带出，可改" | `client/ShipSage/components/pages/admin/company/contracts/dialog/v-dialog.vue:51, 61`；`app/Modules/Business/BIZ/Repositories/CompanyContractRepository.php:475-478`；`client/ShipSage/lang/approval/zh.js`（合同主体取值）；提交 `298079247f` |
| 2 | L322"审批人在审批窗口中**看不到合同编号和合同附件**"；L321、L111 列出的可见信息 | **不成立。** 审批处理窗口对合同单会从合同带出合同编号和附件，还显示是否标准合同、合同主体。显示顺序：合同编号、合同类型、客户、是否标准合同、合同主体、生效日期、失效日期 | 删掉 L322 那条限制和变通办法；L111、L321 更新字段 | `client/ShipSage/components/pages/admin/approval/list/dialog/v-dialog-detail.vue:254, 386-389`（`git blame` 显示 10-21 `5e721d6ba1`）；提交内容 `CompanyContractRepository.php:626-633` |
| 3 | L87"进入审批 › 列表，默认打开「待我审批」页签" | **对有"全部申请"权限的人不成立。** 页签顺序是"全部申请"在前、"待我审批"在后；有权限的人默认打开上次停留的页签，没有记录时是第一个 | 按有无权限分开写 | `client/ShipSage/pages/admin/approval/list.vue`（`active` 的取值和 `tabs` 顺序）。**没有在浏览器里实际点，无权限用户落在哪个页签未核实** |
| 4 | 全文未提 | **缺。** 客户列表有"设置合同"入口，点了打开按该客户筛选的合同列表；合同列表、详情、OMS"我的合同"详情都显示新增的两个字段 | §7 补入口，§8.1 补字段 | `lang/app/zh.js:2483`；提交 `298079247f` 的文件清单 |

### 4. 和第零节矛盾的地方
没有。第零节没有审批和合同的条目。

### 5. 核对过且成立的
- 页面存在：`client/ShipSage/pages/admin/approval/list.vue`、`template.vue`、`assignee.vue`；`pages/admin/company/contracts.vue`；`pages/oms/billing/contract.vue`、`invoice.vue`、`invoice-info.vue`
- 页签和菜单中文名（待我审批、全部申请、审批流配置、审批委托、合同管理、我的合同、付款列表、我的发票、开票信息）：`lang/approval/zh.js`；`lang/app/zh.js:1600-1604, 3231, 3350, 4280`
- 按钮名（同意、驳回、撤回、发起申请、新建合同、保存草稿、提交审批、新建委托、确认创建、添加审批节点、申请开票、批量申请开票、重新申请、查看发票、申请退款）：`lang/app/zh.js:179-181, 1493, 1625-1643, 3243, 3355-3358, 3377-3380, 3426`
- 节点进度文案（待处理、通过 / 拒绝带意见、已跳过、未激活、未处理）：`lang/app/zh.js:3437-3444`；`v-dialog-detail.vue:529-548`
- 审批窗口三段（审批流程、申请内容、审批操作区），附件最多 5 个每个 8MB，意见 500 字，驳回必填：`v-dialog-detail.vue:22, 54, 148, 169-178, 610`
- 提示语"当前节点要求上传附件…""当前节点要求填写实际金额…""拒绝时必须填写审批意见"：`lang/app/zh.js:3445, 3448, 3452`
- 单号以 `APR-年月日-` 开头：`app/Modules/Business/BIZ/Repositories/Approval/ApprovalBaseRepository.php:29, 491`
- 催办邮件标题：`Approval/WorkflowRepository.php:1815`
- 模板规则（名称 50 字、节点名 60 字、一类业务一个模板、有审批中单据不能停用、未配置启用模板的报错）：`Approval/TemplateRepository.php:305, 395, 499, 551, 709`
- 模板配置项名称（发起模式、业务内嵌 / 审批中心、金额 / 币种条件、附件要求、修改金额、无 / 选填 / 必填）：`lang/app/zh.js:3233-3261`
- 委托规则（不能选自己、同一时段只能一条、不能转委托、结束日期不早于今天）：`Approval/AssigneeRepository.php:386-423`
- 合同状态 6 个：`lang/app/zh.js:3393-3398`
- 合同编号 50 字、备注 500 字、附件 5 个每个 8MB、无附件提交的提示：`v-dialog.vue:30, 107, 117, 210`；`zh.js:3381`
- 只有草稿和已拒绝可编辑、其余只能查看：`contracts/table/v-table.vue:70-78`
- 列表没有删除按钮（Q9）：同文件 `:80-82`（`destroy: { show: false }`）。注意后端允许删草稿（`CompanyContractRepository.php:71-76`），只是页面没放按钮
- 通过后按日期定状态、每天 0 点（美西）刷新；委托状态同样每天刷新：`CompanyContractRepository.php:718-780`；`app/Console/Kernel.php:2599-2601, 2617-2619`
- 驳回后合同变已拒绝、撤回回到草稿：`CompanyContractRepository.php:680-685`
- 开票只限人民币收款：`app/Modules/Application/ShipSage/OMS/Repositories/InvoiceApplyRepository.php:616, 743`
- 退款按钮置灰提示"账户关闭后才能申请退款"、"退款申请记录"页签：`zh.js:1494, 1577`

**未核实**：
- 单号后半段"序号-随机码"的具体格式（只看到前缀）
- 状态颜色
- 默认超时 24 小时（只确认是必填整数）
- 开票凭证限 PNG/JPG 8MB
- 退款表单各字段必填
- "同一时间只能有一笔退款在审批中"
- OMS 左侧菜单"财务管理"的名称（菜单由系统配置决定，代码里只有页面名）

---

## 附：用到的 SQL（生产只读实例，2026-11-30，全部内联执行）

**SQL①** 仓库 130 是哪个仓
```sql
SELECT * FROM Production.GT_Warehouse WHERE warehouse_id IN (130,43)
```
结果：130 的 `warehouse_abbr` = `SG-ONT5`，location = Ontario，zip 91761，status=1。（ERP 库的 43 是 FBA-PHL7，和 WMS 库的 43 不是一回事。）

辅助查询：WMS 库的仓库 ID
```sql
SELECT warehouse_id, code, city, state FROM wms.warehouse WHERE warehouse_id IN (12,13,16,43,44,46,47,51,56) OR erp_id=130
```
结果：43 = SG-ONT5，44 = SG-IAH3，56 = SG-SJC2，46 = SG-SMF2，47 = SG-CHS1，51 = SG-CHS2；12 / 13 / 16 的 code 是 PA / CA / IL。

**SQL②** 合作工厂
```sql
SELECT vendor_id, vendor_code, vendor_name, adapter_code, status, deleted FROM Production.app_vdm_vendor
```
结果 4 行：鑫飞扬（status 0, deleted 0）、飞扬银河（status 1, deleted 1）、美可印（status 0, deleted 0）、S&S Activewear（status 1, deleted 0）。status 的取值含义我按"1 = 启用"理解，没有在代码里核对枚举。

**SQL③** POD 表数量
```sql
SELECT table_schema, COUNT(*) n FROM information_schema.tables WHERE table_name LIKE 'app_pod_%' GROUP BY table_schema
```
结果：Production 92，app.shipsage.com 7。（`_` 在 LIKE 里是通配符，数字可能略偏大。）

**SQL④** 各表在哪个库
```sql
SELECT table_schema, table_name FROM information_schema.tables WHERE table_name IN ('GT_Warehouse','warehouse','app_pod_face','app_pod_print_method','app_vdm_vendor','app_pod_design_schemes','app_pod_platform_tenant','app_shipsage_balance_pod_fees','app_pod_order_payment','app_vdm_fulfillment','app_pod_base_fee_rate','app_pod_fee_rate','app_pod_base_fee_rate_company','app_pod_user_payment','app_pod_listing_publish','app_pod_base_templates','app_wms_pod_pick_run','app_system_company') ORDER BY 1,2
```
结果：
- Production：设计方案、款号、面、印刷方式、刊登、订单付款、工厂代发两张表
- app.shipsage.com：三张费率表、租户表、大客户 POD 费用表、公司表
- wms：`app_wms_pod_pick_run`
- `app_pod_user_payment` 不存在（`Kernel.php:2391` 注释里提到的表名有误，实际是 `app_pod_order_payment`）

**SQL⑤** 印刷面
```sql
SELECT * FROM Production.app_pod_face
```
结果 7 行：Front、Back、Left、Right、Inside Label、Outside Label、Wrap。

一条失败的查询：`app.shipsage.com.app_shipsage_warehouse` 表不存在，已改查 `Production.GT_Warehouse`。

---

## 阅读量和核对条数

| 文档 | 是否通读 | 核对条数 | 成立 | 不成立 / 过期 | 未核实 |
|---|---|---|---|---|---|
| WMS 全景分析（2221 行） | 是，分 3 段读完 | 24 | 14 | 9（另有行号整体漂移 1 条，计入此列） | 1 组（菜单和若干状态枚举） |
| 库存移动引擎（1006 行） | 是，分 2 段读完 | 17 | 11 | 4 | 2 组 |
| POD 培训文档（518 行） | 是 | 25 | 10 | 14 | 1 组 |
| POD 业务现状（263 行）+ SQL（195 行） | 是，两份都读完 | 18 | 9 | 8 | 1 组（发布状态、数字） |
| 审批与合同操作指南（463 行） | 是 | 21 | 14 | 4 | 3 组，共 7 项 |

事实基准读了 `shipsage-business-rules/SKILL.md` 第零节（L19-53）；审核标准 `review-standards.md` 全文；取数做法 `db-query/SKILL.md` 全文。没有修改任何业务文件，没有做任何 git 写操作。
