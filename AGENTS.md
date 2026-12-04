# d:/code 工作区

Dennis 的产品经理工作区，个人 GitHub 仓库。本文件是各 AI 工具（Claude Code、Cursor、Codex）共用的规则，改规则只改这里。

app.gaatu.com、wms.shipsage.com、print.shipsage.com、lab.shipsage.com 是公司代码仓库，只读参考。

## 沟通
- 一律用中文回复，分析过程和工具调用说明也用中文。
- 文档的作者、贡献者、版本历史写 dennis.he，不写 AI 的名字。

## 红线
- **数据库只读。** 只用 `d:/code/.dbprobe/` 下带守卫的执行器取数；不改库、不读凭据、不另写连库脚本、不在内联代码（`node -e`、`python -c`）里连库。需要改数据时只产出 SQL 文件交给用户。
- **不向公司仓库提交本地资料。** 文档、导入文件、取数脚本只进本仓库。在公司仓库里做任何 git 写操作前先问用户。
- **提交和推送要用户明确说了才做。** 默认不自动提交。用户对某个需求明确授权过自动本地提交的，记在该需求的 `STATUS.md` 里，只对那个需求有效。推送任何时候都要用户明确说。

## 做事入口

| 要做的事 | 从哪里开始 |
|---|---|
| 看有哪些需求、各做到哪了 | `Dennis_PM/需求总览.md` |
| 新需求、写 PRD、做 Demo | 技能 `prd`；流程是 `Dennis_PM/.agent/workflows/0-main-flow.md` |
| 取数、核对数据 | 技能 `db-query`；`node d:/code/.dbprobe/pod_run.js "<SQL>"`（生产只读），同目录 `stg_tsv.js` / `uat_tsv.js` / `rs_run.js` |
| 报价导入、报价核对 | 技能 `quote-import`；主文档 `Dennis_PM/quote-import/00_报价导入流程说明.md` |
| 上传 Confluence | `Dennis_PM/tools/atlassian/upload_confluence.js` |
| 建 Jira、查 Jira | `Dennis_PM/tools/atlassian/jira_api.js`（不用公共连接器写 Jira） |
| 审核标准 | `Dennis_PM/.agent/rules/review-standards.md`，写任何文档和 Demo 前先读，冲突时以它为准 |
| Demo 规范与检查 | 规范在 `shipsage-oms-component-library/`；交付前跑 `Dennis_PM/tools/demo-check/demo-check.js` |
| 把活派给反重力（仅 Claude） | 技能 `agy-delegate`；脚本 `Dennis_PM/tools/agy/agy-run.cjs` |

技能在 `.claude/skills/<名字>/SKILL.md`，角色子代理在 `.claude/agents/`。工具没有自动加载它们时，直接读对应文件照做。

## Claude 与反重力分工

本节只对 Claude 生效（Cursor 里的 Claude 插件、Claude Code）。

- Claude 是主控：负责搭框架、拆任务、取数、写决策单和交付摘要、做最终验收。
- 细节开发、批量修改、读大量代码后汇报、首轮审查这类活，Claude 按技能 `agy-delegate` 自动派给反重力命令行（agy），用用户 Google 账号的额度。
- 用户 2026-12-04 授权：自动派活，不用每次询问；反重力可以直接改指定文件；公司仓库代码可以交给反重力处理。
- 每次派活后，在回复里说明派了什么、用的哪个模型、验收结果。
- 反重力做完的东西，必须由 Claude 看过改动、跑过检查才算完成，反重力自己说做完了不算。

反重力被派活时只能改任务卡列出的文件，不执行命令。在反重力 App 里手动使用时，照常遵守本文件全部规则。

## 工作方式

- 收到新需求先调研再提问：能从代码、数据、现网查到的先查，剩下的问题攒进决策单一次问完。
- 用户只在决策单和交付摘要两个点审核，中间不逐阶段询问。
- 决策单里必须拍板的事项（收费、金额范围、对外口径、业务规则取舍），用户没回答就是没确认，不按推荐执行；只暂停依赖它的工作。不影响业务结果的细节才可以按推荐做并记为假设。
- 每个需求有一份 `STATUS.md` 记录做到哪了。接着做一个需求时，先认对话里明确提到的需求，对不上就问，不凭文件夹的修改时间判断。
- 支撑结论的关键 SQL 和结果摘要存回需求目录的 `evidence/`，换会话后还能复验。
- 涉及现有数据的设计，先到代码里核实真实数据模型；拿不到的值给 SQL，不要编。
- 写稿和审稿分开：写稿的一方说"检查过了"不算验证，要有独立角色的复验结果。

Dennis_PM 目录的详细说明见 `Dennis_PM/AGENT.MD`（其中的路径相对 Dennis_PM/）。
