const { chromium } = require('d:/code/node_modules/playwright');
(async()=>{const b=await chromium.launch();const ctx=await b.newContext();await ctx.addInitScript(()=>localStorage.setItem('billing-demo-lang','zh'));await ctx.route(/cdn\.tailwindcss|fonts\.g|jsdelivr/,r=>r.abort());
const p=await ctx.newPage();p.on('pageerror',e=>console.log('ERR',String(e)));
await p.goto('file:///d:/code/Dennis_PM/prds/2026-10-14-billing-optimization/demo/fee-audit/billing-admin.html');await p.waitForTimeout(500);
await p.evaluate(()=>{S=seed('vas');render();});
console.log((await p.evaluate(()=>[...document.querySelectorAll('button')].map(b=>b.innerText.trim()).filter(x=>x)).then(a=>a.join(' | '))).slice(0,600));
await b.close();})();
