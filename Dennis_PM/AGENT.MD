# Dennis PM — AI 工作空间

> 本项目是 ShipSage 产品经理的 AI 辅助工作空间，用于需求分析、方案设计、PRD 生成和迭代优化。

## 项目背景

- **公司**: ShipSage 北美海外仓仓配服务商
- **角色**: 产品经理（AI 协作）
- **核心系统**: 自研 WMS + OMS 双系统

详见 `context/company-shipsage.md`。

---

## 工作流（按阶段调用）

| 阶段 | 文件 | 说明 |
|------|------|------|
| **主流程** | `.agent/workflows/0-main-flow.md` | 收到新需求从这里开始；决定何时等用户、交付什么 |
| 四角色协作 | `.agent/workflows/5-review-team.md` | 标准流程用：负责人、产品、架构、测试；问题清单；Demo 真实点击测试 |
| Phase 1 需求洞察 | `.agent/workflows/1-analyze-requirement.md` | 澄清需求、生成 RDD |
| Phase 2 方案架构 | `.agent/workflows/2-design-solution.md` | 数据建模、方案设计 |
| Phase 3 规格生成 | `.agent/workflows/3-generate-specs.md` | 生成 PRD 和 Demo |
| Phase 4 验证迭代 | `.agent/workflows/4-verify-iterate.md` | 自检与优化 |

---

## 可用技能（Skills）

| 技能 | 路径 | 适用场景 |
|------|------|----------|
| requirement-clarifier | `.agent/skills/requirement-clarifier/SKILL.md` | 需求模糊时澄清追问 |
| data-modeler | `.agent/skills/data-modeler/SKILL.md` | 数据建模、字段设计 |
| edge-case-detector | `.agent/skills/edge-case-detector/SKILL.md` | 边界和异常用例排查 |
| shipsage-business-rules | `.agent/skills/shipsage-business-rules/SKILL.md` | ShipSage 核心业务规则校验 |
| frontend-designer | `.agent/skills/frontend-designer/SKILL.md` | 将PRD线框图转化为可运行的HTML Demo |

---

## 工具（Tools）

| 工具 | 路径 | 说明 |
|------|------|------|
| Demo 检查 | `tools/demo-check/demo-check.js` | 用真实浏览器逐个点击 Demo，查报错、缺失、没反应、标注外露 |
| Zone Chart 导入生成器 | `tools/shipsage-zone-chart-import/SKILL.md` | 生成区域费率导入文件 |
| 费用导入生成器 | `tools/fee-import-generator/SKILL.md` | 生成费用导入 Excel |
| 4PL 仓库报价导入 | `tools/4pl-warehouse-quote-import/SKILL.md` | 生成报价导入文件 |

---

## 文件组织

**先看 `需求总览.md`**：所有需求的阶段、最后改动、各有哪些文件。它是脚本生成的（`node tools/req-index/build-index.cjs`），不要手改。

顶层只有两份说明：本文件（目录和流程）和 `需求总览.md`（进度）。其余按用途分文件夹：

| 文件夹 | 放什么 |
|---|---|
| `drafts/` | 每个需求的工作底稿：调研、决策单、状态记录、证据、问题清单。按 `YYYY-MM-DD-主题` 命名 |
| `prds/` | 每个需求的正式交付物：PRD、Demo、交付摘要。文件夹名与 drafts 里同一需求相同 |
| `quote-import/` | 报价导入：流程说明、每批一个文件夹、生成和核对工具 |
| `.agent/` | 流程：`workflows/` 主流程和各步骤做法，`rules/` 审核标准和前端规范，`skills/` 各步骤调用的方法 |
| `templates/` | 决策单、状态记录、PRD、交付摘要、问题清单的模板 |
| `tools/` | 工具：`atlassian/`（上传 Confluence、建 Jira）、`demo-check/`、`req-index/`、各导入生成器、`scripts/` |
| `context/` | 业务背景（公司介绍、系统菜单清单、FAQ） |
| `docs/` | 系统技术文档；`docs/使用指南/` 是给人看的操作手册（AI 产品工作指南、Figma 手册） |
| `archive/` | 历史文件：旧记忆、早期截图、2026 年的日常临时文件 |

`mcp_config.json`、`package.json`、`node_modules/`、`.venv/`、`.markdownlint.jsonc` 是工具运行需要的配置和依赖，位置不能动。

---

## 快速开始

收到新需求时，阅读 `.agent/workflows/0-main-flow.md`，按步骤执行。

写文档和 Demo 前先读 `.agent/rules/review-standards.md`（审核标准的唯一来源）。

---

## 流程要点

用户只在两个点审核，其余时间 AI 不停下来等确认：

1. **调研**（不停）：查代码、数据、现网，分清哪些事要用户拍板。
2. **决策单**（等用户）：一页，含推荐方案、待拍板问题、要找别人对齐的问题。模板 `templates/decision-brief-cn.md`。
3. **产出**（不停）：小需求走轻量流程（方案稿 + 一个独立审稿人）；大需求走标准流程（产品、架构、测试三个角色先各自独立判断，再交叉核对，问题记入问题清单，修复后由提出的角色复验）。
4. **交付摘要**（等用户）：一页，告诉用户怎么验收、做了哪些假设。模板 `templates/delivery-summary-cn.md`。
5. **修改**：用户攒齐意见一次提，AI 一次改完并同步所有文档；通用意见补进审核标准。

几条容易漏的规则（细节在 `0-main-flow.md`）：

- 决策单里必须拍板的事项，用户没回答就是没确认，不按推荐执行。
- 每个需求一份 `STATUS.md`（模板 `templates/requirement-status-cn.md`），接着做时先读它；不凭文件夹修改时间判断是哪个需求。
- 关键 SQL 和结果摘要存进需求目录的 `evidence/`。
- 默认不自动提交；用户对该需求明确授权后才在节点做本地提交，推送另算。
- 涉及钱、对外口径、难回退或有关键事实未核实的需求按高风险处理，审查加重。

在 Cursor 里：第 1、2 步用 Plan 模式，第 3 步起用 Agent 模式。
