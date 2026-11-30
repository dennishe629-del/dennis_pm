// node d:/code/.claude/hooks/bash-guard.test.cjs —— 只测判断逻辑，不执行任何命令
const { decide } = require('./bash-guard.cjs');
const R = 'd:/code';
const cases = [
  // [命令, cwd, 期望]
  ['node -e "console.log(1+1)"', R, null],
  ["python -c 'import json; print(1)'", R, null],
  ['node d:/code/.dbprobe/pod_run.js "select 1"', R, null],
  ['node d:/code/.dbprobe/rs_run.js -f d:/code/.dbprobe/q/a.sql', R, null],
  ['grep -rn "createConnection" app.gaatu.com/app', R, null],
  ['git status && git add CLAUDE.md && git commit -m x', R, null],
  ['git -C app.gaatu.com log --oneline -5', R, null],
  ['cd app.gaatu.com && git status && git diff', R, null],
  ['git add Dennis_PM/prds/print.shipsage.com-notes.md', R, null],
  ['node d:/code/.dbprobe/_ro_guard.test.js', R, null],

  ["node -e \"const m=require('mysql2/promise'); m.createConnection({})\"", R, 'deny'],
  ["python -c 'import pymysql; pymysql.connect()'", R, 'deny'],
  ["python - <<'EOF'\nimport pymysql\nEOF", R, 'deny'],
  ["node -e \"require('fs').readFileSync('d:/code/Dennis_PM/mcp_config.json')\"", R, 'deny'],
  ['mysql -h host -u u -p', R, 'deny'],
  ['cd /tmp && psql -h x', R, 'deny'],

  ['node cost_probe1.js', 'd:/code/.dbprobe', 'ask'],
  ['cd /d/code/.dbprobe && node cost_probe1.js', R, 'ask'],
  ['python -I Dennis_PM/quote-import/_tools/check_db.py staging x', R, null],

  ['cd app.gaatu.com && git commit -m x', R, 'ask'],
  ['git -C d:/code/app.gaatu.com push origin feature/x', R, 'ask'],
  ['git push', 'd:/code/app.gaatu.com/app', 'ask'],
  ['git -C /d/code/wms.shipsage.com checkout -b feature/y', R, 'ask'],
];
let fail = 0;
for (const [cmd, cwd, want] of cases) {
  const r = decide(cmd, cwd), got = r ? r[0] : null;
  if (got !== want) { fail++; console.log(`不符: 期望 ${want} 实际 ${got} ← ${cmd.replace(/\n/g, '\\n')}`); }
}
console.log(`用例 ${cases.length}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
