# 计费优化需求目录：读文件的规则

本目录有几个很大的文件，整篇读一次就要几万到几十万 token。**不要整篇读下面这些文件**，先用 Grep 搜关键词找到行号，再用 Read 的 offset / limit 只读需要的几十行：

| 文件 | 大小 | 怎么用 |
|---|---|---|
| `demo/quotation/billing-std-prices.js` | 约 2 MB | 价格数据，只搜要用的服务号 |
| `demo/quotation/billing-zone-charts.js` | 约 1.2 MB | 分区数据，只搜要用的分区表 |
| `demo/quotation/billing-std-data.js` | 约 300 KB | 标准报价演示数据，只搜要用的版本号 / 服务号 |
| `demo/quotation/billing-zone-das-data.js` | 约 200 KB | 偏远数据，只搜要用的邮编 / 清单 |
| `demo/quotation/billing-admin-standard.html` | 约 190 KB | 标准报价页 Demo，搜函数名或界面文字定位后读那一段 |
| `billing-quotation-prd.md` | 约 500 KB | 第二批 PRD，按章节标题（`grep -n "^#"`）或规则号（R、AC 编号）定位后读那一段 |
| `billing-optimization-architecture.md` | 约 200 KB | 架构文档，按 AD 编号或章节标题定位 |
| `billing-fee-audit-prd.md` | 约 120 KB | 第一批 PRD，同上 |
| `confluence/` 下的文件 | — | 上传 Confluence 用的副本，平时不读 |

改完文档需要通读时，按章节分段读，不要一次读全文。
