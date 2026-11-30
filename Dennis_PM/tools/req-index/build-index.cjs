// 生成需求总览：node Dennis_PM/tools/req-index/build-index.cjs
// 扫描 drafts/ 和 prds/，按文件夹里实际有什么文件列出每个需求的情况，写到 Dennis_PM/需求总览.md。
// 只读文件名和修改时间，不改任何需求文件。阶段优先取 STATUS.md 里写的；没有 STATUS.md 的只能按文件推断。
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const SKIP = new Set(['node_modules', '.git', 'demo-check', '__pycache__']);

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const day = t => new Date(t).toISOString().slice(0, 10);

function scan(kind) {
  const base = path.join(ROOT, kind), rows = [];
  for (const name of fs.readdirSync(base).sort()) {
    const dir = path.join(base, name);
    if (!fs.statSync(dir).isDirectory()) continue;
    const files = walk(dir), rel = files.map(f => path.relative(dir, f).replace(/\\/g, '/').toLowerCase());
    const has = re => rel.some(r => re.test(r));
    const work = files.filter(f => path.basename(f) !== 'STATUS.md'); // 状态记录自己的改动不算
    const last = work.length ? Math.max(...work.map(f => fs.statSync(f).mtimeMs)) : fs.statSync(dir).mtimeMs;
    let stage = '', next = '';
    const st = path.join(dir, 'STATUS.md');
    if (fs.existsSync(st)) {
      const s = fs.readFileSync(st, 'utf8');
      stage = (s.match(/\|\s*当前阶段\s*\|\s*([^|\n]+)\|/) || [])[1] || '';
      next = ((s.split(/^## 下一步\s*$/m)[1] || '').trim().split('\n')[0] || '').slice(0, 60);
    }
    rows.push({
      kind, name, date: (name.match(/^\d{4}-\d{2}-\d{2}/) || [''])[0], last: day(last), n: files.length,
      status: fs.existsSync(st), stage: stage.trim(), next,
      brief: has(/decision-brief/), rdd: has(/rdd/), prd: has(/prd[^/]*\.md$/), arch: has(/architecture/),
      demo: has(/(^|\/)demo\/.*\.html$|demo[^/]*\.html$/), delivery: has(/delivery/), issues: has(/issue-log|issues-/),
    });
  }
  return rows;
}

const drafts = scan('drafts'), prds = scan('prds');
const prdNames = new Set(prds.map(r => r.name));
const today = Date.now(), recent = r => (today - new Date(r.last).getTime()) / 864e5 <= 30;
const mark = b => (b ? '有' : '');

// 按文件推断阶段（没有 STATUS.md 时用，仅供参考）
function guess(r, pair) {
  if (r.stage) return r.stage;
  const any = k => r[k] || (pair && pair[k]);
  if (any('delivery')) return '推断：已交付';
  if (any('prd')) return '推断：有 PRD';
  if (r.brief) return '推断：有决策单';
  if (r.rdd || r.arch) return '推断：有分析稿';
  return '推断：只有调研或草稿';
}

let md = `# 需求总览

> 本文件由 \`tools/req-index/build-index.cjs\` 生成，生成日期 ${day(today)}。不要手改，改了下次生成会被覆盖。
>
> - "阶段"优先取各需求 \`STATUS.md\` 里写的；标"推断"的是没有 STATUS.md、只按文件夹里有什么文件猜的，不一定准。
> - "最后改动"是文件夹里最新一个文件的修改日期。
> - 流程说明见 \`AGENT.MD\`；一个需求的工作底稿在 \`drafts/\`，正式交付物在 \`prds/\`。

## 一、最近 30 天动过的需求

`;
const active = [...drafts.filter(recent), ...prds.filter(r => recent(r) && !drafts.some(d => d.name === r.name && recent(d)))]
  .sort((a, b) => b.last.localeCompare(a.last));
// 按阶段分三组，先看要推进的
const groupOf = st => (/已处理|已完成|搁置/.test(st) ? 2 : /已交付/.test(st) ? 1 : 0);
const groups = [['要你或业务方推进的', []], ['已交给开发，等上线', []], ['已结束', []]];
for (const r of active) {
  const pair = r.kind === 'drafts' ? prds.find(p => p.name === r.name) : drafts.find(p => p.name === r.name);
  r._where = pair ? 'drafts + prds' : r.kind;
  r._stage = guess(r, pair);
  groups[groupOf(r._stage)][1].push(r);
}
for (const [title, rows] of groups) {
  if (!rows.length) continue;
  md += `### ${title}（${rows.length} 个）\n\n| 需求文件夹 | 位置 | 阶段 | 最后改动 | 状态记录 | 下一步 |\n|---|---|---|---|---|---|\n`;
  for (const r of rows) md += `| [${r.name}](${r.kind}/${r.name}/) | ${r._where} | ${r._stage} | ${r.last} | ${r.status ? '有' : '**缺**'} | ${r.next} |\n`;
  md += '\n';
}

const table = (rows, title, note) => {
  let s = `\n## ${title}\n\n${note}\n\n| 需求文件夹 | 最后改动 | 文件数 | 决策单 | RDD | PRD | 架构 | Demo | 交付摘要 | 问题清单 | 状态记录 |\n|---|---|---|---|---|---|---|---|---|---|---|\n`;
  for (const r of rows) s += `| [${r.name}](${r.kind}/${r.name}/) | ${r.last} | ${r.n} | ${mark(r.brief)} | ${mark(r.rdd)} | ${mark(r.prd)} | ${mark(r.arch)} | ${mark(r.demo)} | ${mark(r.delivery)} | ${mark(r.issues)} | ${mark(r.status)} |\n`;
  return s;
};
md += table(prds, `二、正式交付物 prds/（${prds.length} 个）`, '每列表示文件夹里有没有这类文件。');
md += table(drafts, `三、工作底稿 drafts/（${drafts.length} 个）`, `其中 ${drafts.filter(d => prdNames.has(d.name)).length} 个在 prds/ 里有同名文件夹。其余的要么还没做到交付，要么交付物用了不同的文件夹名。`);

fs.writeFileSync(path.join(ROOT, '需求总览.md'), md);
console.log(`已生成 需求总览.md：近 30 天活跃 ${active.length} 个（其中缺状态记录 ${active.filter(r => !r.status).length} 个），prds ${prds.length} 个，drafts ${drafts.length} 个`);
