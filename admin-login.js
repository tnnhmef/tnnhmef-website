'use strict';
const form = document.querySelector('#loginForm'); const msg = document.querySelector('#message'); const btn = document.querySelector('#submit');
form.addEventListener('submit', async e => {
  e.preventDefault(); msg.style.display = 'none'; btn.disabled = true;
  try {
    const body = Object.fromEntries(new FormData(form).entries());
    const r = await fetch('/api/admin/login', { method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) });
    const data = await r.json(); if (!r.ok) throw new Error(data.message || 'Login தோல்வி.');
    sessionStorage.setItem('tnnhmef_admin_csrf', data.csrf); location.href = 'admin-dashboard.html';
  } catch (err) { msg.textContent = err.message; msg.style.display = 'block'; msg.style.background = '#fff0ef'; msg.style.color = '#9e2d26'; }
  finally { btn.disabled = false; }
});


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
