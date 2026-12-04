# agy-run：Claude 派活给反重力

Claude 用这个脚本把活交给反重力命令行（`~/.gemini/bin/agy.exe`）。这样消耗的是用户 Google AI Pro 账号里的 Gemini / Claude 额度，用来节省公司的 Claude 额度。什么时候派、怎么验收，见技能 `.claude/skills/agy-delegate/SKILL.md`。

## 用法

```bash
# 派活
node d:/code/Dennis_PM/tools/agy/agy-run.cjs --task <任务卡.md> --scope "<路径;路径>" --kind dev|review|quick|hard
#   --model <模型>        不按 kind 选，直接指定（可选模型见 agy models）
#   --timeout <秒>        默认 540
#   --continue <会话ID>   在上一次的会话里接着改
#   --no-backup           不备份（范围很大时用）

# 看额度
node d:/code/Dennis_PM/tools/agy/agy-run.cjs --usage

# 撤回某次派活：恢复被改的文件、删掉它新建的文件
node d:/code/Dennis_PM/tools/agy/agy-run.cjs --restore tmp/agy/runs/<运行目录>
```

## 它做了什么

1. **查额度、选模型**：
   - `dev` 和 `review` 用 Gemini 4 Neon High，`quick` 用 Hydrogen Medium，`hard` 用 Carbon High。
   - Gemini 剩余额度低于 10% 时，改用反重力里的 Claude Sonnet 5.5。
   - 两个额度池都不足时，返回 `NO_QUOTA`。
2. **检查可改范围**：
   - 必须是 d:/code 下的具体目录或文件。
   - 不允许的位置：
     - 范围过大的目录：整个 Dennis_PM、整个 tmp；
     - 守卫和规则相关：`.claude`、`.agents`、`.cursor`、`.dbprobe`、`.github`、`Dennis_PM/.agent`、AGENTS.md、CLAUDE.md；
     - 任意层级的 `.git`、凭据文件；
     - 上面这些位置的上级目录。
   - 拒绝这类怪写法：`\\?\` 前缀、驱动器相对路径（如 `D:foo`）、以点或空格结尾。
   - 带 `..` 的路径解析后跑出 d:/code 的，也拒绝。
   - 按字面路径和解析符号链接后的真实路径各检查一次。
3. **准备运行目录**，路径是 `tmp/agy/runs/<时间>-<kind>-<随机4位>/`：
   - 在任务卡前面加上统一的派活规则，生成 `task.md`；
   - 把范围内的现有文件备份到 `backup/`，总量超过 30MB 时不备份，撤回只能靠 git；
   - 备份时不跟随符号链接（可改范围本身是链接时除外），不备份凭据文件。
4. **运行反重力**：
   - 参数为 `agy -p … --mode accept-edits --output-format stream-json`；
   - 设置环境变量 `AGY_WRITE_SCOPE` 为"可改范围 + 运行目录下的 `out/`"；
   - 反重力只能写 `out/`，碰不到备份和记录。
5. **汇总结果**：
   - 从逐步输出里统计改了哪些文件、哪些动作被拦下；
   - 生成 `result.json`；
   - 往 `tmp/agy/log.jsonl` 追加一行记录。

## 安全边界

| 情况 | 结果 | 依据 |
|---|---|---|
| 改可改范围外的文件 | 被守卫拒绝 | 2026-12-04 实测 |
| 执行任何命令 | 后台模式自动拒绝 | 实测 |
| 读凭据（`.env`、`mcp_config.json`） | 被守卫拒绝 | 实测 |
| 白名单以外的工具（工作流、子代理、MCP 等） | 被守卫拒绝 | 自测 |
| 经符号链接或目录联接写到范围外 | 被守卫拒绝 | 自测（真实目录联接） |
| 守卫自己出错 | 派活模式下按拒绝处理 | 自测 |
| 在反重力 App 里手动使用 | 范围规则不生效；只读守卫照常生效 | 只有设了 `AGY_WRITE_SCOPE` 才算派活 |

守卫的自测命令是 `node d:/code/.claude/hooks/antigravity-guard.test.cjs`，共 132 条用例。

不要给 agy 加 `--dangerously-skip-permissions`。

## 已知限制

- **反重力只能读任务卡里写明的文件**：
  - 它在后台只有读文件、写文件、改文件、执行命令四个工具；
  - 列目录、搜索都要靠执行命令，而后台模式会自动拒绝命令；
  - 所以任务卡里要写明要读的文件路径。
- **守卫里已经备好列文件名命令的白名单**：
  - 只有 Get-ChildItem、ls、dir、tree、git ls-files、git status 六个，只允许单条命令，不能带管道、重定向、变量；
  - 搜索内容的命令一个都不放，原因是 app.gaatu.com 有 18 个 `.env` 文件被 git 跟踪，其中包括生产环境配置，git grep / show / diff、Select-String、findstr 都能读出凭据；搜索内容由 Claude 用自己的 Grep 来做；
  - 要让它生效，启动 agy 时需要加 `--settings '{"permissions":{"allow":["command(*)"]}}'`，把命令交给守卫判断；
  - 这样做之后，命令能不能执行就只由守卫决定。用户 2026-12-04 决定先不开。
- **多轮返工后撤回**：用 `--continue` 返工过的任务要撤回时，从最新一轮开始，往回逐次 `--restore`。

## 注意

- 反重力 App 必须登录着，命令行和 App 共用登录状态。网络不通时，运行结果里 `status` 会是 `FAILED`，原因看 `stderr`。
- 截至 2026-12-04，可用模型为 Gemini 4 Neon / Carbon / Hydrogen 各档，以及 Claude Opus 5.5 / Sonnet 5.5。列表里没有 GPT。
