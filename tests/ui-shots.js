// usage: node ui-shots.js user prefix  (server on 8899 with seeded account; password test123)
const puppeteer=require('/tmp/geo/node_modules/puppeteer-core');const WS=require('/tmp/wdt/node_modules/ws');
const user=process.argv[2]||'shopper',pre=process.argv[3]||'/tmp/shot';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const tok=await new Promise(res=>{const w=new WS('ws://127.0.0.1:8899');w.on('open',()=>w.send(JSON.stringify({t:'login',user,pass:'test123'})));w.on('message',d=>{const m=JSON.parse(d);if(m.t==='authok'){res(m.tok);w.close()}})});
 const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox']});
 const p=await b.newPage();await p.setViewport({width:412,height:860,deviceScaleFactor:1.5});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
 await p.evaluateOnNewDocument((u,t)=>{localStorage.wdtAcct=1;localStorage.wdtAT=t;localStorage.wdtUser=u;localStorage.wdt=JSON.stringify({lang:'en',name:u})},user,tok);
 await p.goto('http://127.0.0.1:8899/',{waitUntil:'networkidle2'});await sleep(1200);
 await p.screenshot({path:pre+'-home.png'});
 await p.evaluate(()=>document.getElementById('bs').click());await sleep(500);await p.screenshot({path:pre+'-shop.png'});
 await p.evaluate(()=>document.getElementById('rdo').click());await sleep(900);await p.screenshot({path:pre+'-redeem.png'});
 await p.evaluate(()=>document.querySelector('.rdbuy.on').click());await sleep(400);await p.screenshot({path:pre+'-modal.png'});
 await p.type('#rdid','123456789');await p.evaluate(()=>document.getElementById('rds').click());await sleep(1200);await p.screenshot({path:pre+'-sent.png'});
 await p.evaluate(()=>document.querySelector('.rdtab:nth-child(2)').click());await sleep(300);await p.screenshot({path:pre+'-pubg.png'});
 console.log('errors:',errs.slice(0,5));await b.close();process.exit(0);
})().catch(e=>{console.error('FATAL',e);process.exit(1)});
