'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { W, clean } = require('./words');
const PORT = process.env.PORT || 8080;
const MIME = { '.html':'text/html; charset=utf-8','.js':'text/javascript','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json' };
const server = http.createServer((req, res) => {
  let u = req.url.split('?')[0];
  if (u === '/health') { res.writeHead(200, {'content-type':'application/json'}); return res.end(JSON.stringify({ok:true,rooms:rooms.size,up:Math.round(process.uptime())})); }
  if (u === '/') u = '/index.html';
  const f = path.join(__dirname, 'public', path.normalize(u).replace(/^(\.\.[/\\])+/, ''));
  if (!f.startsWith(path.join(__dirname, 'public'))) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream','cache-control':'no-cache'}); res.end(d); });
});
const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 });
const rooms = new Map();
const rid = () => crypto.randomBytes(6).toString('hex');
const now = () => Date.now();
const pick = a => a[Math.floor(Math.random() * a.length)];
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const norm = s => String(s || '').toLowerCase().replace(/[\u064B-\u065F\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/^ال/, '').replace(/[^\p{L}\p{N}]/gu, '');
const HOST = {
  reveal: [["Roles are set. One of you is lying.","الأدوار وُزعت. واحد منكم يكذب."],["Look at your card. Don't smile.","شوف بطاقتك. لا تبتسم."]],
  draw: [["Draw. Carefully. Or not.","ارسم. بتأنٍ. أو لا."],["The pencil never lies. People do.","القلم لا يكذب. الناس يكذبون."]],
  discuss: [["That last line was suspicious...","ذاك الخط الأخير كان مريبا..."],["Talk. Accuse. Sweat.","تكلموا. اتهموا. اعرقوا."]],
  vote: [["Choose wisely.","اختاروا بحكمة."]],
  caught: [["The mask drops!","سقط القناع!"]],
  fooled: [["The Imposter fooled you all.","المحتال خدعكم جميعا."]]
};
function host(k) { const h = pick(HOST[k]); return { en: h[0], ar: h[1] }; }
function newCode() { let c; do { c = String(Math.floor(1000 + Math.random() * 9000)); } while (rooms.has(c)); return c; }
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

function makeRoom(isPublic) {
  const r = { code: newCode(), hostId: null, players: [], phase: 'lobby', ends: 0, timer: null, isPublic: !!isPublic,
    settings: { drawSecs: 20, discSecs: 180, rounds: 1, hint: true, cat: 'all' },
    strokes: [], order: [], turn: 0, votes: {}, tied: null, accused: null, imposter: null, subj: null, round: 0, result: null, host: null, used: new Set(), emptySince: 0 };
  rooms.set(r.code, r); return r;
}
const byId = (r, id) => r.players.find(p => p.id === id);
const live = r => r.players.filter(p => p.conn);
function setPhase(r, phase, secs) {
  clearTimeout(r.timer); r.phase = phase; r.ends = secs ? now() + secs * 1000 : 0;
  if (secs) r.timer = setTimeout(() => onTimeout(r), secs * 1000 + 50);
  broadcast(r);
}
function view(r, p) {
  const isImp = r.imposter === p.id, inGame = r.phase !== 'lobby' && r.subj;
  const you = { id: p.id, token: undefined };
  if (inGame) {
    you.role = isImp ? 'imposter' : 'insider';
    you.cat = { en: r.subj[0], ar: r.subj[1] };
    if (isImp) { if (r.settings.hint) you.hint = { en: r.subj[4], ar: r.subj[5] }; }
    else { you.subject = { en: r.subj[2], ar: r.subj[3] }; you.facts = { en: r.subj[6], ar: r.subj[7] }; }
  }
  const o = { t: 'state', now: now(), code: r.code, phase: r.phase, ends: r.ends, host: r.hostId, settings: r.settings, round: r.round,
    players: r.players.map(x => ({ id: x.id, name: x.name, av: x.av, score: x.score, conn: x.conn, ready: !!x.ready, voted: r.votes[x.id] !== undefined })),
    you, turn: r.phase === 'draw' ? { i: r.turn, n: r.order.length, drawer: r.order[r.turn] } : undefined,
    hostLine: r.host, tied: r.tied, accused: r.accused };
  if (r.phase === 'result' || r.phase === 'guess') {
    o.accused = r.accused;
    if (r.phase === 'result') o.result = { ...r.result, subject: { en: r.subj[2], ar: r.subj[3] }, fact: r.fact, imposter: r.imposter };
    else o.result = { caught: true, imposter: undefined };
  }
  if (r.phase === 'defense' || r.phase === 'guess' || r.phase === 'result') o.defense = r.defense;
  if (r.phase === 'result' && r.votesFinal) o.votesFinal = r.votesFinal;
  return o;
}
function broadcast(r) { for (const p of r.players) send(p.ws, view(r, p)); }
function startRound(r) {
  const cands = W.filter(w => !r.used.has(w[2]) && (r.settings.cat === 'all' || w[0] === r.settings.cat));
  const pool = cands.length ? cands : W; if (!cands.length) r.used.clear();
  r.subj = pick(pool); r.used.add(r.subj[2]);
  const ps = live(r); r.imposter = pick(ps).id; r.round++; r.fi = Math.floor(Math.random()*3); r.fact = { en: r.subj[6][r.fi], ar: r.subj[7][r.fi] }; r.strokes = []; r.votes = {}; r.tied = null; r.accused = null; r.result = null; r.defense = null; r.votesFinal = null;
  r.players.forEach(p => p.ready = false);
  const order = shuffle(ps.map(p => p.id)); r.order = []; for (let i = 0; i < r.settings.rounds; i++) r.order.push(...order);
  r.turn = 0; r.host = host('reveal');
  r.players.forEach(p => send(p.ws, { t: 'clear' }));
  setPhase(r, 'reveal', 7);
}
function onTimeout(r) {
  switch (r.phase) {
    case 'reveal': r.host = host('draw'); startTurn(r); break;
    case 'draw': nextTurn(r); break;
    case 'discuss': startVote(r); break;
    case 'vote': tally(r); break;
    case 'runoff': tally(r, true); break;
    case 'defense': afterDefense(r); break;
    case 'guess': finish(r, null); break;
    case 'result': break;
  }
}
function startTurn(r) { setPhase(r, 'draw', r.settings.drawSecs); }
function nextTurn(r) {
  r.turn++;
  if (r.turn >= r.order.length) { r.host = host('discuss'); setPhase(r, 'discuss', r.settings.discSecs); }
  else { r.host = null; setPhase(r, 'draw', r.settings.drawSecs); }
}
function startVote(r) { r.votes = {}; r.tied = null; r.host = host('vote'); setPhase(r, 'vote', 40); }
function tally(r, runoff) {
  const cnt = {}; for (const v of Object.values(r.votes)) cnt[v] = (cnt[v] || 0) + 1;
  const max = Math.max(0, ...Object.values(cnt)); const top = Object.keys(cnt).filter(k => cnt[k] === max);
  r.votesFinal = { ...r.votes };
  if (top.length === 1) { r.accused = top[0]; return startDefense(r); }
  if (!runoff && top.length > 1) { r.tied = top; r.votes = {}; return setPhase(r, 'runoff', 15); }
  r.accused = null; finish(r, 'tie');
}
function startDefense(r) { r.defense = null; setPhase(r, 'defense', 20); }
function afterDefense(r) {
  if (r.accused === r.imposter) { r.host = host('caught'); setPhase(r, 'guess', 20); }
  else finish(r, 'wrong');
}
function finish(r, why, guess) {
  const caught = r.accused === r.imposter; let impWin = !caught, stolen = false;
  if (caught && guess && norm(guess) && (norm(guess) === norm(r.subj[2]) || norm(guess) === norm(r.subj[3]))) { impWin = true; stolen = true; }
  for (const p of r.players) { if (p.id === r.imposter) { if (impWin) p.score += 3; } else if (!impWin) p.score += 2; }
  r.host = host(impWin ? 'fooled' : 'caught');
  r.result = { caught, impWin, stolen, why: why || null, guess: guess || null };
  setPhase(r, 'result', 0);
}
function removePlayer(r, p) {
  r.players = r.players.filter(x => x !== p);
  if (!r.players.length) { clearTimeout(r.timer); rooms.delete(r.code); return; }
  if (r.hostId === p.id) r.hostId = (live(r)[0] || r.players[0]).id;
  broadcast(r);
}
function join(ws, r, name, av) {
  if (r.players.length >= 6) return send(ws, { t: 'err', m: 'full' });
  if (r.phase !== 'lobby') return send(ws, { t: 'err', m: 'started' });
  const nm = clean(name); if (!nm || !nm.trim()) return send(ws, { t: 'err', m: 'name' });
  const p = { id: rid(), token: rid() + rid(), name: nm.trim().slice(0, 14), av: (av | 0) % 12, ws, conn: true, score: 0 };
  r.players.push(p); if (!r.hostId) r.hostId = p.id;
  ws.ctx = { r, p }; send(ws, { t: 'joined', token: p.token, id: p.id, code: r.code }); broadcast(r);
}
wss.on('connection', ws => {
  ws.alive = true; ws.on('pong', () => ws.alive = true); ws.ctx = null; ws.rate = { n: 0, t: now() };
  ws.on('message', buf => {
    const t0 = now(); if (t0 - ws.rate.t > 1000) ws.rate = { n: 0, t: t0 }; if (++ws.rate.n > 60) return;
    let m; try { m = JSON.parse(buf); } catch { return; } if (!m || typeof m.t !== 'string') return;
    try { handle(ws, m); } catch (e) { console.error(e); }
  });
  ws.on('close', () => {
    const c = ws.ctx; if (!c || c.p.ws !== ws) return; const { r, p } = c; p.conn = false;
    if (r.phase === 'lobby') return removePlayer(r, p);
    if (!live(r).length) r.emptySince = now();
    if (r.hostId === p.id && live(r)[0]) r.hostId = live(r)[0].id;
    broadcast(r);
  });
});
function handle(ws, m) {
  if (m.t === 'ping') return send(ws, { t: 'pong' });
  if (m.t === 'create') { const r = makeRoom(false); return join(ws, r, m.name, m.av); }
  if (m.t === 'quick') { let r = [...rooms.values()].find(x => x.isPublic && x.phase === 'lobby' && x.players.length < 6) || makeRoom(true); return join(ws, r, m.name, m.av); }
  if (m.t === 'join') { const r = rooms.get(String(m.code)); if (!r) return send(ws, { t: 'err', m: 'noroom' }); return join(ws, r, m.name, m.av); }
  if (m.t === 'rejoin') {
    for (const r of rooms.values()) { const p = r.players.find(x => x.token === m.token); if (p) { if (p.ws && p.ws !== ws) try { p.ws.ctx = null; p.ws.close(); } catch {} p.ws = ws; p.conn = true; ws.ctx = { r, p };
      send(ws, { t: 'joined', token: p.token, id: p.id, code: r.code }); send(ws, view(r, p)); send(ws, { t: 'strokes', s: r.strokes }); return; } }
    return send(ws, { t: 'err', m: 'norejoin' });
  }
  const c = ws.ctx; if (!c) return; const { r, p } = c;
  switch (m.t) {
    case 'settings': if (r.hostId !== p.id || r.phase !== 'lobby') return; const s = m.s || {};
      r.settings.drawSecs = Math.min(40, Math.max(10, s.drawSecs | 0 || 20)); r.settings.discSecs = Math.min(300, Math.max(30, s.discSecs | 0 || 180));
      r.settings.rounds = Math.min(3, Math.max(1, s.rounds | 0 || 1)); r.settings.hint = !!s.hint;
      r.settings.cat = ['all', ...new Set(W.map(w => w[0]))].includes(s.cat) ? s.cat : 'all'; return broadcast(r);
    case 'start': if (r.hostId !== p.id || (r.phase !== 'lobby' && r.phase !== 'result')) return;
      if (live(r).length < 4) return send(ws, { t: 'err', m: 'need4' });
      if (r.phase === 'result') r.players = r.players.filter(x => x.conn);
      return startRound(r);
    case 's0': if (r.phase !== 'draw' || r.order[r.turn] !== p.id) return; r.strokes.push({ p: p.id, c: m.c | 0, s: Math.min(24, Math.max(2, m.s | 0)), pts: [[m.x | 0, m.y | 0]], turn: r.turn }); return fan(r, p, { t: 's0', c: m.c | 0, s: Math.min(24, Math.max(2, m.s | 0)), x: m.x | 0, y: m.y | 0 });
    case 's1': { if (r.phase !== 'draw' || r.order[r.turn] !== p.id) return; const st = r.strokes[r.strokes.length - 1]; if (!st || st.p !== p.id || !Array.isArray(m.pts)) return;
      const pts = m.pts.slice(0, 40).map(q => [q[0] | 0, q[1] | 0]); if (st.pts.length < 2000) st.pts.push(...pts); return fan(r, p, { t: 's1', pts }); }
    case 'undo': if (r.phase !== 'draw' || r.order[r.turn] !== p.id) return; { const st = r.strokes[r.strokes.length - 1]; if (st && st.turn === r.turn) { r.strokes.pop(); for (const q of r.players) send(q.ws, { t: 'strokes', s: r.strokes }); } } return;
    case 'chat': { const tx = clean(m.text); if (!tx || !tx.trim()) return; if (!['discuss', 'draw', 'vote', 'runoff', 'defense', 'lobby'].includes(r.phase)) return;
      for (const q of r.players) send(q.ws, { t: 'chat', from: p.id, text: tx.trim().slice(0, 60), kind: m.kind === 'emoji' ? 'emoji' : 'msg' }); return; }
    case 'accuse': if (r.phase !== 'discuss' || !byId(r, m.target)) return; for (const q of r.players) send(q.ws, { t: 'chat', from: p.id, accuse: m.target }); return;
    case 'ready': if (r.phase !== 'discuss') return; p.ready = true; if (live(r).every(x => x.ready)) startVote(r); else broadcast(r); return;
    case 'vote': if ((r.phase !== 'vote' && r.phase !== 'runoff') || !byId(r, m.target) || m.target === p.id) return;
      if (r.phase === 'runoff' && !r.tied.includes(m.target)) return; r.votes[p.id] = m.target;
      if (live(r).every(x => r.votes[x.id] !== undefined)) tally(r, r.phase === 'runoff'); else broadcast(r); return;
    case 'defense': if (r.phase !== 'defense' || r.accused !== p.id) return; { const tx = clean(m.text); if (!tx) return; r.defense = tx.slice(0, 80); broadcast(r); } return;
    case 'defdone': if (r.phase === 'defense' && r.accused === p.id) { clearTimeout(r.timer); afterDefense(r); } return;
    case 'guess': if (r.phase !== 'guess' || r.imposter !== p.id) return; clearTimeout(r.timer); return finish(r, null, String(m.text || '').slice(0, 40));
    case 'leave': ws.ctx = null; p.conn = false; if (r.phase === 'lobby') removePlayer(r, p); else broadcast(r); return;
  }
}
function fan(r, p, o) { for (const q of r.players) if (q !== p) send(q.ws, o); }
setInterval(() => { wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; try { ws.ping(); } catch {} });
  for (const [k, r] of rooms) if (!live(r).length && r.emptySince && now() - r.emptySince > 120000) { clearTimeout(r.timer); rooms.delete(k); } }, 15000);
server.listen(PORT, () => console.log('WDT server on', PORT));
