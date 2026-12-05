const WS = require('ws');
const PORT = 8899;
const url = 'ws://127.0.0.1:' + PORT;
const sleep = ms => new Promise(r => setTimeout(r, ms));
function client(name) {
  const c = { name, ws: new WS(url), st: null, err: null, tok: null, phase: null };
  c.ws.on('message', d => { const m = JSON.parse(d);
    if (m.t === 'authok') c.tok = m.tok;
    if (m.t === 'state') { c.st = m; c.phase = m.phase; }
    if (m.t === 'view') { c.st = m.state || m; }
    if (m.t === 'err') c.err = m.m;
    if (m.t === 'joined') c.joined = m.code;
  });
  c.send = o => c.ws.send(JSON.stringify(o));
  return c;
}
(async () => {
  // signup 3 accounts
  const names = ['minp' + Math.floor(Math.random()*10000), 'minp' + Math.floor(Math.random()*10000), 'Crimson_2009'];
  const pw = 'testpass123';
  // use existing crimson via signup attempt -> login fallback
  async function auth(n) { const c = client(n); await sleep(300);
    c.send({t:'signup', user:n, pass:pw}); await sleep(400);
    if (!c.tok) { c.send({t:'login', user:n, pass:pw}); await sleep(500); }
    return c; }
  const a = await auth(names[0]), b = await auth(names[1]);
  console.log('a tok', !!a.tok, 'b tok', !!b.tok);
  // host a creates room, b joins -> 2 players, non-admin start should fail with need4
  a.send({t:'create', name:names[0], av:0}); await sleep(400);
  const code = a.joined; console.log('room', code);
  b.send({t:'join', code, name:names[1], av:1}); await sleep(400);
  a.send({t:'start'}); await sleep(400);
  console.log('2 players non-admin start err (expect need4):', a.err, 'phase:', a.phase);
  // third joins -> 3 players, start should work
  const c3 = await auth('minp' + Math.floor(Math.random()*10000));
  c3.send({t:'join', code, name:c3.name, av:2}); await sleep(400);
  a.err = null;
  a.send({t:'start'}); await sleep(600);
  console.log('3 players start err (expect none):', a.err, 'phase:', a.phase);
  // admin room: crimson login
  const adm = await auth('Crimson_2009');
  console.log('admin tok', !!adm.tok);
  adm.send({t:'create', name:'Crimson_2009', av:0}); await sleep(400);
  const code2 = adm.joined; console.log('admin room', code2);
  const d = await auth('minp' + Math.floor(Math.random()*10000));
  d.send({t:'join', code:code2, name:d.name, av:1}); await sleep(400);
  adm.err = null;
  adm.send({t:'start'}); await sleep(600);
  console.log('2 players admin start err (expect none):', adm.err, 'phase:', adm.phase);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
