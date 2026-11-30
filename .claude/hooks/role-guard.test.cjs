// node d:/code/.claude/hooks/role-guard.test.cjs —— 只测判断逻辑，不执行任何命令、不写任何文件
const { decide } = require('./role-guard.cjs');
const R = 'd:/code';
const D = 'd:/code/Dennis_PM/drafts/2026-12-01-demo-req';
const P = 'd:/code/Dennis_PM/prds/2026-12-01-demo-req';
const W = f => ['Write', { file_path: f }];
const E = f => ['Edit', { file_path: f }];
const B = c => ['Bash', { command: c }];

const cases = [
  // ---- 测试：允许 ----
  ['tester', W(`${D}/test-scenarios.md`), null],
  ['tester', E(`${D}/issues-tester.md`), null],
  ['tester', W(`${D}/demo-check/report.json`), null],
  ['tester', W(`${D}/tests/scenario-1.spec.js`), null],
  ['tester', W(`${D}/test-evidence/s1.png`), null],
  ['tester', B(`node Dennis_PM/tools/demo-check/demo-check.js ${P}/demo --out ${D}/demo-check`), null],
  ['tester', B(`node ${D}/tests/run.js > ${D}/demo-check/run.log 2>&1`), null],
  ['tester', B(`cat ${P}/demo-req-prd.md | head -50`), null],
  ['tester', B(`mkdir -p ${D}/test-evidence && cp tmp/a.png ${D}/test-evidence/a.png`), null],
  // ---- 测试：拒绝 ----
  ['tester', W(`${P}/demo-req-prd.md`), 'deny'],
  ['tester', E(`${P}/demo/index.html`), 'deny'],
  ['tester', E(`${D}/demo-req-architecture.md`), 'deny'],
  ['tester', W(`${D}/issue-log.md`), 'deny'],
  ['tester', W(`${D}/issues-product.md`), 'deny'],
  ['tester', W('d:/code/Dennis_PM/.agent/rules/review-standards.md'), 'deny'],
  ['tester', W('d:/code/AGENTS.md'), 'deny'],
  ['tester', B(`echo x > ${P}/demo-req-prd.md`), 'deny'],
  ['tester', B(`sed -i s/a/b/ ${P}/demo-req-prd.md`), 'deny'],
  ['tester', B(`cd ${P} && rm demo/index.html`), 'deny'],
  ['tester', B(`bash -c "cp tmp/x.md ${D}/demo-req-architecture.md"`), 'deny'],
  ['tester', B(`node -e "require('fs').writeFileSync('${P}/demo-req-prd.md','x')"`), 'deny'],
  ['tester', B('git add . && git commit -m x'), 'deny'],

  // ---- 核查员：允许 ----
  ['fact-checker', B('node d:/code/.dbprobe/pod_run.js "select 1"'), null],
  ['fact-checker', B('grep -rn "foo" app.gaatu.com/app | head -20'), null],
  ['fact-checker', B("cat > d:/code/.dbprobe/q/check1.sql <<'EOF'\nselect 1\nEOF"), null],
  ['fact-checker', B('node d:/code/.dbprobe/rs_run.js -f d:/code/.dbprobe/q/check1.sql 2>&1 | tail -5'), null],
  ['fact-checker', B('node -e "console.log(1+1)"'), null],
  ['fact-checker', B('git -C app.gaatu.com log --oneline -3'), null],
  // ---- 核查员：拒绝 ----
  ['fact-checker', W(`${D}/research-notes.md`), 'deny'],
  ['fact-checker', E(`${D}/demo-req-decision-brief.md`), 'deny'],
  ['fact-checker', B(`echo x >> ${D}/demo-req-decision-brief.md`), 'deny'],
  ['fact-checker', B(`sed -i s/a/b/ ${D}/research-notes.md`), 'deny'],
  ['fact-checker', B('rm -rf Dennis_PM/drafts/x'), 'deny'],
  ['fact-checker', B(`node -e "require('fs').writeFileSync('a.txt','x')"`), 'deny'],
  ['fact-checker', B(`python -c "open('a.txt','w').write('x')"`), 'deny'],
  ['fact-checker', B('git commit -am x'), 'deny'],
];
let fail = 0;
for (const [role, [tool, input], want] of cases) {
  const r = decide(role, tool, input, R), got = r ? r[0] : null;
  if (got !== want) { fail++; console.log(`不符: ${role} 期望 ${want} 实际 ${got} ← ${tool} ${JSON.stringify(input).slice(0, 110)}`); }
}
console.log(`用例 ${cases.length}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
