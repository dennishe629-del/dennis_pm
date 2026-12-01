> **2026-11-30 更正：不要再用下面的映射和清单。**
>
> - 原来写的"SG-SAV2 → SG-SAV1（120）""SG-IAH4 → SG-IAH3（131）"是**错的**。SG-SAV2（19281）和 SG-IAH4（19282）现在是独立的仓，照旧映射会把分区导到别的仓。
> - 下面的仓库清单缺 2026 年新增的仓（CHS2 134、SJC2 135、LAX1 136、SNA1 137、SAV2 19281、IAH4 19282 等）。
> - **仓库编号一律按仓库名从仓库表查**（`Production.GT_Warehouse`，启用且带 ShipSage 标记），不要用这里的静态清单。
>
> 下文保留作历史参考。

# Warehouse Name Mapping

Source Excel files may use different warehouse names than what exists in `Production.GT_Warehouse`.
Confirm mappings with the user when source names don't match exactly.

## Known Mappings

| Excel Source Name | DB warehouse_name | warehouse_id |
|-------------------|-------------------|-------------|
| SG-SAV2 | SG-SAV1 | 120 |
| SG-IAH4 | SG-IAH3 | 131 |

## All SG Warehouses in Production.GT_Warehouse

| warehouse_id | warehouse_name |
|-------------|----------------|
| 100 | SG-MDW1 |
| 101 | SG-SMF1 |
| 103 | SG-MEM1 |
| 109 | SG-ABE1 |
| 112 | SG-ATL1 |
| 113 | SG-ONT1 |
| 114 | SG-ONT2 |
| 116 | SG-IAH1 |
| 117 | SG-ONT3 |
| 118 | SG-IAH2 |
| 119 | SG-ONT4 |
| 120 | SG-SAV1 |
| 130 | SG-ONT5 |
| 131 | SG-IAH3 |
| 132 | SG-SMF2 |
| 133 | SG-CHS1 |

## Query to Find Warehouse by Partial Name

```sql
SELECT warehouse_id, warehouse_name
FROM Production.GT_Warehouse
WHERE warehouse_name LIKE '%SAV%'
ORDER BY warehouse_name;
```
