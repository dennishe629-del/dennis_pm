-- OnTrac 新渠道 ONTRAC_GRND：新建报价版本 service（US 四档同价共用这一条）+ 材积除数（staging / 生产通用）
-- 用法：整段运行；每段后面都有核对查询，看结果是否和"期望"一致；把 service_id 发给 Claude（用来生成 02 运费、03 附加费导入文件）
-- 每条 INSERT 都有防重条件，可放心重复运行。

-- ===== 1) 报价版本 service =====
INSERT INTO `app.shipsage.com`.app_shipsage_service (service_name, service_code, comments, created_by, updated_by)
SELECT 'OnTrac Ground-Shipping Fee-20261112-US', 'ONTRAC_GRND', 'OnTrac Ground-Shipping Fee-20261112-US', 0, 0 FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM `app.shipsage.com`.app_shipsage_service
                    WHERE service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND deleted = 0);

-- 1 核对：期望正好 1 行，service_code = ONTRAC_GRND（service_id 记下来）
SELECT service_id, service_name, service_code, comments
  FROM `app.shipsage.com`.app_shipsage_service
 WHERE service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND deleted = 0;

-- ===== 2) 材积除数（报价单：Dimensional weight = L×W×H / 194）=====
-- <<AUTO 材积>>
INSERT INTO `app.shipsage.com`.app_shipsage_service_quote (service_id, name, `index`, quote, unit, start_date, end_date, created_by, updated_by)
SELECT s.service_id, 'OnTrac Ground-Dimension Weight Divisor', 'Dimension Weight Divisor', 194, 'Voume Weight(LBS) = length(in)*width(in)*height(in)/Divisor', '2026-11-12 00:00:00', '2099-12-31 23:59:59', 0, 0
  FROM `app.shipsage.com`.app_shipsage_service s
 WHERE s.service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND s.deleted = 0
   AND NOT EXISTS (SELECT 1 FROM `app.shipsage.com`.app_shipsage_service_quote q WHERE q.service_id = s.service_id AND q.deleted = 0);
-- <<END 材积>>

-- 2 核对：期望正好 1 行，index = Dimension Weight Divisor、quote = 194、2026-11-12 00:00:00 ~ 2099-12-31 23:59:59
SELECT q.service_id, q.name, q.`index`, q.quote, CAST(q.start_date AS CHAR) AS start_date, CAST(q.end_date AS CHAR) AS end_date
  FROM `app.shipsage.com`.app_shipsage_service_quote q
  JOIN `app.shipsage.com`.app_shipsage_service s ON s.service_id = q.service_id
 WHERE s.service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND s.deleted = 0 AND q.deleted = 0;
