// 角色级钩子：挂在子代理定义（.claude/agents/*.md 的 hooks 字段）上，限制这个角色能写哪些文件。
// 用法：node d:/code/.claude/hooks/role-guard.cjs <tester|fact-checker>
//
// 文件归属见 Dennis_PM/.agent/workflows/5-review-team.md 第 1 节。
// - Write / Edit 工具：按路径严格判断，不在允许范围内就拒绝。
// - Bash：只能识别常见的写文件写法（重定向、rm/mv/cp/tee/sed -i、内联代码里的写文件调用），
//   识别不了的变形拦不住。所以对 Bash 这是"尽力拦"，不是技术上的"不能写"。
//
// 自测：node d:/code/.claude/hooks/role-guard.test.cjs

const { norm, resolveFrom, baseName, splitSegments, tokenize, stripPrefix, substitutions, redirectTargets } = require('./shell-parse.cjs');

const REQ = /^d:\/code\/dennis_pm\/(drafts|prds)\/[^/]+\//;   // 某个需求的文件夹
const SCRATCH = /^(d:\/code\/tmp\/|d:\/code\/\.dbprobe\/q\/|\/tmp\/|[a-z]:\/users\/[^/]+\/appdata\/local\/temp\/)/;

// 被检查的交付物：测试和核查员都不能改
const PROTECTED = /(-prd[^/]*\.md$|architecture[^/]*\.md$|decision-brief[^/]*\.md$|delivery[^/]*\.md$|-rdd[^/]*\.md$|issue-log\.md$|\/demo\/|review-standards\.md$|\/\.agent\/|\/templates\/)/;

const ROLES = {
  // 测试：验收场景、自己的问题与复验结果、测试脚本和截图
  tester: p => SCRATCH.test(p) || (REQ.test(p) && !PROTECTED.test(p.replace(/\/demo-check\//g, '/_dc_/')) &&
    (/\/test-scenarios[^/]*\.md$/.test(p) || /\/issues-tester[^/]*\.md$/.test(p) || /\/(demo-check|test-evidence|tests)\//.test(p))),
  // 核查员：只返回报告，不写业务产物；只允许往临时目录写要执行的 SQL 文件
  'fact-checker': p => SCRATCH.test(p),
};
const WHO = { tester: '测试', 'fact-checker': '核查员' };
const ALLOWED = {
  tester: '测试只能写：验收场景 test-scenarios*.md、自己的问题文件 issues-tester*.md、demo-check / test-evidence / tests 目录下的测试产物，以及临时目录',
  'fact-checker': '核查员不写业务产物，只把结论写在返回的报告里；要执行的 SQL 文件可以放 d:/code/.dbprobe/q/ 或 d:/code/tmp/',
};

const WRITE_CMDS = new Set(['rm', 'mv', 'cp', 'tee', 'touch', 'mkdir', 'rmdir', 'truncate', 'dd', 'ln', 'chmod', 'install', 'rsync', 'del', 'copy', 'move', 'ren', 'out-file', 'set-content', 'add-content', 'remove-item', 'move-item', 'copy-item', 'new-item']);
const INTERP = /^(node|nodejs|deno|bun|python[0-9.]*|py|php|ruby|perl|powershell|pwsh)$/;
const CODE_WRITES = /writefile|appendfile|createwritestream|unlink|rmsync|renamesync|copyfile|open\s*\([^)]*,\s*['"][wax+]|write_text|write_bytes|shutil\.|os\.(remove|rename|unlink|replace)|file_put_contents|out-file|set-content|add-content/i;
const GIT_WRITE = /^(commit|push|pull|merge|rebase|reset|cherry-pick|revert|add|rm|mv|am|apply|restore|clean|checkout|switch|stash)$/;

function bashWrites(cmd, cwd, depth = 0) {
  // 返回这条命令里识别出的"写入目标"列表；识别出写操作但说不清目标时放入 '?'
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
    const args = t.slice(1).filter(a => !/^\d*[<>]/.test(a));
    const paths = args.filter(a => !a.startsWith('-')).map(a => norm(resolveFrom(dir, a)));
    if (WRITE_CMDS.has(b)) { paths.length ? targets.push(...paths) : targets.push('?'); continue; }
    if ((b === 'sed' || b === 'perl') && args.some(a => /^-[a-z]*i/.test(a))) { paths.length ? targets.push(...paths.slice(-1)) : targets.push('?'); continue; }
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

function decide(role, toolName, toolInput, cwd) {
  const ok = ROLES[role];
  if (!ok) return null;
  if (/^(Write|Edit|NotebookEdit|MultiEdit)$/.test(toolName)) {
    const p = norm(resolveFrom(cwd || '.', toolInput.file_path || toolInput.notebook_path || ''));
    return ok(p) ? null : ['deny', `${WHO[role]}角色不能写这个文件：${p}。${ALLOWED[role]}。发现问题请写进自己的问题文件或报告，由负责人派给对应角色修改。`];
  }
  if (/^(Bash|Shell)$/.test(toolName)) {
    const bad = bashWrites(String(toolInput.command || ''), cwd).filter(p => {
      if (p === '?git') return true;
      if (p === '?' || p === '?inline') return role === 'fact-checker';            // 核查员：说不清目标的写操作一律不放
      return !ok(p) && (role === 'fact-checker' || PROTECTED.test(p.replace(/\/demo-check\//g, '/_dc_/')));  // 测试：只拦对被检查交付物的写入
    });
    // 测试在内联代码里写文件：命令文本里出现被检查的交付物名字才拦
    if (role === 'tester' && /writefile|appendfile|open\s*\(|write_text|shutil|out-file|set-content/i.test(toolInput.command || '') &&
        /-prd[^/\s'"]*\.md|architecture[^/\s'"]*\.md|decision-brief|issue-log\.md|review-standards\.md/i.test(toolInput.command || '')) bad.push('?inline');
    if (bad.length) {
      const what = bad[0].startsWith('?') ? (bad[0] === '?git' ? 'git 写操作' : '写文件操作') : bad[0];
      return ['deny', `${WHO[role]}角色不能通过命令改这个：${what}。${ALLOWED[role]}。`];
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
