const WS = require('ws');
const PORT = 8899;
const url = 'ws://127.0.0.1:' + PORT;
const sleep = ms => new Promise(r => setTimeout(r, ms));
function client(name) {
  const c = { name, ws: new WS(url), err: null, tok: null, phase: null, admin: false };
  c.ws.on('message', d => { const m = JSON.parse(d);
    if (m.t === 'authok') { c.tok = m.tok; c.admin = !!(m.profile && m.profile.admin); }
    if (m.t === 'view' || m.t === 'state') { const s = m.state || m; c.phase = s.phase; }
    if (m.t === 'err') c.err = m.m;
    if (m.t === 'joined') c.joined = m.code;
  });
  c.send = o => c.ws.send(JSON.stringify(o));
  return c;
}
(async () => {
  const pw = 'testpass123';
  const an = process.env.ADMINU;
  async function auth(n) { const c = client(n); await sleep(300);
    c.send({t:'signup', user:n, pass:pw}); await sleep(400);
    if (!c.tok) { c.send({t:'login', user:n, pass:pw}); await sleep(500); }
    return c; }
  const adm = await auth(an);
  console.log('admin tok', !!adm.tok, 'admin flag', adm.admin);
  adm.send({t:'create', name:an, av:0}); await sleep(400);
  const code = adm.joined; console.log('room', code);
  const b = await auth('minp' + Math.floor(Math.random()*10000));
  b.send({t:'join', code, name:b.name, av:1}); await sleep(400);
  adm.send({t:'start'}); await sleep(500);
  console.log('2 players admin start err (expect null):', adm.err, 'phase (expect reveal):', adm.phase);
  // cleanup: leave room
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
