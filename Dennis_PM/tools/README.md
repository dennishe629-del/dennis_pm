# 工具清单

> 各项工作从哪里开始见 `d:/code/AGENTS.md` 和 `AGENT.MD`。这里只列 `tools/` 下有什么。

## 在用的

| 工具 | 路径 | 用途 |
|---|---|---|
| Demo 检查 | `tools/demo-check/demo-check.js` | Demo 交付前必跑：用真实浏览器逐个点击，查报错、缺失、没反应、点不到、标注外露。用法 `node tools/demo-check/demo-check.js <demo 文件夹> --out <输出文件夹>` |
| 需求总览生成 | `tools/req-index/build-index.cjs` | 扫描各需求的状态记录，生成 `需求总览.md` |
| 菜单清单生成 | `tools/req-index/build-menu-list.cjs` | 用菜单表的导出结果生成 `context/ShipSage系统功能菜单清单.md` |
| 上传 Confluence | `tools/atlassian/upload_confluence.js` | 把 Markdown 上传成 Confluence 页面，说明见 [confluence-sync.md](atlassian/confluence-sync.md) |
| 建 Jira、查 Jira | `tools/atlassian/jira_api.js` | 用 dennis.he 自己的账号建单和查单 |
| 派活给反重力 | `tools/agy/agy-run.cjs` | Claude 把活交给反重力命令行执行并验收，说明见 [agy/README.md](agy/README.md)，派活规则见技能 `agy-delegate` |
| 杂项脚本 | `tools/scripts/` | Markdown 转 PDF 等 |

报价类的导入（新渠道、运费、附加费、分区、偏远邮编、公司级报价）不在这里，在 `quote-import/`，主文档是 `quote-import/00_报价导入流程说明.md`。

## 有条件使用的（2026-11-30 核查后加了更正说明，先看各自开头）

| 工具 | 路径 | 说明 |
|---|---|---|
| 4PL 仓库报价导入 | `tools/4pl-warehouse-quote-import/SKILL.md` | 针对 4PL 合作仓计费（不是 4PL Lite）。现行报价导入流程没覆盖这张表，所以保留；但原文的仓库编号、公司编号、兜底索引是错的，**以开头的更正块为准** |
| Zone Chart 导入 | `tools/shipsage-zone-chart-import/SKILL.md` | 只在源文件是"三位邮编前缀"格式时用它的解析脚本。仓库映射、日期写法、连库方式都已过期，**以开头的更正块为准**；能用报价导入流程做的就不要用它 |

## 已归档的

| 工具 | 现在在哪 | 原因 |
|---|---|---|
| 费用导入生成器 | `archive/tools-fee-import-generator-2026-03/` | 被报价导入流程取代；它的日期写法和现行流程相反，照做会导入无效数据 |
