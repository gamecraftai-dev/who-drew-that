const path = require('path');
// Instinct room-keeper bot for Who Drew That live server.
const WS = require('ws');
const fs = require('fs');
const BASE = 'wss://who-drew-that.onrender.com';
const CRED = '/tmp/instinct-cred';           // "user\npass" - 0600, never logged
const CODE_FILE = '/tmp/room-code.txt';
const LOG = m => { const line = new Date().toISOString() + ' ' + m; console.log(line); };

const [USER, PASS] = fs.readFileSync(CRED, 'utf8').split('\n').map(s => s.trim());
let ws, myId = null, myToken = null, roomCode = null, lastMsg = Date.now();
const ROOMFILE = '/tmp/instinct-room.json';
try { const saved = JSON.parse(fs.readFileSync(ROOMFILE, 'utf8')); roomCode = saved.code || null; myToken = saved.token || null; } catch {} phase = 'lobby', players = [], turn = null, you = {};
let drawnTurn = -1, readySent = false, voteSent = false, wcSent = false, mathSent = false, quizSent = false, guessSent = false, defSent = false;
let lobbyStartTimer = null, resultTimer = null, greeted = new Set();
let wcLetter = null, mathQ = null;
let stopped = false;

const send = o => { try { ws.send(JSON.stringify(o)); } catch (e) { LOG('send fail ' + e.message); } };
const humans = () => players.filter(p => !p.bot && p.conn);
const me = () => players.find(p => p.id === myId);

const WC_EN = { a:'apple',b:'banana',c:'cat',d:'dog',e:'egg',f:'fish',g:'grape',h:'house',i:'ice',j:'juice',k:'kite',l:'lion',m:'moon',n:'nose',o:'orange',p:'pen',q:'queen',r:'rain',s:'sun',t:'tree',u:'umbrella',v:'van',w:'water',x:'xray',y:'yellow',z:'zebra' };
const WC_AR = { 'ا':'أسد','ب':'بيت','ت':'تفاح','ث':'ثعلب','ج':'جبل','ح':'حوت','خ':'خبز','د':'دب','ذ':'ذرة','ر':'رداء','ز':'زهرة','س':'سماء','ش':'شمس','ص':'صباح','ض':'ضوء','ط':'طائر','ظ':'ظل','ع':'عسل','غ':'غيمة','ف':'فراولة','ق':'قمر','ك':'كتاب','ل':'ليمون','م':'مدرسة','ن':'نجمة','ه':'هدية','و':'وردة','ي':'يد' };

let _bp = null;
function loadParts() {
  if (_bp) return _bp;
  const src = fs.readFileSync(path.join(__dirname, 'engine.js'), 'utf8');
  const a = src.indexOf('// BEGIN-PARTS'), b = src.indexOf('// END-PARTS');
  _bp = new Function(src.slice(a, b) + '\nreturn {botParts,PARTS};')();
  return _bp;
}
function drawSmiley() {
  // draws subject-relevant parts (same part library as the server bots); imposter has no subject, so it draws from the category hint
  let parts;
  try { const bp = loadParts(); parts = bp.botParts(you.subject && you.subject.en, you.cat && you.cat.en); } catch (e) { LOG('parts load fail ' + e.message); }
  const mk = f => f().map(z => [Math.max(10, Math.min(990, Math.round(z[0]))), Math.max(10, Math.min(990, Math.round(z[1])))]);
  const ti = (turn && turn.i) || 0;
  const strokes = parts ? [mk(parts[ti % parts.length]), mk(parts[(ti + 3) % parts.length])] : [];
  let i = 0;
  const step = () => {
    if (i >= strokes.length) { send({ t: 'drawdone' }); LOG('drew parts of ' + (you.subject ? you.subject.en : '(imposter:' + (you.cat && you.cat.en) + ')') + ', drawdone'); return; }
    const pts = strokes[i];
    send({ t: 's0', c: 0, s: 6, x: pts[0][0], y: pts[0][1] });
    for (let k = 1; k < pts.length; k += 12) send({ t: 's1', pts: pts.slice(k, k + 12) });
    i++; setTimeout(step, 200);
  };
  step();
}

function onState(m) {
  const prevPhase = phase;
  phase = m.phase; players = m.players || []; turn = m.turn || null; you = m.you || {};
  if (m.wc) wcLetter = m.wc.letter;
  if (m.math) mathQ = m.math.q;
  if (m.code) roomCode = m.code;

  // greet newly joined humans
  for (const p of humans()) {
    if (p.id !== myId && !greeted.has(p.id)) {
      greeted.add(p.id);
      setTimeout(() => send({ t: 'chat', text: 'أهلا ' + p.name + '! 👋' }), 800);
      LOG('human joined: ' + p.name);
    }
  }

  if (phase === 'lobby') {
    drawnTurn = -1;
    if (humans().length >= 2 && !lobbyStartTimer) {
      LOG('2+ humans in lobby, starting in 12s');
      lobbyStartTimer = setTimeout(() => {
        lobbyStartTimer = null;
        if (humans().length >= 2 && phase === 'lobby') { send({ t: 'start' }); LOG('sent start'); }
      }, 12000);
    }
    if (humans().length < 2 && lobbyStartTimer) { clearTimeout(lobbyStartTimer); lobbyStartTimer = null; LOG('start cancelled, human left'); }
  }
  if (phase !== prevPhase) { LOG('phase ' + prevPhase + ' -> ' + phase); readySent = voteSent = wcSent = mathSent = quizSent = guessSent = defSent = false; }

  if (phase === 'draw' && turn && turn.drawer === myId && drawnTurn !== turn.i + (m.round || 0) * 100) {
    drawnTurn = turn.i + (m.round || 0) * 100;
    setTimeout(drawSmiley, 1500);
  }
  if (phase === 'wc' && !wcSent && me() && !(m.wc && m.wc.sent)) {
    wcSent = true;
    const L = (wcLetter || 's');
    const w = WC_EN[L.toLowerCase()] || WC_AR[L] || 'sun';
    setTimeout(() => send({ t: 'wc', text: w }), 2000);
  }
  if (phase === 'math' && !mathSent && mathQ && !(m.math && m.math.sent)) {
    mathSent = true;
    const expr = String(mathQ).replace(/[x×]/g, '*').replace(/÷/g, '/');
    if (/^[\d+\-*/(). ]+$/.test(expr)) {
      try { const a = String(Function('return (' + expr + ')')()); setTimeout(() => send({ t: 'math', text: a }), 1500 + Math.random() * 2500); } catch {}
    }
  }
  if (phase === 'quiz' && !quizSent && !(m.quiz && m.quiz.sent)) { quizSent = true; setTimeout(() => send({ t: 'quiz', text: 'yes' }), 2500); }
  if (phase === 'discuss' && !readySent) { readySent = true; setTimeout(() => send({ t: 'ready' }), 5000); }
  if ((phase === 'vote' || phase === 'runoff') && !voteSent && me() && !me().out) {
    voteSent = true;
    const cands = players.filter(p => p.id !== myId && !p.out && p.conn);
    const bots = cands.filter(p => p.bot);
    const pick = (bots.length ? bots : cands)[Math.floor(Math.random() * (bots.length ? bots.length : cands.length))];
    if (pick) setTimeout(() => { send({ t: 'vote', target: pick.id }); LOG('voted ' + pick.name); }, 4000 + Math.random() * 3000);
  }
  if (phase === 'defense' && m.accused === myId && !defSent) {
    defSent = true;
    setTimeout(() => send({ t: 'defense', text: 'I drew my part, I swear! 🎨' }), 1500);
    setTimeout(() => send({ t: 'defdone' }), 4000);
  }
  if (phase === 'guess' && you.role === 'imposter' && !guessSent) {
    guessSent = true;
    const g = (you.hint && (you.hint.en || you.hint.ar)) || 'cat';
    setTimeout(() => send({ t: 'guess', text: String(g).slice(0, 40) }), 3000);
  }
  if (phase === 'result' && !resultTimer) {
    resultTimer = setTimeout(() => {
      resultTimer = null;
      if (phase === 'result' && humans().length >= 2) { send({ t: 'start' }); LOG('restarted after result'); }
    }, 15000);
  }
}

function onMsg(m) {
  if (m.t === 'authok') {
    LOG('authok as ' + (m.profile && m.profile.user));
    fs.writeFileSync('/tmp/instinct-tok', m.tok, { mode: 0o600 });
    if (!roomCode) send({ t: 'create', maxP: 6, drawSecs: 20, discSecs: 180 });
    else send({ t: 'rejoin', code: roomCode, token: myToken, name: USER, av: 0 });
    return;
  }
  if (m.t === 'autherr') { LOG('AUTHERR ' + m.m); return; }
  if (m.t === 'joined') {
    myId = m.id; myToken = m.token; roomCode = m.code;
    fs.writeFileSync(CODE_FILE, roomCode + '\n');
    fs.writeFileSync(ROOMFILE, JSON.stringify({ code: roomCode, token: myToken }));
    LOG('JOINED room ' + roomCode + ' as id ' + myId);
    setTimeout(() => send({ t: 'bots', n: 4 }), 600);
    return;
  }
  if (m.t === 'state') return onState(m);
  if (m.t === 'chat' && m.from && m.from !== myId) {
    const tx = (m.text || '').toLowerCase();
    const fromP = players.find(p => p.id === m.from);
    if (fromP && !fromP.bot && phase === 'lobby' && /^(start|go|ابدأ|ابدء|ابدا|يلا|بدا)/.test(tx.trim())) {
      if (lobbyStartTimer) { clearTimeout(lobbyStartTimer); lobbyStartTimer = null; }
      if (humans().length >= 2) { send({ t: 'start' }); LOG('start requested by ' + fromP.name); }
    }
    return;
  }
  if (m.t === 'err') {
    LOG('ERR ' + m.m);
    if (m.m === 'norejoin' && roomCode) { myToken = null; LOG('rejoin failed, trying join-by-code ' + roomCode); return setTimeout(() => send({ t: 'join', code: roomCode, name: USER, av: 0 }), 400); }
    if (m.m === 'norejoin' || m.m === 'noroom' || m.m === 'full') { roomCode = null; myToken = null; try { fs.unlinkSync(CODE_FILE); fs.unlinkSync(ROOMFILE); } catch {} setTimeout(() => send({ t: 'create', maxP: 6, drawSecs: 20, discSecs: 180 }), 500); }
    return;
  }
}

function connect() {
  if (stopped) return;
  ws = new WS(BASE);
  ws.on('open', () => { LOG('connected'); lastMsg = Date.now(); send({ t: 'login', user: USER, pass: PASS }); });
  ws.on('message', d => { lastMsg = Date.now(); try { onMsg(JSON.parse(d)); } catch {} });
  ws.on('error', e => LOG('ws error ' + e.message));
  ws.on('close', () => { LOG('closed; reconnecting in 1s'); if (!stopped) setTimeout(connect, 1000); });
}

process.on('SIGTERM', () => { stopped = true; try { ws && ws.terminate(); } catch {} setTimeout(() => process.exit(0), 300); });
const iv = setInterval(() => { if (ws && ws.readyState === 1) send({ t: 'ping' }); }, 15000);
const wd = setInterval(() => { if (ws && ws.readyState === 1 && Date.now() - lastMsg > 28000) { LOG('watchdog: server silent 28s, forcing reconnect'); try { ws.terminate(); } catch {} } }, 10000);
wd.unref();
iv.unref();
connect();
LOG('bot starting as ' + USER);
