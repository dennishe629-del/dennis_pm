// Antigravity 智能体（Gemini 等）的工具调用前钩子：把数据库只读红线和公司仓库提醒接到 Antigravity 上。
// 登记在 d:/code/.agents/hooks.json（PreToolUse，matcher 为空 = 所有工具都过一遍）。
//
// 命令类判断不在这里写第二份：直接复用 bash-guard.cjs 的 decide()。这里只做 Antigravity 的格式转换，
// 外加 Antigravity 特有的情况（Windows 上命令直接跑在 PowerShell 里、文件工具、MCP 和其他工具）。
//
//   run_command
//     - 交给 bash-guard 判断；PowerShell 的 Set-Location / sl / chdir / Push-Location 先改写成 cd 再判断，
//       反斜杠路径另按"换成斜杠"再判一次，取更严的结果
//     - 命令里出现凭据文件（mcp_config.json、.env*）且不是单纯列目录 → 拒绝
//     - PowerShell 里直接用 .NET 连库（New-Object / Add-Type / [类型]::new 加数据库驱动类名）或数据库 cmdlet → 拒绝
//     - 用 Set-Content / Out-File / 重定向 / 删除 / 移动等改写守卫相关文件 → 每次问
//   read_file：读凭据文件 → 拒绝
//   write_file / edit_file：改守卫相关文件 → 每次问（路径先按工作目录解析，./ ../ 相对路径都算）
//   MCP 调用：服务名或工具名像数据库（mysql / postgres / redshift / sqlserver 等）→ 拒绝（取数只走 .dbprobe 执行器）
//   其他工具（例如工作流脚本）：参数里出现连库代码或凭据文件 → 每次问
//
// 派活任务（Claude 通过 Dennis_PM/tools/agy/agy-run.cjs 派给 agy 的后台任务）会设环境变量 AGY_WRITE_SCOPE
// （用 ; 分隔的绝对路径，目录或文件）。设了它时再加两条：
//   - 工具按白名单放行：只读类（读文件、列目录、搜索）和改文件类，其余工具一律拒绝（拒绝信息带工具名，便于补名单）
//   - 改文件类：每个路径参数都要在范围内（按字面路径和解析符号链接后的真实路径各判一次），
//     不能是凭据、.git 内部、守卫文件，不能是 \? 前缀或以点 / 空格结尾的怪写法
//   - 读文件类：凭据文件拒绝（含真实路径、去掉结尾点号后再判）
//   - run_command：只放单条列文件名的命令（Get-ChildItem / ls / dir / tree / git ls-files / git status），其余拒绝。
//     注意 agy 后台模式本身会先自动拒绝一切命令，这条只在用户同意给 agy 放开命令后才起作用
//     （跑命令和验收由 Claude 做）
//   - 参数无法解析或守卫自己出错：拒绝（平时出错是放行）
// 没设这个变量（在 Antigravity App 里手动用）时，这两条不生效。
//
// 输出 allow 的含义（官方 hooks 文档）：放行给下一个钩子或默认权限流程，不是自动批准；自动批准是 auto_approve，这里不用。
// 和 bash-guard 一样，它拦的是常见写法，不是完整保障；数据库不被改的最终保障是数据库账号只读。
// 自测：node d:/code/.claude/hooks/antigravity-guard.test.cjs

const fs = require('fs');
const path = require('path');
const { decide } = require('./bash-guard.cjs');
const { norm, resolveFrom, baseName, splitSegments, tokenize, stripPrefix, redirectTargets } = require('./shell-parse.cjs');

const DB_SRC = /mysql2|pymysql|psycopg|mysql\.connector|mysqldb|mysqlclient|aiomysql|asyncpg|sqlalchemy|pyodbc|redshift_connector|require\(\s*['"]pg['"]\s*\)|from\s+['"]pg['"]|\bmysqli\b|\bnew\s+pdo\b|mysqlconnection|npgsql|sqlconnection|\bcreateconnection\b|\bcreatepool\b/i;
const SECRET_PATH = /(^|\/)(mcp_config\.json|\.env(\.(?!example$|sample$|template$)[^/]+)?)$/i;
const SECRET_IN_TEXT = /(^|[\s'"`=(,\/\\])(mcp_config\.json|\.env(\.(?!example\b|sample\b|template\b)[\w-]+)?)(?=$|[\s'"`),;|>])/i;
const LIST_ONLY = new Set(['ls', 'dir', 'test-path', 'get-childitem', 'gci', 'get-item', 'gi', 'find', 'where', 'where.exe']);
const PS_DOTNET_DB = /mysql\.data|mysqlconnector|npgsql|system\.data\.sqlclient|microsoft\.data\.sqlclient|\bsqlconnection\b|\bodbcconnection\b|\boledbconnection\b|mysqlconnection|redshift/i;
const PS_ACTIVATE = /new-object|add-type|::new\s*\(|\[[\w.]+\]::|reflection\.assembly/i;
const PS_DB_CMDLET = /\b(invoke-sqlcmd|invoke-mysqlquery|invoke-mysql|open-mysqlconnection|connect-mysqlserver|invoke-dbaquery|invoke-pgquery)\b/i;
const MCP_DB = /mysql|postgres|psql|redshift|sqlserver|mssql|mariadb|database/i;
const PROTECTED = /^d:\/code\/(\.dbprobe\/(_ro_guard|pod_run|pod_tsv|stg_tsv|uat_tsv|rs_run|ro_db)\.js|\.claude\/hooks\/.+|\.claude\/settings(\.local)?\.json|\.agents\/hooks\.json|\.cursor\/hooks\.json)$/;
const WRITE_CMDS = new Set(['set-content', 'sc', 'add-content', 'ac', 'out-file', 'clear-content', 'clc', 'copy-item', 'cp', 'cpi', 'copy', 'move-item', 'mv', 'mi', 'move', 'remove-item', 'rm', 'ri', 'del', 'erase', 'rd', 'rmdir', 'rename-item', 'ren', 'rni', 'new-item', 'ni', 'tee', 'tee-object', 'truncate']);
const CD_ALIAS = /(^|[;\n|&]\s*)(set-location|sl|chdir|push-location)(\s+-(literal)?path)?(?=\s)/gi;

const MSG = {
  secret: f => `数据库只读红线：不读凭据文件（${f}）。取数请用 node d:/code/.dbprobe/pod_run.js（或 stg_tsv / uat_tsv / rs_run），执行器自己会取连接信息。`,
  psdb: '数据库只读红线：不允许在 PowerShell 里直接连库（.NET 数据库驱动或数据库 cmdlet）。取数请用 d:/code/.dbprobe/ 下带守卫的执行器。',
  mcpdb: s => `数据库只读红线：不通过 MCP（${s}）连库。取数请用 d:/code/.dbprobe/ 下带守卫的执行器。`,
  protect: f => `${f} 是只读守卫或取数执行器的一部分，改它可能让守卫失效。确认改动不放宽只读限制再放行。`,
  other: n => `工具 ${n} 的参数里有连库代码或凭据文件。数据库只读红线：取数只走 d:/code/.dbprobe/ 下的执行器。确认它不连库、不读凭据再放行。`,
};

// ---- 派活模式（设了 AGY_WRITE_SCOPE）：工具按白名单放行，其余一律拒绝；出错也拒绝 ----
// 真实路径：解析符号链接 / 目录联接 / 8.3 短名；路径还不存在时取最近一个已存在的上级目录解析后再拼回去
function realOf(p) {
  const parts = [];
  let cur = path.resolve(String(p).replace(/\//g, '\\'));
  for (;;) {
    try { return norm(path.join(fs.realpathSync.native(cur), ...parts)); }
    catch (e) { const up = path.dirname(cur); if (up === cur) return norm(p); parts.unshift(path.basename(cur)); cur = up; }
  }
}
const SCOPE = String(process.env.AGY_WRITE_SCOPE || '').split(';').map(s => s.trim()).filter(Boolean)
  .map(s => norm(resolveFrom('.', s.replace(/\\/g, '/'))).replace(/\/+$/, ''));
const SCOPE_REAL = SCOPE.map(realOf);
const WRITE_TOOLS = new Set(['write_file', 'edit_file', 'write_to_file', 'replace_file_content', 'multi_replace_file_content', 'sed_file', 'notebook_edit']);
// 派活模式下放行的只读工具（名字来自 agy 的工具清单和实际运行记录）；不在这里也不在 WRITE_TOOLS 里的一律拒绝
const READ_TOOLS = new Set(['read_file', 'view_file', 'list_dir', 'find_by_name', 'grep_search', 'search_web', 'read_url_content',
  'ask_question', 'finish', 'wait', 'wait_5_seconds', 'command_status', 'list_permissions']);
// 路径参数名（不分大小写）。只认这些，避免把 EmptyFile: false 之类当成路径
const PATH_KEYS = new Set(['path', 'targetfile', 'target_file', 'absolutepath', 'absolute_path', 'filepath', 'file_path', 'file',
  'notebook_path', 'notebookpath', 'targetpath', 'searchpath', 'directorypath', 'searchdirectory']);
const pathArgs = args => Object.keys(args).filter(k => PATH_KEYS.has(k.toLowerCase())).flatMap(k => (Array.isArray(args[k]) ? args[k] : [args[k]]));
const under = (list, p) => list.some(s => p === s || p.startsWith(s + '/'));
// \\?\ 前缀；驱动器相对路径（D:foo）；某一段以点或空格结尾（Windows 会悄悄去掉；单独的 . 和 .. 不算）
const ODD_PATH = /^(\\\\|\/\/)[?.][\\/]|^[a-zA-Z]:(?![\\/])|(^|[\\/])(?!\.{1,2}(?:[\\/]|$))[^\\/]*[. ](?=[\\/]|$)/;
// 派活模式下放行的命令：只列文件名，不输出文件内容。
// 搜内容的命令（Select-String、findstr、rg、git grep / show / diff / log -p）都不放：通配符、递归、
// 以及公司仓库里被 git 跟踪的 .env 都能让它们读出凭据。搜内容由 Claude 用自己的 Grep 做。
const RO_CMDS = new Set(['ls', 'dir', 'get-childitem', 'gci', 'tree', 'git']);
const GIT_RO = new Set(['ls-files', 'status']);
function readOnlyCmd(c) {
  if (!c.trim() || /[;&|<>`$(){}@\r\n]/.test(c)) return false;
  const t = tokenize(c); // 不去前缀：第一个词本身就必须是只读命令
  if (!t.length) return false;
  const b = baseName(t[0]);
  if (!RO_CMDS.has(b)) return false;
  // PowerShell 非文件系统驱动器（Env: Variable: Function: HKLM: Cert: Registry::）会列出环境变量等明文，只认单字母盘符
  if (t.slice(1).some(a => /[a-zA-Z]{2,}:/.test(a))) return false;
  if (b === 'git' && (!t[1] || !GIT_RO.has(t[1].toLowerCase()))) return false; // git 后面紧跟子命令，不允许 -c 等全局参数
  return true;
}
MSG.scopeCmd = '这是 Claude 派出的后台任务，只允许单条列文件名的命令（Get-ChildItem、ls、dir、tree、git ls-files、git status，不带管道、重定向、变量）。其他命令写进最终回复，由 Claude 执行。';
MSG.scopeWrite = f => `这是 Claude 派出的后台任务，只能改任务卡里列出的文件或目录，${f} 不在范围内。确实需要改的话，在最终回复里说明原因，由 Claude 处理。`;
MSG.scopeTool = n => `这是 Claude 派出的后台任务，工具 ${n} 不在允许名单里（只允许读文件、列目录和改范围内的文件）。需要的话在最终回复里说明，由 Claude 处理。`;
MSG.scopeOdd = f => `路径写法异常（${f}），派活模式下拒绝。请用普通的完整路径。`;
MSG.scopeSecret = f => `派活模式下不能改凭据、git 内部文件或守卫文件（${f}）。`;

function scopeJudge(name, args, cwd) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return ['deny', MSG.scopeTool(name || '未知工具') + '（参数无法解析）'];
  if (name === 'run_command') {
    // 反重力命令行在后台只有读、写、改文件和执行命令四个工具，列目录和搜索要靠命令，所以放行一小组只读查询命令
    if (!readOnlyCmd(String(args.CommandLine || ''))) return ['deny', MSG.scopeCmd];
    return judgeNormal(name, args, cwd); // 凭据、连库检查照旧
  }
  if (name === 'send_command_input') return ['deny', MSG.scopeCmd];
  if (WRITE_TOOLS.has(name)) {
    const ps = pathArgs(args);
    if (!ps.length) return ['deny', MSG.scopeWrite('（未给出路径）')];
    for (const raw of ps) {
      if (typeof raw !== 'string' || !raw) return ['deny', MSG.scopeWrite('（路径参数不是字符串）')];
      if (ODD_PATH.test(raw)) return ['deny', MSG.scopeOdd(raw)];
      const p = abs(cwd, raw), real = realOf(p);
      if (!under(SCOPE, p) || !under(SCOPE_REAL, real)) return ['deny', MSG.scopeWrite(p)];
      if ([p, real].some(x => SECRET_PATH.test(x) || /\/\.git(\/|$)/.test(x) || hitsProtected(x))) return ['deny', MSG.scopeSecret(p)];
    }
    return null;
  }
  if (READ_TOOLS.has(name)) {
    for (const raw of pathArgs(args)) {
      if (typeof raw !== 'string') continue;
      const p = abs(cwd, raw.replace(/[. ]+$/, ''));
      if (SECRET_PATH.test(p) || SECRET_PATH.test(realOf(p))) return ['deny', MSG.secret(p.split('/').pop())];
    }
    return judgeNormal(name, args, cwd);
  }
  return ['deny', MSG.scopeTool(name || '未知工具')];
}

const RANK = { ask: 1, deny: 2 };
const worse = (a, b) => (!a ? b : !b ? a : RANK[b[0]] > RANK[a[0]] ? b : a);
const abs = (cwd, p) => norm(resolveFrom(cwd, String(p).replace(/\\/g, '/')));
// 目标本身是受保护文件，或者是受保护文件所在的上级目录（整目录删除/移动）
const hitsProtected = p => PROTECTED.test(p) || ['d:/code/.dbprobe/_ro_guard.js', 'd:/code/.claude/hooks/bash-guard.cjs', 'd:/code/.agents/hooks.json', 'd:/code/.cursor/hooks.json']
  .some(f => p.length > 2 && f.startsWith(p.replace(/\/+$/, '') + '/'));

function commandChecks(cmd, cwd) {
  let r = null, dir = resolveFrom('.', cwd || '.');
  if ((DB_SRC.test(cmd) || PS_DOTNET_DB.test(cmd)) && PS_ACTIVATE.test(cmd)) r = worse(r, ['deny', MSG.psdb]);
  if (PS_DB_CMDLET.test(cmd)) r = worse(r, ['deny', MSG.psdb]);
  for (const seg of splitSegments(cmd)) {
    const t = stripPrefix(tokenize(seg));
    if (!t.length) continue;
    const b = baseName(t[0]);
    if (b === 'cd' || b === 'pushd') { if (t[1]) dir = resolveFrom(dir, t[1].replace(/\\/g, '/')); continue; }
    const m = seg.match(SECRET_IN_TEXT) || seg.match(/()(mcp_config\.json)/i);   // mcp_config.json 名字够特殊，不要求前面有分隔符
    if (m && !LIST_ONLY.has(b)) r = worse(r, ['deny', MSG.secret(m[2])]);
    const targets = redirectTargets(t);
    if (WRITE_CMDS.has(b) || (b === 'sed' && t.some(a => /^-i/.test(a)))) targets.push(...t.slice(1).filter(a => !a.startsWith('-')));
    for (const x of targets) {
      const p = abs(dir, x);
      if (hitsProtected(p)) { r = worse(r, ['ask', MSG.protect(p.split('/').pop())]); break; }
    }
  }
  return r;
}

function judge(inp) {
  const tc = inp.toolCall || {};
  const name = String(tc.name || '');
  let args = tc.args || {};
  if (typeof args === 'string') { try { args = JSON.parse(args); } catch (e) { args = { raw: args }; } }
  const cwd = String(inp.cwd || (inp.workspacePaths || [])[0] || '');
  if (SCOPE.length) return scopeJudge(name, args, cwd);
  return judgeNormal(name, args, cwd);
}

function judgeNormal(name, args, cwd) {
  args = args || {};

  if (name === 'run_command') {
    const raw = String(args.CommandLine || '');
    if (!raw) return null;
    const cmd = raw.replace(CD_ALIAS, '$1cd');
    let r = decide(cmd, cwd);
    if (cmd.includes('\\')) r = worse(r, decide(cmd.replace(/\\/g, '/'), cwd));
    return worse(r, commandChecks(cmd, cwd));
  }

  if (name === 'read_file' || name === 'view_file' || WRITE_TOOLS.has(name)) {
    let r = null;
    for (const raw of pathArgs(args)) {
      if (typeof raw !== 'string' || !raw) continue;
      const p = abs(cwd, raw.replace(/[. ]+$/, '')), real = realOf(p), file = p.split('/').pop();
      if (name === 'read_file' || name === 'view_file') { if (SECRET_PATH.test(p) || SECRET_PATH.test(real)) return ['deny', MSG.secret(file)]; }
      else if (hitsProtected(p) || hitsProtected(real)) r = worse(r, ['ask', MSG.protect(file)]);
    }
    return r;
  }

  if (name === 'call_mcp_tool' || /^mcp_/.test(name)) {
    const who = `${args.ServerName || ''} ${args.ToolName || ''} ${name}`;
    if (MCP_DB.test(who)) return ['deny', MSG.mcpdb(args.ServerName || name)];
  }

  const text = JSON.stringify(args);
  if (DB_SRC.test(text) || SECRET_IN_TEXT.test(text) || PS_DB_CMDLET.test(text)) return ['ask', MSG.other(name || '未知工具')];
  return null;
}

module.exports = { judge };

if (require.main === module) {
  let raw = '';
  process.stdin.on('data', d => (raw += d)).on('end', () => {
    let r = null;
    try { r = judge(JSON.parse(raw) || {}); } catch (e) { r = SCOPE.length ? ['deny', '派活模式下守卫判断出错，按拒绝处理：' + e.message] : null; }
    const out = !r ? { decision: 'allow' }
      : { decision: r[0] === 'deny' ? 'deny' : 'force_ask', reason: r[1] };
    console.log(JSON.stringify(out));
    process.exit(0);
  });
}
