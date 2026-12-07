/* 英文界面下找未翻译的中文；中文界面下找未翻译的英文单词（粗查） */
const { chromium } = require('d:/code/node_modules/playwright');
const DEMO = 'file:///d:/code/Dennis_PM/prds/2026-10-14-billing-optimization/demo/fee-audit/';
(async () => {
  const b = await chromium.launch();
  for (const L of ['en', 'zh']) {
    const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } });
    await ctx.addInitScript(l => localStorage.setItem('billing-demo-lang', l), L);
    await ctx.route(/cdn\.tailwindcss|fonts\.g|jsdelivr/, r => r.abort());
    const p = await ctx.newPage();
    await p.goto(DEMO + 'billing-admin.html'); await p.waitForTimeout(300);
    const out = [];
    const grab = async (tag) => { const t = await p.evaluate(() => [...document.querySelectorAll('#page, #modal, #snack')].map(e => e.innerText).join('\n')); const lines = t.split('\n').filter(x => (L === 'en' ? /[\u4e00-\u9fff]/.test(x) : /[A-Za-z]{4,}/.test(x))); out.push('## ' + tag + '\n' + [...new Set(lines)].join('\n')); };
    const IMP = L === 'zh' ? '按 SKU 导入计算' : 'Import by SKU';
    for (const sc of ['vas', 'vasus', 'direct']) {
      await p.evaluate(s => { S = seed(s); render(); }, sc);
      await grab(sc + ' 初始');
      for (const f of (sc === 'vasus' ? ['F', 'J'] : ['A', 'B', 'I', 'K', 'C', 'D', 'E', 'G', 'H'])) {
        await p.click('button:has-text("' + IMP + '")'); await p.selectOption('#impSel', { label: await p.evaluate(x => IMPF[x].name, f) }); if (f === 'A' && sc === 'vas') await grab('导入弹窗'); await p.click('.dlg .pbtn'); await p.waitForTimeout(100);
        await grab(sc + ' 结果 ' + f);
        if (await p.locator('.dlg .pbtn').count()) { await p.click('.dlg .pbtn'); await p.waitForTimeout(100); await grab(sc + ' 费用卡 ' + f); } else await p.click('.dlg .tbtn');
        if (f === 'A') { await p.evaluate(() => { document.getElementById('modal').innerHTML = ''; }); await p.click('button:has-text("' + (L === 'zh' ? '保存' : 'Save') + '")'); await p.click('button:has-text("' + (L === 'zh' ? '变更记录' : 'Change Log') + '")'); await grab(sc + ' 变更记录'); await p.click('.dlg .tbtn'); }
      }
    }
    require('fs').writeFileSync(__dirname + '/../test-evidence/round2/i18n-' + L + '.txt', out.join('\n\n'));
    await ctx.close();
  }
  await b.close();
})();
