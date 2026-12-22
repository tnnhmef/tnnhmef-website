from pathlib import Path
import re, json
root=Path('/mnt/data/tnnhmef_work')
p=root/'server.js'; s=p.read_text()
# Add nodemailer import
s=s.replace("const { URL } = require('node:url');", "const { URL } = require('node:url');\nconst nodemailer = require('nodemailer');")
# Insert recovery helpers before api
marker='async function api(req, res, pathname) {'
insert=r'''// Admin recovery codes are short-lived, single-use, rate-limited, and kept only in memory.
const adminRecoveryCodes = new Map();
function getAdminCredentials() {
  if (store.adminCredentials?.username && store.adminCredentials?.salt && store.adminCredentials?.passwordHash) return store.adminCredentials;
  if (process.env.ADMIN_USERNAME && process.env.ADMIN_SALT && process.env.ADMIN_PASSWORD_HASH) return { username: process.env.ADMIN_USERNAME, salt: process.env.ADMIN_SALT, passwordHash: process.env.ADMIN_PASSWORD_HASH };
  if (fs.existsSync(ADMIN_FILE)) return JSON.parse(fs.readFileSync(ADMIN_FILE, 'utf8'));
  return null;
}
function recoveryMailConfig() {
  const user = process.env.EMAIL_USER || process.env.ADMIN_RECOVERY_EMAIL;
  const pass = process.env.EMAIL_APP_PASSWORD;
  const to = process.env.ADMIN_RECOVERY_EMAIL;
  return { user, pass, to, configured: Boolean(user && pass && to) };
}
async function sendAdminRecoveryCode(to, code, action) {
  const cfg = recoveryMailConfig();
  if (!cfg.configured) throw new Error('Email OTP அமைக்கப்படவில்லை. Render Environment-ல் EMAIL_USER, EMAIL_APP_PASSWORD, ADMIN_RECOVERY_EMAIL அமைக்கவும்.');
  const transporter = nodemailer.createTransport({ service: 'gmail', auth: { user: cfg.user, pass: cfg.pass } });
  await transporter.sendMail({
    from: `TN NHMEF Admin Recovery <${cfg.user}>`, to,
    subject: 'TN NHMEF Admin Account Verification Code',
    text: `TN NHMEF Admin ${action === 'username' ? 'User ID recovery' : 'Password reset'} verification code: ${code}\n\nThis code expires in 10 minutes. If you did not request this, ignore this email.`,
  });
}
function getCurrentAdmin() { return getAdminCredentials(); }

'''
s=s.replace(marker,insert+marker)
# Insert recovery routes before admin login
needle="  if (req.method === 'POST' && pathname === '/api/admin/login') {"
routes=r'''  if (req.method === 'POST' && pathname === '/api/admin/recovery/request') {
    if (!checkOrigin(req)) return fail(res, 403, 'பாதுகாப்பு சரிபார்ப்பு தோல்வியடைந்தது.');
    if (!rateLimit(req, 'admin-recovery-request', 3, 15 * 60 * 1000)) return fail(res, 429, 'பலமுறை முயற்சி செய்யப்பட்டுள்ளது. 15 நிமிடங்கள் கழித்து முயற்சிக்கவும்.');
    const b = await readBody(req); const action = clean(b.action, 20);
    if (!['username','password'].includes(action)) return fail(res, 400, 'சரியான recovery வகையைத் தேர்வு செய்யவும்.');
    const admin = getCurrentAdmin(); const cfg = recoveryMailConfig();
    if (!admin || !cfg.configured) return fail(res, 503, 'Admin recovery email அமைக்கப்படவில்லை. Render Environment அமைப்புகளைச் சரிபார்க்கவும்.');
    const code = String(crypto.randomInt(100000, 1000000));
    const key = crypto.randomBytes(24).toString('hex');
    try { await sendAdminRecoveryCode(cfg.to, code, action); }
    catch (error) { console.error('Admin recovery email failed:', error.message); return fail(res, 502, 'OTP மின்னஞ்சல் அனுப்ப முடியவில்லை. Gmail App Password மற்றும் Render அமைப்புகளைச் சரிபார்க்கவும்.'); }
    adminRecoveryCodes.set(key, { codeHash: crypto.createHash('sha256').update(code).digest('hex'), action, expiresAt: Date.now() + 10 * 60 * 1000, attempts: 0 });
    return json(res, 200, { ok: true, recoveryKey: key, message: 'OTP உங்கள் நிர்வாகி மின்னஞ்சலுக்கு அனுப்பப்பட்டது. 10 நிமிடங்களுக்குள் பயன்படுத்தவும்.' });
  }
  if (req.method === 'POST' && pathname === '/api/admin/recovery/verify') {
    if (!checkOrigin(req)) return fail(res, 403, 'பாதுகாப்பு சரிபார்ப்பு தோல்வியடைந்தது.');
    if (!rateLimit(req, 'admin-recovery-verify', 6, 15 * 60 * 1000)) return fail(res, 429, 'பலமுறை முயற்சி. சிறிது நேரம் கழித்து முயற்சிக்கவும்.');
    const b = await readBody(req); const key = clean(b.recoveryKey, 100); const code = clean(b.code, 6);
    const entry = adminRecoveryCodes.get(key);
    if (!entry || entry.expiresAt < Date.now() || entry.attempts >= 5) { adminRecoveryCodes.delete(key); return fail(res, 400, 'OTP காலாவதியானது அல்லது தவறானது. புதிய OTP பெறவும்.'); }
    entry.attempts++;
    const supplied = crypto.createHash('sha256').update(code).digest('hex');
    const a = Buffer.from(supplied, 'hex'); const expected = Buffer.from(entry.codeHash, 'hex');
    if (!/^\d{6}$/.test(code) || !crypto.timingSafeEqual(a, expected)) return fail(res, 400, 'OTP தவறானது. மீண்டும் சரிபார்க்கவும்.');
    const admin = getCurrentAdmin();
    if (!admin) { adminRecoveryCodes.delete(key); return fail(res, 503, 'Admin கணக்கு கிடைக்கவில்லை.'); }
    if (entry.action === 'username') {
      adminRecoveryCodes.delete(key);
      return json(res, 200, { ok: true, action: 'username', username: admin.username, message: 'உங்கள் Admin User ID சரிபார்க்கப்பட்டது.' });
    }
    const password = String(b.newPassword || '');
    if (password.length < 8 || password.length > 128) return fail(res, 400, 'புதிய கடவுச்சொல் குறைந்தது 8 எழுத்துகள் இருக்க வேண்டும்.');
    const hashed = await hashPassword(password);
    store.adminCredentials = { username: admin.username, salt: hashed.salt, passwordHash: hashed.hash };
    await persist();
    adminRecoveryCodes.delete(key);
    for (const [token, session] of sessions.entries()) if (session.role === 'admin') sessions.delete(token);
    return json(res, 200, { ok: true, action: 'password', message: 'புதிய Admin Password அமைக்கப்பட்டது. மீண்டும் Login செய்யவும்.' });
  }

'''
s=s.replace(needle,routes+needle)
# Replace inline admin selection with helper
old="""    let admin = null;
    if (process.env.ADMIN_USERNAME && process.env.ADMIN_SALT && process.env.ADMIN_PASSWORD_HASH) admin = { username: process.env.ADMIN_USERNAME, salt: process.env.ADMIN_SALT, passwordHash: process.env.ADMIN_PASSWORD_HASH };
    else if (fs.existsSync(ADMIN_FILE)) admin = JSON.parse(fs.readFileSync(ADMIN_FILE, 'utf8'));"""
s=s.replace(old,"    const admin = getCurrentAdmin();")
p.write_text(s)

# HTML add recovery UI block after login form, before message
p=root/'admin-login.html'; h=p.read_text()
needle='<div class="message" id="message" role="status"></div>'
recovery='''<div class="admin-recovery" style="margin-top:16px;display:grid;gap:10px"><div style="display:flex;gap:14px;flex-wrap:wrap"><button class="auth-back" type="button" id="forgotUsername">Forgot User ID?</button><button class="auth-back" type="button" id="forgotPassword">Forgot Password?</button></div><section id="recoveryPanel" hidden style="border:1px solid #d8e0e8;border-radius:12px;padding:14px"><h2 id="recoveryTitle" style="font-size:18px;margin:0 0 8px">Admin Recovery</h2><p id="recoveryHint" class="auth-intro">OTP உங்கள் நிர்வாகி மின்னஞ்சலுக்கு அனுப்பப்படும்.</p><button class="btn btn-primary btn-full" id="sendRecoveryOtp" type="button">OTP அனுப்பு</button><form id="recoveryVerifyForm" class="auth-form" hidden style="margin-top:12px"><label class="field">Email OTP<input id="recoveryCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required></label><label class="field" id="newPasswordWrap" hidden>புதிய கடவுச்சொல்<input id="newAdminPassword" type="password" minlength="8" autocomplete="new-password"></label><button class="btn btn-primary btn-full" type="submit">சரிபார்த்து தொடரவும்</button></form><div id="recoveryMessage" class="message" role="status"></div></section></div>'''
h=h.replace(needle,needle+recovery)
p.write_text(h)

# JS add flow
p=root/'admin-login.js'; j=p.read_text()
j += r'''

const recoveryPanel = document.querySelector('#recoveryPanel');
const recoveryTitle = document.querySelector('#recoveryTitle');
const recoveryHint = document.querySelector('#recoveryHint');
const recoveryMessage = document.querySelector('#recoveryMessage');
const sendRecoveryOtp = document.querySelector('#sendRecoveryOtp');
const recoveryForm = document.querySelector('#recoveryVerifyForm');
const newPasswordWrap = document.querySelector('#newPasswordWrap');
let recoveryAction = '';
let recoveryKey = '';
function showRecoveryMessage(text, ok = false) {
  recoveryMessage.textContent = text; recoveryMessage.style.display = 'block';
  recoveryMessage.style.background = ok ? '#edf8f0' : '#fff0ef';
  recoveryMessage.style.color = ok ? '#176b35' : '#9e2d26';
}
function openRecovery(action) {
  recoveryAction = action; recoveryKey = '';
  recoveryPanel.hidden = false; recoveryForm.hidden = true;
  newPasswordWrap.hidden = action !== 'password';
  document.querySelector('#newAdminPassword').required = action === 'password';
  recoveryTitle.textContent = action === 'username' ? 'Forgot User ID' : 'Forgot Password';
  recoveryHint.textContent = 'OTP உங்கள் நிர்வாகி மின்னஞ்சலுக்கு அனுப்பப்படும்.';
  sendRecoveryOtp.hidden = false; recoveryMessage.style.display = 'none';
}
document.querySelector('#forgotUsername').addEventListener('click', () => openRecovery('username'));
document.querySelector('#forgotPassword').addEventListener('click', () => openRecovery('password'));
sendRecoveryOtp.addEventListener('click', async () => {
  sendRecoveryOtp.disabled = true;
  try {
    const r = await fetch('/api/admin/recovery/request', { method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'}, body:JSON.stringify({action:recoveryAction}) });
    const data = await r.json(); if (!r.ok) throw new Error(data.message || 'OTP அனுப்ப முடியவில்லை.');
    recoveryKey = data.recoveryKey; recoveryForm.hidden = false; sendRecoveryOtp.hidden = true;
    showRecoveryMessage(data.message, true);
  } catch (err) { showRecoveryMessage(err.message); }
  finally { sendRecoveryOtp.disabled = false; }
});
recoveryForm.addEventListener('submit', async e => {
  e.preventDefault(); const submit = recoveryForm.querySelector('button[type="submit"]'); submit.disabled = true;
  try {
    const payload = { recoveryKey, code:document.querySelector('#recoveryCode').value };
    if (recoveryAction === 'password') payload.newPassword = document.querySelector('#newAdminPassword').value;
    const r = await fetch('/api/admin/recovery/verify', { method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload) });
    const data = await r.json(); if (!r.ok) throw new Error(data.message || 'சரிபார்ப்பு தோல்வி.');
    if (data.action === 'username') showRecoveryMessage(`உங்கள் Admin User ID: ${data.username}`, true);
    else { showRecoveryMessage(data.message, true); recoveryForm.hidden = true; }
  } catch (err) { showRecoveryMessage(err.message); }
  finally { submit.disabled = false; }
});
'''
p.write_text(j)

# package dependency
p=root/'package.json'; data=json.loads(p.read_text()); data['dependencies']['nodemailer']='^6.9.16'; p.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
# env example
p=root/'.env.example'; e=p.read_text(); e += '\n# Admin account recovery via Gmail SMTP (App Password; never use your normal Gmail password)\nADMIN_RECOVERY_EMAIL=your-admin-email@gmail.com\nEMAIL_USER=your-admin-email@gmail.com\nEMAIL_APP_PASSWORD=your-16-character-google-app-password\n'; p.write_text(e)
# README add instructions
p=root/'README_TAMIL.txt'; t=p.read_text(); t += '\n\nADMIN FORGOT USER ID / PASSWORD (GMAIL OTP)\nRender Environment-ல் ADMIN_RECOVERY_EMAIL, EMAIL_USER, EMAIL_APP_PASSWORD அமைக்கவும். EMAIL_APP_PASSWORD என்பது Google App Password; சாதாரண Gmail password அல்ல. npm install மூலம் nodemailer dependency நிறுவப்படும். OTP 10 நிமிடங்கள் மட்டுமே செல்லுபடியாகும். Password reset செய்தால் புதிய admin credentials PostgreSQL store-ல் பாதுகாப்பாக hash செய்து சேமிக்கப்படும்.\n'; p.write_text(t)
