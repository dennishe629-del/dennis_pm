#!/usr/bin/env node
/**
 * Demo 检查：用真实浏览器打开 demo 文件夹里的每个页面，逐个点击能点的东西。
 *
 * 用法：node demo-check.js <demo 文件夹> [--out <报告文件夹>] [--max <每页最多点击数，默认 250>] [--only <文件名片段，只查部分页面>]
 *
 * 查什么：
 *   报错      页面加载或点击后出现脚本错误
 *   缺失      链接、脚本、样式、图片指向不存在的本地文件
 *   没反应    点了之后页面什么都没变
 *   点不到    元素看得见但被别的东西挡住
 *   标注外露  默认（干净）视图里露出了 .anno 标注内容
 *   长文字    干净视图里的长段文字，列出来交给人判断是不是说明性文字
 *
 * 有"报错 / 缺失 / 没反应 / 点不到 / 标注外露"任意一项，退出码为 1。
 */
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const demoDir = path.resolve(args.find(a => !a.startsWith('--')) || '.');
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : dflt; };
const outDir = path.resolve(opt('out', path.join(path.dirname(demoDir), 'demo-check-report')));
const MAX_CLICKS = parseInt(opt('max', '250'), 10);
const SETTLE = 280;

if (!fs.existsSync(demoDir)) { console.error('找不到文件夹：' + demoDir); process.exit(2); }
fs.mkdirSync(outDir, { recursive: true });

function listHtml(dir) {
  let out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || path.resolve(p) === outDir || e.name.startsWith('.')) continue;
      out = out.concat(listHtml(p));
    } else if (/\.html?$/i.test(e.name)) out.push(p);
  }
  return out;
}

// ---- 在页面里执行的函数 ----
const inPage = {
  // 找出所有能点的元素，返回稳定的路径和显示名
  collect: () => {
    const cssPath = el => {
      const parts = [];
      while (el && el !== document.body && el.nodeType === 1) {
        const p = el.parentElement; if (!p) break;
        parts.unshift(el.tagName.toLowerCase() + ':nth-child(' + (Array.prototype.indexOf.call(p.children, el) + 1) + ')');
        el = p;
      }
      return 'body > ' + parts.join(' > ');
    };
    const visible = el => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      const s = getComputedStyle(el);
      return s.visibility !== 'hidden' && s.display !== 'none' && parseFloat(s.opacity || '1') > 0.05 && s.pointerEvents !== 'none';
    };
    const native = new Set(['INPUT', 'SELECT', 'TEXTAREA', 'OPTION', 'LABEL', 'HTML', 'BODY']);
    const cands = new Set();
    const explicit = new Set();
    // 只用来拦住冒泡的容器（弹窗主体等）不算可点元素
    const onlyStops = e => { const oc = (e.getAttribute('onclick') || '').replace(/\s+/g, ''); return /^(event\.)?(stopPropagation\(\)|cancelBubble=true);?$/.test(oc); };
    document.querySelectorAll('button, a, [onclick], [role=button], [role=tab], [role=menuitem], summary').forEach(e => { if (!onlyStops(e)) { cands.add(e); explicit.add(e); } });
    document.querySelectorAll('body *').forEach(e => {
      if (native.has(e.tagName)) return;
      if (getComputedStyle(e).cursor === 'pointer') {
        const p = e.parentElement;
        // 只取"手型区域"的最外层，避免同一个按钮里的图标、文字各算一次
        if (!p || getComputedStyle(p).cursor !== 'pointer') cands.add(e);
      }
    });
    // 被弹窗遮罩盖在下面的元素本来就不该能点，不算（只对当前屏幕内的元素做这个判断）
    const covered = e => {
      const r = e.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return false;
      const hit = document.elementFromPoint(x, y);
      return !!hit && hit !== e && !e.contains(hit) && !hit.contains(e);
    };
    const list = [...cands].filter(e => !native.has(e.tagName) && visible(e) && !e.disabled && !e.hasAttribute('disabled') && !covered(e));
    // 明确可点的元素（按钮、链接、带点击事件的）全部保留，嵌套的也各算一个；只凭手型认定的，在明确可点元素里面时不重复算
    // 弹窗、抽屉的遮罩层（点空白处关闭）不算：它盖住大半个屏幕，里面还有别的可点元素，点它的中心其实点在弹窗内容上
    const isBackdrop = e => {
      const r = e.getBoundingClientRect();
      return r.width * r.height >= window.innerWidth * window.innerHeight * 0.6 && list.some(o => o !== e && e.contains(o));
    };
    const top = list.filter(e => !isBackdrop(e) && (explicit.has(e) || !list.some(o => o !== e && explicit.has(o) && o.contains(e))));
    return top.map(e => {
      const label = (e.innerText || e.getAttribute('title') || e.getAttribute('aria-label') || e.className || e.tagName).toString().trim().replace(/\s+/g, ' ').slice(0, 40);
      let cur = false;
      for (let n = e, i = 0; n && i < 2; n = n.parentElement, i++) {
        if (/(^|[\s_-])(active|act|selected|current|on|cur|is-active)($|[\s_-])/i.test(n.className && n.className.toString ? n.className.toString() : '')) cur = true;
      }
      return { path: cssPath(e), label: label || '(无文字)', tag: e.tagName.toLowerCase(), href: e.getAttribute('href') || '', current: cur };
    });
  },
  // 页面状态指纹：内容、表单值、地址任一变化都算"有反应"
  signature: () => {
    const s = document.body.innerHTML; let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    const st = [...document.querySelectorAll('input,select,textarea')].map(e => (e.type === 'checkbox' || e.type === 'radio') ? e.checked : e.value).join('|');
    return h + ':' + s.length + ':' + st + ':' + location.href + ':' + document.title;
  },
  // 本地资源引用
  refs: () => {
    const out = [];
    document.querySelectorAll('a[href], link[href], script[src], img[src], iframe[src], source[src]').forEach(e => {
      const v = e.getAttribute('href') || e.getAttribute('src');
      if (v) out.push({ tag: e.tagName.toLowerCase(), ref: v });
    });
    return out;
  },
  // 干净视图里露出来的标注
  visibleAnno: () => [...document.querySelectorAll('.anno')].filter(e => {
    const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
    return r.width > 1 && r.height > 1 && s.display !== 'none' && s.visibility !== 'hidden';
  }).map(e => (e.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 80)).filter(Boolean),
  // 长文字：表格单元格、输入框、下拉之外，超过 24 个字的可见文字
  longText: () => {
    const out = []; const seen = new Set();
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const t = n.nodeValue.trim().replace(/\s+/g, ' ');
      if (t.length < 25) continue;
      const p = n.parentElement; if (!p) continue;
      if (p.closest('script,style,td,th,option,select,textarea,code,pre')) continue;
      const r = p.getBoundingClientRect(); const s = getComputedStyle(p);
      if (r.width < 2 || r.height < 2 || s.display === 'none' || s.visibility === 'hidden') continue;
      if (seen.has(t)) continue; seen.add(t);
      out.push(t.slice(0, 160));
    }
    return out;
  },
};

function isExternal(ref) { return /^(https?:)?\/\//i.test(ref) || /^(data|mailto|tel|javascript|blob):/i.test(ref); }

(async () => {
  const only = opt('only', '');
  const files = listHtml(demoDir).filter(f => !only || f.includes(only));
  if (!files.length) { console.error('文件夹里没有 HTML 页面：' + demoDir); process.exit(2); }
  const browser = await chromium.launch();
  const report = { demoDir, time: new Date().toISOString(), pages: [] };

  for (const file of files) {
    const rel = path.relative(demoDir, file).replace(/\\/g, '/');
    const url = pathToFileURL(file).href;
    const pg = { page: rel, errors: [], missing: [], dead: [], blocked: [], anno: [], external: [], longText: [], clicks: 0, truncated: false, screenshot: '' };
    report.pages.push(pg);

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    let errBuf = [];
    let navigated = false, dialogs = 0, popups = 0, downloads = 0;
    page.on('pageerror', e => errBuf.push('脚本错误：' + String(e.message || e).split('\n')[0]));
    page.on('console', m => { if (m.type() === 'error') { const t = m.text(); if (!/Failed to load resource/i.test(t)) errBuf.push('控制台报错：' + t.split('\n')[0].slice(0, 200)); } });
    page.on('requestfailed', r => {
      const u = r.url();
      if (u.startsWith('file:')) { const f = decodeURIComponent(u.replace(/^file:\/\/\//, '').split(/[?#]/)[0]); pg.missing.push({ ref: path.relative(demoDir, f).replace(/\\/g, '/'), from: '页面加载或点击时请求' }); }
      else pg.external.push(u.slice(0, 120));
    });
    page.on('framenavigated', f => { if (f === page.mainFrame()) navigated = true; });
    page.on('dialog', d => { dialogs++; d.accept().catch(() => {}); });
    page.on('download', () => { downloads++; });
    ctx.on('page', p => { if (p !== page) { popups++; p.close().catch(() => {}); } });

    const load = async () => { await page.goto(url, { waitUntil: 'load' }).catch(e => errBuf.push('页面打不开：' + e.message.split('\n')[0])); await page.waitForTimeout(SETTLE); };
    const takeErrors = where => { for (const e of errBuf) pg.errors.push({ where, error: e }); errBuf = []; };

    // 1) 加载
    await load();
    takeErrors('打开页面');

    // 2) 本地引用是否存在
    const refs = await page.evaluate(inPage.refs).catch(() => []);
    for (const r of refs) {
      if (isExternal(r.ref) || r.ref.startsWith('#')) continue;
      const clean = decodeURIComponent(r.ref.split(/[?#]/)[0]); if (!clean) continue;
      const target = path.resolve(path.dirname(file), clean);
      if (!fs.existsSync(target)) pg.missing.push({ ref: r.ref, from: '<' + r.tag + '> 引用' });
    }

    // 3) 干净视图：标注外露、长文字、截图
    pg.anno = await page.evaluate(inPage.visibleAnno).catch(() => []);
    pg.longText = await page.evaluate(inPage.longText).catch(() => []);
    const shot = rel.replace(/[\\/]/g, '__').replace(/\.html?$/i, '') + '.png';
    await page.screenshot({ path: path.join(outDir, shot), fullPage: true }).catch(() => {});
    pg.screenshot = shot;

    // 4) 逐个点击。每次点击前重新打开页面，保证互不影响；点开弹窗或面板后，再点里面新出现的东西（两层）。
    const first = await page.evaluate(inPage.collect).catch(() => []);
    const firstPaths = new Set(first.map(c => c.path));
    const queue = first.map(c => ({ chain: [], target: c }));
    const tested = new Set();

    while (queue.length) {
      const job = queue.shift();
      const key = job.chain.map(c => c.path).join(' >> ') + ' >> ' + job.target.path;
      if (tested.has(key)) continue; tested.add(key);
      if (pg.clicks >= MAX_CLICKS) { pg.truncated = true; break; }
      const name = (job.chain.length ? job.chain.map(c => '「' + c.label + '」').join(' → ') + ' → ' : '') + '「' + job.target.label + '」';

      // 外部链接不点，只记录
      if (job.target.href && isExternal(job.target.href) && !/^javascript:/i.test(job.target.href)) continue;

      await load(); errBuf = [];
      let ok = true;
      for (const step of job.chain) {
        try { await page.locator(step.path).click({ timeout: 1500 }); await page.waitForTimeout(SETTLE); } catch { ok = false; break; }
      }
      if (!ok) continue; // 上一层走不通的情况在上一层已经记录
      errBuf = [];

      const before = await page.evaluate(inPage.signature).catch(() => '');
      navigated = false; const d0 = dialogs, p0 = popups, w0 = downloads;
      pg.clicks++;
      try {
        await page.locator(job.target.path).click({ timeout: 1500 });
      } catch (e) {
        const msg = String(e.message || e);
        if (/intercepts pointer events|not visible|outside of the viewport|Timeout/i.test(msg)) pg.blocked.push({ control: name, detail: /intercepts/.test(msg) ? '被其他元素挡住' : '点击超时（不可见或被挡住）' });
        else pg.errors.push({ where: '点击 ' + name, error: msg.split('\n')[0] });
        continue;
      }
      await page.waitForTimeout(SETTLE);
      takeErrors('点击 ' + name);

      const nowUrl = page.url();
      if (/^chrome-error:/.test(nowUrl)) { pg.missing.push({ ref: job.target.href || '(跳转目标)', from: '点击 ' + name + ' 后跳到不存在的页面' }); continue; }
      const after = await page.evaluate(inPage.signature).catch(() => 'nav');
      const reacted = navigated || dialogs > d0 || popups > p0 || downloads > w0 || after !== before;
      if (process.env.DEMO_CHECK_DEBUG) console.log('  ', reacted ? 'ok ' : 'noop', job.chain.length, name);
      if (!reacted) {
        if (job.target.current) continue; // 当前已选中的页签或菜单，再点不变是正常的
        // 查询、重置这类按钮在没填条件时不会变：先往第一个输入框里填点东西再点一次
        let second = false;
        try {
          await load(); errBuf = [];
          for (const step of job.chain) { await page.locator(step.path).click({ timeout: 1500 }); await page.waitForTimeout(SETTLE); }
          const box = page.locator('input:not([type]):visible, input[type=text]:visible, input[type=search]:visible').first();
          const sel = page.locator('select:visible').first();
          const hasBox = await box.count(), hasSel = await sel.count();
          if (hasBox || hasSel) {
            if (hasBox) await box.fill('zz9', { timeout: 1500 });
            else await sel.selectOption({ index: 1 }, { timeout: 1500 });
            const b2 = await page.evaluate(inPage.signature);
            navigated = false; const d1 = dialogs;
            await page.locator(job.target.path).click({ timeout: 1500 });
            await page.waitForTimeout(SETTLE);
            const a2 = await page.evaluate(inPage.signature).catch(() => 'nav');
            second = navigated || dialogs > d1 || a2 !== b2;
            takeErrors('填写筛选后点击 ' + name);
          }
        } catch { /* 第二次尝试失败按没反应处理 */ }
        if (!second) pg.dead.push({ control: name });
        continue;
      }

      // 还在本页且出现了新的可点元素：加入第二层
      if (!navigated && job.chain.length < 1 && nowUrl.split('#')[0].toLowerCase() === url.split('#')[0].toLowerCase()) {
        const now = await page.evaluate(inPage.collect).catch(() => []);
        for (const c of now) if (!firstPaths.has(c.path) && c.path !== job.target.path) queue.push({ chain: [job.target], target: c });
      }
    }
    await ctx.close();

    // 去重
    const uniq = (arr, f) => { const s = new Set(); return arr.filter(x => { const k = f(x); if (s.has(k)) return false; s.add(k); return true; }); };
    pg.missing = uniq(pg.missing, x => x.ref);
    pg.errors = uniq(pg.errors, x => x.where + x.error);
    pg.external = [...new Set(pg.external)];
    console.log(`${rel}: 点击 ${pg.clicks} 次，报错 ${pg.errors.length}，缺失 ${pg.missing.length}，没反应 ${pg.dead.length}，点不到 ${pg.blocked.length}，标注外露 ${pg.anno.length}`);
  }
  await browser.close();

  // ---- 报告 ----
  const sum = k => report.pages.reduce((a, p) => a + p[k].length, 0);
  const totals = { errors: sum('errors'), missing: sum('missing'), dead: sum('dead'), blocked: sum('blocked'), anno: sum('anno') };
  const failed = Object.values(totals).some(v => v > 0);
  const truncated = report.pages.filter(p => p.truncated).map(p => p.page);
  report.totals = totals; report.passed = !failed;

  const L = [];
  L.push('# Demo 检查报告', '');
  L.push(`- Demo：\`${path.relative(process.cwd(), demoDir).replace(/\\/g, '/')}\``);
  L.push(`- 时间：${report.time}`);
  L.push(`- 结论：**${failed ? '未通过' : '通过'}**（真实浏览器逐个点击；Demo 用的是模拟数据，只能证明交互可演示）`);
  L.push(`- 页面 ${report.pages.length} 个，点击 ${report.pages.reduce((a, p) => a + p.clicks, 0)} 次`);
  if (truncated.length) L.push(`- **未点完**：${truncated.join('、')} 超过每页 ${MAX_CLICKS} 次上限，剩余部分没有检查。用 \`--max\` 调大后重跑。`);
  L.push('', '| 页面 | 点击 | 报错 | 缺失 | 没反应 | 点不到 | 标注外露 |', '|---|---|---|---|---|---|---|');
  for (const p of report.pages) L.push(`| ${p.page} | ${p.clicks} | ${p.errors.length} | ${p.missing.length} | ${p.dead.length} | ${p.blocked.length} | ${p.anno.length} |`);
  const section = (title, key, fmt) => {
    const rows = []; for (const p of report.pages) for (const x of p[key]) rows.push(`- \`${p.page}\`：${fmt(x)}`);
    if (rows.length) L.push('', `## ${title}（${rows.length}）`, '', ...rows);
  };
  section('报错', 'errors', x => `${x.where} → ${x.error}`);
  section('缺失', 'missing', x => `\`${x.ref}\`（${x.from}）`);
  section('点了没反应', 'dead', x => x.control);
  section('点不到', 'blocked', x => `${x.control}：${x.detail}`);
  section('干净视图里露出了标注', 'anno', x => x);
  section('外部资源加载失败（不计入结论，离线时字体等会失败）', 'external', x => x);
  L.push('', '## 长文字清单（需要人判断）', '', '干净视图里超过 24 个字的文字。逐条按审核标准第 7 节的三条文案标准判断：能从界面看出来的不写；只留状态、后果、数值；写对方能验证的事实。', '');
  let any = false;
  for (const p of report.pages) { if (!p.longText.length) continue; any = true; L.push(`**${p.page}**`, '', ...p.longText.map(t => `- ${t}`), ''); }
  if (!any) L.push('无。');
  L.push('', '## 截图', '', ...report.pages.map(p => `- ${p.page} → \`${p.screenshot}\``));

  fs.writeFileSync(path.join(outDir, 'demo-check.md'), L.join('\n'), 'utf8');
  fs.writeFileSync(path.join(outDir, 'demo-check.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log(`\n结论：${failed ? '未通过' : '通过'}  报告：${path.join(outDir, 'demo-check.md')}`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
