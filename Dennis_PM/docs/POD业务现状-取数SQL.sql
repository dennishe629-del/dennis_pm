-- =====================================================================
-- POD 业务现状 · 经营数据取数 SQL（只读）
-- 口径与 Admin › POD › 概览（PodOverviewRepository）、
--      Admin › 财务 › 收入 › POD（PodRevenueSummaryRepository）一致
-- 统计起点：2026-04-01（POD 启动）
--
-- 注意：两个库不能直接联表
--   ERP 库：设计方案、POD 商品、订单（GT_Transaction）、PrintSage 订单与付款、工厂代发
--   APP 库：公司（app_system_company）、Shopify 租户、Shopify 扣款、大客户 POD 费用
-- 第 1 步先在 ERP 库跑 E1 拿到「有设计的公司 ID」，再填进 APP 库的 A1。
-- =====================================================================


-- ---------------------------------------------------------------------
-- 一、客户数（四类）
-- ---------------------------------------------------------------------

-- [ERP] E1 有 POD 设计的公司（大B / Shopify 应用商家的候选范围）
SELECT company_id,
       COUNT(*)        AS designs,
       MIN(created_at) AS first_design_at
FROM app_pod_design_schemes
GROUP BY company_id
ORDER BY designs DESC;

-- [APP] A1 按公司类型拆分：把 E1 的 company_id 列表填进 IN (...)
--   cooperation_mode_id = 0 → 大B；在 app_pod_platform_tenant 里 → Shopify 应用商家
SELECT c.company_id,
       c.company_name,
       c.cooperation_mode_id,
       CASE
         WHEN c.company_id IN (SELECT company_id FROM app_pod_platform_tenant WHERE company_id <> 200) THEN 'shopify_app'
         WHEN c.cooperation_mode_id = 0 THEN 'big_b'
         ELSE 'other'
       END AS segment
FROM app_system_company c
WHERE c.company_id IN (/* 粘贴 E1 的 company_id */);

-- [ERP] E2 小B 卖家数：连接过店铺、销售账号类型 = 2 的店主
SELECT COUNT(DISTINCT pa.user_id)                                      AS small_b_sellers,
       COUNT(DISTINCT CASE WHEN pa.created_at >= NOW() - INTERVAL 30 DAY THEN pa.user_id END) AS store_bindings_last_30d
FROM app_pod_user_platform_account pa
WHERE pa.sales_account_id IN (SELECT ID FROM GT_UserProfile WHERE account_type_id = 2);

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
SELECT DATE_FORMAT(i.created_at, '%Y-%m')                     AS month,
       CASE o.sales_account_type_id WHEN 2 THEN 'small_b' WHEN 3 THEN 'small_c' END AS segment,
       COUNT(*)                                               AS order_lines,
       COALESCE(SUM(i.qty), 0)                                AS units,
       COUNT(DISTINCT NULLIF(i.design_scheme_id, 0))          AS designs_ordered
FROM app_pod_order_item i
JOIN app_pod_order o ON o.pod_order_id = i.pod_order_id AND o.deleted = 0
WHERE o.sales_account_type_id IN (2, 3)
  AND i.created_at >= '2026-04-01'
GROUP BY month, segment
ORDER BY month, segment;

-- [ERP] E5 公司级订单（大B / Shopify 应用商家），按公司、按月
--   结果按 A1 的 segment 归类后汇总
SELECT gd.company_id,
       DATE_FORMAT(t.created_date, '%Y-%m') AS month,
       COUNT(DISTINCT t.trx_id)             AS order_lines,
       COALESCE(SUM(t.qty_purchased), 0)    AS units
FROM app_pod_goods gd
JOIN GT_Catalog cat     ON cat.catalog_id = gd.catalog_id
JOIN GT_Item it         ON it.sku = cat.sku
JOIN GT_Transaction t   ON t.item_id = it.item_id AND t.company_id = gd.company_id
WHERE gd.company_id <> 200
  AND t.created_date >= '2026-04-01'
GROUP BY gd.company_id, month
ORDER BY gd.company_id, month;

-- [ERP] E6 当前积压：待付款 / 未发货 POD 订单行（全部客户）
SELECT SUM(t.status IN ('POD_PENDING_PAYMENT', 'POD_PAYING', 'POD_BILLING_FAILED')) AS unpaid_lines,
       SUM(t.order_state NOT IN ('Shipped', 'Delivered', 'Cancelled', 'Refunded')
           AND (t.status IS NULL OR t.status NOT IN ('POD_PENDING_PAYMENT', 'POD_PAYING', 'POD_BILLING_FAILED'))) AS unshipped_lines
FROM (
  SELECT DISTINCT t.trx_id, t.status, t.order_state
  FROM app_pod_goods gd
  JOIN GT_Catalog cat   ON cat.catalog_id = gd.catalog_id
  JOIN GT_Item it       ON it.sku = cat.sku
  JOIN GT_Transaction t ON t.item_id = it.item_id AND t.company_id = gd.company_id
) t;


-- ---------------------------------------------------------------------
-- 三、月度收入（美元）
-- ---------------------------------------------------------------------

-- [ERP] E7 PrintSage 买家（小C）/ 卖家（小B）收款，按月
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
WHERE p.status_id IN (3, 5, 6, 7)
  AND p.paid_at >= '2026-04-01'
GROUP BY month, customer_type
ORDER BY month, customer_type;

-- [APP] A2 Shopify 应用商家扣款，按月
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
WHERE so.status = 1
  AND so.pay_time >= '2026-04-01'
  AND so.company_id IN (SELECT company_id FROM app_system_company WHERE cooperation_mode_id = 5)
GROUP BY month
ORDER BY month;

-- [APP] A3 大B（OMS 大客户）POD 费用，按月（发货后计费；amount 负数 = 扣费，正数 = 退回）
SELECT DATE_FORMAT(action_date, '%Y-%m') AS month,
       COUNT(DISTINCT company_id)        AS paying_companies,
       SUM(qty)                          AS units,
       ROUND(-SUM(amount), 2)            AS net_pod_fees
FROM app_shipsage_balance_pod_fees
WHERE deleted = 0
  AND action_date >= '2026-04-01'
GROUP BY month
ORDER BY month;


-- ---------------------------------------------------------------------
-- 四、渠道与履约结构
-- ---------------------------------------------------------------------

-- [ERP] E8 POD 订单按销售平台分布（全部客户，近 6 个月）
SELECT COALESCE(st.site_type_name, CONCAT('site_type_', sp.site_type), '独立站 / 未识别') AS platform,
       COUNT(DISTINCT t.trx_id)          AS order_lines,
       COALESCE(SUM(t.qty_purchased), 0) AS units
FROM (
  SELECT DISTINCT t.trx_id, t.qty_purchased, t.ebay_username
  FROM app_pod_goods gd
  JOIN GT_Catalog cat   ON cat.catalog_id = gd.catalog_id
  JOIN GT_Item it       ON it.sku = cat.sku
  JOIN GT_Transaction t ON t.item_id = it.item_id AND t.company_id = gd.company_id
  WHERE t.created_date >= '2026-04-01'
) t
LEFT JOIN GT_UserProfile sp ON sp.ebay_username = t.ebay_username
LEFT JOIN GT_SiteType st    ON st.site_type = sp.site_type
GROUP BY platform
ORDER BY order_lines DESC;

-- [ERP] E9 工厂代发单量，按月、按工厂（与 E4 + E5 的订单量对比，得出代发占比的近似值）
SELECT DATE_FORMAT(f.created_at, '%Y-%m') AS month,
       v.vendor_id,
       COUNT(*)                            AS vendor_orders,
       SUM(f.fulfillment_status = 4)       AS shipped
FROM app_vdm_fulfillment f
LEFT JOIN app_vdm_vendor v ON v.vendor_id = f.vendor_id
WHERE f.deleted = 0
  AND f.created_at >= '2026-04-01'
GROUP BY month, v.vendor_id
ORDER BY month, v.vendor_id;
