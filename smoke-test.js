const WS = require('ws');
const PORT = 8899;
const url = 'ws://127.0.0.1:' + PORT;
const sleep = ms => new Promise(r => setTimeout(r, ms));
function client(name) {
  const c = { name, ws: new WS(url), st: null, profile: null, tok: null, id: null };
  c.ws.on('message', d => { const m = JSON.parse(d);
    if (m.t === 'authok') { c.profile = m.profile; c.tok = m.tok; }
    if (m.t === 'profile') c.profile = m.profile;
    if (m.t === 'joined') { c.id = m.id; c.token = m.token; }
    if (m.t === 'state') c.st = m;
    if (m.t === 'buyres') c.buyres = m;
    if (m.t === 'err') c.err = m.m;
    });
  c.open = new Promise(r => c.ws.on('open', r));
  c.send = o => c.ws.send(JSON.stringify(o));
  return c;
}
(async () => {
  const cs = [];
  for (let i = 0; i < 4; i++) { const c = client('smoke' + i); await c.open; c.send({ t: 'signup', user: 'smoke' + i, pass: 'pass123', city: 'X', country: 'Y', age: 20, av: i }); cs.push(c); }
  await sleep(800);
  await sleep(800); if (cs.some(c => !c.profile)) throw new Error('signup failed');
  console.log('signup ok, vipTier:', cs[0].profile.vipTier, 'stats:', JSON.stringify(cs[0].profile.stats));
  cs[0].send({ t: 'create', name: 'smoke0', av: 0, drawSecs: 10, discSecs: 30 });
  await sleep(500);
  await sleep(600); const code = cs[0].st && cs[0].st.code; console.log('err:', cs[0].err, 'st:', !!cs[0].st);
  if (!code) throw new Error('no room code');
  for (let i = 1; i < 4; i++) cs[i].send({ t: 'join', code, name: 'smoke' + i, av: i });
  await sleep(500);
  // host enables mini-games
  cs[0].send({ t: 'settings', s: { wc: true, qz: true, cp: true, drawSecs: 10, discSecs: 30 } });
  await sleep(300);
  console.log('players:', cs.map(c=>({n:c.name,id:c.id,err:c.err,pn:c.st&&c.st.players.length})), 'host:', cs[0].st&&cs[0].st.host, 'me:', cs[0].id); cs[0].send({ t: 'start' }); setTimeout(()=>console.log('after start: phase', cs[0].st&&cs[0].st.phase, 'err', cs[0].err), 1000);
  const t0 = Date.now();
  let result = null;
  while (Date.now() - t0 < 200000) {
    await sleep(300);
    const st = cs[0].st; if (!st) continue;
    if (st.phase === 'wc') for (const c of cs) { if (c.st && c.st.wc && !c.st.wc.sent) c.send({ t: 'wc', text: 'apple' + (c === cs[0] ? '' : c.name) }); }
    if (st.phase === 'quiz') for (const c of cs) { if (c.st && c.st.quiz && !c.st.quiz.sent) c.send({ t: 'quiz', text: 'red' }); }
    if (st.phase === 'draw' && st.turn) { const d = cs.find(c => c.id === st.turn.drawer); if (d) d.send({ t: 's0', c: 1, s: 5, x: 100, y: 100 }); }
    if (st.phase === 'copy') { const d = cs.find(c => c.id === st.copy.by); if (d) d.send({ t: 's0', c: 1, s: 5, x: 100, y: 100 }); }
    if (st.phase === 'discuss') for (const c of cs) c.send({ t: 'ready' });
    if (st.phase === 'vote' || st.phase === 'runoff') { const tgt = st.players.find(p => p.id !== cs[0].id && (!st.tied || st.tied.includes(p.id))); if (tgt) for (const c of cs) if (c.id !== tgt.id) c.send({ t: 'vote', target: tgt.id }); }
    if (st.phase === 'defense') { const d = cs.find(c => c.id === st.accused); if (d) { d.send({ t: 'defense', text: 'not me' }); d.send({ t: 'defdone' }); } }
    if (st.phase === 'guess') { const d = cs.find(c => c.id === st.result.imposter || (c.st && c.st.you && c.st.you.role === 'imposter')); if (d) d.send({ t: 'guess', guess: 'zzzznope' }); }
    if (st.phase === 'result') { result = st.result; break; }
  }
  if (!result) throw new Error('no result in 200s, stuck at phase ' + (cs[0].st && cs[0].st.phase));
  console.log('result:', JSON.stringify({ caught: result.caught, impWin: result.impWin }));
  await sleep(800);
  for (const c of cs) console.log(c.name, 'stats:', JSON.stringify(c.profile && c.profile.stats), 'coins:', c.profile && c.profile.coins, 'mult:', c.profile && c.profile.mult);
  // buy test: should be poor (few coins)
  cs[0].send({ t: 'buy', item: 'f1' });
  await sleep(400);
  console.log('buy f1:', JSON.stringify(cs[0].buyres));
  const lb = await (await fetch('http://127.0.0.1:' + PORT + '/lb')).json();
  console.log('lb points:', JSON.stringify(lb.points.slice(0, 4)), 'vip:', JSON.stringify(lb.vip));
  // admin gift tier test via direct accounts module
  const A = require('./accounts');
  await new Promise(r => setTimeout(r, 300));
  console.log('DONE');
  process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
