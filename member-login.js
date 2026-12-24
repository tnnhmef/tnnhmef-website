'use strict';
const form = document.querySelector('#loginForm'); const msg = document.querySelector('#message'); const btn = document.querySelector('#submit');
if (new URLSearchParams(location.search).get('registered') === '1') { msg.textContent = 'உங்கள் விண்ணப்பம் வெற்றிகரமாகப் பெறப்பட்டது. நிர்வாகம் கட்டணத்தைச் சரிபார்த்து ஒப்புதல் அளித்த பிறகு இங்கே உள்நுழையலாம்.'; msg.style.display = 'block'; msg.style.background = '#eaf7ef'; msg.style.color = '#17643a'; }
form.addEventListener('submit', async e => {
  e.preventDefault(); msg.style.display = 'none'; btn.disabled = true;
  try {
    const body = Object.fromEntries(new FormData(form).entries());
    const r = await fetch('/api/member/login', { method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) });
    const data = await r.json(); if (!r.ok) throw new Error(data.message || 'Login தோல்வி.');
    sessionStorage.setItem('tnnhmef_member_csrf', data.csrf); location.href = 'member-portal.html';
  } catch (err) { msg.textContent = err.message; msg.style.display = 'block'; msg.style.background = '#fff0ef'; msg.style.color = '#9e2d26'; }
  finally { btn.disabled = false; }
});

const showForgot = document.querySelector('#showForgot');
const forgotPanel = document.querySelector('#forgotPassword');
const recoveryMessage = document.querySelector('#recoveryMessage');
let recoveryKey = '';
function recoveryMsg(text, good=false) { recoveryMessage.textContent=text; recoveryMessage.style.display='block'; recoveryMessage.style.background=good?'#eaf7ef':'#fff0ef'; recoveryMessage.style.color=good?'#17643a':'#9e2d26'; }
showForgot?.addEventListener('click', e => { e.preventDefault(); forgotPanel.hidden = !forgotPanel.hidden; if (!forgotPanel.hidden) document.querySelector('#recoveryPhone').value = document.querySelector('#phone').value; });
document.querySelector('#sendRecoveryOtp')?.addEventListener('click', async () => {
  const phone=document.querySelector('#recoveryPhone').value.trim(); const button=document.querySelector('#sendRecoveryOtp');
  if (!/^[6-9]\d{9}$/.test(phone)) { recoveryMsg('சரியான 10 இலக்க மொபைல் எண்ணை உள்ளிடவும்.'); return; }
  button.disabled=true;
  try { const r=await fetch('/api/member/recovery/request',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone})}); const data=await r.json(); if(!r.ok) throw new Error(data.message||'OTP அனுப்ப முடியவில்லை.'); recoveryKey=data.recoveryKey||''; document.querySelector('#recoveryVerify').hidden=false; recoveryMsg(data.message, true); }
  catch(err){recoveryMsg(err.message);} finally{button.disabled=false;}
});
document.querySelector('#resetRecoveryPassword')?.addEventListener('click', async () => {
  const code=document.querySelector('#recoveryCode').value.trim(); const password=document.querySelector('#newRecoveryPassword').value; const confirm=document.querySelector('#confirmRecoveryPassword').value; const button=document.querySelector('#resetRecoveryPassword');
  if(password.length<8||password.length>128){recoveryMsg('புதிய கடவுச்சொல் குறைந்தது 8 எழுத்துகள் இருக்க வேண்டும்.');return;}
  if(password!==confirm){recoveryMsg('இரண்டு கடவுச்சொற்களும் ஒன்றாக இல்லை.');return;}
  button.disabled=true;
  try{const r=await fetch('/api/member/recovery/reset',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({recoveryKey,code,newPassword:password})});const data=await r.json();if(!r.ok)throw new Error(data.message||'Password மாற்ற முடியவில்லை.');recoveryMsg(data.message,true);document.querySelector('#recoveryVerify').hidden=true;document.querySelector('#recoveryCode').value='';document.querySelector('#newRecoveryPassword').value='';document.querySelector('#confirmRecoveryPassword').value='';recoveryKey='';}
  catch(err){recoveryMsg(err.message);}finally{button.disabled=false;}
});
