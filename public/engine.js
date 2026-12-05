// Isomorphic game engine: runs in Node (server.js) and the browser (offline mode).
(function (root, factory) { const E = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = E; else root.Engine = E; })(typeof self !== 'undefined' ? self : this, function () {
return function createEngine(H) {
const rooms = new Map();
const rid = H.rid;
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
  fooled: [["The Imposter fooled you all.","المحتال خدعكم جميعا."]],
  elim: [["Not the Imposter — they are out. Keep drawing!","ليس المحتال — خرج من اللعبة. أكملوا الرسم!"]]
};
function host(k) { const h = pick(HOST[k]); return { en: h[0], ar: h[1] }; }
function newCode() { let c; do { c = String(Math.floor(1000 + Math.random() * 9000)); } while (rooms.has(c)); return c; }

function makeRoom(isPublic) {
  const r = { code: newCode(), hostId: null, players: [], phase: 'lobby', ends: 0, timer: null, isPublic: !!isPublic,
    settings: { drawSecs: 20, discSecs: 180, rounds: 1, hint: true, cat: 'all', qz: false, cp: false }, customWords: null,
    strokes: [], order: [], turn: 0, votes: {}, tied: null, accused: null, imposter: null, subj: null, round: 0, result: null, host: null, used: new Set(), emptySince: 0 };
  rooms.set(r.code, r); return r;
}
// ---- Weekly tournament: active Sundays 22:00-23:00 Africa/Casablanca (TOURN_FORCE=1 forces active, for tests) ----
function tournCasablanca(t) { const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Casablanca', weekday: 'short', hour: '2-digit', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(t)); const g = ty => parts.find(p => p.type === ty).value; return { wd: g('weekday'), hr: +g('hour'), date: g('year') + '-' + g('month') + '-' + g('day') }; }
function tournActiveAt(t) { if (H.env.TOURN_FORCE === '1') return true; if (H.env.TOURN_FORCE === '0') return false; const c = tournCasablanca(t); return c.wd === 'Sun' && c.hr === 22; }
function tournWeek() { return tournCasablanca(now()).date; }
function tournNextStart() { if (H.env.TOURN_FORCE === '1') return now(); const t0 = now(); for (let h = 1; h <= 24 * 8; h++) { const t = Math.ceil((t0 + 1) / 3600e3) * 3600e3 + (h - 1) * 3600e3; if (tournActiveAt(t)) return t; } return 0; }
let tournWasActive = false;
setInterval(() => {
  const active = tournActiveAt(now());
  if (active) {
    if (![...rooms.values()].some(x => x.isTournament && x.phase === 'lobby' && x.players.length < (x.maxP || 6))) { const r = makeRoom(true); r.isTournament = true; }
  } else if (tournWasActive) {
    const top = H.tournFinalize(tournWeek());
    if (top && top.length) for (const r of rooms.values()) if (r.isTournament) for (const q of r.players) H.send(q, { t: 'chat', from: '', text: 'Tournament over! Winner: ' + top[0].u + ' (' + top[0].v + ' pts)' + (top[1] ? ' - 2nd ' + top[1].u : '') + (top[2] ? ' - 3rd ' + top[2].u : '') + '. Prizes: 150/75/40 coins.', kind: 'msg' });
  }
  tournWasActive = active;
}, 10000);

const byId = (r, id) => r.players.find(p => p.id === id);
const live = r => r.players.filter(p => p.conn && !p.out);
const humans = r => r.players.filter(p => p.conn && !p.bot);
// Pinned rooms (hosting the Instinct keeper account) are never reaped: the keeper reconnects on its own schedule and must always find its room.
const PIN_AK = (H.env && H.env.PIN_AK) || 'instinct';
const isPinned = r => r.players.some(p => p.ak === PIN_AK) || (r.specs || []).some(p => p.ak === PIN_AK);
const BOTNAMES = ['Sami','Layla','Yassin','Noor','Zaki','Hana','Omar','Rita'];
function setPhase(r, phase, secs) {
  clearTimeout(r.timer); r.phase = phase; r.ends = secs ? now() + secs * 1000 : 0;
  if (secs) r.timer = setTimeout(() => { try { onTimeout(r); } catch (e) { console.error('PHASE-ERR', r.code, r.phase, e.message); try { r.players.forEach(p => { try { H.send(p, { t: 'err', m: 'roomreset' }); p.conn = false; } catch (_) {} }); r.players = []; rooms.delete(r.code); } catch (_) {} } }, secs * 1000 + 50);
  broadcast(r); botsAct(r);
}
function view(r, p) {
  const isImp = !p.spec && r.imposter === p.id, inGame = r.phase !== 'lobby' && r.subj;
  const you = { id: p.id, token: undefined, out: !!p.out };
  if (p.spec) you.spec = true;
  else if (inGame) {
    you.role = isImp ? 'imposter' : 'insider';
    you.cat = { en: r.subj[0], ar: r.subj[1] };
    if (isImp) { if (r.settings.hint) you.hint = { en: r.subj[4], ar: r.subj[5] }; }
    else { you.subject = { en: r.subj[2], ar: r.subj[3] }; you.facts = { en: r.subj[6], ar: r.subj[7] }; }
  }
  const o = { t: 'state', now: now(), code: r.code, phase: r.phase, ends: r.ends, host: r.hostId, settings: r.settings, round: r.round,
    players: r.players.map(x => ({ id: x.id, name: x.name, av: x.av, score: x.score, conn: x.conn, adm: H.isAdm(x.ak) && !x.admOff, vt: H.tierK(x.ak), pic: x.ak && H.picv(x.ak) ? x.ak + '.' + H.picv(x.ak) : (x.sk ? 'sk.' + x.sk : ''), bot: !!x.bot, voice: !!x.voice, ready: !!x.ready, voted: r.votes[x.id] !== undefined, out: !!x.out })),
    specs: (r.specs || []).filter(x => x.conn).map(x => ({ id: x.id, name: x.name, av: x.av, adm: true })),
    you, turn: r.phase === 'draw' ? { i: r.turn, n: r.order.length, drawer: r.order[r.turn] } : undefined,
    hostLine: r.host, tied: r.tied, accused: r.accused, lobbyEnds: r.lobbyEnds || 0, pub: r.isPublic, tn: !!r.isTournament, maxP: r.maxP || 6 };
  if (r.phase === 'wc' || r.phase === 'wcr') { o.wc = { letter: r.wcLetter, sent: r.wcWords && r.wcWords[p.id] !== undefined }; if (r.phase === 'wcr') o.wcRes = r.wcRes; }
  if (r.phase === 'quiz' || r.phase === 'quizr') { o.quiz = { q: { en: r.qzQ.q[0], ar: r.qzQ.q[1] }, sent: r.qzAns && r.qzAns[p.id] !== undefined }; if (r.phase === 'quizr') o.quizRes = r.qzRes; }
  if (r.phase === 'math' || r.phase === 'mathr') { o.math = { q: r.mathQ.q, sent: r.mathAns && r.mathAns[p.id] !== undefined }; if (r.phase === 'mathr') o.mathRes = r.mathRes; }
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
function broadcast(r) { for (const p of r.players) H.send(p, view(r, p)); for (const sp of (r.specs || [])) if (sp.conn) H.send(sp, view(r, sp)); }
function startRound(r, keepSubj) {
  if (!keepSubj) {
  const isCustom = r.customWords && r.customWords.length >= 3;
  let cands = H.W.filter(w => !r.used.has(w[2]) && (r.settings.cat === 'all' || w[0] === r.settings.cat));
  if (isCustom) { const cw = r.customWords.filter(w => !r.used.has('c:' + w)); const wp = cw.length ? cw : r.customWords; if (!cw.length) r.customWords.forEach(w => r.used.delete('c:' + w)); const w = pick(wp); cands = [['Custom', 'مخصص', w, w, '', '', CF[0], CF[1]]]; }
  const pool = cands.length ? cands : H.W; if (!cands.length) r.used.clear();
  r.subj = pick(pool); r.used.add(isCustom ? 'c:' + r.subj[2] : r.subj[2]);
  r.imposter = pick(live(r)).id; }
  const ps = live(r); r.round++; r.fi = Math.floor(Math.random()*3); r.fact = { en: r.subj[6][r.fi], ar: r.subj[7][r.fi] }; r.strokes = []; r.votes = {}; r.tied = null; r.accused = null; r.result = null; r.defense = null; r.votesFinal = null;
  r.players.forEach(p => { p.ready = false; p.s0 = p.score; p.miniW = 0; }); r.roundStart = now();
  const order = shuffle(ps.map(p => p.id)); r.order = []; for (let i = 0; i < r.settings.rounds; i++) r.order.push(...order);
  r.turn = 0; r.host = host('reveal');
  r.players.forEach(p => H.send(p, { t: 'clear' }));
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
const T = { math: +(H.env.T_MATH||0) || 15, mathr: +(H.env.T_MATHR||0) || 6, reveal: +(H.env.T_REVEAL||0) || 7, quiz: +(H.env.T_QUIZ||0) || 25, quizr: +(H.env.T_QUIZR||0) || 8, copy: +(H.env.T_COPY||0) || 30, vote: +(H.env.T_VOTE||0) || 40, runoff: +(H.env.T_RUNOFF||0) || 15, defense: +(H.env.T_DEFENSE||0) || 20, guess: +(H.env.T_GUESS||0) || 20, wc: +(H.env.T_WC||0) || 20, wcr: +(H.env.T_WCR||0) || 7 };
const MIN_DRAW = +(H.env.T_MINDRAW||0) || 10;
const MIN_DISC = +(H.env.T_MINDISC||0) || 30;
const LOBBY_MS = +(H.env.T_LOBBY||0) || 15000;
function startQuiz(r) { r.qzQ = pick(QZ); r.qzAns = {}; r.qzRes = null; r.host = host('quiz'); setPhase(r, 'quiz', T.quiz); }
function showQuiz(r) { r.qzRes = live(r).map(p => ({ id: p.id, ans: (r.qzAns[p.id] || '').slice(0, 30) })); setPhase(r, 'quizr', T.quizr); }
function startCopy(r) { r.copyBy = pick(live(r)).id; r.origStrokes = r.strokes; r.strokes = []; r.host = host('copy'); for (const p of r.players) H.send(p, { t: 'clear' }); setPhase(r, 'copy', T.copy); }
function endCopy(r) { r.strokes = r.origStrokes || r.strokes; r.origStrokes = null; for (const p of r.players) H.send(p, { t: 'strokes', s: r.strokes }); r.host = host('discuss'); setPhase(r, 'discuss', r.settings.discSecs); }
function startMath(r) { const op = pick(['+', '-', 'x']); let a, b, ans; if (op === 'x') { a = 3 + Math.floor(Math.random() * 7); b = 3 + Math.floor(Math.random() * 7); ans = a * b; } else if (op === '-') { a = 12 + Math.floor(Math.random() * 30); b = 2 + Math.floor(Math.random() * (a - 3)); ans = a - b; } else { a = 7 + Math.floor(Math.random() * 40); b = 5 + Math.floor(Math.random() * 40); ans = a + b; } r.mathQ = { q: a + ' ' + op + ' ' + b, a: String(ans) }; r.mathAns = {}; r.mathWin = null; r.mathRes = null; setPhase(r, 'math', T.math); }
function showMath(r) { r.mathRes = { win: r.mathWin, a: r.mathQ.a }; setPhase(r, 'mathr', T.mathr); }
function startWC(r) { r.settings.wcl = r.settings.wcl || 'en'; const set = r.settings.wcl === 'ar' ? WC_AR : WC_EN; r.wcLetter = pick(set); r.wcWords = {}; r.wcRes = null; setPhase(r, 'wc', T.wc); }
function scoreWC(r) {
  const L = normW(r.wcLetter), cnt = {}, items = [];
  for (const p of live(r)) { const w = normW(r.wcWords[p.id]); const ok = w.length >= 2 && w[0] === L && /^[\p{L}]+$/u.test(w); items.push({ id: p.id, word: (r.wcWords[p.id] || '').slice(0, 20), w, ok }); if (ok) cnt[w] = (cnt[w] || 0) + 1; }
  for (const it of items) { it.pts = !it.ok ? 0 : cnt[it.w] === 1 ? 3 : 1; const p = byId(r, it.id); if (p) { p.score += it.pts; if (it.pts === 3) p.miniW = (p.miniW || 0) + 1; } delete it.w; delete it.ok; }
  r.wcRes = items; setPhase(r, 'wcr', T.wcr);
}
function onTimeout(r) {
  switch (r.phase) {
    case 'reveal': if (r.settings.wc) startWC(r); else if (r.settings.math) startMath(r); else if (r.settings.qz) startQuiz(r); else { r.host = host('draw'); startTurn(r); } break;
    case 'math': showMath(r); break;
    case 'mathr': if (r.settings.qz) startQuiz(r); else { r.host = host('draw'); startTurn(r); } break;
    case 'wc': scoreWC(r); break;
    case 'wcr': if (r.settings.math) startMath(r); else if (r.settings.qz) startQuiz(r); else { r.host = host('draw'); startTurn(r); } break;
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
  r.accused = null; if (r.round >= 3) return finish(r, 'tie'); return startRound(r, true);
}
function startDefense(r) { r.defense = null; setPhase(r, 'defense', T.defense); }
function afterDefense(r) {
  if (r.accused === r.imposter) { r.host = host('caught'); setPhase(r, 'guess', T.guess); }
  else { const a = byId(r, r.accused); if (a) a.out = true; if (r.round >= 3) return finish(r, 'survived'); r.host = host('elim'); startRound(r, true); }
}
function finish(r, why, guess) {
  const caught = r.accused === r.imposter; let impWin = !caught, stolen = false;
  if (caught && guess && norm(guess) && (norm(guess) === norm(r.subj[2]) || norm(guess) === norm(r.subj[3]))) { impWin = true; stolen = true; }
  for (const p of r.players) { if (p.id === r.imposter) { if (impWin) p.score += 3; } else if (!impWin) p.score += 2; }
  r.roundEnd = now();
  for (const p of live(r)) { if (!p.ak || p.bot) continue; const acct = H.acct(p.ak); if (!acct) continue;
    const won = (p.id === r.imposter) ? impWin : !impWin;
    const roundSecs = Math.max(0, Math.round((r.roundEnd - (r.roundStart || r.roundEnd)) / 1000));
    const humans = r.players.filter(q => !q.bot).length;
    let cf = 1; if (humans <= 1) cf = 0.25; if (roundSecs < 30) cf = 0;
    const ms = H.award(p.ak, { g: 1, w: won ? 1 : 0, wi: (won && p.id === r.imposter) ? 1 : 0, wn: (won && p.id !== r.imposter) ? 1 : 0, pts: Math.max(0, p.score - (p.s0 || 0)), secs: roundSecs, coins: Math.round((3 + (won ? 10 : 0) + (p.miniW || 0)) * H.mult(acct) * cf) });
    if (r.isTournament && tournActiveAt(now())) H.tournAdd(p.ak, Math.max(0, p.score - (p.s0 || 0)) + (won ? 2 : 0), tournWeek());
    if (ms) { for (const q of r.players) H.send(q, { t: 'chat', from: p.id, text: '🎁 ' + p.name + ' is the FIRST to collect 10,000 coins and wins the developer gift!', kind: 'msg' }); H.send(p, { t: 'giftcode', code: ms }); }
    H.send(p, { t: 'profile', profile: { ...H.pub(acct), admin: H.isAdm(p.ak), adminpw: H.adminpw() } }); }
  // Eliminated (voted-out) but still-connected players also earn tournament points for what they scored, without the survival bonus.
  if (r.isTournament && tournActiveAt(now())) for (const p of r.players) { if (p.bot || !p.ak || !p.conn || !p.out) continue; H.tournAdd(p.ak, Math.max(0, p.score - (p.s0 || 0)), tournWeek()); }
  r.host = host(impWin ? 'fooled' : 'caught');
  r.result = { caught, impWin, stolen, why: why || null, guess: guess || null };
  setPhase(r, 'result', 0);
}
function removePlayer(r, p) {
  r.players = r.players.filter(x => x !== p);
  if (!r.players.length) { clearTimeout(r.timer); rooms.delete(r.code); return; }
  if (!humans(r).length && !isPinned(r)) { clearTimeout(r.timer); clearTimeout(r.lobbyT); rooms.delete(r.code); return; }
  if (r.hostId === p.id) r.hostId = humans(r)[0].id;
  broadcast(r); lobbyCheck(r);
}
const isAdm = u => !!u && H.adminUsers && H.adminUsers().toLowerCase().split(',').map(x => x.trim()).filter(Boolean).includes(H.key(u));
function join(ws, r, name, av) {
  if (H.ready && !H.ready()) return H.sendws(ws, { t: 'autherr', m: 'busy' });
  const bj = H.banInfo ? H.banInfo(name) : null; if (bj) return H.sendws(ws, { t: 'err', m: 'banned', until: bj.until, reason: bj.reason });
  const admSpec = ws.acct && isAdm(ws.acct.user) && !ws.admOff && (r.phase !== 'lobby' || (r.players.length >= (r.maxP || 6) && !r.players.some(x => x.bot)));
  if (admSpec) {
    r.specs = r.specs || [];
    const nm2 = H.clean(name); if (!nm2 || !nm2.trim()) return H.sendws(ws, { t: 'err', m: 'name' });
    const sp = { id: rid(), token: rid() + rid(), name: nm2.trim().slice(0, 14), av: (av | 0) % 12, ws, conn: true, score: 0, sk: ws.sk | 0, ak: ws.acct ? H.key(ws.acct.user) : '', admOff: !!ws.admOff, spec: true };
    r.specs.push(sp); ws.ctx = { r, p: sp };
    H.sendws(ws, { t: 'joined', token: sp.token, id: sp.id, code: r.code }); H.sendws(ws, view(r, sp)); H.sendws(ws, { t: 'strokes', s: r.strokes }); broadcast(r);
    return;
  }
  if (r.phase !== 'lobby') return H.sendws(ws, { t: 'err', m: 'started' });
  if (r.players.length >= (r.maxP || 6)) { const b = r.players.find(x => x.bot); if (b) r.players = r.players.filter(x => x !== b); else return H.sendws(ws, { t: 'err', m: 'full' }); }
  const nm = H.clean(name); if (!nm || !nm.trim()) return H.sendws(ws, { t: 'err', m: 'name' });
  const p = { id: rid(), token: rid() + rid(), name: nm.trim().slice(0, 14), av: (av | 0) % 12, ws, conn: true, score: 0, sk: ws.sk | 0, ak: ws.acct ? H.key(ws.acct.user) : '', admOff: !!ws.admOff };
  r.players.push(p); if (!r.hostId) r.hostId = p.id;
  if (p.ak && H.noteCo) { r.players.forEach(o => { if (o !== p && o.ak) H.noteCo(p.ak, o.ak, r.code); }); }
  ws.ctx = { r, p }; H.sendws(ws, { t: 'joined', token: p.token, id: p.id, code: r.code }); broadcast(r); lobbyCheck(r);
}
function handle(ws, m) {
  if (m.t === 'ping') return H.sendws(ws, { t: 'pong' });
  if (m.t === 'admin') { const adm = H.isAdm(ws.acct && ws.acct.user); const pw = H.env.ADMIN_PASS || ''; const need = pw.length >= 6; const good = !need || (() => { try { const a = H.sha256(String(m.code || '')), b = H.sha256(pw); return H.safeEq(a, b); } catch { return false; } })();
    ws.admN = (ws.admN || []).filter(x => now() - x < 60000); if (ws.admN.length >= 6) return H.sendws(ws, { t: 'adminres', ok: false, m: 'slow' }); ws.admN.push(now());
    if (!adm || !good) { console.log('ADMIN denied', ws.acct && H.key(ws.acct.user)); return H.sendws(ws, { t: 'adminres', ok: false, m: 'denied' }); }
    const u = String(m.user || '').slice(0, 20); const o = {}; if (m.vip !== undefined) o.vip = !!m.vip; o.coins = m.coins | 0; o.cards = m.cards | 0; const res = H.grant(u, o); console.log('ADMIN', H.key(ws.acct.user), 'to', H.key(u), JSON.stringify(o), !!res); return H.sendws(ws, { t: 'adminres', ok: !!res, user: u, res }); }
  if (m.t === 'usercheck' || m.t === 'admgift') { const adm = H.isAdm(ws.acct && ws.acct.user); const pw = H.env.ADMIN_PASS || ''; const need = pw.length >= 6; const good = !need || (() => { try { const a = H.sha256(String(m.code || '')), b = H.sha256(pw); return H.safeEq(a, b); } catch { return false; } })();
    ws.admN = (ws.admN || []).filter(x => now() - x < 60000); if (ws.admN.length >= 6) return H.sendws(ws, { t: m.t === 'usercheck' ? 'usercheckres' : 'giftres', ok: false, m: 'slow' }); ws.admN.push(now());
    const rt = m.t === 'usercheck' ? 'usercheckres' : 'giftres';
    if (!adm || !good) { console.log('GIFT denied', ws.acct && H.key(ws.acct.user)); return H.sendws(ws, { t: rt, ok: false, m: 'denied' }); }
    const u = String(m.user || '').slice(0, 20).trim();
    if (!H.exists(u)) return H.sendws(ws, { t: rt, ok: false, m: 'nouser', user: u });
    if (m.t === 'usercheck') return H.sendws(ws, { t: 'usercheckres', ok: true, user: u });
    const it = m.items || {}; const o = {};
    if (it.vipDays) o.vipDays = Math.max(1, Math.min(365, it.vipDays | 0)); else if (it.vip) o.vip = true;
    o.coins = Math.max(0, Math.min(100000, it.coins | 0)); o.cards = Math.max(0, Math.min(1000, it.cards | 0));
    const pk = {}; for (const k of ['escape', 'skip', 'block']) { const q = Math.max(0, Math.min(99, (it[k] || 0) | 0)); if (q) pk[k] = q; }
    if (Object.keys(pk).length) o.perks = pk;
    if (it.tier) o.vipTier = Math.max(1, Math.min(3, it.tier | 0));
    if (!o.vip && !o.vipDays && !o.coins && !o.cards && !o.perks) return H.sendws(ws, { t: 'giftres', ok: false, m: 'empty', user: u });
    const res = H.grant(u, o); console.log('GIFT', H.key(ws.acct.user), 'to', H.key(u), JSON.stringify(o), !!res); if (res && H.clientsOf) { try { const ra = H.byOrderUser(u); if (ra) for (const c of H.clientsOf(H.key(u))) H.sendws(c, { t: 'profile', profile: { ...H.pub(ra), admin: H.isAdm(u), adminpw: H.adminpw() } }); } catch (e) {} } return H.sendws(ws, { t: 'giftres', ok: !!res, user: u, res }); }
  if (m.t === 'redeem') { if (!ws.acct) return H.sendws(ws, { t: 'redeemres', ok: false, m: 'needlogin' }); const rk = H.key(ws.acct.user) + '|' + (ws.ip || ''); ws.admN = (ws.admN || []).filter(x => now() - x < 60000); if (ws.admN.length >= 6) return H.sendws(ws, { t: 'redeemres', ok: false, m: 'slow' }); ws.admN.push(now()); ws.admN.push(now()); const rr = H.redeem(ws.acct.user, m.code); if (rr.err) return H.sendws(ws, { t: 'redeemres', ok: false, m: rr.err }); H.sendws(ws, { t: 'redeemres', ok: true, r: rr.r }); H.sendws(ws, { t: 'profile', profile: { ...H.pub(ws.acct), admin: H.isAdm(ws.acct.user), adminpw: H.adminpw() } }); return; }
  if (m.t === 'mkcode') { const adm = H.isAdm(ws.acct && ws.acct.user); const pw = H.env.ADMIN_PASS || ''; const need = pw.length >= 6; const good = !need || (() => { try { const a = H.sha256(String(m.code || '')), b = H.sha256(pw); return H.safeEq(a, b); } catch { return false; } })(); if (!adm || !good) return H.sendws(ws, { t: 'mkcoderes', ok: false, m: 'denied' }); const c = H.mkCode({ coins: m.coins | 0, cards: m.cards | 0, vipDays: m.vipDays | 0, tier: m.tier | 0, skin: m.skin | 0 }); if (!c) return H.sendws(ws, { t: 'mkcoderes', ok: false, m: 'empty' }); console.log('MKCODE', H.key(ws.acct.user), c, JSON.stringify({ coins: m.coins | 0, cards: m.cards | 0, vipDays: m.vipDays | 0, skin: m.skin | 0 })); return H.sendws(ws, { t: 'mkcoderes', ok: true, code: c }); }
  if (m.t === 'adminban') { const adm = H.isAdm(ws.acct && ws.acct.user); const pw = H.env.ADMIN_PASS || ''; const need = pw.length >= 6; const good = !need || (() => { try { const a = H.sha256(String(m.code || '')), b = H.sha256(pw); return H.safeEq(a, b); } catch { return false; } })(); if (!adm || !good) return H.sendws(ws, { t: 'banres', ok: false, m: 'denied' });
    const u = String(m.user || '').slice(0, 20); const days = Math.max(0, Math.min(3650, m.days | 0)); const until = days > 0 ? Date.now() + days * 864e5 : 0;
    const rr = H.ban(ws.acct.user, u, until, m.reason); if (rr.err === 'selfban') return H.sendws(ws, { t: 'banres', ok: false, m: 'selfban' }); if (rr.err) return H.sendws(ws, { t: 'banres', ok: false, m: rr.err });
    console.log('BAN', H.key(ws.acct.user), 'banned', H.key(u), 'until', until, 'reason', m.reason); return H.sendws(ws, { t: 'banres', ok: true, user: u, until }); }
  if (m.t === 'adminunban') { const adm = H.isAdm(ws.acct && ws.acct.user); const pw = H.env.ADMIN_PASS || ''; const need = pw.length >= 6; const good = !need || (() => { try { const a = H.sha256(String(m.code || '')), b = H.sha256(pw); return H.safeEq(a, b); } catch { return false; } })(); if (!adm || !good) return H.sendws(ws, { t: 'banres', ok: false, m: 'denied' });
    const u = String(m.user || '').slice(0, 20); const rr = H.unban(ws.acct.user, u); if (rr.err) return H.sendws(ws, { t: 'banres', ok: false, m: rr.err }); console.log('UNBAN', H.key(ws.acct.user), 'unbanned', H.key(u)); return H.sendws(ws, { t: 'banres', ok: true, user: u }); }
  if (m.t === 'adminbanlist') { const adm = H.isAdm(ws.acct && ws.acct.user); if (!adm) return H.sendws(ws, { t: 'banlistres', ok: false, m: 'denied' }); return H.sendws(ws, { t: 'banlistres', ok: true, list: H.banList() }); }
  if (m.t === 'report') { if (!ws.acct) return H.sendws(ws, { t: 'reportres', ok: false, m: 'needlogin' }); const u = String(m.user || '').slice(0, 20); if (!H.exists(u)) { const sug = H.suggestUser(u); return H.sendws(ws, { t: 'reportres', ok: false, m: 'nouser', suggest: sug }); }
    const rr = H.addReport(ws.acct.user, u, m.reason); if (rr.err) return H.sendws(ws, { t: 'reportres', ok: false, m: rr.err }); return H.sendws(ws, { t: 'reportres', ok: true }); }
  if (m.t === 'adminreports') { const adm = H.isAdm(ws.acct && ws.acct.user); if (!adm) return H.sendws(ws, { t: 'reportsres', ok: false, m: 'denied' }); return H.sendws(ws, { t: 'reportsres', ok: true, list: H.reportList() }); }
  if (m.t === 'adminresolve') { const adm = H.isAdm(ws.acct && ws.acct.user); const pw = H.env.ADMIN_PASS || ''; const need = pw.length >= 6; const good = !need || (() => { try { const a = H.sha256(String(m.code || '')), b = H.sha256(pw); return H.safeEq(a, b); } catch { return false; } })(); if (!adm || !good) return H.sendws(ws, { t: 'resolveres', ok: false, m: 'denied' }); const rr = H.resolveReport(String(m.id || ''), m.status); if (rr.err) return H.sendws(ws, { t: 'resolveres', ok: false, m: rr.err }); return H.sendws(ws, { t: 'resolveres', ok: true }); }
  if (m.t === 'rename') {
    if (!ws.acct) return H.sendws(ws, { t: 'renameres', ok: false, m: 'needlogin' });
    const rr = H.rename(ws.acct.user, String(m.name || '').slice(0, 20));
    if (rr.ok) { console.log('RENAME', H.key(ws.acct.user), '->', rr.user); ws.acct = H.acct(H.key(rr.user)); }
    H.sendws(ws, { t: 'renameres', ok: !!rr.ok, m: rr.err || '', user: rr.user, need: rr.need, have: rr.have });
    if (rr.ok) H.sendws(ws, { t: 'profile', profile: { ...H.pub(ws.acct), admin: H.isAdm(ws.acct.user), adminpw: H.adminpw() } });
    return;
  }
  if (m.t === 'setloc') { if (!ws.acct) return H.sendws(ws, { t: 'autherr', m: 'needlogin' }); H.setLoc(ws.acct.user, m.country, m.city); return H.sendws(ws, { t: 'profile', profile: { ...H.pub(ws.acct), admin: H.isAdm(ws.acct.user), adminpw: H.adminpw() } }); }
  if (m.t === 'admoff') { if (!ws.acct || !H.isAdm(ws.acct.user)) return; H.setAdmOff(ws.acct.user, !!m.off); ws.acct.admOff = !!m.off; ws.admOff = !!m.off; return; }
  if (m.t === 'setpic') { if (!ws.acct) return; const free = H.isAdm(ws.acct.user) && !ws.acct.admOff; const v = H.setPic(ws.acct.user, m.data, free); if (v === 'poor') return H.sendws(ws, { t: 'autherr', m: 'poork' }); if (!v) return H.sendws(ws, { t: 'autherr', m: 'badpic' }); H.sendws(ws, { t: 'picok', pv: v }); H.sendws(ws, { t: 'profile', profile: { ...H.pub(ws.acct), admin: H.isAdm(ws.acct.user), adminpw: H.adminpw() } }); if (ws.ctx) broadcast(ws.ctx.r); return; }
  if (m.t === 'buy') { if (!ws.acct) return H.sendws(ws, { t: 'buyres', ok: false, m: 'needlogin' }); const free = H.isAdm(ws.acct.user) && !ws.acct.admOff; const br = H.buy(ws.acct.user, String(m.item || ''), free); H.sendws(ws, { t: 'buyres', ...br }); if (br.ok) H.sendws(ws, { t: 'profile', profile: { ...H.pub(ws.acct), admin: H.isAdm(ws.acct.user), adminpw: H.adminpw() } }); return; }
  if (m.t === 'order') {
    if (!ws.acct) return H.sendws(ws, { t: 'orderres', ok: false, m: 'needlogin' });
    const free = false; // redemptions ALWAYS charge coins (real-world manual fulfilment); admins included
    const r = H.order(ws.acct.user, String(m.game || ''), String(m.item || ''), String(m.gid || ''), free);
    if (r.ok) { try { H.notifyOrder(r.order); } catch (e) { console.error('notify', e && e.message); } console.log('ORDER', r.order.id, r.order.user, r.order.game, r.order.amt); }
    H.sendws(ws, { t: 'orderres', ok: !!r.ok, m: r.err || '', id: r.ok ? r.order.id : undefined, need: r.need, have: r.have });
    if (r.ok) H.sendws(ws, { t: 'profile', profile: { ...H.pub(ws.acct), admin: H.isAdm(ws.acct.user), adminpw: H.adminpw() } });
    return;
  }
  if (m.t === 'myorders') { if (!ws.acct) return; return H.sendws(ws, { t: 'myordersres', list: H.myOrders(ws.acct.user).map(o => ({ id: o.id, game: o.game, amt: o.amt, cur: o.cur, coins: o.coins, status: o.status, at: o.at, gid: o.gid })) }); }
  if (m.t === 'admorders' || m.t === 'admorder') {
    const adm = H.isAdm(ws.acct && ws.acct.user); const pw = H.env.ADMIN_PASS || ''; const good = pw.length < 6 || (() => { try { return H.safeEq(H.sha256(String(m.code || '')), H.sha256(pw)); } catch { return false; } })();
    if (!adm || !good) return H.sendws(ws, { t: 'admordersres', ok: false, m: 'denied' });
    if (m.t === 'admorder') { const r = H.setOrder(String(m.id || ''), String(m.st || '')); if (r.ok) console.log('ORDER-' + r.order.status.toUpperCase(), r.order.id, r.order.user); const pr = H.byOrderUser(r.order && r.order.user); if (r.ok && pr) for (const c of H.clientsOf(r.order.user)) H.sendws(c, { t: 'profile', profile: { ...H.pub(pr), admin: H.isAdm(r.order.user), adminpw: H.adminpw() } }); if (!r.ok) return H.sendws(ws, { t: 'admordersres', ok: false, m: r.err }); }
    return H.sendws(ws, { t: 'admordersres', ok: true, list: H.allOrders() });
  }
  if (m.t === 'signup' && H.ready) return H.sendws(ws, { t: 'autherr', m: 'nosignup' });
  if (m.t === 'signup' || m.t === 'login' || m.t === 'resume') {
    const now0 = Date.now(); ws.authN = (ws.authN || []).filter(x => now0 - x < 60000); if (m.t !== 'resume' && ws.authN.length >= 8) return H.sendws(ws, { t: 'autherr', m: 'slow' });
    const binf = H.banInfo ? H.banInfo(m.user) : null; if (binf) return H.sendws(ws, { t: 'autherr', m: 'banned', until: binf.until, reason: binf.reason });
    let o; if (m.t === 'resume') { const a = H.byToken(m.user, m.tok); o = a ? { acct: a, tok: m.tok } : { err: 'badlogin' }; } else o = m.t === 'signup' ? H.signup(m) : H.login(m);
    if (o.err) { if (m.t !== 'resume') ws.authN.push(now0); console.log('AUTH-FAIL', m.t, String(m.user || '').slice(0, 20), o.err); return H.sendws(ws, { t: 'autherr', m: o.err }); }
    console.log('AUTH-OK', m.t, H.key(o.acct.user));
    ws.authN = []; ws.acct = o.acct; return H.sendws(ws, { t: 'authok', tok: o.tok, profile: { ...H.pub(o.acct), admin: H.isAdm(o.acct.user), adminpw: H.adminpw() } });
  }
  if (['create', 'quick', 'join'].includes(m.t)) { if (!ws.acct) return H.sendws(ws, { t: 'autherr', m: 'needlogin' }); m.name = ws.acct.user; ws.sk = Math.max(0, Math.min(26, m.sk | 0)); if (ws.sk > 20 && !(ws.acct && (H.vipd(ws.acct) > 0 || (ws.acct.skins || []).includes(ws.sk)))) ws.sk = 0; ws.admOff = !!m.admOff; }
  if (m.t === 'create') { const r = makeRoom(false); r.isListed = !!m.listed; const minMax = (ws.acct && H.isAdm(ws.acct.user)) ? 2 : 4; r.maxP = Math.max(minMax, Math.min(6, +m.maxP || 6)); if (m.drawSecs) r.settings.drawSecs = Math.max(MIN_DRAW, Math.min(40, +m.drawSecs)); if (m.discSecs) r.settings.discSecs = Math.max(MIN_DISC, Math.min(300, +m.discSecs)); return join(ws, r, m.name, m.av); }
  if (m.t === 'quick') { let r = [...rooms.values()].find(x => x.isPublic && x.phase === 'lobby' && x.players.length < 6) || makeRoom(true); return join(ws, r, m.name, m.av); }
  if (m.t === 'tourn') { const active = tournActiveAt(now()); return H.sendws(ws, { t: 'tournres', active, week: tournWeek(), nextAt: active ? 0 : tournNextStart(), endsAt: active ? Math.ceil(now() / 3600e3) * 3600e3 : 0, board: H.tournBoard(tournWeek()), champ: H.tournChamp() }); }
  if (m.t === 'tournjoin') { if (!tournActiveAt(now())) return H.sendws(ws, { t: 'err', m: 'notactive' }); let r = [...rooms.values()].find(x => x.isTournament && x.phase === 'lobby' && x.players.length < (x.maxP || 6)); if (!r) { r = makeRoom(true); r.isTournament = true; } return join(ws, r, m.name, m.av); }
  if (m.t === 'searchroom') { const q = String(m.q || '').trim().slice(0, 20); if (!q) return H.sendws(ws, { t: 'searchres', list: [] });
    const ql = q.toLowerCase(); const out = [];
    for (const r of rooms.values()) { if (out.length >= 12) break;
      const exact = r.code === q;
      if (!exact && !r.isPublic && !r.isListed) continue;
      const host = r.players.find(x => x.id === r.hostId);
      const names = r.players.map(x => (x.name || '').toLowerCase());
      if (!exact && !(r.code.toLowerCase().includes(ql)) && !names.some(n => n.includes(ql))) continue;
      out.push({ code: r.code, host: host ? host.name : '', n: r.players.length, max: r.maxP || 6, started: r.phase !== 'lobby', pub: !!(r.isPublic || r.isListed) }); }
    return H.sendws(ws, { t: 'searchres', list: out }); }
  if (m.t === 'join') { const r = rooms.get(String(m.code)); if (!r) return H.sendws(ws, { t: 'err', m: 'noroom' }); return join(ws, r, m.name, m.av); }
  if (m.t === 'bots') { const c = ws.ctx; if (!c) return; const { r, p } = c; if (r.hostId !== p.id || r.phase !== 'lobby') return; const minN = (ws.acct && H.isAdm(ws.acct.user) && !p.admOff) ? 2 : 4; const n = Math.max(minN, Math.min(r.maxP || 6, m.n | 0 || 4)); while (r.players.length < n) addBot(r); broadcast(r); return; }
  if (m.t === 'rejoin') {
    for (const r of rooms.values()) { let p = r.players.find(x => x.token === m.token) || (r.specs || []).find(x => x.token === m.token); if (p) { if (p.ws && p.ws !== ws) try { p.ws.ctx = null; p.ws.close(); } catch {} p.ws = ws; p.conn = true; ws.ctx = { r, p };
      H.sendws(ws, { t: 'joined', token: p.token, id: p.id, code: r.code }); H.sendws(ws, view(r, p)); H.sendws(ws, { t: 'strokes', s: r.strokes }); return; } }
    return H.sendws(ws, { t: 'err', m: 'norejoin' });
  }
  const c = ws.ctx; if (!c) return; const { r, p } = c;
  if (p.spec && !['chat', 'leave', 'rejoin'].includes(m.t)) return;
  switch (m.t) {
    case 'settings': if (r.hostId !== p.id || r.phase !== 'lobby') return; const s = m.s || {};
      r.settings.drawSecs = Math.min(40, Math.max(MIN_DRAW, s.drawSecs | 0 || 20)); r.settings.discSecs = Math.min(300, Math.max(MIN_DISC, s.discSecs | 0 || 180));
      r.settings.rounds = Math.min(3, Math.max(1, s.rounds | 0 || 1)); r.settings.hint = !!s.hint; r.settings.wc = !!s.wc; r.settings.wcl = s.wcl === 'ar' ? 'ar' : 'en';
      r.settings.cat = ['all', ...new Set(H.W.map(w => w[0]))].includes(s.cat) ? s.cat : 'all';
      r.settings.qz = !!s.qz; r.settings.cp = !!s.cp; r.settings.math = !!s.math;
      if (s.custom !== undefined) { const list = [...new Set(String(s.custom || '').split(/[\n,،;]/).map(w => H.clean(w).trim().slice(0, 24)).filter(w => w.length >= 2))].slice(0, 24); r.customWords = list.length >= 3 ? list : null; }
      return broadcast(r);
    case 'start': if (r.hostId !== p.id || (r.phase !== 'lobby' && r.phase !== 'result')) return;
      const minP = (ws.acct && H.isAdm(ws.acct.user) && !p.admOff) ? 2 : 3;
      if (live(r).length < minP) return H.sendws(ws, { t: 'err', m: 'need4' });
      if (r.phase === 'result') r.players = r.players.filter(x => x.conn);
      return startRound(r);
    case 's0': if (!drawOK(r, p)) return; r.strokes.push({ p: p.id, c: m.c | 0, s: Math.min(24, Math.max(2, m.s | 0)), pts: [[m.x | 0, m.y | 0]], turn: r.turn }); return fan(r, p, { t: 's0', c: m.c | 0, s: Math.min(24, Math.max(2, m.s | 0)), x: m.x | 0, y: m.y | 0 });
    case 's1': { if (!drawOK(r, p)) return; const st = r.strokes[r.strokes.length - 1]; if (!st || st.p !== p.id || !Array.isArray(m.pts)) return;
      const pts = m.pts.slice(0, 40).map(q => [q[0] | 0, q[1] | 0]); if (st.pts.length < 2000) st.pts.push(...pts); return fan(r, p, { t: 's1', pts }); }
    case 'undo': if (!drawOK(r, p)) return; { const st = r.strokes[r.strokes.length - 1]; if (st && st.p === p.id) { r.strokes.pop(); for (const q of r.players) H.send(q, { t: 'strokes', s: r.strokes }); } } return;
    case 'wc': { if (r.phase !== 'wc' || r.wcWords[p.id] !== undefined) return; r.wcWords[p.id] = String(H.clean(m.text) || '').trim().slice(0, 20); if (live(r).every(x => r.wcWords[x.id] !== undefined)) { clearTimeout(r.timer); scoreWC(r); } else broadcast(r); return; }
    case 'math': { if (r.phase !== 'math' || r.mathAns[p.id] !== undefined) return; const tx = String(H.clean(m.text) || '').trim().slice(0, 10); r.mathAns[p.id] = tx; if (!r.mathWin && tx === r.mathQ.a) { r.mathWin = p.id; p.score += 2; p.miniW = (p.miniW || 0) + 1; clearTimeout(r.timer); showMath(r); } else broadcast(r); return; }
    case 'quiz': { if (r.phase !== 'quiz' || r.qzAns[p.id] !== undefined) return; r.qzAns[p.id] = String(H.clean(m.text) || '').trim().slice(0, 30); if (live(r).every(x => r.qzAns[x.id] !== undefined)) { clearTimeout(r.timer); showQuiz(r); } else broadcast(r); return; }
    case 'chat': { const tx = H.clean(m.text); if (!tx || !tx.trim()) return; if (!['discuss', 'draw', 'vote', 'runoff', 'defense', 'lobby', 'copy'].includes(r.phase)) return;
      for (const q of r.players) H.send(q, { t: 'chat', from: p.id, text: tx.trim().slice(0, 60), kind: m.kind === 'emoji' ? 'emoji' : 'msg' }); return; }
    case 'accuse': if (r.phase !== 'discuss' || !byId(r, m.target)) return; for (const q of r.players) H.send(q, { t: 'chat', from: p.id, accuse: m.target }); return;
    case 'ready': if (r.phase !== 'discuss') return; p.ready = true; if (live(r).every(x => x.ready)) startVote(r); else broadcast(r); return;
    case 'drawdone': if (r.phase !== 'draw' || !r.order || r.order[r.turn] !== p.id) return; clearTimeout(r.timer); return nextTurn(r);
    case 'vote': if ((r.phase !== 'vote' && r.phase !== 'runoff') || p.out || !byId(r, m.target) || byId(r, m.target).out || m.target === p.id) return;
      if (r.phase === 'runoff' && !r.tied.includes(m.target)) return; r.votes[p.id] = m.target;
      if (live(r).every(x => r.votes[x.id] !== undefined)) tally(r, r.phase === 'runoff'); else broadcast(r); return;
    case 'defense': if (r.phase !== 'defense' || r.accused !== p.id) return; { const tx = H.clean(m.text); if (!tx) return; r.defense = tx.slice(0, 80); broadcast(r); } return;
    case 'defdone': if (r.phase === 'defense' && r.accused === p.id) { clearTimeout(r.timer); afterDefense(r); } return;
    case 'guess': if (r.phase !== 'guess' || r.imposter !== p.id) return; clearTimeout(r.timer); return finish(r, null, String(m.text || '').slice(0, 40));
    case 'voice': p.voice = !!m.on; return broadcast(r);
    case 'rtc': { const q = byId(r, m.to); if (q && q.ws && typeof m.data === 'object') H.send(q, { t: 'rtc', from: p.id, data: m.data }); return; }
    case 'leave': ws.ctx = null; p.conn = false; if (p.spec) { r.specs = (r.specs || []).filter(x => x !== p); broadcast(r); return; } if (r.phase === 'lobby') removePlayer(r, p); else broadcast(r); return;
  }
}
const drawOK = (r, p) => (r.phase === 'draw' && r.order[r.turn] === p.id) || (r.phase === 'copy' && r.copyBy === p.id);
function fan(r, p, o) { for (const q of r.players) if (q !== p) H.send(q, o); }

// ---------- Bots (free, rule-based) ----------
const BOT_SAY = [["Hmm, that line is odd","همم، هذا الخط غريب"],["I think I know what it is","أظن أني عرفت ما هو"],["Who drew the last part?","من رسم الجزء الأخير؟"],["Not me!","ليس أنا!"],["Suspicious...","مريب..."],["That looks fine to me","يبدو لي جيدا"],["Show more detail please","أرِنا تفاصيل أكثر"],["I vote the quiet one","أصوّت للهادئ"]];
const BOT_DEF = [["I just drew what I saw","رسمت فقط ما رأيته"],["Trust me, I am an insider","ثقوا بي، أنا مطلع"],["It was a quick sketch","كانت رسمة سريعة"]];
const BOT_ACC = [["I think it's ","أظن أنه "],["I'm not sure, maybe ","لست متأكدا، ربما "],["Something is off with ","شيء غريب في "]];
const botSay = l => l[Math.random() < 0.5 ? 0 : 1];
function addBot(r) { const used = new Set(r.players.map(p => p.name)); const nm = BOTNAMES.filter(n => !used.has(n + ' 🤖'))[Math.floor(Math.random() * BOTNAMES.length) % BOTNAMES.length]; const name = (nm || 'Bot') + ' 🤖';
  const b = { id: rid(), token: rid(), name: used.has(name) ? name + Math.floor(Math.random() * 9) : name, av: Math.floor(Math.random() * 12), ws: null, conn: true, score: 0, bot: true }; r.players.push(b); return b; }
const later = (r, ms, fn) => setTimeout(() => { if (rooms.get(r.code) === r) try { fn(); } catch (e) { console.error(e); } }, ms);
function lobbyCheck(r) {
  if ((!r.isPublic && !r.isListed) || r.phase !== 'lobby') return;
  const h = humans(r).length; if (!h) return;
  if (!r.lobbyEnds) { r.lobbyEnds = now() + LOBBY_MS; r.lobbyT = setTimeout(() => { if (rooms.get(r) === undefined && !rooms.has(r.code)) return; r.lobbyEnds = 0; if (r.phase !== 'lobby' || !humans(r).length) return; while (r.players.length < Math.min(4, r.maxP || 6)) addBot(r); startRound(r); }, LOBBY_MS); broadcast(r); }
}
// ---- Smart bot part drawing: bots draw one subject-relevant PART per turn (collaborative picture) ----
// BEGIN-PARTS
function _el(cx,cy,rx,ry){const q=[];for(let a=0;a<=6.4;a+=0.25)q.push([cx+rx*Math.cos(a),cy+ry*Math.sin(a)]);return q}
function _ln(x1,y1,x2,y2){const q=[];for(let t=0;t<=1.001;t+=0.15)q.push([x1+t*(x2-x1),y1+t*(y2-y1)]);return q}
function _rc(x,y,w,h){return _ln(x,y,x+w,y).concat(_ln(x+w,y,x+w,y+h).slice(1),_ln(x+w,y+h,x,y+h).slice(1),_ln(x,y+h,x,y).slice(1))}
function _tr(x1,y1,x2,y2,x3,y3){return _ln(x1,y1,x2,y2).concat(_ln(x2,y2,x3,y3).slice(1),_ln(x3,y3,x1,y1).slice(1))}
function _cv(pts){const q=[];for(let i=0;i<pts.length-1;i++)q.push(..._ln(pts[i][0],pts[i][1],pts[i+1][0],pts[i+1][1]).slice(i?1:0));return q}
function _ar(cx,cy,r,a0,a1){const q=[];const n=Math.max(4,Math.ceil(Math.abs(a1-a0)/0.2));for(let i=0;i<=n;i++){const a=a0+(a1-a0)*i/n;q.push([cx+r*Math.cos(a),cy+r*Math.sin(a)])}return q}
const PARTS2={
 giraffe:[()=>_el(500,620,170,100),()=>_cv([[600,560],[660,350],[690,250]]),()=>_cv([[640,570],[700,350],[720,260]]),()=>_el(730,230,60,40),()=>_ln(700,190,700,150),()=>_rc(380,700,40,170),()=>_rc(570,700,40,170),()=>_el(450,610,28,24),()=>_el(540,640,28,24)],
 camel:[()=>_el(500,600,200,110),()=>_ar(430,500,60,Math.PI,2*Math.PI),()=>_ar(570,500,60,Math.PI,2*Math.PI),()=>_cv([[680,560],[740,430],[790,400]]),()=>_el(820,410,50,32),()=>_rc(380,690,36,170),()=>_rc(590,690,36,170)],
 horse:[()=>_el(500,590,200,110),()=>_cv([[640,540],[720,420],[760,380]]),()=>_el(790,400,60,36),()=>_cv([[650,500],[690,420],[700,380],[640,430]]),()=>_rc(380,680,36,190),()=>_rc(590,680,36,190),()=>_cv([[300,540],[240,620],[250,720]])],
 scarf:[()=>_ar(500,420,150,0.2,Math.PI-0.2),()=>_rc(430,560,90,300),()=>_ln(430,620,520,620),()=>_ln(430,700,520,700),()=>_ln(430,780,520,780),()=>_ln(430,860,430,900),()=>_ln(520,860,520,900)],
 boxing2:[()=>_el(360,500,110,100),()=>_ln(430,590,430,700),()=>_ln(290,590,430,700),()=>_el(640,500,110,100),()=>_ln(570,590,570,700),()=>_ln(710,590,570,700),()=>_ln(340,430,340,380)],
 beach2:[()=>_cv([[100,640],[300,600],[500,640],[700,600],[900,640]]),()=>_cv([[100,780],[300,740],[500,780],[700,740],[900,780]]),()=>_el(780,260,70,70),()=>_cv([[320,640],[330,420]]),()=>_cv([[330,420],[250,400],[210,430]]),()=>_cv([[330,420],[410,390],[450,420]]),()=>_cv([[330,420],[320,350],[350,320]])],
 violin2:[()=>_el(450,640,130,150),()=>_el(450,490,90,80),()=>_rc(430,200,40,300),()=>_el(450,190,35,35),()=>_ln(420,620,480,620),()=>_ln(440,500,440,780),()=>_ln(460,500,460,780)],
 penguin:[()=>_el(500,560,150,210),()=>_el(500,330,85,80),()=>_tr(490,340,545,365,490,385),()=>_el(500,590,85,150),()=>_cv([[360,480],[290,590],[340,640]]),()=>_cv([[640,480],[710,590],[660,640]]),()=>_tr(400,780,470,780,430,820),()=>_tr(530,780,600,780,570,820)],
 octopus:[()=>_el(500,380,170,150),()=>_el(440,360,20,20),()=>_el(560,360,20,20),()=>_cv([[400,520],[340,620],[380,720],[330,790]]),()=>_cv([[450,530],[430,650],[470,740],[440,810]]),()=>_cv([[550,530],[570,650],[530,740],[560,810]]),()=>_cv([[600,520],[660,620],[620,720],[670,790]]),()=>_ar(500,420,60,0.3,2.8)],
 butterfly:[()=>_el(500,500,22,150),()=>_el(390,430,115,90),()=>_el(610,430,115,90),()=>_el(410,590,85,70),()=>_el(590,590,85,70),()=>_cv([[490,350],[430,270],[400,250]]),()=>_cv([[510,350],[570,270],[600,250]])],
 bicycle:[()=>_el(310,620,130,130),()=>_el(690,620,130,130),()=>_cv([[310,620],[450,450],[620,450],[690,620]]),()=>_cv([[450,450],[480,620],[310,620]]),()=>_cv([[620,450],[600,380],[670,380]]),()=>_ln(420,420,470,420),()=>_ln(450,450,420,420)],
 umbrella:[()=>_ar(500,450,260,Math.PI,2*Math.PI),()=>_ln(500,450,500,750),()=>_ar(420,450,80,0,Math.PI),()=>_ar(580,450,80,0,Math.PI),()=>_ar(500,750,45,0,Math.PI),()=>_ln(500,190,500,150)],
 key:[()=>_el(320,500,110,110),()=>_el(320,500,45,45),()=>_ln(430,500,780,500),()=>_rc(690,500,40,100),()=>_rc(760,500,40,70)],
 clock:[()=>_el(500,500,260,260),()=>_ln(500,500,500,320),()=>_ln(500,500,620,540),()=>_ln(500,270,500,300),()=>_ln(500,700,500,730),()=>_ln(270,500,300,500),()=>_ln(700,500,730,500)],
 watermelon:[()=>_ar(500,420,300,0,Math.PI),()=>_ln(200,420,800,420),()=>_ar(500,420,230,0.2,Math.PI-0.2),()=>_el(420,560,14,22),()=>_el(500,610,14,22),()=>_el(580,560,14,22)],
 icecream:[()=>_tr(400,540,600,540,500,830),()=>_el(500,440,115,105),()=>_ln(420,600,540,720),()=>_ln(580,600,460,720),()=>_el(560,310,24,24)],
 pyramid:[()=>_tr(200,720,500,280,800,720),()=>_ln(500,280,560,720),()=>_ln(150,720,850,720),()=>_ln(330,600,430,600),()=>_el(800,230,55,55)],
 tower:[()=>_cv([[400,800],[470,500],[480,250],[500,150],[520,250],[530,500],[600,800]]),()=>_ln(440,620,560,620),()=>_ln(455,500,545,500),()=>_ln(430,800,570,700),()=>_ln(570,800,430,700),()=>_ar(500,800,100,Math.PI,2*Math.PI)],
 beach:[()=>_ar(500,900,500,3.6,5.8),()=>_el(780,230,70,70),()=>_cv([[100,520],[250,490],[400,530],[550,490],[700,530],[900,500]]),()=>_ln(300,780,330,520),()=>_cv([[330,520],[260,480],[210,500]]),()=>_cv([[330,520],[400,470],[450,490]]),()=>_cv([[330,520],[320,450],[350,420]])],
 farmer:[()=>_el(500,360,70,70),()=>_ar(500,330,130,Math.PI,2*Math.PI),()=>_ln(340,330,660,330),()=>_rc(440,440,120,180),()=>_ln(440,470,360,560),()=>_ln(560,470,640,560),()=>_ln(470,620,460,760),()=>_ln(530,620,540,760),()=>_ln(680,420,680,780)],
 pilot:[()=>_el(500,360,70,70),()=>_ar(500,340,80,Math.PI,2*Math.PI),()=>_rc(440,440,120,180),()=>_ln(440,470,360,560),()=>_ln(560,470,640,560),()=>_ln(470,620,460,760),()=>_ln(530,620,540,760),()=>_tr(420,455,500,490,580,455)],
 volcano:[()=>_cv([[150,780],[400,350],[470,320],[530,320],[600,350],[850,780],[150,780]]),()=>_cv([[470,320],[500,360],[530,320]]),()=>_cv([[480,300],[450,220],[500,150]]),()=>_cv([[530,300],[560,220],[520,170]]),()=>_cv([[490,360],[470,500],[500,620]]),()=>_ln(100,780,900,780)],
 rainbow:[()=>_ar(500,700,380,Math.PI,2*Math.PI),()=>_ar(500,700,320,Math.PI,2*Math.PI),()=>_ar(500,700,260,Math.PI,2*Math.PI),()=>_ar(500,700,200,Math.PI,2*Math.PI),()=>_ar(190,740,50,Math.PI*0.2,Math.PI*1.9),()=>_ar(810,740,50,Math.PI*1.1,Math.PI*2.8)],
 minaret:[()=>_rc(430,330,140,470),()=>_ar(500,330,70,Math.PI,2*Math.PI),()=>_ln(500,260,500,180),()=>_ar(500,160,22,0.5,5.8),()=>_rc(380,500,240,40),()=>_rc(470,600,60,100),()=>_ln(300,800,700,800)],
 kaaba:[()=>_rc(330,380,340,340),()=>_ln(330,470,670,470),()=>_rc(560,560,60,160),()=>_ln(330,720,670,720),()=>_rc(170,500,40,220),()=>_ln(120,720,880,720)],
 fuji:[()=>_cv([[100,760],[380,350],[500,260],[620,350],[900,760],[100,760]]),()=>_cv([[380,350],[440,400],[500,350],[560,410],[620,350]]),()=>_el(780,200,60,60),()=>_ln(60,760,940,760)],
 gondola:[()=>_cv([[200,560],[300,700],[700,700],[810,540]]),()=>_ln(200,560,150,500),()=>_ln(500,690,500,460),()=>_el(500,430,30,30),()=>_ln(560,640,760,780),()=>_cv([[120,780],[200,750],[300,790],[400,750],[500,790],[600,750],[700,790],[800,750],[900,780]])],
 couscous:[()=>_ar(500,520,260,0,Math.PI),()=>_ln(240,520,760,520),()=>_ar(500,520,200,Math.PI,2*Math.PI),()=>_el(400,420,18,18),()=>_el(500,380,18,18),()=>_el(600,430,18,18),()=>_el(450,470,18,18),()=>_el(550,470,18,18)],
 bread:[()=>_el(500,540,300,170),()=>_cv([[330,460],[370,360]]),()=>_cv([[450,430],[490,330]]),()=>_cv([[570,430],[610,330]]),()=>_cv([[680,470],[720,380]]),()=>_ln(250,700,750,700)],
 tea:[()=>_cv([[330,480],[340,650],[400,740],[600,740],[660,650],[670,480],[330,480]]),()=>_ar(700,560,70,-1.6,1.6),()=>_ln(250,760,750,760),()=>_cv([[430,420],[400,360],[440,310]]),()=>_cv([[550,420],[520,360],[560,310]]),()=>_ln(500,480,500,560)],
 library:[()=>_rc(180,300,640,500),()=>_rc(240,360,120,420),()=>_rc(380,360,120,420),()=>_rc(520,360,120,420),()=>_rc(660,360,100,420),()=>_ln(240,520,760,520)],
 airport:[()=>_cv([[250,500],[700,480],[760,500],[700,520]]),()=>_tr(430,500,330,600,480,520),()=>_tr(430,500,340,400,470,490),()=>_rc(180,700,640,60),()=>_rc(780,540,70,160),()=>_ln(100,760,900,760)],
 swimming:[()=>_cv([[100,620],[200,570],[300,620],[400,570],[500,620],[600,570],[700,620],[800,570],[900,620]]),()=>_el(420,520,50,50),()=>_cv([[470,540],[600,500],[700,470]]),()=>_cv([[500,520],[560,420],[620,400]]),()=>_cv([[100,720],[200,670],[300,720],[400,670],[500,720],[600,670],[700,720],[800,670],[900,720]])],
 boxing:[()=>_el(360,500,115,100),()=>_rc(430,440,90,120),()=>_ln(460,600,260,600),()=>_el(640,500,115,100),()=>_rc(480,440,-90,120),()=>_ln(540,600,740,600)],
 chess:[()=>_rc(400,720,200,60),()=>_tr(430,720,500,400,570,720),()=>_el(500,350,70,70),()=>_ln(460,255,540,255),()=>_ln(500,215,500,295),()=>_ln(380,780,620,780)],
 robot:[()=>_rc(380,300,240,200),()=>_rc(330,520,340,260),()=>_el(450,390,26,26),()=>_el(550,390,26,26),()=>_ln(500,300,500,220),()=>_el(500,200,18,18),()=>_rc(240,540,60,200),()=>_rc(700,540,60,200),()=>_ln(440,460,560,460)],
 satellite:[()=>_rc(430,430,140,140),()=>_rc(180,460,200,80),()=>_rc(620,460,200,80),()=>_ln(380,500,430,500),()=>_ln(570,500,620,500),()=>_ar(500,600,80,0.6,2.5),()=>_ln(500,430,500,360)],
 battery:[()=>_rc(250,380,460,240),()=>_rc(710,450,50,100),()=>_rc(280,410,100,180),()=>_rc(400,410,100,180),()=>_cv([[560,500],[600,430],[610,500],[650,430]])],
 jacket:[()=>_rc(370,320,260,460),()=>_rc(260,330,110,360),()=>_rc(630,330,110,360),()=>_ln(500,320,500,780),()=>_cv([[430,320],[500,420],[570,320]]),()=>_rc(400,600,60,70),()=>_rc(540,600,60,70)],
 sneakers:[()=>_cv([[220,640],[220,500],[360,480],[430,560],[700,600],[790,650],[790,720],[220,720],[220,640]]),()=>_ln(220,720,790,720),()=>_ln(380,520,430,580),()=>_ln(430,520,480,580),()=>_ln(480,540,530,600),()=>_ln(220,690,790,690)],
 hat:[()=>_ar(500,520,180,Math.PI,2*Math.PI),()=>_ln(320,520,680,520),()=>_el(500,540,330,50),()=>_ln(320,500,680,500)],
 train:[()=>_rc(180,420,520,260),()=>_rc(700,500,130,180),()=>_rc(220,460,100,90),()=>_rc(350,460,100,90),()=>_rc(480,460,100,90),()=>_el(300,720,45,45),()=>_el(500,720,45,45),()=>_el(740,720,45,45),()=>_ln(100,770,900,770),()=>_rc(740,400,50,100)],
 motorcycle:[()=>_el(290,640,110,110),()=>_el(710,640,110,110),()=>_cv([[290,640],[420,520],[580,520],[710,640]]),()=>_rc(430,450,160,70),()=>_cv([[680,520],[650,440],[740,430]]),()=>_cv([[430,520],[400,640]])],
 drums:[()=>_el(500,520,200,60),()=>_cv([[300,520],[300,700]]),()=>_cv([[700,520],[700,700]]),()=>_ar(500,700,200,0,Math.PI*0.3),()=>_ln(250,380,420,470),()=>_ln(750,380,580,470),()=>_ln(320,600,380,690)],
 violin:[()=>_el(450,580,120,150),()=>_el(450,450,85,80),()=>_rc(430,200,40,260),()=>_el(450,190,35,35),()=>_ln(420,560,480,560),()=>_ln(640,300,330,720)],
 moon:[()=>_ar(500,500,260,1.0,5.3),()=>_ar(590,500,210,1.5,4.8),()=>_el(300,320,16,16),()=>_el(700,260,16,16)],
 astronaut:[()=>_el(500,330,100,100),()=>_el(500,340,65,55),()=>_rc(410,440,180,220),()=>_ln(410,480,320,600),()=>_ln(590,480,680,600),()=>_ln(450,660,440,790),()=>_ln(550,660,560,790),()=>_rc(380,470,30,150)]
};
const MAP2=[[/scarf|وشاح/,'scarf'],[/giraffe|زرافة/,'giraffe'],[/camel|جمل/,'camel'],[/horse|حصان/,'horse'],[/penguin|بطريق/,'penguin'],[/octopus|أخطبوط/,'octopus'],[/butterfly|فراشة/,'butterfly'],[/bicycle|دراجة/,'bicycle'],[/umbrella|مظلة/,'umbrella'],[/\bkey\b|مفتاح/,'key'],[/clock|ساعة/,'clock'],[/watermelon|بطيخ/,'watermelon'],[/ice cream|آيس|مثلجات/,'icecream'],[/pyramid|cairo|هرم|القاهرة/,'pyramid'],[/eiffel|paris|برج|باريس/,'tower'],[/beach|شاطئ/,'beach2'],[/farmer|فلاح|مزارع/,'farmer'],[/pilot|طيار/,'pilot'],[/volcano|بركان/,'volcano'],[/rainbow|قوس/,'rainbow'],[/marrakech|مراكش/,'minaret'],[/mecca|مكة/,'kaaba'],[/tokyo|طوكيو/,'fuji'],[/venice|البندقية|فينيسيا/,'gondola'],[/couscous|كسكس/,'couscous'],[/bread|خبز/,'bread'],[/\btea\b|شاي/,'tea'],[/library|مكتبة/,'library'],[/airport|مطار/,'airport'],[/swimming|سباحة/,'swimming'],[/boxing|ملاكمة/,'boxing2'],[/chess|شطرنج/,'chess'],[/robot|روبوت/,'robot'],[/satellite|قمر صناعي/,'satellite'],[/battery|بطارية/,'battery'],[/jacket|سترة|جاكيت/,'jacket'],[/sneaker|حذاء/,'sneakers'],[/\bhat\b|قبعة/,'hat'],[/train|قطار/,'train'],[/motorcycle|دراجة نارية/,'motorcycle'],[/drum|طبل/,'drums'],[/violin|كمان/,'violin2'],[/\bmoon\b|قمر/,'moon'],[/astronaut|رائد فضاء/,'astronaut']];
const PARTS={
 elephant:[()=>_el(520,570,230,150),()=>_el(300,430,115,100),()=>_el(310,440,55,85),()=>_cv([[330,500],[360,620],[330,720],[370,760]]),()=>_rc(430,660,55,180),()=>_rc(600,660,55,180),()=>_cv([[740,540],[790,600],[780,680]])],
 quadruped:[()=>_el(520,560,210,120),()=>_el(300,430,95,85),()=>_tr(250,370,270,300,300,365),()=>_tr(310,365,340,300,355,375),()=>_rc(430,640,45,150),()=>_rc(590,640,45,150),()=>_cv([[720,520],[790,470],[810,420]])],
 fish:[()=>_el(500,500,220,110),()=>_tr(700,500,810,420,810,580),()=>_el(400,470,18,18),()=>_cv([[450,430],[520,380],[560,430]]),()=>_cv([[500,590],[540,650],[580,600]])],
 bird:[()=>_el(500,500,150,110),()=>_el(360,400,70,65),()=>_tr(300,400,250,415,300,430),()=>_cv([[520,470],[650,380],[700,350]]),()=>_ln(480,600,480,700),()=>_ln(540,600,540,700)],
 vehicle:[()=>_rc(250,450,500,160),()=>_el(370,650,65,65),()=>_el(630,650,65,65),()=>_rc(300,470,120,80),()=>_rc(470,470,120,80),()=>_ln(200,610,800,610)],
 house:[()=>_rc(330,430,340,300),()=>_tr(300,430,500,280,700,430),()=>_rc(460,570,90,160),()=>_rc(380,470,70,70),()=>_rc(560,470,70,70),()=>_cv([[700,300],[740,240],[730,200]])],
 tree:[()=>_rc(470,520,70,260),()=>_el(500,380,190,140),()=>_el(380,300,80,70),()=>_el(620,300,80,70),()=>_ln(250,790,750,790)],
 sun:[()=>_el(500,420,120,120),()=>_ln(500,240,500,180),()=>_ln(500,600,500,660),()=>_ln(320,420,260,420),()=>_ln(680,420,740,420),()=>_ln(370,290,330,250),()=>_ln(630,290,670,250)],
 flower:[()=>_el(500,420,50,50),()=>_el(500,330,45,60),()=>_el(500,510,45,60),()=>_el(410,420,60,45),()=>_el(590,420,60,45),()=>_ln(500,470,500,750),()=>_cv([[500,640],[430,600],[420,570]])],
 fruit:[()=>_el(500,540,140,130),()=>_ln(500,410,510,340),()=>_cv([[510,350],[570,320],[600,340]])],
 ball:[()=>_el(500,500,150,150),()=>_el(500,500,60,60),()=>_ln(350,500,440,500),()=>_ln(560,500,650,500),()=>_ln(500,350,500,440)],
 boat:[()=>_cv([[280,550],[350,680],[650,680],[720,550]]),()=>_ln(500,550,500,280),()=>_tr(500,290,500,520,620,520),()=>_ln(200,720,800,720)],
 plane:[()=>_cv([[250,500],[700,480],[760,500],[700,520]]),()=>_tr(430,500,330,600,480,520),()=>_tr(430,500,340,400,470,490),()=>_tr(690,480,730,420,720,485)],
 device:[()=>_rc(330,350,340,240),()=>_rc(370,390,260,160),()=>_ln(500,590,500,660),()=>_rc(420,660,160,30)],
 guitar:[()=>_el(430,600,110,130),()=>_el(430,600,40,40),()=>_rc(520,430,40,240),()=>_rc(510,400,60,50),()=>_ln(450,560,540,470)],
 star:[()=>_cv([[500,300],[560,450],[720,450],[600,540],[640,700],[500,600],[360,700],[400,540],[280,450],[440,450],[500,300]])],
 pizza:[()=>_tr(350,350,650,350,500,750),()=>_el(450,430,28,28),()=>_el(530,480,28,28),()=>_el(480,580,28,28),()=>_ln(340,350,660,350)],
 mountain:[()=>_tr(200,700,420,350,640,700),()=>_tr(480,700,680,420,880,700),()=>_tr(380,420,420,350,460,420),()=>_ln(150,700,850,700)],
 person:[()=>_el(500,360,70,70),()=>_rc(440,440,120,180),()=>_ln(440,470,360,560),()=>_ln(560,470,640,560),()=>_ln(470,620,460,760),()=>_ln(530,620,540,760)]
};
function botParts(subj,cat){const s=(subj||'').toLowerCase();
 for(const [re,k] of MAP2)if(re.test(s))return PARTS2[k];
 if(/elephant|فيل/.test(s))return PARTS.elephant;
 if(/cat|dog|lion|tiger|horse|wolf|fox|bear|camel|goat|rabbit|monkey|giraffe|zebra|cow|sheep|mouse|deer|قطة|كلب|أسد|نمر|حصان|جمل/.test(s))return PARTS.quadruped;
 if(/fish|shark|whale|dolphin|سمك/.test(s))return PARTS.fish;
 if(/bird|owl|eagle|duck|chicken|parrot|عصفور|بطة|دجاج/.test(s))return PARTS.bird;
 if(/car|bus|truck|taxi|سيارة/.test(s))return PARTS.vehicle;
 if(/house|castle|building|mosque|school|منزل|بيت/.test(s))return PARTS.house;
 if(/tree|palm|forest|شجرة/.test(s))return PARTS.tree;
 if(/sun|شمس/.test(s))return PARTS.sun;
 if(/flower|rose|وردة/.test(s))return PARTS.flower;
 if(/apple|orange|banana|fruit|تفاح|موز/.test(s))return PARTS.fruit;
 if(/ball|football|كرة/.test(s))return PARTS.ball;
 if(/boat|ship|قارب/.test(s))return PARTS.boat;
 if(/plane|airplane|طائرة/.test(s))return PARTS.plane;
 if(/phone|computer|tv|laptop|هاتف/.test(s))return PARTS.device;
 if(/guitar|piano|عود/.test(s))return PARTS.guitar;
 if(/star|نجمة/.test(s))return PARTS.star;
 if(/pizza|بيتزا/.test(s))return PARTS.pizza;
 if(/mountain|جبل/.test(s))return PARTS.mountain;
 if(/doctor|teacher|man|woman|boy|girl|ولد/.test(s))return PARTS.person;
 const byCat={Animal:PARTS.quadruped,Food:PARTS.fruit,Place:PARTS.house,Nature:PARTS.tree,Sport:PARTS.ball,Technology:PARTS.device,Clothing:PARTS.person,Transport:PARTS.vehicle,Music:PARTS.guitar,Space:PARTS.star,Job:PARTS.person,Object:PARTS.device};
 return byCat[cat]||PARTS.sun}
// END-PARTS
function drawPart(r,p,ix){
 const isImp=p.id===r.imposter;let parts=botParts(r.subj&&r.subj[2],r.subj&&r.subj[0]);
 if(isImp&&Math.random()<0.6){const alt=[PARTS.sun,PARTS.fruit,PARTS.ball,PARTS.star];parts=alt[Math.floor(Math.random()*alt.length)]}
 const idx=ix===undefined?(r.turn||0)%parts.length:ix%parts.length;let q;
 if(isImp&&Math.random()<0.35){q=[];const cx=300+Math.random()*400,cy=300+Math.random()*400,R=60+Math.random()*120;for(let t=0;t<=8;t++)q.push([cx-R+t*R/4,cy+(t%2?-R/3:R/3)])}
 else q=parts[idx]();
 q=q.map(z=>[Math.max(10,Math.min(990,Math.round(z[0]))),Math.max(10,Math.min(990,Math.round(z[1])))]);
 const col=Math.floor(Math.random()*10),sz=4+Math.floor(Math.random()*8);
 r.strokes.push({p:p.id,c:col,s:sz,pts:q,turn:r.turn});
 for(const x of r.players){H.send(x,{t:'s0',c:col,s:sz,x:q[0][0],y:q[0][1]});H.send(x,{t:'s1',pts:q.slice(1)})}}
function drawShape(r, p) {
  const type = Math.floor(Math.random() * 4), cx = 250 + Math.random() * 500, cy = 250 + Math.random() * 500, R = 70 + Math.random() * 150, pts = [];
  if (type === 0) for (let a = 0; a <= 6.4; a += 0.4) pts.push([cx + R * Math.cos(a), cy + R * Math.sin(a)]);
  else if (type === 1) { const a = Math.random() * 6.28; for (let t = -1; t <= 1.01; t += 0.2) pts.push([cx + t * R * Math.cos(a), cy + t * R * Math.sin(a)]); }
  else if (type === 2) for (let t = 0; t <= 8; t++) pts.push([cx - R + t * R / 4, cy + (t % 2 ? -R / 3 : R / 3)]);
  else for (let a = 0; a <= 12; a += 0.5) pts.push([cx + (a * R / 12) * Math.cos(a), cy + (a * R / 12) * Math.sin(a)]);
  const q = pts.map(z => [Math.max(10, Math.min(990, Math.round(z[0]))), Math.max(10, Math.min(990, Math.round(z[1])))]);
  const col = Math.floor(Math.random() * 10), sz = 4 + Math.floor(Math.random() * 8);
  r.strokes.push({ p: p.id, c: col, s: sz, pts: q, turn: r.turn });
  for (const x of r.players) { H.send(x, { t: 's0', c: col, s: sz, x: q[0][0], y: q[0][1] }); H.send(x, { t: 's1', pts: q.slice(1) }); }
}
function botsAct(r) {
  const ph = r.phase, bots = r.players.filter(p => p.bot && p.conn); if (!bots.length && ph !== 'result') return; const stamp = r.round + ph + (r.turn || 0);
  if (ph === 'wc') for (const b of bots) later(r, 2000 + Math.random() * 9000, () => { if (r.phase !== 'wc') return; const l = (BW[r.settings.wcl] || {})[r.wcLetter] || []; r.wcWords[b.id] = l.length && Math.random() < 0.8 ? l[Math.floor(Math.random() * l.length)] : ''; if (live(r).every(x => r.wcWords[x.id] !== undefined)) { clearTimeout(r.timer); scoreWC(r); } else broadcast(r); });
  if (ph === 'draw') { const d = byId(r, r.order[r.turn]); if (d && d.bot) later(r, 2000 + Math.random() * 7000, () => { if (r.phase === 'draw' && r.order[r.turn] === d.id) { drawPart(r, d); if (Math.random() < 0.5) later(r, 800, () => { if (r.phase === 'draw' && r.order[r.turn] === d.id) drawPart(r, d); }); } }); }
  if (ph === 'math') for (const b of bots) later(r, 5000 + Math.random() * 8000, () => { if (r.phase !== 'math' || r.mathAns[b.id] !== undefined) return; r.mathAns[b.id] = Math.random() < 0.5 ? r.mathQ.a : String(+r.mathQ.a + 1 + Math.floor(Math.random() * 4)); if (!r.mathWin && r.mathAns[b.id] === r.mathQ.a) { r.mathWin = b.id; b.score += 2; clearTimeout(r.timer); showMath(r); } else broadcast(r); });
  if (ph === 'quiz') for (const b of bots) later(r, 2000 + Math.random() * 9000, () => { if (r.phase !== 'quiz') return; const pool = r.settings.wcl === 'ar' ? r.qzQ.ar : r.qzQ.en; const isImp = r.imposter === b.id; r.qzAns[b.id] = Math.random() < (isImp ? 0.55 : 0.9) ? pool[Math.floor(Math.random() * pool.length)] : ''; if (live(r).every(x => r.qzAns[x.id] !== undefined)) { clearTimeout(r.timer); showQuiz(r); } else broadcast(r); });
  if (ph === 'copy') { const d = byId(r, r.copyBy); if (d && d.bot) later(r, 2500 + Math.random() * 5000, () => { if (r.phase === 'copy' && r.copyBy === d.id) { drawPart(r, d, Math.floor(Math.random()*9)); later(r, 900, () => { if (r.phase === 'copy' && r.copyBy === d.id) drawPart(r, d, Math.floor(Math.random()*9)); }); } }); }
  if (ph === 'discuss') { const imp0 = byId(r, r.imposter); for (const b of bots) { const n = 1 + Math.floor(Math.random() * 3); for (let i = 0; i < n; i++) later(r, 5000 + Math.random() * 60000, () => { if (r.phase !== 'discuss') return; let text; const roll = Math.random(); const isImp = imp0 && b.id === imp0.id; const others = live(r).filter(x => x.id !== b.id);
      if (isImp && roll < 0.45 && others.length) { const v = others[Math.floor(Math.random() * others.length)]; text = botSay(BOT_ACC[Math.floor(Math.random() * BOT_ACC.length)]) + v.name; }
      else if (!isImp && imp0 && roll < 0.3 && others.some(x => x.id === imp0.id)) { text = botSay(BOT_ACC[Math.floor(Math.random() * BOT_ACC.length)]) + imp0.name; }
      else { text = botSay(BOT_SAY[Math.floor(Math.random() * BOT_SAY.length)]); }
      for (const q of r.players) H.send(q, { t: 'chat', from: b.id, text, kind: 'msg' }); });
      later(r, 20000 + Math.random() * 40000, () => { if (r.phase === 'discuss') { b.ready = true; if (live(r).every(x => x.ready)) startVote(r); else broadcast(r); } }); } }
  if (ph === 'vote' || ph === 'runoff') for (const b of bots) later(r, 2000 + Math.random() * 7000, () => { if (r.phase !== ph) return; const imp = byId(r, r.imposter); const c = (ph === 'runoff' ? r.tied.map(id => byId(r, id)) : live(r)).filter(x => x && x.id !== b.id); if (!c.length) return;
    const isImp = imp && b.id === imp.id; const counts = {}; for (const id of Object.keys(r.votes)) { const v = r.votes[id]; if (c.some(x => x.id === v)) counts[v] = (counts[v] || 0) + 1; } const leader = Object.keys(counts).sort((a, z) => counts[z] - counts[a])[0]; let pick;
    if (!isImp && imp && c.some(x => x.id === imp.id) && Math.random() < 0.4) pick = imp.id;
    else if (leader && Math.random() < 0.4) pick = leader;
    else { const pl = isImp ? c.filter(x => !imp || x.id !== imp.id) : c; const use = pl.length ? pl : c; pick = use[Math.floor(Math.random() * use.length)].id; }
    r.votes[b.id] = pick; if (live(r).every(x => r.votes[x.id] !== undefined)) tally(r, ph === 'runoff'); else broadcast(r); });
  if (ph === 'defense') { const a = byId(r, r.accused); if (a && a.bot) later(r, 3000, () => { if (r.phase === 'defense') { const l = BOT_DEF[Math.floor(Math.random() * BOT_DEF.length)]; r.defense = l[Math.random() < 0.5 ? 0 : 1]; broadcast(r); later(r, 4000, () => { if (r.phase === 'defense') { clearTimeout(r.timer); afterDefense(r); } }); } }); }
  if (ph === 'guess') { const i = byId(r, r.imposter); if (i && i.bot) later(r, 5000 + Math.random() * 8000, () => { if (r.phase === 'guess') { const pool = H.W.filter(w => w[0] === r.subj[0]); const g = Math.random() < 0.35 ? r.subj[2] : pool[Math.floor(Math.random() * pool.length)][2]; clearTimeout(r.timer); finish(r, null, g); } }); }
  if (ph === 'result' && r.isPublic && humans(r).length) later(r, 20000, () => { if (r.phase === 'result' && humans(r).length) { r.players = r.players.filter(x => x.conn); while (r.players.length < 4) addBot(r); startRound(r); } });
}
setInterval(() => { const open = [...rooms.values()].filter(x => x.isPublic && x.phase === 'lobby' && x.players.length < 6); if (!open.length) makeRoom(true); }, 5000);
function listPublic() { return [...rooms.values()].filter(x => (x.isPublic || x.isListed) && x.phase === 'lobby' && x.players.length < 6 && humans(x).length).map(x => ({ code: x.code, n: x.players.length, max: x.maxP || 6, ds: x.settings.drawSecs, host: (byId(x, x.hostId) || {}).name })); }

function onClose(ws) { const c = ws.ctx; if (!c || c.p.ws !== ws) return; const { r, p } = c; p.conn = false;
  console.log('ONCLOSE', r.code, p.name, r.phase, 'humans-left', humans(r).length, 'players', r.players.length);
  if (p.spec) { r.specs = (r.specs || []).filter(x => x !== p); broadcast(r); return; }
  if (r.phase === 'lobby') {
    if (humans(r).length) return removePlayer(r, p);
    // Last human dropped from a lobby: hold the room for a rejoin grace so a flaky connection can return with its token instead of losing the room (and its code).
    if (isPinned(r)) return broadcast(r);
    r.emptySince = now();
    setTimeout(() => { try { if (rooms.get(r.code) === r && r.phase === 'lobby' && !humans(r).length) { r.players = []; rooms.delete(r.code); } } catch (e) {} }, 90000);
    return broadcast(r);
  }
  if (!humans(r).length && !isPinned(r)) r.emptySince = now();
  if (r.hostId === p.id && humans(r)[0]) r.hostId = humans(r)[0].id;
  broadcast(r); }

  return { rooms, handle, makeRoom, listPublic, onClose, humans, isPinned, now };
};
});
