/* 标准报价 demo：导入模板（templates/ 下的真实 xlsx）+ 导入校验演示
 * 口径：d:/code/tmp/qt/spec_1116c.md S2 / S3；校验规则 = review-pending-20261116.md §Q3 原表。
 * 文件和下方数据块由 templates/build_templates.py 生成（数据块整段会被覆盖，不要手改）。
 *
 * 加载：放在 billing-shell.js 之后 <script src="billing-templates.js"></script>
 *   依赖 shell 的 tt / mdi（必需），snack / busy / panel（有就用）；PX / SD 若已加载，keyFor 回退时会用来判断 oz 行 / 计费方式。
 *
 * window.TPL = {
 *   files: { [key]: { file:'templates/xxx.xlsx', kind:'wh', zh, en, svc, fv, cm, svcName, fvName, tid } },
 *   keyFor(kind, ctx)      ctx {serviceId, feeVersionId, chargeMethod}；有精确的用精确的，否则回退到同类模板：
 *                          只有仓内费 wh：版本 → 计费方式（8 视同 11）→ 服务 → wh-4（运费模板由 billing-ship-tpl.js 现场生成）
 *   download(key)          真实下载（<a href download>，file:// 下也能拿到文件）；返回 false = key 不存在
 *   rulesHtml(kind)        这类导入的校验规则（错误 / 警告 / 说明三组），随 tt() 中英；kind 另支持 'dv'（材积系数，页面填写）
 *   showRules(kind)        用 shell 的 panel() 弹出 rulesHtml(kind)
 *   helpIcon(kind)         问号图标（点击 = showRules），放在"导入"按钮旁
 *   pick(kind, ctx)        打开文件选择 → Promise<result>；用户取消 → Promise<null>
 *   check(kind, ctx, fileName)  同步版：按文件名直接给结果（不弹文件框，演示 / 测试用）
 *   resultHtml(result)     通过 / 未通过块：错误表（行号 / 列 / 问题 / 填的值）+"下载错误文件"；警告逐条带"确认"勾选
 *   warningsConfirmed(x)   x = 结果块所在的容器元素（或结果块本身 / 选择器 / result 对象）：
 *                          里面所有结果块的警告都已勾选 → true；没有警告也 = true
 *   canContinue(x)         x 同上：至少有一个结果块，且全部 ok:true、警告全部确认 → true（用来控制"下一步 / 差异预览"按钮）
 * }
 * result = { key, kind, file, ok, errors:[{row,col,problem,value,zh,en}], warnings:[{text,zh,en,row,col}],
 *            stats:{rows,changed,added,removed}, errorFile:null, at:'YYYY-MM-DD HH:mm' }
 *   problem / text 是按当前语言取好的文字；resultHtml 渲染时按 zh / en 重新取。
 *   识别：按文件名里的 TPL-… 标识（浏览器另存时加的 " (1)" 不影响）。不认识、kind 不符、或与 keyFor(kind, ctx) 不符 → ok:false，
 *   错误"不是本页下载的模板或模板类型不符"。ctx 不给 serviceId / feeVersionId / chargeMethod 时只比 kind。
 * 结果块：<div class="tplres" data-key data-ok="1|0" data-confirmed="1|0">；勾选警告时在块上派发冒泡事件 'tpl-warn'
 *   （detail {key, confirmed}），页面可 document.addEventListener('tpl-warn', …) 刷新按钮状态。
 *   勾选状态记在 result 对象上（result.wc），页面重新 render 时用同一个 result 调 resultHtml 不会丢勾选。
 *
 * key 清单（文件 → 服务 / 版本 / 计费方式）：
 *   wh-4  / wh-68 / wh-8 / wh-70 / wh-44 / wh-61 / wh-72 / wh-37 / wh-20 / wh-30
 *                        仓内费，计费方式 2 包材 / 3 按体积 / 4 按库龄 / 5 按库位 / 6 入库 / 12 单品按件 / 7 处理费美国 /
 *                        11 处理费中国 / 9 退货 / 10 杂费；数字 = 费用版本 ID（全部在 PX 里有数据，没有替换）
 */
(function(){
  const D = /*<TPL-DATA>*/{"built":"2026-11-17 14:32","pct":30,"files":{"wh-4":{"file":"templates/TPL-WH-4_Packing Material Fee_仓内费.xlsx","kind":"wh","zh":"仓内费 · 包材费 · 按包材用量","en":"Warehouse fees · Packing Material Fee","svc":1000,"fv":4,"cm":2,"svcName":"Packing Material Fee-CN-20221227","fvName":"Packing Material Fee-CN-20221227","tid":"TPL-WH-4","replaced":null},"wh-68":{"file":"templates/TPL-WH-68_Storage Fee-Cubic Feet_仓内费.xlsx","kind":"wh","zh":"仓内费 · 仓储费 · 按体积（月价）","en":"Warehouse fees · Storage Fee-Cubic Feet","svc":3370,"fv":68,"cm":3,"svcName":"Storage Fee-Cubic Feet-VIP-US-20250226","fvName":"Storage Fee-Cubic Feet-VIP-US-20250226","tid":"TPL-WH-68","replaced":null},"wh-8":{"file":"templates/TPL-WH-8_Storage Fee-Inventory Age_仓内费.xlsx","kind":"wh","zh":"仓内费 · 仓储费 · 按库龄（日价）","en":"Warehouse fees · Storage Fee-Inventory Age","svc":1007,"fv":8,"cm":4,"svcName":"Storage Fee-Inventory Age-20221227","fvName":"Storage Fee-Inventory Age-20221227","tid":"TPL-WH-8","replaced":null},"wh-70":{"file":"templates/TPL-WH-70_Storage Fee-Bin-Pallet-Shelf_仓内费.xlsx","kind":"wh","zh":"仓内费 · 仓储费 · 按库位（月价）","en":"Warehouse fees · Storage Fee-Bin/Pallet/Shelf","svc":3372,"fv":70,"cm":5,"svcName":"Storage Fee-Bin/Pallet/Shelf-VIP-US-20250226","fvName":"Storage Fee-Bin/Pallet/Shelf-VIP-US-20250226","tid":"TPL-WH-70","replaced":null},"wh-44":{"file":"templates/TPL-WH-44_Receiving Fee_仓内费.xlsx","kind":"wh","zh":"仓内费 · 入库费 · 按柜 / 托 / 箱","en":"Warehouse fees · Receiving Fee","svc":2008,"fv":44,"cm":6,"svcName":"Receiving Fee-CN-20230815","fvName":"Receiving Fee-CN-20230815","tid":"TPL-WH-44","replaced":null},"wh-61":{"file":"templates/TPL-WH-61_Receiving Fee By Piece_仓内费.xlsx","kind":"wh","zh":"仓内费 · 入库费 · 单品按件","en":"Warehouse fees · Receiving Fee By Piece","svc":3114,"fv":61,"cm":12,"svcName":"Receiving Fee-CN-20240805","fvName":"Receiving Fee-CN-20240805","tid":"TPL-WH-61","replaced":null},"wh-72":{"file":"templates/TPL-WH-72_Handling Fee-US_仓内费.xlsx","kind":"wh","zh":"仓内费 · 处理费 · 美国（按拣货）","en":"Warehouse fees · Handling Fee-US","svc":3374,"fv":72,"cm":7,"svcName":"Handling Fee-VIP-US-20250226","fvName":"Handling Fee-VIP-US-20250226","tid":"TPL-WH-72","replaced":null},"wh-37":{"file":"templates/TPL-WH-37_Handling Fee-CN-Packing-Standard_仓内费.xlsx","kind":"wh","zh":"仓内费 · 处理费 · 中国（按包裹重量）","en":"Warehouse fees · Handling Fee-CN-Packing-Standard","svc":1008,"fv":37,"cm":11,"svcName":"Handling Fee-CN-20230701(Packing Standard)","fvName":"Handling Fee-CN-20230701(Packing Standard)","tid":"TPL-WH-37","replaced":null},"wh-20":{"file":"templates/TPL-WH-20_Return Fee_仓内费.xlsx","kind":"wh","zh":"仓内费 · 退货费 · 按退货来源","en":"Warehouse fees · Return Fee","svc":1016,"fv":20,"cm":9,"svcName":"Return Fee-CN-20221227","fvName":"Return Fee-CN-20221227","tid":"TPL-WH-20","replaced":null},"wh-30":{"file":"templates/TPL-WH-30_Misc Fee_仓内费.xlsx","kind":"wh","zh":"仓内费 · 杂费 · 固定项目","en":"Warehouse fees · Misc Fee","svc":1123,"fv":30,"cm":10,"svcName":"Misc Fee-CN-20221227","fvName":"Misc Fee-CN-20221227","tid":"TPL-WH-30","replaced":null}},"results":{"wh-4":{"ok":true,"errors":[],"warnings":[],"stats":{"rows":46,"changed":0,"added":0,"removed":0}},"wh-68":{"ok":true,"errors":[],"warnings":[],"stats":{"rows":15,"changed":0,"added":0,"removed":0}},"wh-8":{"ok":true,"errors":[],"warnings":[],"stats":{"rows":160,"changed":0,"added":0,"removed":0}},"wh-70":{"ok":true,"errors":[],"warnings":[],"stats":{"rows":105,"changed":0,"added":0,"removed":0}},"wh-44":{"ok":true,"errors":[],"warnings":[],"stats":{"rows":26,"changed":0,"added":0,"removed":0}},"wh-61":{"ok":true,"errors":[],"warnings":[],"stats":{"rows":37,"changed":0,"added":0,"removed":0}},"wh-72":{"ok":true,"errors":[],"warnings":[],"stats":{"rows":34,"changed":0,"added":0,"removed":0}},"wh-37":{"ok":true,"errors":[],"warnings":[],"stats":{"rows":34,"changed":0,"added":0,"removed":0}},"wh-20":{"ok":true,"errors":[],"warnings":[],"stats":{"rows":6,"changed":0,"added":0,"removed":0}},"wh-30":{"ok":true,"errors":[],"warnings":[],"stats":{"rows":11,"changed":0,"added":0,"removed":0}}},"rules":{"all":[{"lv":"E","zh":"必须用本页下载的模板：模板类型、标准报价要和当前操作一致，表头和工作表名不能改","en":"Use the template downloaded from this page: the template type and standard quote must match the current operation; do not change headers or sheet names"}],"price":[{"lv":"E","zh":"价格是数字、≥ 0、最多 2 位小数，必填格子不能为空","en":"Prices must be numbers, ≥ 0, with at most 2 decimal places; required cells cannot be empty"},{"lv":"W","zh":"新价比当前价变化超过 ±30%（比例为系统参数，可配置）","en":"New price differs from the current price by more than ±30% (a configurable system parameter)"},{"lv":"W","zh":"新价为 0（当前价不为 0）","en":"New price is 0 (current price is not 0)"}],"base":[{"lv":"E","zh":"分区列和该费用组当前的分区一致，不能增删分区列","en":"Zone columns must match the service group's current zones; zone columns cannot be added or removed"},{"lv":"E","zh":"重量行单位只能是 oz 或 lb；同一单位内重量不重复、从小到大","en":"Weight unit must be oz or lb; within a unit, weights must be unique and ascending"},{"lv":"W","zh":"和当前相比新增或删除的重量档，在差异预览里单独列出；删除需要确认","en":"Weight tiers added or removed compared with the current rates are listed separately in the diff preview; removals need confirmation"},{"lv":"W","zh":"同一分区里，重量更大的价格反而更低","en":"Within a zone, a heavier weight has a lower price"}],"sur":[{"lv":"E","zh":"附加费编码必须存在；名称以编码为准","en":"The surcharge code must exist; the name follows the code"},{"lv":"E","zh":"计费条件列不能改","en":"The condition column cannot be changed"},{"lv":"E","zh":"同一编码 + 条件 + 商业 / 住宅的日期段不重叠；开始日期不早于生效时间，结束日期不早于开始日期","en":"Date ranges of the same code + condition + commercial / residential must not overlap; start date cannot be earlier than the effective time, end date cannot be earlier than the start date"}],"wh":[{"lv":"E","zh":"报价项（键）必须是这个标准报价已有的；导入只改价格，新增和删除报价项只能在页面上做","en":"Quote items (keys) must already exist in this standard quote; import only changes prices — add or remove quote items on the page"},{"lv":"N","zh":"按 PM 决定，不按计费方式清单检查缺项、多余项、0 价","en":"Per PM decision, missing / extra items and 0 prices are not checked against the charge method item list"}],"dv":[{"lv":"E","zh":"系数 > 0；分档时阈值和两档系数必填；门槛填写时 > 0","en":"Divisor > 0; when tiered, the threshold and both divisors are required; the minimum volume, if filled, must be > 0"}],"note":[{"lv":"N","zh":"校验未通过时列出\"行号 / 列 / 问题 / 填的值\"，可以下载标红的错误文件","en":"When validation fails, the row / column / problem / value are listed and a file with errors marked in red can be downloaded"}]}}/*</TPL-DATA>*/;
  const FILES = D.files || {}, RES = D.results || {}, RULES = D.rules || {};
  const T = (en, zh) => (typeof tt === 'function' ? tt(en, zh) : en);
  const L = o => T(o.en, o.zh);
  const I = n => (typeof mdi === 'function' ? mdi(n) : '');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const BASE = (() => { const s = document.currentScript && document.currentScript.src; return s ? s.replace(/[^/]*$/, '') : ''; })();
  const now = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };

  /* 标识 → key（同一标识的第一份；标红文件与示例同标识，结果相同） */
  const TID = {};
  Object.keys(FILES).forEach(k => { const t = FILES[k].tid.toUpperCase(); if (!(t in TID)) TID[t] = k; });
  const idOf = name => { const m = String(name || '').toUpperCase().match(/TPL-(WH)(?:-(\d+))?(?![A-Z0-9])/); return m ? TID[m[0]] : null; };
  const baseKey = k => k.replace(/-err(-marked)?$/, '');

  const fvRec = id => { try { return SD.fv.find(f => f.id === id); } catch (e) { return null; } };

  function keyFor(kind, ctx){
    ctx = ctx || {};
    const svc = +ctx.serviceId || null, fv = +ctx.feeVersionId || null;
    let cm = +ctx.chargeMethod || null;
    if (kind === 'wh') {
      if (fv && FILES['wh-' + fv]) return 'wh-' + fv;
      if (!cm && fv) { const r = fvRec(fv); if (r) cm = r.m; }
      if (!cm && svc) { try { const r = SD.fv.find(f => f.s === svc); if (r) cm = r.m; } catch (e) {} }
      if (cm === 8) cm = 11;   // 8 已停用，报价项与 11 相同
      const ks = Object.keys(FILES).filter(k => FILES[k].kind === 'wh');
      return ks.find(k => FILES[k].cm === cm) || ks.find(k => svc && FILES[k].svc === svc) || 'wh-4';
    }
    return null;
  }

  function download(key){
    const f = FILES[key]; if (!f) return false;
    const name = f.file.split('/').pop();
    const a = document.createElement('a');
    a.href = BASE + f.file.split('/').map(encodeURIComponent).join('/');
    a.download = name; a.style.display = 'none';
    document.body.appendChild(a); a.click(); a.remove();
    if (typeof snack === 'function') snack(T('Downloading: ', '已开始下载：') + name);
    return true;
  }

  /* ---------------- 规则 ---------------- */
  const KIND = {base:['Base rates','基础运费'], sur:['Surcharges','附加费'], wh:['Warehouse fees','仓内费'], dv:['Dim divisor','材积系数']};
  function rulesOf(kind){
    if (kind === 'dv') return RULES.dv || [];
    let rs = (RULES.all || []).slice();
    if (kind === 'base' || kind === 'sur' || kind === 'wh') rs = rs.concat(RULES.price || []);
    return rs.concat(RULES[kind] || [], RULES.note || []);
  }
  function rulesHtml(kind){
    const rs = rulesOf(kind);
    const grp = (lv, en, zh, cls) => { const xs = rs.filter(r => r.lv === lv); return xs.length ? `<div class="tplr-g ${cls}"><div class="tplr-t">${T(en, zh)}</div><ol>${xs.map(r => `<li>${esc(L(r))}</li>`).join('')}</ol></div>` : ''; };
    return `<div class="tplrules"><div class="tplr-h">${T(`Import validation · ${KIND[kind] ? KIND[kind][0] : kind}`, `导入校验规则 · ${KIND[kind] ? KIND[kind][1] : kind}`)}</div>`
      + grp('E', 'Errors (block the import)', '错误（阻止通过）', 'e')
      + grp('W', 'Warnings (confirm each to continue)', '警告（逐条确认后继续）', 'w')
      + grp('N', 'Notes', '说明', 'n') + '</div>';
  }
  function showRules(kind){
    if (typeof panel === 'function') panel(T('Import validation rules', '导入校验规则'), rulesHtml(kind), 640);
  }
  const helpIcon = kind => `<span class="hlp tplq" role="button" title="${esc(T('Validation rules', '校验规则'))}" onclick="event.stopPropagation();TPL.showRules('${kind}')">${I('help-circle-outline')}</span>`;

  /* ---------------- 导入 ---------------- */
  const REG = {}; let SEQ = 0;
  function check(kind, ctx, fileName){
    const key = idOf(fileName), f = key && FILES[key];
    const hasCtx = ctx && (ctx.serviceId != null || ctx.feeVersionId != null || ctx.chargeMethod != null);
    const exp = hasCtx ? keyFor(kind, ctx) : null;
    const xlsx = /\.xlsx$/i.test(String(fileName || ''));
    if (!f || !xlsx || f.kind !== kind || (exp && baseKey(key) !== exp)) {
      const zh = '不是本页下载的模板或模板类型不符', en = 'Not a template downloaded from this page, or the template type does not match';
      return { key: key || null, kind, file: fileName, ok: false,
        errors: [{row: '—', col: '—', problem: T(en, zh), value: fileName, zh, en}], warnings: [],
        stats: {rows: 0, changed: 0, added: 0, removed: 0}, errorFile: null, at: now() };
    }
    const r = RES[key];
    const ek = key.replace(/-marked$/, '') + '-marked';
    return { key, kind, file: fileName, ok: r.ok,
      errors: r.errors.map(e => ({row: e.row, col: e.col, problem: T(e.en, e.zh), value: e.value, zh: e.zh, en: e.en})),
      warnings: r.warnings.map(w => ({text: T(w.en, w.zh), zh: w.zh, en: w.en, row: w.row, col: w.col})),
      stats: Object.assign({}, r.stats), errorFile: !r.ok && FILES[ek] ? ek : null, at: now() };
  }
  function pick(kind, ctx){
    return new Promise(resolve => {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = '.xlsx'; inp.style.display = 'none';
      let done = false;
      const fin = v => { if (done) return; done = true; inp.remove(); resolve(v); };
      inp.addEventListener('change', () => {
        const file = inp.files && inp.files[0];
        if (!file) return fin(null);
        const res = check(kind, ctx, file.name);
        if (typeof busy === 'function') { busy(true); setTimeout(() => { busy(false); fin(res); }, 500); } else fin(res);
      });
      inp.addEventListener('cancel', () => fin(null));
      document.body.appendChild(inp);
      inp.click();
    });
  }

  /* ---------------- 结果块 ---------------- */
  const unitOf = kind => ({base:['cell','格'], sur:['row','行'], wh:['item','项']}[kind] || ['row','行']);
  function resultHtml(r){
    if (!r) return '';
    if (r._id == null) { r._id = ++SEQ; REG[r._id] = r; }
    if (!r.wc || r.wc.length !== r.warnings.length) r.wc = r.warnings.map(() => false);
    const conf = !r.warnings.length || r.wc.every(Boolean);
    const F = r.key && FILES[r.key], u = unitOf(r.kind), s = r.stats || {};
    const head = r.ok
      ? `<span class="ic ok">${I('check-circle')}</span>${T('Validation passed', '校验通过')}`
      : `<span class="ic bad">${I('close-circle')}</span>${T('Validation failed', '校验未通过')}`;
    const stat = r.ok ? `<div class="tplres-s">${T(`${s.rows} rows · ${s.changed} ${u[0]}${s.changed === 1 ? '' : 's'} changed · ${s.added} added · ${s.removed} removed`, `共 ${s.rows} 行 · 变化 ${s.changed} ${u[1]} · 新增 ${s.added} · 删除 ${s.removed}`)}${F ? ' · ' + esc(L(F)) : ''}</div>` : '';
    let body = '';
    if (!r.ok) {
      body += `<div class="tplres-m">${T(`${r.errors.length} error${r.errors.length > 1 ? 's' : ''} found. Fix them and import again.`, `发现 ${r.errors.length} 处错误，修改后重新导入。`)}
        ${r.errorFile ? `<button class="xbtn" onclick="TPL.download('${r.errorFile}')">${I('download')}${T('Download error file', '下载错误文件')}</button>` : ''}</div>
        <table class="vt tplres-t"><thead><tr><th style="width:56px">${T('Row', '行号')}</th><th style="width:150px">${T('Column', '列')}</th><th>${T('Problem', '问题')}</th><th style="width:130px">${T('Value', '填的值')}</th></tr></thead>
        <tbody>${r.errors.map(e => `<tr><td>${esc(e.row)}</td><td>${esc(e.col)}</td><td class="st-err">${esc(T(e.en, e.zh))}</td><td>${e.value === '' || e.value == null ? `<span class="tplres-empty">${T('(empty)', '（空）')}</span>` : esc(e.value)}</td></tr>`).join('')}</tbody></table>`;
      if (r.warnings.length) body += `<div class="tplres-w off"><div class="wh">${I('alert-outline')} ${T(`${r.warnings.length} more warning${r.warnings.length > 1 ? 's' : ''} (confirm after the errors are fixed)`, `另有 ${r.warnings.length} 条警告（修正错误后再确认）`)}</div>${r.warnings.map(w => `<div class="wl">${esc(T(w.en, w.zh))}</div>`).join('')}</div>`;
    } else if (r.warnings.length) {
      body += `<div class="tplres-w"><div class="wh">${I('alert-outline')} ${T(`${r.warnings.length} warning${r.warnings.length > 1 ? 's' : ''} — confirm each one to continue`, `${r.warnings.length} 条警告，逐条勾选确认后才能继续`)}<span class="tplres-ws">${conf ? T('All confirmed', '已全部确认') : T('Not confirmed', '未确认')}</span></div>
        ${r.warnings.map((w, i) => `<label><input type="checkbox" class="cb tplw" data-i="${i}" ${r.wc[i] ? 'checked' : ''} onchange="TPL._w(this)"><span>${esc(T(w.en, w.zh))}</span></label>`).join('')}</div>`;
    }
    return `<div class="tplres ${r.ok ? 'ok' : 'bad'} ${r.ok && !conf ? 'unconf' : ''}" data-rid="${r._id}" data-key="${esc(r.key || '')}" data-ok="${r.ok ? 1 : 0}" data-confirmed="${conf ? 1 : 0}">
      <div class="tplres-h">${head}<span class="fn">${esc(r.file || '')}</span><span class="at">${T('Checked at ', '校验于 ')}${esc(r.at || '')}</span></div>${stat}${body}</div>`;
  }
  function _w(cb){
    const b = cb.closest('.tplres'), r = REG[b.dataset.rid];
    const boxes = [...b.querySelectorAll('input.tplw')];
    if (r) r.wc = boxes.map(x => x.checked);
    const ok = boxes.every(x => x.checked);
    b.dataset.confirmed = ok ? '1' : '0';
    b.classList.toggle('unconf', !ok);
    const st = b.querySelector('.tplres-ws'); if (st) st.textContent = ok ? T('All confirmed', '已全部确认') : T('Not confirmed', '未确认');
    b.dispatchEvent(new CustomEvent('tpl-warn', {bubbles: true, detail: {key: b.dataset.key, confirmed: ok}}));
  }
  const blocks = x => {
    if (x == null) x = document;
    if (typeof x === 'string') x = document.querySelector(x);
    if (!x) return [];
    if (x.warnings && x.errors) return null;            // result 对象
    return x.matches && x.matches('.tplres') ? [x] : [...x.querySelectorAll('.tplres')];
  };
  function warningsConfirmed(x){
    const bs = blocks(x);
    if (bs === null) return !x.warnings.length || !!(x.wc && x.wc.length === x.warnings.length && x.wc.every(Boolean));
    return bs.every(b => b.dataset.confirmed === '1');
  }
  function canContinue(x){
    const bs = blocks(x);
    if (bs === null) return !!x.ok && warningsConfirmed(x);
    return bs.length > 0 && bs.every(b => b.dataset.ok === '1' && b.dataset.confirmed === '1');
  }

  /* ---------------- 样式（沿用 shell 变量，只补结果块 / 规则块） ---------------- */
  const css = `
  .tplres{border:1px solid var(--line);border-left:4px solid var(--ok);border-radius:2px;background:#fff;padding:8px 12px;margin:8px 0;font-size:11.375px;line-height:1.5}
  .tplres.bad{border-left-color:#c62828}.tplres.unconf{border-left-color:var(--warn)}
  .tplres-h{display:flex;align-items:center;gap:6px;font-weight:500;font-size:12px}
  .tplres-h .ic{font-size:16px;display:inline-flex}.tplres-h .ic.ok{color:var(--ok)}.tplres-h .ic.bad{color:#c62828}
  .tplres-h .fn{font-weight:400;color:var(--t2);font-size:10.5px;margin-left:6px;word-break:break-all}
  .tplres-h .at{margin-left:auto;font-weight:400;color:var(--t3);font-size:10px;white-space:nowrap}
  .tplres-s{color:var(--t2);margin:2px 0 0 22px;font-size:10.5px}
  .tplres-m{display:flex;align-items:center;gap:10px;margin:6px 0 4px 22px;color:#c62828}
  .tplres .vt.tplres-t{width:100%;margin:4px 0}.tplres .vt.tplres-t td{height:26px}
  .tplres-empty{color:var(--t3)}
  .tplres-w{background:var(--warn-bg);border-radius:2px;padding:6px 10px;margin-top:8px}
  .tplres-w .wh{display:flex;align-items:center;gap:4px;color:var(--warn);font-weight:500;margin-bottom:2px}
  .tplres-w .tplres-ws{margin-left:auto;font-weight:400;font-size:10.5px}
  .tplres[data-confirmed="1"] .tplres-ws{color:var(--ok)}
  .tplres-w label{display:flex;align-items:flex-start;gap:6px;padding:3px 0;cursor:pointer;color:#bf360c}
  .tplres-w label .cb{margin-top:2px;flex:none}
  .tplres-w.off{background:#fafafa}.tplres-w.off .wh{color:var(--t2)}.tplres-w .wl{color:var(--t2);padding:2px 0 2px 18px}
  .tplrules{font-size:11.375px;line-height:1.55}.tplrules .tplr-h{font-weight:500;font-size:12px;margin-bottom:6px}
  .tplrules .tplr-g{margin:6px 0 8px}.tplrules .tplr-t{font-weight:500;margin-bottom:2px}
  .tplrules .e .tplr-t{color:#c62828}.tplrules .w .tplr-t{color:var(--warn)}.tplrules .n .tplr-t{color:var(--t2)}
  .tplrules ol{margin:0;padding-left:20px}.tplrules li{margin:2px 0}
  .hlp.tplq{cursor:pointer}.hlp.tplq:hover{color:var(--primary-2)}`;
  const addCss = () => { if (document.getElementById('tplCss')) return; const st = document.createElement('style'); st.id = 'tplCss'; st.textContent = css; document.head.appendChild(st); };
  if (document.head) addCss(); else document.addEventListener('DOMContentLoaded', addCss);

  window.TPL = { files: FILES, rules: RULES, built: D.built, keyFor, download, rulesHtml, showRules, helpIcon, pick, check, resultHtml, warningsConfirmed, canContinue, _w };
})();
