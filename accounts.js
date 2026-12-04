// Accounts: scrypt-hashed passwords. Persisted to a private GitHub repo file (free) when GH_TOKEN+GH_REPO are set, else local file.
const crypto = require('crypto'), fs = require('fs'), https = require('https');
const FILE = process.env.ACCTS_FILE || '/tmp/wdt-accounts.json';
const GH_TOKEN = process.env.GH_TOKEN, GH_REPO = process.env.GH_REPO, GH_PATH = 'accounts.json';
let db = {}, sha = null, dirty = false, saving = false;
function gh(method, body) {
  return new Promise((res, rej) => {
    const d = body ? JSON.stringify(body) : null;
    const rq = https.request({ hostname: 'api.github.com', path: `/repos/${GH_REPO}/contents/${GH_PATH}`, method, headers: { 'user-agent': 'wdt', authorization: 'Bearer ' + GH_TOKEN, accept: 'application/vnd.github+json', ...(d ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(d) } : {}) } }, r => { let b = ''; r.on('data', c => b += c); r.on('end', () => { try { res({ s: r.statusCode, j: JSON.parse(b || '{}') }); } catch (e) { rej(e); } }); });
    rq.on('error', rej); if (d) rq.write(d); rq.end();
  });
}
async function load() {
  try { if (GH_TOKEN && GH_REPO) { const r = await gh('GET'); if (r.s === 200) { sha = r.j.sha; db = JSON.parse(Buffer.from(r.j.content, 'base64').toString()); } } else if (fs.existsSync(FILE)) db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { console.error('acct load', e.message); }
  console.log('accounts loaded:', Object.keys(db).length);
}
async function save() {
  if (saving) { dirty = true; return; } saving = true; dirty = false;
  try { if (GH_TOKEN && GH_REPO) { const r = await gh('PUT', { message: 'acct', content: Buffer.from(JSON.stringify(db)).toString('base64'), ...(sha ? { sha } : {}) }); if (r.j.content) sha = r.j.content.sha; else if (r.s === 409 || r.s === 422) { const g = await gh('GET'); if (g.s === 200) sha = g.j.sha; dirty = true; } } else fs.writeFileSync(FILE, JSON.stringify(db)); } catch (e) { console.error('acct save', e.message); dirty = true; }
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
function signup(o) {
  const u = String(o.user || '').trim().slice(0, 16), p = String(o.pass || '');
  if (u.length < 3 || !/^[\p{L}\p{N}_. -]+$/u.test(u)) return { err: 'baduser' };
  if (reservedName(u)) return { err: 'reserved' };
  if (p.length < 6 || p.length > 64) return { err: 'badpass' };
  if (db[key(u)]) return { err: 'taken' };
  const salt = crypto.randomBytes(16).toString('hex'), tok = crypto.randomBytes(24).toString('hex');
  db[key(u)] = { user: u, salt, h: hash(p, salt), city: String(o.city || '').slice(0, 30), country: String(o.country || '').slice(0, 30), age: Math.max(5, Math.min(99, +o.age || 18)), av: +o.av || 0, tokens: [crypto.createHash('sha256').update(tok).digest('hex')], created: Date.now() };
  save(); return { acct: db[key(u)], tok };
}
function login(o) {
  const a = db[key(o.user)]; if (!a) return { err: 'nouser' };
  const h = hash(String(o.pass || ''), a.salt); if (!crypto.timingSafeEqual(Buffer.from(h), Buffer.from(a.h))) return { err: 'badlogin' };
  const tok = crypto.randomBytes(24).toString('hex'); a.tokens = (a.tokens || []).slice(-4).concat(crypto.createHash('sha256').update(tok).digest('hex')); save(); return { acct: a, tok };
}
function byToken(user, tok) { const a = db[key(user)]; if (!a || !tok) return null; const t = crypto.createHash('sha256').update(String(tok)).digest('hex'); return (a.tokens || []).includes(t) ? a : null; }
function setPic(user, d) { const a = db[key(user)]; if (!a) return false; if (typeof d !== 'string' || d.length > 14000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(d)) return false; a.pic = d; a.picv = Date.now().toString(36); save(); return a.picv; }
const getPic = k => { const a = db[String(k).toLowerCase()]; return a && a.pic ? Buffer.from(a.pic.split(',')[1], 'base64') : null; };
const picv = u => (db[key(u)] || {}).picv || '';
function vipd(a) { if (!a.vipUntil && a.vip) a.vipUntil = Date.now() + 30 * 864e5; return a.vipUntil ? Math.max(0, Math.ceil((a.vipUntil - Date.now()) / 864e5)) : 0; }
function grant(user, o) { const a = db[key(user)]; if (!a) return false; if (o.vipDays) { a.vipUntil = Math.max(Date.now(), a.vipUntil || 0) + Math.max(0, Math.min(365, o.vipDays | 0)) * 864e5; delete a.vip; } else if (o.vip !== undefined) { if (o.vip) a.vipUntil = Math.max(Date.now(), a.vipUntil || 0) + 30 * 864e5; else a.vipUntil = 0; delete a.vip; } if (o.coins) a.coins = Math.max(0, (a.coins || 0) + Math.max(-100000, Math.min(100000, o.coins | 0))); if (o.cards) a.cards = Math.max(0, (a.cards || 0) + Math.max(-1000, Math.min(1000, o.cards | 0))); if (o.perks) { a.perks = a.perks || {}; for (const k of ['escape', 'skip', 'block']) { const q = Math.max(-99, Math.min(99, o.perks[k] | 0)); if (q) a.perks[k] = Math.max(0, Math.min(99, (a.perks[k] || 0) + q)); } } save(); return { vip: vipd(a) > 0, vipd: vipd(a), coins: a.coins || 0, cards: a.cards || 0, perks: a.perks || {} }; }
const exists = u => !!db[key(u)];
const pub = a => ({ vip: vipd(a) > 0, vipd: vipd(a), coins: a.coins || 0, cards: a.cards || 0, perks: a.perks || {}, pv: a.picv || '', ak: key(a.user), user: a.user, city: a.city, country: a.country, age: a.age });
module.exports = { grant, vipd, setPic, getPic, picv, key, exists, load, signup, login, byToken, pub, reservedName };
