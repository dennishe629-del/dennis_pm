# d:/code 工作区

Dennis 的产品经理工作区，个人 GitHub 仓库。app.gaatu.com 等目录是公司代码，只读参考。

## 沟通
- 一律用中文回复，分析过程和工具调用说明也用中文。
- 文档的作者、贡献者、版本历史写 dennis.he，不写 Claude。

## 红线
- 数据库只读：只用 .dbprobe/ 下带守卫的执行器取数，不改库、不读凭据、不另写连库脚本。
- 不向 app.gaatu.com（公司 Bitbucket）提交任何内容；本地文档和导入文件只进本仓库。
- 提交和推送要我明确说了才做。

## 做事入口
- 新需求 / PRD：/prd（流程见 Dennis_PM/.agent/workflows/0-main-flow.md）
- 审核标准唯一来源：Dennis_PM/.agent/rules/review-standards.md
- 取数：技能 db-query（`node d:/code/.dbprobe/pod_run.js "<SQL>"` 等只读执行器）
- 报价导入：技能 quote-import（主文档 Dennis_PM/quote-import/00_报价导入流程说明.md）
- 上传 Confluence：Dennis_PM/upload_confluence.js
- Jira：Dennis_PM/jira_api.js（不用公共连接器写 Jira）
- Demo：规范在 shipsage-oms-component-library，交付前跑 Dennis_PM/tools/demo-check/demo-check.js

## Dennis_PM 说明

下面引入的文件里，路径都相对 Dennis_PM/。

@Dennis_PM/AGENT.MD
