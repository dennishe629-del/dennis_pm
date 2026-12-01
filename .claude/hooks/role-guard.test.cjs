// node d:/code/.claude/hooks/role-guard.test.cjs —— 只测判断逻辑，不执行任何命令、不写任何文件
const { decide } = require('./role-guard.cjs');
const R = 'd:/code';
const D = 'd:/code/Dennis_PM/drafts/2026-12-01-req-a', P = 'd:/code/Dennis_PM/prds/2026-12-01-req-a';
const OTHER = 'd:/code/Dennis_PM/drafts/2026-12-02-req-b';
const SCOPE = [D, P].map(s => s.toLowerCase());   // 本次需求是 req-a
const W = f => ['Write', { file_path: f }], E = f => ['Edit', { file_path: f }], B = c => ['Bash', { command: c }];

const cases = [
  // ---- 测试：允许（本次需求里自己的文件）----
  ['tester', W(`${D}/test-scenarios.md`), null],
  ['tester', E(`${D}/issues-tester.md`), null],
  ['tester', W(`${D}/demo-check/report.json`), null],
  ['tester', W(`${D}/tests/scenario-1.spec.js`), null],
  ['tester', W(`${D}/test-evidence/s1.png`), null],
  ['tester', B(`node Dennis_PM/tools/demo-check/demo-check.js ${P}/demo --out ${D}/demo-check`), null],
  ['tester', B(`node ${D}/tests/run.js > ${D}/demo-check/run.log 2>&1`), null],
  ['tester', B(`cat ${P}/req-a-prd.md | head -50`), null],
  ['tester', B(`mkdir -p ${D}/test-evidence && cp tmp/a.png ${D}/test-evidence/a.png`), null],
  ['tester', B(`cp ${P}/demo/index.html ${D}/test-evidence/index-snapshot.html`), null],      // 复制 Demo 取证：只读源文件
  ['tester', B(`cp -r ${P}/demo ${D}/test-evidence/demo-copy`), null],
  ['tester', B(`rm ${D}/test-evidence/old.png`), null],
  ['tester', B('echo x > d:/code/tmp/scratch.txt'), null],
  // ---- 测试：拒绝（被检查的交付物）----
  ['tester', W(`${P}/req-a-prd.md`), 'deny'],
  ['tester', E(`${P}/demo/index.html`), 'deny'],
  ['tester', E(`${D}/req-a-architecture.md`), 'deny'],
  ['tester', W(`${D}/issue-log.md`), 'deny'],
  ['tester', W(`${D}/issues-product.md`), 'deny'],
  ['tester', W(`${D}/STATUS.md`), 'deny'],
  ['tester', B(`echo x > ${P}/req-a-prd.md`), 'deny'],
  ['tester', B(`sed -i s/a/b/ ${P}/req-a-prd.md`), 'deny'],
  ['tester', B(`cd ${P} && rm demo/index.html`), 'deny'],
  ['tester', B(`cp ${D}/test-evidence/x.html ${P}/demo/index.html`), 'deny'],                 // 往 Demo 里复制：改的是目标
  ['tester', B(`mv ${P}/demo/index.html ${D}/test-evidence/index.html`), 'deny'],             // 移动会把源文件拿走
  ['tester', B(`bash -c "cp tmp/x.md ${D}/req-a-architecture.md"`), 'deny'],
  ['tester', B(`node -e "require('fs').writeFileSync('${P}/req-a-prd.md','x')"`), 'deny'],
  ['tester', B('git add . && git commit -m x'), 'deny'],
  // ---- 测试：拒绝（范围外：别的需求、规则文件、普通文件）----
  ['tester', W(`${OTHER}/issues-tester.md`), 'deny'],
  ['tester', W(`${OTHER}/test-scenarios.md`), 'deny'],
  ['tester', B(`rm ${OTHER}/test-scenarios.md`), 'deny'],
  ['tester', B(`echo x >> ${OTHER}/issues-tester.md`), 'deny'],
  ['tester', W('d:/code/Dennis_PM/.agent/rules/review-standards.md'), 'deny'],
  ['tester', W('d:/code/AGENTS.md'), 'deny'],
  ['tester', B('echo x > D:/code/AGENTS.md'), 'deny'],
  ['tester', B('echo x > d:/code/Dennis_PM/context/FAQ.md'), 'deny'],
  ['tester', B('echo {} > d:/code/tmp/role-scope.json'), 'deny'],                             // 不能自己改范围
  ['tester', W('d:/code/tmp/role-scope.json'), 'deny'],

  // ---- 核查员：允许 ----
  ['fact-checker', B('node d:/code/.dbprobe/pod_run.js "select 1"'), null],
  ['fact-checker', B('grep -rn "foo" app.gaatu.com/app | head -20'), null],
  ['fact-checker', B("cat > d:/code/.dbprobe/q/check1.sql <<'EOF'\nselect 1\nEOF"), null],
  ['fact-checker', B('node d:/code/.dbprobe/rs_run.js -f d:/code/.dbprobe/q/check1.sql 2>&1 | tail -5'), null],
  ['fact-checker', B('node -e "console.log(1+1)"'), null],
  ['fact-checker', B('git -C app.gaatu.com log --oneline -3'), null],
  ['fact-checker', B(`cp ${D}/research-notes.md d:/code/tmp/notes-copy.md`), null],           // 复制到临时目录：只读源文件
  // ---- 核查员：拒绝 ----
  ['fact-checker', W(`${D}/research-notes.md`), 'deny'],
  ['fact-checker', E(`${D}/req-a-decision-brief.md`), 'deny'],
  ['fact-checker', B(`echo x >> ${D}/req-a-decision-brief.md`), 'deny'],
  ['fact-checker', B(`sed -i s/a/b/ ${D}/research-notes.md`), 'deny'],
  ['fact-checker', B(`cp d:/code/tmp/x.md ${D}/research-notes.md`), 'deny'],
  ['fact-checker', B('rm -rf Dennis_PM/drafts/x'), 'deny'],
  ['fact-checker', B(`node -e "require('fs').writeFileSync('a.txt','x')"`), 'deny'],
  ['fact-checker', B(`python -c "open('a.txt','w').write('x')"`), 'deny'],
  ['fact-checker', B('git commit -am x'), 'deny'],
];
let fail = 0;
for (const [role, [tool, input], want] of cases) {
  const r = decide(role, tool, input, R, SCOPE), got = r ? r[0] : null;
  if (got !== want) { fail++; console.log(`不符: ${role} 期望 ${want} 实际 ${got} ← ${tool} ${JSON.stringify(input).slice(0, 120)}`); }
}
// 没有声明范围时：测试不能写任何需求文件，临时目录仍可写
const noScope = [
  [W(`${D}/test-scenarios.md`), 'deny'], [B(`echo x > ${D}/issues-tester.md`), 'deny'], [B('echo x > d:/code/tmp/a.txt'), null],
];
for (const [[tool, input], want] of noScope) {
  const r = decide('tester', tool, input, R, []), got = r ? r[0] : null;
  if (got !== want) { fail++; console.log(`不符(未声明范围): 期望 ${want} 实际 ${got} ← ${tool} ${JSON.stringify(input).slice(0, 100)}`); }
}
console.log(`用例 ${cases.length + noScope.length}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
