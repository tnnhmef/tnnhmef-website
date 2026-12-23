'use strict';
const csrf = sessionStorage.getItem('tnnhmef_member_csrf');
if (!csrf) location.replace('member-login.html');
const $ = s => document.querySelector(s);
let directory = [];
let currentMember = null;
let currentPayments = [];

function showMessage(text, good = false) {
  const el = $('#message');
  el.textContent = text;
  el.style.display = 'block';
  el.style.background = good ? '#e6f6ec' : '#ffefee';
  el.style.color = good ? '#17643a' : '#9d2c25';
}
async function api(url, options = {}) {
  const r = await fetch(url, { credentials: 'same-origin', ...options, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, ...(options.headers || {}) } });
  let data;
  try { data = await r.json(); } catch { data = {}; }
  if (r.status === 401) {
    sessionStorage.removeItem('tnnhmef_member_csrf');
    location.replace('member-login.html');
    throw new Error('Session முடிந்தது. மீண்டும் Login செய்யவும்.');
  }
  if (!r.ok) throw new Error(data.message || 'செயல்பாடு தோல்வியடைந்தது.');
  return data;
}
const date = v => v ? new Date(v).toLocaleDateString('ta-IN') : '—';
function text(parent, tag, value, className = '') {
  const el = document.createElement(tag);
  el.textContent = value ?? '';
  if (className) el.className = className;
  parent.appendChild(el);
  return el;
}
function addField(parent, label, value) {
  const box = document.createElement('div'); box.className = 'kv';
  text(box, 'small', label); text(box, 'strong', value || '—'); parent.appendChild(box);
}
async function loadDirectory() {
  const rows = $('#directoryRows'); rows.replaceChildren();
  try {
    const d = await api('/api/member/directory'); directory = d.members;
    const district = $('#districtFilter');
    const existing = new Set([...district.options].map(o => o.value));
    [...new Set(directory.map(m => m.district))].sort().forEach(v => { if (!existing.has(v)) district.add(new Option(v, v)); });
    renderDirectory();
  } catch (e) {
    const tr = rows.insertRow(); const td = tr.insertCell(); td.colSpan = 3; td.textContent = e.message;
  }
}
function renderDirectory() {
  const query = $('#search').value.trim().toLocaleLowerCase();
  const district = $('#districtFilter').value;
  const filtered = directory.filter(m => (!district || m.district === district) && (!query || [m.name, m.memberNumber, m.district].join(' ').toLocaleLowerCase().includes(query)));
  const rows = $('#directoryRows'); rows.replaceChildren();
  if (!filtered.length) {
    const tr = rows.insertRow(); const td = tr.insertCell(); td.colSpan = 3;
    td.textContent = 'பட்டியலில் காட்ட அனுமதி வழங்கிய உறுப்பினர்கள் இல்லை அல்லது தேடலுக்கு பொருத்தமானவர் இல்லை.';
    return;
  }
  filtered.forEach(m => {
    const tr = rows.insertRow();
    [m.memberNumber, m.name, m.district].forEach(v => { const td = tr.insertCell(); td.textContent = v || '—'; });
  });
}
function renderHistory(member, history) {
  const rows = $('#renewalHistoryRows'); rows.replaceChildren();
  const entries = [{ createdAt: member.createdAt, label: 'உறுப்பினர் பதிவு', amount: member.paidAmount, status: member.status }, ...history.map(r => ({ createdAt: r.createdAt, label: '4 மாத அட்டை Renewal', amount: r.amount, status: r.status })), ...(currentPayments || []).map(p => ({ createdAt:p.createdAt, label:p.type === 'monthly_100' ? `மாதாந்திர கட்டணம் ${p.monthKey || ''}` : p.type, amount:p.amount, status:p.status }))];
  entries.sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt));
  if (!entries.length) { const tr = rows.insertRow(); const td = tr.insertCell(); td.colSpan = 4; td.textContent = 'கட்டண வரலாறு இல்லை.'; return; }
  entries.forEach(item => {
    const tr = rows.insertRow();
    const status = item.status === 'approved' ? 'அங்கீகரிக்கப்பட்டது' : item.status === 'rejected' ? 'நிராகரிக்கப்பட்டது' : item.status === 'pending' ? 'நிலுவை' : item.status;
    [date(item.createdAt), item.label, `₹${item.amount}`, status].forEach(v => { const td = tr.insertCell(); td.textContent = v; });
  });
}
function renderCard(member, active) {
  const card = $('#digitalCard'); card.replaceChildren();
  if (!active) { text(card, 'div', 'அங்கீகரிக்கப்பட்ட, செல்லுபடியாகும் 4 மாத அட்டை கிடைத்த பிறகு இங்கு டிஜிட்டல் அட்டை காண்பிக்கப்படும்.', 'tiny'); return; }
  const wrap = document.createElement('div'); wrap.className = 'card-id';
  const head = document.createElement('div'); head.className = 'card-head';
  const img = document.createElement('img'); img.src = 'logo.jpg'; img.alt = 'TN NHMEF Logo';
  const title = document.createElement('div'); text(title, 'strong', 'தமிழ்நாடு NHM பணியாளர் கூட்டமைப்பு'); text(title, 'small', 'TN NHM EMPLOYEES FEDERATION');
  head.append(img, title); wrap.appendChild(head);
  text(wrap, 'div', member.name, 'card-name');
  const meta = document.createElement('div'); meta.className = 'card-meta';
  [['உறுப்பினர் எண்', member.memberNumber], ['மாவட்டம்', member.district], ['பணியிடம்', member.workplace], ['செல்லுபடியாகும் நாள்', date(member.cardExpiresAt)]].forEach(([label, value]) => {
    const item = document.createElement('div'); text(item, 'span', label); text(item, 'strong', value || '—'); meta.appendChild(item);
  });
  wrap.appendChild(meta); text(wrap, 'p', '4 மாத உறுப்பினர் அட்டை • TN NHMEF', 'tiny'); card.appendChild(wrap);
  const print = document.createElement('button'); print.className = 'btn secondary'; print.textContent = 'அட்டையை Print / Save PDF'; print.style.marginTop = '12px'; print.onclick = () => window.print(); card.appendChild(print);
}
async function saveDirectoryVisibility() {
  const input = $('#directoryVisibility'); const message = $('#directoryVisibilityMsg');
  input.disabled = true;
  try {
    const result = await api('/api/member/directory-visibility', { method: 'POST', body: JSON.stringify({ visible: input.checked }) });
    message.textContent = result.message;
    if (currentMember?.cardActive) await loadDirectory();
  } catch (e) {
    input.checked = !input.checked; message.textContent = e.message;
  } finally { input.disabled = false; }
}
async function load() {
  const data = await api('/api/member/me');
  const member = data.member; currentMember = member; currentPayments = data.paymentHistory || [];
  const monthlyPanel = $('#monthlyPaymentPanel'); if (monthlyPanel) monthlyPanel.style.display = (Number(member.paidAmount) === 100 && member.status === 'approved' && !data.monthlyAccessActive) ? 'block' : 'none';
  if(data.monthlyPaymentPending && $('#monthlyPayMessage')) { $('#monthlyPayMessage').textContent='இந்த மாதக் கட்டணம் நிர்வாகி சரிபார்ப்பில் உள்ளது. மீண்டும் சமர்ப்பிக்க வேண்டாம்.'; $('#monthlyPayButton').disabled=true; }
  ['cardPanel','renewalPanel','directoryPanel'].forEach(id=>{const el=document.getElementById(id);if(el && Number(member.paidAmount)===100) el.style.display='none';});
  const profilePanel = $('#profile')?.closest('.workspace-card'); if(profilePanel && Number(member.paidAmount)===100 && !data.monthlyAccessActive) profilePanel.style.display='none';
  const status = $('#statusBox'); status.className = 'status';
  if (Number(member.paidAmount) === 100 && !data.monthlyAccessActive) { status.classList.add('bad'); status.textContent = 'இந்த மாத ₹100 கட்டணம் நிலுவையில் உள்ளது. கட்டணம் செலுத்தி நிர்வாக ஒப்புதல் பெற்ற பிறகு முழு உறுப்பினர் அணுகல் திறக்கப்படும்.'; }
  else if (member.status === 'pending') status.textContent = 'உங்கள் விண்ணப்பம் நிர்வாகி சரிபார்ப்பில் உள்ளது. உங்கள் மொபைல் எண் மற்றும் கடவுச்சொல் மூலம் Login செய்து விவரங்களைப் பார்க்கலாம்.';
  else if (member.status === 'rejected') { status.classList.add('bad'); status.textContent = 'உங்கள் விண்ணப்பம் நிராகரிக்கப்பட்டுள்ளது. விவரங்களுக்கு கூட்டமைப்பு நிர்வாகியைத் தொடர்புகொள்ளவும்.'; }
  else if (data.active) { status.classList.add('good'); status.textContent = `உங்கள் உறுப்பினர் அட்டை செயலில் உள்ளது. செல்லுபடியாகும் கடைசி நாள்: ${date(member.cardExpiresAt)}.`; }
  else status.textContent = member.paidAmount === 100 && !member.memberNumber ? '₹100 மாதாந்திர உறுப்பினர். Member ID அல்லது உறுப்பினர் அட்டை வழங்கப்படாது. ₹500 நலநிதி செலுத்தி நிர்வாக ஒப்புதல் பெற்றால் Member ID மற்றும் 4 மாத அட்டை கிடைக்கும்.' : 'உங்கள் பதிவு அங்கீகரிக்கப்பட்டுள்ளது. 4 மாத அட்டை தற்போது செயலில் இல்லை.';

  const profile = $('#profile'); profile.replaceChildren();
  addField(profile, 'உறுப்பினர் எண்', member.memberNumber || 'ஒதுக்கப்படவில்லை');
  addField(profile, 'முழுப் பெயர்', member.name); addField(profile, 'தந்தை / கணவர் பெயர்', member.fatherName); addField(profile, 'பிறந்த தேதி', member.dateOfBirth ? date(member.dateOfBirth) : '—'); addField(profile, 'பாலினம்', member.gender); addField(profile, 'முகவரி', member.address); addField(profile, 'மொபைல் எண்', member.phone);
  addField(profile, 'மாவட்டம்', member.district); addField(profile, 'பணிபுரியும் இடம்', member.workplace);
  addField(profile, 'பதவி / பணி', member.role); addField(profile, 'கணக்கு நிலை', member.status === 'pending' ? 'நிலுவை' : member.status === 'approved' ? 'அங்கீகரிக்கப்பட்டது' : 'நிராகரிக்கப்பட்டது');
  addField(profile, 'அட்டை செல்லுபடியாகும் நாள்', date(member.cardExpiresAt));
  renderCard(member, data.active);

  const renewButton = $('#renewButton');
  renewButton.disabled = Boolean(data.pendingRenewal || member.status !== 'approved' || !data.renewalEligible);
  if (data.pendingRenewal) renewButton.textContent = 'Renewal கோரிக்கை நிலுவையில் உள்ளது';
  else if (member.paidAmount === 100 && !member.memberNumber) { renewButton.textContent = '₹500 நலநிதி செலுத்தி Member ID / அட்டை பெற'; }
  else if (member.status !== 'approved') renewButton.textContent = 'முதலில் விண்ணப்ப அங்கீகாரம் தேவை';
  else if (!data.renewalEligible) renewButton.textContent = 'அட்டை காலாவதிக்கு 30 நாட்கள் முன் Renewal செய்யலாம்';
  else renewButton.textContent = 'Renewal கோரிக்கை அனுப்பு – ₹400';

  const visibility = $('#directoryVisibility'); visibility.checked = Boolean(member.directoryVisible); visibility.disabled = member.status !== 'approved';
  visibility.onchange = saveDirectoryVisibility;
  $('#directoryVisibilityMsg').textContent = member.directoryVisible ? 'உங்கள் பெயர் உறுப்பினர் பட்டியலில் காட்டப்படும்.' : 'உங்கள் பெயர் உறுப்பினர் பட்டியலில் காட்டப்படாது.';

  const notices = $('#notices'); notices.replaceChildren();
  if (!data.notices.length) text(notices, 'p', 'புதிய அறிவிப்புகள் இல்லை.');
  data.notices.forEach(n => { const item = document.createElement('div'); item.className = 'notice-item'; text(item, 'strong', n.title); text(item, 'p', n.body); text(item, 'small', date(n.createdAt)); notices.appendChild(item); });

  if (data.active) await loadDirectory();
  else { const rows = $('#directoryRows'); rows.replaceChildren(); const tr = rows.insertRow(); const td = tr.insertCell(); td.colSpan = 3; td.textContent = 'செயலில் உள்ள 4 மாத அட்டை கொண்ட உறுப்பினர்கள் மட்டுமே இந்தப் பட்டியலைப் பார்க்க முடியும்.'; }
  renderHistory(member, data.renewalHistory || []);
}
$('#search').addEventListener('input', renderDirectory);
$('#districtFilter').addEventListener('change', renderDirectory);
const monthlyForm = $('#monthlyPaymentForm'); if(monthlyForm) monthlyForm.addEventListener('submit', async e=>{e.preventDefault();const button=$('#monthlyPayButton');button.disabled=true;try{const d=await api('/api/member/monthly-payment',{method:'POST',body:JSON.stringify({txn:$('#monthlyTxn').value,monthKey:new Date(Date.now()+330*60*1000).toISOString().slice(0,7)})});$('#monthlyPayMessage').textContent=d.message;monthlyForm.reset();}catch(err){$('#monthlyPayMessage').textContent=err.message;}finally{button.disabled=false;}});
$('#renewForm').addEventListener('submit', async e => {
  e.preventDefault(); const button = $('#renewButton'); button.disabled = true;
  try { const d = await api('/api/member/renew', { method: 'POST', body: JSON.stringify({ txn: $('#txn').value }) }); showMessage(d.message, true); $('#renewForm').reset(); await load(); }
  catch (err) { showMessage(err.message); button.disabled = false; }
});
$('#logout').addEventListener('click', async () => {
  try { await api('/api/member/logout', { method: 'POST', body: '{}' }); } catch {}
  sessionStorage.removeItem('tnnhmef_member_csrf'); location.replace('member-login.html');
});
load().catch(e => showMessage(e.message));
