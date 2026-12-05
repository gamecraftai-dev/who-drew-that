// Outbound email via Brevo HTTP API (free tier, 300/day). Render free blocks SMTP ports,
// so an HTTP API is required. Without BREVO_API_KEY it FAILS CLOSED (no send, no code logged); only MAIL_DEV=1 (tests) logs codes.
const https = require('https');
const KEY = process.env.BREVO_API_KEY || '';
const FROM = process.env.MAIL_FROM || 'badar.el.hassnawi@gmail.com';
const FROMNAME = process.env.MAIL_FROM_NAME || 'Who Drew That?';
function sendMail(to, subject, text) {
  return new Promise(res => {
    if (!KEY && process.env.MAIL_DEV !== '1') { console.error('mail: BREVO_API_KEY missing, refusing to send'); return res({ ok: false, nokey: true }); }
    if (!KEY) { console.log('[MAIL-DEV] to=' + to + ' | ' + subject + ' | ' + text.replace(/\n/g, ' / ')); return res({ ok: true, dev: true }); }
    const body = JSON.stringify({ sender: { email: FROM, name: FROMNAME }, to: [{ email: to }], subject, textContent: text });
    const rq = https.request({ hostname: 'api.brevo.com', path: '/v3/smtp/email', method: 'POST', headers: { 'api-key': KEY, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, r => {
      let b = ''; r.on('data', c => b += c); r.on('end', () => { if (r.statusCode >= 300) console.error('brevo', r.statusCode, b.slice(0, 200)); res({ ok: r.statusCode < 300, s: r.statusCode }); });
    });
    rq.on('error', e => { console.error('mail', e.message); res({ ok: false }); });
    rq.write(body); rq.end();
  });
}
const sendCode = (to, code, kind) => sendMail(to,
  kind === 'reset' ? 'Who Drew That? - password reset code' : 'Who Drew That? - your verification code',
  'Your code is: ' + code + '\n\nIt expires in 10 minutes. If you did not ask for this, ignore this email.\n\n- Who Drew That?');
const sendRedemption = (line) => sendMail(process.env.ADMIN_MAIL || 'badar.el.hassnawi@gmail.com', 'Who Drew That? - new redemption request', line);
module.exports = { sendMail, sendCode, sendRedemption };
