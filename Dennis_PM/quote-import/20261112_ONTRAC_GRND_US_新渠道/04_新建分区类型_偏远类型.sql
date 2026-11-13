-- OnTrac 新渠道 ONTRAC_GRND：新建分区类型 + 偏远类型 + 偏远类型挂到渠道（staging / 生产通用）
-- 用法：整段运行；每段后面都有核对查询（写了期望），最后有汇总核对；每条都有防重条件，可重复运行。
--       把汇总核对里的两个 id 发给 Claude，用来生成 05 分区、06 偏远邮编导入文件。
-- 之后：
--   a. 05_app_shipsage_zone_chart.xlsx 直接导入 app_shipsage_zone_chart（zone_chart_type_id 列必须导，库默认值是 1 = UPS）
--   b. 06_app_shipsage_area_surcharge_zip.xlsx 直接导入 app_shipsage_area_surcharge_zip
--   c. 运行 07，把分区类型填到渠道 ONTRAC_GRND

-- ===== 1) 分区类型（同现有 OnTrac：US、5 位邮编）=====
INSERT INTO `app.shipsage.com`.app_shipsage_zone_chart_type (zone_chart_type, destination_country_code, zip_length, created_by, updated_by)
SELECT 'OnTrac-20261113', 'US', 5, 0, 0 FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM `app.shipsage.com`.app_shipsage_zone_chart_type WHERE zone_chart_type = 'OnTrac-20261113' AND deleted = 0);

-- 1 核对：期望正好 1 行，destination_country_code = US、zip_length = 5（zone_chart_type_id 记下来）
SELECT zone_chart_type_id, zone_chart_type, destination_country_code, zip_length
  FROM `app.shipsage.com`.app_shipsage_zone_chart_type WHERE zone_chart_type = 'OnTrac-20261113' AND deleted = 0;

-- ===== 2) 偏远类型 =====
INSERT INTO `app.shipsage.com`.app_shipsage_area_surcharge_type (type_name)
SELECT 'OnTrac-20261113' FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM `app.shipsage.com`.app_shipsage_area_surcharge_type WHERE type_name = 'OnTrac-20261113' AND deleted = 0);

-- 2 核对：期望正好 1 行（type_id 记下来）
SELECT type_id, type_name FROM `app.shipsage.com`.app_shipsage_area_surcharge_type WHERE type_name = 'OnTrac-20261113' AND deleted = 0;

-- ===== 3) 偏远类型 ↔ 渠道 ONTRAC_GRND（日期同现网映射写法）=====
INSERT INTO `app.shipsage.com`.app_shipsage_area_surcharge_type_service_code (type_id, service_code, start_date, end_date)
SELECT t.type_id, 'ONTRAC_GRND', '2021-01-01 00:00:00', '2099-12-31 23:59:59'
  FROM `app.shipsage.com`.app_shipsage_area_surcharge_type t
 WHERE t.type_name = 'OnTrac-20261113' AND t.deleted = 0
   AND NOT EXISTS (SELECT 1 FROM `app.shipsage.com`.app_shipsage_area_surcharge_type_service_code WHERE service_code = 'ONTRAC_GRND' AND deleted = 0);

-- 3 核对：期望正好 1 行，type_id = 第 2 步的偏远类型 id，2021-01-01 00:00:00 ~ 2099-12-31 23:59:59
SELECT id, type_id, service_code, CAST(start_date AS CHAR) AS start_date, CAST(end_date AS CHAR) AS end_date
  FROM `app.shipsage.com`.app_shipsage_area_surcharge_type_service_code WHERE service_code = 'ONTRAC_GRND' AND deleted = 0;

-- ===== 汇总核对：期望 3 行；后两行 id 相同 =====
SELECT 'zone_chart_type_id' AS chk, zone_chart_type_id AS id FROM `app.shipsage.com`.app_shipsage_zone_chart_type WHERE zone_chart_type = 'OnTrac-20261113' AND deleted = 0
UNION ALL
SELECT 'area_surcharge type_id', type_id FROM `app.shipsage.com`.app_shipsage_area_surcharge_type WHERE type_name = 'OnTrac-20261113' AND deleted = 0
UNION ALL
SELECT '映射 type_id', type_id FROM `app.shipsage.com`.app_shipsage_area_surcharge_type_service_code WHERE service_code = 'ONTRAC_GRND' AND deleted = 0;
