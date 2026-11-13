-- 修正 02 / 03 / 05 / 06 导入后日期变成 0000-00-00 的问题（staging）
-- 只改本次导入、且日期确实是 0000-00-00 的行；整段运行，可重复运行。

-- 1) 运费 1050 行 → 2026-11-12 00:00:00 ~ 2099-12-31 23:59:59
UPDATE `app.shipsage.com`.app_shipsage_shipping_fee_rate
   SET start_date = '2026-11-12 00:00:00', end_date = '2099-12-31 23:59:59'
 WHERE service_id = 3442 AND start_date = '0000-00-00 00:00:00';

-- 2) 附加费 58 行：三个旺季附加费到 2027-01-15，其余到 2099-12-31
UPDATE `app.shipsage.com`.app_shipsage_fee_rate
   SET start_date = '2026-11-12 00:00:00', end_date = '2027-01-15 23:59:59'
 WHERE service_id = 3442 AND start_date = '0000-00-00 00:00:00' AND fee_code IN ('SAH', 'SLP', 'PSR');

UPDATE `app.shipsage.com`.app_shipsage_fee_rate
   SET start_date = '2026-11-12 00:00:00', end_date = '2099-12-31 23:59:59'
 WHERE service_id = 3442 AND start_date = '0000-00-00 00:00:00' AND fee_code NOT IN ('SAH', 'SLP', 'PSR');

-- 3) 分区 22744 行
UPDATE `app.shipsage.com`.app_shipsage_zone_chart
   SET start_date = '2026-11-12 00:00:00', end_date = '2099-12-31 23:59:59'
 WHERE zone_chart_type_id = 16 AND start_date = '0000-00-00 00:00:00';

-- 4) 偏远邮编 24653 行
UPDATE `app.shipsage.com`.app_shipsage_area_surcharge_zip
   SET start_date = '2026-11-12 00:00:00', end_date = '2099-12-31 23:59:59'
 WHERE type_id = 9 AND start_date = '0000-00-00 00:00:00';

-- 核对：期望 运费 1050 / 附加费 55 + 3（旺季到 2027-01-15）/ 分区 22744 / 偏远 24653，且不再有 0000 日期
SELECT 'shipping_fee_rate' AS t, CAST(start_date AS CHAR) AS start_date, CAST(end_date AS CHAR) AS end_date, COUNT(*) AS n
  FROM `app.shipsage.com`.app_shipsage_shipping_fee_rate WHERE service_id = 3442 GROUP BY 2, 3
UNION ALL
SELECT 'fee_rate', CAST(start_date AS CHAR), CAST(end_date AS CHAR), COUNT(*)
  FROM `app.shipsage.com`.app_shipsage_fee_rate WHERE service_id = 3442 GROUP BY 2, 3
UNION ALL
SELECT 'zone_chart', CAST(start_date AS CHAR), CAST(end_date AS CHAR), COUNT(*)
  FROM `app.shipsage.com`.app_shipsage_zone_chart WHERE zone_chart_type_id = 16 GROUP BY 2, 3
UNION ALL
SELECT 'area_surcharge_zip', CAST(start_date AS CHAR), CAST(end_date AS CHAR), COUNT(*)
  FROM `app.shipsage.com`.app_shipsage_area_surcharge_zip WHERE type_id = 9 GROUP BY 2, 3;
