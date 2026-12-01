# 核查记录：POD业务现状介绍-2026-10.md 及配套 SQL（2026-12-01）

作者：dennis.he

**汇总：共核对 111 条（正文 94 条、SQL 文件 17 条）。成立 44，改正 38，补充 22，删除 1，未核实 6。** 第四部分的经营数字（约 60 个）按要求不重算，不计入以上条数。

核对依据：
- 代码：`d:/code/app.gaatu.com` HEAD `8168ecd721`（2026-11-24，已确认是 origin/master 的祖先；"已上线"指已合入 origin/master，本地 origin/master 停在 2026-11-25）。`d:/code/print.shipsage.com` HEAD `4d12b54`（2026-10-29），引用时注明。下文代码路径省略前缀 `app/Modules/Application/ShipSage/`。
- 数据库：生产只读实例（`node d:/code/.dbprobe/pod_run.js`），2026-12-01。只跑了表结构、维表、小表和带索引的小查询；改过的 SQL 只做了 EXPLAIN。
- 通读：两份文件都已全文读完。

---

## 一、正文逐条

### 摘要

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| 1 | "客户出图案和销售渠道" | 改正 | "销售平台上的店铺" | 用户要求：指销售平台的"渠道"统一改"销售平台" |
| 2 | "2026 年 4 月启动，5 月底面向市场上线" | 未核实 | 保留；首页核查块列为未核实 | 4 月启动有佐证：`Production.app_pod_design_schemes` 最早 2026-04-21，`app_pod_listing_publish` 最早 04-21，print.shipsage.com 首次提交 04-27。"5 月底上线"找不到上线记录（PrintSage 订单表 `app_pod_order` 最早 2026-06-03） |
| 3 | "加上原有 ShipSage OMS 大客户入口" | 改正 | 大客户用 OMS 账号登录 PrintSage 做设计和上架，订单和账单在 OMS 看 | 用户确认事实：上架只在 PrintSage，OMS 的 POD 上架页已停用。`POD/Repositories/B2C/Concerns/B2cStoreScopeTrait.php:5-15`（非公共公司在 PrintSage 里用公司在 OMS 的店铺） |
| 4 | 四类客户 | 成立 | — | `ADMIN/Repositories/Pod/PodOverviewRepository.php:16-26, 51-56` |
| 5 | "**渠道**：卖家可以一键上架到 Shopify、TikTok Shop、Etsy、SHEIN、Amazon…Temu 已支持大客户使用" | 改正 | 标题改"销售平台"；Temu 补"用大客户在 OMS 里已有的 Temu 店铺" | 平台清单：`POD/Repositories/B2C/StoreRepository.php:710-725`（`siteTypeForPlatform` 只有 shein/tiktok/amazon/shopify/etsy），`:745-750`（TEMU_OMS 走公司店铺）；print.shipsage.com `app/routes/app.stores.jsx:281-290`（Temu `ready: false`，10-29 版） |
| 6 | "约 97% 的订单由自有美国 SG-ONT5 仓车间生产" | 补充 | 补"截至 10-21"、ERP 仓库 130、加州 Ontario；补 11-25 起底衫改 S&S、鑫飞扬停用 | SQL：`SELECT warehouse_id, warehouse_abbr, location, status FROM Production.GT_Warehouse WHERE warehouse_id=130` → SG-ONT5 / Ontario / status 1；`POD/Enum/AllowedWarehouse.php:15`（`ALLOWED_IDS = [130]`，注释写 NJ 是错的）；用户确认事实 |
| 7 | 铁律"小B、小C、Shopify 先收钱后生产" | 补充 | 补"大B 发货后按包裹计费" | `app/Console/Kernel.php:2389-2393`（扣款成功订单才变 SYNCED，失败变 POD_BILLING_FAILED）；`OMS/Repositories/Fees/PodFeesRepository.php:15-54` |
| 8 | "只做美国，英文，美元" | 成立 | 补"只发美国地址" | print.shipsage.com `app/lib/regions.js:1-8`（国家只有 US，10-29 版）；`POD/Repositories/PodPricingRepository.php` 币种默认 USD |
| 10 | "在推进：定价配置后台即将发布；印花库…S&S 底衫采购等在开发中" | 改正 | 改成"10-21 之后上线的"：定价后台（10 月底起在用）、S&S 按单采购（11-25 起）、印花库与 AI 图片工具、效果图模板库与批量上架（11 月上线，只对 Gaatu 开放） | 见第 77–83 条 |

（第 9 条"规模"是快照数字，不核。）

### 一、POD 是什么

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| 11 | 1.1 表"空白衣库存"、"销售渠道（自己的…店铺）" | 改正 | 空白衣补"11-25 起向 S&S 按单采购"；"销售渠道"改"销售平台上的店铺" | 用户确认事实；用户要求改"销售平台" |
| 12 | 1.1"订单自动回到 ShipSage，我们印到空白衣上再发给买家" | 成立 | — | `PodOverviewRepository.php:34-37`（订单链路） |
| 13 | 1.2"空白衣是我们（或供应商）的" | 补充 | 补"大B 也可以用自己的空白衣" | `PodFeesRepository.php:28-31`（客户自带底衫的订单不收 POD 费、走普通 3PL 费） |
| 14 | 1.3 收费公式 | 成立 | 补一个算例 | `POD/Repositories/PodPricingRepository.php:311-350`（`buildPricingResult`）、`:375-420`（`buildAmountDetail`，公式 `unit_blank + unit_print + (face_count − 1) × face_surcharge`，运费 `FR + (qty − 1) × ADD`） |
| 15 | "价格按「款式 × 工艺」配置" | 改正 | "按「空白衣 SKU × 工艺」配置，后台按款式归集管理" | `PodPricingRepository.php:163-245`（三张费率表都按 `catalog_id` + `print_method` 查）；后台 `ADMIN/Repositories/Pod/PodPricingRepository.php:7-27`、`client/ShipSage/lang/pod/zh.js:556`（"报价按款式管理…再查看/配置其 SKU 报价"） |
| 16 | "支持按时间段生效" | 成立 | — | `PodPricingRepository.php:191-193, 215-217, 238-240`（`start_date <= 日期 <= end_date`） |
| 17 | "支持为单个客户（公司或个人卖家）单独定价，单独定价优先" | 补充 | 写明查价顺序：个人卖家专属价（只对独立站卖家）→ 公司专属价 → 平台标准价 | `PodPricingRepository.php:178-245`（Pass 0 仅 `merchantCompanyId == config('b2c.company_id')` 即 200 时查 `APP/PodBaseFeeRateUser`） |
| 18 | "运费分标准运费，以及 UPS 次日达 / 隔日达两档加急，并支持仓库自提" | 补充 | 补"加急各有首件和续件价，续件没配时按标准续件价；自提不收运费" | `PodPricingRepository.php:9-23`（FR / ADD / SDD / NDA / 2DA / NDA_ADD / 2DA_ADD，NDA_ADD、2DA_ADD 缺省回落 ADD）；`:395-398`（自提运费清零） |
| 19 | "独立站对消费者目前不加价" | 成立 | — | `config/b2c.php:149-154`（`unit_price_markup => 0`） |
| 20 | "另收销售税（由 Stripe 自动计算）" | 成立 | — | `POD/Repositories/B2C/Checkout/SessionRepository.php:451, 1071`（`automatic_tax enabled`） |

### 二、发展历程

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| 21 | 4 月各项 | 未核实 | 表下加注 | 只能佐证 4 月有设计和刊登数据（见第 2 条）；具体功能上线日期没有逐项查 |
| 22 | "5 月 26 日独立站首次上线" | 未核实 | 表下加注；速查里标"日期未核实" | print.shipsage.com 独立站结账、销售税的提交 2026-05-26 起陆续合入（`afb77b2` "Sales Tax"、`8676606` PR #5），但 `app_pod_order` 最早一条 2026-06-03 |
| 23 | 6 月：连接 SHEIN/TikTok/Amazon 店铺、合作工厂代发上线 | 成立 | — | `app_pod_user_platform_account` 最早 2026-06-16；`app_vdm_fulfillment` 最早 2026-06-16（SQL：`SELECT MIN(created_at) …`，生产，12-01） |
| 24 | 7 月：Etsy 上架、POD 收入报表等 | 成立 | — | origin/master 合入：`4dcaa0055a` 07-08 IT-14494 Etsy；`95ff5175a6` 07-09 IT-15081 POD Revenue |
| 25 | 8 月：AI Studio 拆两个工具；OMS 大客户 POD 计费 8 月底至 10 月上旬 | 成立 | — | `87c665757f` 08-04 IT-15117；IT-14890 合入 08-26 至 09-03（`907c9f0247` … `793e1b202c`）；外部大B 第一笔 POD 费计费日期 08-27（见第 72 条） |
| 26 | 9 月：支持裤子、达人分佣 | 成立 | — | `9c965dc8af` 09-02 IT-15325（款式配置，支持裤子；尺码维度 WAIST/HIP/INSEAM/THIGH 在 `app_pod_size_dimension`）；`27c0c6d61b` 09-03 IT-15579 PartnerStack |
| 27 | 10 月："品牌邮件切换为 printsage.com；多项大功能在开发中" | 补充 | 补"定价配置后台和设计锁定开关 10 月 21 日发布" | `645e9ac99b` 10-10 IT-16243（邮件改 printsage）；`9f697d4058` 10-21 IT-15849 定价配置；`01bfa64ccf` 10-21 IT-16717 设计锁定开关 |
| 28 | （原文无 11 月） | 补充 | 新增 11 月一行 | 效果图模板库、批量上架、印花库、AI 图片工具、组合上架随 `a6b65d065f`（11-04 PR #8870）进 master；`e7d2c40830` 11-16 IT-17066 印花库增强；`8274c36e4e` 11-16 IT-16624 S&S 采购；11-25 起启用和鑫飞扬停用按用户确认事实 |

### 三、现在能做什么

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| 29 | 3.1 大B"从哪里进来：ShipSage OMS 后台（也可用同一账号登录独立站做设计）" | 改正 | 用 OMS 账号登录 PrintSage 做设计、上架到公司在 OMS 里已有的店铺；订单和账单在 OMS 看 | 用户确认事实（上架只在 PrintSage）；`B2cStoreScopeTrait.php:5-15` |
| 30 | 3.1 大B"每个包裹发货后计费，进入客户账户余额和月度账单" | 补充 | 补"只对用平台或供应商空白衣的订单收 POD 费" | `PodFeesRepository.php:15-54`（按包裹计费、写 `app_shipsage_balance_pod_fees`、扣余额、进账单；只对平台（公司 2）或供应商底衫收） |
| 31 | 3.1 小B"定时批量扣款，扣款成功才生产" | 成立 | — | `Kernel.php:2379-2393`（`pod:b2c-billing:aggregate-and-charge`、`stripe-payment-poll`） |
| 32 | 3.1 小C"结账时先付款（Stripe），付款成功才生产" | 成立 | — | `Kernel.php:2369-2374`（`pod:b2c-checkout:store.by-poll-payments` 对账 POD_PAYING）；`SessionRepository.php` |
| 33 | 3.1 Shopify 应用商家"定时批量扣款，扣款成功才生产" | 成立 | — | `Kernel.php:2338-2352`；`POD/Repositories/PodBillingRepository.php:33-46` |
| 34 | （原文无扣款时间） | 补充 | 3.1 下加：美西 6–15 点每小时、另加 21 点和 3 点；Shopify 第 15 分、小B 第 30 分 | `Kernel.php:2340-2341`（`15 3,6-15,21 * * *`，America/Los_Angeles）、`:2383-2384`（`30 3,6-15,21 * * *`） |
| 35 | 3.2"DTF、DTG 两种，暂不支持刺绣、热升华、UV" | 成立 | — | `POD/Enum/PrintMethod.php`（只有 1 DTF、2 DTG） |
| 36 | 3.2"以服装为主，9 月起支持裤子；新增款式不需要开发" | 成立 | 补品类举例（卫衣、婴儿连体衣、宠物服饰） | `Production.app_pod_product_type`（T-Shirt、S&S Sweatshirt、Infant Bodysuit、Pet 等，12-01 查）；第 26 条 |
| 37 | 3.2"印刷位置：前、后、左右袖、领标（内 / 外）等" | 改正 | 前、后、左袖、右袖、领标（内 / 外）、环绕，共 7 种 | `SELECT * FROM Production.app_pod_face` → Front/Back/Left/Right/Inside Label/Outside Label/Wrap（11-30 核查报告 SQL⑤；print.shipsage.com `app/lib/publish/constants.js:40-45` 引用同一 1–7 字典） |
| 38 | 3.2"设计时自动检查清晰度；DTG 限制最大印刷尺寸" | 补充 | 补"按印区实际尺寸换算 DPI"和"最大 14 × 16 英寸" | `POD/Enum/PodDpiStatus.php`；`POD/Services/CatalogService.php:20-21`（`DTG_MAX_WIDTH_IN = 14.0`、`DTG_MAX_HEIGHT_IN = 16.0`）；print.shipsage.com `app/lib/builder/BuilderMobileView.jsx:178-179` |
| 39 | 3.3 在线设计器电脑端 + 手机端 | 成立 | — | print.shipsage.com `app/lib/builder/BuilderDesktopView.jsx`、`BuilderMobileView.jsx` |
| 40 | 3.3 灵感出图"可附参考图，一次 4 张透明底，卡通、复古、线稿、水彩" | 成立 | — | print.shipsage.com `app/routes/app.ai-studio.jsx:1-14, 47-50, 511` |
| 41 | 3.3 模特效果图"合成到模特穿着的场景图上" | 改正 | "把做好的设计（可附空白衣照片）合成为 4 张商品场景图" | `app.ai-studio.jsx:9-10`（"your finished design (+ optional blank product photo) → four lifestyle product photos"） |
| 42 | 3.3"设计一旦下单或上架即锁定" | 改正 | "第一次付款成功或第一次上架成功时锁定，不能改不能删，只能复制；Gaatu 运营可手动加锁解锁（10-21 起）" | `POD/Repositories/B2C/DesignRepository.php:28-34`（首笔已付订单或首次上架成功时 DRAFT→LOCKED；IT-16717 Gaatu 可手动切换）、`:516-530`、`:658-672` |
| 43 | 3.4 上架流程"可按成本加价比例批量定价" | 成立 | 补"上架只在 PrintSage，OMS 原 POD 上架页已停用" | print.shipsage.com `app/lib/publish/PublishDialog.jsx:163`（`markupPct`）；用户确认事实 |
| 44 | 3.4 Shopify"可直接上线或存草稿" | 成立 | — | `POD/Repositories/B2C/ListingRepository.php:3145-3158`（`resolveListingMode`：Shopify 按卖家选择 draft/active） |
| 45 | 3.4 TikTok"以草稿形式上架" | 补充 | 补"卖家到 TikTok 后台补品牌后自己提交审核" | `ListingRepository.php:3157`（其他平台一律 draft）；print.shipsage.com `app/lib/publish/constants.js:66-70` |
| 46 | 3.4 Etsy"以草稿形式上架，含个性化定制订单" | 成立 | — | 同上 `:85-89` |
| 47 | 3.4 SHEIN"提交审核" | 改正 | "提交 SHEIN 审核后，系统自动撤回到草稿箱；撤不回时卖家手动撤回" | print.shipsage.com `constants.js:60-64`；`ListingRepository.php:68`（"SHEIN's recall-to-draft-box"） |
| 48 | 3.4 Amazon"直接上线" | 成立 | 补"Amazon 没有草稿" | `ListingRepository.php:3147-3149` |
| 49 | 3.4 Temu"暂未开放；大客户已有 Temu 店铺可用" | 补充 | 补"提交后进 Temu 核价，核价通过自动上线" | print.shipsage.com `app.stores.jsx:288`（`ready: false`）、`constants.js:91-100`；`StoreRepository.php:749`（TEMU_OMS = 26） |
| 50 | 3.4 Walmart / eBay 未接入 | 成立 | — | `StoreRepository.php:710-725` |
| 51 | 3.4"目前上架为一次一个设计、一个店铺。批量上架正在开发中" | 改正 | "10-21 时如此；11-04 起有批量上架，依赖效果图库，效果图库目前只对 Gaatu 开放" | `POD/Repositories/B2C/BulkListingRepository.php:13-37`；`config/b2c.php:56-69`（`library_company_ids => [1]`）；`POD/routes/api.php:41-52`；SQL：`SELECT listing_mode, company_id, COUNT(*) FROM Production.app_pod_publish_batches GROUP BY 1,2` → 只有公司 1 的 16 个 independent 批次（11-04） |
| 52 | 3.5 流程图（收款闸门 → 智能分配） | 补充 | 加"需向 S&S 采购底衫的订单：待采购 → 每天美西 14:30 下单 → 待到货 → 到货后放行"；闸门注明大B 不过闸门 | `SCM/Repositories/OrderPurchaseRepository.php:14-50`；`Kernel.php:266-273`（`30 14 * * *` 美西）；`DB/ERP/Enum/TransactionStatus.php:42, 46` |
| 53 | 3.5 自有产能"SG-ONT5、DTF/DTG 分开排产、每 3 分钟生成印刷图、扫码作业" | 成立 | 补仓库 130 / Ontario；补"批次内全部发货扫描后自动置为完成" | `Kernel.php:3380-3394`（`*/3` 生成印刷图、`*/1` 完成批次）；`WMS/Enum/PodStatus.php:9-14` |
| 54 | 3.5"系统已接入 3 家（鑫飞扬、飞扬银河、美可印），目前实际接单的只有鑫飞扬（累计 102 单）" | 改正 | 保留 10-21 的说法，补"飞扬银河已删除、美可印未启用；鑫飞扬 2026-11-25 起停用，目前没有启用中的代发工厂"；另起一条"底衫采购"写 S&S | SQL：`SELECT vendor_id, vendor_name, fulfillment_mode, status, deleted, updated_at FROM Production.app_vdm_vendor` → 鑫飞扬 mode 1 status 0（11-23 改）、飞扬银河 mode 1 deleted 1、美可印 mode 1 status 0、S&S mode 2 status 1；`VDM/Enum/VdmFulfillmentMode.php:8-17`（1 代发、2 采购，S&S 不走代发）；`VDM/Repositories/VendorRepository.php:335-336`（status = 1 才算启用） |
| 55 | 3.5"每 15 分钟自动下单、推送、回传状态" | 成立 | — | `Kernel.php:284-305` |
| 56 | 3.5"工厂直发（贴我们的面单）" | 成立 | — | `VDM/Repositories/FulfillmentRepository.php:945, 1625, 2470`（把我们生成的面单和单号传给工厂） |
| 57 | 3.5"标准快递，或 UPS 次日达 / 隔日达，或仓库自提；只发美国" | 成立 | — | 第 18 条；print.shipsage.com `app/lib/regions.js:1-8` |
| 58 | 3.6"Stripe 在线支付，自动算销售税，支持优惠码" | 成立 | — | `SessionRepository.php:451`；`POD/Repositories/B2C/Checkout/CouponRepository.php:6-9`（Stripe 优惠码） |
| 59 | 3.6"每天多次汇总扣款；失败暂停生产，卖家可在页面上重试" | 成立 | 补"时间见 3.1" | `POD/Repositories/B2C/BillingRepository.php:101`（`store.by-retry-payment`）；`PodBillingRepository.php:24`（Shopify 商家重试） |
| 60 | 3.6"订单取消后自动原路退回信用卡" | 成立 | 补"每 10 分钟执行" | `Kernel.php:2357-2361, 2399-2405` |
| 61 | 3.6"大客户发货后按包裹计 POD 费，进 OMS 余额和账单，可导出明细" | 成立 | — | `PodFeesRepository.php:15-54`；`client/ShipSage/components/pages/oms/billing/fees/pod-fees/table/v-table.vue:47-48, 90` |
| 62 | 3.6"已接入 PartnerStack，按推荐注册用户的消费自动计佣" | 成立 | — | `Kernel.php:2430-2433`（`pod:affiliate:report` 每分钟）；print.shipsage.com `app/lib/affiliate.server.js:1-16` |
| 63 | 3.6"收入报表按独立站买家、独立站卖家、Shopify 卖家分别统计" | 补充 | 补"大B、Gaatu 两行是占位，固定为 0" | `ADMIN/Repositories/Pod/PodRevenueSummaryRepository.php:19-24, 225-228` |

### 四、经营数据（只核文字和口径）

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| 64 | "统计口径与 Admin 后台「POD 概览」「财务 › 收入 › POD」一致" | 改正 | 改成"口径按后台代码"，并说明 12-01 发现当时 SQL 有几处和后台不一致、已改 SQL、数字未重算、可能影响哪几处 | 见本文第二节 S1–S17 |
| 65 | 4.2 大B"做过 POD 设计的 OMS 公司，新增 2 家" | 补充 | 说明里补"合作模式为 0；新增 = 第一个设计在近 30 天内" | `PodOverviewRepository.php:194-208`（`getBigBCompanyIds`）、`:331-362`（新增按 `first_design_at`） |
| 66 | 4.2 Shopify 应用商家"做过设计的商家" | 补充 | 补"在 Shopify 租户表里、且做过设计" | `PodOverviewRepository.php:216-230`（`getShopifyCompanyIds`，不看合作模式） |
| 67 | 4.2 小B"近 30 天新增 4 个" | 改正 | 数字不改；说明里写"当时按'近 30 天有过绑店'取，按'最早绑店时间在近 30 天内'未重算"；补"按店主计" | 原 SQL E2（`store_bindings_last_30d`）；`PodOverviewRepository.php:286-318`（`getB2cNewCustomerCount`：`GROUP BY user_id HAVING MIN(created_at) >= cutoff`）；`:253-260`（按店主 user_id） |
| 68 | 4.2 小C"独立站注册用户" | 成立 | 补"公共公司 200 下未删除的用户" | `PodOverviewRepository.php:237-246, 292-302` |
| 69 | 4.3"小C 的订单行包含未付款和已取消的订单" | 改正 | "所有分层的订单行都含已取消和未付款的订单，与后台一致；要排除已取消用 SQL E4、E5 注释掉的条件"；补"按下单时间归月" | `PodOverviewRepository.php:370-418`（公司级不排除已取消）、`:450-491`（独立站只按 `o.deleted = 0` 和账号类型过滤） |
| 70 | 4.4"收款金额（含税毛收入）" | 补充 | 表下补各列的归月时间字段 | E7 按 `paid_at`、A2 按 `pay_time`、A3 按 `action_date`（发货时间，`PodFeesRepository.php:41-42`） |
| 71 | 4.4"扣除税、退款和 Stripe 手续费后的净收入" | 成立 | — | `PodRevenueSummaryRepository.php:26-28, 99, 164`（2.9% + $0.30；B2C 先扣税再按退款比例折算） |
| 72 | 4.4"大客户 POD 计费 8 月底才上线，此前按普通 3PL 费用结算" | 成立 | 补"外部大B 第一笔计费是 8 月 27 日发货的包裹" | SQL（生产，12-01）：`SELECT CASE WHEN f.company_id=1 THEN 'gaatu' WHEN f.service_order_id>0 OR c.cooperation_mode_id=5 THEN 'shopify_app' ELSE 'external_big_b' END seg, COUNT(DISTINCT f.company_id), MIN(f.action_date), MIN(f.created_at) FROM `app.shipsage.com`.app_shipsage_balance_pod_fees f LEFT JOIN `app.shipsage.com`.app_system_company c ON c.company_id=f.company_id WHERE f.deleted=0 GROUP BY seg` → external_big_b 1 家，最早计费 2026-08-27、最早生成 08-28 |
| 73 | 4.4"Gaatu 自营为集团内部结算金额，按包裹发货后计费" | 补充 | 补"4–7 月的金额是 8 月底计费上线后按原发货日期回补的" | 同上 SQL → gaatu 最早计费日期 2026-05-18，最早生成 2026-08-25；`PodFeesRepository.php:41-42`（"historical rerun uses the rate that was active then"） |
| 74 | （原文无）外部大B / Gaatu 两列的来源 | 补充 | 表下说明：两列取自 POD 费用表，要按公司分开，并排除同表里 Shopify 应用商家的扣卡明细 | 同上 SQL → 同一张表里还有 shopify_app 13 家（2026-05-26 起）；`PodBillingRepository.php:54-72`（扣卡成功后写 `balance_pod_fees`，`service_order_id > 0`） |
| 75 | 4.5"合计 4,182 行，与 4.3 节的 4,176 行有 6 行口径差异" | 补充 | 补可能原因：同一店铺名对应多个销售账号时一行被算进多个平台；SQL 已改，未重算 | SQL（生产，12-01）：`SELECT COUNT(*), SUM(n), SUM(diff_site) FROM (SELECT ebay_username, COUNT(*) n, COUNT(DISTINCT site_type)>1 diff_site FROM Production.GT_UserProfile GROUP BY ebay_username HAVING COUNT(*)>1) x` → 60 个店铺名重名、涉及 128 个账号、16 个跨平台；原 E8 按 `ebay_username` 联表后 `GROUP BY platform`。是否就是这 6 行未核实 |
| 76 | 4.6 工厂代发说明 | 补充 | 补"鑫飞扬 2026-11-25 起停用" | 用户确认事实；第 54 条 SQL |

### 五、正在推进的工作

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| 77 | "即将发布：定价配置后台…支持导入" | 改正 | "已上线（10-21 发布，10 月底起在用）：维护标准报价、客户报价、运费报价，按款式管理，支持导入导出" | `9f697d4058` 10-21 合入；`client/ShipSage/pages/admin/pod/pricing`；`lang/pod/zh.js:552-556`；SQL（生产，12-01）：`SELECT action_type_id, COUNT(*), MIN(created_at), MAX(created_at) FROM `app.shipsage.com`.app_shipsage_fee_action WHERE action_type_id BETWEEN 21 AND 27 GROUP BY action_type_id` → 上传（25）42 次，最早 2026-10-30；同步（27）57 次；`DB/APP/Enum/FeeActionType.php:29-35` |
| 78 | "即将发布：设计锁定开关（内部使用）" | 改正 | "已上线（10-21）：只对 Gaatu 开放" | `01bfa64ccf` 10-21；`DesignRepository.php:658-672`（`update.by-toggle-lock`，`validateCanToggleLock`） |
| 79 | "开发中（内部测试）：印花库 + AI 图片工具…批量设计；任务中心" | 改正 | "已上线（11-04，只对 Gaatu 开放）" | 随 `a6b65d065f` 11-04 进 master（`ImageToolTaskRepository` 的首个提交是该合并的祖先、不是其第一父提交的祖先）；`config/b2c.php:42-54`（`image_tools_company_ids => [1]`、`batch_design_company_ids => [1]`）；生产 `app_pod_assets` 公司 1 有 2291 行 |
| 80 | "开发中：效果图模板库 + 批量上架：标准化套图模板，多个设计一次上架；Etsy 多设计合并上架" | 改正 | "已上线（11-04，只对 Gaatu 开放）：效果图模板库 + 批量上架"；"多设计合并上架"移到新的"组合上架"行 | 第 51 条；`config/b2c.php:56-69` |
| 95 | "方案设计：设计 × 颜色 × 尺码三维变体上架" | 删除 | 从"方案设计"删掉，并入新行"代码已有，生产未见使用：组合上架（多个设计合成一个平台商品，变体为设计 × 颜色 × 尺码）" | `POD/Repositories/B2C/BulkListing/CombinedRepository.php:14-29`（IT-16127，11-04 进 master）；生产 `app_pod_publish_batches` 没有 `listing_mode = 'combined'` 的批次 |
| 81 | "开发中：AI 生成上架标题（Etsy / TikTok）" | 未核实 | 保留"开发中"，表下注"11-24 代码里没有找到" | 在 `POD/`、`OMS/` 和 print.shipsage.com 里搜 AI 标题相关写法，没有结果 |
| 82 | "开发中：S&S Activewear 底衫采购" | 改正 | "已上线（2026-11-25 起）：每天汇总待采购订单向 S&S 下单，到货后放行生产；S&S 款式库存每 2 小时同步" | `8274c36e4e` 11-16 合入 IT-16624；`OrderPurchaseRepository.php:14-50`；`Kernel.php:266-281, 315-321`；用户确认事实。**生产使用情况见第三节第 1 条** |
| 83 | "开发中：自动识别印刷区域、云打印" | 改正 | 拆两行："已上线：自动识别印刷区域（S&S 款式同步后自动算印区，后台款式检查页复核）"；"开发中：云打印" | IT-16618 随 IT-16624 11-16 进 master；`client/ShipSage/pages/admin/pod/style-check.vue:8`；`POD/Enum/PodPrintAreaMode.php`；云打印在 `app/Modules` 里没有找到相关代码 |
| 84 | "方案设计"其余 5 行（已上架商品回改、Etsy 买家自供图案、AI 带货视频、印前智能修稿、Whatnot / 团体定制） | 未核实 | 保留；"Whatnot 直播电商渠道""开拓新渠道"改"销售平台" | 方案阶段，代码不涉及 |

### 六、当前的边界与短板 / 速查

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| 85 | 市场：只做美国 | 成立 | — | 第 8 条 |
| 86 | "自有产能集中在 SG-ONT5 一个仓，合作工厂代发仅占约 2%" | 改正 | "10-21 时代发约占 2%，11-25 鑫飞扬停用后没有启用中的代发工厂" | 第 54 条 |
| 87 | "渠道：Temu 尚未对小卖家开放；Walmart、eBay 未接入" | 改正 | 行名改"销售平台"，内容成立 | 第 49、50 条 |
| 88 | "上架效率：只能单个设计、单个店铺逐个上架；批量能力在开发中" | 改正 | "批量上架、印花库、AI 图片工具已上线，但只对 Gaatu 开放，外部卖家仍只能逐个上架" | 第 51、79 条 |
| 89 | "定价管理：价格目前由技术人员在后台数据中维护，配置界面即将上线" | 改正 | "已有定价配置后台（10 月底起在用）；个人卖家专属价不在后台页面里维护" | 第 77 条；`ADMIN/Repositories/Pod/PodPricingRepository.php:7-27`（只管 platform / company 两级和运费，没有 `app_pod_base_fee_rate_user`） |
| 90 | 质检：暂无独立的 POD 质检环节 | 成立 | — | `WMS/Enum/PodStatus.php:9-14`（待处理 / 已下载 / 已分拣 / 已压烫 / 已取消 / 已完成，没有质检状态） |
| 91 | 报表：POD 收入报表尚未统计大B 和 Gaatu | 成立 | 补"两行固定为 0" | `PodRevenueSummaryRepository.php:225-228` |
| 92 | "AI：线上 AI 能力集中在「生成图」；裂变、侵权检测等还在内部测试" | 改正 | "对外开放的集中在生成图；裂变、侵权检测等目前只对 Gaatu 开放" | 第 79 条 |
| 93 | 速查：业务模式、品牌入口、上架渠道、两条履约、近期重点 | 改正 | "销售渠道 / 上架渠道"改"销售平台 / 上架平台"；品牌入口写"设计和上架只在 PrintSage"；履约写仓库 130 / Ontario、S&S、鑫飞扬停用；近期重点更新 | 同上各条 |
| 94 | 速查："2026-05-26 独立站上线" | 未核实 | 标"日期未核实" | 第 22 条 |

另：开头"核查结论 2026-11-30"块已换成 2026-12-01 的说明和未核实清单；文首加了作者 dennis.he。

---

## 二、配套 SQL 逐条（`POD业务现状-取数SQL.sql`）

原文行号指修改前的文件。

| # | 原文 | 结论 | 改成了什么 | 依据 |
|---|---|---|---|---|
| S1 | L3-4"口径与 Admin › POD › 概览、财务 › 收入 › POD 一致" | 改正 | 文件头改成"口径对齐的后台代码"清单，并加 12-01 修订说明 5 条 | 下列各条 |
| S2 | L7"注意：两个库不能直接联表" | 改正 | "后台代码里这是两个数据库连接，所以代码先取 APP 的公司 ID 再过滤 ERP；两个库在同一实例上，手工取数可以直接跨库联表" | `PodOverviewRepository.php:44-47`（代码不联表的原因是两个连接）；`d:/code/.claude/skills/db-query/SKILL.md:31`；实测：第 72 条 SQL 跨 `app.shipsage.com` 两表、A1 新写法跨 Production 和 `app.shipsage.com` 都能跑（12-01） |
| S3 | L10"第 1 步先在 ERP 库跑 E1，再填进 APP 库的 A1" | 改正 | A1 改成跨库直接联表，不用手工粘贴 | 同上；A1 EXPLAIN 通过（`d:/code/.dbprobe/q/pod1201_a1.sql`） |
| S4 | E1 无软删除过滤 | 改正 | 加 `WHERE deleted = 0` | 后台 `ERP/PodDesignScheme` 仓库类 `hasDeletedColumn = true`（`app/Modules/DB/ERP/Repositories/PodDesignSchemeRepository.php:26`），`app/Foundation/Core/BaseRepository.php:757-759` 自动加 `deleted = 0` |
| S5 | A1 分层：合作模式 0 → 大B；在租户表（排除 200）→ Shopify 应用商家 | 成立 | 租户子查询补 `deleted = 0`；注明后台两组分开取、理论上可重叠，当前不重叠 | `PodOverviewRepository.php:194-230`；`DB/APP/Repositories/PodPlatformTenantRepository.php:27`；SQL（生产，12-01）：按合作模式 × 是否在租户表分组 → 合作模式 0 的都不在租户表，合作模式 5 的都在 |
| S6 | E2 `COUNT(DISTINCT CASE WHEN pa.created_at >= NOW() - INTERVAL 30 DAY THEN pa.user_id END) AS store_bindings_last_30d` | 改正 | 先按 `user_id` 取 `MIN(created_at)` 再判断是否在 30 天内；补 `deleted = 0`、`user_id > 0` | `PodOverviewRepository.php:286-318`、`:253-260`（`->filter()` 去掉空 user_id）；`PodUserPlatformAccountRepository.php:32`；EXPLAIN 通过（`pod1201_e2.sql`，子查询走 `GT_UserProfile` 主键） |
| S7 | E3 小C 注册按月 | 成立 | — | `PodOverviewRepository.php:237-246, 292-302` |
| S8 | E4 只过滤 `o.deleted` | 改正 | 补 `i.deleted = 0`；左联 `GT_Transaction`，加一行注释掉的"排除已取消"条件 | `DB/ERP/Repositories/PodOrderItemRepository.php:26`；后台 `:450-491`；EXPLAIN 通过（`pod1201_e4.sql`，`t` 走主键 eq_ref） |
| S9 | E5 联表后直接 `SUM(t.qty_purchased)` | 改正 | 先按（公司, 订单行）去重再汇总；补 `gd.deleted = 0`；加注释掉的"排除已取消"条件；注明后台是联表后直接求和 | `PodOverviewRepository.php:382-397, 411-418`；`PodGoodRepository.php:26`；EXPLAIN 通过（`pod1201_e5.sql`，`GT_Transaction` 走 item_id 索引） |
| S10 | E6 待付款 / 未发货 | 成立 | 补 `gd.deleted = 0`；注释写明待采购、待到货算未发货 | `PodOverviewRepository.php:1471-1509`（`unpaidStatuses` 只有三种 POD 付款状态） |
| S11 | E7 PrintSage 收款 | 成立 | 补 `p.deleted = 0` | `PodRevenueSummaryRepository.php:135-196`；`PodOrderPaymentRepository.php:26` |
| S12 | A2 Shopify 扣卡 | 成立 | 补 `so.deleted = 0` | `PodRevenueSummaryRepository.php:78-127`；`DB/APP/Repositories/ShipsageServiceOrderRepository.php:29` |
| S13 | A3 按月汇总 `app_shipsage_balance_pod_fees`，无公司维度 | 改正 | 加分层：gaatu（公司 1）/ oms_big_b（合作模式 < 5 且非公司 1，同收入报表 OMS Seller 定义）/ shopify_app（`service_order_id > 0` 或合作模式 5，已在 A2，不要重复相加） | `PodRevenueSummaryRepository.php:22-24`；`PodBillingRepository.php:54-72, 241`；第 72–74 条 SQL 结果（表里有 shopify_app 13 家）；EXPLAIN 通过（`pod1201_a3.sql`，全表 4,176 行） |
| S14 | E8 注释"近 6 个月" | 改正 | "2026-04-01 至今"（条件是 `created_date >= '2026-04-01'`） | 原文 L168、L178 |
| S15 | E8 按 `ebay_username` 联销售账号后 `GROUP BY platform` | 改正 | 先按订单行取 `MAX(sp.site_type)`（同后台明细的取法）再按平台汇总，每个订单行只算一次；补 `gd.deleted = 0` | `PodOverviewRepository.php:714, 743`（后台明细同样按店铺名联表，按 trx 分组取 MAX）；第 75 条重名统计；`GT_UserProfile` 上 `ebay_username` 是非唯一索引（`SHOW INDEX`）；EXPLAIN 通过（`pod1201_e8.sql`） |
| S16 | E9"已发货 = 4" | 成立 | 补状态取值注释、关闭/取消/异常三列、工厂名称和"S&S 是采购供应商不走代发" | `VDM/Enum/VdmFulfillmentStatus.php:13-20`；`VdmFulfillmentMode.php:8-17` |
| S17 | （原文无）已取消订单怎么处理 | 补充 | 文件头加"已取消订单"一段：订单数各分层都不排除已取消和未付款，与后台一致；收入类不涉及 | `PodOverviewRepository.php:370-491` |

改过的 SQL 只做了 EXPLAIN，没有跑统计；E7、E9 只是加条件和列，未单独 EXPLAIN。

---

## 三、需要主会话处理的事项

1. **S&S 按单采购的生产痕迹和用户确认事实不完全吻合**（不改正文，交主会话确认）。用户确认 2026-11-25 起底衫改向 S&S 按单采购。代码 11-16 已合入 master，定时任务已注册。但生产只读库 2026-12-01 查到：
   - `SELECT COUNT(*) … FROM `scm.shipsage.com`.app_scm_vendor_order` → 0 行（按单采购接单后应在这里记 S&S 订单）。
   - `SELECT status, COUNT(*) FROM Production.GT_Transaction WHERE status IN ('POD_PENDING_PURCHASE','POD_PENDING_RECEIPT') GROUP BY status` → 0 行（走索引，EXPLAIN 2 行）。
   - S&S（SCM vendor 2）11 月的两张采购单（11-06、11-30，公司 2）明细里都没有订单号（`trx_id` 为空），看起来是备货采购，不是按单采购。
   可能是按单采购还没真正跑起来，或者走了别的路径。正文按用户确认写"11-25 起"。
2. **代码注释写错仓库**：`POD/Enum/AllowedWarehouse.php:8-11` 写"ships from NJ (130)"，仓库 130 实为 SG-ONT5（Ontario, CA）。只是注释，不影响逻辑；公司仓库只读，没改。
3. 正文没有和其他用户确认事实矛盾的地方：上架写在 PrintSage；计费触发写的是扣款成功和大B 发货后按包裹计费；生产仓写 SG-ONT5。

## 四、未核实事项

1. §二 4–6 月各项的具体日期；"5 月 26 日独立站首次上线"（订单表最早 06-03）。
2. S&S 按单采购的实际启用情况（见第三节第 1 条）。
3. 印花库、AI 图片工具、批量上架、设计锁定开关对 Gaatu 以外客户何时开放（代码用配置名单控制，目前只有公司 1）。
4. AI 生成上架标题、云打印：11-24 代码里没找到。
5. §五"方案设计"5 项的进度。
6. 后台菜单显示名称（菜单由系统配置决定，代码里只确认了页面路径 `/admin/pod/overview`、`/admin/finance/revenue` 的 POD 页签、`/admin/pod/pricing`）。
7. 4.5 的 6 行差异是否就是店铺名重名造成的（要跑大表统计，按要求没跑）。

## 五、数据库查询清单（生产只读实例，2026-12-01）

| 用途 | SQL | 结果摘要 |
|---|---|---|
| POD 费用表结构 | `SELECT … FROM information_schema.columns WHERE table_name='app_shipsage_balance_pod_fees'` | 有 company_id、service_order_id、action_date、qty、amount、deleted |
| 工厂表 | `SELECT vendor_id, vendor_name, fulfillment_mode, status, deleted, updated_at FROM Production.app_vdm_vendor` | 见第 54 条 |
| 定价后台使用 | 见第 77 条 | 10-30 起有上传 |
| S&S 采购 | `app_scm_vendor_order` 计数；`app_scm_purchase_order` 按 vendor/status 汇总；11 月 S&S 采购单明细带订单号的行数 | 见第三节第 1 条 |
| 批量上架 / 印花库 | `app_pod_publish_batches` 按 listing_mode、company 汇总；`app_pod_assets` 按 company 汇总 | 批次只有公司 1；素材公司 1 为主 |
| 仓库 130 | `SELECT warehouse_id, warehouse_abbr, location, status FROM Production.GT_Warehouse WHERE warehouse_id=130` | SG-ONT5 / Ontario / 1 |
| 款式品类、尺码维度 | `SELECT * FROM Production.app_pod_product_type`；`… app_pod_size_dimension` | 见第 36 条、第 26 条 |
| 各表最早记录 | `MIN(created_at)` of app_pod_order / design_schemes / vdm_fulfillment / user_platform_account / listing_publish | 06-03 / 04-21 / 06-16 / 06-16 / 04-21 |
| POD 费用分层 | 见第 72 条 | gaatu 1 家（计费日期最早 05-18，生成最早 08-25）；external_big_b 1 家（08-27 / 08-28）；shopify_app 13 家（05-26） |
| 大B / Shopify 是否重叠 | 设计公司 × 合作模式 × 是否在租户表 | 不重叠 |
| 店铺名重名 | 见第 75 条 | 60 个重名 |
| 改过的 SQL | `d:/code/.dbprobe/q/pod1201_{a1,a3,e2,e4,e5,e8}.sql`（EXPLAIN 版，带库名前缀） | 都能走索引，大表 `GT_Transaction` 走 item_id / trx_id 索引 |
