// Offline mode: run the game engine locally in the browser (vs bots), no server.
(function () {
  if (!window.Engine || !window.W) { console.error('offline: engine/words missing'); return; }
  const LS = 'wdtLocalAcct';
  const db = () => { try { return JSON.parse(localStorage[LS] || '{}'); } catch (e) { return {}; } };
  const saveDb = d => { try { localStorage[LS] = JSON.stringify(d); } catch (e) {} };
  const key = u => String(u || '').trim().toLowerCase();
  const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(6))).map(b => b.toString(16).padStart(2, '0')).join('');
  const hash = (p, salt) => { const s = String(p) + ':' + salt; let h1 = 5381, h2 = 52711; for (let i = 0; i < s.length; i++) { h1 = (h1 * 33 ^ s.charCodeAt(i)) >>> 0; h2 = (h2 * 31 ^ s.charCodeAt(i)) >>> 0; } return h1.toString(16) + h2.toString(16); };
  const ST0 = () => ({ g: 0, w: 0, wi: 0, wn: 0, pts: 0, ce: 0, secs: 0 });
  const PRICES = { f1: 100, f2: 250, f3: 400, f4: 600, f5: 900, b1: 500 };
  const pub = a => ({ vip: false, vipd: 0, vipTier: 0, mult: 1, coins: a.coins || 0, cards: a.cards || 0, perks: a.perks || {}, stats: Object.assign(ST0(), a.stats), owns: a.owns || { f: [0], b: [0] }, pv: a.pv || '', ak: key(a.user), user: a.user, city: a.city, country: a.country });
  function signup(o) {
    const d = db(), k = key(o.user), u = String(o.user || '').trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(u)) return { err: 'baduser' };
    if (String(o.pass || '').length < 6) return { err: 'badpass' };
    if (d[k]) return { err: 'taken' };
    const salt = rid();
    const a = { user: u, salt, h: hash(o.pass, salt), city: String(o.city || '').slice(0, 30), country: String(o.country || '').slice(0, 30), age: Math.max(5, Math.min(99, +o.age || 18)), av: +o.av || 0, tokens: [], created: Date.now(), stats: ST0(), owns: { f: [0], b: [0] } };
    const tok = rid() + rid(); a.tokens = [tok]; d[k] = a; saveDb(d);
    return { acct: a, tok };
  }
  function login(o) {
    const d = db(), a = d[key(o.user)];
    if (!a || a.h !== hash(o.pass, a.salt)) return { err: 'badlogin' };
    const tok = rid() + rid(); a.tokens = (a.tokens || []).slice(-4).concat(tok); saveDb(d);
    return { acct: a, tok };
  }
  function byToken(user, tok) { const a = db()[key(user)]; return a && tok && (a.tokens || []).includes(tok) ? a : null; }
  function award(k, dt) { const d = db(), a = d[k]; if (!a) return; a.stats = Object.assign(ST0(), a.stats); for (const f of ['g', 'w', 'wi', 'wn', 'pts', 'ce', 'secs']) a.stats[f] = Math.max(0, (a.stats[f] || 0) + (dt[f] | 0)); if (dt.coins) a.coins = Math.max(0, (a.coins || 0) + dt.coins); saveDb(d); }
  function buy(u, item) {
    const d = db(), a = d[key(u)]; if (!a) return { ok: false, m: 'needlogin' };
    a.owns = a.owns || { f: [0], b: [0] };
    const kind = item[0], id = +item.slice(1), price = PRICES[item];
    if (!price || !(id >= 1)) return { ok: false, m: 'baditem' };
    const arr = kind === 'f' ? a.owns.f : a.owns.b;
    if (arr.includes(id)) return { ok: false, m: 'own' };
    if ((a.coins || 0) < price) return { ok: false, m: 'poor' };
    a.coins -= price; arr.push(id); saveDb(d);
    return { ok: true, coins: a.coins, owns: a.owns };
  }
  const engine = window.Engine({
    W: window.W, clean: window.clean, rid, env: {},
    send: (p, o) => { if (p.ws) p.ws._deliver(o); },
    sendws: (ws, o) => ws._deliver(o),
    picv: () => 0, tierK: () => 0, isAdm: () => false, acct: k => db()[k] || null,
    award, pub, mult: () => 1,
    key, exists: u => !!db()[key(u)], reservedName: () => false,
    setPic: (u, data) => { const d = db(), a = d[key(u)]; if (!a) return false; a.pv = String(Date.now()); saveDb(d); return a.pv; },
    grant: () => false, buy,
    signup, login, byToken, vipd: () => 0,
    sha256: s => ({ digest: () => hash(s, 'x') }), safeEq: () => false,
    adminpw: () => false, adminUsers: () => '',
  });
  // Local WebSocket-compatible object: send() -> engine.handle, engine replies -> onmessage
  window.OfflineWS = class {
    constructor() {
      this.readyState = 1; this.ctx = null; this.alive = true; this.rate = { n: 0, t: Date.now() };
      this.onopen = null; this.onmessage = null; this.onclose = null;
      setTimeout(() => { if (this.onopen) this.onopen(); }, 0);
    }
    _deliver(o) { setTimeout(() => { if (this.onmessage) this.onmessage({ data: JSON.stringify(o) }); }, 0); }
    send(str) { let m; try { m = JSON.parse(str); } catch (e) { return; } setTimeout(() => { try { engine.handle(this, m); } catch (e) { console.error(e); } }, 0); }
    close() { try { engine.onClose(this); } catch (e) {} this.readyState = 3; if (this.onclose) this.onclose(); }
  };
})();
