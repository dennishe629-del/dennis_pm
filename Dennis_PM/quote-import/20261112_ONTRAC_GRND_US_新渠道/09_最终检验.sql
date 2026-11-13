-- 最终检验：全部操作（00–07）完成后运行，只读查询，staging / 生产通用（按名称取 id）
-- 看"结果"列：全部 OK 才算完成；有 NG 把这一行截图发给 Claude
-- 期望值由导入文件计算得出（运费 / 附加费金额合计、分区与偏远邮编条数），与原始报价表逐格校验过

SELECT t.检查项, t.实际, t.期望, IF(t.实际 = t.期望, 'OK', 'NG') AS 结果
FROM (
-- ===== 报价版本 / 材积 =====
SELECT '01 service 存在且唯一' AS 检查项,
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_service WHERE service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND service_code = 'ONTRAC_GRND' AND deleted = 0) AS 实际, 1 AS 期望
UNION ALL SELECT '02 材积除数 = 194（1 行）',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_service_quote q JOIN `app.shipsage.com`.app_shipsage_service s ON s.service_id = q.service_id
         WHERE s.service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND s.deleted = 0 AND q.deleted = 0
           AND q.`index` = 'Dimension Weight Divisor' AND q.quote = 194 AND q.start_date = '2026-11-12 00:00:00' AND q.end_date = '2099-12-31 23:59:59'), 1

-- ===== 费用组 / 仓库 / 包裹计价 / 模板 =====
UNION ALL SELECT '03 费用组 OnTrac Ground',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_service_group WHERE group_name = 'OnTrac Ground' AND deleted = 0), 1
UNION ALL SELECT '04 组仓库 SG-MDW1、SG-ONT5',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_service_group_warehouse x
          JOIN `app.shipsage.com`.app_shipsage_service_group g ON g.service_group_id = x.service_group_id
          JOIN Production.GT_Warehouse w ON w.warehouse_id = x.warehouse_id
         WHERE g.group_name = 'OnTrac Ground' AND g.deleted = 0 AND x.deleted = 0 AND w.warehouse_name IN ('SG-MDW1', 'SG-ONT5')
           AND x.start_date = '2026-11-12 00:00:00' AND x.end_date = '2099-12-31 23:59:59'), 2
UNION ALL SELECT '05 组仓库没有多余仓库',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_service_group_warehouse x
          JOIN `app.shipsage.com`.app_shipsage_service_group g ON g.service_group_id = x.service_group_id
         WHERE g.group_name = 'OnTrac Ground' AND g.deleted = 0 AND x.deleted = 0), 2
UNION ALL SELECT '06 包裹计价 ONTRAC_GRND 0.0625',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_shipping_package_config pc
          JOIN Production.GT_Shipping_Service_Names_Packages p ON p.package_type_id = pc.package_type_id
          JOIN Production.GT_Shipping_Service_Names n ON n.ID = p.service_id
         WHERE n.service_code = 'ONTRAC_GRND' AND pc.shipping_fee_code = 'ONTRAC_GRND' AND pc.shipping_fee_weight_rate = 0.0625 AND pc.deleted = 0), 1
UNION ALL SELECT '07 报价模板 87–90 指向本 service、本费用组',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_service_config_template t
          JOIN `app.shipsage.com`.app_shipsage_service s ON s.service_id = t.service_id
          JOIN `app.shipsage.com`.app_shipsage_service_group g ON g.service_group_id = t.service_group_id
         WHERE t.service_code = 'ONTRAC_GRND' AND t.deleted = 0 AND t.fee_version_id IN (87, 88, 89, 90)
           AND s.service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND g.group_name = 'OnTrac Ground'), 4
UNION ALL SELECT '08 service_config（默认不开 = 0）',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_service_config WHERE service_code = 'ONTRAC_GRND' AND deleted = 0), 0

-- ===== 费用编码说明 =====
UNION ALL SELECT '09 主运费说明 Base Rate',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_fee_code_condition_desc WHERE fee_code = 'ONTRAC_GRND' AND fee_group = 'Base Rate' AND deleted = 0), 1
UNION ALL SELECT '10 新费用编码说明（AHV8640 / LLC72 / LLR72）',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_fee_code_condition_desc WHERE deleted = 0 AND fee_code REGEXP '^(AHV8640|LLC72|LLR72)-(2|3T4|5T6|7T8)$'), 12
UNION ALL SELECT '11 附加费条件串在说明表里逐字找得到（有条件的行）',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_fee_rate f
          JOIN `app.shipsage.com`.app_shipsage_service s ON s.service_id = f.service_id
         WHERE s.service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND s.deleted = 0 AND f.deleted = 0 AND f.fee_type IS NOT NULL
           AND EXISTS (SELECT 1 FROM `app.shipsage.com`.app_shipsage_fee_code_condition_desc d
                        WHERE d.deleted = 0 AND d.fee_code = f.fee_code AND BINARY d.fee_type = BINARY f.fee_type)), 53

-- ===== 分区类型 / 偏远类型 / 渠道 =====
UNION ALL SELECT '12 分区类型 OnTrac-20261113',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_zone_chart_type WHERE zone_chart_type = 'OnTrac-20261113' AND deleted = 0), 1
UNION ALL SELECT '13 偏远类型 OnTrac-20261113',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_area_surcharge_type WHERE type_name = 'OnTrac-20261113' AND deleted = 0), 1
UNION ALL SELECT '14 偏远类型已挂到渠道 ONTRAC_GRND',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_area_surcharge_type_service_code m
          JOIN `app.shipsage.com`.app_shipsage_area_surcharge_type t ON t.type_id = m.type_id
         WHERE m.service_code = 'ONTRAC_GRND' AND m.deleted = 0 AND t.type_name = 'OnTrac-20261113'
           AND m.start_date <= '2026-11-12 00:00:00' AND m.end_date >= '2099-12-31 00:00:00'), 1
UNION ALL SELECT '15 渠道 ONTRAC_GRND 的分区类型 = OnTrac-20261113',
       (SELECT COUNT(*) FROM Production.GT_Shipping_Service_Names n
          JOIN `app.shipsage.com`.app_shipsage_zone_chart_type t ON t.zone_chart_type_id = n.zone_chart_type_id
         WHERE n.service_code = 'ONTRAC_GRND' AND t.zone_chart_type = 'OnTrac-20261113'), 1

-- ===== 运费 =====
UNION ALL SELECT '16 运费 行数',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_shipping_fee_rate f JOIN `app.shipsage.com`.app_shipsage_service s ON s.service_id = f.service_id
         WHERE s.service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND s.deleted = 0 AND f.deleted = 0), 1050
UNION ALL SELECT '17 运费 金额合计',
       (SELECT SUM(f.fee) FROM `app.shipsage.com`.app_shipsage_shipping_fee_rate f JOIN `app.shipsage.com`.app_shipsage_service s ON s.service_id = f.service_id
         WHERE s.service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND s.deleted = 0 AND f.deleted = 0), 28052.70
UNION ALL SELECT '18 运费 日期正确（2026-11-12 起至 2099-12-31）、单位 lb',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_shipping_fee_rate f JOIN `app.shipsage.com`.app_shipsage_service s ON s.service_id = f.service_id
         WHERE s.service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND s.deleted = 0 AND f.deleted = 0
           AND f.start_date = '2026-11-12 00:00:00' AND f.end_date = '2099-12-31 23:59:59' AND f.unit = 'lb'), 1050
UNION ALL SELECT '19 运费 重量 × 分区不重复（1–150 lb × zone 2–8）',
       (SELECT COUNT(DISTINCT f.weight, f.zone) FROM `app.shipsage.com`.app_shipsage_shipping_fee_rate f JOIN `app.shipsage.com`.app_shipsage_service s ON s.service_id = f.service_id
         WHERE s.service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND s.deleted = 0 AND f.deleted = 0 AND f.weight BETWEEN 1 AND 150 AND f.zone BETWEEN 2 AND 8), 1050

-- ===== 附加费 =====
UNION ALL SELECT '20 附加费 行数',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_fee_rate f JOIN `app.shipsage.com`.app_shipsage_service s ON s.service_id = f.service_id
         WHERE s.service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND s.deleted = 0 AND f.deleted = 0), 58
UNION ALL SELECT '21 附加费 金额合计',
       (SELECT SUM(f.fee) FROM `app.shipsage.com`.app_shipsage_fee_rate f JOIN `app.shipsage.com`.app_shipsage_service s ON s.service_id = f.service_id
         WHERE s.service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND s.deleted = 0 AND f.deleted = 0), 10534.19
UNION ALL SELECT '22 附加费 编码不重复',
       (SELECT COUNT(DISTINCT f.fee_code) FROM `app.shipsage.com`.app_shipsage_fee_rate f JOIN `app.shipsage.com`.app_shipsage_service s ON s.service_id = f.service_id
         WHERE s.service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND s.deleted = 0 AND f.deleted = 0), 58
UNION ALL SELECT '23 附加费 旺季 SAH/SLP/PSR 截止 2027-01-15，其余 2099-12-31',
       (SELECT SUM(IF(f.fee_code IN ('SAH', 'SLP', 'PSR'), f.end_date = '2027-01-15 23:59:59', f.end_date = '2099-12-31 23:59:59') AND f.start_date = '2026-11-12 00:00:00')
          FROM `app.shipsage.com`.app_shipsage_fee_rate f JOIN `app.shipsage.com`.app_shipsage_service s ON s.service_id = f.service_id
         WHERE s.service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND s.deleted = 0 AND f.deleted = 0), 58
UNION ALL SELECT '24 附加费 无条件行是真 NULL（RES/PSR/SAH/SLP/ADC）',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_fee_rate f JOIN `app.shipsage.com`.app_shipsage_service s ON s.service_id = f.service_id
         WHERE s.service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND s.deleted = 0 AND f.deleted = 0 AND f.fee_type IS NULL
           AND f.fee_code IN ('RES', 'PSR', 'SAH', 'SLP', 'ADC')), 5
UNION ALL SELECT '25 附加费 没有导成文字 NULL 或空串',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_fee_rate f JOIN `app.shipsage.com`.app_shipsage_service s ON s.service_id = f.service_id
         WHERE s.service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND s.deleted = 0 AND f.deleted = 0 AND f.fee_type IN ('NULL', 'null', '')), 0
UNION ALL SELECT '26 附加费 只有 ADC 不参与比价',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_fee_rate f JOIN `app.shipsage.com`.app_shipsage_service s ON s.service_id = f.service_id
         WHERE s.service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND s.deleted = 0 AND f.deleted = 0 AND f.rate_shopping = 0), 1
UNION ALL SELECT '26b 不参与比价的那 1 行是 ADC',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_fee_rate f JOIN `app.shipsage.com`.app_shipsage_service s ON s.service_id = f.service_id
         WHERE s.service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND s.deleted = 0 AND f.deleted = 0 AND f.rate_shopping = 0 AND f.fee_code = 'ADC'), 1

-- ===== 分区 =====
UNION ALL SELECT '27 分区 总行数',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_zone_chart z JOIN `app.shipsage.com`.app_shipsage_zone_chart_type t ON t.zone_chart_type_id = z.zone_chart_type_id
         WHERE t.zone_chart_type = 'OnTrac-20261113' AND t.deleted = 0 AND z.deleted = 0), 22744
UNION ALL SELECT '28 分区 SG-MDW1 行数',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_zone_chart z JOIN `app.shipsage.com`.app_shipsage_zone_chart_type t ON t.zone_chart_type_id = z.zone_chart_type_id
          JOIN Production.GT_Warehouse w ON w.warehouse_id = z.warehouse_id
         WHERE t.zone_chart_type = 'OnTrac-20261113' AND t.deleted = 0 AND z.deleted = 0 AND w.warehouse_name = 'SG-MDW1'), 11372
UNION ALL SELECT '29 分区 SG-ONT5 行数',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_zone_chart z JOIN `app.shipsage.com`.app_shipsage_zone_chart_type t ON t.zone_chart_type_id = z.zone_chart_type_id
          JOIN Production.GT_Warehouse w ON w.warehouse_id = z.warehouse_id
         WHERE t.zone_chart_type = 'OnTrac-20261113' AND t.deleted = 0 AND z.deleted = 0 AND w.warehouse_name = 'SG-ONT5'), 11372
UNION ALL SELECT '30 分区 zone 值合计',
       (SELECT SUM(z.zone) FROM `app.shipsage.com`.app_shipsage_zone_chart z JOIN `app.shipsage.com`.app_shipsage_zone_chart_type t ON t.zone_chart_type_id = z.zone_chart_type_id
         WHERE t.zone_chart_type = 'OnTrac-20261113' AND t.deleted = 0 AND z.deleted = 0), 130389
UNION ALL SELECT '31 分区 日期正确、5 位邮编',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_zone_chart z JOIN `app.shipsage.com`.app_shipsage_zone_chart_type t ON t.zone_chart_type_id = z.zone_chart_type_id
         WHERE t.zone_chart_type = 'OnTrac-20261113' AND t.deleted = 0 AND z.deleted = 0
           AND z.start_date = '2026-11-12 00:00:00' AND z.end_date = '2099-12-31 23:59:59' AND z.zip_range_start REGEXP '^[0-9]{5}$' AND z.zip_range_start = z.zip_range_end), 22744

-- ===== 偏远邮编 =====
UNION ALL SELECT '32 偏远邮编 总行数',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_area_surcharge_zip z JOIN `app.shipsage.com`.app_shipsage_area_surcharge_type t ON t.type_id = z.type_id
         WHERE t.type_name = 'OnTrac-20261113' AND t.deleted = 0 AND z.deleted = 0), 24653
UNION ALL SELECT '33 偏远邮编 DAS（RDC/RDR）',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_area_surcharge_zip z JOIN `app.shipsage.com`.app_shipsage_area_surcharge_type t ON t.type_id = z.type_id
         WHERE t.type_name = 'OnTrac-20261113' AND t.deleted = 0 AND z.deleted = 0 AND z.fee_code_commercial = 'RDC' AND z.fee_code_residential = 'RDR'), 6766
UNION ALL SELECT '34 偏远邮编 DAS-E（LDC/LDR）',
       (SELECT COUNT(*) FROM `app.shipsage.com`.app_shipsage_area_surcharge_zip z JOIN `app.shipsage.com`.app_shipsage_area_surcharge_type t ON t.type_id = z.type_id
         WHERE t.type_name = 'OnTrac-20261113' AND t.deleted = 0 AND z.deleted = 0 AND z.fee_code_commercial = 'LDC' AND z.fee_code_residential = 'LDR'), 17887
UNION ALL SELECT '35 偏远邮编 日期正确、5 位邮编、不重复',
       (SELECT COUNT(DISTINCT z.zip_code) FROM `app.shipsage.com`.app_shipsage_area_surcharge_zip z JOIN `app.shipsage.com`.app_shipsage_area_surcharge_type t ON t.type_id = z.type_id
         WHERE t.type_name = 'OnTrac-20261113' AND t.deleted = 0 AND z.deleted = 0
           AND z.start_date = '2026-11-12 00:00:00' AND z.end_date = '2099-12-31 23:59:59' AND z.zip_code REGEXP '^[0-9]{5}$'), 24653
) t;
