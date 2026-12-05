// Redemption shop UI. Orders are PENDING requests only; the admin delivers by hand.
const RDT={en:{title:'Redeem rewards',sub:'Spend coins on real game currency. Requests are delivered manually by the admin, usually within a day.',buy:'Buy',need:'Need',more:'more',send:'Send',cancel:'Cancel',ask:'Enter your',idhint:'Double check it. We deliver to exactly this ID.',sent:'Request sent! The admin will deliver it soon.',poor:'Not enough coins',badid:'That ID looks wrong',slow:'Wait a minute before another request',toomany:'You already have 3 pending requests',needlogin:'Log in first',mine:'My requests',pending:'Pending',done:'Delivered',rejected:'Refunded',none:'No requests yet',adm:'Pending redemptions',admnone:'Nothing pending',markdone:'Delivered',reject:'Reject + refund',back:'Back',coins:'coins',open:'Redeem rewards',note:'Not affiliated with the games. Delivery is manual.'},
ar:{title:'استبدال المكافآت',sub:'اصرف عملاتك على عملات حقيقية داخل الألعاب. الطلبات تُسلَّم يدوياً من الإدارة، عادةً خلال يوم.',buy:'شراء',need:'ينقصك',more:'عملة',send:'إرسال',cancel:'إلغاء',ask:'أدخل',idhint:'تأكد منه جيداً. سنرسل إلى هذا المعرّف بالضبط.',sent:'تم إرسال الطلب! ستسلّمه الإدارة قريباً.',poor:'عملاتك لا تكفي',badid:'المعرّف غير صحيح',slow:'انتظر دقيقة قبل طلب آخر',toomany:'لديك 3 طلبات قيد الانتظار',needlogin:'سجّل الدخول أولاً',mine:'طلباتي',pending:'قيد الانتظار',done:'تم التسليم',rejected:'تم الاسترجاع',none:'لا توجد طلبات',adm:'طلبات الاستبدال المعلّقة',admnone:'لا شيء معلّق',markdone:'تم التسليم',reject:'رفض + استرجاع',back:'رجوع',coins:'عملة',open:'استبدال المكافآت',note:'غير تابع للألعاب. التسليم يدوي.'}};
const rdt=k=>(RDT[S.lang]||RDT.en)[k]||RDT.en[k];
const RGAMES={ff:{logo:'/assets/logo-ff.png',c:'#ff7a00'},pubg:{logo:'/assets/logo-pubg.png',c:'#f2a900'},rbx:{logo:'/assets/logo-rbx.png',c:'#2f7cff'}};
let rdTab='ff',rdOrders=null,rdAdm=null,rdModal=null;
const fmtN=n=>Number(n).toLocaleString('en-US');
function openRedeem(){screen='redeem';render();send({t:'myorders'})}
function renderRedeem(){
  const coins=AUTH?AUTH.coins||0:0,g=CATALOG[rdTab];
  const rows=g.rows.map(r=>{const can=coins>=r.coins||(AUTH&&AUTH.admin&&!S.admOff);const pct=Math.min(100,Math.round(coins/r.coins*100));
    return `<div class="rdrow"><img src="${RGAMES[rdTab].logo}" alt="" class="rdlogo"><div class="rdinfo"><b>${esc(g.name)}</b><span>${fmtN(r.amt)} ${esc(g.cur)}</span><div class="rdbar"><i style="width:${pct}%"></i></div></div><button class="rdbuy ${can?'on':''}" data-it="${r.id}">🪙 ${fmtN(r.coins)}<small>${can?rdt('buy'):rdt('need')+' '+fmtN(r.coins-coins)}</small></button></div>`}).join('');
  const mine=(rdOrders||[]).map(o=>`<div class="rdmine"><span>${esc(CATALOG[o.game]?CATALOG[o.game].name:o.game)} · ${fmtN(o.amt)} ${esc(o.cur)}</span><b class="st-${o.status}">${rdt(o.status)}</b></div>`).join('')||`<div class="dim">${rdt('none')}</div>`;
  const adm=(AUTH&&AUTH.admin)?`<div class="card col" style="border:1px solid #ffd45a66"><b>${rdt('adm')}</b>${rdAdm?(rdAdm.filter(o=>o.status==='pending').map(o=>`<div class="rdmine col"><span><b>${esc(o.name)}</b> · ${esc(o.game)} ${fmtN(o.amt)} ${esc(o.cur)} · ID <code>${esc(o.gid)}</code></span><div class="row"><button class="p" data-od="${o.id}">${rdt('markdone')}</button><button data-or="${o.id}">${rdt('reject')}</button></div></div>`).join('')||`<div class="dim">${rdt('admnone')}</div>`):'<div class="dim">…</div>'}</div>`:'';
  app.innerHTML=`<h2><svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" style="vertical-align:-4px"><path d="M20 6h-2.18c.11-.31.18-.65.18-1 0-1.66-1.34-3-3-3-1.05 0-1.96.54-2.5 1.35l-.5.67-.5-.68C10.96 2.54 10.05 2 9 2 7.34 2 6 3.34 6 5c0 .35.07.69.18 1H4c-1.11 0-1.99.89-1.99 2L2 19c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V8c0-1.11-.89-2-2-2zm-5-2c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zM9 4c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm11 15H4v-2h16v2zm0-5H4V8h5.08L7 10.83 8.62 12 11 8.76l1-1.36 1 1.36L15.38 12 17 10.83 14.92 8H20v6z"/></svg> ${rdt('title')}</h2><div class="card col grow" style="overflow:auto"><div class="dim">${rdt('sub')}</div><div class="row"><span>🪙 <b>${fmtN(coins)}</b></span></div>
  <div class="rdtabs">${Object.keys(CATALOG).map(k=>`<button class="rdtab ${k===rdTab?'on':''}" data-tab="${k}"><img src="${RGAMES[k].logo}" alt="">${esc(CATALOG[k].name)}</button>`).join('')}</div>
  <div class="col" style="gap:8px">${rows}</div><h2>${rdt('mine')}</h2><div class="col" style="gap:6px">${mine}</div>${adm}<div class="dim" style="font-size:11px">${rdt('note')}</div></div><button id="bk" class="p">${rdt('back')}</button>`;
  document.getElementById('bk').onclick=()=>{screen='shop';render()};
  app.querySelectorAll('[data-tab]').forEach(e=>e.onclick=()=>{rdTab=e.dataset.tab;renderRedeem()});
  app.querySelectorAll('.rdbuy').forEach(e=>e.onclick=()=>{const it=g.rows.find(r=>r.id===e.dataset.it);if(!AUTH)return toast(rdt('needlogin'));if(!(coins>=it.coins||(AUTH.admin&&!S.admOff)))return toast('🪙 '+rdt('poor'));rdModal={game:rdTab,it};showRdModal()});
  app.querySelectorAll('[data-od]').forEach(e=>e.onclick=()=>send({t:'admorder',id:e.dataset.od,st:'done',code:''}));
  app.querySelectorAll('[data-or]').forEach(e=>e.onclick=()=>send({t:'admorder',id:e.dataset.or,st:'rejected',code:''}));
  if(AUTH&&AUTH.admin&&rdAdm===null)send({t:'admorders',code:''});
}
function showRdModal(){
  const g=CATALOG[rdModal.game],it=rdModal.it;document.querySelectorAll('.rdmodal').forEach(e=>e.remove());
  const d=document.createElement('div');d.className='rdmodal';
  d.innerHTML=`<div class="rdbox"><img src="${RGAMES[rdModal.game].logo}" class="rdlogo" style="width:64px;height:64px"><b>${esc(g.name)} · ${fmtN(it.amt)} ${esc(g.cur)}</b><div class="dim">🪙 ${fmtN(it.coins)}</div><label>${rdt('ask')} ${esc(g.idLabel)}</label><input id="rdid" autocomplete="off" autocapitalize="off" inputmode="${rdModal.game==='rbx'?'text':'numeric'}" maxlength="20"><div class="dim" style="font-size:11px">${rdt('idhint')}</div><div class="row"><button id="rdc">${rdt('cancel')}</button><button class="p" id="rds">${rdt('send')}</button></div></div>`;
  document.body.appendChild(d);document.getElementById('rdc').onclick=()=>d.remove();
  document.getElementById('rds').onclick=()=>{const v=document.getElementById('rdid').value.trim();if(!new RegExp(g.idRe).test(v))return toast(rdt('badid'));document.getElementById('rds').disabled=true;send({t:'order',game:rdModal.game,item:it.id,gid:v})};
}
function rdMsg(m){
  if(m.t==='orderres'){document.querySelectorAll('.rdmodal').forEach(e=>e.remove());if(m.ok){toast('✅ '+rdt('sent'),1);rdAdm=null;send({t:'myorders'})}else toast((m.m&&RDT.en[m.m]!==undefined)?rdt(m.m):'⚠ '+(m.m||'?'));return true}
  if(m.t==='myordersres'){rdOrders=m.list;if(screen==='redeem')renderRedeem();return true}
  if(m.t==='admordersres'){if(m.ok){rdAdm=m.list;if(screen==='redeem')renderRedeem()}return true}
  return false}
