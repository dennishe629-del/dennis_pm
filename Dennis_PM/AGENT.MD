# Dennis PM — AI 工作空间

> 本项目是 ShipSage 产品经理的 AI 辅助工作空间，用于需求分析、方案设计、PRD 生成和迭代优化。

## 项目背景

- **公司**: ShipSage 北美海外仓仓配服务商
- **角色**: 产品经理（AI 协作）
- **核心系统**: 自研 WMS + OMS 双系统

详见 `context/company-shipsage.md`。

---

## 入口

| 要做的事 | 入口 |
|---|---|
| 新需求、写 PRD、做 Demo、接着做某个需求 | `/prd`（`d:/code/.claude/skills/prd/SKILL.md`），流程是 `.agent/workflows/0-main-flow.md` |
| 取数、核对数据 | `db-query`（`d:/code/.claude/skills/db-query/SKILL.md`） |
| 报价导入、报价核对 | `quote-import`（`d:/code/.claude/skills/quote-import/SKILL.md`），主文档 `quote-import/00_报价导入流程说明.md` |
| 看各需求做到哪了 | `需求总览.md` |

**从这里开始，不要从下面的步骤文件或方法文件开始。**

---

## 流程文件

| 文件 | 作用 |
|------|------|
| `.agent/workflows/0-main-flow.md` | **主流程**：五步、流程轻重、什么时候等用户、交付什么 |
| `.agent/workflows/5-review-team.md` | 标准流程的四角色分工：谁写什么、两阶段审查、问题清单、Demo 真实点击测试 |
| `.agent/workflows/1-analyze-requirement.md` | 步骤做法：调研时怎么判断需求、决策单确认后怎么写 RDD |
| `.agent/workflows/2-design-solution.md` | 步骤做法：架构角色怎么核查现状、怎么写架构文档 |
| `.agent/workflows/3-generate-specs.md` | 步骤做法：怎么写 PRD 和方案稿、怎么做 Demo |
| `.agent/workflows/4-verify-iterate.md` | 步骤做法：写稿的角色交稿前的自检清单 |

后四个由主流程调用，不单独作为起点。

---

## 各步骤调用的方法（不是入口）

下面这些由流程文件在对应步骤里调用，平时不用直接找它们。

| 技能 | 路径 | 适用场景 |
|------|------|----------|
| requirement-clarifier | `.agent/skills/requirement-clarifier/SKILL.md` | 判断需求真正要解决什么；疑问先查，查不到的进决策单 |
| data-modeler | `.agent/skills/data-modeler/SKILL.md` | 数据建模、字段设计 |
| edge-case-detector | `.agent/skills/edge-case-detector/SKILL.md` | 边界和异常用例排查 |
| shipsage-business-rules | `.agent/skills/shipsage-business-rules/SKILL.md` | ShipSage 核心业务规则校验 |
| frontend-designer | `.agent/skills/frontend-designer/SKILL.md` | 将PRD线框图转化为可运行的HTML Demo |

---

## 工具（Tools）

| 工具 | 路径 | 说明 |
|------|------|------|
| Demo 检查 | `tools/demo-check/demo-check.js` | 用真实浏览器逐个点击 Demo，查报错、缺失、没反应、点不到、标注外露 |
| 需求总览生成 | `tools/req-index/build-index.cjs` | 扫描各需求的状态记录，生成 `需求总览.md` |
| 上传 Confluence | `tools/atlassian/upload_confluence.js` | 把 Markdown 上传成 Confluence 页面，说明见同目录 `confluence-sync.md` |
| 建 Jira、查 Jira | `tools/atlassian/jira_api.js` | 用 dennis.he 自己的账号建单和查单 |
| 报价导入工具 | `quote-import/_tools/` | 生成导入文件、导入后逐项比对。报价类的事先看 `quote-import/00_报价导入流程说明.md` |
| 菜单清单生成 | `tools/req-index/build-menu-list.cjs` | 用菜单表的导出结果生成 `context/ShipSage系统功能菜单清单.md` |
| 4PL 仓库报价导入 | `tools/4pl-warehouse-quote-import/SKILL.md` | 4PL 合作仓计费用（不是 4PL Lite）。原文有错，以它开头的更正块为准 |
| 派活给反重力 | `tools/agy/agy-run.cjs` | Claude 把细节开发、审查等活交给反重力命令行，省公司额度；规则见技能 `agy-delegate` |
| Zone Chart 导入 | `tools/shipsage-zone-chart-import/SKILL.md` | 只在源文件是三位邮编前缀格式时用。原文多处过期，以它开头的更正块为准 |

完整清单和已归档的工具见 `tools/README.md`。

---

## 文件组织

**先看 `需求总览.md`**：所有需求的阶段、最后改动、各有哪些文件。它是脚本生成的（`node tools/req-index/build-index.cjs`），不要手改。

顶层只有两份说明：本文件（目录和流程）和 `需求总览.md`（进度）。其余按用途分文件夹：

| 文件夹 | 放什么 |
|---|---|
| `drafts/` | 每个需求的工作底稿：调研、决策单、状态记录、证据、问题清单。按 `YYYY-MM-DD-主题` 命名 |
| `prds/` | 每个需求的正式交付物：PRD、Demo、交付摘要。文件夹名与 drafts 里同一需求相同 |
| `quote-import/` | 报价导入：流程说明、每批一个文件夹、生成和核对工具 |
| `.agent/` | 流程：`workflows/` 主流程和各步骤做法，`rules/` 审核标准和 Demo 交互规则，`skills/` 各步骤调用的方法 |
| `templates/` | 决策单、状态记录、PRD、交付摘要、问题清单的模板 |
| `tools/` | 工具：`atlassian/`（上传 Confluence、建 Jira）、`demo-check/`、`req-index/`、各导入生成器、`scripts/` |
| `context/` | 业务背景（公司介绍、系统菜单清单、FAQ、文档索引）。2026-11-30 核查更正过；菜单清单是按菜单表生成的 |
| `docs/` | 系统技术文档，**每份开头有 2026-11-30 的核查结论，先看结论再用**；`docs/核查记录-20261130/` 是核查依据；`docs/使用指南/` 是给人看的操作手册 |
| `archive/` | 历史文件：旧记忆、早期截图、2026 年的日常临时文件 |

`mcp_config.json`、`package.json`、`node_modules/`、`.venv/`、`.markdownlint.jsonc` 是工具运行需要的配置和依赖，位置不能动。

---

## 快速开始

收到新需求时，用 `/prd`，或阅读 `.agent/workflows/0-main-flow.md` 按步骤执行。

写文档和 Demo 前先读 `.agent/rules/review-standards.md`（审核标准的唯一来源）。

---

## 流程要点

用户只在两个点审核，其余时间 AI 不停下来等确认：

1. **调研**（不停）：查代码、数据、现网，分清哪些事要用户拍板。
2. **决策单**（等用户）：一页，含推荐方案、怎样算成功、必须用户拍板的问题、要找别人对齐的问题。模板 `templates/decision-brief-cn.md`。
3. **产出**（不停）：小需求走轻量流程（方案稿 + 一个独立审稿人；涉及钱、对外口径、难回退的再加一个独立角色重算算例）；大需求走标准流程（产品、架构、测试三个角色先各自独立判断，再交叉核对，问题记入问题清单，修复后由提出的角色复验）。
4. **交付摘要**（等用户）：一页，对照成功标准说明结果，告诉用户怎么验收、做了哪些假设、哪些部分刻意没写。模板 `templates/delivery-summary-cn.md`。
5. **修改**：用户攒齐意见一次提，AI 一次改完并同步所有文档；通用意见补进审核标准。

几条容易漏的规则（细节在 `0-main-flow.md`）：

- **RDD、架构文档是工作底稿，用户默认不审。** RDD 在决策单确认之后才写。用户要看的只有决策单和交付摘要。
- 调研途中不向用户逐个提问；疑问先查，查不到的写进决策单一次问完。
- 决策单里必须拍板的事项，用户没回答就是没确认，不按推荐执行。
- 每个需求一份 `STATUS.md`（模板 `templates/requirement-status-cn.md`），接着做时先读它；不凭文件夹修改时间判断是哪个需求。
- 关键 SQL 和结果摘要存进需求目录的 `evidence/`。
- 默认不自动提交；用户对该需求明确授权后才在节点做本地提交，推送另算。
- 涉及钱、对外口径、难回退或有关键事实未核实的需求按高风险处理，审查加重。

在 Cursor 里：第 1、2 步用 Plan 模式，第 3 步起用 Agent 模式。
