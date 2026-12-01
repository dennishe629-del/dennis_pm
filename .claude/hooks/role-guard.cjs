// 角色级钩子：挂在子代理定义（.claude/agents/*.md 的 hooks 字段）上，限制这个角色能写哪些文件。
// 用法：node d:/code/.claude/hooks/role-guard.cjs <tester|fact-checker>
//
// 文件归属见 Dennis_PM/.agent/workflows/5-review-team.md 第 1 节。
//
// 本次需求的范围：负责人在派活前写 d:/code/tmp/role-scope.json，例如
//   { "requirement": "2026-12-01-xxx",
//     "dirs": ["d:/code/Dennis_PM/drafts/2026-12-01-xxx", "d:/code/Dennis_PM/prds/2026-12-01-xxx"] }
// 测试只能写这些目录里属于自己的文件。没有这个文件时，测试不能写任何需求目录（宁可拦住，也不猜是哪个需求）。
//
// 能拦到什么程度：
// - Write / Edit 工具：按路径严格判断。
// - Bash：识别重定向、cp / mv / rm / tee / sed -i 等常见写法，并区分它们各自改的是哪个文件；
//   识别不了的变形拦不住。所以对 Bash 是"尽力拦"，不是技术上的"不能写"。
//
// 自测：node d:/code/.claude/hooks/role-guard.test.cjs

const fs = require('fs');
const { norm, resolveFrom, baseName, splitSegments, tokenize, stripPrefix, substitutions, redirectTargets } = require('./shell-parse.cjs');

const SCOPE_FILE = 'd:/code/tmp/role-scope.json';
const SCRATCH = /^(d:\/code\/tmp|d:\/code\/\.dbprobe\/q|\/tmp|[a-z]:\/users\/[^/]+\/appdata\/local\/temp)(\/|$)/;   // 目录本身也算（mkdir 会用到）
const isScratch = p => SCRATCH.test(p) && p !== SCOPE_FILE;   // 范围文件本身不许角色改

// 测试名下的文件（相对需求目录）：验收场景、自己的问题文件、测试产物目录
const TESTER_OWN = /^(test-scenarios[^/]*\.md|issues-tester[^/]*\.md|(demo-check|test-evidence|tests)(\/.*)?)$/;

function loadScope() {
  try { return (JSON.parse(fs.readFileSync(SCOPE_FILE, 'utf8')).dirs || []).map(d => norm(d).replace(/\/+$/, '')); } catch (e) { return []; }
}

// 这个角色能不能写这个路径（路径已规范化成小写正斜杠）
function allowed(role, p, scope) {
  if (isScratch(p)) return true;
  if (role === 'tester') {
    for (const d of scope) if (p.startsWith(d + '/') && TESTER_OWN.test(p.slice(d.length + 1))) return true;
  }
  return false;   // 核查员：除临时目录外一律不写
}

const WHO = { tester: '测试', 'fact-checker': '核查员' };
function hint(role, scope) {
  if (role === 'fact-checker') return '核查员不写业务文件，只把结论写在返回的报告里；要执行的 SQL 文件可以放 d:/code/.dbprobe/q/ 或 d:/code/tmp/';
  if (!scope.length) return '负责人还没有声明本次需求的目录（d:/code/tmp/role-scope.json 不存在或为空），所以现在不能写任何需求文件。请在报告里说明，由负责人补上后再继续';
  return `测试只能写本次需求目录（${scope.join('、')}）下的 test-scenarios*.md、issues-tester*.md，以及 demo-check / test-evidence / tests 目录，另加临时目录`;
}

// 各命令改的是哪些参数：all = 所有路径参数；last = 只有最后一个（复制的目标）
const WRITE_ALL = new Set(['rm', 'rmdir', 'del', 'remove-item', 'mv', 'move', 'ren', 'rename', 'move-item', 'touch', 'mkdir', 'truncate', 'chmod', 'chown', 'tee', 'out-file', 'set-content', 'add-content', 'new-item', 'clear-content']);
const WRITE_LAST = new Set(['cp', 'copy', 'copy-item', 'install', 'rsync', 'ln', 'scp']);
const INTERP = /^(node|nodejs|deno|bun|python[0-9.]*|py|php|ruby|perl|powershell|pwsh)$/;
const CODE_WRITES = /writefile|appendfile|createwritestream|unlink|rmsync|renamesync|copyfile|open\s*\([^)]*,\s*['"][wax+]|write_text|write_bytes|shutil\.|os\.(remove|rename|unlink|replace)|file_put_contents|out-file|set-content|add-content/i;
const GIT_WRITE = /^(commit|push|pull|merge|rebase|reset|cherry-pick|revert|add|rm|mv|am|apply|restore|clean|checkout|switch|stash)$/;

// 返回这条命令里识别出的写入目标。说不清目标的写操作记成 '?'（内联代码写文件记 '?inline'，git 写操作记 '?git'）
function bashWrites(cmd, cwd, depth = 0) {
  const targets = [];
  if (depth > 3) return targets;
  let dir = resolveFrom('.', cwd || '.');
  for (const sub of substitutions(cmd)) targets.push(...bashWrites(sub, dir, depth + 1));
  let inline = false;
  for (const seg of splitSegments(cmd)) {
    const raw = tokenize(seg), t = stripPrefix(raw);
    if (!t.length) continue;
    const b = baseName(t[0]);
    if (b === 'cd' || b === 'pushd') { if (t[1]) dir = resolveFrom(dir, t[1]); continue; }
    for (const r of redirectTargets(raw)) targets.push(norm(resolveFrom(dir, r)));
    // 去掉重定向符号和它后面的文件，剩下的才是命令自己的参数
    const args = [];
    for (let i = 1; i < t.length; i++) { if (/^\d*[<>&]/.test(t[i])) { i++; continue; } args.push(t[i]); }
    const paths = args.filter(a => !a.startsWith('-')).map(a => norm(resolveFrom(dir, a)));

    if (WRITE_ALL.has(b)) { paths.length ? targets.push(...paths) : targets.push('?'); continue; }
    if (WRITE_LAST.has(b)) { paths.length >= 2 ? targets.push(paths[paths.length - 1]) : targets.push('?'); continue; }   // 源文件只是被读
    if (b === 'dd') { const of = args.find(a => /^of=/.test(a)); of ? targets.push(norm(resolveFrom(dir, of.slice(3)))) : 0; continue; }
    if ((b === 'sed' || b === 'perl') && args.some(a => /^-[a-z]*i/.test(a))) { paths.length ? targets.push(paths[paths.length - 1]) : targets.push('?'); continue; }
    if (b === 'git' && args.some(a => GIT_WRITE.test(a))) { targets.push('?git'); continue; }
    if (/^(bash|sh|zsh|dash)$/.test(b)) {
      const i = t.findIndex(a => /^-[a-z]*c$/.test(a));
      if (i > 0 && t[i + 1]) targets.push(...bashWrites(t[i + 1], dir, depth + 1));
      continue;
    }
    if (INTERP.test(b) && (args.some(a => /^(-e|-p|--eval|--print|-c|-r|-|-command)$/i.test(a)) || seg.includes('<<'))) inline = true;
  }
  if (inline && CODE_WRITES.test(cmd)) targets.push('?inline');
  return targets;
}

function decide(role, toolName, toolInput, cwd, scope = loadScope()) {
  if (!WHO[role]) return null;
  const deny = what => ['deny', `${WHO[role]}角色不能改这个：${what}。${hint(role, scope)}。发现问题请写进自己的问题文件或报告，由负责人派给对应角色修改。`];

  if (/^(Write|Edit|NotebookEdit|MultiEdit)$/.test(toolName)) {
    const p = norm(resolveFrom(cwd || '.', toolInput.file_path || toolInput.notebook_path || ''));
    return allowed(role, p, scope) ? null : deny(p);
  }
  if (/^(Bash|Shell)$/.test(toolName)) {
    const cmd = String(toolInput.command || '');
    for (const p of bashWrites(cmd, cwd)) {
      if (p === '?git') return deny('git 写操作');
      if (p === '?') return deny('没有写明目标的写文件操作');
      if (p === '?inline') {
        // 内联代码里写文件看不出目标。核查员一律不放；测试只在命令里出现范围外的需求文件或规则文件名时拦
        if (role === 'fact-checker') return deny('内联代码里的写文件操作');
        if (/-prd[^/\s'"]*\.md|architecture[^/\s'"]*\.md|decision-brief|issue-log\.md|review-standards\.md|agents?\.md|\/demo\/[^\s'"]*\.(html|js|css)/i.test(cmd)) return deny('内联代码里对被检查文件的写入');
        continue;
      }
      if (!allowed(role, p, scope)) return deny(p);
    }
  }
  return null;
}

module.exports = { decide, bashWrites };

if (require.main === module) {
  const role = process.argv[2];
  let raw = '';
  process.stdin.on('data', d => (raw += d)).on('end', () => {
    let inp;
    try { inp = JSON.parse(raw); } catch (e) { process.exit(0); }
    let r = null;
    try { r = decide(role, String(inp.tool_name || ''), inp.tool_input || {}, String(inp.cwd || '')); } catch (e) { process.exit(0); }
    if (r) console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: r[0], permissionDecisionReason: r[1] } }));
    process.exit(0);
  });
}
