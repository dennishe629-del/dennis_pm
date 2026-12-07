/* 分区页、偏远地区页共用的取数与合并逻辑（数据见 billing-zone-das-data.js，来自生产只读副本）
 * 术语（2026-11-17 PM 确认）：费用组（service group，客户界面叫"渠道产品"）里有多个渠道（service code），渠道有承运商属性、各自的分区表类型和偏远清单。
 * 业务决策：多分区表 / 多偏远清单的费用组按分区表 / 偏远清单分列（同一费用组里用同一张分区表的渠道合成一列，列名 = 分区表名称；偏远按清单名称），
 * 原"可能分区 / 可能收取"的合并结果保留为汇总行；注明"每票由系统按成本选择承运商，不可指定"。特殊分区值换成好懂的标签。
 * （2026-11-11 的"按承运商逐个列出"已更正：USPS 组里 USPS 的渠道和 UPS 的 M4 共用"USPS & UPS M4"分区表，按承运商会拆成两列）
 */
const CITY = {'10001':'New York, NY','60601':'Chicago, IL','85004':'Phoenix, AZ','30301':'Atlanta, GA','98101':'Seattle, WA','82941':'Pinedale, WY','59001':'Absarokee, MT',
  '99501':'Anchorage, AK','96813':'Honolulu, HI','00901':'San Juan, PR','04021':'Cumberland Center, ME','44101':'Cleveland, OH','94103':'San Francisco, CA','77001':'Houston, TX',
  '33101':'Miami, FL','80202':'Denver, CO','87036':'Mountainair, NM','89001':'Alamo, NV','05001':'White River Junction, VT'};
/* 特殊分区值 → 标签（分区表类型 → 值 → [en, zh]）。正式实现：上线时由研发写入初始标签，以后出现新的特殊值由研发补（没有 ADMIN 维护入口）；没有标签的特殊值显示原值（如 Zone 44） */
const ZSPECIAL = {
  1:{44:['Alaska / Hawaii','阿拉斯加 / 夏威夷'],45:['Puerto Rico','波多黎各'],46:['Alaska / Hawaii (remote)','阿拉斯加 / 夏威夷偏远']},
  2:{9:['Guam & Pacific territories','关岛等太平洋属地']},
  3:{9:['Hawaii','夏威夷'],17:['Alaska','阿拉斯加']},
  4:{125:['Puerto Rico','波多黎各']}, 5:{225:['Puerto Rico','波多黎各']},
  7:{11:['Puerto Rico','波多黎各'],12:['Hawaii','夏威夷'],13:['Alaska','阿拉斯加']},
  15:{9:['Puerto Rico','波多黎各'],12:['Hawaii','夏威夷']},
};
/* 把某分区表类型的原始值转成 {n: 可比较的数字, label: 显示} */
function zoneNorm(type, v){
  const sp = ZSPECIAL[type] && ZSPECIAL[type][v];
  if(sp) return {n:100, label:tt(sp[0],sp[1]), special:true};
  if(v>=102 && v<=108) v-=100; else if(v>=202 && v<=208) v-=200;
  return {n:v, label:'Zone '+v, special:false};
}
ZD.warehouses.sort();
/* CHANNELS = 费用组（客户看到的渠道产品）；ch.codes = 组内渠道 [service code, 承运商, 分区表类型, 偏远清单] */
const CHANNELS = ZD.channels; const chOf = k => CHANNELS.find(c=>c.key===k);
/* 组内渠道按某一属性（分区表类型 / 偏远清单）合成列：{id, name, codes, carriers} */
function groupCols(codes, idx, nameOf){
  const m = new Map();
  codes.forEach(c=>{ const k=c[idx]; if(!m.has(k)) m.set(k,{id:k, name:nameOf(k), codes:[], carriers:[]});
    const g=m.get(k); g.codes.push(c[0]); if(!g.carriers.includes(c[1])) g.carriers.push(c[1]); });
  return [...m.values()];
}
CHANNELS.forEach(ch=>{ ch.zcols = groupCols(ch.codes, 2, t=>ZD.zoneTypes[t]||String(t)); ch.dcols = groupCols(ch.codes, 3, l=>l==null?null:(ZD.dasTypes[l]||String(l))); });
/* 列名：分区表 / 偏远清单名称；未绑定偏远清单的渠道合成一列"无偏远清单"。悬停显示承运商 */
const colName = c => c.name || tt('No DAS list','无偏远清单');
const colTip = c => `${tt('Carrier','承运商')}: ${c.carriers.join(', ')}`;
/* 某费用组从某仓发往某邮编的可能分区（合并各分区表）。返回 null 表示不送达 */
function channelZone(ch, wh, zip){
  const byType = (ZD.zones[zip]||{})[wh]||{};
  const zs = ch.zcols.map(({id:t})=>byType[t]!=null?zoneNorm(t,byType[t]):null).filter(Boolean);
  if(!zs.length) return null;
  return mergeZones(zs);
}
function mergeZones(zs){
  const normal=[...new Set(zs.filter(z=>!z.special).map(z=>z.n))].sort((a,b)=>a-b);
  const sp=[...new Set(zs.filter(z=>z.special).map(z=>z.label))];
  const parts=[]; if(normal.length) parts.push(normal.length===1?'Zone '+normal[0]:`Zone ${normal[0]}–${normal[normal.length-1]}`);
  return {label:parts.concat(sp).join(' / '), min:normal.length?normal[0]:100, max:normal.length?normal[normal.length-1]:100, multi:normal.length>1||(normal.length&&sp.length)||sp.length>1, colorZ:normal.length?normal[0]:8};
}
/* 合并分区表里的 key（如 "2/3"、"44"）→ 显示 */
function mergedKeyLabel(ch, key){
  const vals=key.split('/').map(Number);
  const zs=vals.map(v=>{ for(const {id:t} of ch.zcols){ if(ZSPECIAL[t]&&ZSPECIAL[t][v]) return zoneNorm(t,v); } return zoneNorm(ch.zcols[0].id,v); });
  return mergeZones(zs);
}
/* 偏远：编码 → 偏远等级名称（系统中已有的客户名称） */
const TIER = {RDC:['Delivery Area Surcharge','偏远地址附加费',1],RDR:['Delivery Area Surcharge','偏远地址附加费',1],LDC:['Extended Delivery Area Surcharge','超偏远地址附加费',2],LDR:['Extended Delivery Area Surcharge','超偏远地址附加费',2],CAC:['Remote Area Surcharge','最偏远地区附加费',3],CAR:['Remote Area Surcharge','最偏远地区附加费',3]};
const TIER_SHORT = {1:['DAS','偏远'],2:['Extended DAS','超偏远'],3:['Remote','最偏远']};
const TIER_CLS = {1:'c-warn',2:'c-red',3:'c-purple'};
/* 某邮编在各偏远清单的编码 {清单 ID: [商业, 住宅]}；页面可定义 window.DAS_AT(zip) 按所选日期取（偏远地区页的日期），否则取当前数据 */
const dasEntry = zip => (window.DAS_AT ? window.DAS_AT(zip) : ZD.das[zip]) || {};
/* 某费用组某邮编按地址类型的可能收费（合并各偏远清单）：返回 [{tier, amount}]（去重），空数组 = 不收 */
function channelDas(ch, zip, resi){
  const entry = dasEntry(zip); const price = ZD.prices[ch.key]||{}; const out=[];
  ch.dcols.forEach(({id:list})=>{
    if(!list || !entry[list]) { out.push({tier:0,amount:0}); return; }
    const code = entry[list][resi?1:0]; const p = price[code];
    out.push(p==null?{tier:0,amount:0,unpriced:TIER[code][2]}:{tier:TIER[code][2],amount:p});
  });
  const uniq=[]; out.forEach(o=>{ if(!uniq.some(u=>u.tier===o.tier&&u.amount===o.amount)) uniq.push(o); });
  return uniq;
}
/* 合并 DAS 清单行 "2:RDC:RDR,4:LDC:LDR" → 某费用组按地址类型的可能收费 */
function listRowDas(ch, v, resi){
  const m={}; v.split(',').forEach(s=>{ const [l,cc,cr]=s.split(':'); m[l]=[cc,cr]; });
  const fake={}; fake.__zip=m; const price=ZD.prices[ch.key]||{}; const out=[];
  ch.dcols.forEach(({id:list})=>{ if(!list||!m[list]){ out.push({tier:0,amount:0}); return; } const code=m[list][resi?1:0], p=price[code];
    out.push(p==null?{tier:0,amount:0,unpriced:TIER[code][2]}:{tier:TIER[code][2],amount:p}); });
  const uniq=[]; out.forEach(o=>{ if(!uniq.some(u=>u.tier===o.tier&&u.amount===o.amount)) uniq.push(o); });
  return uniq;
}
/* 收费结果 → 显示文字 */
function dasText(res){
  const charged=res.filter(r=>r.tier>0), free=res.some(r=>r.tier===0);
  if(!charged.length) return {html:`<span class="muted">${tt('No charge','不收')}</span>`, charged:false};
  const tiers=[...new Set(charged.map(r=>r.tier))].sort(), amts=charged.map(r=>r.amount);
  const lo=Math.min(...amts), hi=Math.max(...amts);
  const name=tiers.map(x=>`<span class="chip ${TIER_CLS[x]}">${tt(TIER_SHORT[x][0],TIER_SHORT[x][1])}</span>`).join(' ');
  const money_=lo===hi?'$'+money(lo):`$${money(lo)}–$${money(hi)}`;
  return {html:`${free?`<span class="maybe">${tt('May apply','可能收取')}</span> `:''}${name} <b>${money_}</b>`, charged:true, maybe:free||tiers.length>1};
}
/* ───── 按分区表 / 偏远清单分列（上面的合并函数保留，用于汇总行） ───── */
const NO_PICK = ['The system picks the carrier for each shipment by cost; it cannot be specified','每票由系统按成本选择承运商，不可指定'];
/* 某费用组从某仓发往某邮编：各分区表的分区。m = null 表示用这张分区表的渠道不送达 */
function colZones(ch, wh, zip){
  const byType = (ZD.zones[zip]||{})[wh]||{};
  return ch.zcols.map(c=>{ const t=c.id; if(byType[t]==null) return {col:c, m:null};
    const z=zoneNorm(t,byType[t]); return {col:c, m:{label:z.label, min:z.n, max:z.n, colorZ:z.special?8:z.n, special:z.special}}; });
}
/* 偏远编码 → 本费用组价目表下的收费（价格按费用组，等级按偏远清单）；未配价的等级按计费逻辑不收 */
function dasOne(code, price){
  if(!code) return {tier:0, amount:0};
  const p = price[code]; return p==null ? {tier:0, amount:0, unpriced:TIER[code][2]} : {tier:TIER[code][2], amount:p};
}
/* 某费用组某邮编：各偏远清单的偏远等级与价格 */
function colDas(ch, zip, resi){
  const entry = dasEntry(zip), price = ZD.prices[ch.key]||{};
  return ch.dcols.map(c=>({col:c, r:dasOne(c.id&&entry[c.id]?entry[c.id][resi?1:0]:null, price)}));
}
/* 合并 DAS 清单行 "2:RDC:RDR,4:LDC:LDR" → 各偏远清单的收费 */
function listRowColDas(ch, v, resi){
  const m={}; v.split(',').forEach(s=>{ const [l,cc,cr]=s.split(':'); m[l]=[cc,cr]; });
  const price = ZD.prices[ch.key]||{};
  return ch.dcols.map(c=>({col:c, r:dasOne(c.id&&m[c.id]?m[c.id][resi?1:0]:null, price)}));
}
/* 单个分区表 / 偏远清单列的收费 → 显示 */
function dasOneText(r){
  if(!r.tier) return `<span class="muted">${tt('No charge','不收')}</span>`;
  return `<span class="chip ${TIER_CLS[r.tier]}">${tt(TIER_SHORT[r.tier][0],TIER_SHORT[r.tier][1])}</span> <b>$${money(r.amount)}</b>`;
}
const parseZips = raw => raw.split(/[\s,，;]+/).map(s=>s.trim()).filter(Boolean);
const OMS_NAV = act => 'OMS:' + act;
