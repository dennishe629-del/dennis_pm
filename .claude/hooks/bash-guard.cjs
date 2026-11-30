// PreToolUse(Bash) 钩子：两条红线的硬保障。没有命中时不输出任何东西，命令照常走原有权限流程。
//
//   1. 数据库只读
//      - 内联代码（node -e / python -c / heredoc 喂给解释器）里连数据库 → 拒绝
//      - 直接用 mysql / psql 等命令行客户端                              → 拒绝
//      - 运行"直连数据库、又没走只读守卫"的脚本文件                      → 每次问用户
//   2. 公司仓库（Bitbucket GaatuTeamUSA）里的 git 写操作                  → 每次问用户，并提醒规则
//
// 自测：node d:/code/.claude/hooks/bash-guard.test.cjs

const fs = require('fs'), path = require('path');

const DB = /mysql2|pymysql|psycopg|mysql\.connector|sqlalchemy|require\(\s*['"]pg['"]\s*\)|\bcreateConnection\b|\bcreatePool\b|mcp_config\.json/i;
const GUARDED = /_ro_guard|ro_db/;                       // 脚本里引用了只读守卫就算合规
const INLINE = /\b(node|nodejs)(\.exe)?\s+(-e|-p|--eval|--print)\b|\bpython[0-9.]*(\.exe)?\s+(-I\s+)?-c\b|\bphp(\.exe)?\s+-r\b|\b(node|python[0-9.]*|php)(\.exe)?\b[^|;&\n]*<</;
const DB_CLI = /(^|[;&|(]\s*)(mysql|mysqlsh|mysqldump|psql|pg_dump)(\.exe)?(\s|$)/;
const COMPANY = /(^|[\\/])(app\.gaatu\.com|lab\.shipsage\.com|print\.shipsage\.com|wms\.shipsage\.com)([\\/]|$)/i;
const GIT_WRITE = /\bgit\b(?:\s+-C\s+\S+|\s+-c\s+\S+)*\s+(commit|push|pull|merge|rebase|reset|cherry-pick|revert|tag|stash|add|rm|mv|am|apply|restore|clean|checkout|switch|branch)\b/;

const toWin = p => p.replace(/^\/([a-zA-Z])\//, '$1:/');
const unq = s => s.replace(/^['"]|['"]$/g, '');

function decide(cmd, cwd) {
  // ---- 1. 数据库 ----
  if (INLINE.test(cmd) && DB.test(cmd)) {
    return ['deny', '数据库只读红线：不允许在内联代码里直连数据库。取数请用 node d:/code/.dbprobe/pod_run.js（或 stg_tsv / uat_tsv / rs_run）；要在脚本里连续查多条，用 require("d:/code/.dbprobe/ro_db")。'];
  }
  if (DB_CLI.test(cmd)) {
    return ['deny', '数据库只读红线：不允许直接用 mysql / psql 命令行连库。取数请用 d:/code/.dbprobe/ 下带守卫的执行器。'];
  }

  // 逐段看：记住 cd 到了哪里，找出要运行的脚本文件和 git 的目标目录
  let dir = toWin(cwd || '');
  let gitInCompany = null;
  for (const seg of cmd.split(/&&|\|\||;|\n/)) {
    const s = seg.trim();
    const cd = s.match(/^cd\s+("[^"]+"|'[^']+'|\S+)/);
    if (cd) { dir = path.resolve(dir || '.', toWin(unq(cd[1]))); continue; }

    const run = s.match(/\b(?:node|python[0-9.]*)(?:\.exe)?\s+(?:-\S+\s+)*("[^"]+"|'[^']+'|[^\s'"]+\.(?:c?js|mjs|py))/);
    if (run) {
      const file = path.resolve(dir || '.', toWin(unq(run[1])));
      try {
        if (fs.statSync(file).size < 2e6) {
          const src = fs.readFileSync(file, 'utf8');
          if (DB.test(src) && !GUARDED.test(src)) {
            return ['ask', `数据库只读提醒：${path.basename(file)} 直连数据库，且没有经过只读守卫（_ro_guard / ro_db）。确认它只读再放行。`];
          }
        }
      } catch (e) { /* 文件不存在或读不了：不管，交给原有流程 */ }
    }

    if (GIT_WRITE.test(s)) {
      const c = s.match(/\bgit\b.*?\s-C\s+("[^"]+"|'[^']+'|\S+)/);
      const target = c ? path.resolve(dir || '.', toWin(unq(c[1]))) : dir;
      const m = target.replace(/\\/g, '/').match(COMPANY);
      if (m) gitInCompany = m[2];
    }
  }

  // ---- 2. 公司仓库 ----
  if (gitInCompany) {
    return ['ask', `这是公司仓库 ${gitInCompany}（Bitbucket）。确认三点再放行：① 不含本地文档、导入文件、取数脚本；② 提交作者是 Dennis.he；③ 非紧急改动走当周发布分支，不动已在流程中的分支和 PR。`];
  }
  return null;
}

module.exports = { decide };

if (require.main === module) {
  let raw = '';
  process.stdin.on('data', d => (raw += d)).on('end', () => {
    let inp;
    try { inp = JSON.parse(raw); } catch (e) { process.exit(0); }
    if (!inp || inp.tool_name !== 'Bash') process.exit(0);
    let r = null;
    try { r = decide(String((inp.tool_input || {}).command || ''), String(inp.cwd || '')); } catch (e) { process.exit(0); }
    if (r) {
      console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: r[0], permissionDecisionReason: r[1] } }));
    }
    process.exit(0);
  });
}
