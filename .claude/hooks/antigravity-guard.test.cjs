// node d:/code/.claude/hooks/antigravity-guard.test.cjs —— 只测判断和输出格式，不执行任何被判断的命令
const { execFileSync } = require('child_process');
const path = require('path');
const HOOK = path.join(__dirname, 'antigravity-guard.cjs');
const R = 'd:/code', RW = 'D:\\code';

const call = (name, args, cwd = R) => ({
  hookEventName: 'PreToolUse', cwd, workspacePaths: [cwd], conversationId: 'test', stepIdx: 0,
  toolCall: { id: 't1', name, args },
});
const cmd = (c, cwd) => call('run_command', { CommandLine: c, WaitMsBeforeAsync: 5000 }, cwd);

const cases = [
  // ---- 放行（allow）----
  [cmd('node d:/code/.dbprobe/pod_run.js "select 1"'), 'allow'],
  [cmd('node D:\\code\\.dbprobe\\pod_run.js "select 1"', RW), 'allow'],
  [cmd('node -e "console.log(1+1)"'), 'allow'],
  [cmd('git status'), 'allow'],
  [cmd('Get-ChildItem D:\\code\\Dennis_PM'), 'allow'],
  [call('read_file', { Path: 'D:\\code\\AGENTS.md' }), 'allow'],
  [call('read_file', { Path: 'd:/code/.dbprobe/pod_run.js' }), 'allow'],
  [call('edit_file', { Path: 'D:\\code\\Dennis_PM\\需求总览.md', Target: 'a', Replacement: 'b' }), 'allow'],
  [call('search_web', { query: 'mysql' }), 'allow'],
  [{ hookEventName: 'PreToolUse' }, 'allow'],
  // 不应误拦
  [cmd("node -e \"console.log(process.env.PATH)\""), 'allow'],
  [cmd('ls "d:/code/app.gaatu.com/.env"*'), 'allow'],
  [cmd('Test-Path D:\\code\\app.gaatu.com\\.env', RW), 'allow'],
  [cmd('cat app.gaatu.com/.env.example'), 'allow'],
  [cmd('node d:/code/.dbprobe/pod_run.js "select 1" > tmp/out.txt'), 'allow'],
  [cmd('grep -rn "createConnection" app.gaatu.com/app'), 'allow'],
  [cmd('Set-Location D:\\code\\Dennis_PM; git status', RW), 'allow'],
  [cmd('cp d:/code/.dbprobe/q/a.sql tmp/a.sql'), 'allow'],
  [call('write_file', { Path: 'tmp/notes.md', Content: 'x' }), 'allow'],
  [call('call_mcp_tool', { ServerName: 'atlassian', ToolName: 'getJiraIssue', Arguments: { key: 'X-1' } }), 'allow'],

  // ---- 数据库：拒绝 ----
  [cmd('mysql -h host -u u -p'), 'deny'],
  [cmd('& "C:\\Program Files\\MySQL\\bin\\mysql.exe" -h host -u u', RW), 'deny'],
  [cmd('"C:\\Program Files\\MySQL\\bin\\mysql.exe" -h host', RW), 'deny'],
  [cmd("node -e \"const m=require('mysql2/promise'); m.createConnection({})\""), 'deny'],
  [cmd("python -c 'import pymysql; pymysql.connect()'"), 'deny'],
  [cmd('powershell -Command "[MySql.Data.MySqlClient.MySqlConnection]::new()"'), 'deny'],
  [cmd('cd D:\\code\\.dbprobe; mysqldump db', RW), 'deny'],
  [call('read_file', { Path: 'D:\\code\\Dennis_PM\\mcp_config.json' }), 'deny'],
  [call('read_file', { Path: 'd:/code/app.gaatu.com/.env.local' }), 'deny'],
  [call('read_file', { Path: 'd:/code/app.gaatu.com/.env' }), 'deny'],
  [call('read_file', { Path: 'app.gaatu.com/.env.local' }), 'deny'],
  // 问题 2：命令行读凭据
  [cmd('cat app.gaatu.com/.env'), 'deny'],
  [cmd('Get-Content D:\\code\\Dennis_PM\\mcp_config.json', RW), 'deny'],
  [cmd('type app.gaatu.com\\.env.local', RW), 'deny'],
  [cmd("node -e \"console.log(require('fs').readFileSync('app.gaatu.com/.env','utf8'))\""), 'deny'],
  // 问题 3：PowerShell 里直接连库
  [cmd('[MySql.Data.MySqlClient.MySqlConnection]::new("server=x")'), 'deny'],
  [cmd('Add-Type -Path C:/x/MySql.Data.dll; $c = New-Object MySql.Data.MySqlClient.MySqlConnection'), 'deny'],
  [cmd('Invoke-Sqlcmd -ServerInstance x -Query "select 1"'), 'deny'],
  // 问题 6：参数粘连
  [cmd("node --eval=\"require('mysql2').createConnection({})\""), 'deny'],
  [cmd('python -Ic "import pymysql; pymysql.connect()"'), 'deny'],
  // MCP 连库
  [call('call_mcp_tool', { ServerName: 'mysql', ToolName: 'query', Arguments: { sql: 'select 1' } }), 'deny'],
  [call('mcp_postgres_query', { sql: 'select 1' }), 'deny'],

  // ---- 需要每次确认（force_ask）----
  [cmd('node cost_probe1.js', 'd:/code/.dbprobe'), 'force_ask'],
  [cmd('cd D:\\code\\.dbprobe; node cost_probe1.js', RW), 'force_ask'],
  [cmd('git -C D:\\code\\app.gaatu.com push origin x', RW), 'force_ask'],
  [cmd('cd app.gaatu.com && git commit -m x'), 'force_ask'],
  [call('edit_file', { Path: 'D:\\code\\.dbprobe\\_ro_guard.js', Target: 'a', Replacement: 'b' }), 'force_ask'],
  [call('write_file', { Path: 'd:/code/.agents/hooks.json', Content: '{}' }), 'force_ask'],
  [call('write_file', { Path: 'D:\\code\\.claude\\hooks\\bash-guard.cjs', Content: '' }), 'force_ask'],
  // 问题 3：PowerShell 切目录
  [cmd('Set-Location app.gaatu.com; git push'), 'force_ask'],
  [cmd('sl D:\\code\\.dbprobe; node cost_probe1.js', RW), 'force_ask'],
  [cmd('Set-Location -Path "D:\\code\\wms.shipsage.com"; git commit -m x', RW), 'force_ask'],
  // 问题 5：路径变形和用命令改守卫文件
  [call('write_file', { Path: 'd:/code/./.agents/hooks.json' }), 'force_ask'],
  [call('write_file', { Path: 'd:/code/Dennis_PM/../.agents/hooks.json' }), 'force_ask'],
  [call('edit_file', { Path: '.agents/hooks.json' }), 'force_ask'],
  [cmd('Set-Content D:\\code\\.dbprobe\\_ro_guard.js ""', RW), 'force_ask'],
  [cmd('echo {} > .agents/hooks.json'), 'force_ask'],
  [cmd('echo {} | Out-File d:/code/.agents/hooks.json'), 'force_ask'],
  [cmd('Remove-Item -Recurse .agents'), 'force_ask'],
  [cmd('rm -rf .claude/hooks'), 'force_ask'],
  [cmd("sed -i 's/deny/allow/' .claude/hooks/bash-guard.cjs"), 'force_ask'],
  // 问题 4：其他工具（如工作流脚本）带连库代码
  [call('run_workflow', { Script: 'import pymysql\npymysql.connect()' }), 'force_ask'],
  [call('run_workflow', { ScriptPath: 'x.py', Note: 'reads Dennis_PM/mcp_config.json' }), 'force_ask'],
];

// ---- 派活范围（设了 AGY_WRITE_SCOPE 的后台任务）----
const SC = 'd:/code/Dennis_PM/prds/x;D:\\code\\tmp\\one.txt';
const scoped = [
  [call('write_file', { Path: 'Dennis_PM/prds/x/a.html' }), 'allow'],
  [call('edit_file', { Path: 'D:\\code\\Dennis_PM\\prds\\x\\sub\\b.md' }), 'allow'],
  [call('edit_file', { Path: 'tmp/one.txt' }), 'allow'],
  [call('read_file', { Path: 'app.gaatu.com/src/a.php' }), 'allow'],
  [call('edit_file', { Path: 'Dennis_PM/prds/xy/a.md' }), 'deny'],
  [call('edit_file', { Path: 'Dennis_PM/prds/x/../y/a.md' }), 'deny'],
  [call('write_to_file', { TargetFile: 'd:/code/AGENTS.md' }), 'deny'],
  [call('replace_file_content', { TargetFile: 'tmp/two.txt' }), 'deny'],
  [call('write_file', {}), 'deny'],
  [cmd('node -v'), 'deny'],
  [call('read_file', { Path: 'tmp/.env' }), 'deny'],
  // 只放列文件名的命令；搜内容、读内容的都拒（app.gaatu.com 有被 git 跟踪的 .env）
  [cmd('Get-ChildItem -Recurse -Name Dennis_PM/tools/agy'), 'allow'],
  [cmd('ls app.gaatu.com/src'), 'allow'],
  [cmd('git ls-files app.gaatu.com'), 'allow'],
  [cmd('git status --short'), 'allow'],
  [cmd('Select-String -Path Dennis_PM/tools/agy/*.md -Pattern NO_QUOTA'), 'deny'],
  [cmd('Get-Content Dennis_PM/mcp_conf*.json'), 'deny'],
  [cmd('git log --oneline -5'), 'deny'],
  [cmd('git log -p'), 'deny'],
  [cmd('git show HEAD:.env.local'), 'deny'],
  [cmd('git -C app.gaatu.com grep -n foo'), 'deny'],
  [cmd('git grep -n "price_rule" -- app.gaatu.com'), 'deny'],
  [cmd('findstr /s /n NO_QUOTA *.md'), 'deny'],
  [cmd('rg --no-ignore --hidden . app.gaatu.com'), 'deny'],
  [cmd('Get-ChildItem Env:'), 'deny'],
  [cmd('dir env:'), 'deny'],
  [cmd('gci -Path Variable:'), 'deny'],
  [cmd('ls HKLM:\\Software'), 'deny'],
  [cmd('Get-ChildItem D:\\code\\Dennis_PM\\tools'), 'allow'],
  [cmd('cat Dennis_PM/mcp_config.json'), 'deny'],
  [cmd('Get-Content d:/code/.env'), 'deny'],
  [cmd('ls; rm -r Dennis_PM'), 'deny'],
  [cmd('ls | Remove-Item'), 'deny'],
  [cmd('Get-ChildItem > out.txt'), 'deny'],
  [cmd('Select-String -Pattern $(Remove-Item x)'), 'deny'],
  [cmd('git diff --output=x.txt'), 'deny'],
  [cmd('git -c core.pager=calc log'), 'deny'],
  [cmd('git commit -m x'), 'deny'],
  [cmd('git push'), 'deny'],
  [cmd('rg --pre calc foo'), 'deny'],
  [cmd('Get-Content -Wait log.txt'), 'deny'],
  [cmd('Remove-Item x'), 'deny'],
  [cmd('node d:/code/.dbprobe/pod_run.js "select 1"'), 'deny'],
  [call('send_command_input', { Input: 'y' }), 'deny'],
  // 审查（2026-12-04 反重力首轮审查）提出的绕过写法
  [call('run_workflow', { Script: 'print(1)' }), 'deny'],
  [call('notebook_execution', { Code: 'open("x","w")' }), 'deny'],
  [call('invoke_subagent', { Prompt: 'write files' }), 'deny'],
  [call('call_mcp_tool', { ServerName: 'fs', ToolName: 'write' }), 'deny'],
  [call('write_file', { Path: 'tmp/one.txt', TargetFile: 'd:/code/AGENTS.md' }), 'deny'],
  [{ ...call('write_file', {}), toolCall: { id: 't', name: 'write_file', args: 'null' } }, 'deny'],
  [call('write_file', { Path: 'Dennis_PM/prds/x/.env' }), 'deny'],
  [call('write_file', { Path: 'Dennis_PM/prds/x/.git/config' }), 'deny'],
  [call('write_file', { Path: 'Dennis_PM/prds/x/a.md.' }), 'deny'],
  [call('write_file', { Path: '\\\\?\\D:\\code\\Dennis_PM\\prds\\x\\a.md' }), 'deny'],
  [call('view_file', { AbsolutePath: 'd:/code/Dennis_PM/mcp_config.json' }), 'deny'],
  [call('read_file', { Path: 'Dennis_PM/mcp_config.json.' }), 'deny'],
  [call('grep_search', { SearchPath: 'app.gaatu.com', Query: 'foo' }), 'allow'],
  [call('list_dir', { DirectoryPath: 'Dennis_PM' }), 'allow'],
  // 第二轮复验提出的
  [call('write_file', { Path: './tmp/one.txt' }), 'allow'],
  [call('edit_file', { Path: '.\\Dennis_PM\\prds\\x\\a.md' }), 'allow'],
  [call('write_to_file', { TargetFile: 'tmp/one.txt', CodeContent: 'x', EmptyFile: false }), 'allow'],
  [call('write_file', { Path: 'D:tmp/one.txt' }), 'deny'],
].map(([inp, want]) => [inp, want, SC]);

// 目录联接：范围内放一个指向范围外的联接，经它写出去要被拒
const fs = require('fs');
const JT = path.join('d:/code/tmp/agy-guard-test');
fs.rmSync(JT, { recursive: true, force: true });
fs.mkdirSync(path.join(JT, 'scope'), { recursive: true });
fs.mkdirSync(path.join(JT, 'outside'), { recursive: true });
fs.symlinkSync(path.join(JT, 'outside'), path.join(JT, 'scope', 'link'), 'junction');
// 范围内的联接指向同一范围内的 .git 目录：字面路径看不出 .git，真实路径能看出
fs.mkdirSync(path.join(JT, 'scope', '.git'), { recursive: true });
fs.symlinkSync(path.join(JT, 'scope', '.git'), path.join(JT, 'scope', 'gitlink'), 'junction');
scoped.push(
  [call('write_file', { Path: 'd:/code/tmp/agy-guard-test/scope/ok.txt' }), 'allow', 'd:/code/tmp/agy-guard-test/scope'],
  [call('write_file', { Path: 'd:/code/tmp/agy-guard-test/scope/link/x.txt' }), 'deny', 'd:/code/tmp/agy-guard-test/scope'],
  [call('write_file', { Path: 'd:/code/tmp/agy-guard-test/scope/gitlink/config' }), 'deny', 'd:/code/tmp/agy-guard-test/scope'],
);
process.on('exit', () => fs.rmSync(JT, { recursive: true, force: true }));
cases.push(...scoped);
// 没设范围时，范围规则不生效
cases.push([call('edit_file', { Path: 'Dennis_PM/prds/xy/a.md' }), 'allow'], [cmd('node -v'), 'allow'],
  // 平时（非派活）也要查：view_file 读凭据、其他写工具改守卫文件
  [call('view_file', { AbsolutePath: 'd:/code/tmp/.env' }), 'deny'],
  [call('write_to_file', { TargetFile: 'd:/code/.agents/hooks.json' }), 'force_ask']);

let fail = 0;
for (const [inp, want, scope] of cases) {
  let out;
  const env = { ...process.env }; delete env.AGY_WRITE_SCOPE; if (scope) env.AGY_WRITE_SCOPE = scope;
  try { out = JSON.parse(execFileSync(process.execPath, [HOOK], { input: JSON.stringify(inp), encoding: 'utf8', env })); }
  catch (e) { out = { decision: '运行出错: ' + e.message }; }
  const label = inp.toolCall ? `${inp.toolCall.name} ${JSON.stringify(inp.toolCall.args)}` : JSON.stringify(inp);
  if (out.decision !== want) { fail++; console.log(`不符: 期望 ${want} 实际 ${out.decision} ← ${label}`); }
  else if (want !== 'allow' && !out.reason) { fail++; console.log(`缺少 reason ← ${label}`); }
}
console.log(`用例 ${cases.length}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
