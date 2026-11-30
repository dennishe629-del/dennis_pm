# Confluence 同步说明

## 脚本位置

- [upload_confluence.js](/d:/code/Dennis_PM/tools/atlassian/upload_confluence.js)

## 用途

将本地 Markdown 文档上传到 Confluence。

- 若目标标题在指定空间内已存在，则按标题命中后更新页面版本
- 若不存在，则创建新页面
- 默认从 Markdown 第一行 `# 标题` 提取 Confluence 页面标题
- 默认上传到 `dennis.he` 个人空间

## 标准用法

```powershell
node d:\code\Dennis_PM\tools\atlassian\upload_confluence.js <markdown文件路径>
node d:\code\Dennis_PM\tools\atlassian\upload_confluence.js <markdown文件路径> "页面标题"
node d:\code\Dennis_PM\tools\atlassian\upload_confluence.js <markdown文件路径> "页面标题" "<spaceKey>"
```

示例：

```powershell
node d:\code\Dennis_PM\tools\atlassian\upload_confluence.js d:\code\Dennis_PM\prds\2026-03-19-approval-workflow\approval-workflow-prd.md
```

## 默认配置

脚本内已内置：

- Confluence 域名：`gaatuinc.atlassian.net`
- 账号：`dennis.he@gaatu.com`
- 默认空间：`~712020fdba57015d1d41a3878932925289288f`

## 当前仓库约定

当用户提到以下意图时，优先检查并使用本脚本同步：

- “同步到 Confluence”
- “上传到 Confluence”
- “把 PRD 发到 Confluence”

若本机 `node` 不可用，可按脚本的相同逻辑使用 PowerShell 直接调用 Confluence REST API 代跑上传；本次审批流 PRD 已用该方式验证可行。

## 已验证案例

- 文档：[approval-workflow-prd.md](/d:/code/Dennis_PM/prds/2026-03-19-approval-workflow/approval-workflow-prd.md)
- 页面：https://gaatuinc.atlassian.net/wiki/spaces/~712020fdba57015d1d41a3878932925289288f/pages/3747348498/PRD+Approval+Workflow

## 注意事项

- 上传前确认 Markdown 中的一级标题是否符合目标 Confluence 页面标题
- 若需要覆盖已有页面但标题不同，请显式传入页面标题参数
- Mermaid 会经过脚本清洗后再上传，以兼容旧版 Confluence 渲染
