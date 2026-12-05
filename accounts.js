// Accounts: scrypt-hashed passwords. Persisted to a private GitHub repo file (free) when GH_TOKEN+GH_REPO are set, else local file.
const crypto = require('crypto'), fs = require('fs'), https = require('https');
const FILE = process.env.ACCTS_FILE || '/tmp/wdt-accounts.json';
const GH_TOKEN = process.env.GH_TOKEN, GH_REPO = process.env.GH_REPO, GH_PATH = 'accounts.json';
let db = {}, sha = null, dirty = false, saving = false, loaded = !(GH_TOKEN && GH_REPO), loadFail = 0;
function gh(method, body) {
  return new Promise((res, rej) => {
    const d = body ? JSON.stringify(body) : null;
    const rq = https.request({ hostname: 'api.github.com', path: `/repos/${GH_REPO}/contents/${GH_PATH}`, method, headers: { 'user-agent': 'wdt', authorization: 'Bearer ' + GH_TOKEN, accept: 'application/vnd.github+json', ...(d ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d) } : {}) } }, r => { let b = ''; r.on('data', c => b += c); r.on('end', () => { try { res({ s: r.statusCode, j: JSON.parse(b || '{}') }); } catch (e) { rej(e); } }); });
    rq.on('error', rej); if (d) rq.write(d); rq.end();
  });
}
async function load() {
  try {
    if (GH_TOKEN && GH_REPO) { const r = await gh('GET'); if (r.s === 200) { sha = r.j.sha; db = JSON.parse(Buffer.from(r.j.content, 'base64').toString()); loaded = true; } else { console.error('acct load gh status', r.s); retryLoad(); return; } }
    else if (fs.existsSync(FILE)) { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); loaded = true; }
    else loaded = true;
  } catch (e) { console.error('acct load', e.message); retryLoad(); return; }
  loadFail = 0; console.log('accounts loaded:', Object.keys(db).length);
}
function retryLoad() { const d = Math.min(300000, 5000 * Math.pow(2, loadFail++)); console.error('acct load failed, retrying in ' + d + 'ms'); setTimeout(load, d).unref(); }
async function save() {
  if (!loaded) { console.error('acct save BLOCKED until initial load completes'); dirty = false; return; }
  if (saving) { dirty = true; return; } saving = true; dirty = false;
  try { const dbSize = Buffer.byteLength(JSON.stringify(db)); if (dbSize > 700000) console.error('acct DB size warning: ' + dbSize + ' bytes (GitHub contents API 1MB limit near - migrate to a real DB)'); if (GH_TOKEN && GH_REPO) { const r = await gh('PUT', { message: 'acct', content: Buffer.from(JSON.stringify(db)).toString('base64'), ...(sha ? { sha } : {}) }); if (r.j.content) sha = r.j.content.sha; else if (r.s === 409 || r.s === 422) { const g = await gh('GET'); if (g.s === 200) sha = g.j.sha; dirty = true; } } else fs.writeFileSync(FILE, JSON.stringify(db)); } catch (e) { console.error('acct save', e.message); dirty = true; }
  saving = false; if (dirty) setTimeout(save, 2000);
}
const key = u => String(u).trim().toLowerCase();
const ADMIN_NAME = 'crimson_2009';
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' };
function reservedName(u) {
  const k = key(u); if (k === ADMIN_NAME) return false;
  const n = k.replace(/[_.\- ]/g, '').replace(/[013457@$!]/g, c => LEET[c]);
  return n.includes('crimson') || n.includes('crimason');
}
const hash = (p, salt) => crypto.scryptSync(p, salt, 32).toString('hex');
const normEmail = e => String(e || '').trim().toLowerCase().slice(0, 60);
function signup(o) {
  const u = String(o.user || '').trim().slice(0, 16), p = String(o.pass || '');
  if (!loaded) return { err: 'busy' };
  if (u.length < 3 || !/^[\p{L}\p{N}_. -]+$/u.test(u)) return { err: 'baduser' };
  if (reservedName(u)) return { err: 'reserved' };
  if (p.length < 6 || p.length > 64) return { err: 'badpass' };
  if (db[key(u)]) return { err: 'taken' };
  const em = normEmail(o.email); if (em && users().some(x => x.email === em)) return { err: 'emailtaken' };
  const salt = crypto.randomBytes(16).toString('hex'), tok = crypto.randomBytes(24).toString('hex');
  db[key(u)] = { user: u, email: em, salt, h: hash(p, salt), city: String(o.city || '').slice(0, 30), country: String(o.country || '').slice(0, 30), age: Math.max(5, Math.min(99, +o.age || 18)), av: +o.av || 0, tokens: [crypto.createHash('sha256').update(tok).digest('hex')], created: Date.now(), vipTier: 0, stats: { g: 0, w: 0, wi: 0, wn: 0, pts: 0, ce: 0, secs: 0 }, owns: { f: [0], b: [0] } };
  save(); return { acct: db[key(u)], tok };
}
const byEmail = e => { const em = normEmail(e); return em ? users().find(a => a.email === em) || null : null; };
function setPassword(user, pass) {
  const a = db[key(user)], p = String(pass || ''); if (!a) return { err: 'nouser' };
  if (p.length < 6 || p.length > 64) return { err: 'badpass' };
  const salt = crypto.randomBytes(16).toString('hex'), tok = crypto.randomBytes(24).toString('hex');
  a.salt = salt; a.h = hash(p, salt); a.tokens = [crypto.createHash('sha256').update(tok).digest('hex')];
  save(); return { acct: a, tok };
}
function login(o) {
  const bi = banInfo(o.user); if (bi) return { err: 'banned', until: bi.until, reason: bi.reason };
  let a = db[key(o.user)]; if (!a && String(o.user || '').includes('@')) a = byEmail(o.user); if (!a) return { err: 'nouser' };
  const h = hash(String(o.pass || ''), a.salt); if (!crypto.timingSafeEqual(Buffer.from(h), Buffer.from(a.h))) return { err: 'badlogin' };
  const tok = crypto.randomBytes(24).toString('hex'); a.tokens = (a.tokens || []).slice(-24).concat(crypto.createHash('sha256').update(tok).digest('hex')); save(); return { acct: a, tok };
}
function byToken(user, tok) { const a = db[key(user)]; if (!a || !tok) return null; const t = crypto.createHash('sha256').update(String(tok)).digest('hex'); return (a.tokens || []).includes(t) ? a : null; }
function setPic(user, d, free) { const a = db[key(user)]; if (!a) return false; if (typeof d !== 'string' || d.length > 14000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(d)) return false; if (!free) { if ((a.coins || 0) < 10000) return 'poor'; a.coins -= 10000; } a.pic = d; a.picv = Date.now().toString(36); save(); return a.picv; }
const getPic = k => { const a = db[String(k).toLowerCase()]; return a && a.pic ? Buffer.from(a.pic.split(',')[1], 'base64') : null; };
const picv = u => (db[key(u)] || {}).picv || '';
function vipd(a) { if (!a.vipUntil && a.vip) a.vipUntil = Date.now() + 30 * 864e5; return a.vipUntil ? Math.max(0, Math.ceil((a.vipUntil - Date.now()) / 864e5)) : 0; }
function tier(a) { if (!a || !vipd(a)) return 0; return Math.max(1, Math.min(3, a.vipTier || 1)); }
const tierK = k => { const a = db[String(k || '').toLowerCase()]; return a ? tier(a) : 0; };
const mult = a => { const t = tier(a); return t >= 3 ? 2 : t >= 2 ? 1.5 : 1; };
const acct = k => db[String(k || '').toLowerCase()] || null;
function grant(user, o) { const a = db[key(user)]; if (!a) return false; if (o.vipTier) a.vipTier = Math.max(1, Math.min(3, o.vipTier | 0)); if ((o.vipDays || o.vip) && (a.vipTier || 1) >= 2) { const n = a.vipTier >= 3 ? 5 : 2; a.perks = a.perks || {}; for (const k of ['escape', 'skip', 'block']) a.perks[k] = Math.min(99, (a.perks[k] || 0) + n); } if (o.vipDays) { a.vipUntil = Math.max(Date.now(), a.vipUntil || 0) + Math.max(0, Math.min(365, o.vipDays | 0)) * 864e5; delete a.vip; } else if (o.vip !== undefined) { if (o.vip) a.vipUntil = Math.max(Date.now(), a.vipUntil || 0) + 30 * 864e5; else a.vipUntil = 0; delete a.vip; } if (o.coins) a.coins = Math.max(0, (a.coins || 0) + Math.max(-100000, Math.min(100000, o.coins | 0))); if (o.cards) a.cards = Math.max(0, (a.cards || 0) + Math.max(-1000, Math.min(1000, o.cards | 0))); if (o.perks) { a.perks = a.perks || {}; for (const k of ['escape', 'skip', 'block']) { const q = Math.max(-99, Math.min(99, o.perks[k] | 0)); if (q) a.perks[k] = Math.max(0, Math.min(99, (a.perks[k] || 0) + q)); } } save(); return { vip: vipd(a) > 0, vipd: vipd(a), coins: a.coins || 0, cards: a.cards || 0, perks: a.perks || {} }; }
const exists = u => !!db[key(u)];
const users = () => Object.keys(db).filter(k => !k.startsWith(':')).map(k => db[k]);
const codes = () => db[':codes'] || (db[':codes'] = {});
function mkCode(reward) { const r = {}; if (reward.coins) r.coins = Math.max(1, Math.min(100000, reward.coins | 0)); if (reward.cards) r.cards = Math.max(1, Math.min(1000, reward.cards | 0)); if (reward.vipDays) { r.vipDays = Math.max(1, Math.min(365, reward.vipDays | 0)); r.tier = Math.max(1, Math.min(3, reward.tier | 0 || 1)); } if (reward.skin) r.skin = Math.max(1, Math.min(26, reward.skin | 0)); if (!Object.keys(r).length) return null; let c; do { c = 'GIFT-' + Math.random().toString(36).slice(2, 8).toUpperCase(); } while (codes()[c]); codes()[c] = { r, by: '', at: 0 }; save(); return c; }
function redeem(user, code) { const a = db[key(user)]; if (!a) return { err: 'nouser' }; const c = String(code || '').trim().toUpperCase(); const e = codes()[c]; if (!e) return { err: 'badcode' }; if (e.by) return { err: 'used' }; const r = e.r; if (r.coins) a.coins = (a.coins || 0) + r.coins; if (r.cards) a.cards = (a.cards || 0) + r.cards; if (r.vipDays) { a.vipTier = Math.max(a.vipTier || 1, r.tier || 1); a.vipUntil = Math.max(Date.now(), a.vipUntil || 0) + r.vipDays * 864e5; } if (r.skin) a.skins = [...new Set([...(a.skins || []), r.skin])]; e.by = key(user); e.at = Date.now(); save(); return { ok: true, r }; }
const ST0 = () => ({ g: 0, w: 0, wi: 0, wn: 0, pts: 0, ce: 0, secs: 0 });
function award(user, d) { const a = db[key(user)]; if (!a) return false; a.stats = Object.assign(ST0(), a.stats); for (const k of ['g', 'w', 'wi', 'wn', 'pts', 'secs']) a.stats[k] += Math.max(0, d[k] | 0); const today = new Date().toISOString().slice(0, 10); if (!a.daily || a.daily.d !== today) a.daily = { d: today, n: 0 }; const c = Math.min(Math.max(0, d.coins | 0), Math.max(0, 3000 - a.daily.n)); a.daily.n += c; a.coins = (a.coins || 0) + c; a.stats.ce += c; let code = null; if (!a.coin10k && a.stats.ce >= 10000 && !users().some(x => x.coin10k)) { code = a.coin10k = mkCode({ vipDays: 2, tier: 1, skin: 26 }); const ce2 = codes()[code]; ce2.by = key(user); ce2.at = Date.now(); a.vipTier = Math.max(1, Math.min(3, a.vipTier || 1)); a.vipUntil = Math.max(Date.now(), a.vipUntil || 0) + 2 * 864e5; a.skins = [...new Set([...(a.skins || []), 26])]; } save(); return code; }
const PRICES = { f1: 100, f2: 150, f3: 200, f4: 300, f5: 400, b1: 250 };
function setAdmOff(user, off) { const a = db[key(user)]; if (!a) return; a.admOff = !!off; save(); }
function buy(user, item, free) { const a = db[key(user)]; if (!a) return { err: 'nouser' }; const p = PRICES[item]; if (!p) return { err: 'baditem' }; a.owns = a.owns || { f: [0], b: [0] }; a.owns.f = a.owns.f || [0]; a.owns.b = a.owns.b || [0]; const k = item[0], n = +item.slice(1); if (a.owns[k].includes(n)) return { err: 'owned' }; if (!free && (a.coins || 0) < p) return { err: 'poor' }; if (!free) a.coins -= p; a.owns[k].push(n); save(); return { ok: true, coins: a.coins, owns: a.owns }; }
function lb() { const es = users().map(a => { const s = Object.assign(ST0(), a.stats); return { u: a.user, av: a.av || 0, pv: a.picv || '', vt: tier(a), d: vipd(a), ...s }; });
  const top = (arr, v) => arr.filter(x => x[v] > 0).sort((a, b) => b[v] - a[v]).slice(0, 20).map(x => ({ u: x.u, av: x.av, pv: x.pv, vt: x.vt, v: x[v] }));
  return { points: top(es, 'pts'), play: top(es, 'secs'), coins: top(es, 'ce'),
    wins: es.filter(x => x.w > 0).sort((a, b) => b.w - a.w || b.pts - a.pts).slice(0, 20).map(x => ({ u: x.u, av: x.av, pv: x.pv, vt: x.vt, w: x.w, pts: x.pts })),
    vip: es.filter(x => x.vt > 0).sort((a, b) => b.vt - a.vt || b.d - a.d).slice(0, 20).map(x => ({ u: x.u, av: x.av, pv: x.pv, vt: x.vt, d: x.d })) }; }
function setLoc(user, country, city) { const a = db[key(user)]; if (!a) return false; a.country = String(country || '').slice(0, 30); a.city = String(city || '').slice(0, 30); save(); return true; }
const pub = a => ({ vip: vipd(a) > 0, vipd: vipd(a), vipTier: tier(a), mult: mult(a), coins: a.coins || 0, cards: a.cards || 0, perks: a.perks || {}, stats: Object.assign(ST0(), a.stats), owns: a.owns || { f: [0], b: [0] }, pv: a.picv || '', ak: key(a.user), user: a.user, city: a.city, country: a.country, age: a.age, coin10k: a.coin10k || '', admOff: !!a.admOff, skins: a.skins || [] });

// ---- Redemption orders: PENDING requests only. Nothing is ever delivered automatically; the admin fulfils by hand. ----
const CAT = require('./public/catalog.js');
const orders = () => db[':orders'] || (db[':orders'] = []);
function order(user, game, itemId, gameId, free) {
  const a = db[key(user)]; if (!a) return { err: 'nouser' };
  const g = CAT[String(game)]; if (!g) return { err: 'badgame' };
  const it = g.rows.find(r => r.id === String(itemId)); if (!it) return { err: 'baditem' };
  const gid = String(gameId || '').trim(); if (!new RegExp(g.idRe).test(gid)) return { err: 'badid' };
  const mine = orders().filter(o => o.user === key(user));
  if (mine.filter(o => o.status === 'pending').length >= 3) return { err: 'toomany' };
  if (mine.length && Date.now() - mine[mine.length - 1].at < 60000) return { err: 'slow' };
  if (!free && (a.coins || 0) < it.coins) return { err: 'poor', need: it.coins, have: a.coins || 0 };
  if (!free) a.coins = (a.coins || 0) - it.coins;
  const o = { id: 'R' + Date.now().toString(36).toUpperCase() + crypto.randomBytes(2).toString('hex').toUpperCase(), user: key(user), name: a.user, game, item: it.id, amt: it.amt, cur: g.cur, coins: free ? 0 : it.coins, gid, status: 'pending', at: Date.now(), email: a.email || '' };
  orders().push(o); save(); return { ok: true, order: o };
}

const RENAME_COST = 1000000;
function rename(user, newName) {
  const k = key(user), a = db[k]; if (!a) return { err: 'nouser' };
  const u = String(newName || '').trim();
  if (u.length < 3 || u.length > 16 || !/^[\p{L}\p{N}_. -]+$/u.test(u)) return { err: 'baduser' };
  if (reservedName(u)) return { err: 'reserved' };
  const nk = key(u); if (nk !== k && db[nk]) return { err: 'taken' };
  if ((a.coins || 0) < RENAME_COST) return { err: 'poor', need: RENAME_COST, have: a.coins || 0 };
  a.coins -= RENAME_COST;
  if (nk !== k) { a.user = u; db[nk] = a; delete db[k];
    for (const o of orders()) if (o.user === k) { o.user = nk; o.name = u; }
    const t = tdb(); if (t.board && t.board[k] !== undefined) { t.board[nk] = t.board[k]; delete t.board[k]; }
  } else a.user = u;
  save(); return { ok: true, user: u, coins: a.coins };
}
const myOrders = user => orders().filter(o => o.user === key(user)).slice(-20).reverse();
const pendingOrders = () => orders().filter(o => o.status === 'pending');
const allOrders = () => orders().slice(-100).reverse();
function setOrder(id, st) {
  const o = orders().find(x => x.id === String(id)); if (!o) return { err: 'nofound' }; if (o.status !== 'pending') return { err: 'done' };
  if (st !== 'done' && st !== 'rejected') return { err: 'badstatus' };
  o.status = st; o.doneAt = Date.now();
  if (st === 'rejected' && o.coins) { const a = db[o.user]; if (a) a.coins = (a.coins || 0) + o.coins; }
  save(); return { ok: true, order: o };
}
// ---- Weekly tournament: Sundays 22:00 Africa/Casablanca. Standings for one week; top 3 prizes paid at finalize. Nothing here auto-delivers anything else. ----
const TOURN_PRIZES = [150, 75, 40];
function tdb() { if (!db[':tournament']) db[':tournament'] = { week: '', board: {}, done: false, champ: '' }; return db[':tournament']; }
function tournAdd(user, pts, week) { const t = tdb(); if (t.week !== week) { t.week = week; t.board = {}; t.done = false; } const k = key(user); t.board[k] = (t.board[k] || 0) + Math.max(0, pts | 0); save(); return t.board[k]; }
function tournBoard(week) { const t = tdb(); if (t.week !== week) return []; return Object.entries(t.board).filter(([, v]) => v > 0).map(([k, v]) => ({ u: db[k] ? db[k].user : k, v })).sort((x, y) => y.v - x.v).slice(0, 20); }
function tournFinalize(week) { const t = tdb(); if (t.week !== week || t.done) return null; t.done = true; const top = tournBoard(week).slice(0, 3); top.forEach((x, i) => { const a2 = db[key(x.u)]; if (a2) a2.coins = (a2.coins || 0) + TOURN_PRIZES[i]; }); t.champ = top.length ? top[0].u : ''; save(); return top; }
function tournChamp() { return tdb().champ || ''; }

async function backup() {
  if (!(GH_TOKEN && GH_REPO) || !loaded) return;
  try {
    const path = 'backups/accounts-' + new Date().toISOString().slice(0, 10) + '.json';
    let sha2 = null; try { const g = await gh('GET'); } catch (_) {}
    const rqPath = '/repos/' + GH_REPO + '/contents/' + path;
    const rq = https.request({ hostname: 'api.github.com', path: rqPath, method: 'PUT', headers: { 'user-agent': 'wdt', authorization: 'Bearer ' + GH_TOKEN, accept: 'application/vnd.github+json', 'content-type': 'application/json' } }, r => { let b = ''; r.on('data', c => b += c); r.on('end', () => { console.log('backup', r.statusCode, path); }); });
    rq.on('error', e => console.error('backup', e.message));
    rq.write(JSON.stringify({ message: 'backup ' + path, content: Buffer.from(JSON.stringify(db)).toString('base64') })); rq.end();
  } catch (e) { console.error('backup', e.message); }
}
const bans = () => db[':bans'] || (db[':bans'] = {});
function ban(adminUser, target, until, reason) {
  const a = db[key(target)]; if (!a) return { err: 'nouser' };
  if (key(target) === ADMIN_NAME) return { err: 'selfban' };
  bans()[key(target)] = { until: until > 0 ? until : 0, reason: String(reason || '').slice(0, 60), by: key(adminUser), at: Date.now() };
  save(); return { ok: true };
}
function unban(adminUser, target) {
  const k = key(target); if (!bans()[k]) return { err: 'noban' };
  delete bans()[k]; save(); return { ok: true };
}
function banInfo(target) {
  const b = bans()[key(target)]; if (!b) return null;
  if (b.until > 0 && Date.now() > b.until) { delete bans()[key(target)]; save(); return null; }
  return b;
}
function banList() { return Object.entries(bans()).map(([u, b]) => ({ user: u, until: b.until, reason: b.reason, by: b.by, at: b.at })); }
const reports = () => db[':reports'] || (db[':reports'] = []);
function addReport(reporter, target, reason) {
  const t = db[key(target)]; if (!t) return { err: 'nouser' };
  if (key(target) === key(reporter)) return { err: 'self' };
  if (key(target) === ADMIN_NAME) return { err: 'selfban' };
  const mine = reports().filter(r => r.by === key(reporter));
  if (mine.length && Date.now() - mine[mine.length - 1].at < 60000) return { err: 'slow' };
  reports().push({ id: 'RP' + Date.now().toString(36).toUpperCase(), by: key(reporter), target: key(target), reason: String(reason || '').slice(0, 80), at: Date.now(), status: 'open' });
  save(); return { ok: true };
}
const coSeen = () => db[':co'] || (db[':co'] = {});
function noteCo(a, b, room) { const k = a < b ? a + '|' + b : b + '|' + a; coSeen()[k] = { a, b, room, at: Date.now() }; const ks = Object.keys(coSeen()); if (ks.length > 2000) { ks.sort((x, y) => coSeen()[x].at - coSeen()[y].at).slice(0, 500).forEach(x => delete coSeen()[x]); } save(); }
function coInfo(a, b) { const k = a < b ? a + '|' + b : b + '|' + a; return coSeen()[k] || null; }
function reportList() { return reports().filter(r => r.status === 'open').slice(-50).reverse().map(r => { const c = coInfo(r.by, r.target); return { ...r, playedTogether: !!c, coRoom: c ? c.room : null, coAt: c ? c.at : null }; }); }
function resolveReport(id, status) { const r = reports().find(x => x.id === id); if (!r) return { err: 'noorder' }; r.status = status === 'dismissed' ? 'dismissed' : 'actioned'; save(); return { ok: true }; }
// find a close-username suggestion
function suggestUser(name) {
  const k = key(name); if (!k) return null;
  const users = Object.keys(db).filter(x => !x.startsWith(':'));
  if (users.includes(k)) return null;
  const close = users.find(u => u.startsWith(k[0]) && Math.abs(u.length - k.length) <= 2) || users.find(u => u.includes(k.slice(0, 3)));
  return close || null;
}
module.exports = { ready: () => loaded, backup, ban, unban, banInfo, banList, addReport, reportList, resolveReport, suggestUser, noteCo, coInfo, rename, RENAME_COST, tournAdd, tournBoard, tournFinalize, tournChamp, order, myOrders, pendingOrders, allOrders, setOrder, grant, vipd, tier, tierK, mult, acct, award, buy, lb, setPic, getPic, picv, key, exists, load, signup, login, byToken, pub, reservedName, setLoc, setAdmOff, mkCode, redeem, byEmail, setPassword };
