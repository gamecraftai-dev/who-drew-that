'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { W, clean } = require('./words');
const A = require('./accounts'); A.load(); const uck = {};
const PORT = process.env.PORT || 8080;
const MIME = { '.html':'text/html; charset=utf-8','.js':'text/javascript','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.webp':'image/webp','.ogg':'audio/ogg','.mp3':'audio/mpeg','.woff2':'font/woff2','.ttf':'font/ttf' };
const server = http.createServer((req, res) => {
  let u = req.url.split('?')[0];
  if (u === '/health') { res.writeHead(200, {'content-type':'application/json'}); return res.end(JSON.stringify({ok:true,rooms:rooms.size,up:Math.round(process.uptime())})); }
  if (u.startsWith('/u/')) { const ip = req.socket.remoteAddress; const k = 'u' + ip; uck[k] = (uck[k] || []).filter(x => now() - x < 10000); if (uck[k].length > 20) { res.writeHead(429); return res.end('{}'); } uck[k].push(now()); let nm = ''; try { nm = decodeURIComponent(u.slice(3)); } catch {} res.writeHead(200, {'content-type':'application/json','cache-control':'no-store'}); return res.end(JSON.stringify({ free: !A.exists(nm) && !A.reservedName(nm), ok: nm.trim().length >= 3 && !A.reservedName(nm) })); }
  if (u.startsWith('/pic/')) { const b = A.getPic(decodeURIComponent(u.slice(5))); if (!b) { res.writeHead(404); return res.end(); } res.writeHead(200, {'content-type':'image/jpeg','cache-control':'public, max-age=31536000, immutable'}); return res.end(b); }
  if (u === '/rooms') { res.writeHead(200, {'content-type':'application/json','cache-control':'no-store','access-control-allow-origin':'*'}); return res.end(JSON.stringify(listPublic())); }
  if (u === '/lb') { res.writeHead(200, {'content-type':'application/json','cache-control':'no-store'}); return res.end(JSON.stringify(A.lb())); }
  if (u === '/ice') { let ice = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }]; try { if (process.env.TURN_JSON) ice = ice.concat(JSON.parse(process.env.TURN_JSON)); } catch {} res.writeHead(200, {'content-type':'application/json','cache-control':'no-store'}); return res.end(JSON.stringify(ice)); }
  if (u === '/') u = '/index.html';
  const f = path.join(__dirname, 'public', path.normalize(u).replace(/^(\.\.[/\\])+/, ''));
  if (!f.startsWith(path.join(__dirname, 'public'))) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, {'content-type': MIME[path.extname(f)] || 'application/octet-stream','cache-control':'no-cache'}); res.end(d); });
});
const wss = new WebSocketServer({ server, maxPayload: 40 * 1024 });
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
  quiz: [["Answer honestly. Or don't.","جاوب بصدق. أو لا."],["The Imposter is bluffing right now.","المحتال يمثّل الآن."]],
  copy: [["Copy it. Every line counts.","قلّدها. كل خط مهم."]],
  caught: [["The mask drops!","سقط القناع!"]],
  fooled: [["The Imposter fooled you all.","المحتال خدعكم جميعا."]]
};
function host(k) { const h = pick(HOST[k]); return { en: h[0], ar: h[1] }; }
function newCode() { let c; do { c = String(Math.floor(1000 + Math.random() * 9000)); } while (rooms.has(c)); return c; }
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

function makeRoom(isPublic) {
  const r = { code: newCode(), hostId: null, players: [], phase: 'lobby', ends: 0, timer: null, isPublic: !!isPublic,
    settings: { drawSecs: 20, discSecs: 180, rounds: 1, hint: true, cat: 'all', qz: false, cp: false }, customWords: null,
    strokes: [], order: [], turn: 0, votes: {}, tied: null, accused: null, imposter: null, subj: null, round: 0, result: null, host: null, used: new Set(), emptySince: 0 };
  rooms.set(r.code, r); return r;
}
const byId = (r, id) => r.players.find(p => p.id === id);
const live = r => r.players.filter(p => p.conn);
const humans = r => r.players.filter(p => p.conn && !p.bot);
const BOTNAMES = ['Sami','Layla','Yassin','Noor','Zaki','Hana','Omar','Rita'];
function setPhase(r, phase, secs) {
  clearTimeout(r.timer); r.phase = phase; r.ends = secs ? now() + secs * 1000 : 0;
  if (secs) r.timer = setTimeout(() => onTimeout(r), secs * 1000 + 50);
  broadcast(r); botsAct(r);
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
    players: r.players.map(x => ({ id: x.id, name: x.name, av: x.av, score: x.score, conn: x.conn, adm: isAdm(x.ak) && !x.admOff, vt: A.tierK(x.ak), pic: x.ak && A.picv(x.ak) ? x.ak + '.' + A.picv(x.ak) : (x.sk ? 'sk.' + x.sk : ''), bot: !!x.bot, voice: !!x.voice, ready: !!x.ready, voted: r.votes[x.id] !== undefined })),
    you, turn: r.phase === 'draw' ? { i: r.turn, n: r.order.length, drawer: r.order[r.turn] } : undefined,
    hostLine: r.host, tied: r.tied, accused: r.accused, lobbyEnds: r.lobbyEnds || 0, pub: r.isPublic };
  if (r.phase === 'wc' || r.phase === 'wcr') { o.wc = { letter: r.wcLetter, sent: r.wcWords && r.wcWords[p.id] !== undefined }; if (r.phase === 'wcr') o.wcRes = r.wcRes; }
  if (r.phase === 'quiz' || r.phase === 'quizr') { o.quiz = { q: { en: r.qzQ.q[0], ar: r.qzQ.q[1] }, sent: r.qzAns && r.qzAns[p.id] !== undefined }; if (r.phase === 'quizr') o.quizRes = r.qzRes; }
  if (r.phase === 'copy') o.copy = { by: r.copyBy, ghost: r.origStrokes || [] };
  o.custom = r.customWords ? r.customWords.length : 0;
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
  const isCustom = r.customWords && r.customWords.length >= 3;
  let cands = W.filter(w => !r.used.has(w[2]) && (r.settings.cat === 'all' || w[0] === r.settings.cat));
  if (isCustom) { const cw = r.customWords.filter(w => !r.used.has('c:' + w)); const wp = cw.length ? cw : r.customWords; if (!cw.length) r.customWords.forEach(w => r.used.delete('c:' + w)); const w = pick(wp); cands = [['Custom', 'مخصص', w, w, '', '', CF[0], CF[1]]]; }
  const pool = cands.length ? cands : W; if (!cands.length) r.used.clear();
  r.subj = pick(pool); r.used.add(isCustom ? 'c:' + r.subj[2] : r.subj[2]);
  const ps = live(r); r.imposter = pick(ps).id; r.round++; r.fi = Math.floor(Math.random()*3); r.fact = { en: r.subj[6][r.fi], ar: r.subj[7][r.fi] }; r.strokes = []; r.votes = {}; r.tied = null; r.accused = null; r.result = null; r.defense = null; r.votesFinal = null;
  r.players.forEach(p => { p.ready = false; p.s0 = p.score; p.miniW = 0; }); r.roundStart = now();
  const order = shuffle(ps.map(p => p.id)); r.order = []; for (let i = 0; i < r.settings.rounds; i++) r.order.push(...order);
  r.turn = 0; r.host = host('reveal');
  r.players.forEach(p => send(p.ws, { t: 'clear' }));
  setPhase(r, 'reveal', T.reveal);
}
const WC_EN = 'ABCDEFGHIKLMNOPRSTW'.split(''), WC_AR = 'ابتجحدرسشعفقكلمنهوي'.split('');
const BW = { en: { A: ['apple', 'ant'], B: ['banana', 'bird'], C: ['cat', 'car'], D: ['dog', 'door'], E: ['egg', 'eagle'], F: ['fish', 'fire'], G: ['grape', 'goat'], H: ['house', 'horse'], I: ['ice', 'island'], K: ['king', 'kite'], L: ['lion', 'lamp'], M: ['moon', 'milk'], N: ['night', 'nose'], O: ['orange', 'owl'], P: ['pizza', 'pen'], R: ['river', 'rose'], S: ['sun', 'star'], T: ['tree', 'tiger'], W: ['water', 'wolf'] }, ar: { 'ا': ['أسد', 'أرنب'], 'ب': ['بحر', 'بطة'], 'ت': ['تفاح', 'تمر'], 'ج': ['جمل', 'جبل'], 'ح': ['حصان', 'حليب'], 'د': ['دجاجة', 'دب'], 'ر': ['رمان', 'ريح'], 'س': ['سمك', 'سماء'], 'ش': ['شمس', 'شجرة'], 'ع': ['عصفور', 'عنب'], 'ف': ['فيل', 'فراشة'], 'ق': ['قمر', 'قطة'], 'ك': ['كلب', 'كتاب'], 'ل': ['ليمون', 'لبن'], 'م': ['موز', 'ماء'], 'ن': ['نجمة', 'نمر'], 'ه': ['هلال', 'هدية'], 'و': ['وردة', 'ولد'], 'ي': ['يد', 'يمام'] } };
const normW = w => String(w || '').trim().toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا');
const CF = [["This word was chosen by your room host.", "Anyone can fake a drawing.", "Trust no one."], ["هذه الكلمة اختارها مضيف الغرفة.", "أي شخص يمكنه تزييف رسمة.", "لا تثق بأحد."]];
const QZ = [
  { q: ["What color is it?", "ما لونه؟"], en: ['red', 'blue', 'green', 'black', 'white', 'yellow'], ar: ['أحمر', 'أزرق', 'أخضر', 'أسود', 'أبيض', 'أصفر'] },
  { q: ["Where do you find it?", "أين تجده؟"], en: ['at home', 'outside', 'in the city', 'everywhere', 'in the kitchen'], ar: ['في البيت', 'في الخارج', 'في المدينة', 'في كل مكان', 'في المطبخ'] },
  { q: ["Is it big or small?", "هل هو كبير أم صغير؟"], en: ['big', 'small', 'medium', 'huge', 'tiny'], ar: ['كبير', 'صغير', 'متوسط', 'ضخم', 'صغير جدا'] },
  { q: ["When do you use it?", "متى تستعمله؟"], en: ['every day', 'at night', 'in summer', 'rarely', 'when hungry'], ar: ['كل يوم', 'في الليل', 'في الصيف', 'نادرا', 'عند الجوع'] },
  { q: ["How does it feel?", "ما ملمسه؟"], en: ['soft', 'hard', 'smooth', 'rough', 'warm'], ar: ['ناعم', 'صلب', 'أملس', 'خشن', 'دافئ'] },
  { q: ["Would you want one?", "هل تريد واحدا؟"], en: ['yes!', 'no way', 'maybe', 'already have one'], ar: ['نعم!', 'أبدا', 'ربما', 'عندي واحد'] }
];
const T = { reveal: +process.env.T_REVEAL || 7, quiz: +process.env.T_QUIZ || 25, quizr: +process.env.T_QUIZR || 8, copy: +process.env.T_COPY || 30, vote: +process.env.T_VOTE || 40, runoff: +process.env.T_RUNOFF || 15, defense: +process.env.T_DEFENSE || 20, guess: +process.env.T_GUESS || 20, wc: +process.env.T_WC || 20, wcr: +process.env.T_WCR || 7 };
const MIN_DRAW = +process.env.T_MINDRAW || 10;
const MIN_DISC = +process.env.T_MINDISC || 30;
const LOBBY_MS = +process.env.T_LOBBY || 15000;
function startQuiz(r) { r.qzQ = pick(QZ); r.qzAns = {}; r.qzRes = null; r.host = host('quiz'); setPhase(r, 'quiz', T.quiz); }
function showQuiz(r) { r.qzRes = live(r).map(p => ({ id: p.id, ans: (r.qzAns[p.id] || '').slice(0, 30) })); setPhase(r, 'quizr', T.quizr); }
function startCopy(r) { r.copyBy = pick(live(r)).id; r.origStrokes = r.strokes; r.strokes = []; r.host = host('copy'); for (const p of r.players) send(p.ws, { t: 'clear' }); setPhase(r, 'copy', T.copy); }
function endCopy(r) { r.strokes = r.origStrokes || r.strokes; r.origStrokes = null; for (const p of r.players) send(p.ws, { t: 'strokes', s: r.strokes }); r.host = host('discuss'); setPhase(r, 'discuss', r.settings.discSecs); }
function startWC(r) { r.settings.wcl = r.settings.wcl || 'en'; const set = r.settings.wcl === 'ar' ? WC_AR : WC_EN; r.wcLetter = pick(set); r.wcWords = {}; r.wcRes = null; setPhase(r, 'wc', T.wc); }
function scoreWC(r) {
  const L = normW(r.wcLetter), cnt = {}, items = [];
  for (const p of live(r)) { const w = normW(r.wcWords[p.id]); const ok = w.length >= 2 && w[0] === L && /^[\p{L}]+$/u.test(w); items.push({ id: p.id, word: (r.wcWords[p.id] || '').slice(0, 20), w, ok }); if (ok) cnt[w] = (cnt[w] || 0) + 1; }
  for (const it of items) { it.pts = !it.ok ? 0 : cnt[it.w] === 1 ? 3 : 1; const p = byId(r, it.id); if (p) { p.score += it.pts; if (it.pts === 3) p.miniW = (p.miniW || 0) + 1; } delete it.w; delete it.ok; }
  r.wcRes = items; setPhase(r, 'wcr', T.wcr);
}
function onTimeout(r) {
  switch (r.phase) {
    case 'reveal': if (r.settings.wc) startWC(r); else if (r.settings.qz) startQuiz(r); else { r.host = host('draw'); startTurn(r); } break;
    case 'wc': scoreWC(r); break;
    case 'wcr': if (r.settings.qz) startQuiz(r); else { r.host = host('draw'); startTurn(r); } break;
    case 'quiz': showQuiz(r); break;
    case 'quizr': r.host = host('draw'); startTurn(r); break;
    case 'copy': endCopy(r); break;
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
  if (r.turn >= r.order.length) { if (r.settings.cp) return startCopy(r); r.host = host('discuss'); setPhase(r, 'discuss', r.settings.discSecs); }
  else { r.host = null; setPhase(r, 'draw', r.settings.drawSecs); }
}
function startVote(r) { r.votes = {}; r.tied = null; r.host = host('vote'); setPhase(r, 'vote', T.vote); }
function tally(r, runoff) {
  const cnt = {}; for (const v of Object.values(r.votes)) cnt[v] = (cnt[v] || 0) + 1;
  const max = Math.max(0, ...Object.values(cnt)); const top = Object.keys(cnt).filter(k => cnt[k] === max);
  r.votesFinal = { ...r.votes };
  if (top.length === 1) { r.accused = top[0]; return startDefense(r); }
  if (!runoff && top.length > 1) { r.tied = top; r.votes = {}; return setPhase(r, 'runoff', T.runoff); }
  r.accused = null; finish(r, 'tie');
}
function startDefense(r) { r.defense = null; setPhase(r, 'defense', T.defense); }
function afterDefense(r) {
  if (r.accused === r.imposter) { r.host = host('caught'); setPhase(r, 'guess', T.guess); }
  else finish(r, 'wrong');
}
function finish(r, why, guess) {
  const caught = r.accused === r.imposter; let impWin = !caught, stolen = false;
  if (caught && guess && norm(guess) && (norm(guess) === norm(r.subj[2]) || norm(guess) === norm(r.subj[3]))) { impWin = true; stolen = true; }
  for (const p of r.players) { if (p.id === r.imposter) { if (impWin) p.score += 3; } else if (!impWin) p.score += 2; }
  r.roundEnd = now();
  for (const p of live(r)) { if (!p.ak || p.bot) continue; const acct = A.acct(p.ak); if (!acct) continue;
    const won = (p.id === r.imposter) ? impWin : !impWin;
    A.award(p.ak, { g: 1, w: won ? 1 : 0, wi: (won && p.id === r.imposter) ? 1 : 0, wn: (won && p.id !== r.imposter) ? 1 : 0, pts: Math.max(0, p.score - (p.s0 || 0)), secs: Math.max(0, Math.round((r.roundEnd - (r.roundStart || r.roundEnd)) / 1000)), coins: Math.round((3 + (won ? 10 : 0) + (p.miniW || 0)) * A.mult(acct)) });
    send(p.ws, { t: 'profile', profile: { ...A.pub(acct), admin: isAdm(p.ak), adminpw: (process.env.ADMIN_PASS || '').length >= 6 } }); }
  r.host = host(impWin ? 'fooled' : 'caught');
  r.result = { caught, impWin, stolen, why: why || null, guess: guess || null };
  setPhase(r, 'result', 0);
}
function removePlayer(r, p) {
  r.players = r.players.filter(x => x !== p);
  if (!r.players.length) { clearTimeout(r.timer); rooms.delete(r.code); return; }
  if (!humans(r).length) { clearTimeout(r.timer); clearTimeout(r.lobbyT); rooms.delete(r.code); return; }
  if (r.hostId === p.id) r.hostId = humans(r)[0].id;
  broadcast(r); lobbyCheck(r);
}
const isAdm = u => !!u && (process.env.ADMIN_USERS || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean).includes(A.key(u));
function join(ws, r, name, av) {
  if (r.phase !== 'lobby') return send(ws, { t: 'err', m: 'started' });
  if (r.players.length >= (r.maxP || 6)) { const b = r.players.find(x => x.bot); if (b) r.players = r.players.filter(x => x !== b); else return send(ws, { t: 'err', m: 'full' }); }
  const nm = clean(name); if (!nm || !nm.trim()) return send(ws, { t: 'err', m: 'name' });
  const p = { id: rid(), token: rid() + rid(), name: nm.trim().slice(0, 14), av: (av | 0) % 12, ws, conn: true, score: 0, sk: ws.sk | 0, ak: ws.acct ? A.key(ws.acct.user) : '', admOff: !!ws.admOff };
  r.players.push(p); if (!r.hostId) r.hostId = p.id;
  ws.ctx = { r, p }; send(ws, { t: 'joined', token: p.token, id: p.id, code: r.code }); broadcast(r); lobbyCheck(r);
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
    if (!humans(r).length) r.emptySince = now();
    if (r.hostId === p.id && humans(r)[0]) r.hostId = humans(r)[0].id;
    broadcast(r);
  });
});
function handle(ws, m) {
  if (m.t === 'ping') return send(ws, { t: 'pong' });
  if (m.t === 'admin') { const adm = isAdm(ws.acct && ws.acct.user); const pw = process.env.ADMIN_PASS || ''; const need = pw.length >= 6; const good = !need || (() => { try { const a = crypto.createHash('sha256').update(String(m.code || '')).digest(), b = crypto.createHash('sha256').update(pw).digest(); return crypto.timingSafeEqual(a, b); } catch { return false; } })();
    ws.admN = (ws.admN || []).filter(x => now() - x < 60000); if (ws.admN.length >= 6) return send(ws, { t: 'adminres', ok: false, m: 'slow' }); ws.admN.push(now());
    if (!adm || !good) { console.log('ADMIN denied', ws.acct && A.key(ws.acct.user)); return send(ws, { t: 'adminres', ok: false, m: 'denied' }); }
    const u = String(m.user || '').slice(0, 20); const o = {}; if (m.vip !== undefined) o.vip = !!m.vip; o.coins = m.coins | 0; o.cards = m.cards | 0; const res = A.grant(u, o); console.log('ADMIN', A.key(ws.acct.user), 'to', A.key(u), JSON.stringify(o), !!res); return send(ws, { t: 'adminres', ok: !!res, user: u, res }); }
  if (m.t === 'usercheck' || m.t === 'admgift') { const adm = isAdm(ws.acct && ws.acct.user); const pw = process.env.ADMIN_PASS || ''; const need = pw.length >= 6; const good = !need || (() => { try { const a = crypto.createHash('sha256').update(String(m.code || '')).digest(), b = crypto.createHash('sha256').update(pw).digest(); return crypto.timingSafeEqual(a, b); } catch { return false; } })();
    ws.admN = (ws.admN || []).filter(x => now() - x < 60000); if (ws.admN.length >= 6) return send(ws, { t: m.t === 'usercheck' ? 'usercheckres' : 'giftres', ok: false, m: 'slow' }); ws.admN.push(now());
    const rt = m.t === 'usercheck' ? 'usercheckres' : 'giftres';
    if (!adm || !good) { console.log('GIFT denied', ws.acct && A.key(ws.acct.user)); return send(ws, { t: rt, ok: false, m: 'denied' }); }
    const u = String(m.user || '').slice(0, 20).trim();
    if (!A.exists(u)) return send(ws, { t: rt, ok: false, m: 'nouser', user: u });
    if (m.t === 'usercheck') return send(ws, { t: 'usercheckres', ok: true, user: u });
    const it = m.items || {}; const o = {};
    if (it.vipDays) o.vipDays = Math.max(1, Math.min(365, it.vipDays | 0)); else if (it.vip) o.vip = true;
    o.coins = Math.max(0, Math.min(100000, it.coins | 0)); o.cards = Math.max(0, Math.min(1000, it.cards | 0));
    const pk = {}; for (const k of ['escape', 'skip', 'block']) { const q = Math.max(0, Math.min(99, (it[k] || 0) | 0)); if (q) pk[k] = q; }
    if (Object.keys(pk).length) o.perks = pk;
    if (it.tier) o.vipTier = Math.max(1, Math.min(3, it.tier | 0));
    if (!o.vip && !o.vipDays && !o.coins && !o.cards && !o.perks) return send(ws, { t: 'giftres', ok: false, m: 'empty', user: u });
    const res = A.grant(u, o); console.log('GIFT', A.key(ws.acct.user), 'to', A.key(u), JSON.stringify(o), !!res); return send(ws, { t: 'giftres', ok: !!res, user: u, res }); }
  if (m.t === 'setpic') { if (!ws.acct) return; const v = A.setPic(ws.acct.user, m.data); if (!v) return send(ws, { t: 'autherr', m: 'badpic' }); send(ws, { t: 'picok', pv: v }); if (ws.ctx) broadcast(ws.ctx.r); return; }
  if (m.t === 'buy') { if (!ws.acct) return send(ws, { t: 'buyres', ok: false, m: 'needlogin' }); const br = A.buy(ws.acct.user, String(m.item || '')); send(ws, { t: 'buyres', ...br }); if (br.ok) send(ws, { t: 'profile', profile: { ...A.pub(ws.acct), admin: isAdm(ws.acct.user), adminpw: (process.env.ADMIN_PASS || '').length >= 6 } }); return; }
  if (m.t === 'signup' || m.t === 'login' || m.t === 'resume') {
    const now0 = Date.now(); ws.authN = (ws.authN || []).filter(x => now0 - x < 60000); if (ws.authN.length >= 8) return send(ws, { t: 'autherr', m: 'slow' }); ws.authN.push(now0);
    let o; if (m.t === 'resume') { const a = A.byToken(m.user, m.tok); o = a ? { acct: a, tok: m.tok } : { err: 'badlogin' }; } else o = m.t === 'signup' ? A.signup(m) : A.login(m);
    if (o.err) return send(ws, { t: 'autherr', m: o.err });
    ws.acct = o.acct; return send(ws, { t: 'authok', tok: o.tok, profile: { ...A.pub(o.acct), admin: isAdm(o.acct.user), adminpw: (process.env.ADMIN_PASS || '').length >= 6 } });
  }
  if (['create', 'quick', 'join'].includes(m.t)) { if (!ws.acct) return send(ws, { t: 'autherr', m: 'needlogin' }); m.name = ws.acct.user; ws.sk = Math.max(0, Math.min(26, m.sk | 0)); if (ws.sk > 20 && !(ws.acct && A.vipd(ws.acct) > 0)) ws.sk = 0; ws.admOff = !!m.admOff; }
  if (m.t === 'create') { const r = makeRoom(false); r.isListed = !!m.listed; r.maxP = Math.max(4, Math.min(6, +m.maxP || 6)); if (m.drawSecs) r.settings.drawSecs = Math.max(MIN_DRAW, Math.min(40, +m.drawSecs)); if (m.discSecs) r.settings.discSecs = Math.max(MIN_DISC, Math.min(300, +m.discSecs)); return join(ws, r, m.name, m.av); }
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
      r.settings.drawSecs = Math.min(40, Math.max(MIN_DRAW, s.drawSecs | 0 || 20)); r.settings.discSecs = Math.min(300, Math.max(MIN_DISC, s.discSecs | 0 || 180));
      r.settings.rounds = Math.min(3, Math.max(1, s.rounds | 0 || 1)); r.settings.hint = !!s.hint; r.settings.wc = !!s.wc; r.settings.wcl = s.wcl === 'ar' ? 'ar' : 'en';
      r.settings.cat = ['all', ...new Set(W.map(w => w[0]))].includes(s.cat) ? s.cat : 'all';
      r.settings.qz = !!s.qz; r.settings.cp = !!s.cp;
      if (s.custom !== undefined) { const list = [...new Set(String(s.custom || '').split(/[\n,،;]/).map(w => clean(w).trim().slice(0, 24)).filter(w => w.length >= 2))].slice(0, 24); r.customWords = list.length >= 3 ? list : null; }
      return broadcast(r);
    case 'start': if (r.hostId !== p.id || (r.phase !== 'lobby' && r.phase !== 'result')) return;
      if (live(r).length < 4) return send(ws, { t: 'err', m: 'need4' });
      if (r.phase === 'result') r.players = r.players.filter(x => x.conn);
      return startRound(r);
    case 's0': if (!drawOK(r, p)) return; r.strokes.push({ p: p.id, c: m.c | 0, s: Math.min(24, Math.max(2, m.s | 0)), pts: [[m.x | 0, m.y | 0]], turn: r.turn }); return fan(r, p, { t: 's0', c: m.c | 0, s: Math.min(24, Math.max(2, m.s | 0)), x: m.x | 0, y: m.y | 0 });
    case 's1': { if (!drawOK(r, p)) return; const st = r.strokes[r.strokes.length - 1]; if (!st || st.p !== p.id || !Array.isArray(m.pts)) return;
      const pts = m.pts.slice(0, 40).map(q => [q[0] | 0, q[1] | 0]); if (st.pts.length < 2000) st.pts.push(...pts); return fan(r, p, { t: 's1', pts }); }
    case 'undo': if (!drawOK(r, p)) return; { const st = r.strokes[r.strokes.length - 1]; if (st && st.p === p.id) { r.strokes.pop(); for (const q of r.players) send(q.ws, { t: 'strokes', s: r.strokes }); } } return;
    case 'wc': { if (r.phase !== 'wc' || r.wcWords[p.id] !== undefined) return; r.wcWords[p.id] = String(clean(m.text) || '').trim().slice(0, 20); if (live(r).every(x => r.wcWords[x.id] !== undefined)) { clearTimeout(r.timer); scoreWC(r); } else broadcast(r); return; }
    case 'quiz': { if (r.phase !== 'quiz' || r.qzAns[p.id] !== undefined) return; r.qzAns[p.id] = String(clean(m.text) || '').trim().slice(0, 30); if (live(r).every(x => r.qzAns[x.id] !== undefined)) { clearTimeout(r.timer); showQuiz(r); } else broadcast(r); return; }
    case 'chat': { const tx = clean(m.text); if (!tx || !tx.trim()) return; if (!['discuss', 'draw', 'vote', 'runoff', 'defense', 'lobby', 'copy'].includes(r.phase)) return;
      for (const q of r.players) send(q.ws, { t: 'chat', from: p.id, text: tx.trim().slice(0, 60), kind: m.kind === 'emoji' ? 'emoji' : 'msg' }); return; }
    case 'accuse': if (r.phase !== 'discuss' || !byId(r, m.target)) return; for (const q of r.players) send(q.ws, { t: 'chat', from: p.id, accuse: m.target }); return;
    case 'ready': if (r.phase !== 'discuss') return; p.ready = true; if (live(r).every(x => x.ready)) startVote(r); else broadcast(r); return;
    case 'vote': if ((r.phase !== 'vote' && r.phase !== 'runoff') || !byId(r, m.target) || m.target === p.id) return;
      if (r.phase === 'runoff' && !r.tied.includes(m.target)) return; r.votes[p.id] = m.target;
      if (live(r).every(x => r.votes[x.id] !== undefined)) tally(r, r.phase === 'runoff'); else broadcast(r); return;
    case 'defense': if (r.phase !== 'defense' || r.accused !== p.id) return; { const tx = clean(m.text); if (!tx) return; r.defense = tx.slice(0, 80); broadcast(r); } return;
    case 'defdone': if (r.phase === 'defense' && r.accused === p.id) { clearTimeout(r.timer); afterDefense(r); } return;
    case 'guess': if (r.phase !== 'guess' || r.imposter !== p.id) return; clearTimeout(r.timer); return finish(r, null, String(m.text || '').slice(0, 40));
    case 'voice': p.voice = !!m.on; return broadcast(r);
    case 'rtc': { const q = byId(r, m.to); if (q && q.ws && typeof m.data === 'object') send(q.ws, { t: 'rtc', from: p.id, data: m.data }); return; }
    case 'leave': ws.ctx = null; p.conn = false; if (r.phase === 'lobby') removePlayer(r, p); else broadcast(r); return;
  }
}
const drawOK = (r, p) => (r.phase === 'draw' && r.order[r.turn] === p.id) || (r.phase === 'copy' && r.copyBy === p.id);
function fan(r, p, o) { for (const q of r.players) if (q !== p) send(q.ws, o); }
setInterval(() => { wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; try { ws.ping(); } catch {} });
  for (const [k, r] of rooms) if (!humans(r).length && r.emptySince && now() - r.emptySince > 120000) { clearTimeout(r.timer); rooms.delete(k); } }, 15000);

// ---------- Bots (free, rule-based) ----------
const BOT_SAY = [["Hmm, that line is odd","همم، هذا الخط غريب"],["I think I know what it is","أظن أني عرفت ما هو"],["Who drew the last part?","من رسم الجزء الأخير؟"],["Not me!","ليس أنا!"],["Suspicious...","مريب..."],["That looks fine to me","يبدو لي جيدا"],["Show more detail please","أرِنا تفاصيل أكثر"],["I vote the quiet one","أصوّت للهادئ"]];
const BOT_DEF = [["I just drew what I saw","رسمت فقط ما رأيته"],["Trust me, I am an insider","ثقوا بي، أنا مطلع"],["It was a quick sketch","كانت رسمة سريعة"]];
function addBot(r) { const used = new Set(r.players.map(p => p.name)); const nm = BOTNAMES.filter(n => !used.has(n + ' 🤖'))[Math.floor(Math.random() * BOTNAMES.length) % BOTNAMES.length]; const name = (nm || 'Bot') + ' 🤖';
  const b = { id: rid(), token: rid(), name: used.has(name) ? name + Math.floor(Math.random() * 9) : name, av: Math.floor(Math.random() * 12), ws: null, conn: true, score: 0, bot: true }; r.players.push(b); return b; }
const later = (r, ms, fn) => setTimeout(() => { if (rooms.get(r.code) === r) try { fn(); } catch (e) { console.error(e); } }, ms);
function lobbyCheck(r) {
  if (!r.isPublic || r.phase !== 'lobby') return;
  const h = humans(r).length; if (!h) return;
  if (!r.lobbyEnds) { r.lobbyEnds = now() + LOBBY_MS; r.lobbyT = setTimeout(() => { if (rooms.get(r) === undefined && !rooms.has(r.code)) return; r.lobbyEnds = 0; if (r.phase !== 'lobby' || !humans(r).length) return; while (r.players.length < 4) addBot(r); startRound(r); }, LOBBY_MS); broadcast(r); }
}
function drawShape(r, p) {
  const type = Math.floor(Math.random() * 4), cx = 250 + Math.random() * 500, cy = 250 + Math.random() * 500, R = 70 + Math.random() * 150, pts = [];
  if (type === 0) for (let a = 0; a <= 6.4; a += 0.4) pts.push([cx + R * Math.cos(a), cy + R * Math.sin(a)]);
  else if (type === 1) { const a = Math.random() * 6.28; for (let t = -1; t <= 1.01; t += 0.2) pts.push([cx + t * R * Math.cos(a), cy + t * R * Math.sin(a)]); }
  else if (type === 2) for (let t = 0; t <= 8; t++) pts.push([cx - R + t * R / 4, cy + (t % 2 ? -R / 3 : R / 3)]);
  else for (let a = 0; a <= 12; a += 0.5) pts.push([cx + (a * R / 12) * Math.cos(a), cy + (a * R / 12) * Math.sin(a)]);
  const q = pts.map(z => [Math.max(10, Math.min(990, Math.round(z[0]))), Math.max(10, Math.min(990, Math.round(z[1])))]);
  const col = Math.floor(Math.random() * 10), sz = 4 + Math.floor(Math.random() * 8);
  r.strokes.push({ p: p.id, c: col, s: sz, pts: q, turn: r.turn });
  for (const x of r.players) { send(x.ws, { t: 's0', c: col, s: sz, x: q[0][0], y: q[0][1] }); send(x.ws, { t: 's1', pts: q.slice(1) }); }
}
function botsAct(r) {
  const ph = r.phase, bots = r.players.filter(p => p.bot && p.conn); if (!bots.length && ph !== 'result') return; const stamp = r.round + ph + (r.turn || 0);
  if (ph === 'wc') for (const b of bots) later(r, 2000 + Math.random() * 9000, () => { if (r.phase !== 'wc') return; const l = (BW[r.settings.wcl] || {})[r.wcLetter] || []; r.wcWords[b.id] = l.length && Math.random() < 0.8 ? l[Math.floor(Math.random() * l.length)] : ''; if (live(r).every(x => r.wcWords[x.id] !== undefined)) { clearTimeout(r.timer); scoreWC(r); } else broadcast(r); });
  if (ph === 'draw') { const d = byId(r, r.order[r.turn]); if (d && d.bot) later(r, 2000 + Math.random() * 7000, () => { if (r.phase === 'draw' && r.order[r.turn] === d.id) { drawShape(r, d); if (Math.random() < 0.5) later(r, 800, () => { if (r.phase === 'draw' && r.order[r.turn] === d.id) drawShape(r, d); }); } }); }
  if (ph === 'quiz') for (const b of bots) later(r, 2000 + Math.random() * 9000, () => { if (r.phase !== 'quiz') return; const pool = r.settings.wcl === 'ar' ? r.qzQ.ar : r.qzQ.en; r.qzAns[b.id] = Math.random() < 0.9 ? pool[Math.floor(Math.random() * pool.length)] : ''; if (live(r).every(x => r.qzAns[x.id] !== undefined)) { clearTimeout(r.timer); showQuiz(r); } else broadcast(r); });
  if (ph === 'copy') { const d = byId(r, r.copyBy); if (d && d.bot) later(r, 2500 + Math.random() * 5000, () => { if (r.phase === 'copy' && r.copyBy === d.id) { drawShape(r, d); later(r, 900, () => { if (r.phase === 'copy' && r.copyBy === d.id) drawShape(r, d); }); } }); }
  if (ph === 'discuss') { for (const b of bots) { const n = 1 + Math.floor(Math.random() * 3); for (let i = 0; i < n; i++) later(r, 5000 + Math.random() * 60000, () => { if (r.phase === 'discuss') { const l = BOT_SAY[Math.floor(Math.random() * BOT_SAY.length)]; for (const q of r.players) send(q.ws, { t: 'chat', from: b.id, text: l[Math.random() < 0.5 ? 0 : 1], kind: 'msg' }); } });
      later(r, 20000 + Math.random() * 40000, () => { if (r.phase === 'discuss') { b.ready = true; if (live(r).every(x => x.ready)) startVote(r); else broadcast(r); } }); } }
  if (ph === 'vote' || ph === 'runoff') for (const b of bots) later(r, 2000 + Math.random() * 7000, () => { if (r.phase !== ph) return; const c = (ph === 'runoff' ? r.tied.map(id => byId(r, id)) : live(r)).filter(x => x && x.id !== b.id); if (!c.length) return; r.votes[b.id] = c[Math.floor(Math.random() * c.length)].id; if (live(r).every(x => r.votes[x.id] !== undefined)) tally(r, ph === 'runoff'); else broadcast(r); });
  if (ph === 'defense') { const a = byId(r, r.accused); if (a && a.bot) later(r, 3000, () => { if (r.phase === 'defense') { const l = BOT_DEF[Math.floor(Math.random() * BOT_DEF.length)]; r.defense = l[Math.random() < 0.5 ? 0 : 1]; broadcast(r); later(r, 4000, () => { if (r.phase === 'defense') { clearTimeout(r.timer); afterDefense(r); } }); } }); }
  if (ph === 'guess') { const i = byId(r, r.imposter); if (i && i.bot) later(r, 5000 + Math.random() * 8000, () => { if (r.phase === 'guess') { const pool = W.filter(w => w[0] === r.subj[0]); const g = Math.random() < 0.25 ? r.subj[2] : pool[Math.floor(Math.random() * pool.length)][2]; clearTimeout(r.timer); finish(r, null, g); } }); }
  if (ph === 'result' && r.isPublic && humans(r).length) later(r, 20000, () => { if (r.phase === 'result' && humans(r).length) { r.players = r.players.filter(x => x.conn); while (r.players.length < 4) addBot(r); startRound(r); } });
}
setInterval(() => { const open = [...rooms.values()].filter(x => x.isPublic && x.phase === 'lobby' && x.players.length < 6); if (!open.length) makeRoom(true); }, 5000);
function listPublic() { return [...rooms.values()].filter(x => (x.isPublic || x.isListed) && x.phase === 'lobby' && x.players.length < 6 && humans(x).length).map(x => ({ code: x.code, n: x.players.length, max: x.maxP || 6, ds: x.settings.drawSecs, host: (byId(x, x.hostId) || {}).name })); }
server.listen(PORT, () => console.log('WDT server on', PORT));
