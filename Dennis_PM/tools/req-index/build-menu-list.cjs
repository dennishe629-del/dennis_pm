// 从菜单表导出的结果生成 context/ShipSage系统功能菜单清单.md
//
// 用法：
//   1. 先导出菜单树（只读查询，SQL 见 docs/核查记录-20261130/04-业务背景资料context.md 的 SQL-6），
//      结果存成制表符分隔的文件，列顺序：端ID、菜单ID、层级、类型、是否停用、是否删除、路径、中文名、地址、创建时间
//   2. node Dennis_PM/tools/req-index/build-menu-list.cjs <导出文件> [数据日期，如 2026-11-30]
//
// 只列"启用、未删除、自己和上级都没停用"的菜单。菜单存在不等于每个客户都看得到，那取决于角色授权。
const fs = require('fs'), path = require('path');
const [, , tsv, dataDate] = process.argv;
if (!tsv) { console.error('缺少导出文件路径'); process.exit(1); }
const ROOT = path.resolve(__dirname, '../..');
const APPS = { 830: ['OMS', '直客自助'], 879: ['ADMIN', '内部运营'], 1672: ['OE', 'OEM 合作方门户'], 915: ['WMS', '仓库作业'], 1503: ['WMS PDA', '仓库手持端'], 1238: ['BI', '数据分析'], 2017: ['VDM', '供应商管理'], 2051: ['SCM', '供应链管理'], 1948: ['LAB', '内部实验室工具'] };
const ORDER = [830, 879, 1672, 915, 1503, 1238, 2017, 2051, 1948];
const NEW_SINCE = '2026-03-17';

const rows = fs.readFileSync(tsv, 'utf8').split(/\r?\n/).filter(Boolean).map(l => {
  const c = l.split('\t');
  return { app: +c[0], id: +c[1], level: +c[2], type: +c[3], dis: +c[4], del: +c[5], path: c[6] || '', zh: c[7] || '', url: c[8] || '', created: (c[9] || '').slice(0, 10) };
}).filter(r => r.type === 1 && !r.dis && !r.del);

let md = `# ShipSage 系统功能菜单清单

> 本文件由 \`tools/req-index/build-menu-list.cjs\` 按菜单表生成，数据日期 ${dataDate || '未注明'}。不要手改，要更新就重新导出再生成。
>
> - 只列启用中的菜单（自己和上级都没停用、没删除）。**菜单存在不等于每个客户都看得到**，那取决于角色授权。
> - 用途：判断一个需求是新功能，还是现有功能的优化。名字对不上时，到 \`app.gaatu.com/client/ShipSage/pages/\` 下找对应页面。
> - 标 **新** 的是 ${NEW_SINCE} 之后创建的菜单。
> - **4PL Lite 没有菜单入口**，只有一张"客户 × 仓"名单表。ADMIN 和 WMS 里的"4PL"是 2023 年的合作仓链路，不是 4PL Lite。
> - **POD 的上架在 PrintSage**（独立站点，不在这张菜单表里）。OMS 的 POD 菜单是指向 PrintSage 的外链。

`;
let total = 0;
for (const appId of ORDER) {
  const [name, who] = APPS[appId];
  const list = rows.filter(r => r.app === appId && r.id !== appId);
  if (!list.length) continue;
  total += list.length;
  md += `## ${name}（${who}）\n\n`;
  // 路径形如 "OMS > Orders > All Orders"，去掉第一段端名后按第一级分组
  const groups = new Map();
  for (const r of list) {
    const segs = r.path.split(' > ').slice(1);
    if (!segs.length) continue;
    const top = segs[0];
    if (!groups.has(top)) groups.set(top, { self: null, items: [] });
    if (segs.length === 1) groups.get(top).self = r; else groups.get(top).items.push({ r, label: segs.slice(1).join(' › ') });
  }
  for (const [top, g] of groups) {
    const s = g.self;
    const mark = s && s.created > NEW_SINCE ? ' **新**' : '';
    const zh = s && s.zh && s.zh !== top ? `（${s.zh}）` : '';
    if (!g.items.length) { md += `- **${top}**${zh}${mark}\n`; continue; }
    md += `- **${top}**${zh}${mark}\n`;
    for (const { r, label } of g.items) md += `  - ${label}${r.zh && r.zh !== label.split(' › ').pop() ? `（${r.zh}）` : ''}${r.created > NEW_SINCE ? ' **新**' : ''}\n`;
  }
  md += '\n';
}
fs.writeFileSync(path.join(ROOT, 'context/ShipSage系统功能菜单清单.md'), md);
console.log(`已生成菜单清单：${total} 个启用菜单，其中 ${NEW_SINCE} 之后新增 ${rows.filter(r => r.created > NEW_SINCE).length} 个`);
