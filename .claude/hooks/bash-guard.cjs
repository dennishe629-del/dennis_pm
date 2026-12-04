// 命令执行前的钩子（Claude Code 的 PreToolUse(Bash)，Cursor 的 beforeShellExecution）。
//
// 它拦的是"常见写法"，不是完整保障：命令文本可以有无数种变形，这里只能识别看得懂的那些。
// 没命中时不输出任何东西，命令照常走原有的权限确认流程。
// 数据库不被改的最终保障是数据库账号本身只读，不是这个钩子。
//
//   1. 数据库
//      - 直接运行数据库命令行客户端（不论带不带路径、引号、环境变量前缀）      → 拒绝
//      - 内联代码（node -e / python -c / php -r / powershell -Command / heredoc）里连库 → 拒绝
//      - 运行含数据库连接代码的脚本文件，且它不是认可的只读入口               → 每次问用户
//   2. 公司仓库（Bitbucket GaatuTeamUSA）里的 git 写操作                        → 每次问用户
//
// 自测：node d:/code/.claude/hooks/bash-guard.test.cjs

const fs = require('fs');
const { norm, resolveFrom, baseName, splitSegments, tokenize, stripPrefix, substitutions } = require('./shell-parse.cjs');

// 认可的只读入口：只有这几个文件可以含数据库连接代码而不被询问
const APPROVED_DB_ENTRY = new Set(['pod_run', 'pod_tsv', 'stg_tsv', 'uat_tsv', 'rs_run', 'ro_db'].map(n => `d:/code/.dbprobe/${n}.js`));

const DB_SRC = /mysql2|pymysql|psycopg|mysql\.connector|mysqldb|mysqlclient|aiomysql|asyncpg|sqlalchemy|pyodbc|redshift_connector|require\(\s*['"]pg['"]\s*\)|from\s+['"]pg['"]|\bmysqli\b|\bnew\s+pdo\b|mysqlconnection|npgsql|sqlconnection|\bcreateconnection\b|\bcreatepool\b|mcp_config\.json/i;
const DB_CLIENTS = new Set(['mysql', 'mysqlsh', 'mysqldump', 'mysqlimport', 'mysqladmin', 'mycli', 'psql', 'pg_dump', 'pg_restore', 'pgcli', 'sqlcmd', 'usql']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);
const INTERP = new Set(['node', 'nodejs', 'deno', 'bun', 'python', 'python3', 'py', 'php', 'ruby', 'perl']);
const INLINE_FLAGS = new Set(['-e', '-p', '--eval', '--print', '-c', '-r', '-']);
const SCRIPT_EXT = /\.(c?js|mjs|ts|py|php|rb|pl)$/i;
const COMPANY = /(^|\/)(app\.gaatu\.com|lab\.shipsage\.com|print\.shipsage\.com|wms\.shipsage\.com)(\/|$)/i;
const GIT_WRITE = new Set(['commit', 'push', 'pull', 'merge', 'rebase', 'reset', 'cherry-pick', 'revert', 'add', 'rm', 'mv', 'am', 'apply', 'restore', 'clean', 'checkout', 'switch', 'fetch']);

const MSG = {
  inline: '数据库只读红线：不允许在内联代码里直连数据库。取数请用 node d:/code/.dbprobe/pod_run.js（或 stg_tsv / uat_tsv / rs_run）；要在脚本里连续查多条，用 require("d:/code/.dbprobe/ro_db")。',
  cli: '数据库只读红线：不允许直接用数据库命令行客户端连库。取数请用 d:/code/.dbprobe/ 下带守卫的执行器。',
  script: f => `数据库只读提醒：${f} 含数据库连接代码，且不是认可的只读入口（.dbprobe 下的五个执行器和 ro_db.js）。确认它只读再放行。`,
  company: r => `这是公司仓库 ${r}（Bitbucket）。确认三点再放行：① 不含本地文档、导入文件、取数脚本；② 提交作者是 Dennis.he；③ 非紧急改动走当周发布分支，不动已在流程中的分支和 PR。`,
  opaque: '这条命令用了编码后的 PowerShell 内容，钩子看不到它实际做什么。确认它不连数据库、不动公司仓库再放行。',
};

const RANK = { ask: 1, deny: 2 };
const worse = (a, b) => (!a ? b : !b ? a : RANK[b[0]] > RANK[a[0]] ? b : a);

// git 子命令是否会改动仓库
function gitWriteVerb(args) {
  const verb = args[0], rest = args.slice(1);
  if (!verb) return false;
  if (GIT_WRITE.has(verb)) return true;
  if (verb === 'branch') return rest.some(a => /^(-[dDmMcCf]|--delete|--move|--copy|--force|--set-upstream-to.*|-u)$/.test(a)) || rest.some(a => !a.startsWith('-'));
  if (verb === 'tag') return rest.some(a => a === '-d' || a === '--delete' || !a.startsWith('-'));
  if (verb === 'stash') return !['list', 'show'].includes(rest[0]);
  if (verb === 'worktree') return ['add', 'remove', 'move', 'prune'].includes(rest[0]);
  if (verb === 'remote') return ['add', 'remove', 'rm', 'rename', 'set-url'].includes(rest[0]);
  if (verb === 'config') return rest.some(a => !a.startsWith('-')) && rest.filter(a => !a.startsWith('-')).length > 1;
  return false;
}

function decide(cmd, cwd, depth = 0) {
  if (depth > 3) return null;
  let result = null;
  let dir = resolveFrom('.', cwd || '.');
  let inlineSeen = false;

  for (const sub of substitutions(cmd)) result = worse(result, decide(sub, dir, depth + 1));

  for (const seg of splitSegments(cmd)) {
    const t = stripPrefix(tokenize(seg));
    if (!t.length) continue;
    const b = baseName(t[0]);

    if (b === 'cd' || b === 'pushd') { if (t[1]) dir = resolveFrom(dir, t[1]); continue; }

    if (DB_CLIENTS.has(b)) { result = worse(result, ['deny', MSG.cli]); continue; }

    if (SHELLS.has(b)) {
      const i = t.findIndex(a => /^-[a-z]*c$/.test(a));
      if (i > 0 && t[i + 1]) result = worse(result, decide(t[i + 1], dir, depth + 1));
      if (seg.includes('<<')) inlineSeen = true;
      continue;
    }
    if (b === 'cmd') {
      const i = t.findIndex(a => /^\/[ck]$/i.test(a));
      if (i > 0) result = worse(result, decide(t.slice(i + 1).join(' '), dir, depth + 1));
      continue;
    }
    if (b === 'powershell' || b === 'pwsh') {
      if (t.some(a => /^-e(nc(odedcommand)?)?$/i.test(a))) { result = worse(result, ['ask', MSG.opaque]); continue; }
      const i = t.findIndex(a => /^-c(ommand)?$/i.test(a));
      const inner = i > 0 ? t.slice(i + 1).join(' ') : t.slice(1).join(' ');
      if (DB_SRC.test(inner)) result = worse(result, ['deny', MSG.inline]);
      result = worse(result, decide(inner, dir, depth + 1));
      continue;
    }

    if (INTERP.has(b) || /^python\d/.test(b)) {
      const args = t.slice(1);
      // 参数粘连也算内联：--eval=...、--print=...、-Ic / -pe 这类以 c/e/p/r 结尾的短参数组合
      const inline = args.some(a => INLINE_FLAGS.has(a) || /^--(eval|print)=/i.test(a) || /^-[a-zA-Z]{2,}$/.test(a) && /[cepr]$/.test(a)) || seg.includes('<<');
      if (inline) { inlineSeen = true; continue; }
      const script = args.find(a => !a.startsWith('-') && SCRIPT_EXT.test(a));
      if (script) {
        const file = resolveFrom(dir, script);
        try {
          if (fs.statSync(file).size < 2e6 && DB_SRC.test(fs.readFileSync(file, 'utf8')) && !APPROVED_DB_ENTRY.has(norm(file))) {
            result = worse(result, ['ask', MSG.script(norm(file).split('/').pop())]);
          }
        } catch (e) { /* 文件不存在或读不了：交给原有流程 */ }
      }
      continue;
    }

    if (b === 'git') {
      let i = 1, target = dir, extra = '';
      for (; i < t.length; i++) {
        if (t[i] === '-C' && t[i + 1]) { target = resolveFrom(target, t[++i]); continue; }
        if (t[i] === '-c' && t[i + 1]) { i++; continue; }
        const m = t[i].match(/^--(git-dir|work-tree)(?:=(.*))?$/);
        if (m) { extra += ' ' + norm(resolveFrom(dir, m[2] !== undefined ? m[2] : t[++i] || '')); continue; }
        if (t[i].startsWith('-')) continue;
        break;
      }
      if (gitWriteVerb(t.slice(i))) {
        const hit = (norm(target) + extra).match(COMPANY);
        if (hit) result = worse(result, ['ask', MSG.company(hit[2])]);
      }
      continue;
    }
  }

  // 内联代码：整条命令（含 heredoc 正文）里出现数据库连接相关内容就拒绝
  if (inlineSeen && DB_SRC.test(cmd)) result = worse(result, ['deny', MSG.inline]);
  return result;
}

module.exports = { decide };

if (require.main === module) {
  let raw = '';
  process.stdin.on('data', d => (raw += d)).on('end', () => {
    let inp;
    try { inp = JSON.parse(raw); } catch (e) { process.exit(0); }
    if (!inp) process.exit(0);
    // 两种调用方：Claude Code（PreToolUse，tool_name=Bash）和 Cursor（beforeShellExecution，命令在顶层）
    const isCursor = 'cursor_version' in inp || inp.hook_event_name === 'beforeShellExecution';
    let ti = inp.tool_input || {};
    if (typeof ti === 'string') { try { ti = JSON.parse(ti); } catch (e) { ti = {}; } }
    if (inp.tool_name && !/^(Bash|Shell)$/.test(inp.tool_name)) process.exit(0);
    const cmd = String(ti.command || (inp.tool_name ? '' : inp.command) || '');
    if (!cmd) process.exit(0);
    const cwd = String(inp.cwd || ti.cwd || ti.working_directory || (inp.workspace_roots || [])[0] || '');
    let r = null;
    try { r = decide(cmd, cwd); } catch (e) { process.exit(0); }
    if (r) {
      console.log(JSON.stringify(isCursor
        ? { permission: r[0], user_message: r[1], agent_message: r[1] }
        : { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: r[0], permissionDecisionReason: r[1] } }));
    }
    process.exit(0);
  });
}
