'use strict';
const csrf = sessionStorage.getItem('tnnhmef_member_csrf');
if (!csrf) location.replace('member-login.html');
const $ = s => document.querySelector(s);
let currentMember = null;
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
  // Refresh the member profile, notices, card, finance and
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
function cardStyles(){return `*{box-sizing:border-box}.tn-card{width:86mm;height:54mm;position:relative;overflow:hidden;border:0.45mm solid #c7a24b;border-radius:2.5mm;background:linear-gradient(135deg,#fff 0%,#f5f7fb 100%);color:#122747;font-family:Arial,sans-serif;box-shadow:0 2mm 5mm #0b1d3826}.tn-card:before{content:"";position:absolute;left:0;right:0;top:0;height:15.5mm;background:linear-gradient(112deg,#071b3d 0%,#123d70 68%,#1d527f 100%)}.tn-card:after{content:"";position:absolute;left:0;right:0;bottom:0;height:1.5mm;background:linear-gradient(90deg,#b58a32,#f1d68b,#b58a32)}.tn-head{position:absolute;z-index:1;top:1.5mm;left:3mm;right:2.5mm;height:12mm;display:flex;align-items:center;gap:2.2mm;color:#fff}.tn-logo{width:10.5mm;height:10.5mm;object-fit:contain;background:#fff;border-radius:50%;padding:.5mm;border:.35mm solid #d6b45e}.tn-title-ta{font-weight:800;font-size:7.6pt;line-height:1.2;letter-spacing:.05px}.tn-title-en{font-weight:700;font-size:5.6pt;color:#f3d68d;margin-top:.8mm;letter-spacing:.35px}.tn-motto{font-size:4pt;color:#e7edf7;letter-spacing:.55px;margin-top:.6mm}.tn-photo{position:absolute;left:3.5mm;top:18mm;width:18mm;height:23mm;object-fit:cover;border:.7mm solid #c8a24b;border-radius:1.6mm;background:#eaf0f8;box-shadow:0 1mm 2mm #10213a20}.tn-details{position:absolute;left:24mm;top:17.8mm;width:39mm}.tn-card-label{font-size:4.5pt;color:#65758b;margin-top:.75mm;letter-spacing:.25px;font-weight:700}.tn-card-name{font-size:8.1pt;font-weight:800;line-height:1.12;max-height:6mm;overflow:hidden;overflow-wrap:anywhere;color:#102b50}.tn-card-id{font-size:7.6pt;font-weight:900;color:#9a7120;overflow-wrap:anywhere;letter-spacing:.25px}.tn-card-district{font-size:6.3pt;font-weight:800;color:#18385f;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tn-card-workplace{font-size:5.8pt;font-weight:700;color:#334b68;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tn-validity{position:absolute;left:24mm;bottom:4mm;font-size:5.3pt;font-weight:800;color:#102b50}.tn-validity span{color:#9a7120}.tn-qrbox{position:absolute;right:2.5mm;top:18.5mm;width:15mm;text-align:center;font-size:4.1pt;color:#334b68;font-weight:700}.tn-qr{width:13.5mm;height:13.5mm;object-fit:contain;background:white;padding:.5mm;border:.3mm solid #d9c58e;border-radius:1mm}.tn-signs{position:absolute;right:2.5mm;bottom:3.5mm;width:15mm;border-top:.25mm solid #b18a3c;padding-top:.7mm;text-align:center;font-size:4.2pt;font-weight:800;color:#17365c}.tn-sign em{display:block;font-style:normal;font-size:3.4pt;font-weight:500;color:#64748b}.tn-card-tag{position:absolute;left:3.5mm;bottom:2mm;font-size:3.7pt;font-weight:800;color:#9a7120;letter-spacing:.45px}`}
function cardMarkup(member){
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const verifyUrl=`${location.origin}/verify.html?id=${encodeURIComponent(member.memberNumber||'')}`;
  const qr=`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(verifyUrl)}`;
  const photo=member.photoData||`${location.origin}/logo.jpg`;
  const validity=member.cardExpiresAt?new Date(member.cardExpiresAt).toLocaleDateString('ta-IN'):'—';
  return `<div class="tn-card"><header class="tn-head"><img class="tn-logo" src="${location.origin}/logo.jpg"><div><div class="tn-title-ta">தமிழ்நாடு NHM பணியாளர்கள் கூட்டமைப்பு</div><div class="tn-title-en">TAMIL NADU NHM EMPLOYEES FEDERATION</div><div class="tn-motto">MEMBER IDENTITY CARD · OFFICIAL MEMBER</div></div></header><img class="tn-photo" src="${photo}" alt="உறுப்பினர் புகைப்படம்"><section class="tn-details"><div class="tn-card-label">உறுப்பினர் பெயர் / MEMBER NAME</div><div class="tn-card-name">${esc(member.name)}</div><div class="tn-card-label">உறுப்பினர் எண் / MEMBER ID</div><div class="tn-card-id">${esc(member.memberNumber)}</div><div class="tn-card-label">மாவட்டம் / DISTRICT</div><div class="tn-card-district">${esc(member.district||'—')}</div><div class="tn-card-label">பணிபுரியும் இடம் / WORKPLACE</div><div class="tn-card-workplace">${esc(member.workplace||'—')}</div></section><div class="tn-qrbox"><img class="tn-qr" src="${qr}" crossorigin="anonymous" alt="QR"><div>SCAN TO VERIFY</div></div><div class="tn-validity">செல்லுபடியாகும் நாள்: <span>${esc(validity)}</span></div><footer class="tn-signs">மாநிலத் தலைவர்<em>STATE PRESIDENT</em></footer><div class="tn-card-tag">TN NHMEF · OFFICIAL MEMBERSHIP</div></div>`;
}
function renderCard(member, active) {
  const card = $('#digitalCard'); if (!card) return; card.replaceChildren();
  if (!active) { text(card, 'div', 'Admin அங்கீகரித்த செயலில் உள்ள உறுப்பினர் அட்டை இங்கு காண்பிக்கப்படும்.', 'tiny'); return; }
  const style=document.createElement('style');style.textContent=cardStyles();card.appendChild(style);
  const holder=document.createElement('div');holder.innerHTML=cardMarkup(member);const rendered=holder.firstElementChild;rendered.classList.add('professional-id-card');card.appendChild(rendered);
  const print=document.createElement('button');print.className='btn secondary';print.textContent='உறுப்பினர் அட்டை PDF பதிவிறக்கம்';print.style.marginTop='12px';print.onclick=()=>printMemberCard(member);card.appendChild(print);
}
async function printMemberCard(member){
  const card=$('#digitalCard .tn-card');
  const button=$('#digitalCard button');
  if(!card){showMessage('உறுப்பினர் அட்டை தயார் நிலையில் இல்லை. மீண்டும் முயற்சிக்கவும்.');return;}
  if(typeof window.html2pdf!=='function'){showMessage('PDF Download வசதி ஏற்றப்படவில்லை. இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.');return;}
  const oldText=button?.textContent;
  if(button){button.disabled=true;button.textContent='PDF தயாராகிறது...';}
  try{
    const images=[...card.querySelectorAll('img')];
    await Promise.all(images.map(img=>img.complete?Promise.resolve():new Promise(resolve=>{img.onload=resolve;img.onerror=resolve;})));
    const fileId=String(member.memberNumber||'Member').replace(/[^a-zA-Z0-9_-]/g,'_');
    await window.html2pdf().set({
      margin:0,
      filename:`TN_NHMEF_ID_Card_${fileId}.pdf`,
      image:{type:'jpeg',quality:0.98},
      html2canvas:{scale:3,useCORS:true,allowTaint:false,backgroundColor:'#ffffff',logging:false},
      jsPDF:{unit:'mm',format:[86,54],orientation:'landscape'},
      pagebreak:{mode:[]}
    }).from(card).save();
  }catch(error){console.error('ID card PDF download failed',error);showMessage('PDF பதிவிறக்கம் முடியவில்லை. மீண்டும் முயற்சிக்கவும்.');}
  finally{if(button){button.disabled=false;button.textContent=oldText||'உறுப்பினர் அட்டை PDF பதிவிறக்கம்';}}
}

async function load() {
  if (memberLoading) { memberReloadQueued = true; return; }
  memberLoading = true;
  try {
  const data = await api('/api/member/me');
  memberRevision = data.revision || memberRevision;
  const member = data.member; currentMember = member; 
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

  const profile = $('#profile'); if (!profile) return; profile.replaceChildren();
  addField(profile, 'உறுப்பினர் எண்', member.memberNumber || 'ஒதுக்கப்படவில்லை');
  addField(profile, 'முழுப் பெயர்', member.name); addField(profile, 'தந்தை / கணவர் பெயர்', member.fatherName); addField(profile, 'பிறந்த தேதி', member.dateOfBirth ? date(member.dateOfBirth) : '—'); addField(profile, 'பாலினம்', member.gender); addField(profile, 'முகவரி', member.address); addField(profile, 'மொபைல் எண்', member.phone);
  addField(profile, 'மாவட்டம்', member.district); addField(profile, 'பணிபுரியும் இடம்', member.workplace);
  addField(profile, 'பதவி / பணி', member.role); addField(profile, 'கணக்கு நிலை', member.status === 'pending' ? 'நிலுவை' : member.status === 'approved' ? 'அங்கீகரிக்கப்பட்டது' : 'நிராகரிக்கப்பட்டது');
  addField(profile, 'அட்டை செல்லுபடியாகும் நாள்', date(member.cardExpiresAt));
  addField(profile, 'நல நிதி செல்லுபடியாகும் நாள்', date(data.welfareExpiresAt));
  renderCard(member, data.active);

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

  // Notices now live on the dedicated member-announcements.html page.
  // Do not query or render the removed #notices element in Member Portal.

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
