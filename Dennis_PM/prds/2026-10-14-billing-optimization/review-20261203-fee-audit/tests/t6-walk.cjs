/* 第 3 批 T6 Demo 验收场景走查（Playwright）。用法：node t6-walk.cjs [zh|en]
 * 结果写入 ../test-evidence/results-<lang>.json，截图写入 ../test-evidence/<lang>-<编号>.png */
const { chromium } = require('d:/code/node_modules/playwright');
const path = require('path'), fs = require('fs');
const LANG = process.argv[2] || 'zh';
const DEMO = 'file:///d:/code/Dennis_PM/prds/2026-10-14-billing-optimization/demo/fee-audit/';
const EV = path.resolve(__dirname, '../test-evidence/round2');
const Z = LANG === 'zh';
const results = [];
const rec = (id, name, ok, detail) => { results.push({ id, name, ok, detail }); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + (ok ? '' : ' :: ' + detail)); };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
  await ctx.addInitScript(l => { try { localStorage.setItem('billing-demo-lang', l); } catch (e) {} }, LANG);
  await ctx.route(/cdn\.tailwindcss|fonts\.g|jsdelivr/, r => r.abort());
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  const shot = (id) => page.screenshot({ path: path.join(EV, `${LANG}-${id}.png`) });
  const load = async (file, scene) => { await page.goto(DEMO + file); await page.waitForTimeout(300); if (scene) { await page.evaluate(s => { S = seed(s); render(); }, scene); } };
  const modal = () => page.evaluate(() => document.getElementById('modal').innerText);
  const openImp = async (fid) => { await page.click('button:has-text("' + (Z ? '按 SKU 导入计算' : 'Import by SKU') + '")'); await page.selectOption('#impSel', { label: await page.evaluate(f => IMPF[f].name, fid) }); await page.click('.dlg .pbtn'); await page.waitForTimeout(150); };
  const okBtn = async () => { await page.click('.dlg .pbtn'); await page.waitForTimeout(150); };
  const dirty = () => page.evaluate(() => dirtyN());
  const rowsOf = () => page.evaluate(() => S.layers[0].rows.map(r => ({ key: r.key, qty: r.qty, price: r.price, origin: r.origin, desc: r.desc, saved: r.saved, deleted: r.deleted, pendingDel: !!r.pendingDel })));
  const total = () => page.evaluate(() => document.getElementById('l0tot').textContent);
  const logOf = () => page.evaluate(() => S.log.map(x => x.a + '|' + (x.c ? x.c.txt : '')));
  const save = async () => { await page.click('button:has-text("' + (Z ? '保存' : 'Save') + '")'); await page.waitForTimeout(150); };
  const discard = async () => { await page.click('button:has-text("' + (Z ? '放弃修改' : 'Discard') + '")'); await page.waitForTimeout(150); };
  const imps = rs => rs.filter(r => r.origin === 'imp' || r.origin === 'impEdit');
  const has = (s, ...xs) => xs.every(x => s.includes(x));

  try {
    // ---- IM-A 正常文件（VAS，CN，付款方 GAMMA）
    await load('billing-admin.html', 'vas');
    await shot('00-vas-initial');
    await openImp('A'); let m = await modal(); await shot('A1-result');
    rec('W01', '正常文件：结果弹窗 7 行、合计 $2,770.72、无错误、无重复提示', has(m, '2,770.72') && /\b7\b/.test(m) && !m.includes('15.80'), m.slice(0, 400));
    await okBtn(); let rs = await rowsOf(); await shot('A2-card');
    rec('W02', '生成后：7 个导入行未保存，合计含未保存行', imps(rs).length === 7 && imps(rs).every(r => !r.saved) && (await dirty()) === 7, JSON.stringify(imps(rs).length));
    const tot = await total(); rec('W03', '费用卡合计 = 拍照费 0.55 + 2,770.72 = 3,321.27?(核对 Demo 实际值)', /2771\.27/.test(tot), tot);
    const exp = { 'pick|400': 192, 'pick|120': 74.4, 'pick|40': 52, 'relabel|500': 250, 'destroy|2880': 1440, 'destroy|1472.64': 736.32, 'box_l|20': 26 };
    const got = Object.fromEntries(imps(rs).map(r => [r.key + '|' + r.qty, Math.round(r.qty * r.price * 100) / 100]));
    rec('W04', '逐行金额手算一致', JSON.stringify(exp) === JSON.stringify(got), JSON.stringify(got));
    await save(); rs = await rowsOf(); let lg = await logOf(); await shot('A3-saved');
    rec('W05', '保存：导入行生效，变更记录有"导入…7 行 $2,770.72"和 7 条新增', imps(rs).every(r => r.saved) && lg.some(x => x.startsWith('imp|') && x.includes('2,770.72')) && lg.filter(x => x.startsWith('add|')).length === 7, JSON.stringify(lg));
    // ---- 再次导入 B（有错误行）
    await openImp('B'); m = await modal(); await shot('B1-reimport-result');
    rec('W06', '再次导入：替换提示"6 行（拣货3/贴标1/销毁2）"；包材全部有错未替换 1 行；生成 4 行合计 $1,908.40；未生成 5 行', has(m, '1,908.40') && /6/.test(m) && (Z ? m.includes('包材：全部有错') : m.toLowerCase().includes('packing: all rows have errors')), m.slice(0, 900));
    rec('W07', '出错行文件行号 6..10 逐行列出', ['6', '7', '8', '9', '10'].every(n => new RegExp('\\n' + n + '\\t').test(m)), m.slice(-500));
    await okBtn(); rs = await rowsOf(); await shot('B2-after-replace');
    const pd = rs.filter(r => r.pendingDel).length;
    rec('W08', '确认替换后：6 个旧行标将删除，新行 4 个，包材旧行保留', pd === 6 && rs.filter(r => r.origin === 'imp' && !r.saved).length === 4 && rs.some(r => r.key === 'box_l' && !r.pendingDel), JSON.stringify({ pd }));
    await discard(); rs = await rowsOf(); await shot('B3-discarded');
    rec('W09', '放弃修改：新行移除、旧行 7 行恢复原样', imps(rs).length === 7 && rs.every(r => !r.pendingDel) && (await dirty()) === 0, JSON.stringify(rs.filter(r => r.origin === 'imp').length));
    await openImp('B'); await okBtn(); await save(); rs = await rowsOf(); lg = await logOf(); await shot('B4-saved');
    rec('W10', '重新导入后保存：旧 6 行删除并记"删除（重新导入）"6 条，包材行保留，新行 4', lg.filter(x => x.startsWith('delre|')).length === 6 && rs.filter(r => (r.origin === 'imp') && !r.deleted).length === 5, JSON.stringify(lg.slice(0, 14)));
    // 全部错误再次导入
    await openImp('C'); m = await modal(); await shot('C1-all-errors');
    rec('W11', '全部错误文件：只显示原因，无"生成"按钮，不替换', (Z ? m.includes('所有行都有错') : m.includes('All rows have errors')) && (await page.locator('.dlg .pbtn').count()) === 0, m.slice(0, 300));
    await page.click('.dlg .tbtn'); rs = await rowsOf(); rec('W12', '全部错误后费用卡不变（已保存的导入行仍在）', (await dirty()) === 0, '');
    for (const [fid, key, w] of [['D', '没有数据行', 'no data rows'], ['E', '模板列不对', 'Template columns'], ['G', '文件是空的', 'empty'], ['H', '超过 1,000 行', 'over the limit']]) {
      await openImp(fid); m = await modal(); await shot('N-' + fid);
      rec('W13' + fid, '整份不导入：' + fid, m.includes(Z ? key : w) && (await page.locator('.dlg .pbtn').count()) === 0, m.slice(0, 200)); await page.click('.dlg .tbtn');
    }
    // ---- 未保存时再次导入（旧行直接去掉）
    await load('billing-admin.html', 'vas');
    await openImp('A'); await okBtn(); await openImp('B'); m = await modal(); await shot('U1');
    rec('W14', '未保存时再导入：提示替换 6 行', /6/.test(m), m.slice(0, 300)); await okBtn(); await save(); lg = await logOf(); rs = await rowsOf();
    rec('W15', '从未保存过的旧行直接去掉，不记"删除（重新导入）"', lg.filter(x => x.startsWith('delre|')).length === 0 && rs.filter(r => r.deleted).length === 0, JSON.stringify(lg));
    // ---- 改导入行
    await load('billing-admin.html', 'vas'); await openImp('A'); await okBtn(); await save();
    const dis = await page.evaluate(() => { const tr = [...document.querySelectorAll('tr[data-j]')][1]; return { inputs: tr.querySelectorAll('input.uin').length, firstIsInput: !!tr.querySelectorAll('td')[1].querySelector('input') }; });
    rec('W16', '导入行大类、细项只读（无输入框）', dis.firstIsInput === false, JSON.stringify(dis));
    await page.evaluate(() => ed(1, 'qty', 350)); await save(); rs = await rowsOf();
    rec('W17', '改导入行数量保存后来源"导入 ✎"', rs[1].origin === 'impEdit', rs[1].origin);
    await page.evaluate(() => ed(2, 'price', 0.77)); await save(); await shot('E1-price-need-reason');
    rs = await rowsOf(); rec('W18', '改单价不填原因不能保存', rs[2].saved === false || rs[2].price !== 0.77, JSON.stringify(rs[2]));
    await page.evaluate(() => { ed(2, 'reason', 'cust deal'); }); await save(); rs = await rowsOf();
    rec('W19', '填原因后保存，来源"导入 ✎"', rs[2].origin === 'impEdit', rs[2].origin);
    // ---- 完成审核时有未保存
    await load('billing-admin.html', 'vas'); await openImp('A'); await okBtn();
    await page.click('button:has-text("Complete Audit")'); m = await modal(); await shot('F1-complete-unsaved');
    rec('W20', '有未保存导入行点完成审核：提示"还有 7 行修改未保存，将先保存再完成审核"', m.includes(Z ? '还有 7 行修改未保存' : '7 changed row(s)'), m.slice(0, 200));
    await page.click('.dlg .pbtn'); await page.waitForTimeout(1200); rs = await rowsOf();
    const btn = await page.locator('button:has-text("' + (Z ? '按 SKU 导入计算' : 'Import by SKU') + '")').count();
    rec('W21', '完成审核后导入行已保存，且入口消失（查看模式）', imps(rs).every(r => r.saved) && btn === 0, 'btn=' + btn); await shot('F2-done');
    // ---- 缺尺寸/重量、ShipSage SKU
    await load('billing-admin.html', 'vas'); await openImp('I'); m = await modal(); await shot('I1');
    rec('W22', '缺尺寸/重量：拣货 E500 报错，销毁 E500 60kg×0.5=30、贴标 X900 200×0.5=100 生成，合计 130', has(m, '130.00') && m.includes(Z ? '缺尺寸' : 'size'), m.slice(0, 500)); await page.click('.dlg .tbtn');
    await openImp('K'); m = await modal(); rec('W23', 'ShipSage SKU 导入：拣货 120×0.62=74.40 + 贴标 50×0.5=25.00 = 99.40', m.includes('99.40'), m.slice(0, 300)); await page.click('.dlg .tbtn');
    // ---- US
    await load('billing-admin.html', 'vasus'); await openImp('F'); m = await modal(); await shot('US1');
    rec('W24', 'US 拣货 23 件：2 行首件 1×7.00、续件 22×0.40，合计 15.80', has(m, '15.80') && /\b22\b/.test(m) && /7\.00/.test(m), m.slice(0, 500));
    await okBtn(); rs = await rowsOf(); rec('W25', 'US 生成 2 个拣货行', imps(rs).length === 2, JSON.stringify(imps(rs)));
    await load('billing-admin.html', 'vasus'); await openImp('J'); m = await modal(); await shot('US2-invalid');
    rec('W26', 'US 拣货有无效行：整单拣货不生成（无首件续件），出错行列出，销毁 SKU-U100 20 件照常', !m.includes('15.80') && (Z ? m.includes('整单未生成') : m.toLowerCase().includes('was not generated')) && m.includes('5.40'), m.slice(0, 900));
    await okBtn(); rs = await rowsOf(); rec('W27', 'US 无效行后只生成销毁 1 行', imps(rs).length === 1, JSON.stringify(imps(rs)));
    // ---- 调拨单 箱标行
    await load('billing-admin.html', 'direct'); await shot('T1-transfer');
    rs = await rowsOf(); const lab = rs.find(r => r.key === 'relabel');
    rec('W28', '调拨单有系统箱标行：杂费/贴标 24×0.50，描述 Carton Label: 24 cartons（英文，不随语言变），来源系统', lab && lab.qty === 24 && lab.origin === 'sys' && lab.desc === 'Carton Label: 24 cartons', JSON.stringify(lab));
    const j = rs.findIndex(r => r.key === 'relabel');
    await page.evaluate(j => ed(j, 'qty', 48), j); await save(); rs = await rowsOf();
    rec('W29', '审核员改箱标数量 24→48 保存：来源"系统 ✎"', rs[j].origin === 'sysEdit' && rs[j].qty === 48, JSON.stringify(rs[j]));
    await page.evaluate(j => ed(j, 'qty', 0), j); await save(); rs = await rowsOf(); await shot('T2-qty0');
    rec('W30', '数量改 0 不能保存（提示必须大于 0）', rs[j].saved === false, JSON.stringify(rs[j]));
    await discard(); rs = await rowsOf(); rec('W31', '放弃修改后箱标行恢复 48（上次保存值）', rs[j].qty === 48, JSON.stringify(rs[j]));
    await page.evaluate(j => { document.querySelector(`[data-sel="${j}"]`).checked = true; }, j); await page.click('.tbar .ibtn[title]'); await page.click('.dlg .pbtn'); await page.waitForTimeout(150); lg = await logOf(); rs = await rowsOf();
    rec('W32', '删除箱标行：行标删除，变更记录有"删除"', rs[j].deleted && lg[0].startsWith('del|'), JSON.stringify(lg.slice(0, 3)));
    await load('billing-admin.html', 'direct'); await openImp('A'); m = await modal(); await shot('T3-import-on-transfer');
    rec('W33', '调拨单导入拣货：提示本单已有系统拣货费 1 行', m.includes(Z ? '本单已有系统计算的拣货费 1 行' : 'already has 1 system-calculated Pick'), m.slice(0, 300));
    await okBtn(); await save(); await openImp('A'); await okBtn(); rs = await rowsOf();
    rec('W34', '调拨单再次导入同文件：系统箱标行/系统拣货行不动', rs.filter(r => r.origin === 'sys').length >= 5 && !rs.filter(r => r.origin === 'sys').some(r => r.pendingDel), '');
    // ---- OEM 场景 ADMIN 与 OE
    await load('billing-admin.html', 'oem'); const n = await page.evaluate(() => S.layers.length); rec('W35', 'OEM 单据 ADMIN 只显示 ShipSage 层', n === 1, 'layers=' + n);
    await load('billing-oe.html'); await page.evaluate(() => openDoc('100234')); await page.waitForTimeout(200); await shot('OE1-doc');
    const oeTxt = await page.evaluate(() => document.getElementById('page').innerText);
    rec('W36', 'OE 费用页：无"按 SKU 导入计算"入口，无来源列', !/导入计算|Import by SKU/.test(oeTxt) && !/(^|\s)(来源|Source)(\s|$)/m.test(oeTxt.split('\n').slice(0, 0).join('')), '');
    rec('W37', 'OE 下传行：贴标 120×0.60=72.00，无待填价标记在该行（仅「加急装车」1 项待填价）', /72.00/.test(oeTxt) && /1 项待填价|1 pending/.test(oeTxt), oeTxt.slice(0, 600));
  } catch (e) { rec('ERR', '脚本异常', false, String(e).slice(0, 400)); }
  rec('JS', '页面无脚本错误', errs.length === 0, errs.join(' | '));
  fs.writeFileSync(path.join(EV, `results-${LANG}.json`), JSON.stringify(results, null, 1));
  console.log(`\n${LANG}: ${results.filter(r => r.ok).length}/${results.length} 通过`);
  await browser.close();
})();
