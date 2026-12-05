'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { W, clean } = require('./words');
const A = require('./accounts'); A.load();
const MAILER = require('./mailer');
const pending = new Map();
const normEmail = e => String(e || '').trim().toLowerCase().slice(0, 60);
const validEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
function issueCode(email, kind, data) {
  for (const [k, v] of pending) if (now() > v.exp) pending.delete(k);
  const code = String(crypto.randomInt(100000, 1000000));
  pending.set(email, { code, kind, data, exp: now() + 600000, tries: 0, last: now() });
  return code;
}
function checkCode(email, code) {
  const p = pending.get(email); if (!p || now() > p.exp) return 'expired';
  if (++p.tries > 5) { pending.delete(email); return 'slow';
  }
  const a = crypto.createHash('sha256').update(String(code || '')).digest(), b = crypto.createHash('sha256').update(p.code).digest();
  if (!crypto.timingSafeEqual(a, b)) return 'badcode';
  pending.delete(email); return null;
}
async function authMail(ws, m) {
  const email = normEmail(m.email);
  if (m.t === 'signup2') {
    const user = String(m.user || '').trim().slice(0, 16);
    if (!validEmail(email)) return send(ws, { t: 'autherr', m: 'bademail' });
    if (user.length < 3 || !/^[\p{L}\p{N}_. -]+$/u.test(user)) return send(ws, { t: 'autherr', m: 'baduser' });
    if (A.reservedName(user)) return send(ws, { t: 'autherr', m: 'reserved' });
    if (A.exists(user)) return send(ws, { t: 'autherr', m: 'taken' });
    if (A.byEmail(email)) return send(ws, { t: 'autherr', m: 'emailtaken' });
    const p0 = pending.get(email); if (p0 && now() - p0.last < 60000) return send(ws, { t: 'autherr', m: 'slow' });
    const code = issueCode(email, 'signup', { user, city: String(m.city || '').slice(0, 30), country: String(m.country || '').slice(0, 30), age: m.age, av: m.av });
    const r = await MAILER.sendCode(email, code, 'signup');
    if (!r.ok) { pending.delete(email); return send(ws, { t: 'autherr', m: 'mailfail' }); }
    return send(ws, { t: 'needcode', email, kind: 'signup' });
  }
  if (m.t === 'signup2v') {
    if (!A.ready()) return send(ws, { t: 'autherr', m: 'busy' });
    const bs = A.banInfo(m.user || (pending.get(email) && pending.get(email).data && pending.get(email).data.user)); if (bs) return send(ws, { t: 'autherr', m: 'banned', until: bs.until, reason: bs.reason });
    const p = pending.get(email); if (!p || p.kind !== 'signup') return send(ws, { t: 'autherr', m: 'expired' });
    const pass = String(m.pass || ''); if (pass.length < 6 || pass.length > 64) return send(ws, { t: 'autherr', m: 'badpass' });
    const err = checkCode(email, m.code); if (err) return send(ws, { t: 'autherr', m: err });
    const o = A.signup({ ...p.data, pass, email });
    if (o.err) return send(ws, { t: 'autherr', m: o.err });
    return send(ws, { t: 'authok', tok: o.tok, profile: { ...A.pub(o.acct), admin: isAdm(o.acct.user), adminpw: (process.env.ADMIN_PASS || '').length >= 6 } });
  }
  if (m.t === 'forgot') {
    if (!validEmail(email)) return send(ws, { t: 'autherr', m: 'bademail' });
    const a = A.byEmail(email); if (!a) return send(ws, { t: 'autherr', m: 'noemail' });
    const p0 = pending.get(email); if (p0 && now() - p0.last < 60000) return send(ws, { t: 'autherr', m: 'slow' });
    const code = issueCode(email, 'reset', { user: a.user });
    const r = await MAILER.sendCode(email, code, 'reset');
    if (!r.ok) { pending.delete(email); return send(ws, { t: 'autherr', m: 'mailfail' }); }
    return send(ws, { t: 'needcode', email, kind: 'reset' });
  }
  if (m.t === 'reset2') {
    const p = pending.get(email); if (!p || p.kind !== 'reset') return send(ws, { t: 'autherr', m: 'expired' });
    const pass = String(m.pass || ''); if (pass.length < 6 || pass.length > 64) return send(ws, { t: 'autherr', m: 'badpass' });
    const err = checkCode(email, m.code); if (err) return send(ws, { t: 'autherr', m: err });
    const o = A.setPassword(p.data.user, pass);
    if (o.err) return send(ws, { t: 'autherr', m: o.err });
    return send(ws, { t: 'authok', tok: o.tok, profile: { ...A.pub(o.acct), admin: isAdm(o.acct.user), adminpw: (process.env.ADMIN_PASS || '').length >= 6 } });
  }
}
const AUTHMAIL_T = ['signup2', 'signup2v', 'forgot', 'reset2'];
const createEngine = require('./engine');
const uck = {};
const PORT = process.env.PORT || 8080;
const MIME = { '.html':'text/html; charset=utf-8','.js':'text/javascript','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.webp':'image/webp','.ogg':'audio/ogg','.mp3':'audio/mpeg','.woff2':'font/woff2','.ttf':'font/ttf' };
const isAdm = u => !!u && (process.env.ADMIN_USERS || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean).includes(A.key(u));
// Periodic free backup of the accounts store to a timestamped GitHub file (raw content API, no 1MB read limit).
setInterval(() => { try { A.backup(); } catch (e) { console.error('backup', e && e.message); } }, 6 * 3600 * 1000).unref();
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
const now = () => Date.now();
const engine = createEngine({
  W, clean, ready: () => A.ready(), rid: () => crypto.randomBytes(6).toString('hex'), env: process.env,
  send: (p, o) => send(p.ws, o), sendws: (ws, o) => send(ws, o),
  picv: k => A.picv(k), tierK: k => A.tierK(k), isAdm: k => isAdm(k), acct: k => A.acct(k),
  award: (k, d) => A.award(k, d), pub: a => A.pub(a), mult: a => A.mult(a),
  key: u => A.key(u), exists: u => A.exists(u), reservedName: u => A.reservedName(u),
  setPic: (u, d, free) => A.setPic(u, d, free), grant: (u, o) => A.grant(u, o), buy: (u, i, free) => A.buy(u, i, free),
  setLoc: (u, c, ci) => A.setLoc(u, c, ci),
  rename: (u, n) => A.rename(u, n), setAdmOff: (u, off) => A.setAdmOff(u, off),
  mkCode: r => A.mkCode(r), redeem: (u, c) => A.redeem(u, c),
  ban: (a, u, until, reason) => A.ban(a, u, until, reason), unban: (a, u) => A.unban(a, u), banInfo: u => A.banInfo(u), banList: () => A.banList(),
  addReport: (by, target, reason) => A.addReport(by, target, reason), reportList: () => A.reportList(), resolveReport: (id, st) => A.resolveReport(id, st), suggestUser: n => A.suggestUser(n),
  noteCo: (a, b, room) => A.noteCo(a, b, room), coInfo: (a, b) => A.coInfo(a, b),
  tournAdd: (u, p, w) => A.tournAdd(u, p, w), tournBoard: w => A.tournBoard(w), tournFinalize: w => A.tournFinalize(w), tournChamp: () => A.tournChamp(),
  order: (u, g, i, id, free) => A.order(u, g, i, id, free), myOrders: u => A.myOrders(u), allOrders: () => A.allOrders(), setOrder: (id, st) => A.setOrder(id, st),
  byOrderUser: u => u ? A.acct(u) : null, clientsOf: u => [...wss.clients].filter(c => c.acct && A.key(c.acct.user) === u),
  notifyOrder: o => MAILER.sendRedemption('NEW REDEMPTION REQUEST (pending, deliver manually)\n\nOrder: ' + o.id + '\nPlayer: ' + o.name + (o.email ? ' <' + o.email + '>' : '') + '\nGame: ' + o.game + '\nItem: ' + o.amt + ' ' + o.cur + '\nCoins spent: ' + o.coins + '\nPlayer ID / username: ' + o.gid + '\nTime: ' + new Date(o.at).toISOString() + '\n\nOpen the game > Settings > Admin > Pending redemptions to mark it done or reject (rejecting refunds the coins).'),
  signup: o => A.signup(o), login: o => A.login(o), byToken: (u, t) => A.byToken(u, t), vipd: a => A.vipd(a),
  sha256: s => crypto.createHash('sha256').update(s).digest(),
  safeEq: (a, b) => { try { return crypto.timingSafeEqual(a, b); } catch { return false; } },
  adminpw: () => (process.env.ADMIN_PASS || '').length >= 6, adminUsers: () => process.env.ADMIN_USERS || '',
});
const cip = req => { const x = String(req.headers['x-forwarded-for'] || '').split(',').map(v => v.trim()).filter(Boolean); return x.length ? x[x.length - 1] : (req.socket.remoteAddress || '?'); };
const sdec = x => { try { return decodeURIComponent(x); } catch { return ''; } };
const RL = new Map();
function rl(key, max, ms) { const t = now(); const a = (RL.get(key) || []).filter(x => t - x < ms); if (a.length >= max) { RL.set(key, a); return false; } a.push(t); RL.set(key, a); return true; }
setInterval(() => { const t = now(); for (const [k, a] of RL) if (!a.length || t - a[a.length - 1] > 86400000) RL.delete(k); }, 600000).unref();
const SEC = { 'x-content-type-options': 'nosniff', 'x-frame-options': 'SAMEORIGIN', 'referrer-policy': 'no-referrer', 'permissions-policy': 'camera=(), geolocation=(self), microphone=(self)' };
process.on('uncaughtException', e => console.error('uncaught', e && e.message));
process.on('unhandledRejection', e => console.error('unhandled', e && e.message));
const rooms = engine.rooms;
const listPublic = engine.listPublic;
const server = http.createServer((req, res) => { try { handle(req, res); } catch (e) { console.error('http', e && e.message); try { res.writeHead(500); res.end(); } catch {} } });
function handle(req, res) {
  for (const k in SEC) res.setHeader(k, SEC[k]);
  let u = req.url.split('?')[0];
  if (u === '/online') { res.writeHead(200, {'content-type':'application/json','cache-control':'no-store'}); return res.end(JSON.stringify({ n: wss ? wss.clients.size : 0 })); }
  if (u === '/health') { res.writeHead(200, {'content-type':'application/json'}); return res.end(JSON.stringify({ok:true,rooms:rooms.size,up:Math.round(process.uptime())})); }
  if (u.startsWith('/u/')) { const ip = cip(req); const k = 'u' + ip; uck[k] = (uck[k] || []).filter(x => now() - x < 10000); if (uck[k].length > 20) { res.writeHead(429); return res.end('{}'); } uck[k].push(now()); let nm = ''; try { nm = decodeURIComponent(u.slice(3)); } catch {} res.writeHead(200, {'content-type':'application/json','cache-control':'no-store'}); return res.end(JSON.stringify({ free: !A.exists(nm) && !A.reservedName(nm), ok: nm.trim().length >= 3 && !A.reservedName(nm) })); }
  if (u.startsWith('/pic/')) { const b = A.getPic(sdec(u.slice(5))); if (!b) { res.writeHead(404); return res.end(); } res.writeHead(200, {'content-type':'image/jpeg','cache-control':'public, max-age=31536000, immutable'}); return res.end(b); }
  if (u === '/rooms') { res.writeHead(200, {'content-type':'application/json','cache-control':'no-store','access-control-allow-origin':'*'}); return res.end(JSON.stringify(listPublic())); }
  if (u === '/lb') { const L = A.lb(); const hide = e => isAdm(e.u) && !(A.acct(A.key(e.u)) || {}).admOff; for (const k of Object.keys(L)) L[k] = L[k].filter(e => !hide(e)); res.writeHead(200, {'content-type':'application/json','cache-control':'no-store'}); return res.end(JSON.stringify(L)); }
  if (u === '/ice') { let ice = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }]; try { if (process.env.TURN_JSON) ice = ice.concat(JSON.parse(process.env.TURN_JSON)); } catch {} res.writeHead(200, {'content-type':'application/json','cache-control':'no-store'}); return res.end(JSON.stringify(ice)); }
  if (u === '/') u = '/index.html';
  const f = path.join(__dirname, 'public', path.normalize(u).replace(/^(\.\.[/\\])+/, ''));
  if (!f.startsWith(path.join(__dirname, 'public'))) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream','cache-control':'no-cache'}); res.end(d); });
}
const wss = new WebSocketServer({ server, maxPayload: 40 * 1024 });
wss.on('connection', (ws, req) => {
  ws.ip = cip(req); ws.alive = true; ws.on('pong', () => ws.alive = true); ws.ctx = null; ws.rate = { n: 0, t: now() };
  ws.on('message', buf => {
    const t0 = now(); if (t0 - ws.rate.t > 1000) ws.rate = { n: 0, t: t0 }; if (++ws.rate.n > 60) return;
    let m; try { m = JSON.parse(buf); } catch { return; } if (!m || typeof m.t !== 'string') return;
    if ((m.t === 'login' || m.t === 'signup') && (!rl('l' + ws.ip, 20, 60000) || !rl('a' + String(m.user || '').toLowerCase().slice(0, 40), 10, 600000))) return send(ws, { t: 'autherr', m: 'slow' });
    if ((m.t === 'signup2' || m.t === 'forgot') && (!rl('m' + ws.ip, 12, 3600000) || !rl('mg', 250, 86400000))) return send(ws, { t: 'autherr', m: 'slow' });
    try { if (AUTHMAIL_T.includes(m.t)) authMail(ws, m).catch(e => console.error(e)); else engine.handle(ws, m); } catch (e) { console.error(e); }
  });
  ws.on('close', () => engine.onClose(ws));
});
setInterval(() => { wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; try { ws.ping(); } catch {} });
  for (const [k, r] of rooms) if (!engine.isPinned(r) && !engine.humans(r).length && r.emptySince && now() - r.emptySince > 120000) { clearTimeout(r.timer); rooms.delete(k); console.log('ROOM-DEL reaper', k); } }, 15000);
server.listen(PORT, () => console.log('WDT server on', PORT));
