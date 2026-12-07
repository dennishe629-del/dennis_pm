/* 报价更新记录（2026-11-18 PM 决定：取消"客户报价版本"，改为"按日期查看 + 报价更新记录"）。
 * OMS「我的报价 › 报价更新记录」与 ADMIN「设置客户报价 › 报价修改记录」共用同一份数据 QLOG 和同一个详情弹窗 qlDetail（四列表格 qvDetail、下载明细 qlDownload）。
 * 演示客户：Beta Trading（公司 3045，按直客演示）。今天 = 2026-11-11。
 * 依赖 billing-shell.js 的 tt / t / mdi / money / busy / snack / vtable（在调用时才用到）。
 */
const Q_TODAY = '2026-11-11';
const Q_CO = 'Beta_Trading';
const Q_MIN = '2025-01-01';   /* 最早可查看 / 导出的日期（上线前的历史从 2025-01-01 起回溯） */
/* 更新内容分类（客户可见名称），顺序即展示顺序。2026-11-19：分区表、偏远邮编清单的变化也进记录（不提醒） */
const QCAT = {ship:['Shipping','运费'],sur:['Surcharges','附加费'],zone:['Zone Chart','分区表'],das:['DAS ZIP Codes','偏远邮编清单'],recv:['Receiving Fees','入库费'],handling:['Handling Fees','处理费'],storage:['Storage Fees','仓储费'],
  ret:['Return Fees','退货费'],pack:['Packing Fees','包材费'],misc:['Misc Fees','杂费'],notice:['Quote Notes','报价说明']};
const QU = {ctn:['ctn','箱'],ea:['ea','件'],cbm:['CBM','CBM'],sku:['SKU type','SKU 种类'],m3:['m³/day','m³/天'],pkg:['pkg','包裹'],pc:['pc','个'],pic:['pic','张'],plt:['plt','托']};

/* 明细行（2026-11-19 PM 决定：详情 = 弹窗 + 四列表格 费用类型 | 项目 | 更新前 | 更新后；不写原价 / 新价 / 变化，不算百分比；新增 = 更新前"—"，删除 = 更新后"—"）。
 * 一行 = {cat 分类（更新内容摘要用）, ft 费用类型 [en, zh], name 项目 [en, zh], b / a 更新前 / 更新后 [en, zh]|null, m 合并一格的文字, rows() 下载明细的逐项行, svc 渠道产品}
 * 费用类型按报价页签：运费（二级：附加费 / 材积系数 / 基础运费 / 渠道产品 / 分区表 / 偏远邮编清单）/ 入库费 / 仓储费 / 处理费 / 退货费 / 包材费 / 杂费 / 报价说明 */
const QFT = {base:['Shipping · Base Rates','运费 · 基础运费'], sur:['Shipping · Surcharges','运费 · 附加费'], dv:['Shipping · Dim Divisor','运费 · 材积系数'],
  avail:['Shipping · Service Group','运费 · 渠道产品'], zone:['Shipping · Zone Chart','运费 · 分区表'], das:['Shipping · DAS ZIP Codes','运费 · 偏远邮编清单'],
  recv:['Receiving Fees','入库费'], storage:['Storage Fees','仓储费'], handling:['Handling Fees','处理费'], ret:['Return Fees','退货费'], pack:['Packing Fees','包材费'], misc:['Misc Fees','杂费'], notice:['Quote Notes','报价说明']};
const qFtOf = cat => cat==='ship' ? QFT.base : QFT[cat];
const qPr = (p,u) => p==null ? null : [`$${Number(p).toFixed(2)}${u?` / ${u[0]}`:''}`, `$${Number(p).toFixed(2)}${u?` / ${u[1]}`:''}`];
/* 调价 / 新增 / 删除（报价项名称（范围 / 条件）；附加费 = 渠道产品 · 附加费名称（适用条件）） */
const qChg = (cat,en,zh,o,n,u) => ({cat, ft:qFtOf(cat), name:[en,zh], b:qPr(o,u), a:qPr(n,u)});
const qAdd = (cat,en,zh,n,u) => ({cat, ft:qFtOf(cat), name:[en,zh], b:null, a:qPr(n,u)});
const qDel = (cat,en,zh,o,u) => ({cat, ft:qFtOf(cat), name:[en,zh], b:qPr(o,u), a:null});
/* 报价说明：章节 · 第 n 条，更新前 / 更新后 = 原文（长文截断，悬停 / 点击看全文） */
const qTxt = (cat,en,zh,o,n) => ({cat, ft:QFT.notice, name:[en,zh], b:o, a:n, txt:true});
/* 合并一格：基础运费（渠道产品 · 基础运费；"共调整 n 格，见明细文件"，明细逐格）、报价说明整体替换等 */
const shipSum = n => [`${n.toLocaleString('en-US')} cells changed, see the detail file`, `共调整 ${n.toLocaleString('en-US')} 格，见明细文件`];
const qSum = (cat,en,zh,text,rows) => cat==='ship'
  ? {cat, svc:en, ft:QFT.base, name:[`${en} · Base Rates`,`${zh} · 基础运费`], m:text, rows}
  : {cat, ft:qFtOf(cat), name:[en,zh], m:text, rows};
/* 渠道产品可用 / 不可用 */
const QAV = [['Unavailable','不可用'],['Available','可用']];
const qAvail = (svc,o,n) => ({cat:'ship', svc, ft:QFT.avail, name:[svc,svc], b:QAV[+o], a:QAV[+n]});
/* 材积系数：渠道产品 · 材积系数；分档写"< 6,912 in³：250；≥ 6,912 in³：225" */
const qDv = (svc,o,n) => ({cat:'ship', svc, ft:QFT.dv, name:[`${svc} · Dim Divisor`,`${svc} · 材积系数`], b:[String(o[0]),String(o[1])], a:[String(n[0]),String(n[1])]});
/* 基础运费逐格（演示：150 个重量档 × Zone 2–8 = 1,050 格；价格按我的报价页的演示公式） */
const qCell = (base,w,z) => base+(z-2)*.42+(w-1)*.48*(1+(z-2)*.08);
const qCells = (svc,base,fo,fn) => () => { const out=[]; for(let w=1;w<=150;w++) for(let z=2;z<=8;z++){ const p=qCell(base,w,z);
  out.push([QFT.base,[`${svc} · ${w} lb · Zone ${z}`,`${svc} · ${w} lb · Zone ${z}`],'$'+(p*fo(z,w)).toFixed(2),'$'+(p*fn(z,w)).toFixed(2)]); } return out; };
/* 分区表：渠道产品 · 分区表（承运商 · 仓库），"调整 n 个邮编段，见明细文件"；明细逐邮编段 */
const qZoneTxt = z => z==null ? ['Not delivered','不送达'] : ['Zone '+z,'Zone '+z];
const qZone = (svc,carrier,wh,segs) => ({cat:'zone', svc, ft:QFT.zone, name:[`${svc} · Zone Chart (${carrier} · ${wh})`,`${svc} · 分区表（${carrier} · ${wh}）`],
  m:[`${segs.length} ZIP ranges adjusted, see the detail file`,`调整 ${segs.length} 个邮编段，见明细文件`],
  rows:()=>segs.map(([s,e,o,n])=>{ const r=`${String(s).padStart(5,'0')} – ${String(e).padStart(5,'0')}`; return [QFT.zone,[`${svc} · ${carrier} · ${wh} · ${r}`,`${svc} · ${carrier} · ${wh} · ${r}`],qZoneTxt(o),qZoneTxt(n)]; })});
/* 偏远邮编清单：渠道产品 · 偏远邮编清单（承运商），"新增 n 个、移除 m 个、等级变化 k 个，见明细文件"；明细逐邮编（更新前 / 更新后 = 偏远等级） */
const QTIER = {RD:['DAS','偏远'], LD:['Extended DAS','超偏远'], CA:['Remote','最偏远']};
const qDas = (svc,carrier,chg) => { const add=chg.filter(c=>!c[1]).length, rm=chg.filter(c=>!c[2]).length, k=chg.length-add-rm;
  return {cat:'das', svc, ft:QFT.das, name:[`${svc} · DAS ZIP Codes (${carrier})`,`${svc} · 偏远邮编清单（${carrier}）`],
    m:[`${add} added, ${rm} removed, ${k} tier changes, see the detail file`,`新增 ${add} 个、移除 ${rm} 个、等级变化 ${k} 个，见明细文件`],
    rows:()=>chg.map(([z,o,n])=>[QFT.das,[`${svc} · ${carrier} · ${z}`,`${svc} · ${carrier} · ${z}`],o?QTIER[o]:null,n?QTIER[n]:null])}; };
/* 2026-11-19 起 GOFO 新分区表与旧表的差异（生产只读导出比对，客户可用的 4 个仓）：[邮编起, 邮编止, 旧分区, 新分区]，null = 不送达 */
const QGOFO = {"SG-ABE1":[[21005,21005,3,null],[21869,21869,3,null],[27804,27804,null,4],[28560,28560,null,4],[35034,35034,5,null],[35042,35042,5,null],[35091,35091,5,null],[35116,35116,5,null],[35184,35184,5,null],[37020,37020,5,null],[37037,37037,5,null],[37616,37616,4,null],[37643,37643,4,null],[37716,37716,5,null],[37743,37743,5,null],[37840,37840,5,null],[38661,38661,5,null],[41001,41001,4,null],[41091,41091,4,null],[43021,43021,4,null],[43162,43162,4,null],[44023,44023,4,null],[44064,44064,4,null],[44094,44094,4,null],[44266,44266,4,null],[45103,45103,4,null],[45107,45107,4,null],[46034,46034,5,null],[46069,46069,5,null],[46118,46118,5,null],[46157,46157,5,null],[48005,48005,4,null],[48050,48050,4,null],[48062,48062,4,null],[48096,48096,4,null],[48130,48130,4,null],[48158,48158,4,null],[49460,49460,5,null],[49464,49464,5,null],[55359,55359,6,null],[61523,61523,5,null],[61535,61535,5,null],[62243,62243,5,null],[63038,63038,5,null],[64078,64078,6,null],[66052,66052,6,null],[70437,70437,6,null],[70647,70647,6,null],[70754,70754,6,null],[76577,76577,7,null],[78066,78066,7,null],[78069,78069,7,null],[78612,78612,7,null],[78616,78616,7,null],[78645,78645,7,null],[78662,78662,7,null],[78669,78669,7,null],[78733,78733,7,null],[78736,78736,7,null],[78861,78861,7,null],[78957,78957,7,null],[87402,87402,null,8]],"SG-MDW1":[[21005,21005,5,null],[21869,21869,5,null],[27804,27804,null,5],[28560,28560,null,5],[35034,35034,4,null],[35042,35042,4,null],[35091,35091,4,null],[35116,35116,4,null],[35184,35184,4,null],[37020,37020,4,null],[37037,37037,4,null],[37616,37616,4,null],[37643,37643,4,null],[37716,37716,4,null],[37743,37743,4,null],[37840,37840,4,null],[38661,38661,4,null],[41001,41001,4,null],[41091,41091,4,null],[43021,43021,4,null],[43162,43162,4,null],[44023,44023,4,null],[44064,44064,4,null],[44094,44094,4,null],[44266,44266,4,null],[45103,45103,4,null],[45107,45107,4,null],[46034,46034,3,null],[46069,46069,3,null],[46118,46118,3,null],[46157,46157,3,null],[48005,48005,3,null],[48050,48050,3,null],[48062,48062,3,null],[48096,48096,3,null],[48130,48130,3,null],[48158,48158,3,null],[49460,49460,3,null],[49464,49464,3,null],[55359,55359,4,null],[61523,61523,2,null],[61535,61535,2,null],[62243,62243,3,null],[63038,63038,3,null],[64078,64078,4,null],[66052,66052,4,null],[70437,70437,5,null],[70647,70647,5,null],[70754,70754,5,null],[76577,76577,5,null],[78066,78066,6,null],[78069,78069,6,null],[78612,78612,5,null],[78616,78616,5,null],[78645,78645,5,null],[78662,78662,5,null],[78669,78669,5,null],[78733,78733,5,null],[78736,78736,5,null],[78861,78861,6,null],[78957,78957,5,null],[87402,87402,null,6]],"SG-ONT5":[[21005,21005,8,null],[21869,21869,8,null],[27804,27804,null,8],[28560,28560,null,8],[35034,35034,7,null],[35042,35042,7,null],[35091,35091,7,null],[35116,35116,8,null],[35184,35184,8,null],[37020,37020,7,null],[37037,37037,7,null],[37616,37616,8,null],[37643,37643,8,null],[37716,37716,8,null],[37743,37743,8,null],[37840,37840,8,null],[38661,38661,7,null],[41001,41001,8,null],[41091,41091,8,null],[43021,43021,8,null],[43162,43162,8,null],[44023,44023,8,null],[44064,44064,8,null],[44094,44094,8,null],[44266,44266,8,null],[45103,45103,8,null],[45107,45107,8,null],[46034,46034,8,null],[46069,46069,8,null],[46118,46118,8,null],[46157,46157,8,null],[48005,48005,8,null],[48050,48050,8,null],[48062,48062,8,null],[48096,48096,8,null],[48130,48130,8,null],[48158,48158,8,null],[49460,49460,8,null],[49464,49464,8,null],[55359,55359,7,null],[61523,61523,7,null],[61535,61535,7,null],[62243,62243,7,null],[63038,63038,7,null],[64078,64078,6,null],[66052,66052,6,null],[70437,70437,7,null],[70647,70647,7,null],[70754,70754,7,null],[76577,76577,6,null],[78066,78066,6,null],[78069,78069,6,null],[78612,78612,6,null],[78616,78616,6,null],[78645,78645,6,null],[78662,78662,6,null],[78669,78669,6,null],[78733,78733,6,null],[78736,78736,6,null],[78861,78861,6,null],[78957,78957,6,null],[87402,87402,null,4]],"SG-SMF1":[[21005,21005,8,null],[21869,21869,8,null],[27804,27804,null,8],[28560,28560,null,8],[35034,35034,8,null],[35042,35042,8,null],[35091,35091,8,null],[35116,35116,8,null],[35184,35184,8,null],[37020,37020,8,null],[37037,37037,8,null],[37616,37616,8,null],[37643,37643,8,null],[37716,37716,8,null],[37743,37743,8,null],[37840,37840,8,null],[38661,38661,8,null],[41001,41001,8,null],[41091,41091,8,null],[43021,43021,8,null],[43162,43162,8,null],[44023,44023,8,null],[44064,44064,8,null],[44094,44094,8,null],[44266,44266,8,null],[45103,45103,8,null],[45107,45107,8,null],[46034,46034,8,null],[46069,46069,8,null],[46118,46118,8,null],[46157,46157,8,null],[48005,48005,8,null],[48050,48050,8,null],[48062,48062,8,null],[48096,48096,8,null],[48130,48130,8,null],[48158,48158,8,null],[49460,49460,8,null],[49464,49464,8,null],[55359,55359,7,null],[61523,61523,7,null],[61535,61535,7,null],[62243,62243,7,null],[63038,63038,7,null],[64078,64078,7,null],[66052,66052,7,null],[70437,70437,8,null],[70647,70647,7,null],[70754,70754,8,null],[76577,76577,7,null],[78066,78066,7,null],[78069,78069,7,null],[78612,78612,7,null],[78616,78616,7,null],[78645,78645,7,null],[78662,78662,7,null],[78669,78669,7,null],[78733,78733,7,null],[78736,78736,7,null],[78861,78861,7,null],[78957,78957,7,null],[87402,87402,null,5]]};

/* 报价修改记录：一行 = 一次实际改变该客户报价的操作（生效前后比对无差异不记）；明细 = 生效前后逐项比对（演示为固定结果，正式系统查看时现算，不存快照）。
 * src = 更新来源（仅 ADMIN 可见）：std 标准报价 / custom 定制价 / setting 报价设置 / notice 报价说明 / zd 分区 / 偏远；at / by = 更新时间 / 更新人（仅 ADMIN 可见，回溯记录没有；分区 / 偏远 = 导入时间 / 导入人）。
 * note = 更新说明（客户可见）：只有一段文字（维护时填英文），客户界面和 ADMIN 都原样显示，不随界面语言切换；回溯记录、分区 / 偏远记录没有。
 * 只有填写了更新说明的修改才发站内信（方案 B）；quiet = 分区 / 偏远记录：不发站内信、不触发"有更新"提示条和"新"标记；wd = 撤回时间：客户端和 ADMIN 都不显示（已提醒过的发取消提醒） */
const QLSRC = {std:['Standard Quote','标准报价'], custom:['Custom Price','定制价'], setting:['Quote Settings','报价设置'], notice:['Quote Notes','报价说明'], zd:['Zones / DAS','分区 / 偏远']};
let QLID = 100;
const QFG = qCells('FedEx Ground',7.6,()=>1,(z,w)=>1.05+.003*(z-2)+(w>=150?.004:0));   /* 2027-01-05 FedEx Ground 调价 */
const qOld = (svc,base) => qCells(svc,base,z=>1/(1.045+.003*(z-2)),()=>1);             /* 2026-01-05 年度调价（回溯） */
const QLOG = [
  {id:1, src:'std', eff:'2027-01-05 00:00', at:'2026-11-10 16:20', by:'lily.chen', note:'FedEx Ground 2027 rate increase',
   items:[qSum('ship','FedEx Ground','FedEx Ground',shipSum(1050),QFG),
          qChg('sur','FedEx Ground · Additional Handling - Weight (Zone 7–8) (actual weight over 50 lb)','FedEx Ground · 超重附加费（Zone 7–8）（实际重量超过 50 lb）',10.18,10.78,QU.pkg),
          qChg('sur','FedEx Ground · Residential Surcharge (delivery to a residential address)','FedEx Ground · 住宅地址附加费（收件地址为住宅）',2.98,3.15,QU.pkg)]},
  {id:2, src:'notice', eff:'2027-01-05 00:00', at:'2026-11-10 15:40', by:'tom.li', note:'Order cut-off time updated',
   items:[qTxt('notice','Customer Notices · No. 16','客户须知 · 第 16 条',
     ['Orders placed before 12:00 local time on business days are shipped the same day; orders after 12:00 are shipped the next business day. Cut-off times may change during peak season and holidays.','工作日当地时间 12:00 前下单的订单当天发出，12:00 后的订单次个工作日发出；旺季和节假日截单时间可能调整。'],
     ['Orders placed before 14:00 local time on business days are shipped the same day; orders after 14:00 are shipped the next business day. Cut-off times may change during peak season and holidays.','工作日当地时间 14:00 前下单的订单当天发出，14:00 后的订单次个工作日发出；旺季和节假日截单时间可能调整。'])]},
  {id:3, src:'custom', eff:'2026-11-09 22:05', at:'2026-11-09 22:05', by:'lily.chen', note:'Carton overweight receiving surcharge adjusted',
   items:[qChg('recv','Carton Overweight (carton > 50 lb)','单箱卸货超重费（单箱 > 50 lb）',1,1.5,QU.ctn)]},
  {id:4, src:'std', eff:'2026-10-20 00:00', at:'2026-10-13 15:02', by:'tom.li', note:'USPS rate change', wd:'2026-10-16 11:40',
   items:[qSum('ship','USPS','USPS',shipSum(1050),qCells('USPS',5.9,()=>1,()=>1.031))]},
  {id:5, src:'setting', eff:'2026-09-23 19:18', at:'2026-09-23 19:18', by:'amy.wu', note:'Receiving fees now charged per piece',
   items:[qAdd('recv','Unloading by piece (0 < X ≤ 5 lb)','卸货费（按件计费，0 < X ≤ 5 lb）',.1,QU.ea),
          qDel('recv','Loose Carton Unloading','散箱卸货费',2,QU.ctn),
          qDel('recv','Loose Pallet Unloading','散托卸货费',7.5,QU.cbm),
          qChg('recv','Receiving Handling / Putaway','入库处理费 / 上架',.1,0,QU.ea)]},
  {id:6, src:'std', eff:'2026-06-01 00:00', at:'2026-05-20 10:00', by:'tom.li', note:'Carrier mid-year surcharge update',
   items:[qChg('sur','FedEx Ground · Additional Handling - Weight (Zone 7–8) (actual weight over 50 lb)','FedEx Ground · 超重附加费（Zone 7–8）（实际重量超过 50 lb）',9.6,10.18,QU.pkg),
          qChg('sur','FedEx Ground · Residential Surcharge (delivery to a residential address)','FedEx Ground · 住宅地址附加费（收件地址为住宅）',2.85,2.98,QU.pkg)]},
  {id:7, src:'std', eff:'2026-01-05 00:00', at:null, by:null, note:null,   /* 上线前回溯：按价格分段生成，没有更新人、更新时间、更新说明 */
   items:[qSum('ship','FedEx Ground','FedEx Ground',shipSum(1050),qOld('FedEx Ground',7.6)),
          qSum('ship','USPS','USPS',shipSum(1050),qOld('USPS',5.9)),
          qSum('ship','Amazon Shipping Ground','Amazon Shipping Ground',shipSum(1050),qOld('Amazon Shipping Ground',6.8)),
          qAvail('GOFO Parcel',false,true),
          qChg('storage','Standard Storage (age 31–60 days)','标准存储（库龄 31–60 天）',.36,.4,QU.m3),
          qChg('storage','Standard Storage (age 61–90 days)','标准存储（库龄 61–90 天）',.42,.48,QU.m3)]},
  {id:8, src:'setting', eff:'2025-03-01 00:00', at:null, by:null, note:null,   /* 上线前回溯：开始使用包材报价 */
   items:[qAdd('pack','Carton S','纸箱 S',.9,QU.pc),qAdd('pack','Carton M','纸箱 M',1.1,QU.pc),qAdd('pack','Carton L','纸箱 L',1.4,QU.pc),qAdd('pack','Bubble Mailer','气泡袋',.35,QU.pc)]},
  /* 分区 / 偏远（2026-11-19 PM 决定）：进报价更新记录但不提醒；分区只记客户可用仓库有变化的；更新说明为空 */
  {id:9, src:'zd', eff:'2026-11-19 00:00', at:'2026-11-10 11:05', by:'kevin.zhao', note:null, quiet:true,
   items:Object.keys(QGOFO).map(w=>qZone('GOFO Parcel','GOFO',w,QGOFO[w]))},
  {id:10, src:'zd', eff:'2027-01-01 00:00', at:'2026-11-10 14:30', by:'kevin.zhao', note:null, quiet:true,   /* 与偏远邮编清单子页签的演示数据一致 */
   items:[qDas('Amazon Shipping Ground','Amazon Shipping',[['01003',null,'RD'],['01009',null,'LD'],['85004',null,'RD'],['01007','RD',null],['01010','RD',null]])]},
];
/* 今天显示此刻的报价，其他日期显示当天结束时的报价（演示数据今天没有变化，按日期比较即可）。
 * 客户上次打开「报价更新记录」的时间：之后新增的记录 = 新记录（提示条 + 页签"新"标记）；打开后更新为当前时间。分区 / 偏远记录（quiet）不算新记录 */
let Q_SEEN = '2026-11-10 09:31';
const qlShown = () => QLOG.filter(r=>!r.wd);                                        /* 撤回的不显示 */
const qlCustomer = () => qlShown().slice().sort((a,b)=>b.eff.localeCompare(a.eff));   /* 客户端：按生效时间倒序 */
const qlNew = () => qlShown().filter(r=>r.at && r.at>Q_SEEN && !r.quiet);
const qlUpcoming = r => r.eff.slice(0,10) > Q_TODAY;

/* 费用类型统一写法（2026-11-19 PM）：列表"更新内容"摘要、详情弹窗、下载明细、ADMIN 报价修改记录、保存预览都用 QFT 这一套名称，顺序即 QFT 的顺序 */
const qFtKey = i => Object.keys(QFT).find(k=>QFT[k]===i.ft);
const qvCats = items => Object.keys(QFT).filter(k=>items.some(i=>i.ft===QFT[k]));
const qvCatText = items => qvCats(items).map(k=>tt(...QFT[k])).join(tt(', ','、'));
const qvEsc = s => String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
/* 更新内容摘要："{费用类型}（{渠道产品或 n 项}）"，多个用"；"分隔；运费类按渠道产品，报价说明写章节名，其余写项数 */
const qSvcOf = i => i.svc || (i.ft===QFT.notice ? tt(...i.name).split(' · ')[0] : /^(Shipping|运费)/.test(i.ft[0]) ? i.name[0].split(' · ')[0] : null);
function qlContent(items){
  return qvCats(items).map(k=>{
    const rows=items.filter(i=>i.ft===QFT[k]), svcs=rows.map(qSvcOf), ft=tt(...QFT[k]);
    return svcs.every(Boolean) ? `${ft}${tt(' (','（')}${[...new Set(svcs)].join(tt(', ','、'))}${tt(')','）')}` : `${ft}${tt(` (${rows.length} item${rows.length>1?'s':''})`,`（${rows.length} 项）`)}`;
  }).join(tt('; ','；')) || '—';
}
/* 列表：admin = ADMIN 报价修改记录（列不变）；否则 = OMS 报价更新记录（生效时间、更新内容、更新说明；不显示更新来源 / 更新时间 / 更新人）。👁 = 详情弹窗（两端同一个） */
function qlTable(list, admin=true){
  const cols=admin
    ? [{h:tt('Actions','操作'),w:'56px'},{h:tt('Source','更新来源'),w:'100px'},{h:tt('Changes','更新内容'),w:'30%'},{h:tt('Update Note','更新说明')},
       {h:tt('Effective','生效时间'),w:'130px'},{h:tt('Updated At','更新时间'),w:'130px'},{h:tt('Updated By','更新人'),w:'90px'}]
    : [{h:tt('Actions','操作'),w:'56px'},{h:tt('Effective','生效时间'),w:'200px'},{h:tt('Changes','更新内容'),w:'38%'},{h:tt('Update Note','更新说明')}];
  const rows=list.map((r,i)=>{
    const eye=`<button class="ibtn" data-eye="${r.id}" title="${tt('View details','查看详情')}" onclick="qlDetail(${r.id})">${mdi('eye-outline')}</button>`;
    const up=!admin&&qlUpcoming(r)?` <span class="st-warn up-tag">${tt('Upcoming','即将生效')}</span>`:'';
    return admin
      ? `<tr data-log="${i}" data-id="${r.id}"><td>${eye}</td><td>${tt(...QLSRC[r.src])}</td><td>${qlContent(r.items)}</td><td>${r.note?qvEsc(r.note):'—'}</td><td>${r.eff}</td><td>${r.at||'—'}</td><td>${r.by||'—'}</td></tr>`
      : `<tr data-log="${i}" data-id="${r.id}"><td>${eye}</td><td style="white-space:nowrap">${r.eff}${up}</td><td>${qlContent(r.items)}</td><td>${r.note?qvEsc(r.note):'—'}</td></tr>`;
  }).join('');
  return vtable({cols,rows,bar:false,foot:list.length?`1-${list.length} of ${list.length}`:true});
}
/* 四列表格：费用类型 | 项目 | 更新前 | 更新后（ADMIN 保存报价的"客户将看到的更新"预览也用它）。合并项跨"更新前 / 更新后"两列；报价说明原文截断，悬停 / 点击看全文 */
function qvDetail(items){
  if(!items.length) return `<div class="qd-foot">—</div>`;
  const cell=(v,txt)=>{ if(v==null) return '—'; const s=qvEsc(tt(...v)); return txt?`<span class="qtxt" title="${s}" onclick="this.classList.toggle('full')">${s}</span>`:s; };
  const body=items.map(i=>`<tr><td>${tt(...i.ft)}</td><td>${qvEsc(tt(...i.name))}</td>${i.m?`<td colspan="2" class="qm">${tt(...i.m)}</td>`:`<td>${cell(i.b,i.txt)}</td><td>${cell(i.a,i.txt)}</td>`}</tr>`).join('');
  return `<table class="qd-t qdl-t" id="qdlTbl"><thead><tr><th style="width:17%">${tt('Fee Type','费用类型')}</th><th style="width:37%">${tt('Item','项目')}</th><th>${tt('Before','更新前')}</th><th>${tt('After','更新后')}</th></tr></thead><tbody>${body}</tbody></table>`;
}
/* 详情弹窗（OMS 报价更新记录 👁、ADMIN 报价修改记录 👁 共用）：标题"报价更新 · {生效时间}"；顶部 更新内容摘要 + 更新说明（有则显示）；右上 ⤓ 下载明细 */
function qlDetail(id){
  const r=QLOG.find(x=>x.id===id); if(!r) return;
  panel(`${tt('Quote Update','报价更新')} · ${r.eff}`, `<div class="qdl-top" id="qdlTop"><div><div class="qdl-sum" id="qdlSum">${qlContent(r.items)}</div>${r.note?`<div class="qdl-note" id="qdlNote">${tt('Update note: ','更新说明：')}${qvEsc(r.note)}</div>`:''}</div>
    <button class="ibtn" id="qdlDl" title="${tt('Download details','下载明细')}" onclick="qlDownload(${r.id})">${mdi('download')}</button></div>${qvDetail(r.items)}`, 880);
}
/* 下载明细：本次变化的全部逐项明细（基础运费逐格、分区表逐邮编段、偏远逐邮编），列同弹窗；语言跟随界面。demo 生成 CSV（UTF-8 BOM） */
function qlDownload(id){
  const r=QLOG.find(x=>x.id===id); if(!r) return;
  const v=x=>x==null?'—':Array.isArray(x)?tt(...x):x, esc=x=>`"${String(x).replace(/"/g,'""')}"`;
  const rows=[]; r.items.forEach(i=>{ if(i.rows) i.rows().forEach(x=>rows.push(x)); else rows.push([i.ft,i.name,i.m||i.b,i.m||i.a]); });
  const lines=[[tt('Fee Type','费用类型'),tt('Item','项目'),tt('Before','更新前'),tt('After','更新后')]].concat(rows.map(x=>[v(x[0]),v(x[1]),v(x[2]),v(x[3])]));
  const name=`ShipSage_Quote_Update_Details_${Q_CO}_${r.eff.slice(0,10)}.csv`;
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob(['\ufeff'+lines.map(l=>l.map(esc).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'})); a.download=name;
  document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },500);
  snack(tt(`Downloaded ${name}`,`已下载 ${name}`));
}

/* 'YYYY-MM-DD HH:MM:SS' 加减秒（本地时间） */
function qShift(s, sec){ const d=new Date(s.replace(' ','T')); d.setSeconds(d.getSeconds()+sec); const p=n=>String(n).padStart(2,'0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; }

/* 导出：按所选日期实时合成 → 异步生成 → 右上角下载提示。文件名用日期；样例文件固定为报价日期 2026-11-09（rate-card 目录），语言按选择 */
const qFile = key => `ShipSage_Rate_Card_${Q_CO}_${key}.xlsx`;   /* 语言跟随界面，文件名不带语言后缀（2026-11-18 PM 决定 A） */
const QSAMPLE = lang => `rate-card/ShipSage_Rate_Card_${Q_CO}_2026-11-09_${lang}.xlsx`;
const QDL = [];
function qExport(name, lang){
  busy(true);
  setTimeout(()=>{ busy(false);
    const href=QSAMPLE(lang);
    QDL.unshift({name,href});
    document.querySelectorAll('.dltoast').forEach(e=>e.remove());
    document.body.insertAdjacentHTML('beforeend',`<div class="dltoast" id="dltoast"><span class="ic">${mdi('file-excel-outline')}</span>
      <div><div class="ti">${tt('Quote file is ready','报价文件已生成')}</div><div class="fn">${name}</div></div>
      <a href="${href}" download="${name}">${tt('Download','下载')}</a><button class="x" onclick="this.parentNode.remove()">${mdi('close')}</button></div>`);
  },1200);
}

/* ADMIN 侧栏：计费 › 报价配置 */
const ADMIN_QUOTE_NAV = act => 'ADMIN:' + act;
