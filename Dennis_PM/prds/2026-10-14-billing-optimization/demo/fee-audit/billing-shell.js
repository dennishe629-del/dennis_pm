/* 三个 Demo 共用的 ShipSage 外框：顶栏 / 侧栏 / 页签栏 / 语言切换 / 对话框 / 提示条
 * 页面需定义 window.PAGE = { portal, user, nav, ptabs, i18n, render }
 */
(function(){
  const LKEY = 'billing-demo-lang';
  window.LANG = localStorage.getItem(LKEY) || 'en';
  const COMMON = {
    en:{ticket:'Ticket', lang:'English', search:'Search', noData:'No data available', rpp:'Rows per page:', cancel:'Cancel', confirm:'Confirm', close:'Close', outOfScope:'Not part of this demo', anno:'Notes'},
    zh:{ticket:'工单', lang:'中文', search:'搜索', noData:'暂无数据', rpp:'每页行数：', cancel:'取消', confirm:'确认', close:'关闭', outOfScope:'不在本次演示范围', anno:'标注'},
  };
  window.t = k => (PAGE.i18n[LANG] && PAGE.i18n[LANG][k]) ?? COMMON[LANG][k] ?? k;
  window.tt = (en, zh) => LANG === 'en' ? en : zh;   // 数据里的双语字段
  window.mdi = (n, extra='') => `<i class="mdi mdi-${n}" ${extra}></i>`;
  /* 说明图标：与线上一致 = mdi-help-circle-outline + 白底 tooltip */
  window.help = tip => `<span class="hlp">${mdi('help-circle-outline')}<span class="tip">${tip}</span></span>`;

  /* 三端左侧菜单（唯一来源）。页面用 nav:'ADMIN:quote' 这样的字符串引用；带 href 的子菜单可跳转 */
  const SUB = (en, zh, href, key) => ({en, zh, href, key});
  const GRP = (en, zh) => ({en, zh, grp:true});   /* 侧栏二级分组标题（同现网 计费 › 报价配置 / 物流管理） */
  const NAVS = {
    ADMIN: [{icon:'view-dashboard-outline',en:'Dashboard',zh:'状态板'},{icon:'store-outline',en:'4PL',zh:'4PL',subs:1},{icon:'warehouse',en:'Inventory',zh:'库存',subs:1},
      {icon:'file-document-outline',en:'Orders',zh:'订单',subs:1},{icon:'archive-arrow-down-outline',en:'Return',zh:'退货',subs:1},{icon:'tshirt-crew-outline',en:'POD',zh:'POD',subs:1},
      {icon:'truck-outline',en:'Service',zh:'服务',open:true,subs:[SUB('ASN','ASN'),SUB('Transfer','调拨','billing-admin.html','transfer'),SUB('VAS','增值服务'),SUB('LTL Booking','LTL Booking')]},
      {icon:'account-multiple-outline',en:'Customer',zh:'客户',subs:1},{icon:'currency-usd',en:'Finance',zh:'财务',subs:1},
      {icon:'credit-card-outline',en:'Billing',zh:'计费',open:true,subs:[GRP('Quotation Config','报价配置'),SUB('Standard Quotes','标准报价'),SUB('Customer Quote','设置客户报价'),SUB('Quote Notes','报价说明'),GRP('Logistics Management','物流管理'),SUB('Service Groups','费用组'),SUB('Zones','分区'),SUB('DAS ZIP Codes','偏远地址邮编')]},
      {icon:'chart-line',en:'Report',zh:'报表',subs:1},{icon:'bell-outline',en:'Notification',zh:'通知',subs:1},{icon:'face-agent',en:'Support',zh:'支持',subs:1},
      {icon:'cog-outline',en:'Setting',zh:'设置',subs:1},{icon:'tools',en:'Tools',zh:'工具',subs:1}],
    OE: [{icon:'view-dashboard-outline',en:'Dashboard',zh:'状态板'},{icon:'file-document-outline',en:'Orders',zh:'订单',subs:1},{icon:'warehouse',en:'Inventory',zh:'库存',subs:1},
      {icon:'truck-outline',en:'Service',zh:'服务',subs:1},
      {icon:'credit-card-outline',en:'Billing',zh:'计费',open:true,subs:[SUB('Balance','余额'),SUB('Fees','费用'),SUB('Fee Review','费用复核','billing-oe.html','review'),SUB('Statement','账单'),SUB('Payment','付款'),SUB('Quotation','报价')]},
      {icon:'account-multiple-outline',en:'Customer',zh:'客户',subs:1},{icon:'face-agent',en:'Support',zh:'支持',subs:1}],
    OMS: [{icon:'view-dashboard-outline',en:'Dashboard',zh:'状态板'},{icon:'file-document-outline',en:'Orders',zh:'订单',subs:1},{icon:'warehouse',en:'Inventory',zh:'库存',subs:1},
      {icon:'truck-outline',en:'Service',zh:'服务',subs:1},{icon:'archive-arrow-down-outline',en:'Return',zh:'退货',subs:1},
      {icon:'credit-card-outline',en:'Billing',zh:'计费',open:true,subs:[SUB('Daily Activity','每日交易'),SUB('Fees','费用'),SUB('Statement','账单'),SUB('Payment','付款'),
        SUB('My Quote','我的报价'),SUB('Zones','分区'),SUB('DAS','偏远地区'),SUB('Agreement','报价协议'),SUB('Payment Method','付款方式')]},
      {icon:'bell-outline',en:'Notification',zh:'通知中心',subs:1},{icon:'face-agent',en:'Support',zh:'支持中心',subs:1},{icon:'cog-outline',en:'Setting',zh:'设置',subs:1}],
  };
  const resolveNav = nav => {
    if (typeof nav !== 'string') return nav || [];
    const [portal, act] = nav.split(':');
    return NAVS[portal].map(n => Array.isArray(n.subs) ? {...n, subs: n.subs.map(s => ({...s, act: s.key === act}))} : n);
  };
  window.APP_LIST = 'index.html';

  function shell(){
    const P = PAGE;
    document.body.insertAdjacentHTML('afterbegin', `
      <header class="app-top">
        ${P.apps?'':`<button class="burger" onclick="snack(t('outOfScope'))">${mdi('menu')}</button>`}
        <a class="logo" href="${APP_LIST}" title="${tt('App List','应用列表')}"><span class="mk"></span><span class="s1">Ship</span><span class="s2">Sage</span>${P.portal?`<span class="s3">${P.portal}</span>`:''}</a>
        <div class="top-r">
          <a href="billing-hub.html" class="anno" style="color:var(--anno);text-decoration:none;letter-spacing:0">← Demo Hub</a>
          <span class="bell" onclick="PAGE.onBell?PAGE.onBell():snack(t('outOfScope'))">${mdi('bell-outline')}<i id="bellCnt">${P.bell ?? 1169}</i></span>
          <span><span class="ico-b">${mdi('face-agent')}</span>${t('ticket')} ${mdi('chevron-down')}</span>
          <span><span class="ico-b">${mdi('account-circle-outline')}</span>${P.user} ${mdi('chevron-down')}</span>
          ${P.company?`<span><span class="ico-b">${mdi('domain')}</span>${P.company} ${mdi('chevron-down')}</span>`:''}
          <span class="lang" id="lang" onclick="this.classList.toggle('open')"><span class="ico-b">${mdi('translate')}</span>${t('lang')} ${mdi('chevron-down')}
            <div class="lang-menu"><div onclick="setLang('en')">English</div><div onclick="setLang('zh')">中文</div></div></span>
          <span><span class="ico-b" style="font-size:16px">${mdi('help-circle-outline')}</span></span>
          <span><button class="anno-btn" id="annoBtn" onclick="toggleAnno()">${t('anno')}</button></span>
        </div>
      </header>
      ${P.apps?'':`<aside class="app-side"><div class="nav">${resolveNav(P.nav).map(navItem).join('')}</div></aside>`}
      <div class="app-main ${P.apps?'no-side':''}">
        <div class="ptabs">${P.ptabs.map((p,i)=>{ const act=i===P.ptabs.length-1, home=p[0]==='APPs'&&!act;
          return `<span class="ptab ${act?'act':''}" ${home?`data-home onclick="location.href='${APP_LIST}'"`:''}>${tt(p[0],p[1]??p[0])}<span class="x">${mdi('close')}</span></span>`; }).join('')}</div>
        <div class="page" id="page"></div>
      </div>
      <div id="menu"></div><div id="modal"></div>
      <div class="snack" id="snack"></div>
      <div class="loading" id="loading"><div class="spin"></div></div>
      <div class="chat">${mdi('message-text-outline')}</div>`);
    document.querySelectorAll('.nav-i:not([data-keep]),.nav-sub div:not([data-keep]),.ptab:not(.act):not([data-home])').forEach(e=>e.addEventListener('click',()=>snack(t('outOfScope'))));
  }
  function navItem(n){
    const head = `<div class="nav-i ${n.open?'open':''}"><span class="ni">${mdi(n.icon)}</span>${tt(n.en,n.zh)}${n.subs?`<span class="chev">${mdi(n.open?'chevron-up':'chevron-down')}</span>`:''}</div>`;
    if(!n.open||!n.subs) return head;
    return head + `<div class="nav-sub">${n.subs.map(s=>s.grp?`<div class="grp" data-keep>${tt(s.en,s.zh)}</div>`:`<div class="${s.act?'act':''}" ${s.act||s.href?'data-keep':''} ${s.href&&!s.act?`onclick="location.href='${s.href}'"`:''}>${tt(s.en,s.zh)}</div>`).join('')}</div>`;
  }
  window.setLang = l => { localStorage.setItem(LKEY, l); location.reload(); };
  window.toggleAnno = () => { document.body.classList.toggle('clean'); document.getElementById('annoBtn').classList.toggle('on', !document.body.classList.contains('clean')); };
  window.snack = m => { const s=document.getElementById('snack'); s.textContent=m; s.style.display='block'; clearTimeout(s._t); s._t=setTimeout(()=>s.style.display='none',2400); };
  window.dialog = (title, body, okText, fn, width=460) => {
    window._ok = fn;
    document.getElementById('modal').innerHTML = `<div class="ov"><div class="dlg" style="width:${width}px"><h3>${title}</h3><div class="bd">${body}</div>
      <div class="ft"><button class="tbtn" onclick="closeDlg()">${t('cancel')}</button><button class="pbtn" onclick="_ok(this)">${okText||t('confirm')}</button></div></div></div>`;
  };
  window.panel = (title, body, width=820) => {
    document.getElementById('modal').innerHTML = `<div class="ov" onclick="if(event.target===this)closeDlg()"><div class="dlg" style="width:${width}px"><h3>${title}</h3>
      <div class="bd" style="max-height:62vh;overflow:auto">${body}</div><div class="ft"><button class="tbtn" onclick="closeDlg()">${t('close')}</button></div></div></div>`;
  };
  window.closeDlg = () => document.getElementById('modal').innerHTML = '';
  window.busy = on => document.getElementById('loading').style.display = on ? 'flex' : 'none';
  window.money = v => v==null||v==='' ? '' : Number(v).toFixed(2);
  /* 标准表格：工具栏(左：删除等图标 → 搜索；右：新建 / 下载等，同现网 v-table 顺序) + 灰底表头 + 分页脚 */
  window.vtable = ({cols, rows, left='', right='', foot=true, colspan, bar=true, dl=true, search='', rpp=50}) => `
    ${bar?`<div class="tbar">${left}<div class="search">${mdi('magnify')}<input placeholder="${t('search')}" ${search}></div><span class="sp"></span>${right}
      ${dl?`<button class="ibtn" title="Download" onclick="snack('${t('outOfScope')}')">${mdi('cloud-download-outline')}</button>`:''}</div>`:'<div style="height:6px"></div>'}
    <table class="vt"><thead><tr>${cols.map(c=>`<th style="${c.w?'width:'+c.w:''}" class="${c.r?'r':''}">${c.h}</th>`).join('')}</tr></thead>
    <tbody>${rows || `<tr><td class="empty" colspan="${colspan||cols.length}">${t('noData')}</td></tr>`}</tbody></table>
    ${foot?`<div class="vt-foot"><span class="rpp">${t('rpp')} <b>${rpp} ${mdi('menu-down')}</b></span><span>${foot===true?'–':foot}</span><span class="nav-a">‹›</span></div>`:'<div style="height:8px"></div>'}`;
  document.addEventListener('click', e => { const l=document.getElementById('lang'); if(l && !l.contains(e.target)) l.classList.remove('open'); });
  window.addEventListener('DOMContentLoaded', () => { document.documentElement.lang = LANG==='en'?'en':'zh-CN'; document.body.classList.add('clean'); shell(); PAGE.render(); });
})();
