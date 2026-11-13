-- 渠道 ONTRAC_GRND 填分区类型 OnTrac-20261113（按名称取 id，staging / 生产通用）
-- 用法：先运行第 1 段看现状，确认渠道只有 1 行、分区类型只有 1 行，再运行第 2、3 段。

-- 1) 现状：渠道期望正好 1 行；zone_chart_type_id 现在的值记一下，万一要回退
SELECT ID, service_code, carrier, zone_chart_type_id, STATUS
  FROM Production.GT_Shipping_Service_Names
 WHERE service_code = 'ONTRAC_GRND';

-- 分区类型 OnTrac-20261113：期望正好 1 行（就是 04 建的那个）
SELECT zone_chart_type_id, zone_chart_type, destination_country_code, zip_length
  FROM `app.shipsage.com`.app_shipsage_zone_chart_type
 WHERE zone_chart_type = 'OnTrac-20261113' AND deleted = 0;

-- 2) 填回分区类型
UPDATE Production.GT_Shipping_Service_Names n
  JOIN `app.shipsage.com`.app_shipsage_zone_chart_type t
    ON t.zone_chart_type = 'OnTrac-20261113' AND t.deleted = 0
   SET n.zone_chart_type_id = t.zone_chart_type_id
 WHERE n.service_code = 'ONTRAC_GRND';

-- 3) 核对：渠道的 zone_chart_type_id = 上面查到的分区类型 id；该类型下两个仓库各 11372 行、分区 2–8
SELECT n.ID, n.service_code, n.zone_chart_type_id, t.zone_chart_type
  FROM Production.GT_Shipping_Service_Names n
  LEFT JOIN `app.shipsage.com`.app_shipsage_zone_chart_type t ON t.zone_chart_type_id = n.zone_chart_type_id
 WHERE n.service_code = 'ONTRAC_GRND';

SELECT z.warehouse_id, COUNT(*) AS zip_rows, MIN(z.zone) AS min_zone, MAX(z.zone) AS max_zone
  FROM `app.shipsage.com`.app_shipsage_zone_chart z
  JOIN `app.shipsage.com`.app_shipsage_zone_chart_type t ON t.zone_chart_type_id = z.zone_chart_type_id
 WHERE t.zone_chart_type = 'OnTrac-20261113' AND t.deleted = 0 AND z.deleted = 0
 GROUP BY z.warehouse_id;
