/* 第 1 轮修复后的回归与复验（Demo）。用法：node t6-r2.cjs [zh|en]。结果：../test-evidence/round2/results-r2-<lang>.json */
const { chromium } = require('d:/code/node_modules/playwright');
const path = require('path'), fs = require('fs');
const LANG = process.argv[2] || 'zh'; const Z = LANG === 'zh';
const DEMO = 'file:///d:/code/Dennis_PM/prds/2026-10-14-billing-optimization/demo/fee-audit/';
const EV = path.resolve(__dirname, '../test-evidence/round2');
const results = []; const rec = (id, name, ok, d) => { results.push({ id, name, ok, d }); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + name + (ok ? '' : ' :: ' + d)); };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } });
  await ctx.addInitScript(l => localStorage.setItem('billing-demo-lang', l), LANG);
  await ctx.route(/cdn\.tailwindcss|fonts\.g|jsdelivr/, r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
  const load = async (f, s) => { await p.goto(DEMO + f); await p.waitForTimeout(300); if (s) await p.evaluate(s => { S = seed(s); render(); }, s); };
  const modal = () => p.evaluate(() => document.getElementById('modal').innerText);
  const IMP = Z ? '按 SKU 导入计算' : 'Import by SKU';
  const open = async name => { await p.click('button:has-text("' + IMP + '")'); await p.selectOption('#impSel', { label: name }); await p.click('.dlg .pbtn'); await p.waitForTimeout(150); };
  const gen = async () => { await p.click('.dlg .pbtn'); await p.waitForTimeout(150); };
  const rows = () => p.evaluate(() => S.layers[0].rows.filter(r => r.origin === 'imp').map(r => ({ key: r.key, qty: r.qty, price: r.price, desc: r.desc, amt: Math.round(r.qty * r.price * 100) / 100 })));
  const norm = s => s.replace(/\s+/g, ' ');
  const shot = n => p.screenshot({ path: path.join(EV, `${LANG}-r2-${n}.png`) });
  const sum = rs => Math.round(rs.reduce((a, r) => a + r.amt, 0) * 100) / 100;
  try {
    // 选项只显示文件名
    await load('billing-admin.html', 'vas'); await p.click('button:has-text("' + IMP + '")'); await shot('dialog');
    const opts = await p.evaluate(() => [...document.querySelectorAll('#impSel option')].map(o => o.textContent));
    rec('R01', 'T3-11 示例文件下拉只显示文件名', opts.every(o => /^sku-import-[\w-]+\.xlsx$/.test(o)) && opts.length === 14, JSON.stringify(opts)); await p.evaluate(() => closeDlg());
    // 英文表头 L
    await open('sku-import-english.xlsx'); let m = norm(await modal()); await gen(); let rs = await rows();
    rec('R02', 'T3-05 英文表头+英文费用：4 行合计 137.40（拣货 4.80、销毁 120.00、贴标 10.00、包材 2.60）', sum(rs) === 137.4 && rs.length === 4, JSON.stringify(rs));
    const descs = rs.map(r => r.desc);
    rec('R03', 'A-10 导入行描述为英文固定格式', descs.includes('Pick & Pack; SKU: SKU-A100; Qty: 10; Billed Weight: 0.35 kg') && descs.includes('Disposal; SKU: SKU-D200; Qty: 100; Unit Weight: 2.40 kg') && descs.includes('Label; SKU: SKU-A100; Qty: 20') && descs.includes('Packing Material: Carton L; Qty: 2'), JSON.stringify(descs));
    // 格式 M
    await load('billing-admin.html', 'vas'); await open('sku-import-formats.xlsx'); m = await modal(); await shot('formats');
    const errRows = m.split('\n').filter(l => /^\d/.test(l)).map(l => l.split('\t'));
    rec('R04', 'T3-08/T3-07/T3-03 formats：生成 2 行合计 14.80；5 个出错行；合并行显示"7、9"；小写带空格 SKU 可导入', /14\.80/.test(m) && /7、9|7, 9/.test(m) && /99,999/.test(m) && !/\n-\t/.test(m) && (m.match(/\n\d[\d、, ]*\t/g) || []).length === 5, m.slice(0, 900));
    rec('R05', 'A-12 重量过小行出错（销毁 SKU-T001 ×1）', /重量过小，金额为 0|too small|0\.00/.test(m), m.slice(0, 900));
    await p.click('.dlg .pbtn'); rs = await rows(); rec('R06', 'formats 生成行：拣货 10×0.48 + 贴标 20×0.50 = 14.80', sum(rs) === 14.8 && rs.length === 2, JSON.stringify(rs));
    // CN 装箱标准 N
    await load('billing-admin.html', 'vas'); await open('sku-import-carton-standard.xlsx'); m = await modal(); await shot('carton-cn'); await gen(); rs = await rows();
    rec('R07', 'T3-05/A-14 CN 装箱标准：整箱 2×1.30、零头 1×0.85；SKU-P200 箱重缺失出错', rs.length === 2 && rs.some(r => r.qty === 2 && r.price === 1.3) && rs.some(r => r.qty === 1 && r.price === 0.85) && /P200/.test(m), JSON.stringify(rs) + m.slice(0, 300));
    rec('R08', '装箱行描述英文', rs.some(r => r.desc.includes('Qty: 2 cartons (12 pcs per carton)')) && rs.some(r => r.desc.includes('Qty: 6 pcs (loose)')), JSON.stringify(rs.map(r => r.desc)));
    // 多商品 S
    await load('billing-admin.html', 'vas'); await open('sku-import-duplicate-sku.xlsx'); m = await modal(); await gen(); rs = await rows();
    rec('R09', 'T3-05 同一客户 SKU 对应多个商品：SKU-DUP1 报错，改填 ShipSage SKU 490001 导入 10×0.50=5.00', /对应多个商品|more than one product/.test(m) && rs.length === 1 && rs[0].amt === 5, m.slice(0, 400));
    // $0 T
    await load('billing-admin.html', 'vas'); await open('sku-import-zero-price.xlsx'); m = await modal(); await gen(); rs = await rows();
    rec('R10', 'T3-05 $0 单价：纸箱 S 生成 $0.00 行，Carton L 3×1.30=3.90', rs.length === 2 && rs.some(r => r.price === 0 && r.amt === 0) && rs.some(r => r.amt === 3.9), JSON.stringify(rs));
    // US
    await load('billing-admin.html', 'vasus'); await open('sku-import-us.xlsx'); await gen(); rs = await rows();
    rec('R11', '回归 US 无装箱标准 23 件：首件 7.00 + 续件 22×0.40 = 15.80', rs.length === 2 && rs[0].amt === 7 && rs[1].qty === 22 && sum(rs) === 15.8, JSON.stringify(rs));
    await load('billing-admin.html', 'vasus'); await open('sku-import-us-carton.xlsx'); m = await modal(); await shot('us-carton'); await gen(); rs = await rows();
    rec('R12', 'A-09 US 装箱 12 件/箱导入 30 件：计件 3，首件 1×12.00、续件 2×0.40，合计 12.80', rs.length === 2 && rs[0].amt === 12 && rs[1].qty === 2 && sum(rs) === 12.8, JSON.stringify(rs));
    rec('R13', 'US 描述 First Pick; Billed Weight: 11 lb; Pick Units: 3 / Additional Picks; Pick Units: 2', rs[0].desc === 'First Pick; Billed Weight: 11 lb; Pick Units: 3' && rs[1].desc === 'Additional Picks; Pick Units: 2', JSON.stringify(rs.map(r => r.desc)));
    await load('billing-admin.html', 'vasus'); await open('sku-import-us-over20.xlsx'); await gen(); rs = await rows();
    rec('R14', 'A-11/T3-01 超 20 磅：22.3 lb 向上取整 3 磅，首件 12.00+1.80=13.80，续件 4×0.40=1.60，合计 15.40', rs.length === 2 && rs[0].amt === 13.8 && rs[1].amt === 1.6 && sum(rs) === 15.4, JSON.stringify(rs));
    await load('billing-admin.html', 'vasus'); await p.evaluate(() => { IMPF.F.rows = [['拣货', 'SKU-U100', 1]]; }); await open('sku-import-us.xlsx'); await gen(); rs = await rows();
    rec('R15', 'A-09 总计件数 ≤ 起算件数：只出首件行（1 件 → 首件 7.00）', rs.length === 1 && rs[0].amt === 7, JSON.stringify(rs));
    await load('billing-admin.html', 'vasus'); await open('sku-import-us-other-fees.xlsx'); await gen(); rs = await rows();
    rec('R16', 'T3-05 US 方式销毁、包材、贴标每项一行：销毁 12.70kg×0.5=6.35、包材 5×1.30=6.50、贴标 30×0.50=15.00，合计 27.85', rs.length === 3 && sum(rs) === 27.85, JSON.stringify(rs));
    await load('billing-admin.html', 'vasus'); await open('sku-import-us-missing.xlsx'); m = await modal(); await shot('us-missing');
    rec('R17', '回归 US 无效行整单拣货不生成；销毁 SKU-U100 20 件 5.40 照常；出错行含不存在的 SKU，行号都有', /5\.40/.test(m) && !/15\.80/.test(m) && !/\n-\t/.test(m), m.slice(0, 700));
    // 无运费以外报价 / 无箱标
    await load('billing-admin.html', 'vasnone'); await open('sku-import-normal.xlsx'); m = await modal(); await shot('vasnone');
    rec('R18', 'T3-09 只有运费报价：全部行"报价里没有对应单价"，无生成按钮', (m.match(/报价里没有对应单价|No price in the quote/g) || []).length >= 7 && (await p.locator('.dlg .pbtn').count()) === 0, m.slice(0, 500));
    await load('billing-admin.html', 'nolabel'); const lab = await p.evaluate(() => S.layers[0].rows.filter(r => r.key === 'relabel').length); await shot('nolabel');
    rec('R19', 'T3-05 没有箱标文件的调拨单场景：无箱标行', lab === 0, 'relabel rows=' + lab);
    // 描述不随语言变；箱标
    await load('billing-admin.html', 'direct'); const d = await p.evaluate(() => S.layers[0].rows.find(r => r.key === 'relabel').desc);
    rec('R20', 'A-10 箱标行描述 Carton Label: 24 cartons（当前界面语言 ' + LANG + '）', d === 'Carton Label: 24 cartons', d);
    // 回归金额：正常文件 A 在 GAMMA / ACME 仍对
    await load('billing-admin.html', 'vas'); await open('sku-import-normal.xlsx'); await gen(); rs = await rows(); rec('R21', '回归正常文件 A 合计 2,770.72', sum(rs) === 2770.72 && rs.length === 7, String(sum(rs)));
    await load('billing-admin.html', 'oem'); await open('sku-import-normal.xlsx'); await gen(); rs = await rows(); rec('R22', '回归 ACME 付款方同文件合计 2,747.92', sum(rs) === 2747.92, String(sum(rs)));
    // hub
    await load('billing-hub.html'); const t0 = await p.evaluate(() => document.body.innerText); await shot('hub-default');
    rec('R23', 'T3-06 hub 默认视图无说明和演示顺序', !/建议演示顺序|Suggested|标注|演示/.test(t0.split('\n').slice(2).join('\n')) || !/建议演示顺序|Suggested demo/i.test(t0), t0.slice(0, 400));
    await p.click('#annoBtn'); const t1 = await p.evaluate(() => document.body.innerText); await shot('hub-anno');
    rec('R24', 'hub 打开标注后能看到说明', t1.length > t0.length && /T6/.test(t1), t1.slice(0, 300));
    // OE
    await load('billing-oe.html'); await p.evaluate(() => openDoc('100234')); await p.waitForTimeout(200); await shot('oe-doc');
    const oe = await p.evaluate(() => ({ txt: document.getElementById('page').innerText, up: upT(CUR), rec: recT(CUR), rows: CUR.rows.map(r => [r.key, r.qty, r.price, r.desc]), upl: CUR.up }));
    const upSum = oe.upl.reduce((a, [k, q, pr]) => a + q * pr, 0);
    rec('R25', '回归 OE：箱标下传 24×0.50→24×0.60；上层合计与明细相加一致', oe.rows.some(r => r[0] === 'relabel' && r[1] === 24 && r[2] === 0.6 && /Carton Label: 24 cartons/.test(r[3])) && oe.upl.some(u => u[0] === 'relabel' && u[1] === 24 && u[2] === 0.5) && Math.abs(upSum - oe.up) < 0.001, JSON.stringify({ up: oe.up, upSum, rows: oe.rows, upl: oe.upl }));
    await p.evaluate(() => { CUR = null; render(); }); const list = await p.evaluate(() => document.getElementById('page').innerText);
    const ln = await p.evaluate(() => DOCS.filter(d => d.rows).map(d => [d.id, upT(d), recT(d)]));
    rec('R26', 'OE 列表金额 = 详情页合计（100234）', list.includes(ln[0][1].toFixed(2)) && list.includes(ln[0][2].toFixed(2)), JSON.stringify(ln) + list.slice(0, 400));
    await p.evaluate(() => openDoc('100234')); const oe2 = await p.evaluate(() => document.getElementById('page').innerText);
    rec('R27', 'OE 详情页：ShipSage 向我收取合计 = 上层明细；我向 Beta 收取合计 = 行金额之和', oe2.includes(oe.up.toFixed(2)) && oe2.includes(oe.rec.toFixed(2)), oe2.slice(0, 500));
  } catch (e) { rec('ERR', '脚本异常', false, String(e).slice(0, 500)); }
  rec('JS', '页面无脚本错误', errs.length === 0, errs.join('|'));
  fs.writeFileSync(path.join(EV, `results-r2-${LANG}.json`), JSON.stringify(results, null, 1));
  console.log(`${LANG}: ${results.filter(r => r.ok).length}/${results.length}`); await b.close();
})();
