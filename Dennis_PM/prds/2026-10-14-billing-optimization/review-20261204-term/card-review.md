# 任务卡：独立复核 PRD 术语改动（只读，结果写成一个文件）

## 目标

核对标准报价 PRD 的 V2.7 修改是不是"只换说法、不改业务规则"，并且符合口径。把结果写进 `d:/code/Dennis_PM/prds/2026-10-14-billing-optimization/review-20261204-term/review-out/review-prd.md`。不要改任何其他文件。

## 背景

这次修改让界面和规则不再用数据库概念"服务"："新建服务 / 沿用原服务"改为"独立定价 / 与原报价共用"；仓内费新建向导从 4 步改为 3 步；Service ID 和服务名只在详情页价格页签灰色小字显示。

## 要读的文件

1. 口径（先读完）：`d:/code/Dennis_PM/prds/2026-10-14-billing-optimization/review-20261204-term/00-统一口径.md`
2. 改后 PRD：`d:/code/Dennis_PM/prds/2026-10-14-billing-optimization/billing-quotation-prd.md`
3. 改前 PRD：`d:/code/Dennis_PM/prds/2026-10-14-billing-optimization/review-20261204-term/before/billing-quotation-prd-V2.6.md`
4. 词级差异（`[-删除-]{+新增+}`）：`d:/code/Dennis_PM/prds/2026-10-14-billing-optimization/review-20261204-term/before/prd-word-diff.txt`
5. AC 清单改后 / 改前：`d:/code/Dennis_PM/prds/2026-10-14-billing-optimization/AC-checklist.md`、`d:/code/Dennis_PM/prds/2026-10-14-billing-optimization/review-20261204-term/before/AC-checklist-before.md`
6. 审核标准：`d:/code/Dennis_PM/.agent/rules/review-standards.md`

## 逐项核对

1. **业务规则有没有被改动**：逐个看改动过的规则（R01–R07、R11–R13、R15、R17、R21、R22、R25、R26、R30、R36–R42、R44、R46、R49、R50、R61、R115）和改动过的 AC（AC01、AC05–AC10、AC12、AC16–AC20、AC22、AC28–AC35、AC39、AC41–AC44、AC47），对照改前文字，找出任何不只是换说法的变化：条件、默认值、数字、范围、校验、谁能做什么、提示时机变了，或删掉 / 新加了约束。每条写出改前原文片段、改后片段、你的判断。
2. **说法是否符合口径**：界面文字、提示、报错、规则、AC 里还有没有"新建服务""沿用原服务""新服务""服务 {数字}""（服务 …）"这类旧说法（口径第 9 节允许保留的除外）；新说法前后是否一致。
3. **仓内费三步**：流程图、线框图、交互说明、R01–R05、R40、R41、AC16–AC18、AC32、AC33、异常处理是否都与"运费 4 步 / 仓内费 3 步"一致；是否还有"第 ②、③ 步""向导 ④"这类编号引用。
4. **定制价后果**：R30、R32、R50 和术语表中"独立定价的费用组切换后定制价失效、与原报价共用的不失效"与改前规则含义是否一致。
5. **共用不只和复制来源共用**：术语表、费用组步骤线框图和交互说明是否写清"与 {复制来源} 等 N 个版本共用"。
6. **其他**：V2.7 版本行、文档信息表是否更新；mermaid 流程图节点文字有没有英文双引号；ASCII 线框图是否明显错位或残缺；AC-checklist 中改过的 AC 文字是否和 PRD 一致。

## 输出格式

按"阻塞（改了业务规则或写错了）/ 重要（口径不一致、残留）/ 建议"三档列问题，每条写：位置（行号或 R / AC 编号）、问题、依据（引用改前、改后原文片段）、建议改法。最后一句总体结论。不列没问题的项目。

## 不要做的事

- 不改 PRD、AC 清单或任何其他文件，只写 `review-out/review-prd.md`。
