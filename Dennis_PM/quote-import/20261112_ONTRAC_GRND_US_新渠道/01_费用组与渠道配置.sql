-- OnTrac 新渠道 ONTRAC_GRND：费用组 OnTrac Ground + 组仓库 + 包裹计价 + 主运费说明 + 报价模板（staging / 生产通用）
-- 前提：开发已建好渠道 ONTRAC_GRND（Production.GT_Shipping_Service_Names / _Packages，只能有 1 个包裹类型）；00 已运行
-- 用法：先运行"第 0 步 检查"，结果都符合期望再整段运行；每段后面都有核对查询（写了期望），最后有汇总核对；每条都有防重条件，可重复运行。
-- service_config（默认给所有客户开）在最后，默认是注释掉的；确定要默认全开再去掉注释运行。

-- ===== 第 0 步 检查 =====
-- 期望：渠道 1、包裹类型 1、service 1、同名费用组 0（第二次运行时为 1）、仓库 2
SELECT '渠道 ONTRAC_GRND（期望 1）' AS chk, COUNT(*) AS n FROM Production.GT_Shipping_Service_Names WHERE service_code = 'ONTRAC_GRND'
UNION ALL
SELECT '包裹类型数（期望 1）', COUNT(*) FROM Production.GT_Shipping_Service_Names_Packages p
  JOIN Production.GT_Shipping_Service_Names n ON n.ID = p.service_id WHERE n.service_code = 'ONTRAC_GRND'
UNION ALL
SELECT 'service（期望 1）', COUNT(*) FROM `app.shipsage.com`.app_shipsage_service WHERE service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND deleted = 0
UNION ALL
SELECT '同名费用组（期望 0）', COUNT(*) FROM `app.shipsage.com`.app_shipsage_service_group WHERE group_name = 'OnTrac Ground' AND deleted = 0
UNION ALL
SELECT '仓库 SG-MDW1 / SG-ONT5（期望 2）', COUNT(*) FROM Production.GT_Warehouse WHERE warehouse_name IN ('SG-MDW1', 'SG-ONT5');


-- ===== 1) 费用组 =====
INSERT INTO `app.shipsage.com`.app_shipsage_service_group (group_name, display_name, description, sort, created_by, updated_by)
SELECT 'OnTrac Ground', 'OnTrac Ground', '', 0, 0, 0 FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM `app.shipsage.com`.app_shipsage_service_group WHERE group_name = 'OnTrac Ground' AND deleted = 0);

-- 1 核对：期望正好 1 行（service_group_id 记下来）
SELECT service_group_id, group_name, display_name FROM `app.shipsage.com`.app_shipsage_service_group WHERE group_name = 'OnTrac Ground' AND deleted = 0;

-- ===== 2) 费用组可用仓库：SG-MDW1、SG-ONT5（报价单"适用仓库"），2026-11-12 起 =====
INSERT INTO `app.shipsage.com`.app_shipsage_service_group_warehouse (service_group_id, warehouse_id, start_date, end_date, created_by, updated_by)
SELECT g.service_group_id, w.warehouse_id, '2026-11-12 00:00:00', '2099-12-31 23:59:59', 0, 0
  FROM `app.shipsage.com`.app_shipsage_service_group g
  JOIN Production.GT_Warehouse w ON w.warehouse_name IN ('SG-MDW1', 'SG-ONT5')
 WHERE g.group_name = 'OnTrac Ground' AND g.deleted = 0
   AND NOT EXISTS (SELECT 1 FROM `app.shipsage.com`.app_shipsage_service_group_warehouse x
                    WHERE x.service_group_id = g.service_group_id AND x.warehouse_id = w.warehouse_id AND x.deleted = 0);

-- 2 核对：期望 2 行：SG-MDW1、SG-ONT5，2026-11-12 00:00:00 ~ 2099-12-31 23:59:59
SELECT x.service_group_id, x.warehouse_id, w.warehouse_name, CAST(x.start_date AS CHAR) AS start_date, CAST(x.end_date AS CHAR) AS end_date
  FROM `app.shipsage.com`.app_shipsage_service_group_warehouse x
  JOIN `app.shipsage.com`.app_shipsage_service_group g ON g.service_group_id = x.service_group_id
  LEFT JOIN Production.GT_Warehouse w ON w.warehouse_id = x.warehouse_id
 WHERE g.group_name = 'OnTrac Ground' AND g.deleted = 0 AND x.deleted = 0;

-- ===== 3) 包裹类型计价配置（按 lb 计价 0.0625；给客户开通渠道时读这张表）=====
INSERT INTO `app.shipsage.com`.app_shipsage_shipping_package_config (package_type_id, shipping_fee_code, shipping_fee_weight_rate)
SELECT p.package_type_id, 'ONTRAC_GRND', 0.0625
  FROM Production.GT_Shipping_Service_Names_Packages p
  JOIN Production.GT_Shipping_Service_Names n ON n.ID = p.service_id
 WHERE n.service_code = 'ONTRAC_GRND'
   AND NOT EXISTS (SELECT 1 FROM `app.shipsage.com`.app_shipsage_shipping_package_config x
                    WHERE x.package_type_id = p.package_type_id AND x.deleted = 0);

-- 3 核对：期望正好 1 行，shipping_fee_code = ONTRAC_GRND、shipping_fee_weight_rate = 0.0625
SELECT package_config_id, package_type_id, shipping_fee_code, shipping_fee_weight_rate
  FROM `app.shipsage.com`.app_shipsage_shipping_package_config WHERE shipping_fee_code = 'ONTRAC_GRND' AND deleted = 0;

-- ===== 4) 主运费编码说明（费用工具靠 Base Rate 区分运费和附加费）=====
INSERT INTO `app.shipsage.com`.app_shipsage_fee_code_condition_desc (fee_group, fee_group_cn, fee_code, fee_code_carrier, fee_type, condition_desc_cn, condition_desc_en)
SELECT 'Base Rate', '主运费', 'ONTRAC_GRND', 'ONTRAC_GRND', NULL, '主运费', 'Base Rate' FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM `app.shipsage.com`.app_shipsage_fee_code_condition_desc WHERE fee_code = 'ONTRAC_GRND' AND deleted = 0);

-- 4 核对：期望正好 1 行，fee_group = Base Rate
SELECT condition_desc_id, fee_group, fee_group_cn, fee_code, fee_code_carrier FROM `app.shipsage.com`.app_shipsage_fee_code_condition_desc WHERE fee_code = 'ONTRAC_GRND' AND deleted = 0;

-- ===== 4b) 新费用编码说明 12 行（AHV8640-* 体积>8640、LLC72-*/LLR72-* 最长边>72；现网没有这些阈值的码）=====
-- <<AUTO 新费用编码说明>>
INSERT INTO `app.shipsage.com`.app_shipsage_fee_code_condition_desc (fee_group, fee_group_cn, fee_code, fee_code_carrier, fee_type, condition_desc_cn, condition_desc_en)
SELECT v.* FROM (
SELECT 'Additional Handling Charge' AS fee_group, '操作附加费' AS fee_group_cn, 'AHV8640-2' AS fee_code, 'AHV' AS fee_code_carrier, '{"min_volume":"8640.01","min_zone":2,"max_zone":2}' AS fee_type, '操作附加费：体积 > 8640立方英寸，zone2' AS condition_desc_cn, 'Additional Handling Surcharge: Volume> 8640 cubic inches,zone2' AS condition_desc_en
UNION ALL SELECT 'Large Package Surcharge', '大包裹附加费', 'LLC72-2', 'LLC', '{"min_length":"72.01","min_zone":2,"max_zone":2}', '大包裹附加费-商业：最长边>72英寸，zone2', 'Large Package Surcharge-Commercial：Longest side > 72 inches,zone2'
UNION ALL SELECT 'Large Package Surcharge', '大包裹附加费', 'LLR72-2', 'LLR', '{"min_length":"72.01","min_zone":2,"max_zone":2}', '大包裹附加费-住宅：最长边>72英寸，zone2', 'Large Package Surcharge-Residential: Longest side > 72 inches,zone2'
UNION ALL SELECT 'Additional Handling Charge', '操作附加费', 'AHV8640-3T4', 'AHV', '{"min_volume":"8640.01","min_zone":3,"max_zone":4}', '操作附加费：体积 > 8640立方英寸，zone3-zone4', 'Additional Handling Surcharge: Volume> 8640 cubic inches,zone3-zone4'
UNION ALL SELECT 'Large Package Surcharge', '大包裹附加费', 'LLC72-3T4', 'LLC', '{"min_length":"72.01","min_zone":3,"max_zone":4}', '大包裹附加费-商业：最长边>72英寸，zone3-zone4', 'Large Package Surcharge-Commercial：Longest side > 72 inches,zone3-zone4'
UNION ALL SELECT 'Large Package Surcharge', '大包裹附加费', 'LLR72-3T4', 'LLR', '{"min_length":"72.01","min_zone":3,"max_zone":4}', '大包裹附加费-住宅：最长边>72英寸，zone3-zone4', 'Large Package Surcharge-Residential: Longest side > 72 inches,zone3-zone4'
UNION ALL SELECT 'Additional Handling Charge', '操作附加费', 'AHV8640-5T6', 'AHV', '{"min_volume":"8640.01","min_zone":5,"max_zone":6}', '操作附加费：体积 > 8640立方英寸，zone5-zone6', 'Additional Handling Surcharge: Volume> 8640 cubic inches,zone5-zone6'
UNION ALL SELECT 'Large Package Surcharge', '大包裹附加费', 'LLC72-5T6', 'LLC', '{"min_length":"72.01","min_zone":5,"max_zone":6}', '大包裹附加费-商业：最长边>72英寸，zone5-zone6', 'Large Package Surcharge-Commercial：Longest side > 72 inches,zone5-zone6'
UNION ALL SELECT 'Large Package Surcharge', '大包裹附加费', 'LLR72-5T6', 'LLR', '{"min_length":"72.01","min_zone":5,"max_zone":6}', '大包裹附加费-住宅：最长边>72英寸，zone5-zone6', 'Large Package Surcharge-Residential: Longest side > 72 inches,zone5-zone6'
UNION ALL SELECT 'Additional Handling Charge', '操作附加费', 'AHV8640-7T8', 'AHV', '{"min_volume":"8640.01","min_zone":7,"max_zone":8}', '操作附加费：体积 > 8640立方英寸，zone7-zone8', 'Additional Handling Surcharge: Volume> 8640 cubic inches,zone7-zone8'
UNION ALL SELECT 'Large Package Surcharge', '大包裹附加费', 'LLC72-7T8', 'LLC', '{"min_length":"72.01","min_zone":7,"max_zone":8}', '大包裹附加费-商业：最长边>72英寸，zone7-zone8', 'Large Package Surcharge-Commercial：Longest side > 72 inches,zone7-zone8'
UNION ALL SELECT 'Large Package Surcharge', '大包裹附加费', 'LLR72-7T8', 'LLR', '{"min_length":"72.01","min_zone":7,"max_zone":8}', '大包裹附加费-住宅：最长边>72英寸，zone7-zone8', 'Large Package Surcharge-Residential: Longest side > 72 inches,zone7-zone8'
) v
 WHERE NOT EXISTS (SELECT 1 FROM `app.shipsage.com`.app_shipsage_fee_code_condition_desc x WHERE x.fee_code = v.fee_code AND x.deleted = 0);
-- <<END 新费用编码说明>>

-- 4b 核对：期望 12 行（AHV8640 / LLC72 / LLR72 各 4 档：2、3T4、5T6、7T8）
SELECT condition_desc_id, fee_code, fee_code_carrier, fee_type, condition_desc_cn
  FROM `app.shipsage.com`.app_shipsage_fee_code_condition_desc WHERE deleted = 0 AND fee_code REGEXP '^(AHV8640|LLC72|LLR72)-' ORDER BY fee_code;

-- ===== 5) 报价模板 template（必配）：US 四档 87 WHOLESALE / 88 BEST SELLER / 89 VIP / 90 Ultra price，同一 service =====
INSERT INTO `app.shipsage.com`.app_shipsage_service_config_template (service_code, service_group_id, package_type_id, fee_version_id, service_id, ship_config, created_by, updated_by)
SELECT 'ONTRAC_GRND', g.service_group_id, p.package_type_id, v.fv, s.service_id, NULL, 0, 0
  FROM (SELECT 87 AS fv UNION ALL SELECT 88 UNION ALL SELECT 89 UNION ALL SELECT 90) v
  JOIN `app.shipsage.com`.app_shipsage_service_group g ON g.group_name = 'OnTrac Ground' AND g.deleted = 0
  JOIN `app.shipsage.com`.app_shipsage_service s ON s.service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND s.deleted = 0
  JOIN Production.GT_Shipping_Service_Names n ON n.service_code = 'ONTRAC_GRND'
  JOIN Production.GT_Shipping_Service_Names_Packages p ON p.service_id = n.ID
 WHERE NOT EXISTS (SELECT 1 FROM `app.shipsage.com`.app_shipsage_service_config_template t
                    WHERE t.service_code = 'ONTRAC_GRND' AND t.fee_version_id = v.fv AND t.deleted = 0);


-- 5 核对：期望 4 行：fee_version_id 87、88、89、90，service_group_id / service_id / package_type_id 都是上面查到的
SELECT template_id, fee_version_id, service_code, service_group_id, package_type_id, service_id
  FROM `app.shipsage.com`.app_shipsage_service_config_template WHERE service_code = 'ONTRAC_GRND' AND deleted = 0 ORDER BY fee_version_id;

-- ===== 汇总核对 =====
-- 期望：组仓库 2、package_config 1、主运费说明 1、新费用编码说明 12、template 4（4 行的 service_group_id / service_id 都是新的）
SELECT '组仓库' AS chk, COUNT(*) AS n FROM `app.shipsage.com`.app_shipsage_service_group_warehouse x
  JOIN `app.shipsage.com`.app_shipsage_service_group g ON g.service_group_id = x.service_group_id
 WHERE g.group_name = 'OnTrac Ground' AND g.deleted = 0 AND x.deleted = 0
UNION ALL
SELECT 'package_config', COUNT(*) FROM `app.shipsage.com`.app_shipsage_shipping_package_config WHERE shipping_fee_code = 'ONTRAC_GRND' AND shipping_fee_weight_rate = 0.0625 AND deleted = 0
UNION ALL
SELECT '主运费说明', COUNT(*) FROM `app.shipsage.com`.app_shipsage_fee_code_condition_desc WHERE fee_code = 'ONTRAC_GRND' AND fee_group = 'Base Rate' AND deleted = 0
UNION ALL
SELECT '新费用编码说明', COUNT(*) FROM `app.shipsage.com`.app_shipsage_fee_code_condition_desc WHERE deleted = 0 AND (fee_code LIKE 'AHV8640-%' OR fee_code LIKE 'LLC72-%' OR fee_code LIKE 'LLR72-%')
UNION ALL
SELECT 'template', COUNT(*) FROM `app.shipsage.com`.app_shipsage_service_config_template WHERE service_code = 'ONTRAC_GRND' AND fee_version_id IN (87, 88, 89, 90) AND deleted = 0;



-- ===== 6) 可选：默认给所有标准报价客户开（写 service_config）。确定要默认全开，再去掉下面的注释运行 =====
-- INSERT INTO `app.shipsage.com`.app_shipsage_service_config (service_code, service_group_id, package_type_id, fee_version_id, service_id, shipping_fee_code, shipping_fee_weight_rate, ship_config, created_by, updated_by)
-- SELECT 'ONTRAC_GRND', g.service_group_id, p.package_type_id, v.fv, s.service_id, 'ONTRAC_GRND', 0.0625, NULL, 0, 0
--   FROM (SELECT 87 AS fv UNION ALL SELECT 88 UNION ALL SELECT 89 UNION ALL SELECT 90) v
--   JOIN `app.shipsage.com`.app_shipsage_service_group g ON g.group_name = 'OnTrac Ground' AND g.deleted = 0
--   JOIN `app.shipsage.com`.app_shipsage_service s ON s.service_name = 'OnTrac Ground-Shipping Fee-20261112-US' AND s.deleted = 0
--   JOIN Production.GT_Shipping_Service_Names n ON n.service_code = 'ONTRAC_GRND'
--   JOIN Production.GT_Shipping_Service_Names_Packages p ON p.service_id = n.ID
--  WHERE NOT EXISTS (SELECT 1 FROM `app.shipsage.com`.app_shipsage_service_config c
--                     WHERE c.service_code = 'ONTRAC_GRND' AND c.fee_version_id = v.fv AND c.deleted = 0);

-- 6 核对（去掉上面注释运行时一起运行）：期望 4 行：fee_version_id 87–90，shipping_fee_code = ONTRAC_GRND、weight_rate = 0.0625
-- SELECT service_config_id, fee_version_id, service_code, service_group_id, package_type_id, service_id, shipping_fee_code, shipping_fee_weight_rate
--   FROM `app.shipsage.com`.app_shipsage_service_config WHERE service_code = 'ONTRAC_GRND' AND deleted = 0 ORDER BY fee_version_id;
