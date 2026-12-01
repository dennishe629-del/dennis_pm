-- =====================================================================
-- POD 业务现状 · 经营数据取数 SQL（只读）
-- 口径对齐的后台代码（app.gaatu.com，2026-11-24 版）：
--   Admin › POD 概览   ADMIN/Repositories/Pod/PodOverviewRepository
--   Admin › 财务 › 收入 › POD   ADMIN/Repositories/Pod/PodRevenueSummaryRepository
--   大客户 POD 计费   OMS/Repositories/Fees/PodFeesRepository
-- 统计起点：2026-04-01（POD 启动）
-- 作者：dennis.he
--
-- 2026-12-01 修订（按代码逐条核对，见 核查记录-20261201/12-POD业务现状.md）：
--   1. E2「小 B 近 30 天新增」改成按卖家最早一次绑店时间落在窗口内（原写法把老卖家新绑一个店也算成新增）。
--   2. A3 加公司分层：Gaatu（公司 1）/ 外部大 B / Shopify 应用商家。原写法没有公司维度，而且这张表里
--      还有 Shopify 应用商家的扣卡记录，不分开会和 A2 重复。
--   3. E1、E2、E4、E5、E6、E7、E8 补上 deleted = 0（后台的表仓库类自动过滤软删除行，原 SQL 没过滤）。
--   4. E5、E8 先按订单行去重再汇总件数；E8 每个订单行只归一个销售平台（同一店铺名对应多个销售账号时，
--      原写法会把一个订单行重复算进多个平台）。
--   5. 已取消订单的处理写清楚（见下方「已取消订单」）。
--   本文档《POD业务现状介绍-2026-10.md》第四部分的数字是 2026-10-21 用修订前的 SQL 取的快照，没有重算。
--
-- 库和连接：
--   ERP 库 = Production：设计方案、POD 商品、订单（GT_Transaction）、PrintSage 订单与付款、工厂代发
--   APP 库 = `app.shipsage.com`：公司（app_system_company）、Shopify 租户、Shopify 扣款、POD 费用（app_shipsage_balance_pod_fees）
--   后台代码里这是两个数据库连接，所以代码先取 APP 的公司 ID 再拿去过滤 ERP；
--   两个库在同一个 MySQL 实例上，手工取数可以直接跨库联表（APP 库名带点，要加反引号）。
--   下面每条注明在哪个库跑；跨库的已写全库名。
--
-- 已取消订单：
--   后台「POD 概览」的订单数对所有四类客户都不排除已取消、也不排除未付款（待扣款 / 扣款中 / 扣款失败）的订单行，
--   下面 E4、E5 与后台一致，也不排除。要看排除已取消后的数，打开 E4、E5 里注释掉的那一行。
--   收入类（E7、A2、A3）只统计已收到的钱和已发货计费的包裹，不涉及已取消订单。
-- =====================================================================


-- ---------------------------------------------------------------------
-- 一、客户数（四类）
-- ---------------------------------------------------------------------

-- [ERP] E1 有 POD 设计的公司（大B / Shopify 应用商家的候选范围）
--   近 30 天新增公司 = first_design_at 落在窗口内（与后台 getCompanyDesignRollup 一致）
SELECT company_id,
       COUNT(*)        AS designs,
       MIN(created_at) AS first_design_at
FROM app_pod_design_schemes
WHERE deleted = 0
GROUP BY company_id
ORDER BY designs DESC;

-- [跨库] A1 按公司类型拆分（直接跨库联表，不用再手工粘贴 E1 的公司 ID）
--   大B = cooperation_mode_id = 0；Shopify 应用商家 = 在 Shopify 租户表里（排除公共公司 200）
--   后台两组是分别取的，理论上可能重叠；这里重叠时归 Shopify 应用商家。2026-12-01 查过当前没有重叠。
SELECT c.company_id,
       c.company_name,
       c.cooperation_mode_id,
       CASE
         WHEN t.company_id IS NOT NULL      THEN 'shopify_app'
         WHEN c.cooperation_mode_id = 0     THEN 'big_b'
         ELSE 'other'
       END AS segment
FROM (SELECT DISTINCT company_id FROM Production.app_pod_design_schemes WHERE deleted = 0) d
JOIN `app.shipsage.com`.app_system_company c ON c.company_id = d.company_id
LEFT JOIN (
  SELECT DISTINCT company_id
  FROM `app.shipsage.com`.app_pod_platform_tenant
  WHERE company_id <> 200 AND deleted = 0
) t ON t.company_id = d.company_id;

-- [ERP] E2 小B 卖家数：绑过店铺、销售账号类型 = 2 的店主（按店主 user_id 计）
--   近 30 天新增 = 该卖家最早一次绑店时间在近 30 天内（与后台 getB2cNewCustomerCount 一致；后台看板用 7 天 / 1 天窗口）
SELECT COUNT(*)                                                     AS small_b_sellers,
       SUM(first_bind_at >= NOW() - INTERVAL 30 DAY)                AS new_sellers_last_30d
FROM (
  SELECT pa.user_id,
         MIN(pa.created_at) AS first_bind_at
  FROM app_pod_user_platform_account pa
  WHERE pa.deleted = 0
    AND pa.user_id > 0
    AND pa.sales_account_id IN (SELECT ID FROM GT_UserProfile WHERE account_type_id = 2)
  GROUP BY pa.user_id
) s;

-- [ERP] E3 小C 注册用户数（独立站公共公司 200 下的用户），按月新增
SELECT DATE_FORMAT(create_time, '%Y-%m') AS month,
       COUNT(*)                          AS new_users
FROM GT_User
WHERE company_id = 200
  AND deleted = 0
GROUP BY month
ORDER BY month;


-- ---------------------------------------------------------------------
-- 二、月度订单量 / 件数
-- ---------------------------------------------------------------------

-- [ERP] E4 独立站订单（小B = 2，小C = 3），按月，订单行口径
--   含已取消和未付款的订单行（与后台一致）
SELECT DATE_FORMAT(i.created_at, '%Y-%m')                     AS month,
       CASE o.sales_account_type_id WHEN 2 THEN 'small_b' WHEN 3 THEN 'small_c' END AS segment,
       COUNT(*)                                               AS order_lines,
       COALESCE(SUM(i.qty), 0)                                AS units,
       COUNT(DISTINCT NULLIF(i.design_scheme_id, 0))          AS designs_ordered
FROM app_pod_order_item i
JOIN app_pod_order o ON o.pod_order_id = i.pod_order_id AND o.deleted = 0
LEFT JOIN GT_Transaction t ON t.trx_id = i.trx_id
WHERE i.deleted = 0
  AND o.sales_account_type_id IN (2, 3)
  AND i.created_at >= '2026-04-01'
  -- AND (t.order_state IS NULL OR t.order_state NOT IN ('Cancelled', 'Refunded'))   -- 要排除已取消时打开
GROUP BY month, segment
ORDER BY month, segment;

-- [ERP] E5 公司级订单（大B / Shopify 应用商家），按公司、按月
--   结果按 A1 的 segment 归类后汇总；Gaatu 是公司 1。
--   含已取消和未付款的订单行（与后台一致）。
--   件数先按订单行去重再求和（后台是联表后直接求和，一个订单行匹配到多条商品记录时会重复，这里不重复）。
SELECT x.company_id,
       x.month,
       COUNT(*)                   AS order_lines,
       COALESCE(SUM(x.qty), 0)    AS units
FROM (
  SELECT DISTINCT gd.company_id,
         t.trx_id,
         DATE_FORMAT(t.created_date, '%Y-%m') AS month,
         t.qty_purchased                      AS qty
  FROM app_pod_goods gd
  JOIN GT_Catalog cat     ON cat.catalog_id = gd.catalog_id
  JOIN GT_Item it         ON it.sku = cat.sku
  JOIN GT_Transaction t   ON t.item_id = it.item_id AND t.company_id = gd.company_id
  WHERE gd.deleted = 0
    AND gd.company_id <> 200
    AND t.created_date >= '2026-04-01'
    -- AND t.order_state NOT IN ('Cancelled', 'Refunded')   -- 要排除已取消时打开
) x
GROUP BY x.company_id, x.month
ORDER BY x.company_id, x.month;

-- [ERP] E6 当前积压：待付款 / 未发货 POD 订单行（全部公司级客户；口径同后台 unpaid_orders / unshipped_orders）
--   待付款 = 待扣款 / 扣款中 / 扣款失败；未发货 = 未发货未取消、且不在待付款里（待采购、待到货的订单行算未发货）
SELECT SUM(t.status IN ('POD_PENDING_PAYMENT', 'POD_PAYING', 'POD_BILLING_FAILED')) AS unpaid_lines,
       SUM(t.order_state NOT IN ('Shipped', 'Delivered', 'Cancelled', 'Refunded')
           AND (t.status IS NULL OR t.status NOT IN ('POD_PENDING_PAYMENT', 'POD_PAYING', 'POD_BILLING_FAILED'))) AS unshipped_lines
FROM (
  SELECT DISTINCT t.trx_id, t.status, t.order_state
  FROM app_pod_goods gd
  JOIN GT_Catalog cat   ON cat.catalog_id = gd.catalog_id
  JOIN GT_Item it       ON it.sku = cat.sku
  JOIN GT_Transaction t ON t.item_id = it.item_id AND t.company_id = gd.company_id
  WHERE gd.deleted = 0
) t;


-- ---------------------------------------------------------------------
-- 三、月度收入（美元）
-- ---------------------------------------------------------------------

-- [ERP] E7 PrintSage 买家（小C）/ 卖家（小B）收款，按付款时间归月
--   只算收到过钱的付款（已支付 / 已退款 / 部分退款 / 退款中），退款只算成功的
--   净收入 = (实收 − 税) × (1 − 退款占比) − Stripe 手续费(2.9% + $0.30)
SELECT DATE_FORMAT(p.paid_at, '%Y-%m') AS month,
       CASE ord.sales_account_type_id WHEN 2 THEN 'PrintSage Seller' WHEN 3 THEN 'PrintSage Buyer' END AS customer_type,
       COUNT(*)                                        AS payments,
       ROUND(SUM(COALESCE(p.amount, 0)), 2)            AS gross,
       ROUND(SUM(COALESCE(rf.refunded_amount, 0)), 2)  AS refunded,
       ROUND(SUM((COALESCE(p.amount, 0) - COALESCE(p.tax_amount, 0))
                 * (1 - COALESCE(rf.refunded_amount, 0) / NULLIF(p.amount, 0))
                 - ROUND(COALESCE(p.amount, 0) * 0.029 + 0.3, 2)), 2) AS net_revenue
FROM app_pod_order_payment p
LEFT JOIN (
  SELECT pi.payment_id, MAX(o.sales_account_type_id) AS sales_account_type_id
  FROM app_pod_order_payment_item pi
  JOIN app_pod_order o ON o.pod_order_id = pi.pod_order_id AND o.deleted = 0
  GROUP BY pi.payment_id
) ord ON ord.payment_id = p.payment_id
LEFT JOIN (
  SELECT payment_id, SUM(amount) AS refunded_amount
  FROM app_pod_order_refund
  WHERE deleted = 0 AND status_id = 2
  GROUP BY payment_id
) rf ON rf.payment_id = p.payment_id
WHERE p.deleted = 0
  AND p.status_id IN (3, 5, 6, 7)
  AND p.paid_at >= '2026-04-01'
GROUP BY month, customer_type
ORDER BY month, customer_type;

-- [APP] A2 Shopify 应用商家扣卡，按扣款成功时间归月
--   只算扣款成功（status = 1）、合作模式 = 5 的公司；净收入 = 实收 − 退款 − Stripe 手续费
SELECT DATE_FORMAT(so.pay_time, '%Y-%m') AS month,
       COUNT(*)                                    AS charges,
       ROUND(SUM(COALESCE(so.received_amount, 0)), 2) AS gross,
       ROUND(SUM(COALESCE(rf.refunded, 0)), 2)        AS refunded,
       ROUND(SUM(COALESCE(so.received_amount, 0) - COALESCE(rf.refunded, 0)
                 - ROUND(COALESCE(so.received_amount, 0) * 0.029 + 0.3, 2)), 2) AS net_revenue
FROM app_shipsage_service_order so
LEFT JOIN (
  SELECT service_order_id, SUM(amount) AS refunded
  FROM app_shipsage_service_order_refund
  WHERE deleted = 0
  GROUP BY service_order_id
) rf ON rf.service_order_id = so.order_id
WHERE so.deleted = 0
  AND so.status = 1
  AND so.pay_time >= '2026-04-01'
  AND so.company_id IN (SELECT company_id FROM app_system_company WHERE cooperation_mode_id = 5)
GROUP BY month
ORDER BY month;

-- [APP] A3 POD 费用表按月、按客户分层（发货后按包裹计费；amount 负数 = 扣费，正数 = 退回）
--   按计费日期 action_date（= 包裹发货时间）归月。
--   这张表里有三类记录，必须分开：
--     gaatu          公司 1（Gaatu 自营，内部结算）
--     oms_big_b      外部大 B：合作模式 < 5 且不是公司 1（同收入报表里 OMS Seller 的定义）
--     shopify_app    Shopify 应用商家扣卡成功后落的明细（service_order_id > 0），钱已在 A2 统计，不要重复相加
--   Gaatu 4–7 月的记录是 8 月底计费上线后按原发货日期回补的（行的 created_at 从 2026-08-25 起）。
SELECT DATE_FORMAT(f.action_date, '%Y-%m') AS month,
       CASE
         WHEN f.company_id = 1                                   THEN 'gaatu'
         WHEN f.service_order_id > 0 OR c.cooperation_mode_id = 5 THEN 'shopify_app'
         WHEN c.cooperation_mode_id < 5                          THEN 'oms_big_b'
         ELSE 'other'
       END                                  AS segment,
       COUNT(DISTINCT f.company_id)         AS paying_companies,
       SUM(f.qty)                           AS units,
       ROUND(-SUM(f.amount), 2)             AS net_pod_fees
FROM app_shipsage_balance_pod_fees f
LEFT JOIN app_system_company c ON c.company_id = f.company_id
WHERE f.deleted = 0
  AND f.action_date >= '2026-04-01'
GROUP BY month, segment
ORDER BY month, segment;


-- ---------------------------------------------------------------------
-- 四、销售平台与履约结构
-- ---------------------------------------------------------------------

-- [ERP] E8 POD 订单按销售平台分布（全部公司级客户，2026-04-01 至今）
--   销售平台取订单的店铺名（ebay_username）对应的销售账号的平台类型（与后台明细相同的关联方式）。
--   同一店铺名可能对应多个销售账号（2026-12-01 查到 60 个店铺名重名），所以先按订单行取一个平台（MAX，同后台明细）
--   再汇总，保证每个订单行只算一次。
SELECT COALESCE(st.site_type_name, CONCAT('site_type_', x.site_type), '独立站 / 未识别') AS platform,
       COUNT(*)                     AS order_lines,
       COALESCE(SUM(x.qty), 0)      AS units
FROM (
  SELECT t.trx_id,
         MAX(t.qty_purchased) AS qty,
         MAX(sp.site_type)    AS site_type
  FROM (
    SELECT DISTINCT t.trx_id, t.qty_purchased, t.ebay_username
    FROM app_pod_goods gd
    JOIN GT_Catalog cat   ON cat.catalog_id = gd.catalog_id
    JOIN GT_Item it       ON it.sku = cat.sku
    JOIN GT_Transaction t ON t.item_id = it.item_id AND t.company_id = gd.company_id
    WHERE gd.deleted = 0
      AND t.created_date >= '2026-04-01'
  ) t
  LEFT JOIN GT_UserProfile sp ON sp.ebay_username = t.ebay_username
  GROUP BY t.trx_id
) x
LEFT JOIN GT_SiteType st ON st.site_type = x.site_type
GROUP BY platform
ORDER BY order_lines DESC;

-- [ERP] E9 工厂代发单量，按月、按工厂（与 E4 + E5 的订单量对比，得出代发占比的近似值）
--   fulfillment_status：0 待下单 / 1 待推送 / 2 已下厂 / 3 生产中 / 4 已发货 / 5 已关闭 / 6 已取消 / 7 异常
--   工厂（app_vdm_vendor）：1 鑫飞扬、3 飞扬银河、4 美可印 是代发工厂；5 S&S Activewear 是底衫采购供应商，不走代发
SELECT DATE_FORMAT(f.created_at, '%Y-%m') AS month,
       v.vendor_id,
       v.vendor_name,
       COUNT(*)                            AS vendor_orders,
       SUM(f.fulfillment_status = 4)       AS shipped,
       SUM(f.fulfillment_status IN (5, 6)) AS closed_or_cancelled,
       SUM(f.fulfillment_status = 7)       AS exceptions
FROM app_vdm_fulfillment f
LEFT JOIN app_vdm_vendor v ON v.vendor_id = f.vendor_id
WHERE f.deleted = 0
  AND f.created_at >= '2026-04-01'
GROUP BY month, v.vendor_id, v.vendor_name
ORDER BY month, v.vendor_id;
