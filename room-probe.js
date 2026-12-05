// Room-death probe: creates a private room on the live server, then every 15s
// checks (via exact-code searchroom) whether the room still exists. Logs timing.
const fs = require('fs');
const WebSocket = require('/tmp/wdt/node_modules/ws');
const BASE = 'wss://who-drew-that.onrender.com';
const [USER, PASS] = fs.readFileSync('/tmp/instinct-cred', 'utf8').split('\n').map(s => s.trim());
const LOG = m => console.log(new Date().toISOString(), m);
let ws, code = null, lastMsg = Date.now(), dead = null;
function connect() {
  ws = new WebSocket(BASE);
  ws.on('open', () => { LOG('connected'); send({ t: 'login', user: USER, pass: PASS }); });
  ws.on('message', d => {
    lastMsg = Date.now();
    let m; try { m = JSON.parse(d); } catch { return; }
    if (m.t === 'authok') { LOG('authok'); send({ t: 'create', maxP: 4 }); }
    else if (m.t === 'joined') { code = m.code; dead = null; LOG('JOINED room ' + code); }
    else if (m.t === 'searchres') {
      const found = code && m.list.some(x => x.code === code);
      if (code && !found && !dead) { dead = Date.now(); LOG('ROOM ' + code + ' GONE from rooms map'); }
    }
    else if (m.t === 'err') LOG('ERR ' + m.m);
  });
  ws.on('close', (c) => { LOG('CLOSED code=' + c); if (!dead) setTimeout(connect, 1000); });
  ws.on('error', e => LOG('WSERR ' + e.message));
}
function send(o) { try { ws.send(JSON.stringify(o)); } catch {} }
setInterval(() => { if (ws && ws.readyState === 1) { send({ t: 'ping' }); if (code && !dead) send({ t: 'searchroom', q: code }); } }, 15000);
connect();
