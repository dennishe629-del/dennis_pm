---
name: shipsage-zone-chart-import
description: Generates a zone_chart import Excel file for ShipSage from a source zone chart Excel file. Use when the user wants to create or generate a zone chart import file, add new warehouse zone chart data, or import FedEx/UPS/other carrier zone charts into the ShipSage database (app.shipsage.com.app_shipsage_zone_chart).
---

> ## 2026-11-30 核查：下文有错，先看这一块
>
> 分区导入的规范和核对现在以 `quote-import/00_报价导入流程说明.md` 为准，近期的分区批次已经不用这里的脚本。这份说明只在一种情况下还有用：**源文件是按三位邮编前缀给的分区表**，用它的脚本转成邮编区间。按单个五位邮编给的分区（GOFO、UniUni、OnTrac 等）它处理不了。依据在 `docs/核查记录-20261130/03-…`。
>
> | 下文怎么写的 | 实际情况 |
> |---|---|
> | 仓库映射（见 warehouse-name-mapping.md） | **原来的映射是错的**，已更正：SG-SAV2、SG-IAH4 现在是独立的仓，不能映射到 SAV1、IAH3。仓库一律按名称从仓库表查 |
> | 分区类型按承运商名精确匹配（如 FEDEX） | 现在有 16 个分区类型，多数名字不是承运商名（如 "UPS & Amazon Shipping""USPS & UPS M4"）。**用哪个分区类型要先和用户确认**；新渠道一律新建类型，不动老渠道 |
> | 日期写成文本 | 现行流程要求 Excel 日期单元格，文本日期导入后会变成 0000-00-00。脚本里的开始日期取的还是 UTC 日期，北京时间上午跑会是前一天 |
> | 用 mcp_config.json 的连接、脚本自己建数据库连接 | **不允许。** 取数只走 `d:/code/.dbprobe/` 下带守卫的只读执行器，不读凭据文件，钩子也会拦 |
> | 输出带空的主键列 | 现行流程不带主键列 |
> | 没有截止旧数据、没有导入后核对 | 现行流程要求先截止旧数据（或走页面导入自动截止），导入后逐行核对，并出最终检验 SQL |
>
> 所以：能用现行流程和 `quote-import/_tools/` 做的就不要用这里的脚本。确实要用它解析三位前缀的源文件时，产出的文件要按上表逐项改过再交付。

# ShipSage Zone Chart Import File Generator

Generates an `app_shipsage_zone_chart` import Excel file from a source zone chart spreadsheet.

## Source File Format

The source Excel file follows this structure:

| Row | Col A | Col B | Col C | ... |
|-----|-------|-------|-------|-----|
| 1 | (empty) | Fedex | (empty) | ... | ← carrier type
| 2 | ZIP Code前三位 | SG-SAV2\nGA\n31408 | SG-IAH4\nTX\n77489 | ... | ← warehouse names (may contain newlines)
| 3+ | 000 | - | 7 | ... | ← 3-digit zip prefix + zone values per warehouse |

- Row 1, Col B+: carrier type (e.g. `Fedex`, `UPS`)
- Row 2, Col B+: warehouse names (first line before `\n` is the name)
- Row 3+, Col A: 3-digit ZIP prefix
- Row 3+, Col B+: zone value (integer) or `-` meaning no service

## Output File Format

Matches `app_shipsage_zone_chart` table structure:

```
zone_chart_id | zip_range_start | zip_range_end | warehouse_id | zone_chart_type_id | zone | start_date | end_date
```

- `zip_range_start` = 3-digit prefix + `00` (e.g. `004` → `00400`)
- `zip_range_end` = 3-digit prefix + `99` (e.g. `004` → `00499`)
- `zone_chart_id` = leave blank (auto-increment on import)
- Rows with zone value `-` are skipped
- Sorted by: warehouse_id ASC, then zip_range_start ASC

## Workflow

### Step 1: Query zone_chart_type_id

```sql
SELECT zone_chart_type_id
FROM `app.shipsage.com`.app_shipsage_zone_chart_type
WHERE zone_chart_type = 'FEDEX'  -- uppercase
```

Known values: `FEDEX = 3`

### Step 2: Query warehouse_id

```sql
SELECT warehouse_id, warehouse_name
FROM Production.GT_Warehouse
WHERE warehouse_name = 'SG-SAV1'
```

> **Note**: Warehouse names in source files may not match the database exactly.
> Use fuzzy matching (`LIKE '%SG-SAV%'`) to find candidates and confirm with the user.
> See [warehouse-name-mapping.md](warehouse-name-mapping.md) for known mappings.

### Step 3: Run the generation script

```bash
node scripts/generate-zone-chart.js \
  --source "path/to/source.xlsx" \
  --template "path/to/template.xlsx" \
  --output "path/to/output.xlsx"
```

Or adapt `scripts/generate-zone-chart.js` for the specific file paths.

## Database Connection

Use the MySQL connection configured in the project's `mcp_config.json`:
- Host: `production-aurora.cluster-ro-cvq1rh9zazcx.us-west-1.rds.amazonaws.com`
- Database for zone chart: `app.shipsage.com`
- Database for warehouses: `Production` (table: `GT_Warehouse`)

## Key Notes

- Install dependencies first: `npm install mysql2 xlsx`
- The template file defines the output column order — always read headers from it
- `start_date` default: today's date + ` 00:00:00`
- `end_date` default: `2099-12-31 23:59:59`
- For additional resources, see [warehouse-name-mapping.md](warehouse-name-mapping.md)
