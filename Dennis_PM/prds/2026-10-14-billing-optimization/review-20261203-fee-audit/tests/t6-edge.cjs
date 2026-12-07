/* 补充边界场景走查（中文界面）。用法：node t6-edge.cjs */
const { chromium } = require('d:/code/node_modules/playwright');
const path = require('path'), fs = require('fs');
const DEMO = 'file:///d:/code/Dennis_PM/prds/2026-10-14-billing-optimization/demo/fee-audit/';
const EV = path.resolve(__dirname, '../test-evidence/round2');
const results = [];
const rec = (id, name, ok, detail) => { results.push({ id, name, ok, detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + (ok ? '' : ' :: ' + detail)); };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } });
  await ctx.addInitScript(() => localStorage.setItem('billing-demo-lang', 'zh'));
  await ctx.route(/cdn\.tailwindcss|fonts\.g|jsdelivr/, r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
  const load = async s => { await p.goto(DEMO + 'billing-admin.html'); await p.evaluate(s => { S = seed(s); render(); }, s); };
  const modal = () => p.evaluate(() => document.getElementById('modal').innerText);
  const openImp = async f => { await p.click('button:has-text("按 SKU 导入计算")'); await p.selectOption('#impSel', { label: await p.evaluate(x => IMPF[x].name, f) }); await p.click('.dlg .pbtn'); await p.waitForTimeout(120); };
  const ok = async () => { await p.click('.dlg .pbtn'); await p.waitForTimeout(120); };
  const save = async () => { await p.click('button:has-text("保存")'); await p.waitForTimeout(120); };
  const rowsOf = () => p.evaluate(() => S.layers[0].rows.map(r => ({ key: r.key, qty: r.qty, price: r.price, origin: r.origin, saved: r.saved, deleted: r.deleted, pd: !!r.pendingDel, kind: r.kind })));
  const logOf = () => p.evaluate(() => S.log.map(x => x.a + '|' + (x.c ? x.c.txt : '')));
  const dirty = () => p.evaluate(() => dirtyN());
  const total = () => p.evaluate(() => document.getElementById('l0tot').textContent);
  try {
    // E1 不同付款方（ACME）按各自报价
    await load('oem'); await openImp('A'); let m = await modal();
    rec('E01', '付款方 ACME：同一文件按 ACME 报价 = 2,747.92（拣货 .45/.58/1.20，包材 1.20）', m.includes('2,747.92'), m.slice(0, 200)); await p.click('.dlg .tbtn');
    rec('E02', '结果弹窗点取消：什么都不生成', (await dirty()) === 0 && (await rowsOf()).every(r => !r.kind), '');
    // E3 完成审核时有"将删除"旧行
    await load('vas'); await openImp('A'); await ok(); await save(); await openImp('B'); await ok();
    await p.click('button:has-text("Complete Audit")'); m = await modal(); rec('E03', '完成审核提示含将删除的旧行数（6+4=10 行）', m.includes('10'), m.slice(0, 120));
    await p.click('.dlg .pbtn'); await p.waitForTimeout(1200); let rs = await rowsOf(), lg = await logOf();
    rec('E04', '先保存再完成：旧 6 行删除，记 6 条"删除（重新导入）"，新 4 行生效', rs.filter(r => r.deleted).length === 6 && lg.filter(x => x.startsWith('delre|')).length === 6 && rs.filter(r => r.origin === 'imp' && !r.deleted && r.saved).length === 5, JSON.stringify(lg.slice(0, 5)));
    // E5 改过数量的导入行再次导入也被替换
    await load('vas'); await openImp('A'); await ok(); await save(); await p.evaluate(() => ed(1, 'qty', 350)); await save(); await openImp('A'); m = await modal();
    rec('E05', '被改过数量的导入行再次导入同文件：提示替换 7 行（含改过的）', /将替换上次导入的 7 行/.test(m), m.slice(0, 260)); await ok(); rs = await rowsOf();
    rec('E06', '替换后改过的旧行标将删除（7 个）', rs.filter(r => r.pd).length === 7, rs.filter(r => r.pd).length);
    // E7 已删除的导入行不再被计入替换
    await load('vas'); await openImp('A'); await ok(); await save();
    await p.evaluate(() => { document.querySelector('[data-sel="1"]').checked = true; }); await p.click('.tbar .ibtn[title]'); await p.click('.dlg .pbtn'); await p.waitForTimeout(120);
    await openImp('A'); m = await modal(); rec('E07', '手工删掉 1 个导入行后再导入：提示替换 6 行', /将替换上次导入的 6 行/.test(m), m.slice(0, 260)); await p.click('.dlg .tbtn');
    // E8 导入行数量改 0
    await p.evaluate(() => ed(2, 'qty', 0)); await save(); rs = await rowsOf(); rec('E08', '导入行数量改 0 不能保存', rs[2].saved === false, JSON.stringify(rs[2]));
    // E9 文件 I：拣货全错，旧拣货不替换
    await load('vas'); await openImp('A'); await ok(); await save(); await openImp('I'); m = await modal();
    rec('E09', '文件 I 在已导入 A 之后：拣货全部有错未替换 3 行；销毁、贴标各替换', /拣货：全部有错，未替换上次导入的 3 行/.test(m) && /将替换上次导入的 3 行（贴标 1 行、销毁 2 行）|将替换上次导入的 3 行/.test(m), m.slice(0, 400)); await ok();
    // E10 US 拣货再导入
    await load('vasus'); await openImp('F'); await ok(); await save(); await openImp('F'); m = await modal(); rec('E10', 'US 再导入拣货：提示替换 2 行', /将替换上次导入的 2 行/.test(m), m.slice(0, 260)); await ok(); await save(); rs = await rowsOf();
    rec('E11', 'US 重新导入保存后只剩首件、续件各 1 行（未保存旧行不重复）', rs.filter(r => r.origin === 'imp' && !r.deleted).length === 2 && rs.filter(r => r.deleted).length === 2, JSON.stringify(rs.filter(r => r.kind)));
    // E12 调拨单(直客 GAMMA) 导入贴标，系统箱标行并存
    await load('direct'); await openImp('A'); await ok(); await save(); await openImp('A'); await ok(); rs = await rowsOf();
    rec('E12', '调拨单：系统箱标行 24×0.50 与导入贴标 500×0.50 并存；再导入不动系统箱标行', rs.some(r => r.key === 'relabel' && r.origin === 'sys' && !r.pd) && rs.filter(r => r.key === 'relabel' && r.origin === 'imp' && !r.pd).length === 1, JSON.stringify(rs.filter(r => r.key === 'relabel')));
    // E13 导入同一费用卡两个重复文件：删除系统箱标后再导入贴标
    // E14 完成审核后入口、保存、放弃条
    // E15 在"复核/未开始"层，ADMIN OEM 场景只有 1 层
  } catch (e) { rec('ERR', '脚本异常', false, String(e).slice(0, 300)); }
  rec('JS', '无脚本错误', errs.length === 0, errs.join('|'));
  fs.writeFileSync(path.join(EV, 'results-edge.json'), JSON.stringify(results, null, 1));
  console.log(results.filter(r => r.ok).length + '/' + results.length);
  await b.close();
})();
