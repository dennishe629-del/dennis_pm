/* 标准报价 demo：运费价格模板（PRD V2.3 · 1.3 导入模板、R03、R09、R12–R14）
 * 一个 Excel 文件含一个或多个费用组：基础运费每个费用组一页（工作表"基础运费-{费用组}"），附加费合成一页（工作表"附加费"，第一列"费用组"）。
 * 模板所属（标准报价或新建向导的草稿）、费用组、类型写在"填写说明"页的模板标识里，导入时读文件内容识别，文件名按 PRD 1.3。
 * 依赖：billing-xlsx.js（XL）、页面里的 PX / curBaseSeg / surName / condText / NOW / TODAY / LONG_END / dOnly / dayBefore / tt / mdi / esc / panel / snack / busy
 *
 * ctx = { own:'FV62' | 'DRw3', ownName:'版本名称', ownT:[en, zh] 显示用, wizard:bool, eff:'YYYY-MM-DD HH:mm' | '',
 *         kinds:['base','sur'], groups:[{key, gn, svc, src}], names:{key:gn}（本标准报价 / 草稿的全部费用组，用于报错）, drop:[key], dropKinds:[kind] }
 *   key = 'S{Service ID}'（调价）或 'G{费用组 ID}'（新建向导，新服务还没有 Service ID）；src = 取"当前价"的服务（新建向导 = 复制来源的服务）
 */
(function(){
  const PCT = 30;
  const SN_INFO = '填写说明 Instructions', SN_SUR = '附加费';
  const baseSN = gn => ('基础运费-' + gn).replace(/[\\/?*:\[\]]/g, '-').slice(0, 31);
  const H_SUR = ['费用组 Service Group', '附加费编码 Code', '名称 Name', '计费条件 Condition', '商业 Commercial', '住宅 Residential', '当前价格 Current Price', '开始日期 Start Date', '结束日期 End Date', '新价格 New Price', '删除 Delete'];
  const KT = {base: ['Base rates', '基础运费'], sur: ['Surcharges', '附加费']};
  const T = (en, zh) => tt(en, zh);
  const safeFn = s => String(s).replace(/[\\/:*?"<>|]+/g, '-');
  const yn = v => v ? 'Y' : 'N';
  const isY = v => v === true || v === 1 || /^(y|yes|是|1|true)/i.test(String(v == null ? '' : v).trim());
  const nextYear = d => `${+d.slice(0, 4) + 1}${d.slice(4, 10)}`;
  const hs = n => { const x = Math.sin(n * 9301 + 49297) * 233280; return x - Math.floor(x); };
  const rnd2 = v => Math.round(v * 100) / 100;
  const dayAfter = d => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };
  const isDel = v => /^(删除|delete|del)$/i.test(String(v == null ? '' : v).trim());
  /* 计费条件写成可读文字（下载时的界面语言）；导入时中英两种写法都认 */
  function condBoth(raw){ const L = window.LANG; try { window.LANG = 'zh'; const zh = condText(raw); window.LANG = 'en'; const en = condText(raw); return [zh, en]; } finally { window.LANG = L; } }
  const condNow = raw => condText(raw).replace(/&lt;/g, '<').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

  /* ---------- 当前价（调价 = 服务当前价格；新建向导 = 复制来源的价格） ---------- */
  function baseOf(src){
    const s = curBaseSeg(src); if (!s) return null;
    const ord = s.r.map((r, i) => i).sort((a, b) => (s.r[a][0] === s.r[b][0] ? 0 : s.r[a][0] === 'oz' ? -1 : 1) || s.r[a][1] - s.r[b][1]);
    return {z: s.z.slice(), r: ord.map(i => s.r[i].slice()), f: ord.map(i => s.f[i].slice())};
  }
  const surOf = src => (PX.sur[src] || []).filter(r => r[7] >= TODAY).slice()
    .sort((a, b) => a[0].localeCompare(b[0], 'en', {numeric: true}) || String(a[2]).localeCompare(String(b[2])) || (b[3] - a[3]) || (a[4] - b[4]) || a[6].localeCompare(b[6]));
  const running = r => dOnly(r[6]) <= TODAY;

  /* ---------- 规则（模板"填写说明"页、⤒ 旁的问号共用） ---------- */
  const RULES = [
    ['E', '必须用本页下载的模板：模板所属的标准报价（新建向导为该草稿）、文件里的费用组和类型都属于本次操作；工作表名、表头不能改。不满足时整个文件不导入',
      'Use a template downloaded from this page: the standard quote (the draft in the wizard), the service groups and the price types in the file must all belong to this operation; do not rename sheets or change headers. Otherwise the whole file is rejected'],
    ['E', '价格是数字、≥ 0、最多 2 位小数，必填格子不能为空', 'Prices are numbers, ≥ 0, with at most 2 decimals; required cells cannot be empty'],
    ['E', '基础运费：分区列和该费用组当前的分区一致，不能增删分区列；重量单位只能是 oz 或 lb，同一单位内重量不重复、从小到大',
      'Base rates: zone columns match the service group\'s current zones and cannot be added or removed; the unit is oz or lb, and weights are unique and ascending within a unit'],
    ['E', '附加费：编码必须存在，名称以编码为准；计费条件列不能改；同一编码 + 计费条件 + 商业 / 住宅的日期段不重叠；开始日期不早于生效时间，结束日期不早于开始日期；标"删除"的行不参与日期段检查',
      'Surcharges: the code must exist and the name follows the code; the condition cannot be changed; date ranges of the same code + condition + commercial / residential cannot overlap; the start date is not earlier than the effective time and the end date is not earlier than the start date; rows marked Delete are not checked for date ranges'],
    ['W', `新价比当前价变化超过 ±${PCT}%（比例为系统参数）`, `The new price differs from the current price by more than ±${PCT}% (a system parameter)`],
    ['W', '新价为 0（当前价不为 0）', 'The new price is 0 (the current price is not)'],
    ['W', '基础运费：与当前相比新增或删除的重量档；同一分区里重量更大的价格反而更低', 'Base rates: weight tiers added or removed; a heavier weight is cheaper within a zone'],
    ['W', '附加费：已有分段的结束日期改早、再加临时价后，该附加费在生效时间之后出现没有价格的空档，提示"{附加费} 在 {起} – {止} 没有价格，这段时间不收"；需要恢复原价的请另加一行', 'Surcharges: after an existing period is shortened and a temporary price added, a gap with no price appears after the effective time, shown as "{surcharge} has no price from {start} to {end}; it is not charged"; add another row to restore the original price'],
    ['W', '调价：某个所选费用组没有任何变化，确认时不包含该费用组', 'Price adjustment: a selected service group has no change; it is left out when you confirm'],
    ['N', '附加费页"删除"列填"删除"（或 Delete）表示删除该项：调价时从生效时间起不收，新建向导中该项不带入新标准报价；要删光某个费用组的全部附加费，把该组各行都标删除；该组在附加费页完全没有行 = 不改', 'On the surcharge sheet, enter Delete in the Delete column to remove an item: it is no longer charged from the effective time (in the wizard it is not carried into the new standard quote). To remove all surcharges of a group, mark every row of that group; a group with no rows on the sheet is left unchanged'],
    ['N', '模板预填已录入的价格：已导入过的费用组预填导入的内容，没导入过的预填当前价格（新建向导为复制来源的价格），重新下载整版继续改不会覆盖已导入的改动', 'The template is pre-filled with the prices already entered: imported groups carry what was imported, the others the current prices (the source prices in the wizard), so downloading again and importing does not overwrite earlier changes'],
    ['N', '文件里没有的费用组保持原样；各费用组分别校验，一个费用组有错误不影响其他费用组的结果', 'Service groups not in the file stay as they are; each group is validated separately, and errors in one group do not affect the others'],
    ['N', '有错误时可下载错误文件：导入的整个原文件，出错的格子标红，每个工作表最后一列写问题，改好后可直接重新导入', 'With errors you can download the error file: the whole imported file with error cells in red and a Problem column on each sheet; fix it and import it again'],
  ];
  function rulesHtml(){
    const g = (lv, en, zh, cls) => `<div class="tplr-g ${cls}"><div class="tplr-t">${T(en, zh)}</div><ol>${RULES.filter(r => r[0] === lv).map(r => `<li>${esc(T(r[2], r[1]))}</li>`).join('')}</ol></div>`;
    return `<div class="tplrules"><div class="tplr-h">${T('Import validation · Shipping prices (base rates, surcharges)', '导入校验规则 · 运费价格（基础运费、附加费）')}</div>`
      + g('E', 'Errors (block the import)', '错误（阻止通过）', 'e') + g('W', 'Warnings (confirm each to continue)', '警告（逐条确认后继续）', 'w') + g('N', 'Notes', '说明', 'n') + '</div>';
  }
  const helpIcon = () => `<span class="hlp tplq" role="button" title="${esc(T('Validation rules', '校验规则'))}" onclick="event.stopPropagation();SHIP.showRules()">${mdi('help-circle-outline')}</span>`;
  const showRules = () => panel(T('Import validation rules', '导入校验规则'), rulesHtml(), 640);

  /* ---------- 生成模板 ---------- */
  const tagOf = ctx => `TPL-SHIP;OWN=${ctx.own};G=${ctx.groups.map(g => g.key).join(',')};T=${ctx.kinds.map(k => k === 'base' ? 'BASE' : 'SUR').join(',')}`;
  const fileName = (ctx, sfx) => safeFn(`${ctx.groups.length === 1 ? ctx.groups[0].gn + '-' : ''}${ctx.ownName}-运费价格${sfx || ''}`) + '.xlsx';
  function infoSheet(ctx){
    const tag = tagOf(ctx), R = [];
    R.push([{v: '运费价格导入模板 / Shipping Price Import Template', s: 'title'}, {v: '', s: 'title'}, {v: '', s: 'title'}], []);
    R.push([{v: '项目 Item', s: 'hl'}, {v: '中文', s: 'hl'}, {v: 'English', s: 'hl'}]);
    R.push([{v: '模板标识 Template ID', s: 'b'}, {v: tag, s: 'wr'}, {v: tag, s: 'wr'}]);
    R.push([{v: '标准报价 Standard Quote', s: 'b'}, ctx.wizard ? `草稿 · ${ctx.ownName}（Fee Version ID 启用时生成）` : ctx.ownName, ctx.wizard ? `Draft · ${ctx.ownName} (Fee Version ID generated on enable)` : ctx.ownName]);
    R.push([{v: '类型 Types', s: 'b'}, ctx.kinds.map(k => KT[k][1]).join('、'), ctx.kinds.map(k => KT[k][0]).join(', ')]);
    R.push([{v: '当前价 Current Price', s: 'b'}, ctx.wizard ? '已导入的费用组为已录入的价格，其余为复制来源的价格' : '已录入的费用组为已录入的价格，其余为下载时当前生效的价格（附加费含已排在未来的分段）', ctx.wizard ? 'Imported groups carry the prices entered; the others carry the source prices' : 'Groups already entered carry the prices entered; the others carry the prices in effect at download (surcharges include scheduled future periods)']);
    R.push([{v: '下载时间 Downloaded', s: 'b'}, NOW, NOW], []);
    R.push([{v: '费用组与工作表 Groups & Sheets', s: 'hl'}, {v: '', s: 'hl'}, {v: '', s: 'hl'}]);
    for (const g of ctx.groups) {
      const zh = [ctx.kinds.includes('base') ? `基础运费见工作表"${baseSN(g.gn)}"` : '', ctx.kinds.includes('sur') ? `附加费见工作表"${SN_SUR}"中费用组为 ${g.gn} 的行` : ''].filter(Boolean).join('；');
      const en = [ctx.kinds.includes('base') ? `base rates on sheet "${baseSN(g.gn)}"` : '', ctx.kinds.includes('sur') ? `surcharges on sheet "${SN_SUR}", rows with service group ${g.gn}` : ''].filter(Boolean).join('; ');
      R.push([{v: g.gn, s: 'b'}, {v: `${g.gn}：${zh}`, s: 'wr'}, {v: `${g.gn}: ${en}`, s: 'wr'}]);
    }
    R.push([], [{v: '填写方法 How to fill', s: 'hl'}, {v: '', s: 'hl'}, {v: '', s: 'hl'}]);
    R.push(['', {v: '只改白底格子：基础运费改各分区价格；附加费改"新价格"，可调整"开始日期 / 结束日期"给某一段排期，也可以新增一行给某个附加费加一段期间（如高峰期）。灰底的列不能改。', s: 'wr'},
      {v: 'Edit only the white cells: zone prices on base-rate sheets; "New Price" on the surcharge sheet, where start / end dates can be adjusted or a new row added for a new period (such as peak season). Grey columns cannot be changed.', s: 'wr'}]);
    R.push(['', {v: '附加费开始日期留空 = 从本次生效时间开始（正在生效的段都留空）；结束日期 2099-12-31 = 长期有效；"删除"列填"删除"表示删除该项（要删光某费用组的全部附加费，把该组各行都标删除）。可以删掉不改的费用组的工作表或行：文件里没有的费用组保持原样。', s: 'wr'},
      {v: 'An empty surcharge start date means it starts at the effective time (running periods are left empty); end date 2099-12-31 means open-ended; enter Delete in the Delete column to remove an item (mark every row of a group to remove all its surcharges). You may delete sheets or rows of groups you do not change: groups not in the file stay as they are.', s: 'wr'}]);
    R.push([]);
    for (const [lv, zh, en] of [['E', '校验规则 · 错误（阻止通过）', 'Validation · Errors (block)'], ['W', '校验规则 · 警告（逐条确认后继续）', 'Validation · Warnings (confirm each)'], ['N', '说明', 'Notes']]) {
      R.push([{v: `${zh} / ${en}`, s: 'b'}]);
      RULES.filter(r => r[0] === lv).forEach((r, i) => R.push([`${lv}${i + 1}`, {v: r[1], s: 'wr'}, {v: r[2], s: 'wr'}]));
      R.push([]);
    }
    return {name: SN_INFO, rows: R, widths: [24, 70, 80]};
  }
  function baseSheet(g){
    const b = baseOf(g.src); if (!b) return null;
    const rows = [[{v: '单位 Unit', s: 'hl'}, {v: '重量 Weight', s: 'hl'}, ...b.z.map(z => ({v: `Zone ${z}`, s: 'he'}))]];
    if (g.held && g.held.base) g.held.base.forEach(r => rows.push([{v: r[0], s: 'lk'}, {v: r[1], s: 'lkn'}, ...b.z.map((z, zi) => ({v: r[2 + zi] == null ? '' : r[2 + zi], s: 'ed'}))]));   /* 已录入的价格 */
    else b.r.forEach((r, i) => rows.push([{v: r[0], s: 'lk'}, {v: r[1], s: 'lkn'}, ...b.f[i].map(v => ({v: v == null ? '' : v, s: 'ed'}))]));
    return {name: baseSN(g.gn), rows, widths: [9, 9, ...b.z.map(() => 11)], freeze: 1};
  }
  function surSheet(ctx){
    const rows = [H_SUR.map((h, i) => ({v: h, s: i >= 7 ? 'he' : 'hl'}))];
    const SS = ['lk', 'lk', 'lk', 'lk', 'lk', 'lk', 'lkn', 'et', 'et', 'ed', 'et'];
    for (const g of ctx.groups) {
      if (g.held && g.held.sur) { g.held.sur.forEach(r => rows.push(SS.map((st, i) => ({v: r[i] == null ? '' : r[i], s: st})))); continue; }   /* 已录入的价格（含新增行、改过的结束日期、标删除的行） */
      for (const r of surOf(g.src)) {
        rows.push([{v: g.gn, s: 'lk'}, {v: r[0], s: 'lk'}, {v: surName(r[0], r[1]), s: 'lk'}, {v: condNow(r[2]), s: 'lk'}, {v: yn(r[3]), s: 'lk'}, {v: yn(r[4]), s: 'lk'},
          {v: r[5], s: 'lkn'}, {v: running(r) ? '' : dOnly(r[6]), s: 'et'}, {v: r[7], s: 'et'}, {v: r[5], s: 'ed'}, {v: '', s: 'et'}]);
      }
    }
    return {name: SN_SUR, rows, widths: [22, 14, 34, 40, 13, 13, 12, 13, 13, 12, 10], freeze: 1};
  }
  function sheetsOf(ctx){
    const S = [infoSheet(ctx)];
    if (ctx.kinds.includes('base')) ctx.groups.forEach(g => { const s = baseSheet(g); if (s) S.push(s); });
    if (ctx.kinds.includes('sur')) S.push(surSheet(ctx));
    return S;
  }
  /* 演示用的已填好文件（只在"标注"里提供）：chg = 改了价格；warn = 改了价格且有警告；err = 有错误 */
  function demoSheets(ctx, mode){
    const S = sheetsOf(ctx), eff = ctx.eff ? dOnly(ctx.eff) : '', peak = eff && ['10', '11', '12'].includes(eff.slice(5, 7));
    ctx.groups.forEach((g, gi) => {
      const sh = S.find(s => s.name === baseSN(g.gn));
      if (sh) { const a = .02 + hs(g.src) * .02, nr = sh.rows.length - 1, nz = sh.rows[0].length - 2;
        sh.rows.slice(1).forEach((row, ri) => row.slice(2).forEach((c, zi) => { if (typeof c.v === 'number') c.v = rnd2(c.v * (1 + a + .02 * ((nz > 1 ? zi / (nz - 1) : 0) * .5 + (nr > 1 ? ri / (nr - 1) : 0) * .5))); }));
        if (gi === 0 && mode === 'warn') { const lb = sh.rows.findIndex((r, i) => i && r[0].v === 'lb'), c0 = sh.rows[lb] && sh.rows[lb][2];
          if (c0 && typeof c0.v === 'number') c0.v = rnd2(c0.v / (1 + a) * 1.389);
          const mid = sh.rows.findIndex((r, i) => i > lb + 2 && r[0].v === 'lb' && r[1].v >= 40), zc = Math.min(6, sh.rows[0].length - 1);
          if (mid > 1 && sh.rows[mid - 1][0].v === 'lb') sh.rows[mid][zc].v = rnd2(sh.rows[mid - 1][zc].v - 0.25); }
        if (gi === 0 && mode === 'err') { const R = sh.rows, lb = R.findIndex((r, i) => i && r[0].v === 'lb');
          const at = k => R[Math.min(R.length - 1, lb + k)];
          if (at(2)[3]) at(2)[3].v = '$' + at(2)[3].v; if (at(6)[4]) at(6)[4].v = -Math.abs(at(6)[4].v); if (at(10)[3]) at(10)[3].v = +(at(10)[3].v + 0.005).toFixed(3); if (at(14)[5]) at(14)[5].v = ''; }
      }
    });
    const su = S.find(s => s.name === SN_SUR);
    if (su) {
      for (const g of ctx.groups) {
        const idx = su.rows.map((r, i) => i).filter(i => i && su.rows[i][0].v === g.gn), cur = surOf(g.src);
        const fut = cur.filter(r => !running(r) && r[7] < LONG_END), first = fut.length ? fut.map(r => r[6]).sort()[0] : '';
        if (peak && first) {
          cur.filter(r => r[6] === first).forEach(pr => {
            const oi = idx.find(i => { const r = su.rows[i]; return r[1].v === pr[0] && r[4].v === yn(pr[3]) && r[5].v === yn(pr[4]) && r[8].v === LONG_END; });
            if (oi == null) return;
            const open = su.rows[oi], nEnd = nextYear(pr[7]);
            if (open[7].v && open[7].v >= eff) return;
            open[8].v = dayBefore(eff);   /* 今年高峰期之后那段长期分段在明年高峰期前一天结束；高峰期之后没有分段 = 不收 */
            su.rows.push(open.map((c, ci) => ({...c, v: ci === 6 ? '' : ci === 7 ? eff : ci === 8 ? nEnd : ci === 9 ? pr[5] : c.v})));
          });
        } else {
          idx.filter(i => su.rows[i][8].v === LONG_END && !su.rows[i][7].v && su.rows[i][9].v > 0).slice(0, 3).forEach(i => { su.rows[i][9].v = rnd2(su.rows[i][9].v * 1.06); });
        }
      }
      if (mode === 'err') { const i = su.rows.findIndex((r, k) => k && r[0].v === ctx.groups[0].gn && !r[7].v);
        if (i > 0) { su.rows[i][9].v = 'n/a'; su.rows.splice(i + 1, 0, su.rows[i].map((c, ci) => ({...c, v: ci === 6 ? '' : ci === 7 ? (eff || TODAY) : ci === 8 ? LONG_END : ci === 9 ? 1.5 : c.v}))); } }
    }
    return S;
  }
  function download(ctx){ XL.save(XL.blob(sheetsOf(ctx)), fileName(ctx)); snack(T('Downloading: ', '已开始下载：') + fileName(ctx)); }
  const DEMO_SFX = {chg: '（演示 · 已改价）', warn: '（演示 · 有警告）', err: '（演示 · 校验未通过）'};
  function downloadDemo(ctx, mode){ const n = fileName(ctx, DEMO_SFX[mode]); XL.save(XL.blob(demoSheets(ctx, mode)), n); snack(T('Downloading: ', '已开始下载：') + n); }

  /* ---------- 导入 ---------- */
  function pick(){
    return new Promise(resolve => {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.xlsx'; inp.style.display = 'none';
      let done = false; const fin = v => { if (done) return; done = true; inp.remove(); resolve(v); };
      inp.addEventListener('change', async () => {
        const f = inp.files && inp.files[0]; if (!f) return fin(null);
        busy(true);
        let sheets = null; try { sheets = await XL.read(f); } catch (e) { sheets = null; }
        setTimeout(() => { busy(false); fin({name: f.name, sheets}); }, 350);
      });
      inp.addEventListener('cancel', () => fin(null));
      document.body.appendChild(inp); inp.click();
    });
  }
  const str = v => v == null ? '' : String(v).trim();
  const isEmpty = row => !row || !row.some(v => str(v) !== '');
  const dateOf = v => { if (v == null || v === '') return ''; if (typeof v === 'number' && v > 20000 && v < 90000) { const d = new Date(Math.round((v - 25569) * 86400000)); return d.toISOString().slice(0, 10); }
    const s = str(v).replace(/\//g, '-'); const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s); return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '#' + s; };
  const priceErr = v => {
    if (v == null || str(v) === '') return ['必填，不能为空', 'Required; cannot be empty'];
    if (typeof v !== 'number' || !isFinite(v)) return ['不是数字', 'Not a number'];
    if (v < 0) return ['价格不能为负数', 'Price cannot be negative'];
    if (Math.abs(v * 100 - Math.round(v * 100)) > 1e-6) return ['价格最多 2 位小数', 'At most 2 decimal places'];
    return null;
  };
  const pctT = (a, b) => { const p = (b - a) / a * 100; return (p > 0 ? '+' : '') + p.toFixed(1) + '%'; };

  /* F = {name, sheets}；返回 {file, fileErr, groups:{key:G}, inFile:[key], at} */
  function check(F, ctx){
    const R = {file: F.name, at: NOW, fileErr: null, groups: {}, inFile: [], sheets: F.sheets};
    const fe = (zh, en) => { R.fileErr = {zh, en}; return R; };
    if (!F.sheets) return fe('无法读取文件，请上传本页下载的 xlsx 模板', 'The file cannot be read. Upload the xlsx template downloaded from this page');
    let tag = null;
    for (const s of F.sheets) { for (const row of s.rows) { for (const v of row || []) { const m = /TPL-SHIP;[^\s"]+/.exec(str(v)); if (m) { tag = m[0]; break; } } if (tag) break; } if (tag) break; }
    if (!tag) return fe('不是本页下载的模板（找不到模板标识）', 'Not a template downloaded from this page (no template ID)');
    const kv = Object.fromEntries(tag.split(';').slice(1).map(x => x.split('=')));
    const own = kv.OWN || '', keys = (kv.G || '').split(',').filter(Boolean), tk = (kv.T || '').split(',').filter(Boolean).map(x => x === 'BASE' ? 'base' : 'sur');
    if (own !== ctx.own) {
      const o = /^FV(\d+)$/.exec(own);
      return fe(`模板属于${o ? `标准报价 ${o[1]}` : '另一个草稿'}，不是${ctx.wizard ? '本草稿' : '当前标准报价'}下载的`, `The template belongs to ${o ? `standard quote ${o[1]}` : 'another draft'}, not ${ctx.wizard ? 'this draft' : 'this standard quote'}`);
    }
    const drop = new Set(ctx.drop || []), allowed = new Set([...ctx.groups.map(g => g.key), ...drop]);
    const nm = k => (ctx.names && ctx.names[k]) || k;
    const out = keys.filter(k => !allowed.has(k));
    if (out.length) return fe(`文件含本次操作以外的费用组：${out.map(nm).join('、')}`, `The file contains service groups outside this operation: ${out.map(nm).join(', ')}`);
    const okK = new Set([...ctx.kinds, ...(ctx.dropKinds || [])]), badK = tk.filter(k => !okK.has(k));
    if (badK.length) return fe(`文件含本次没选的类型：${badK.map(k => KT[k][1]).join('、')}`, `The file contains price types not selected: ${badK.map(k => KT[k][0]).join(', ')}`);
    const gOf = k => ctx.groups.find(g => g.key === k);
    const expect = new Set([SN_INFO]);
    if (tk.includes('base')) keys.forEach(k => expect.add(baseSN(nm(k))));
    if (tk.includes('sur')) expect.add(SN_SUR);
    const extra = F.sheets.map(s => s.name).filter(n => !expect.has(n));
    if (extra.length) return fe(`工作表名不能改，文件中多出：${extra.join('、')}`, `Sheet names cannot be changed; unexpected sheets: ${extra.join(', ')}`);
    const live = keys.filter(k => !drop.has(k) && gOf(k));
    const useBase = tk.includes('base') && ctx.kinds.includes('base'), useSur = tk.includes('sur') && ctx.kinds.includes('sur');
    const su = useSur ? F.sheets.find(s => s.name === SN_SUR) : null;
    if (su && H_SUR.some((h, i) => str((su.rows[0] || [])[i]) !== h)) return fe('表头不能改：工作表"附加费"', 'Headers cannot be changed: sheet "附加费"');
    if (su) { const known = new Set(keys.map(nm)); const bad = su.rows.slice(1).map((r, i) => [r, i + 2]).find(([r]) => !isEmpty(r) && !known.has(str(r[0])));
      if (bad) return fe(`附加费第 ${bad[1]} 行的费用组"${str(bad[0][0])}"不在本文件中`, `Surcharge row ${bad[1]}: service group "${str(bad[0][0])}" is not in this file`); }
    const effD = ctx.eff ? dOnly(ctx.eff) : '';
    const rows0 = (sh, gn) => sh.rows.slice(1).filter(x => !isEmpty(x) && str(x[0]) === gn);

    for (const k of live) {
      const g = gOf(k), G = {key: k, gn: g.gn, inFile: false, base: null, sur: null, errors: [], warnings: [], changed: false, rows: 0, nChg: 0};
      const E = (sheet, r, c, col, zh, en, value) => G.errors.push({sheet, r, c, row: `${sheet === SN_SUR ? `${SN_SUR}（${g.gn}）` : sheet} ${r}`, col, zh, en, value: value == null ? '' : value});
      const W = (zh, en, sheet, r, c) => G.warnings.push({zh, en, sheet, r, c});
      /* 基础运费 */
      const bs = useBase ? F.sheets.find(s => s.name === baseSN(g.gn)) : null;
      if (bs) {
        G.inFile = true;
        const cur = baseOf(g.src), hd = bs.rows[0] || [], SN = bs.name;
        if (str(hd[0]) !== '单位 Unit' || str(hd[1]) !== '重量 Weight') E(SN, 1, 0, '—', '表头不能改', 'Headers cannot be changed', str(hd[0]));
        const zs = hd.slice(2).map(str).filter(Boolean), want = cur ? cur.z.map(z => `Zone ${z}`) : [];
        if (zs.join('|') !== want.join('|')) E(SN, 1, 2, T('Zones', '分区列'), `分区列与该费用组当前分区不一致（当前：${want.join('、')}），不能增删或改名分区列`, `Zone columns differ from the current zones (${want.join(', ')}); they cannot be added, removed or renamed`, zs.join('、'));
        else if (cur) {
          const curM = new Map(cur.r.map((r, i) => [r[0] + '|' + r[1], cur.f[i]])), seen = new Map(), outR = [], outF = [], pcs = [], top = [];
          let n = 0, total = 0, wPct = 0, firstPct = [];
          const prevByU = {};
          bs.rows.slice(1).forEach((row, i) => {
            if (isEmpty(row)) return;
            const rr = i + 2, u = str(row[0]).toLowerCase(), w = row[1];
            let bad = false;
            if (u !== 'oz' && u !== 'lb') { E(SN, rr, 0, T('Unit', '单位'), '单位只能是 oz 或 lb', 'Unit must be oz or lb', row[0]); bad = true; }
            if (typeof w !== 'number' || !(w > 0)) { E(SN, rr, 1, T('Weight', '重量'), '重量必须是大于 0 的数字', 'Weight must be a number greater than 0', w); bad = true; }
            if (!bad) { const p = prevByU[u];
              if (seen.has(u + '|' + w)) { E(SN, rr, 1, T('Weight', '重量'), `同一单位内重量重复：${u} ${w} 已在第 ${seen.get(u + '|' + w)} 行`, `Duplicate weight: ${u} ${w} is already on row ${seen.get(u + '|' + w)}`, w); bad = true; }
              else if (p && w < p.w) { E(SN, rr, 1, T('Weight', '重量'), `重量没有从小到大：${u} ${w} 排在 ${u} ${p.w} 之后`, `Weights must ascend: ${u} ${w} comes after ${u} ${p.w}`, w); bad = true; } }
            const vals = zs.map((z, zi) => row[2 + zi]);
            vals.forEach((v, zi) => { const pe = priceErr(v); if (pe) E(SN, rr, 2 + zi, zs[zi], pe[0], pe[1], v); });
            if (bad) return;
            seen.set(u + '|' + w, rr);
            const cv = curM.get(u + '|' + w);
            vals.forEach((v, zi) => {
              if (priceErr(v)) return;
              total++;
              const c = cv ? cv[zi] : null;
              if (c != null && Math.abs(v - c) > 1e-9) { n++; const pc = c > 0 ? (v - c) / c : null; if (pc != null) pcs.push(pc);
                top.push({a: `${T('Base rates', '基础运费')} · ${zs[zi]} · ${w} ${u}`, cur: c, nw: v, pc: pc == null ? Infinity : pc});
                if (pc != null && Math.abs(pc) * 100 > PCT) { wPct++; if (firstPct.length < 5) firstPct.push([zs[zi], w, u, v, c, pc, rr, 2 + zi]); }
                if (v === 0 && c !== 0) W(`基础运费 ${zs[zi]} · ${w} ${u}：新价为 0（当前 $${c.toFixed(2)}）`, `Base rate ${zs[zi]} · ${w} ${u}: new price is 0 (current $${c.toFixed(2)})`, SN, rr, 2 + zi); }
              const p = prevByU[u];
              if (p && p.vals[zi] != null && typeof p.vals[zi] === 'number' && v < p.vals[zi] && (c == null || Math.abs(v - c) > 1e-9 || p.chg[zi]))
                W(`基础运费 ${zs[zi]}：${w} ${u} 新价 $${v.toFixed(2)} 低于 ${p.w} ${u} 的 $${p.vals[zi].toFixed(2)}（重量更大价格反而更低）`, `Base rate ${zs[zi]}: ${w} ${u} new price $${v.toFixed(2)} is lower than ${p.w} ${u} ($${p.vals[zi].toFixed(2)})`, SN, rr, 2 + zi);
            });
            prevByU[u] = {w, vals, chg: vals.map((v, zi) => cv && typeof v === 'number' && Math.abs(v - cv[zi]) > 1e-9)};
            outR.push([u, w]); outF.push(vals);
          });
          firstPct.forEach(([z, w, u, v, c, pc, rr, cc]) => W(`基础运费 ${z} · ${w} ${u}：新价 $${v.toFixed(2)} 比当前 $${c.toFixed(2)} ${pc > 0 ? '高' : '低'} ${Math.abs(pc * 100).toFixed(1)}%，超过 ±${PCT}%`,
            `Base rate ${z} · ${w} ${u}: new $${v.toFixed(2)} vs current $${c.toFixed(2)} (${pctT(c, v)}), over ±${PCT}%`, SN, rr, cc));
          if (wPct > firstPct.length) W(`基础运费另有 ${wPct - firstPct.length} 格变化超过 ±${PCT}%（见下载的全部差异）`, `${wPct - firstPct.length} more base-rate cells change by more than ±${PCT}% (see the full diff)`);
          const fileK = new Set(outR.map(r => r[0] + '|' + r[1])), added = outR.filter(r => !curM.has(r[0] + '|' + r[1])), removed = cur.r.filter(r => !fileK.has(r[0] + '|' + r[1]));
          if (added.length) W(`新增重量档 ${added.length} 个：${added.slice(0, 5).map(r => r[1] + ' ' + r[0]).join('、')}${added.length > 5 ? ' 等' : ''}`, `${added.length} weight tier(s) added: ${added.slice(0, 5).map(r => r[1] + ' ' + r[0]).join(', ')}`);
          if (removed.length) W(`删除重量档 ${removed.length} 个：${removed.slice(0, 5).map(r => r[1] + ' ' + r[0]).join('、')}${removed.length > 5 ? ' 等' : ''}（确认后删除）`, `${removed.length} weight tier(s) removed: ${removed.slice(0, 5).map(r => r[1] + ' ' + r[0]).join(', ')} (removed on confirm)`);
          const avg = pcs.length ? pcs.reduce((s, x) => s + x, 0) / pcs.length : 0, mx = top.filter(x => isFinite(x.pc)).sort((a, b) => Math.abs(b.pc) - Math.abs(a.pc))[0];
          G.rows += outR.length; G.nChg += n + added.length + removed.length;
          G.base = {grid: {z: cur.z.slice(), r: outR, f: outF}, n, total, added: added.length, removed: removed.length,
            avg: (avg > 0 ? '+' : '') + (avg * 100).toFixed(1) + '%', max: mx ? (mx.pc > 0 ? '+' : '') + (mx.pc * 100).toFixed(1) + '%' : '—', at: mx ? mx.a.split(' · ').slice(1).join(' · ') : '',
            top: top.sort((a, b) => Math.abs(b.pc) - Math.abs(a.pc)).slice(0, 10)};
        }
      }
      /* 附加费 */
      if (su) {
        const rows = su.rows.map((r, i) => [r, i + 1]).filter(([r, i]) => i > 1 && !isEmpty(r) && str(r[0]) === g.gn);
        if (rows.length) G.inFile = true;
        const cur = surOf(g.src), all = PX.sur[g.src] || [], codes = new Set(all.map(r => r[0]));
        const used = new Set(), chg = [], add = [], mod = [], dels = [];
        for (const [r, rr] of rows) {
          G.rows++;
          const code = str(r[1]), cm = isY(r[4]) ? 1 : 0, rs = isY(r[5]) ? 1 : 0, cond = str(r[3]), st = dateOf(r[7]), en0 = dateOf(r[8]), en = en0 || LONG_END, v = r[9], del = isDel(r[10]);
          if (!code || !(codes.has(code) || (typeof SURN !== 'undefined' && SURN[code.split('-')[0]]))) { E(SN_SUR, rr, 1, T('Code', '附加费编码'), '附加费编码不存在', 'The surcharge code does not exist', code); continue; }
          const same = all.filter(x => x[0] === code && x[3] === cm && x[4] === rs);
          const condOk = same.length ? same.find(x => condBoth(x[2]).includes(cond) || (cond === '—' && condBoth(x[2])[0] === '—')) : null;
          if (same.length && !condOk) { E(SN_SUR, rr, 3, T('Condition', '计费条件'), '计费条件列不能改', 'The condition cannot be changed', cond); continue; }
          const rawCond = condOk ? condOk[2] : '';
          if (st.startsWith('#')) { E(SN_SUR, rr, 7, T('Start Date', '开始日期'), '开始日期格式不对（YYYY-MM-DD）', 'Invalid start date (YYYY-MM-DD)', r[7]); continue; }
          if (en.startsWith('#')) { E(SN_SUR, rr, 8, T('End Date', '结束日期'), '结束日期格式不对（YYYY-MM-DD）', 'Invalid end date (YYYY-MM-DD)', r[8]); continue; }
          const pe = del ? null : priceErr(v); if (pe) { E(SN_SUR, rr, 9, T('New Price', '新价格'), pe[0], pe[1], v); continue; }
          const m = cur.find(x => !used.has(x) && x[0] === code && x[3] === cm && x[4] === rs && x[2] === rawCond && (st ? dOnly(x[6]) === st : running(x)));
          if (m) {
            used.add(m);
            if (del) { dels.push({c: code, cond: rawCond, cm, rs, st: m[6], n: surName(code, m[1]), rr}); continue; }   /* 标删除：从生效时间起不收；不参与日期段检查 */
            if (en < (st || dOnly(m[6]))) { E(SN_SUR, rr, 8, T('End Date', '结束日期'), '结束日期不能早于开始日期', 'The end date cannot be earlier than the start date', en); continue; }
            if (Math.abs(v - m[5]) > 1e-9) { const pc = m[5] > 0 ? (v - m[5]) / m[5] : null;
              chg.push({c: code, cond: rawCond, cm, rs, st: m[6], f: v, of: m[5], n: surName(code, m[1]), rr});
              if (pc != null && Math.abs(pc) * 100 > PCT) W(`附加费 ${surName(code, m[1])}（${code}）：新价 $${v.toFixed(2)} 比当前 $${m[5].toFixed(2)} ${pc > 0 ? '高' : '低'} ${Math.abs(pc * 100).toFixed(1)}%，超过 ±${PCT}%`,
                `Surcharge ${code}: new $${v.toFixed(2)} vs current $${m[5].toFixed(2)} (${pctT(m[5], v)}), over ±${PCT}%`, SN_SUR, rr, 9);
              if (v === 0 && m[5] !== 0) W(`附加费 ${code}：新价为 0（当前 $${m[5].toFixed(2)}）`, `Surcharge ${code}: new price is 0 (current $${m[5].toFixed(2)})`, SN_SUR, rr, 9); }
            if (en !== m[7]) mod.push({c: code, cond: rawCond, cm, rs, st: m[6], en, oen: m[7], rr});
          } else {
            if (del) continue;   /* 新增行标了删除 = 没有要删的 */
            const s0 = st || effD || TODAY;
            if (effD && s0 < effD) { E(SN_SUR, rr, 7, T('Start Date', '开始日期'), `开始日期不能早于生效时间 ${effD}`, `The start date cannot be earlier than the effective time ${effD}`, st); continue; }
            if (en < s0) { E(SN_SUR, rr, 8, T('End Date', '结束日期'), '结束日期不能早于开始日期', 'The end date cannot be earlier than the start date', en); continue; }
            add.push({c: code, n: surName(code, (same[0] || [])[1]), cond: rawCond, cm, rs, f: v, st: s0 + ' 00:00', en, rr});
          }
        }
        /* 该费用组出现在附加费页：按文件整组替换，原有分段在文件里找不到对应行 = 删除（与标"删除"等效） */
        if (rows.length) cur.forEach(x => { if (!used.has(x) && !dels.some(d => d.c === x[0] && d.cond === x[2] && d.cm === x[3] && d.rs === x[4] && d.st === x[6])) dels.push({c: x[0], cond: x[2], cm: x[3], rs: x[4], st: x[6], n: surName(x[0], x[1]), rr: null, omitted: true}); });
        /* 同一编码 + 条件 + 商业 / 住宅的日期段不重叠（按导入后的结果检查） */
        const segs = {};
        const isDeleted = x => dels.some(d => d.c === x[0] && d.cond === x[2] && d.cm === x[3] && d.rs === x[4] && d.st === x[6]);
        cur.forEach(x => { if (isDeleted(x)) return; const md = mod.find(y => y.c === x[0] && y.cond === x[2] && y.cm === x[3] && y.rs === x[4] && y.st === x[6]); (segs[[x[0], x[2], x[3], x[4]].join('|')] ||= []).push({st: dOnly(x[6]), en: md ? md.en : x[7], rr: md ? md.rr : null}); });
        add.forEach(a => (segs[[a.c, a.cond, a.cm, a.rs].join('|')] ||= []).push({st: dOnly(a.st), en: a.en, rr: a.rr}));
        Object.values(segs).forEach(list => { list.sort((a, b) => a.st.localeCompare(b.st)); for (let i = 1; i < list.length; i++) if (list[i].st <= list[i - 1].en) {
          const x = list[i].rr ? list[i] : list[i - 1], o = x === list[i] ? list[i - 1] : list[i];
          E(SN_SUR, x.rr || 0, 7, T('Start Date', '开始日期'), `与${o.rr ? `第 ${o.rr} 行` : '已有'}同一附加费的日期段重叠（${o.st} – ${o.en}）`, `Overlaps another period of the same surcharge (${o.st} – ${o.en})`, x.st); } });
        /* R14：改了结束日期或加了新分段的附加费，生效时间之后出现没有价格的空档时警告（标了删除的附加费不检查，删除就是不收） */
        const kOf = x => [x.c, x.cond, x.cm, x.rs].join('|'), delKeys = new Set(dels.map(kOf));
        const touched = new Map(); [...mod, ...add].forEach(x => touched.set(kOf(x), x));
        touched.forEach((tx, k) => { if (delKeys.has(k)) return;
          const list = (segs[k] || []).slice().sort((a, b) => a.st.localeCompare(b.st)), gaps = [], from = effD || TODAY; let mx = null;
          list.forEach(sg => { if (mx != null && sg.st > dayAfter(mx)) gaps.push([dayAfter(mx), dayBefore(sg.st)]); if (mx == null || sg.en > mx) mx = sg.en; });
          if (mx != null && mx < LONG_END) gaps.push([dayAfter(mx), LONG_END]);
          const nm = surName(tx.c, (all.find(x => x[0] === tx.c) || [])[1]), rr0 = (list.map(x => x.rr).filter(Boolean).pop()) || tx.rr;
          gaps.filter(g2 => g2[1] >= from).forEach(g2 => { const a = g2[0] < from ? from : g2[0];
            W(`${nm} 在 ${a} – ${g2[1]} 没有价格，这段时间不收`, `${nm} has no price from ${a} to ${g2[1]}; it is not charged in this period`, SN_SUR, rr0, 8); }); });
        if (rows.length) { G.sur = {chg, add, mod, del: dels}; G.nChg += chg.length + add.length + mod.length + dels.length; }
      }
      G.changed = G.nChg > 0;
      G.cb = G.base ? G.base.n + G.base.added + G.base.removed : 0; G.cs = G.sur ? G.sur.chg.length + G.sur.add.length + G.sur.mod.length + G.sur.del.length : 0;
      /* 已录入的内容（模板再次下载时预填）：基础运费各行、附加费各行（含新增行、改过的结束日期、标了删除的行） */
      G.held = {base: bs ? bs.rows.slice(1).filter(x => !isEmpty(x)).map(x => x.slice(0, 2 + (G.base ? G.base.grid.z.length : 0))) : null,
        sur: su && rows0(su, g.gn).length ? rows0(su, g.gn).map(x => x.slice(0, 11)) : null};
      R.groups[k] = G;
      if (G.inFile) R.inFile.push(k);
    }
    return R;
  }

  /* 错误文件：导入的原文件，出错的格子标红（只有警告的黄底），每个数据页最后一列"问题" */
  function errorFile(R){
    if (!R || !R.sheets) return;
    const marks = {};
    Object.values(R.groups).forEach(G => { G.errors.forEach(e => (marks[e.sheet] ||= []).push({...e, lv: 'E'})); G.warnings.filter(w => w.sheet).forEach(w => (marks[w.sheet] ||= []).push({...w, lv: 'W'})); });
    const sheets = R.sheets.map(s => {
      const ms = marks[s.name] || [], data = s.name !== SN_INFO, byRow = {};
      ms.forEach(m => (byRow[m.r] ||= []).push(m));
      const rows = s.rows.map((row, ri) => {
        const cells = (row || []).map((v, ci) => { const m = (byRow[ri + 1] || []).find(x => x.c === ci); return m ? {v, s: m.lv === 'E' ? 'er' : 'wn'} : v; });
        if (data) { const txt = (byRow[ri + 1] || []).map(m => (m.lv === 'E' ? '错误：' : '警告：') + m.zh).join('；');
          while (cells.length < (s.rows[0] || []).length) cells.push(null);
          cells.push(ri === 0 ? {v: '问题 Problem', s: 'er'} : txt ? {v: txt, s: 'er'} : null); }
        return cells;
      });
      return {name: s.name, rows, widths: data ? [...(s.rows[0] || []).map(() => 13), 60] : [24, 70, 80], freeze: data ? 1 : 0};
    });
    const n = safeFn(R.file.replace(/\.xlsx$/i, '')) + '-错误文件.xlsx';
    XL.save(XL.blob(sheets), n); snack(T('Downloading: ', '已开始下载：') + n);
  }

  /* 给 TPL.resultHtml 用的结果块（一个费用组一块；警告勾选沿用 TPL） */
  function tplRes(R, G, extraW){
    const ws = [...G.warnings, ...(extraW || [])].map(w => ({text: T(w.en, w.zh), zh: w.zh, en: w.en}));
    return {key: null, kind: G.base ? 'base' : 'sur', file: G.gn, ok: !G.errors.length, at: R.at,
      errors: G.errors.map(e => ({row: e.row, col: e.col, problem: T(e.en, e.zh), value: e.value, zh: e.zh, en: e.en})), warnings: ws,
      stats: {rows: G.rows, changed: (G.base ? G.base.n : 0) + (G.sur ? G.sur.chg.length + G.sur.mod.length : 0), added: (G.base ? G.base.added : 0) + (G.sur ? G.sur.add.length : 0), removed: (G.base ? G.base.removed : 0) + (G.sur ? G.sur.del.length : 0)}, errorFile: null};
  }

  /* ---------- 文件拼接 / 裁剪（调价分几次导入；复制为新调价） ---------- */
  const tagInfo = F => { let tag = null;
    for (const sh of (F && F.sheets) || []) { for (const row of sh.rows) { for (const v of row || []) { const m = /TPL-SHIP;[^\s"]+/.exec(str(v)); if (m) { tag = m[0]; break; } } if (tag) break; } if (tag) break; }
    if (!tag) return null;
    const kv = Object.fromEntries(tag.split(';').slice(1).map(x => x.split('=')));
    return {own: kv.OWN || '', keys: (kv.G || '').split(',').filter(Boolean), kinds: (kv.T || '').split(',').filter(Boolean)}; };
  const mkTag = (own, keys, kinds) => `TPL-SHIP;OWN=${own};G=${keys.join(',')};T=${kinds.join(',')}`;
  const retag = (sheets, tag) => sheets.map(sh => ({...sh, rows: sh.rows.map(row => (row || []).map(v => typeof v === 'string' && /TPL-SHIP;/.test(v) ? v.replace(/TPL-SHIP;[^\s"]+/, tag) : v))}));
  /* 本次导入的文件和之前导入的合并：文件里有的费用组（和类型）覆盖之前录入的，没有的保留之前录入的（R09、R10） */
  function merge(prev, F, names){
    const a = tagInfo(prev), b = tagInfo(F);
    if (!a || !b || a.own !== b.own) return F;
    const nm = k => (names && names[k]) || k, keys = [...new Set([...a.keys, ...b.keys])], kinds = [...new Set([...a.kinds, ...b.kinds])];
    const find = (X, n) => X.sheets.find(s => s.name === n);
    const S = [find(F, SN_INFO) || find(prev, SN_INFO)];
    keys.forEach(k => { const n = baseSN(nm(k)), x = find(F, n) || find(prev, n); if (x) S.push(x); });
    const fs = find(F, SN_SUR), ps = find(prev, SN_SUR);
    if (fs || ps) { const head = (fs || ps).rows[0], inF = new Set(fs ? fs.rows.slice(1).filter(x => !isEmpty(x)).map(x => str(x[0])) : []);
      const rows = [head, ...(fs ? fs.rows.slice(1).filter(x => !isEmpty(x)) : []), ...(ps ? ps.rows.slice(1).filter(x => !isEmpty(x) && !inF.has(str(x[0]))) : [])];
      S.push({name: SN_SUR, rows}); }
    return {name: F.name, sheets: retag(S.filter(Boolean), mkTag(a.own, keys, kinds))};
  }
  /* 只保留指定费用组（复制为新调价：确认时被排除的费用组不复制） */
  function restrict(F, keepKeys, names, keepKinds){
    const a0 = tagInfo(F); if (!a0) return F;
    const a = {...a0, kinds: keepKinds ? a0.kinds.filter(k => keepKinds.includes(k === 'BASE' ? 'base' : 'sur')) : a0.kinds};
    const nm = k => (names && names[k]) || k, keep = a.keys.filter(k => keepKeys.includes(k)), gns = new Set(keep.map(nm)), sns = new Set(keep.map(k => baseSN(nm(k))));
    const S = F.sheets.filter(sh => (sh.name.startsWith('基础运费-') ? a.kinds.includes('BASE') && sns.has(sh.name) : sh.name === SN_SUR ? a.kinds.includes('SUR') : true)).map(sh => sh.name === SN_SUR ? {...sh, rows: sh.rows.filter((x, i) => i === 0 || isEmpty(x) || gns.has(str(x[0])))} : sh);
    return {name: F.name, sheets: retag(S, mkTag(a.own, keep, a.kinds))};
  }
  window.SHIP = {merge, restrict, fileName, download, downloadDemo, pick, check, errorFile, tplRes, helpIcon, showRules, rulesHtml, baseOf, surOf, baseSN, sheetsOf, PCT};
})();
