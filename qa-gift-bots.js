const WS = require('ws');
const { scryptSync, randomBytes } = require('crypto');
const fs = require('fs');
const PORT = 8899, BASE = `ws://127.0.0.1:${PORT}`;
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n); } };

function mkAcct(user, pass2, age) {
  const salt = randomBytes(16).toString('hex');
  return { user, email: '', salt, h: scryptSync(pass2, salt, 32).toString('hex'), city: '', country: '', age, av: 0, tokens: [], coins: 0, skins: [], created: Date.now() };
}
function conn(name) {
  const ws = new WS(BASE); const msgs = [];
  ws.on('message', d => { try { msgs.push(JSON.parse(d)); } catch {} });
  const open = new Promise(r => ws.on('open', r));
  const waitFor = (t, timeout = 4000) => new Promise((res, rej) => {
    const st = Date.now();
    const iv = setInterval(() => { const m = msgs.find(x => x.t === t); if (m) { clearInterval(iv); res(m); } else if (Date.now() - st > timeout) { clearInterval(iv); rej(new Error('timeout ' + t)); } }, 30);
  });
  const send = o => ws.send(JSON.stringify(o));
  return { ws, msgs, open, waitFor, send, name };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const store = '/tmp/accts-gift.json';
  await sleep(100);

  // gift test
  const adm = conn('adm'), rec = conn('rec');
  await adm.open; await rec.open;
  adm.send({ t: 'login', user: 'Crimson_2009', pass: 'adminpass1' });
  rec.send({ t: 'login', user: 'QA_Normie', pass: 'normpass1' });
  await adm.waitFor('authok'); await rec.waitFor('authok');
  const recProfileBefore = rec.msgs.filter(m => m.t === 'profile').length;
  adm.send({ t: 'usercheck', user: 'QA_Normie', code: '' });
  const uc = await adm.waitFor('usercheckres');
  ok(uc.ok === true, 'usercheck ok for known user');
  adm.send({ t: 'admgift', user: 'QA_Normie', items: { coins: 500, vipDays: 7 }, code: '' });
  const gr = await adm.waitFor('giftres');
  ok(gr.ok === true, 'admgift ok:true');
  const rp = await rec.waitFor('profile', 3000).catch(() => null);
  ok(rp && rp.profile && rp.profile.coins === 500, 'recipient got profile push with coins=500 (got ' + JSON.stringify(rp && rp.profile && rp.profile.coins) + ')');
  ok(rp && rp.profile && (rp.profile.vipd > 0 || rp.profile.vipDays > 0), 'recipient profile shows VIP days (' + (rp && JSON.stringify(rp.profile.vipd)) + ')');
  const acctAfter = JSON.parse(fs.readFileSync(store)).qa_normie;
  ok(acctAfter.coins === 500, 'recipient coins persisted to store');

  // bots test: admin private room, add 1 bot, start with 2
  adm.send({ t: 'create', name: 'Crimson_2009', av: 1, maxP: 2 });
  const j1 = await adm.waitFor('joined');
  adm.send({ t: 'bots', n: 2 });
  await sleep(400);
  const stMsg = adm.msgs.filter(m => m.t === 'state').pop();
  ok(stMsg && stMsg.players.length === 2, 'private room filled to 2 (1 human + 1 bot), players=' + (stMsg && stMsg.players.length));
  adm.send({ t: 'start' });
  await sleep(800);
  const st2 = adm.msgs.filter(m => m.t === 'state').pop();
  ok(st2 && st2.phase !== 'lobby', 'admin started private game with 2 players, phase=' + (st2 && st2.phase));
  ok(st2 && st2.maxP === 2, 'state carries maxP=2');

  // non-admin: bots request clamps min 4, start with 2 blocked
  const n1 = conn('n1');
  await n1.open;
  n1.send({ t: 'login', user: 'QA_Normie', pass: 'normpass1' });
  await n1.waitFor('authok');
  n1.send({ t: 'create', name: 'QA_Normie', av: 2, maxP: 4 });
  await n1.waitFor('joined');
  n1.send({ t: 'bots', n: 2 });
  await sleep(400);
  const nst = n1.msgs.filter(m => m.t === 'state').pop();
  ok(nst && nst.players.length === 4, 'non-admin bots request n=2 clamps to 4, players=' + (nst && nst.players.length));
  n1.send({ t: 'leave' });
  await sleep(300);
  n1.send({ t: 'create', name: 'QA_Normie', av: 2, maxP: 6 });
  await n1.waitFor('joined');
  n1.send({ t: 'start' });
  await sleep(600);
  const nst2 = n1.msgs.filter(m => m.t === 'state').pop();
  const err = n1.msgs.find(m => m.t === 'err' || m.t === 'need4');
  ok(nst2 && nst2.phase === 'lobby', 'non-admin alone cannot start (still lobby)');

  console.log(`\n${pass} PASS, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('HARNESS ERROR', e.message); process.exit(2); });
