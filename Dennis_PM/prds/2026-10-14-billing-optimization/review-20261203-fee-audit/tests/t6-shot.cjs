const { chromium } = require('d:/code/node_modules/playwright');
const path=require('path');
const DEMO='file:///d:/code/Dennis_PM/prds/2026-10-14-billing-optimization/demo/fee-audit/';
(async()=>{const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:1500,height:1000}});
await ctx.addInitScript(()=>localStorage.setItem('billing-demo-lang','zh'));await ctx.route(/cdn\.tailwindcss|fonts\.g|jsdelivr/,r=>r.abort());
const p=await ctx.newPage();await p.goto(DEMO+'billing-admin.html');await p.evaluate(()=>{S=seed('vas');render();});
await p.click('button:has-text("按 SKU 导入计算")');await p.screenshot({path:path.resolve(__dirname,'../test-evidence/zh-dialog-default.png')});
await p.click('.dlg .tbtn');
// 超 20 磅 / 超最高档 / 行号 探针
await p.evaluate(()=>{S=seed('vasus');render();SKU_US['SKU-U200'].bill=22.3;});
await p.click('button:has-text("按 SKU 导入计算")');await p.selectOption('#impSel','F');await p.click('.dlg .pbtn');await p.waitForTimeout(150);
const t1=await p.evaluate(()=>document.getElementById('modal').innerText);await p.screenshot({path:path.resolve(__dirname,'../test-evidence/zh-probe-us-over20.png')});console.log('US22.3lb:',t1.replace(/\n/g,' | ').slice(0,400));
await p.click('.dlg .tbtn');
await p.evaluate(()=>{S=seed('vas');render();SKU_CN['SKU-C300'].bill=6;});
await p.click('button:has-text("按 SKU 导入计算")');await p.selectOption('#impSel','A');await p.click('.dlg .pbtn');await p.waitForTimeout(150);
const t2=await p.evaluate(()=>document.getElementById('modal').innerText);await p.screenshot({path:path.resolve(__dirname,'../test-evidence/zh-probe-over-top-tier.png')});console.log('CN over tier:',t2.replace(/\n/g,' | ').slice(-500));
await b.close();})();
