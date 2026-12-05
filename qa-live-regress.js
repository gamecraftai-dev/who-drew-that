const WS = require('ws');
const BASE = 'wss://who-drew-that.onrender.com';
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n); } };
function conn(name) {
  const ws = new WS(BASE); const msgs = [];
  ws.on('message', d => { try { msgs.push(JSON.parse(d)); } catch {} });
  const open = new Promise(r => ws.on('open', r));
  const send = o => ws.send(JSON.stringify(o));
  return { ws, msgs, open, send, name };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const h = conn('h');
  await h.open;
  h.send({ t: 'signup', user: 'QA_Host01', pass: 'qapass123', age: 20 });
  await sleep(1500);
  const au = h.msgs.find(m => m.t === 'authok');
  if (!au) { const e = h.msgs.find(m => m.t === 'autherr'); if (e && e.m === 'taken') { h.msgs.length = 0; h.send({ t: 'login', user: 'QA_Host01', pass: 'qapass123' }); await sleep(1500); } }
  ok(h.msgs.some(m => m.t === 'authok'), 'QA account authed live');
  h.send({ t: 'create', name: 'QA_Host01', av: 3, maxP: 6 });
  await sleep(1200);
  const j = h.msgs.find(m => m.t === 'joined');
  ok(!!j, 'anon host created private room');
  h.send({ t: 'bots', n: 2 });
  await sleep(1500);
  const st = h.msgs.filter(m => m.t === 'state').pop();
  ok(st && st.players.length === 4, 'non-admin bots n=2 clamped to 4 live, players=' + (st && st.players.length));
  ok(st && st.maxP === 6, 'live state carries maxP');
  h.send({ t: 'start' });
  await sleep(1500);
  const st2 = h.msgs.filter(m => m.t === 'state').pop();
  ok(st2 && st2.phase !== 'lobby', 'started with 4 (1 human + 3 bots) live, phase=' + (st2 && st2.phase));
  h.ws.close();
  console.log(`\n${pass} PASS, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e.message); process.exit(2); });
