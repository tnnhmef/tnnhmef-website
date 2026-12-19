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
