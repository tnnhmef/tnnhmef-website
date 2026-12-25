'use strict';
const csrf = sessionStorage.getItem('tnnhmef_member_csrf');
if (!csrf) location.replace('member-login.html');
const $ = s => document.querySelector(s);
let currentMember = null;
let currentPayments = [];
let memberRevision = '';
let memberLoading = false;
let memberReloadQueued = false;
let memberSyncBusy = false;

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
  const method = String(options.method || 'GET').toUpperCase();
  // Refresh the member profile, payment history, notices, card, finance and
  // gallery immediately after a successful write; no manual page refresh.
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !/\/logout(?:\?|$)/.test(url)) {
    clearTimeout(window.__tnnhmefMemberRefreshTimer);
    window.__tnnhmefMemberRefreshTimer = setTimeout(() => {
      if (document.visibilityState === 'visible') load().catch(e => showMessage(e.message));
    }, 0);
  }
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
async function loadMemberGallery(){
  const host=$('#memberGalleryAlbums');if(!host)return;
  const panel=$('#memberGalleryPanel');host.replaceChildren();
  try{
    const data=await api('/api/member/gallery');
    if(panel)panel.hidden=false;
    if(!data.albums.length){text(host,'p','நிர்வாகம் இன்னும் புகைப்பட ஆல்பங்களை வெளியிடவில்லை.','workspace-note');return;}
    data.albums.forEach(album=>{
      const card=document.createElement('article');card.className='member-gallery-album';
      text(card,'h3',album.title);text(card,'p',`${date(album.eventDate)}${album.district?' • '+album.district:''}`,'gallery-meta');
      const grid=document.createElement('div');grid.className='member-gallery-photos';
      album.photos.forEach((src,index)=>{const img=document.createElement('img');img.src=src;img.alt=`${album.title} – ${index+1}`;img.loading='lazy';img.addEventListener('click',()=>{const viewer=document.createElement('div');viewer.className='gallery-lightbox';const full=document.createElement('img');full.src=src;full.alt=img.alt;viewer.appendChild(full);viewer.addEventListener('click',()=>viewer.remove());document.body.appendChild(viewer);});grid.appendChild(img);});
      card.appendChild(grid);host.appendChild(card);
    });
  }catch(e){if(panel)panel.hidden=false;text(host,'p',e.message,'workspace-note');}
}

function renderHistory(member, history) {
  const rows = $('#renewalHistoryRows'); rows.replaceChildren();
  const payments = (currentPayments || []).map(p => ({
    createdAt: p.createdAt,
    label: p.type === 'new_member_100' ? 'புதிய உறுப்பினர் பதிவு' : p.type === 'welfare_500' ? 'நல நிதி – 4 மாதம்' : p.type === 'monthly_100' ? `மாதாந்திர கட்டணம் ${p.monthKey || ''}` : p.type === 'initial_500' ? 'முழு உறுப்பினர் பதிவு (பழைய திட்டம்)' : 'கட்டணம்',
    amount: p.amount,
    status: p.status
  }));
  const hasInitialRegistrationPayment = payments.some(p => p.label === 'முழு உறுப்பினர் பதிவு');
  const entries = [
    ...(!hasInitialRegistrationPayment ? [{ createdAt: member.createdAt, label: 'உறுப்பினர் பதிவு', amount: member.paidAmount, status: member.status }] : []),
    ...history.map(r => ({ createdAt: r.createdAt, label: r.type === 'card_monthly_100' ? 'உறுப்பினர் அட்டை மாத Renewal' : 'பழைய அட்டை Renewal', amount: r.amount, status: r.status })),
    ...payments
  ];
  entries.sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt));
  if (!entries.length) { const tr = rows.insertRow(); const td = tr.insertCell(); td.colSpan = 4; td.textContent = 'கட்டண வரலாறு இல்லை.'; return; }
  entries.forEach(item => {
    const tr = rows.insertRow();
    const status = item.status === 'approved' ? 'அங்கீகரிக்கப்பட்டது' : item.status === 'rejected' ? 'நிராகரிக்கப்பட்டது' : item.status === 'pending' ? 'நிலுவை' : item.status;
    [date(item.createdAt), item.label, `₹${item.amount}`, status].forEach(v => { const td = tr.insertCell(); td.textContent = v; });
  });
}
function cardStyles(){return `*{box-sizing:border-box}.tn-card{width:86mm;height:54mm;position:relative;overflow:hidden;border:1px solid #d5ad43;border-radius:3mm;background:linear-gradient(145deg,#fff 0%,#f7faff 70%,#e9f1fb 100%);color:#08285e;font-family:Arial,sans-serif;box-shadow:0 3px 14px #102b5020}.tn-card:before{content:"";position:absolute;left:0;right:0;top:0;height:17mm;background:linear-gradient(110deg,#061d52,#0b347f);border-bottom:1.2mm solid #e4b52e}.tn-card:after{content:"";position:absolute;left:0;right:0;bottom:0;height:2mm;background:linear-gradient(90deg,#08245f,#f2c13b,#08245f)}.tn-head{position:absolute;z-index:1;top:2mm;left:4mm;right:3mm;height:13mm;display:flex;align-items:center;gap:2.5mm;color:#fff}.tn-logo{width:12mm;height:12mm;object-fit:contain;background:#fff;border-radius:50%;padding:.4mm}.tn-title-ta{font-weight:800;font-size:8.2pt;line-height:1.25}.tn-title-en{font-weight:800;font-size:6.7pt;color:#ffd33e;margin-top:1mm}.tn-motto{font-size:4.5pt;color:#fff;text-align:center;letter-spacing:.7px;margin-top:.5mm}.tn-photo{position:absolute;left:4mm;top:20mm;width:19mm;height:23mm;object-fit:cover;border:1mm solid #e2b638;border-radius:2mm;background:#eaf3ff}.tn-details{position:absolute;left:26mm;top:20mm;width:39mm}.tn-card-label{font-size:5pt;color:#64748b;margin-top:1mm}.tn-card-name{font-size:9pt;font-weight:800;line-height:1.15;max-height:8mm;overflow:hidden;overflow-wrap:anywhere}.tn-card-id{font-size:8.2pt;font-weight:900;color:#0a2c70;overflow-wrap:anywhere}.tn-card-district{font-size:7.2pt;font-weight:800}.tn-qrbox{position:absolute;right:3mm;top:20mm;width:15mm;text-align:center;font-size:4.3pt;color:#233b63}.tn-qr{width:13mm;height:13mm;object-fit:contain;background:white;padding:.3mm}.tn-signs{position:absolute;left:26mm;right:3mm;bottom:3mm;display:flex;gap:4mm}.tn-sign{width:50%;border-top:.25mm solid #173a76;padding-top:.8mm;text-align:center;font-size:4.6pt;font-weight:700;color:#09285f}.tn-sign em{display:block;font-style:normal;font-size:3.8pt;font-weight:500;color:#50617c}.tn-card-tag{position:absolute;left:4mm;bottom:3.3mm;font-size:4.5pt;font-weight:800;color:#a77a0b;letter-spacing:.4px}`}
function cardMarkup(member){
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const verifyUrl=`${location.origin}/verify.html?id=${encodeURIComponent(member.memberNumber||'')}`;
  const qr=`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(verifyUrl)}`;
  const photo=member.photoData||`${location.origin}/logo.jpg`;
  return `<div class="tn-card"><header class="tn-head"><img class="tn-logo" src="${location.origin}/logo.jpg"><div><div class="tn-title-ta">தமிழ்நாடு NHM பணியாளர்கள் கூட்டமைப்பு</div><div class="tn-title-en">TAMIL NADU NHM EMPLOYEES FEDERATION</div><div class="tn-motto">UNITY&nbsp; • &nbsp;WELFARE&nbsp; • &nbsp;PROGRESS</div></div></header><img class="tn-photo" src="${photo}" alt="உறுப்பினர் புகைப்படம்"><section class="tn-details"><div class="tn-card-label">உறுப்பினர் பெயர் / MEMBER NAME</div><div class="tn-card-name">${esc(member.name)}</div><div class="tn-card-label">உறுப்பினர் எண் / MEMBER ID</div><div class="tn-card-id">${esc(member.memberNumber)}</div><div class="tn-card-label">மாவட்டம் / DISTRICT</div><div class="tn-card-district">${esc(member.district||'—')}</div></section><div class="tn-qrbox"><img class="tn-qr" src="${qr}" alt="QR"><div>QR சரிபார்ப்பு</div></div><div class="tn-card-tag">MEMBER ID CARD · TN NHMEF</div><footer class="tn-signs"><div class="tn-sign">மாநிலத் தலைவர்<em>STATE PRESIDENT</em></div><div class="tn-sign">மாநில பொதுச்செயலாளர்<em>STATE GENERAL SECRETARY</em></div></footer></div>`;
}
function renderCard(member, active) {
  const card = $('#digitalCard'); card.replaceChildren();
  if (!active) { text(card, 'div', 'Admin அங்கீகரித்த செயலில் உள்ள உறுப்பினர் அட்டை இங்கு காண்பிக்கப்படும்.', 'tiny'); return; }
  const style=document.createElement('style');style.textContent=cardStyles();card.appendChild(style);
  const holder=document.createElement('div');holder.innerHTML=cardMarkup(member);const rendered=holder.firstElementChild;rendered.classList.add('professional-id-card');card.appendChild(rendered);
  const print=document.createElement('button');print.className='btn secondary';print.textContent='உறுப்பினர் அட்டை PDF பதிவிறக்கம்';print.style.marginTop='12px';print.onclick=()=>printMemberCard(member);card.appendChild(print);
}
function printMemberCard(member){
  const w=window.open('','_blank');if(!w){showMessage('Pop-up அனுமதியைத் திறந்து மீண்டும் முயற்சிக்கவும்.');return;}
  w.document.write(`<!doctype html><html lang="ta"><meta charset="utf-8"><title>TN NHMEF ID Card</title><style>@page{size:86mm 54mm;margin:0}html,body{margin:0;padding:0;width:86mm;height:54mm}${cardStyles()}body{print-color-adjust:exact;-webkit-print-color-adjust:exact}.print-actions{position:fixed;top:10px;left:0;right:0;text-align:center}@media print{.print-actions{display:none}}</style>${cardMarkup(member)}<div class="print-actions"><button id="printNow" type="button">Print / Save PDF</button></div></html>`);w.document.close();
  const button=w.document.getElementById('printNow');if(button)button.addEventListener('click',()=>{w.focus();w.print();});
}

async function loadMemberFinanceSummary(){
  const panel=$('#memberFinancePanel'); if(!panel) return;
  try {
    const data=await api('/api/member/finance-summary');
    const money=v=>'₹'+Number(v||0).toLocaleString('en-IN',{maximumFractionDigits:2});
    $('#memberFinanceIncome').textContent=money(data.incomeTotal);
    $('#memberFinanceExpense').textContent=money(data.expenseTotal);
    $('#memberFinanceBalance').textContent=money(data.balance);
    $('#memberFinanceUpdated').textContent='கடைசியாகப் புதுப்பிக்கப்பட்டது: '+new Date(data.asOf).toLocaleString('ta-IN');
  } catch(err) {
    $('#memberFinanceUpdated').textContent=err.message || 'நிதி விவரங்களை இப்போது ஏற்ற முடியவில்லை.';
  }
}

async function load() {
  if (memberLoading) { memberReloadQueued = true; return; }
  memberLoading = true;
  try {
  const data = await api('/api/member/me');
  memberRevision = data.revision || memberRevision;
  const member = data.member; currentMember = member; currentPayments = data.paymentHistory || [];
  const monthlyPanel = $('#monthlyPaymentPanel'); if (monthlyPanel) monthlyPanel.style.display = 'none';
  if(data.monthlyPaymentPending && $('#monthlyPayMessage')) { $('#monthlyPayMessage').textContent='இந்த மாதக் கட்டணம் நிர்வாகி சரிபார்ப்பில் உள்ளது. மீண்டும் சமர்ப்பிக்க வேண்டாம்.'; $('#monthlyPayButton').disabled=true; }
  else if ($('#monthlyPayButton')) { $('#monthlyPayButton').disabled=false; if ($('#monthlyPayMessage')) $('#monthlyPayMessage').textContent=''; }
  
  const profilePanel = $('#profile')?.closest('.workspace-card'); 
  const status = $('#statusBox'); status.className = 'status';
  if (member.status === 'approved' && !data.active) { status.classList.add('bad'); status.textContent = 'உங்கள் உறுப்பினர் அட்டை Renewal நிலுவையில் உள்ளது. ₹100 செலுத்தி Admin Approval பெறவும்.'; }
  else if (member.status === 'pending') status.textContent = 'உங்கள் ₹100 பதிவு விண்ணப்பம் Admin சரிபார்ப்பில் உள்ளது. Approval கிடைத்ததும் Member ID மற்றும் அட்டை வழங்கப்படும்.';
  else if (member.status === 'rejected') { status.classList.add('bad'); status.textContent = 'உங்கள் விண்ணப்பம் நிராகரிக்கப்பட்டுள்ளது. விவரங்களுக்கு கூட்டமைப்பு நிர்வாகியைத் தொடர்புகொள்ளவும்.'; }
  else if (data.active) { status.classList.add('good'); status.textContent = `உங்கள் உறுப்பினர் அட்டை செயலில் உள்ளது. செல்லுபடியாகும் கடைசி நாள்: ${date(member.cardExpiresAt)}.`; }
  else status.textContent = 'உங்கள் பதிவு அங்கீகரிக்கப்பட்டுள்ளது. உறுப்பினர் அட்டை Renewal செய்யவும்.';

  const profile = $('#profile'); profile.replaceChildren();
  addField(profile, 'உறுப்பினர் எண்', member.memberNumber || 'ஒதுக்கப்படவில்லை');
  addField(profile, 'முழுப் பெயர்', member.name); addField(profile, 'தந்தை / கணவர் பெயர்', member.fatherName); addField(profile, 'பிறந்த தேதி', member.dateOfBirth ? date(member.dateOfBirth) : '—'); addField(profile, 'பாலினம்', member.gender); addField(profile, 'முகவரி', member.address); addField(profile, 'மொபைல் எண்', member.phone);
  addField(profile, 'மாவட்டம்', member.district); addField(profile, 'பணிபுரியும் இடம்', member.workplace);
  addField(profile, 'பதவி / பணி', member.role); addField(profile, 'கணக்கு நிலை', member.status === 'pending' ? 'நிலுவை' : member.status === 'approved' ? 'அங்கீகரிக்கப்பட்டது' : 'நிராகரிக்கப்பட்டது');
  addField(profile, 'அட்டை செல்லுபடியாகும் நாள்', date(member.cardExpiresAt));
  addField(profile, 'நல நிதி செல்லுபடியாகும் நாள்', date(data.welfareExpiresAt));
  renderCard(member, data.active);
  await loadMemberFinanceSummary();

  const renewButton = $('#renewButton');
  renewButton.disabled = Boolean(data.pendingRenewal || member.status !== 'approved' || !member.memberNumber || data.active);
  if (data.pendingRenewal) renewButton.textContent = 'Renewal கோரிக்கை நிலுவையில் உள்ளது';
  else if (!member.memberNumber) { renewButton.textContent = 'Admin Approval காத்திருக்கிறது'; }
  else if (member.status !== 'approved') renewButton.textContent = 'முதலில் விண்ணப்ப அங்கீகாரம் தேவை';
  else if (data.active) renewButton.textContent = 'அட்டை செயலில் உள்ளது';
  else renewButton.textContent = '₹100 அட்டை Renewal கோரிக்கை';

  const welfareStatus = $('#welfareStatus');
  const welfareButton = $('#welfareButton');
  if (welfareStatus) welfareStatus.textContent = data.welfareExpiresAt && new Date(data.welfareExpiresAt) > new Date() ? `நல நிதி செயலில் உள்ளது. அடுத்த Renewal தேதி: ${date(data.welfareExpiresAt)}.` : 'நல நிதி காலாவதியாகியுள்ளது / இதுவரை செலுத்தப்படவில்லை. ₹500 செலுத்தி 4 மாதங்களுக்கு Renewal செய்யவும்.';
  if (welfareButton) { welfareButton.disabled = Boolean(member.status !== 'approved' || !member.memberNumber || data.pendingWelfare || !data.welfareRenewalEligible); welfareButton.textContent = data.pendingWelfare ? 'நல நிதி Approval நிலுவையில் உள்ளது' : !data.welfareRenewalEligible ? 'நல நிதி செயலில் உள்ளது' : '₹500 நல நிதி செலுத்திய விவரத்தை அனுப்பு'; }
  const cardRenewalStatus = $('#cardRenewalStatus'); if (cardRenewalStatus) cardRenewalStatus.textContent = data.active ? `அட்டை செயலில் உள்ளது. முடிவு தேதி: ${date(member.cardExpiresAt)}.` : 'அட்டை காலாவதியாகியுள்ளது. ₹100 செலுத்தி ஒரு மாதத்திற்கு Renewal செய்யவும்.';

  const notices = $('#notices'); notices.replaceChildren();
  const noticesPanel = $('#noticesPanel');
  const portalBottomGrid = noticesPanel?.closest('.portal-bottom-grid');
  const hasNotices = Array.isArray(data.notices) && data.notices.length > 0;
  if (noticesPanel) noticesPanel.hidden = !hasNotices;
  if (portalBottomGrid) portalBottomGrid.classList.add('single-panel');
  if (hasNotices) data.notices.forEach(n => { const item = document.createElement('div'); item.className = 'notice-item'; text(item, 'strong', n.title); text(item, 'p', n.body); text(item, 'small', date(n.createdAt)); notices.appendChild(item); });

  renderHistory(member, data.renewalHistory || []);
  await loadMemberGallery();
  updateMemberSyncStatus('இப்போது புதுப்பிக்கப்பட்டது');
  } finally {
    memberLoading = false;
    if (memberReloadQueued) { memberReloadQueued = false; queueMicrotask(() => load().catch(e => showMessage(e.message))); }
  }
}
const welfareForm = $('#welfareForm'); if (welfareForm) welfareForm.addEventListener('submit', async e=>{e.preventDefault();const button=$('#welfareButton');button.disabled=true;try{const d=await api('/api/member/welfare-payment',{method:'POST',body:JSON.stringify({txn:$('#welfareTxn').value})});$('#welfareMessage').textContent=d.message;welfareForm.reset();await load();}catch(err){$('#welfareMessage').textContent=err.message;button.disabled=false;}});
$('#renewForm').addEventListener('submit', async e => {
  e.preventDefault(); const button = $('#renewButton'); button.disabled = true;
  try { const d = await api('/api/member/renew', { method: 'POST', body: JSON.stringify({ txn: $('#txn').value }) }); showMessage(d.message, true); $('#renewForm').reset(); await load(); }
  catch (err) { showMessage(err.message); button.disabled = false; }
});
$('#logout').addEventListener('click', async () => {
  try { await api('/api/member/logout', { method: 'POST', body: '{}' }); } catch {}
  sessionStorage.removeItem('tnnhmef_member_csrf'); location.replace('member-login.html');
});
const memberLiveStatus = document.querySelector('#memberLiveStatus');
function updateMemberSyncStatus(label) {
  if (!memberLiveStatus) return;
  memberLiveStatus.textContent = `● தானியங்கி புதுப்பிப்பு இயங்குகிறது · ${label}`;
  memberLiveStatus.title = 'நிர்வாக ஒப்புதல் மற்றும் புதிய தகவல்கள் தானாகச் சரிபார்க்கப்படும்.';
}
async function checkMemberUpdates() {
  if (document.visibilityState !== 'visible' || memberSyncBusy || memberLoading) return;
  memberSyncBusy = true;
  try {
    const state = await api('/api/member/revision');
    if (state.revision && memberRevision && state.revision !== memberRevision) {
      updateMemberSyncStatus('புதிய தகவல் கிடைத்தது');
      await load();
    } else updateMemberSyncStatus('Live');
  } catch (e) {
    if (e.message && !/Session/.test(e.message)) updateMemberSyncStatus('இணைப்பு சரிபார்க்கப்படுகிறது');
  } finally { memberSyncBusy = false; }
}
load().catch(e => showMessage(e.message));
// Server-Sent Events deliver cross-session changes immediately. The 12-second
// revision check remains as a fallback if the streaming connection is interrupted.
const liveUpdates = new EventSource('/api/member/events');
liveUpdates.onmessage = event => {
  if (document.visibilityState !== 'visible') return;
  try {
    const update = JSON.parse(event.data);
    if (update.revision && memberRevision && update.revision !== memberRevision && !memberSyncBusy && !memberLoading) {
      updateMemberSyncStatus('புதிய தகவல் கிடைத்தது');
      load().catch(e => showMessage(e.message));
    }
  } catch { /* Ignore malformed keep-alive or stale events. */ }
};
liveUpdates.onerror = () => updateMemberSyncStatus('Live இணைப்பு மீண்டும் முயற்சிக்கப்படுகிறது');
setInterval(checkMemberUpdates, 12000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkMemberUpdates(); });
