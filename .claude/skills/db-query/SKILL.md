---
name: db-query
description: 从 ShipSage 数据库只读取数（生产 MySQL、staging、uat、BI 的 Redshift）。用户说"查一下数据""直连数据库取数""拉个数""核对一下库里""给我 SQL 结果"，或任何需要真实数据来回答的问题时使用。也用于写需要连续查多条再计算的分析脚本。
---

# 只读取数

数据库只能读，任何环境都不能改。这是硬约束：用户没有改库权限，取数命令已免确认，所以把关全靠这里的做法。需要改数据的事只产出 SQL 文件交给用户，不执行。

## 怎么跑

一律用绝对路径调用（白名单按这个写法放行，不要 `cd` 进去再跑）：

| 环境 | 命令 | 输出 |
|---|---|---|
| 生产（只读实例） | `node d:/code/.dbprobe/pod_run.js "<SQL>"` | 表格，加 `--json` 出 JSON |
| 生产 | `node d:/code/.dbprobe/pod_tsv.js "<SQL>"` | 制表符分隔，适合大结果 |
| staging | `node d:/code/.dbprobe/stg_tsv.js "<SQL>"` | 制表符分隔 |
| uat | `node d:/code/.dbprobe/uat_tsv.js "<SQL>"` | 制表符分隔 |
| Redshift（BI） | `node d:/code/.dbprobe/rs_run.js "<SQL>"` | 表格，加 `--json` 出 JSON |

- SQL 里有反引号、`$`、换行时，先把 SQL 写到 `d:/code/.dbprobe/q/<名字>.sql`，再用 `-f <文件>` 执行。命令行里的反引号会被 shell 吃掉。
- 默认 60 秒超时，`--timeout <秒>` 可调到最多 600。超时了先 EXPLAIN 找原因，不要直接调大。
- 要连续查多条再计算，写脚本并用 `require('d:/code/.dbprobe/ro_db')`（`open('prod'|'staging'|'uat'|'redshift')` → `query(sql)` → `close()`）。不要自己写 `createConnection`，不要用 `node -e` / `python -c` 连库，钩子会拦。
- 凭据由脚本自己读，不要去读或打印 `mcp_config.json`、`.env.local`。

守卫只放行单条 SELECT / SHOW / WITH / DESC / EXPLAIN。被误拦（比如列名撞了关键字）时用反引号把列名括起来，不要去改守卫。

## 库和表

- 同一个 MySQL 实例，可以跨库 JOIN。代码里的 ERP 连接是 `Production` 库，APP 连接是 `` `app.shipsage.com` ``（带点，必须加反引号），另有 `wms`、`scm.shipsage.com`。
- BI 明细在 Redshift，库 `dev`，主表 `public.shipsage_sales_fees`，`cost` 是负数。
- staging 和 uat 是 2026-11-20 切库时刻的生产数据拷贝，不是实时数据。
- 表结构不确定时先 `SHOW CREATE TABLE` 或到 app.gaatu.com 的 migration 里查，不要猜字段名。

## 写查询前要知道的坑

- **大表先 EXPLAIN 看 rows**。2026-11-17 一条关联子查询在生产跑了 21 小时触发 P1。
- `Production.GT_Charge.table_id` 是 varchar utf8mb3，连接是 utf8mb4。写 `c.table_id = CAST(x AS CHAR)` 会让索引失效（每行扫 1100 万），要写 `CONVERT(x USING utf8mb3)`。
- `fbm_inventory_age` 按公司 + 日期 + 仓查时用 `FORCE INDEX (idx_mix)`。
- 日期列用 `CAST(x AS CHAR)` 取，否则会被按本机时区转换。
- `lines` 等是 MySQL 保留字，不要当列别名。
- 判断渠道是否在用要看面单数（排除作废），不能只看渠道表的 STATUS。

## 连不上时

- `ETIMEDOUT`：先查整机网络（`curl api.ipify.org`），再怀疑白名单 IP。
- `ENOTFOUND`：用 node 的 `dns.lookup` 查域名，可能又换地址了。旧的 production-ro-001 等域名已全部失效。
- Redshift 没试过就不要说连不上。

## 交付取数结果

- 说清口径：按什么时间字段归月、包含和排除了什么、用的哪个环境。
- 给出可复查的 SQL（放在需求的 drafts 文件夹或 `.dbprobe/q/`）。
- 拿不到的值写明"未取到"并给出 SQL，不要编。
