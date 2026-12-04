// node d:/code/.claude/hooks/bash-guard.test.cjs —— 只测判断逻辑，不执行任何命令
const { decide } = require('./bash-guard.cjs');
const fs = require('fs'), os = require('os'), path = require('path');
const R = 'd:/code';

// 临时造一个"注释里提到守卫名、实际直连"的脚本，用完即删
const fake = path.join(os.tmpdir(), '_bash_guard_fake_probe.js').replace(/\\/g, '/');
fs.writeFileSync(fake, "// 没有用 _ro_guard，也没有用 ro_db\nconst m=require('mysql2/promise'); m.createConnection({});\n");

const cases = [
  // ---- 应放行（不触发）----
  ['node -e "console.log(1+1)"', R, null],
  ["python -c 'import json; print(1)'", R, null],
  ['node d:/code/.dbprobe/pod_run.js "select 1"', R, null],
  ['node d:/code/.dbprobe/rs_run.js -f d:/code/.dbprobe/q/a.sql', R, null],
  ['node d:/code/.dbprobe/pod_tsv.js "select 1" 2>&1 | head -5', R, null],
  ['grep -rn "createConnection" app.gaatu.com/app', R, null],
  ['grep -rn mysql app.gaatu.com/config | head', R, null],
  ['ls "C:/Program Files/MySQL"', R, null],
  ['git status && git add CLAUDE.md && git commit -m x', R, null],
  ['git -C app.gaatu.com log --oneline -5', R, null],
  ['cd app.gaatu.com && git status && git diff && git branch -a', R, null],
  ['git -C "d:/code/app.gaatu.com" stash list', R, null],
  ['git add Dennis_PM/prds/print.shipsage.com-notes.md', R, null],
  ['git commit -m "参考 app.gaatu.com 的实现"', R, null],
  ['node d:/code/.dbprobe/_ro_guard.test.js', R, null],
  ['python -I Dennis_PM/quote-import/_tools/check_db.py staging x', R, null],
  ['echo "mysql -h x" > tmp/note.txt', R, null],

  // ---- 数据库：拒绝 ----
  ["node -e \"const m=require('mysql2/promise'); m.createConnection({})\"", R, 'deny'],
  ["python -c 'import pymysql; pymysql.connect()'", R, 'deny'],
  ["python - <<'EOF'\nimport pymysql\nEOF", R, 'deny'],
  ["node -e \"require('fs').readFileSync('d:/code/Dennis_PM/mcp_config.json')\"", R, 'deny'],
  ['php -r "new mysqli();"', R, 'deny'],
  ['powershell -Command "[MySql.Data.MySqlClient.MySqlConnection]::new()"', R, 'deny'],
  ['mysql -h host -u u -p', R, 'deny'],
  ['cd /tmp && psql -h x', R, 'deny'],
  ['"C:/Program Files/MySQL/bin/mysql.exe" -h host -u u', R, 'deny'],
  ['C:/tools/mysql.exe -h host -u u', R, 'deny'],
  ['MYSQL_PWD=x mysql -h host', R, 'deny'],
  ['env MYSQL_PWD=x mysqldump db', R, 'deny'],
  ['bash -c "mysql -h host"', R, 'deny'],
  ['echo $(mysql -h host -e "select 1")', R, 'deny'],
  ['cmd /c mysql -h host', R, 'deny'],
  ["node --eval=\"require('mysql2').createConnection({})\"", R, 'deny'],
  ['python -Ic "import pymysql; pymysql.connect()"', R, 'deny'],
  ["node -pe \"require('mysql2')\"", R, 'deny'],
  ['python -Ic "print(1)"', R, null],
  ['node --eval="console.log(1)"', R, null],

  // ---- 数据库：未认可的直连脚本，问 ----
  ['node cost_probe1.js', 'd:/code/.dbprobe', 'ask'],
  ['cd /d/code/.dbprobe && node cost_probe1.js', R, 'ask'],
  ['node ' + fake, R, 'ask'],
  ['powershell -EncodedCommand AAAA', R, 'ask'],

  // ---- 公司仓库 git 写操作：问 ----
  ['cd app.gaatu.com && git commit -m x', R, 'ask'],
  ['git -C d:/code/app.gaatu.com push origin feature/x', R, 'ask'],
  ['git -C "d:/code/app.gaatu.com" push', R, 'ask'],
  ['git -C "d:/my code/app.gaatu.com" push', R, 'ask'],
  ['cd "d:/my code/app.gaatu.com" && git commit -m x', R, 'ask'],
  ['git push', 'd:/code/app.gaatu.com/app', 'ask'],
  ['git -C /d/code/wms.shipsage.com checkout -b feature/y', R, 'ask'],
  ['bash -c "cd app.gaatu.com && git push"', R, 'ask'],
  ['pushd app.gaatu.com && git commit -m x', R, 'ask'],
  ['git --git-dir=d:/code/app.gaatu.com/.git --work-tree=d:/code/app.gaatu.com add .', R, 'ask'],
  ['git -c user.name=x -C app.gaatu.com commit -m y', R, 'ask'],
  ['cd app.gaatu.com && git branch -D feature/x', R, 'ask'],
  ['cd print.shipsage.com; git stash', R, 'ask'],
];
let fail = 0;
for (const [cmd, cwd, want] of cases) {
  const r = decide(cmd, cwd), got = r ? r[0] : null;
  if (got !== want) { fail++; console.log(`不符: 期望 ${want} 实际 ${got} ← ${cmd.replace(/\n/g, '\\n')}`); }
}
fs.unlinkSync(fake);
console.log(`用例 ${cases.length}，失败 ${fail}`);
process.exit(fail ? 1 : 0);
