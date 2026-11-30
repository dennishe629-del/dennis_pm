const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');
const deps = 'C:/Users/h1978/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
const { chromium } = require(path.join(deps, 'playwright'));
const root = __dirname; // 2026-11-30 起和 sync_confluence_rich.js 同在 tools/atlassian/
const source = path.join(root, 'prds/2026-03-17-pod-design-studio/23-PRD-POD多设计合并上架-v1.md');
const out = path.join(path.dirname(source), '.confluence-assets/prd23-v1.1');
const title = 'PRD-PrintSage-Dennis-2026Q3-POD-Multi-Design-Combined-Publishing-V1.1';
fs.mkdirSync(out, { recursive: true });

function api() {
  const script = fs.readFileSync(path.join(root, 'sync_confluence_rich.js'), 'utf8').split('main().catch')[0];
  const context = { require, __dirname: root, Buffer, console, process };
  vm.createContext(context);
  vm.runInContext(script + '\nthis.api = {request, uploadAttachment, CONFIG};', context);
  return context.api;
}

async function prepare() {
  const { marked } = await import(pathToFileURL(path.join(deps, 'marked/lib/marked.esm.js')).href);
  let md = fs.readFileSync(source, 'utf8');
  const stamp = Date.now();
  const files = [];
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, deviceScaleFactor: 1.5 });
    await page.setContent('<html><head><meta charset="utf-8"></head><body style="margin:24px;background:white"><div id="chart"></div></body></html>');
    await page.addScriptTag({ url: 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js' });
    const blocks = [...md.matchAll(/```mermaid\s*\n([\s\S]*?)```/g)];
    for (let i = 0; i < blocks.length; i++) {
      const code = blocks[i][1];
      await page.evaluate(async ({code, i}) => {
        mermaid.initialize({ startOnLoad: false, theme: 'neutral', securityLevel: 'strict', fontFamily: 'Microsoft YaHei, sans-serif', flowchart: { htmlLabels: false, useMaxWidth: false } });
        const { svg } = await mermaid.render('diagram' + i, code);
        document.getElementById('chart').innerHTML = svg;
        await document.fonts.ready;
      }, {code, i});
      const name = `prd23-flow-${i + 1}-${stamp}.png`;
      await page.locator('#chart svg').screenshot({ path: path.join(out, name) });
      fs.writeFileSync(path.join(out, `flow-${i + 1}.svg`), await page.locator('#chart').innerHTML());
      files.push(name);
      md = md.replace(blocks[i][0], `![Flow ${i + 1}](${name})`);
      console.log('Rendered flow', i + 1);
    }
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(path.join(path.dirname(source), 'demo/pod-third-variation-demo.html')).href);
    await page.waitForFunction(() => typeof openWizard === 'function' && document.querySelector('#designGrid').children.length > 0);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#wizard')).position === 'fixed');
    await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(im => im.decode().catch(() => {}))); });
    const shots = [
      ['designs', '1.2 页面线框图', 'Designs', "go('designs')", '#page-designs'],
      ['select', '1.2 页面线框图', '① 选设计', 'S.step=0;openWizard()', '#wizard > div'],
      ['pricing', '1.2 页面线框图', '② 变体与定价', 'S.step=1;render()', '#wizard > div'],
      ['images', '1.2 页面线框图', '③ 图片与确认', 'S.step=2;S.detailOpen=true;render()', '#wizard > div'],
      ['history', '2.2 页面线框图', 'Publish history', "closeWizard();go('stores')", '#page-stores'],
      ['failure', '2.2 页面线框图', '失败处置', "openDlg('r2')", '#detailModal > div'],
      ['partial', '2.2 页面线框图', '部分成功处置', "openDlg('r3')", '#detailModal > div'],
    ];
    await page.addStyleTag({ content: '#wizard,#detailModal{position:absolute!important;height:auto!important;min-height:100vh;bottom:auto!important} #wizard>div,#detailModal>div{height:auto!important;max-height:none!important} #body,#dtlBody{overflow:visible!important;max-height:none!important;flex:none!important}' });
    const sections = new Map();
    for (const [key, heading, caption, action, selector] of shots) {
      await page.evaluate(action);
      await page.evaluate(() => {
        if (S.step === 2) { ensureImgDefaults(); render(); }
        document.querySelectorAll('#wizard *,#detailModal *').forEach(el => {
          const style = getComputedStyle(el);
          if (['auto', 'scroll'].includes(style.overflowY)) {
            el.style.setProperty('max-height', 'none', 'important');
            el.style.setProperty('height', 'auto', 'important');
            el.style.setProperty('overflow', 'visible', 'important');
          }
        });
      });
      await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(im => im.decode().catch(() => {}))); });
      const target = page.locator(selector);
      if ((await target.innerText()).length < 100) throw new Error(`Empty demo: ${key}`);
      const brokenImages = await target.locator('img').evaluateAll(imgs => imgs.filter(im => !im.complete || !im.naturalWidth).length);
      if (brokenImages) throw new Error(`Broken demo images: ${key}, ${brokenImages}`);
      const name = `prd23-demo-${key}-${stamp}.png`;
      await target.screenshot({ path: path.join(out, name) });
      files.push(name);
      sections.set(heading, (sections.get(heading) || '') + `\n\n**Demo：${caption}**\n\n![${caption}](${name})\n`);
      console.log('Captured demo', key);
    }
    if (errors.length) throw new Error(errors.join('\n'));
    for (const [heading, images] of sections) md = md.replace(`#### ${heading}`, `#### ${heading}${images}`);
    let html = marked.parse(md, { gfm: true });
    html = html.replace(/<table>/g, '<table data-layout="wide">');
    html = html.replace(/<img src="([^"]+)" alt="([^"]*)"\s*\/?\s*>/g, (_, name, alt) => `<ac:image ac:align="center" ac:layout="wide" ac:alt="${alt}"><ri:attachment ri:filename="${name}" /></ac:image>`);
    html = html.replace(/<pre><code(?: class="language-([^"]+)")?>([\s\S]*?)<\/code><\/pre>/g, (_, lang, code) => {
      const raw = code.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
      return `<ac:structured-macro ac:name="code"><ac:plain-text-body><![CDATA[${raw.replace(/\]\]>/g, ']]]]><![CDATA[>')}]]></ac:plain-text-body></ac:structured-macro>`;
    });
    fs.writeFileSync(path.join(out, 'content.html'), html);
    fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ title, files, source, flowCount: blocks.length }, null, 2));
    console.log('Prepared', files.length, 'images');
  } finally { await browser.close(); }
}

async function publish() {
  const { request, uploadAttachment, CONFIG } = api();
  const manifest = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json')));
  const content = fs.readFileSync(path.join(out, 'content.html'), 'utf8');
  const search = await request('GET', `/content?title=${encodeURIComponent(title)}&spaceKey=${encodeURIComponent(CONFIG.defaultSpace)}&expand=version`);
  if (search.status !== 200) throw new Error(`Search failed ${search.status}`);
  let page = search.data.results[0];
  if (!page) {
    const result = await request('POST', '/content', { type: 'page', title, ancestors: [{id:CONFIG.parentId}], space: {key:CONFIG.defaultSpace}, body: {storage:{value:'<p>文档图片上传中。</p>',representation:'storage'}} });
    if (result.status !== 200) throw new Error(`Create failed ${result.status}`);
    page = result.data;
  }
  console.log('Page', page.id);
  for (const name of manifest.files) { await uploadAttachment(page.id, path.join(out, name), name); console.log('Uploaded', name); }
  const updated = await request('PUT', `/content/${page.id}`, {type:'page',title,version:{number:page.version.number+1},body:{storage:{value:content,representation:'storage'}}});
  if (updated.status !== 200) throw new Error(`Update failed ${updated.status}`);
  const verified = await request('GET', `/content/${page.id}?expand=body.storage,version`);
  const attachments = await request('GET', `/content/${page.id}/child/attachment?limit=200`);
  if (verified.status !== 200 || attachments.status !== 200) throw new Error('Verification request failed');
  for (const name of manifest.files) {
    const item = attachments.data.results.find(a => a.title === name);
    if (!item || !verified.data.body.storage.value.includes(name) || item.extensions.fileSize !== fs.statSync(path.join(out, name)).size) throw new Error(`Attachment verification failed: ${name}`);
  }
  console.log('Verified', manifest.files.length, 'images; version', verified.data.version.number);
  console.log(`URL: https://${CONFIG.domain}/wiki/pages/viewpage.action?pageId=${page.id}`);
}

async function rename() {
  const { request } = api();
  const id = '3932946487';
  const current = await request('GET', `/content/${id}?expand=body.storage,version`);
  if (current.status !== 200) throw new Error(`Read failed ${current.status}`);
  const result = await request('PUT', `/content/${id}`, {
    type: 'page', title,
    version: { number: current.data.version.number + 1, message: 'Rename title to English' },
    body: { storage: { value: current.data.body.storage.value, representation: 'storage' } },
  });
  if (result.status !== 200) throw new Error(`Rename failed ${result.status}`);
  const check = await request('GET', `/content/${id}?expand=body.storage`);
  if (check.status !== 200 || check.data.title !== title || check.data.body.storage.value !== current.data.body.storage.value) throw new Error(`Rename verification: status=${check.status}, title=${check.data.title}, bodyUnchanged=${check.data.body.storage.value === current.data.body.storage.value}`);
  console.log('Verified title:', check.data.title);
  console.log('Body unchanged');
}

async function attachDemo() {
  const { request, uploadAttachment } = api();
  const id = '3932946487';
  const demoPath = path.join(path.dirname(source), 'demo/pod-third-variation-demo.html');
  const name = `pod-third-variation-demo-${Date.now()}.html`;
  await uploadAttachment(id, demoPath, name);
  const current = await request('GET', `/content/${id}?expand=body.storage,version`);
  if (current.status !== 200) throw new Error(`Read failed ${current.status}`);
  const original = current.data.body.storage.value;
  fs.writeFileSync(path.join(out, `before-demo-${Date.now()}.html`), original);
  const intro = `<h2>Interactive Demo</h2><p><ac:link><ri:attachment ri:filename="${name}" /><ac:plain-text-link-body><![CDATA[Download Interactive Demo (HTML)]]></ac:plain-text-link-body></ac:link></p><p>下载后使用 Chrome 或 Edge 打开，可操作多设计合并上架 Demo。需要联网加载样式资源。</p>`;
  const result = await request('PUT', `/content/${id}`, {
    type: 'page', title: current.data.title,
    version: { number: current.data.version.number + 1, message: 'Attach interactive HTML demo and add download link' },
    body: { storage: { value: intro + original, representation: 'storage' } },
  });
  if (result.status !== 200) throw new Error(`Update failed ${result.status}`);
  const checked = await request('GET', `/content/${id}?expand=body.storage`);
  const attachments = await request('GET', `/content/${id}/child/attachment?limit=200`);
  if (checked.status !== 200 || attachments.status !== 200) throw new Error('Verification request failed');
  const attachment = attachments.data.results.find(a => a.title === name);
  if (!attachment || attachment.extensions.fileSize !== fs.statSync(demoPath).size || !checked.data.body.storage.value.includes(name)) throw new Error('Demo verification failed');
  const previousImages = [...original.matchAll(/ri:filename="([^"]+)"/g)].map(m => m[1]);
  if (previousImages.some(n => !checked.data.body.storage.value.includes(n))) throw new Error('Existing attachment reference missing');
  console.log('Verified HTML attachment:', name, attachment.extensions.fileSize);
  console.log('Existing attachment references retained:', previousImages.length);
  console.log('Title:', checked.data.title);
}

(process.argv[2] === 'attach-demo' ? attachDemo() : process.argv[2] === 'rename' ? rename() : process.argv[2] === 'publish' ? publish() : prepare()).catch(e => { console.error(e.message); process.exitCode = 1; });
