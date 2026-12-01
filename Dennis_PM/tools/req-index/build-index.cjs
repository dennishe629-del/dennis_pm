// 生成需求总览：node Dennis_PM/tools/req-index/build-index.cjs
// 扫描 drafts/ 和 prds/，同名文件夹先合并成一个需求，再按阶段分组，写到 Dennis_PM/需求总览.md。
// 只读文件名和修改时间，不改任何需求文件。
// 阶段取 STATUS.md 里写的（drafts 和 prds 两边都看）；两边都没有 STATUS.md 的才按文件推断，并单独列出。
// 自测：node Dennis_PM/tools/req-index/build-index.cjs --selftest
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const SKIP = new Set(['node_modules', '.git', 'demo-check', '__pycache__']);

// 阶段 → 分组。按 STATUS 模板里的阶段名逐个写明，不用"包含某个词"去猜。
const GROUPS = [
  ['doing', '要你或业务方推进的', ['调研中', '待与业务澄清', '决策单待确认', '产出中', '修改中']],
  ['accept', '等你验收', ['已交付待验收']],
  ['dev', '已交给开发，等上线', ['已交付开发，未上线']],
  ['hold', '搁置', ['搁置']],
  ['done', '已结束', ['已完成', '已处理']],
];
function groupOf(stage) {
  const s = String(stage || '').replace(/[（(].*$/, '').replace(/\s+/g, '').replace(/,/g, '，');
  for (const [key, , names] of GROUPS) if (names.includes(s)) return key;
  return s ? 'unknown' : 'none';   // unknown：写了阶段但不在模板里；none：没有状态记录
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const day = t => new Date(t).toISOString().slice(0, 10);

function scanSide(kind, name) {
  const dir = path.join(ROOT, kind, name);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return null;
  const files = walk(dir), rel = files.map(f => path.relative(dir, f).replace(/\\/g, '/').toLowerCase());
  const has = re => rel.some(r => re.test(r));
  const work = files.filter(f => path.basename(f) !== 'STATUS.md');   // 状态记录自己的改动不算
  const side = {
    kind, n: work.length, last: work.length ? Math.max(...work.map(f => fs.statSync(f).mtimeMs)) : fs.statSync(dir).mtimeMs,
    brief: has(/decision-brief/), rdd: has(/rdd/), prd: has(/prd[^/]*\.md$/), arch: has(/architecture/),
    demo: has(/(^|\/)demo\/.*\.html$|demo[^/]*\.html$/), delivery: has(/delivery/), issues: has(/issue-log|issues-/),
    status: false, stage: '', next: '', statusAt: 0,
  };
  const st = path.join(dir, 'STATUS.md');
  if (fs.existsSync(st)) {
    const s = fs.readFileSync(st, 'utf8');
    side.status = true; side.statusAt = fs.statSync(st).mtimeMs;
    side.stage = ((s.match(/\|\s*当前阶段\s*\|\s*([^|\n]+)\|/) || [])[1] || '').trim();
    side.next = ((s.split(/^## 下一步\s*$/m)[1] || '').trim().split('\n')[0] || '').slice(0, 60);
  }
  return side;
}

// 同名的 drafts 和 prds 合并成一个需求
function merge(name, d, p) {
  const sides = [d, p].filter(Boolean);
  const withStatus = sides.filter(s => s.status).sort((a, b) => b.statusAt - a.statusAt);   // 两边都有时取较新的那份
  const st = withStatus[0];
  const any = k => sides.some(s => s[k]);
  const r = {
    name, where: sides.map(s => s.kind).join(' + '), link: (d ? 'drafts' : 'prds') + '/' + name + '/',
    last: day(Math.max(...sides.map(s => s.last))), n: sides.reduce((a, s) => a + s.n, 0),
    status: !!st, stage: st ? st.stage : '', next: st ? st.next : '',
    statusNote: withStatus.length > 1 && withStatus[0].stage !== withStatus[1].stage ? `两边的状态记录不一致（${withStatus.map(s => `${s.kind}：${s.stage}`).join('；')}），按较新的显示` : '',
    brief: any('brief'), rdd: any('rdd'), prd: any('prd'), arch: any('arch'), demo: any('demo'), delivery: any('delivery'), issues: any('issues'),
  };
  r.group = groupOf(r.stage);
  r.guess = r.delivery ? '有交付摘要' : r.prd ? '有 PRD' : r.brief ? '有决策单' : (r.rdd || r.arch) ? '有分析稿' : '只有调研或草稿';
  return r;
}

if (process.argv.includes('--selftest')) {
  const expect = { '已交付待验收': 'accept', '已交付开发，未上线': 'dev', '已交付开发,未上线': 'dev', '已完成': 'done', '已处理': 'done',
    '已处理（一次性排查或数据处理，无后续）': 'done', '搁置': 'hold', '待与业务澄清': 'doing', '决策单待确认': 'doing', '调研中': 'doing',
    '产出中': 'doing', '修改中': 'doing', '': 'none', '随便写的阶段': 'unknown' };
  let fail = 0;
  for (const [s, g] of Object.entries(expect)) if (groupOf(s) !== g) { fail++; console.log(`不符: "${s}" 期望 ${g} 实际 ${groupOf(s)}`); }
  const d = { kind: 'drafts', n: 1, last: 1, status: true, statusAt: 5, stage: '已交付待验收', next: '' }, p = { kind: 'prds', n: 1, last: 9, status: false, stage: '', next: '', prd: true };
  const m = merge('x', d, p);
  if (m.stage !== '已交付待验收' || m.group !== 'accept' || m.where !== 'drafts + prds') { fail++; console.log('不符: 合并后没有取到 drafts 一侧的阶段', m.stage, m.group); }
  console.log(`自测 ${Object.keys(expect).length + 1} 项，失败 ${fail}`); process.exit(fail ? 1 : 0);
}

const names = new Set([...fs.readdirSync(path.join(ROOT, 'drafts')), ...fs.readdirSync(path.join(ROOT, 'prds'))]);
const reqs = [...names].sort().map(n => { const d = scanSide('drafts', n), p = scanSide('prds', n); return d || p ? merge(n, d, p) : null; }).filter(Boolean);
const today = Date.now(), recent = r => (today - new Date(r.last).getTime()) / 864e5 <= 30;
const mark = b => (b ? '有' : '');
const byLast = (a, b) => b.last.localeCompare(a.last);

let md = `# 需求总览

> 本文件由 \`tools/req-index/build-index.cjs\` 生成，生成日期 ${day(today)}。不要手改，改了下次生成会被覆盖。
>
> - 同一个需求在 \`drafts/\`（工作底稿）和 \`prds/\`（正式交付物）里用同一个文件夹名，这里合并成一行。
> - 阶段来自各需求的 \`STATUS.md\`。没有状态记录的需求单独列在第二部分，那里只能按文件推断，不一定准。
> - "最后改动"是文件夹里最新一个文件的修改日期（不算 STATUS.md 自己）。

## 一、有状态记录的需求（${reqs.filter(r => r.status).length} 个）

`;
const row = r => `| [${r.name}](${r.link}) | ${r.where} | ${r.stage} | ${r.last} | ${r.next}${r.statusNote ? ' **' + r.statusNote + '**' : ''} |\n`;
const head = `| 需求 | 位置 | 阶段 | 最后改动 | 下一步 |\n|---|---|---|---|---|\n`;
for (const [key, title] of GROUPS) {
  const rows = reqs.filter(r => r.status && r.group === key).sort(byLast);
  if (!rows.length) continue;
  md += `### ${title}（${rows.length} 个）\n\n${head}${rows.map(row).join('')}\n`;
}
const odd = reqs.filter(r => r.status && r.group === 'unknown').sort(byLast);
if (odd.length) md += `### 阶段写法不在模板里的（${odd.length} 个）\n\n这些需求的 STATUS.md 里写的阶段不是模板里的选项，没法归类，请改成模板里的写法。\n\n${head}${odd.map(row).join('')}\n`;

const none = reqs.filter(r => !r.status).sort(byLast);
const noneRecent = none.filter(recent);
md += `## 二、没有状态记录的需求（${none.length} 个）

阶段不明。"现有文件"是按文件夹里有什么推断的，只说明做过什么，不代表现在做到哪。${noneRecent.length ? `其中 **${noneRecent.length} 个最近 30 天动过**，建议补上 STATUS.md。` : '最近 30 天都没有动过。'}

| 需求 | 位置 | 现有文件 | 最后改动 | 近 30 天动过 |
|---|---|---|---|---|
${none.map(r => `| [${r.name}](${r.link}) | ${r.where} | ${r.guess} | ${r.last} | ${recent(r) ? '**是**' : ''} |\n`).join('')}
## 三、各需求有哪些文件（${reqs.length} 个）

| 需求 | 位置 | 最后改动 | 文件数 | 决策单 | RDD | PRD | 架构 | Demo | 交付摘要 | 问题清单 | 状态记录 |
|---|---|---|---|---|---|---|---|---|---|---|---|
${reqs.map(r => `| [${r.name}](${r.link}) | ${r.where} | ${r.last} | ${r.n} | ${mark(r.brief)} | ${mark(r.rdd)} | ${mark(r.prd)} | ${mark(r.arch)} | ${mark(r.demo)} | ${mark(r.delivery)} | ${mark(r.issues)} | ${mark(r.status)} |\n`).join('')}`;

fs.writeFileSync(path.join(ROOT, '需求总览.md'), md);
const cnt = k => reqs.filter(r => r.status && r.group === k).length;
console.log(`已生成 需求总览.md：共 ${reqs.length} 个需求；推进中 ${cnt('doing')}，等你验收 ${cnt('accept')}，等开发上线 ${cnt('dev')}，搁置 ${cnt('hold')}，已结束 ${cnt('done')}，阶段写法不规范 ${odd.length}；没有状态记录 ${none.length}（其中近 30 天动过 ${noneRecent.length}）`);
