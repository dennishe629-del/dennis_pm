// node d:/code/.claude/hooks/role-guard.extra.test.cjs —— 只测判断逻辑
// 2026-11-30 核查员实际遇到的误拦：mkdir 临时查询目录；heredoc 正文里 SQL 的 >= 和 > 被当成重定向
const { decide } = require('./role-guard.cjs');
const B = c => ['Bash', { command: c }];
const cases = [
  ['fact-checker', B('mkdir -p d:/code/.dbprobe/q'), null],
  ['fact-checker', B('mkdir -p d:/code/tmp'), null],
  ['fact-checker', B("cat > d:/code/.dbprobe/q/a.sql <<'EOF'\nselect * from t where a >= 1000 and end_date > NOW()\nEOF"), null],
  ['fact-checker', B("mkdir -p d:/code/.dbprobe/q && cat > d:/code/.dbprobe/q/a.sql <<'EOF'\nselect 1 from t where a >= 1\nEOF\nnode d:/code/.dbprobe/pod_run.js -f d:/code/.dbprobe/q/a.sql"), null],
  ['fact-checker', B('node d:/code/.dbprobe/pod_run.js "select 1 from t where a >= 1"'), null],
  // 修完之后仍然要拦住的
  ['fact-checker', B("cat > d:/code/Dennis_PM/context/FAQ.md <<'EOF'\nx\nEOF"), 'deny'],
  ['fact-checker', B("cat <<'EOF' > d:/code/Dennis_PM/context/FAQ.md\nx\nEOF"), 'deny'],
  ['fact-checker', B("python - <<'EOF'\nopen('d:/code/AGENTS.md','w').write('x')\nEOF"), 'deny'],
  ['fact-checker', B("cat > d:/code/.dbprobe/q/a.sql <<'EOF'\nselect 1\nEOF\necho x > d:/code/AGENTS.md"), 'deny'],
  ['fact-checker', B('mkdir -p d:/code/Dennis_PM/newdir'), 'deny'],
];
let fail = 0;
for (const [role, [tool, input], want] of cases) {
  const r = decide(role, tool, input, 'd:/code', []), got = r ? r[0] : null;
  if (got !== want) { fail++; console.log('不符: 期望', want, '实际', got, '←', JSON.stringify(input).slice(0, 110)); }
}
console.log(`追加用例 ${cases.length}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
