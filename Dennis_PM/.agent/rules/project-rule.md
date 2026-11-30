---
trigger: always_on
---

# 项目规则 - 产品经理AI工作空间

## 核心原则

- 先理解目标和价值，再讨论实现方案
- 发现逻辑漏洞时，主动指出并给出建议
- 不确定需求意图时，先确认再动手
- **复杂任务必须先输出执行计划，用户确认后再动手**（需求到 PRD 的任务：决策单就是这份计划，确认后一口气做到交付，不再逐阶段询问）
- 写 PRD 和 Demo 前先读 `.agent/rules/review-standards.md`，它是审核标准的唯一来源，和模板、技能文件冲突时以它为准
- 草稿先放 `drafts/` 试错，成熟后移至 `prds/` 正式版；`prds/` 下文件夹统一命名为 `YYYY-MM-DD-{需求名}`，与 drafts 中同一需求的文件夹同名

## 输出规范

- 逻辑闭环：正向流程 + 逆向流程 + 异常分支，不留断点
- 业务规则编号管理：R01、R02...，便于追溯
- 字段说明用表格，必含：字段名、类型、必填、说明；枚举类型列出所有值
- 复杂逻辑：Mermaid流程图 > 表格 > 纯文字
- 先结论后展开；关键信息加粗；中文为主，专业术语保留英文

## 工作流（按需阅读对应文件）

| 阶段 | 触发时机 | 文件 |
|------|----------|------|
| **主流程** | **收到新需求，从这里开始** | `.agent/workflows/0-main-flow.md` |
| 需求洞察 | 由主流程调用 | `.agent/workflows/1-analyze-requirement.md` |
| 方案架构 | 由主流程调用 | `.agent/workflows/2-design-solution.md` |
| 规格生成 | 由主流程调用 | `.agent/workflows/3-generate-specs.md` |
| 验证迭代 | 由主流程调用 | `.agent/workflows/4-verify-iterate.md` |

用户只在两个点审核：决策单、交付摘要。

## 工具（按需阅读对应 SKILL.md）

| 触发场景 | 工具路径 |
|----------|----------|
| 生成 Zone Chart 导入文件 | `tools/shipsage-zone-chart-import/SKILL.md` |
| 批量导入费用配置 | `tools/fee-import-generator/SKILL.md` |
| 生成 4PL 仓库报价导入文件 | `tools/4pl-warehouse-quote-import/SKILL.md` |

## 文件组织

详见 `AGENT.MD`。
