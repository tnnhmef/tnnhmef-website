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
