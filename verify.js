'use strict';
const id = new URLSearchParams(location.search).get('id') || '';
const host = document.getElementById('verifyResult');
let lastRevision = '';
let verifyBusy = false;
const validId = /^(?:TNHMEF|TNNHMEF)\d+$/i.test(id);

async function loadVerification() {
  if (!validId || verifyBusy || document.visibilityState !== 'visible') return;
  verifyBusy = true;
  try {
    const response = await fetch('/api/verify/' + encodeURIComponent(id), { cache: 'no-store' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'சரிபார்க்க முடியவில்லை.');
    host.replaceChildren();
    const heading = document.createElement('h2');
    heading.textContent = data.active ? 'செயலில் உள்ள உறுப்பினர்' : 'உறுப்பினர் அட்டை தற்போது செயலில் இல்லை';
    const member = document.createElement('p'); member.textContent = 'Member ID: ' + data.memberNumber;
    const name = document.createElement('p'); name.textContent = 'பெயர்: ' + data.name;
    const district = document.createElement('p'); district.textContent = 'மாவட்டம்: ' + data.district;
    const updated = document.createElement('small'); updated.textContent = 'கடைசியாகச் சரிபார்த்த நேரம்: ' + new Date().toLocaleTimeString('ta-IN');
    host.append(heading, member, name, district, updated);
    host.dataset.loaded = 'true';
  } catch (error) {
    if (!host.dataset.loaded) host.textContent = error.message;
  } finally { verifyBusy = false; }
}

async function checkVerificationUpdates() {
  if (!validId || document.visibilityState !== 'visible') return;
  try {
    const response = await fetch('/api/public/revision', { cache: 'no-store' });
    if (!response.ok) return;
    const state = await response.json();
    if (!lastRevision) lastRevision = state.revision || '';
    else if (state.revision && state.revision !== lastRevision) {
      lastRevision = state.revision;
      await loadVerification();
    }
  } catch { /* Retry on the next check without interrupting verification. */ }
}

if (!validId) host.textContent = 'சரியான Member ID இல்லை.';
else {
  loadVerification().then(checkVerificationUpdates);
  setInterval(checkVerificationUpdates, 10000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { loadVerification(); checkVerificationUpdates(); }
  });
  window.addEventListener('pageshow', () => { loadVerification(); checkVerificationUpdates(); });
}
