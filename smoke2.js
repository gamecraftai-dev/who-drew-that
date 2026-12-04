const WS = require('ws');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const c = { ws: new WS('ws://127.0.0.1:8899') };
  c.open = new Promise(r => c.ws.on('open', r));
  c.ws.on('message', d => { const m = JSON.parse(d);
    if (m.t === 'authok') c.profile = m.profile;
    if (m.t === 'profile') c.profile = m.profile;
    if (m.t === 'giftres') c.giftres = m;
    if (m.t === 'buyres') c.buyres = m;
    if (m.t === 'joined') { c.id = m.id; }
    if (m.t === 'state') c.st = m;
    if (m.t === 'err') c.err = m.m; });
  await c.open;
  const send = o => c.ws.send(JSON.stringify(o));
  send({ t: 'signup', user: 'viptest', pass: 'pass123', city: 'X', country: 'Y', age: 20, av: 1 });
  await sleep(700);
  console.log('tier before:', c.profile.vipTier, 'mult:', c.profile.mult);
  // self-gift as admin (ADMIN_USERS=viptest)
  send({ t: 'usercheck', user: 'viptest' });
  await sleep(400);
  send({ t: 'admgift', user: 'viptest', items: { vipDays: 30, tier: 3, coins: 1000 } });
  await sleep(700);
  console.log('giftres:', JSON.stringify(c.giftres && c.giftres.res));
  // re-login to get fresh profile
  send({ t: 'login', user: 'viptest', pass: 'pass123' });
  await sleep(700);
  console.log('tier after:', c.profile.vipTier, 'mult:', c.profile.mult, 'perks:', JSON.stringify(c.profile.perks), 'coins:', c.profile.coins);
  // legendary skin gate
  send({ t: 'create', name: 'viptest', av: 1, sk: 25 });
  await sleep(600);
  const me = c.st && c.st.players.find(p => p.id === c.id);
  console.log('skin kept (expect sk.25):', me && me.pic);
  // buy frame
  send({ t: 'buy', item: 'f1' });
  await sleep(500);
  console.log('buy f1:', JSON.stringify(c.buyres), 'coins now:', c.profile && c.profile.coins, 'owns:', JSON.stringify(c.profile && c.profile.owns));
  const lb = await (await fetch('http://127.0.0.1:8899/lb')).json();
  console.log('lb vip:', JSON.stringify(lb.vip));
  console.log('DONE');
  process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
