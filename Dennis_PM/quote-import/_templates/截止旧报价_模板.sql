-- 更新已有报价时用：导入新行之前，先把同一 service / 类型下"还在生效"的旧行截止到新生效时间前 1 秒
-- 现网做法（2026-02 GOFO、2026-03 Amazon 实测）：沿用原 service_id，旧行 end_date = 新 start_date - 1 秒，再导入新行
-- 用法：把 {{...}} 全部替换成实际值（复制到批次文件夹里改），先跑"检查"，确认无误再跑 UPDATE
--   {{SERVICE_IDS}}   例：3427, 3428
--   {{NEW_START}}     例：2026-02-25 00:00:00      {{OLD_END}} = NEW_START 前 1 秒，例：2026-02-24 23:59:59
--   {{FEE_CODES}}     只更新部分附加费时列出编码，例：'RDC','RDR'；整份附加费都换就删掉这个条件

-- ===== 检查 1：会被截止的行（期望 = 旧版本的行数）=====
SELECT 'shipping_fee_rate' AS t, service_id, CAST(start_date AS CHAR) AS start_date, CAST(end_date AS CHAR) AS end_date, COUNT(*) AS n
  FROM `app.shipsage.com`.app_shipsage_shipping_fee_rate
 WHERE service_id IN ({{SERVICE_IDS}}) AND deleted = 0 AND start_date < '{{NEW_START}}' AND end_date >= '{{NEW_START}}'
 GROUP BY 2, 3, 4
UNION ALL
SELECT 'fee_rate', service_id, CAST(start_date AS CHAR), CAST(end_date AS CHAR), COUNT(*)
  FROM `app.shipsage.com`.app_shipsage_fee_rate
 WHERE service_id IN ({{SERVICE_IDS}}) AND deleted = 0 AND start_date < '{{NEW_START}}' AND end_date >= '{{NEW_START}}'
   AND fee_code IN ({{FEE_CODES}})
 GROUP BY 2, 3, 4;

-- ===== 检查 2：新生效时间之后才开始的旧行（例如提前排好的旺季分段）——不会被自动处理，要人工决定保留还是删除 =====
SELECT 'shipping_fee_rate' AS t, service_id, CAST(start_date AS CHAR), CAST(end_date AS CHAR), COUNT(*)
  FROM `app.shipsage.com`.app_shipsage_shipping_fee_rate
 WHERE service_id IN ({{SERVICE_IDS}}) AND deleted = 0 AND start_date >= '{{NEW_START}}'
 GROUP BY 2, 3, 4
UNION ALL
SELECT 'fee_rate', service_id, CAST(start_date AS CHAR), CAST(end_date AS CHAR), COUNT(*)
  FROM `app.shipsage.com`.app_shipsage_fee_rate
 WHERE service_id IN ({{SERVICE_IDS}}) AND deleted = 0 AND start_date >= '{{NEW_START}}'
   AND fee_code IN ({{FEE_CODES}})
 GROUP BY 2, 3, 4;

-- ===== 截止旧行 =====
UPDATE `app.shipsage.com`.app_shipsage_shipping_fee_rate
   SET end_date = '{{OLD_END}}'
 WHERE service_id IN ({{SERVICE_IDS}}) AND deleted = 0 AND start_date < '{{NEW_START}}' AND end_date >= '{{NEW_START}}';

UPDATE `app.shipsage.com`.app_shipsage_fee_rate
   SET end_date = '{{OLD_END}}'
 WHERE service_id IN ({{SERVICE_IDS}}) AND deleted = 0 AND start_date < '{{NEW_START}}' AND end_date >= '{{NEW_START}}'
   AND fee_code IN ({{FEE_CODES}});

-- ===== 分区 / 偏远邮编整体换新（直接导库时用；走 ADMIN 页面导入会自动截止旧数据，不用这段）=====
--   {{ZONE_TYPE_ID}} / {{DAS_TYPE_ID}}
-- UPDATE `app.shipsage.com`.app_shipsage_zone_chart
--    SET end_date = '{{OLD_END}}'
--  WHERE zone_chart_type_id = {{ZONE_TYPE_ID}} AND deleted = 0 AND start_date < '{{NEW_START}}' AND end_date >= '{{NEW_START}}';
-- UPDATE `app.shipsage.com`.app_shipsage_area_surcharge_zip
--    SET end_date = '{{OLD_END}}'
--  WHERE type_id = {{DAS_TYPE_ID}} AND deleted = 0 AND start_date < '{{NEW_START}}' AND end_date >= '{{NEW_START}}';

-- 截止后再跑一次"检查 1"：期望 0 行；然后导入新行
