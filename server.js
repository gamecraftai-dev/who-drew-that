'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { W, clean } = require('./words');
const A = require('./accounts'); A.load();
const createEngine = require('./engine');
const uck = {};
const PORT = process.env.PORT || 8080;
const MIME = { '.html':'text/html; charset=utf-8','.js':'text/javascript','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.webp':'image/webp','.ogg':'audio/ogg','.mp3':'audio/mpeg','.woff2':'font/woff2','.ttf':'font/ttf' };
const isAdm = u => !!u && (process.env.ADMIN_USERS || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean).includes(A.key(u));
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
const now = () => Date.now();
const engine = createEngine({
  W, clean, rid: () => crypto.randomBytes(6).toString('hex'), env: process.env,
  send: (p, o) => send(p.ws, o), sendws: (ws, o) => send(ws, o),
  picv: k => A.picv(k), tierK: k => A.tierK(k), isAdm: k => isAdm(k), acct: k => A.acct(k),
  award: (k, d) => A.award(k, d), pub: a => A.pub(a), mult: a => A.mult(a),
  key: u => A.key(u), exists: u => A.exists(u), reservedName: u => A.reservedName(u),
  setPic: (u, d, free) => A.setPic(u, d, free), grant: (u, o) => A.grant(u, o), buy: (u, i, free) => A.buy(u, i, free),
  setLoc: (u, c, ci) => A.setLoc(u, c, ci), setAdmOff: (u, off) => A.setAdmOff(u, off),
  mkCode: r => A.mkCode(r), redeem: (u, c) => A.redeem(u, c),
  signup: o => A.signup(o), login: o => A.login(o), byToken: (u, t) => A.byToken(u, t), vipd: a => A.vipd(a),
  sha256: s => crypto.createHash('sha256').update(s).digest(),
  safeEq: (a, b) => { try { return crypto.timingSafeEqual(a, b); } catch { return false; } },
  adminpw: () => (process.env.ADMIN_PASS || '').length >= 6, adminUsers: () => process.env.ADMIN_USERS || '',
});
const rooms = engine.rooms;
const listPublic = engine.listPublic;
const server = http.createServer((req, res) => {
  let u = req.url.split('?')[0];
  if (u === '/online') { res.writeHead(200, {'content-type':'application/json','cache-control':'no-store'}); return res.end(JSON.stringify({ n: wss ? wss.clients.size : 0 })); }
  if (u === '/health') { res.writeHead(200, {'content-type':'application/json'}); return res.end(JSON.stringify({ok:true,rooms:rooms.size,up:Math.round(process.uptime())})); }
  if (u.startsWith('/u/')) { const ip = req.socket.remoteAddress; const k = 'u' + ip; uck[k] = (uck[k] || []).filter(x => now() - x < 10000); if (uck[k].length > 20) { res.writeHead(429); return res.end('{}'); } uck[k].push(now()); let nm = ''; try { nm = decodeURIComponent(u.slice(3)); } catch {} res.writeHead(200, {'content-type':'application/json','cache-control':'no-store'}); return res.end(JSON.stringify({ free: !A.exists(nm) && !A.reservedName(nm), ok: nm.trim().length >= 3 && !A.reservedName(nm) })); }
  if (u.startsWith('/pic/')) { const b = A.getPic(decodeURIComponent(u.slice(5))); if (!b) { res.writeHead(404); return res.end(); } res.writeHead(200, {'content-type':'image/jpeg','cache-control':'public, max-age=31536000, immutable'}); return res.end(b); }
  if (u === '/rooms') { res.writeHead(200, {'content-type':'application/json','cache-control':'no-store','access-control-allow-origin':'*'}); return res.end(JSON.stringify(listPublic())); }
  if (u === '/lb') { const L = A.lb(); const hide = e => isAdm(e.u) && !(A.acct(A.key(e.u)) || {}).admOff; for (const k of Object.keys(L)) L[k] = L[k].filter(e => !hide(e)); res.writeHead(200, {'content-type':'application/json','cache-control':'no-store'}); return res.end(JSON.stringify(L)); }
  if (u === '/ice') { let ice = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }]; try { if (process.env.TURN_JSON) ice = ice.concat(JSON.parse(process.env.TURN_JSON)); } catch {} res.writeHead(200, {'content-type':'application/json','cache-control':'no-store'}); return res.end(JSON.stringify(ice)); }
  if (u === '/') u = '/index.html';
  const f = path.join(__dirname, 'public', path.normalize(u).replace(/^(\.\.[/\\])+/, ''));
  if (!f.startsWith(path.join(__dirname, 'public'))) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream','cache-control':'no-cache'}); res.end(d); });
});
const wss = new WebSocketServer({ server, maxPayload: 40 * 1024 });
wss.on('connection', ws => {
  ws.alive = true; ws.on('pong', () => ws.alive = true); ws.ctx = null; ws.rate = { n: 0, t: now() };
  ws.on('message', buf => {
    const t0 = now(); if (t0 - ws.rate.t > 1000) ws.rate = { n: 0, t: t0 }; if (++ws.rate.n > 60) return;
    let m; try { m = JSON.parse(buf); } catch { return; } if (!m || typeof m.t !== 'string') return;
    try { engine.handle(ws, m); } catch (e) { console.error(e); }
  });
  ws.on('close', () => engine.onClose(ws));
});
setInterval(() => { wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; try { ws.ping(); } catch {} });
  for (const [k, r] of rooms) if (!engine.humans(r).length && r.emptySince && now() - r.emptySince > 120000) { clearTimeout(r.timer); rooms.delete(k); } }, 15000);
server.listen(PORT, () => console.log('WDT server on', PORT));
