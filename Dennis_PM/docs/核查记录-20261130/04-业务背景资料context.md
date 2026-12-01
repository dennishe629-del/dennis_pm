> 核查员报告原文，2026-11-30。核查员是只读的独立子代理，只查代码和数据库，不改文件。
> 报告里的结论是它的判断，其中个别条目经复核后没有采纳（见同目录 README.md）。被采纳并写进正式文档的内容以各文档为准。行号指核查当时的文件版本。

# context/ 业务背景资料过期核查报告

核查日期 2026-11-30。数据取自生产只读实例（`node d:/code/.dbprobe/pod_run.js` / `pod_tsv.js`），代码为 `d:/code/app.gaatu.com` 本地提交 8168ecd（2026-11-24）。

**汇总（逐条结论共 49 条）：成立 12 条、不成立 20 条、未核实 17 条。**

## 0. 先看这几点

- **菜单清单的 ADMIN 部分和 OE 部分不能再用**：ADMIN 有 4 节是从别处粘贴错的内容，OE 只写了 2 组而实际有 10 组。
- **2026-03 之后新增的整块功能，五份资料都没有**：POD、审批、合同管理、冻结白名单、OMS 的 SFP 一级菜单、WMS 人工管理，以及 LAB / VDM / SCM / WMS PDA 四个端。
- **4PL Lite 在菜单里没有入口**：菜单表和前端页面里都搜不到，只有一张 6 行的"客户 × 仓"名单表。
- **FAQ 的两张仓库表过期**：仓库列表缺 8 个 SG 仓，6 个仓的服务范围与库里不一致，各仓渠道表 8 行全部对不上。
- **company-shipsage.md 第 6 节与审核标准直接冲突**：它要求 PRD 输出字段定义表、状态机，审核标准规定这些不进 PRD。

核查口径的四个限制：

1. 菜单以菜单表 `app_system_permission` 为准，后端取菜单的条件是 `type_id=1 且 disabled=0`（`app/Modules/Foundation/System/Http/Controllers/PermissionController.php:77`）。我没有查角色授权，所以"菜单存在"不等于"每个客户都看得到"。
2. 各仓渠道只查了"费用组 × 仓"的配置，没有按面单数验证是否在用（第零节要求看面单，面单表是大表，没跑）。
3. 本地代码比线上旧：菜单表里 11-24 新增的"渠道余额"在本地没有对应页面文件。
4. 钩子拦了我两次：一次是对 `d:/code/.dbprobe/q` 执行 mkdir，一次是 SQL 里的 `>=` 被当成重定向。我把那条 SQL 改用 BETWEEN 后重跑。全程只往 `d:/code/.dbprobe/q/` 和 `d:/code/tmp/` 写过查询文件和导出文件，没有碰业务文件。

---

## 1. 每份文件的结论

| 文件 | 结论 |
|---|---|
| company-shipsage.md | **部分过期**。仓库数量、系统构成、第 6 节 PRD 约束需要改；宣传指标查不了。 |
| ShipSage系统功能菜单清单.md | **大部分过期，建议按菜单表重新生成**。BI 可信；OMS、WMS 骨架可信但缺新增；ADMIN 有 4 节是错的；OE 基本为空；缺 4 个端。 |
| FAQ.md | **部分过期**。两张仓库表、冻结门槛、ASN 时效需要改；对公账户、充值方式、菜单路径可信；其余是运营口径，未核实。 |
| docs-index.md | **部分过期**。列出的 8 份文档都在，没有死链；漏了 6 份文档和 1 个目录。 |
| ShipSage报价配置现状.md | **内容成立但没有独立存在的意义**。与第零节一致，没有任何流程或索引引用它，建议并入第零节后归档。 |

---

## 2. 需要改的地方

### 2.1 company-shipsage.md

**不成立**

| 行 | 原文 | 实际情况 | 建议 | 依据 |
|---|---|---|---|---|
| L8 | "六大自营仓" | 启用中的 SG 美国仓有 19 个：ABE1、MDW1、SMF1、ONT1–5、IAH2–4、SAV1–2、SMF2、CHS1–2、SJC2、LAX1、SNA1。仓库归属为 Gaatu（自营）的只有 4 个：MDW1、SMF1、ABE1、ONT5，其余是合作方或客户的仓。另有 5 个 WesternPost 仓（WPHOU4 等）。 | 改成"自营仓 4 个 + 合作仓 + 4PL Lite 客户仓，清单以数据库为准"，不写死数量。 | SQL-1、SQL-2 |
| L11 | "国内中心：深圳、宁波" | 深圳仓启用（status=1）；宁波仓 status=0。 | 宁波是否还在运营请业务确认。 | SQL-3 |
| L12、L53–57 | "自研 WMS + OMS 双系统"；架构只列 WMS / OMS / 计费 / 商家后台 | 菜单表里 ShipSage 下现有的端：OMS、WMS、WMS PDA、BI、Admin、OE、VDM（2026-06）、LAB（2026-03）、SCM（2026-08），另有独立站点 PrintSage。没有提 OE、POD、4PL、4PL Lite、审批、合同。 | 按第零节"系统和端"重写这一节。 | SQL-5 |
| L68–72 | "字段必须包含：含义、来源、约束、更新时机…必须输出：状态机、字段定义表、权限矩阵" | 与审核标准冲突：数据库表和字段不写进 PRD，"字段说明"指页面字段；小需求不套完整模板。 | 删掉第 6 节，改为一句"PRD 写法见 review-standards.md"。 | `Dennis_PM/.agent/rules/review-standards.md` 第 1、2 节（L7–37） |

**未核实**

| 行 | 原文 | 原因 |
|---|---|---|
| L9 | 仓储面积 70,000㎡+ | 宣传口径。仓库表有 size 字段，但没法确认它就是面积口径。 |
| L10 | 覆盖 48 州、全美两日达 | 宣传口径。 |
| L18 | 当日发货率 99.9%，准确率 99%+ | 宣传口径，要算得扫大表。同样的数字也写在业务规则技能文件 L77。 |
| L19 | 大件 70 磅内 | 没找到对应的系统限制。 |
| L23–27 | FBA 服务、SPN 认证、TikTok 官方对接仓 | 资质类，系统里查不了。仓库表里有归属为 TikTok 的 FBT_US 仓，只能算旁证。 |
| L60–66 | 三维隔离、库存状态、标准流程、权限分级 | 泛化描述，未逐条对代码。库存字段以业务规则技能文件第三节为准更可靠。 |

**成立**

| 行 | 原文 | 依据 |
|---|---|---|
| L8 | 布局在美西、美东、美中、美南、美东南 | SQL-1：CA / PA / IL / TX / GA、SC 都有启用仓。 |
| L17 | 支持 Amazon、Walmart、TikTok Shop、Temu、SHEIN、独立站 | `client/ShipSage/components/pages/oms/setting/sellers/` 下有 SHEIN 授权弹窗、Temu 授权（`info/v-info.vue:283`），同目录能搜到 Walmart、Shopify；OMS 有 SFP 菜单（Amazon）。 |
| L20 | 尾程 UPS、FedEx 等 | SQL-4。但不全：现在还配置了 USPS、Amazon Shipping、GOFO、UniUni、OnTrac、SpeedX、Fimile、Yanwen、DHL、GlobalPost。 |

### 2.2 ShipSage系统功能菜单清单.md

对比表在第 3 节。结构性错误如下（全部不成立，依据 SQL-6）：

| 行 | 原文 | 实际情况 |
|---|---|---|
| L154–155 | ADMIN"1.10 报表"下写"转运计划列表 / 创建转运计划" | 粘贴错。ADMIN 报表下实际有约 28 个报表页，例如准时发货、准时妥投、KPI Summary、WMS 计分卡、仓库周报、账龄、ASN 收费报表、工单报表。 |
| L160–164 | ADMIN 第二个"退货"小节，含退货认领、退货面单 | 是 OMS 的内容。ADMIN 退货只有预录入、列表，认领审批已停用。 |
| L166–172 | ADMIN"1.13 计费"：每日交易、费用、账单、付款、报价协议、付款方式 | 是 OMS 的内容。ADMIN 的计费只有报价配置和物流管理。 |
| L174–176 | ADMIN"通知中心"：站内1消息、订阅中心 | ADMIN 通知只有站内消息。"站内1消息"是错字。 |
| L142 | 财务 > 报价"（此模块需要删除）" | 仍在菜单里且启用。 |
| L147 | 财务 > 审批（库存调整 / 盘点调整） | 已停用。2026-10-27 新增了一级菜单"审批"（列表、审批流配置、审批委托）。 |
| L119 | 退货 > 认领审批 | 已停用。 |
| L134–135 | 客户 > 邀请注册、客户费用调整 | 菜单表里没有这两项。翻译文件里有"邀请注册"字样，可能是页面内按钮，未核实。 |
| L284–294 | WMS"报表管理""操作"两节内容都是拣货分配、库位、虚拟库位、区域 | 粘贴了配置中心的内容。实际的报表和操作菜单见第 3 节。 |
| L296–298 | WMS 标签 > 生成标签、标签列表 | 菜单表里"标签"只有一个入口，没有子菜单。 |
| L319–327 | OE"待补充"，只有客户、订单 | 实际 10 组 22 个子菜单。 |
| L52 | OMS 计费 > 每日交易 | 菜单名是"余额"（`lang/app/zh.js:1468`），没有叫"每日交易"的菜单项。 |
| 全文 | 标题编号 | ADMIN 有两个 1.2，WMS 有两个 1.5。 |

仍然成立的部分：

- BI 四组全部一致。
- 三端状态板的子项对应前端的页签文件（`pages/oms/dashboard/`、`pages/admin/dashboard/`、`pages/wms/dashboard/`）。
- OMS 的订单、库存、退货、通知、设置、工具。
- ADMIN 的 4PL、库存、服务、计费（缺"渠道余额"）、支持。
- WMS 的月台预约、入库、出库、库存、盘点、配置中心、设置。

### 2.3 FAQ.md

**不成立**

| 行 | 原文 | 实际情况 | 建议 | 依据 |
|---|---|---|---|---|
| L175 | "余额低于最低限额 50 美元而被冻结" | 最低余额按客户配置。启用中的客户里：50 美元 810 家、0 美元 376 家、100 美元 202 家，还有 1、10、1000 等。判断逻辑是"余额 < 该客户的最低余额"。2026-04 起还有冻结白名单。 | 改成"低于贵司账户设定的最低余额（多数为 50 美元）"，并提白名单例外。 | SQL-7；`app/Foundation/Core/Traits/CompanyAwareTrait.php:1093–1097`、`:697`；菜单 1986 |
| L22 对 L28 | "三个工作日内上架"对"标准处理时效 2 个工作日" | 同一份文件自相矛盾，L22 自己还写了"两个工作日后还未上架请联系"。哪个对，代码里没查到。 | 找运营确认后统一。 | 文档自身 |
| L208–217 | 各仓支持的物流渠道（8 个仓） | 8 行都对不上现在的配置。ABE1 现在有 UniUni、SpeedX、OnTrac、UPS、FedEx、USPS 等 23 个费用组；IAH2、ONT1、ONT2、SAV1 没有 SG Parcel；ONT1、ONT2、IAH2 有 Amazon Shipping。表里缺 ONT3、ONT4、IAH3、IAH4、SAV2、SNA1、SMF2、CHS1、CHS2、SJC2。 | 删掉这张表，改成"以系统为准"，或定期从库里生成。 | SQL-4（配置层面，未按面单验证） |
| L220–233 | 仓库列表（12 行） | 四类问题：<br>1. SAV1 的国家写成"中国"，应为美国。<br>2. 服务列与库里不一致：ONT3、ONT4、ONT5、SAV1、IAH3 现在都开了退货；ONT4 在 FAQ 只写"订单"。<br>3. 缺 8 个 SG 仓：SMF2、CHS1、CHS2、SJC2、LAX1（这 5 个是 4PL Lite 客户仓）、SNA1、SAV2、IAH4；另缺 5 个 WesternPost 仓。<br>4. 深圳地址写"401 Building No.8"，库里是"3 期 8 栋 5 楼"。 | 按 SQL-1 重新生成。4PL Lite 客户仓不应该出现在面向所有客户的 FAQ 里，是否列出请用户定。 | SQL-1、SQL-8 |
| L181–185 | 出库费说明 | 没有提 4PL Lite 名单内的"客户 × 仓"不收操作费（第零节）。对普通客户仍适用，不算错，但 AI 拿它做计费调研会漏掉这个例外。 | 加一句例外说明，或注明"仅适用标准 3PL 客户"。 | 第零节；SQL-8 |

**未核实**

| 行 | 原文 | 原因 |
|---|---|---|
| L10 | 超过 10 种 SKU、单箱超 50 磅收附加费 | 属报价数据。在 `BIZ/Services/Billing` 下搜 SKU 数量阈值没有命中，没继续查费率表。 |
| L18 | 没有订单且没有库存的产品可以删除 | 没找到对应的校验代码。 |
| L32 | 满 7 个工作日提交未上网申诉 | 没找到 7 天的校验。翻译文件里的索赔类型叫"30 天内未上网"（`lang/app/zh.js:4848`），口径可能不同，需业务确认。 |
| L40 | 订单截止时间为当地中午 12 点 | 代码里只找到 SFP 截单时间，按仓配置，默认 14:15（`app/Foundation/Core/Traits/UtilsAwareTrait.php:1489–1491`）。普通订单的 12 点没找到系统约束，属运营口径。业务规则技能文件 L77 也写了 12 点。 |
| L50 | 只有还未拣货的包裹才可以取消 | 未查代码。 |
| L96 | 贴标 0.5 / 张 | 报价数据，未查。 |
| L141 | 转运处理时效 2 个工作日 | 运营口径。 |
| L149 | 充值一个半小时内到账 | 运营口径。 |
| L178–179 | 仓储费 = 库龄单价 × 体积 | 未对计费代码。 |
| L204 | 仅提供美国境内运输 | 费用组里有 GlobalPost、Yanwen、DHL Expedited（SQL-4），是否对客户开放国际件需业务确认。 |
| L246–270 | 客服响应 20 分钟、工单 1 个工作日、邮件 24 小时；仓库工作时间 08:30–17:30 | 运营口径。 |

**成立**

| 行 | 原文 | 依据 |
|---|---|---|
| L13、L262 | 支持 → 所有工单 / 支持中心 → 工单列表 | 菜单 1174；`lang/app/zh.js:98、102` |
| L82 | 退货 → 运输标签 | 菜单 1254，中文名"退货面单" |
| L116 | 承运商预约链接 /public/carrier/verification | `client/ShipSage/pages/public/carrier/verification.vue` 存在 |
| L147–149 | 充值方式 PayPal、Stripe、线下转账 | `client/ShipSage/components/pages/oms/billing/balance/dialog/v-dialog.vue:39–67`。支付宝是否走 Stripe 未核实。 |
| L153–168 | 美元和人民币对公账户 | 与 `client/ShipSage/components/pages/oms/billing/balance/info/v-info-bank-info.vue:13–76` 逐项一致 |
| L162 | "财务管理 - 余额"点充值 | `lang/app/zh.js:1465、1468` |

### 2.4 docs-index.md

- **指向不存在的文档：0 个。** 8 份 docs 文档、3 份 context 文档、技能文件都在。
- **漏掉的：**

| 实际存在 | 修改日期 | 建议的关键词 |
|---|---|---|
| `docs/ShipSage_POD_模块培训文档.md` | 08-13 | POD、底板、设计方案、印刷 |
| `docs/POD业务现状介绍-2026-10.md` | 10-21 | POD 现状、业务数据 |
| `docs/POD业务现状-取数SQL.sql` | 10-21 | 同上的取数 SQL |
| `docs/ShipSage_WMS_全景分析.md` | 08-17 | WMS、库内作业、拣货、盘点 |
| `docs/ShipSage_WMS_库存移动引擎深度分析.md` | 08-17 | 库存移动、移库、库存日志 |
| `docs/ShipSage_审批电子流与合同管理_用户操作指南.md` | 10-21 | 审批、合同管理、电子流 |
| `docs/使用指南/`（AI产品工作指南.md、Figma_给产品经理用的操作手册.md） | 11-30 / 03-21 | 工作方法类，是否入索引请用户定 |
| `context/ShipSage报价配置现状.md` | 03-21 | 未入索引，见 2.5 |

- L9、L12–16 指向的模块文档都是 2026-03-17 的版本。它们的内容是否过期不在本次范围，建议在索引里标上日期。
- 没有 4PL、4PL Lite、渠道成本、合同的关键词行。这些资料现在在 `prds/` 下，按关键词查不到。

### 2.5 ShipSage报价配置现状.md

| 行 | 原文 | 结论 | 依据 |
|---|---|---|---|
| 1 | 页面只能配置公司级报价，不能配置标准版本 | **成立**，与第零节"ADMIN 没有新建服务、费用版本、维护标准价的页面"一致 | 报价配置下只有"设置客户报价""定制报价列表"两项（菜单 1801、1802）；服务详情页只能从客户报价进入，链接带客户参数（`components/pages/admin/billing/quotation/company-quotation/table/v-table-shipping.vue:9`） |
| 2 | 公司级报价只能导入或填系数，不能在页面直接编辑 | **成立**（核实了运费） | 新增报价版本是上传文件（`components/standard/extends/biz/billing/quotation/service/dialog/v-dialog-add-quotation-version.vue` 的文件上传控件）；另一个入口是折扣（同目录 `v-dialog-discount-quotation-version.vue:77`）。仓内费的表格未逐个看。 |
| 3 | 难以把报价呈现给 OMS 客户 | **未核实**，是当时的问题陈述，不是事实 | 无 |

是否保留：

- 这份文件没有标题和日期，像 2026-03 立项时的问题笔记。
- `Dennis_PM/.agent`、`AGENT.MD`、`.claude` 下都搜不到对它的引用。
- 第零节"标准报价的真实结构"已经覆盖第 1 条，而且更完整。
- 建议把第 2 条（导入或系数）补进第零节，然后归档这份文件。
- 补充一个事实：OE 端在 2025-11 也有了"设置客户报价"（菜单 1893），这份文件和第零节都没提。

---

## 3. 菜单对比表

依据 SQL-6，只算 `type_id=1`、未删除、自身和上级都未停用的菜单。

| 端 | 文档有、现在没有（或已停用、写错） | 现在有、文档没有（括号内为创建日期，粗体为 2026-03 之后） |
|---|---|---|
| **OMS** | 计费 > 每日交易（实际叫"余额"）。发货计划、增值服务、转运计划的"列表 / 创建"子项：现在各只有一个菜单入口。 | **SFP 一级菜单**：入门指引、看板、仓库、运输模版、店铺、ASIN、配置（04-15）<br>**POD**：外链到 print.shipsage.com，四个子菜单空白品、设计、售卖品、上架记录都已停用（04-20），与第零节一致<br>**产品 > 安全库存**（05-26）<br>**计费 > 付款**下的付款列表、开票信息、我的发票（10-27）<br>**计费 > 我的合同**（10-27）<br>**支持中心 > 任务中心**（05-19）<br>**设置 > 非 Prime 订单 Buy Shipping 配置**（08-03）<br>已删除：计费 > 费用 > POD 费（09-01 建，现为删除状态） |
| **ADMIN** | L154–176 四节错误内容（见 2.2）<br>财务 > 审批（已停用）<br>退货 > 认领审批（已停用）<br>客户 > 邀请注册、客户费用调整（菜单里没有） | **POD 一级菜单**：全局概览、基础字典（规格值、测量维度、印刷面、印刷方式、公共属性）、品类、底板、款式检查、空白品、展示分类、报价（04-20 至 11-17）<br>**审批一级菜单**：列表、审批流配置、审批委托（10-27）<br>**客户 > 合同管理**（10-27）<br>**财务 > 冻结白名单**（04-27）<br>**计费 > 物流管理 > 渠道余额**（11-24）<br>**订单 > 订单同步失败**（11-17）<br>**支持 > 任务中心**（05-19）<br>**设置 > 菜单**（08-12）<br>**工具 > 面单队列**（10-21）、**上传图片工具**（03-17）<br>早就有但文档漏了：库存 > 托盘；报表约 28 项；工具下的 Receiving、Work Order Plan、VAS、Order、WMS Exclusions、Forecast Promotion；支持 > 索赔下的 Check List |
| **WMS** | "报表管理""操作"两节内容是错的<br>标签 > 生成标签、标签列表（实际无子菜单）<br>Job Types > ShipSage（现在只有 ShipBob Job） | **Labor Management 一级菜单**：Log Job、Working Hours、Shift & Assignment、Schedule、New Job、Labor Kanban（08-10、09-08）<br>**出库 > POD**：POD Pick Run、Sort、Print（04-29）<br>**库存 > Gaylord**（04-08）<br>**报表 > Heatmap**（07-08）<br>**设置 > Cameras**（10-13）、**播种车控制台**（10-14）<br>早就有但文档漏了：报表下的 Pick Runs、Picks、Packs、Relabels、Cycle Count Report、Productivity、Scorecard Report、Hot Products、Inventory Aging、Defectives Report、Return Put Away、Gaylord Progress；操作下的 Labor Staffing、CPO、Daily Shipment Report、KPI Summary、Time Clock History、Timesheet Approval、Job Type History、User Activity Log；工单 > 合并转运；入库 > 退货下的 Verify、List、Put Away |
| **WMS PDA** | 整个端文档都没有 | 入库（上架、入库扫描、退货上架）、出库（约 20 种拣货策略，含 **POD DTF、POD DTG** 04-29 和 05-14）、操作（盘点、移库、补货、Checklist）、设置。端建于 2025-03。 |
| **OE** | 无 | 文档只有客户、订单。实际还有：库存（SKU、箱、托盘）、退货（预录入、列表）、计费（余额、费用、账单、付款、设置客户报价 2025-11）、产品、服务（ASN、VAS、转运）、报表（准时发货、准时妥投）、通知、支持。菜单表里的名字仍叫"OE Admin"；按第零节它是 OEM 合作方门户。 |
| **BI** | 无 | 无，四组全部一致。菜单表和 `pages/bi/` 下都没有 POD 毛利或库内人工成本页面，也就是还没上线。 |
| **其他端** | 无 | **LAB 实验室**（03-23）：搜索、包裹信息查看、物流商对账渠道统计、Financial Summary<br>**VDM 供应商管理**（06-15）：供应商、产品目录、订单、推送日志<br>**SCM 供应链管理**（08-10）：概览、供应商、产品、采购单、ASN、库存、补货管道<br>PrintSage 是独立站点，不在这张菜单表里 |
| **4PL Lite** | 无 | **没有任何菜单入口**。菜单表里没有相关项，在 `pages/admin`、`oms`、`oe`、`wms` 下搜 4pl lite 和 self_operated 都没有命中。只有名单表（SQL-8）。ADMIN 和 WMS 的"4PL"菜单是 2023 年的合作仓链路，与第零节一致，不要当成 4PL Lite。 |

---

## 4. 关键 SQL

环境均为生产只读实例，2026-11-30 运行。带反引号的 SQL 存成文件后用 `-f` 执行。

**SQL-1 仓库主表**（`d:/code/.dbprobe/q/ctx_wh.sql`）
```sql
SELECT w.warehouse_id, w.warehouse_name, w.status, w.enable, w.sg, w.pl4, w.third_party, w.`order` AS o, w.transfer AS t, w.vas AS v, w.`return` AS r, w.asn AS a, w.from_address1, w.from_city, w.from_state, w.from_zip, w.from_country, w.from_phone, w.email, w.warehouse_owner_id, CAST(w.create_time AS CHAR) AS ct
FROM Production.GT_Warehouse w
WHERE w.sg = 1 OR w.warehouse_name LIKE 'SG-%' OR w.warehouse_id IN (1,100,101,109,113,114,116,117,118,119,120,121,122,123,124,125,130,131,132,133,134,135,136,137,19281,19282)
ORDER BY w.warehouse_id
```
结果：
- status=1 的 SG 美国仓 19 个。
- 归属 Gaatu（owner=1）的：MDW1(100)、SMF1(101)、ABE1(109)、ONT5(130)，加深圳(1)。
- 已停用：MEM1(103)、ATL1(112)、IAH1(116)。
- 2026 年新建：SMF2(132) 01-19、CHS1(133) 02-03、SAV2(19281) 和 IAH4(19282) 03-24、CHS2(134) 04-14、SJC2(135) 08-26、LAX1(136) 10-07、SNA1(137) 11-13。
- 开了退货的（r=1）：ONT3、ONT4、ONT5、SAV1、IAH3 等。SNA1 的 r=0。
- 城市：SMF1 是 Tracy，ONT1 是 Jurupa Valley，SAV1 是 Pooler。
- 另有 WesternPost 的 5 个仓（121–125，sg=0）和 VDM DOD(25075)。

**SQL-2 仓库归属方**
```sql
SELECT * FROM Production.GT_WarehouseOwner
```
结果 17 行：1 Gaatu、3 Allin、4 Fast Rite、6 Mei Warehouse、7 DDU HOUSTON、8 WesternPost、9 Brand Age、12 Lifement、13 Eccang、14 Xinfeiyang、15 Sybo、16 Diversity Hub、17 Sun-Mart 等。

**SQL-3 国内仓**
```sql
SELECT warehouse_id, warehouse_name, status, enable, sg, from_city FROM Production.GT_Warehouse WHERE warehouse_id IN (1,106,108)
```
结果：1 ShenZhen status=1；106 Ningbo status=0；108 Vendor Warehouse status=1。

**SQL-4 各仓当前生效的费用组**（`ctx_sg_wh.sql`）
```sql
SELECT w.warehouse_id, w.warehouse_name, GROUP_CONCAT(DISTINCT g.display_name ORDER BY g.display_name SEPARATOR ', ') AS products
FROM `app.shipsage.com`.app_shipsage_service_group_warehouse gw
JOIN `app.shipsage.com`.app_shipsage_service_group g ON g.service_group_id = gw.service_group_id AND g.deleted = 0 AND g.disabled = 0
JOIN Production.GT_Warehouse w ON w.warehouse_id = gw.warehouse_id
WHERE gw.deleted = 0 AND gw.disabled = 0 AND NOW() BETWEEN COALESCE(gw.start_date, '2000-01-01') AND COALESCE(gw.end_date, '2099-12-31')
GROUP BY w.warehouse_id, w.warehouse_name ORDER BY w.warehouse_name
```
结果 21 个仓：
- ABE1 有 23 个，含 UniUni、SpeedX、Ontrac、GOFO Parcel、SG Parcel-2、SG Ground-1、UPS、FedEx、USPS。
- MDW1 有 28 个，ONT5 有 27 个，SMF1 有 25 个。
- IAH2、ONT1、ONT2、SAV1 没有 SG Parcel。
- CHS1、CHS2、SMF2 只有 FedEx、FedEx Ground；SJC2 是 FedEx Ground + GOFO Parcel；SNA1 是 FedEx Ground + GOFO Parcel + OnTrac Ground；IAH4、SAV2 只有 FedEx Ground。
- 已停用的 ATL1、IAH1 仍有生效配置行，说明这张表只能当配置看，不能当"在用"看。

费用组清单（`ctx_sg.sql`）：
```sql
SELECT service_group_id, group_name, display_name, disabled, deleted FROM `app.shipsage.com`.app_shipsage_service_group ORDER BY service_group_id
```
结果 38 行，5 行已删除。

**SQL-5 端一级节点**（`ctx_perm_l3.sql`）
```sql
SELECT permission_id, pid, permission_name, permission_name_zh, level, position, type_id, url, disabled, deleted, CAST(created_at AS CHAR) AS created_at FROM `app.shipsage.com`.app_system_permission WHERE level = 3 ORDER BY pid, position
```
结果，ShipSage（pid=3）下未删除的端：OMS 830、WMS 915、WMS PDA 1503、BI 1238、Admin 879、OE 1672、VDM 2017（2026-06-15）、LAB 1948（2026-03-23）、SCM 2051（2026-08-10）、Developer 916。POD 1977 和 VAS 1373 已删除。

**SQL-6 菜单树**（`ctx_perm_tree.sql`，全量结果 599 行在 `d:/code/tmp/ctx_perm_tree.tsv`）
```sql
WITH RECURSIVE t AS (
  SELECT permission_id, pid, permission_name, permission_name_zh, level, position, type_id, url, disabled, deleted, created_at,
         CAST(permission_name AS CHAR(1000)) AS path, CAST(LPAD(position,4,'0') AS CHAR(1000)) AS sortkey, permission_id AS app_id, disabled AS anc_dis, deleted AS anc_del
  FROM `app.shipsage.com`.app_system_permission WHERE permission_id IN (830, 915, 1238, 879, 1672, 2017, 1948, 2051, 1503)
  UNION ALL
  SELECT p.permission_id, p.pid, p.permission_name, p.permission_name_zh, p.level, p.position, p.type_id, p.url, p.disabled, p.deleted, p.created_at,
         CONCAT(t.path, ' > ', p.permission_name), CONCAT(t.sortkey, '-', LPAD(p.position,4,'0'), '.', p.permission_id), t.app_id, GREATEST(t.anc_dis, p.disabled), GREATEST(t.anc_del, p.deleted)
  FROM `app.shipsage.com`.app_system_permission p JOIN t ON p.pid = t.permission_id
  WHERE p.level <= 6
)
SELECT app_id, permission_id, level, type_id, anc_dis AS dis, anc_del AS del, path, permission_name_zh AS zh, url, CAST(created_at AS CHAR) AS created
FROM t WHERE type_id IN (0,1) ORDER BY app_id, sortkey
```
结果摘要见第 3 节。本报告引用的关键菜单号：
- OMS：SFP 1969–1976；POD 1978–1982；安全库存 1999；付款子项 2110–2114；我的合同 2115。
- ADMIN：POD 1983–1985、2022、2064–2070、2082、2096、2128；审批 2103–2108；合同管理 2109；冻结白名单 1986；渠道余额 2144；订单同步失败 2129。
- WMS：Labor Management 2044–2050、2083；出库 POD 1987–1990。
- OE：设置客户报价 1893。

辅助查询：
- 表结构：`SHOW COLUMNS FROM `app.shipsage.com`.app_system_permission`。
- 各层分布（`ctx_perm_l.sql`）：`SELECT level, type_id, deleted, disabled, hidden, COUNT(*) AS n FROM `app.shipsage.com`.app_system_permission GROUP BY level, type_id, deleted, disabled, hidden ORDER BY 1,2,3,4,5`

**SQL-7 最低余额分布**（`ctx_minbal.sql`）
```sql
SELECT minimum_balance, COUNT(*) AS n FROM `app.shipsage.com`.app_system_company_payment WHERE deleted = 0 AND disabled = 0 GROUP BY minimum_balance ORDER BY n DESC LIMIT 15
```
结果：50.00 有 810 家；0.00 有 376 家；100.00 有 202 家；1.00 有 35 家；10.00 有 20 家；0.01 有 15 家；1000.00 有 5 家；其余零星。

**SQL-8 4PL Lite 名单**（`ctx_lite.sql`）
```sql
SELECT * FROM `app.shipsage.com`.app_shipsage_company_self_operated_warehouse
```
结果 6 行（客户 × 仓）：3027×135、3032×135（SJC2）；2716×132、133、134（SMF2、CHS1、CHS2）；3040×136（LAX1）。全部启用，建于 2026-10-13 和 10-26。

---

## 5. 范围外的顺带发现

- 业务规则技能文件第一节的仓库表（L65–74）城市有三处与库里不符：SMF1 写 Stockton，库里是 Tracy；ONT1 写 Ontario，库里是 Jurupa Valley；SAV1 写 Savannah，库里是 Pooler。该表已注明"可能过期"，但 AI 仍会照抄。
- 同一文件 L63 举的新增仓例子漏了 SMF2、CHS1、SJC2、LAX1、SAV2、IAH4。
- `client/ShipSage/CLAUDE.md` L12 把 OE 写成"Order entry"，与第零节"OE 是 OEM 合作方门户"冲突。这是公司仓库的文件，只报告。

相关路径：
- 被核查文件：`d:/code/Dennis_PM/context/`
- 事实基准：`d:/code/Dennis_PM/.agent/skills/shipsage-business-rules/SKILL.md`
- 审核标准：`d:/code/Dennis_PM/.agent/rules/review-standards.md`
- 菜单树全量导出：`d:/code/tmp/ctx_perm_tree.tsv`
- 查询文件：`d:/code/.dbprobe/q/ctx_*.sql`
