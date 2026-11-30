# Tools 工具清单

> 以下工具有独立的 SKILL.md，遇到对应场景时阅读对应文件后执行。

| 工具名称 | 路径 | 触发场景 |
|----------|------|----------|
| Zone Chart 导入生成器 | `tools/shipsage-zone-chart-import/SKILL.md` | 需要生成 Zone Chart 导入文件（区域费率、运费分区）|
| 费用导入生成器 | `tools/fee-import-generator/SKILL.md` | 需要批量导入费用配置（Handling Fee、Surcharge 等）|
| Demo 检查 | `tools/demo-check/demo-check.js` | Demo 交付前必跑：真实浏览器逐个点击，查报错、缺失、没反应、点不到、标注外露。用法 `node tools/demo-check/demo-check.js <demo 文件夹> --out <报告文件夹>` |
| 4PL 仓库报价导入 | `tools/4pl-warehouse-quote-import/SKILL.md` | 需要生成 4PL 仓库报价导入文件 |

## 脚本工具

| 工具名称 | 路径 | 用途 |
|----------|------|------|
| Confluence 上传脚本 | `tools/atlassian/upload_confluence.js` | 将 Markdown PRD 同步到 Confluence；支持按标题在指定空间内创建或覆盖页面 |

> Confluence 同步说明见 [confluence-sync.md](/d:/code/Dennis_PM/tools/confluence-sync.md)。
