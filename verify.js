'use strict';
const id = new URLSearchParams(location.search).get('id') || '';
const host = document.getElementById('verifyResult');
const make = (tag, value, className) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = value == null || value === '' ? '—' : String(value);
  return node;
};
const formatDate = value => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('ta-IN', { day:'2-digit', month:'long', year:'numeric' }).format(date);
};
if (!host) {
  console.error('Verification result container is missing.');
} else if (!/^(?:TNHMEF|TNNHMEF)\d+$/i.test(id)) {
  host.textContent = 'சரியான Member ID இல்லை.';
} else {
  fetch('/api/verify/' + encodeURIComponent(id), { cache:'no-store' }).then(async response => {
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'சரிபார்க்க முடியவில்லை.');
    host.replaceChildren();
    const card = document.createElement('article');
    card.className = 'verify-member-card';
    const status = make('div', data.active ? 'செயலில் உள்ள உறுப்பினர் அட்டை' : 'உறுப்பினர் அட்டை காலாவதியானது', 'verify-status ' + (data.active ? 'is-active' : 'is-expired'));
    const top = document.createElement('div'); top.className = 'verify-profile';
    const photo = document.createElement('img');
    photo.className = 'verify-photo';
    photo.alt = 'உறுப்பினர் புகைப்படம்';
    photo.src = typeof data.photoData === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(data.photoData) ? data.photoData : '/logo.jpg';
    const identity = document.createElement('div'); identity.className = 'verify-identity';
    identity.append(make('h2', data.name), make('p', 'Member ID: ' + data.memberNumber, 'verify-id'));
    top.append(photo, identity);
    const details = document.createElement('dl'); details.className = 'verify-details';
    const rows = [
      ['மாவட்டம் / District', data.district],
      ['பணிபுரியும் இடம் / Workplace', data.workplace],
      ['அட்டை வழங்கிய நாள் / Card Issued', formatDate(data.cardIssuedAt)],
      ['செல்லுபடியாகும் கடைசி நாள் / Valid Until', formatDate(data.cardExpiresAt)],
      ['உறுப்பினர் நிலை / Status', data.active ? 'Active / செயலில்' : 'Expired / காலாவதி']
    ];
    rows.forEach(([label, value]) => { const wrap=document.createElement('div'); const dt=make('dt',label); const dd=make('dd',value); wrap.append(dt,dd); details.append(wrap); });
    card.append(status, top, details);
    const note = make('p', 'இந்த விவரங்கள் தற்போதைய உறுப்பினர் பதிவிலிருந்து பெறப்பட்டவை.', 'verify-note');
    host.append(card, note);
  }).catch(error => { host.textContent = error.message; });
}
