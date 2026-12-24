'use strict';
const csrf = sessionStorage.getItem('tnnhmef_member_csrf');
if (!csrf) location.replace('member-login.html');
const $ = s => document.querySelector(s);
let directory = [];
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
  const host=$('#memberGalleryAlbums');if(!host)return;host.replaceChildren();
  try{
    const data=await api('/api/member/gallery');
    if(!data.albums.length){text(host,'p','புகைப்படங்கள் இன்னும் பதிவேற்றப்படவில்லை.','workspace-note');return;}
    data.albums.forEach(album=>{
      const card=document.createElement('article');card.className='member-gallery-album';
      text(card,'h3',album.title);text(card,'p',`${date(album.eventDate)}${album.district?' • '+album.district:''}`,'gallery-meta');
      const grid=document.createElement('div');grid.className='member-gallery-photos';
      album.photos.forEach((src,index)=>{const img=document.createElement('img');img.src=src;img.alt=`${album.title} – ${index+1}`;img.loading='lazy';img.addEventListener('click',()=>{const viewer=document.createElement('div');viewer.className='gallery-lightbox';const full=document.createElement('img');full.src=src;full.alt=img.alt;viewer.appendChild(full);viewer.addEventListener('click',()=>viewer.remove());document.body.appendChild(viewer);});grid.appendChild(img);});
      card.appendChild(grid);host.appendChild(card);
    });
  }catch(e){text(host,'p',e.message,'workspace-note');}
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
  if (!active) { text(card, 'div', 'அங்கீகரிக்கப்பட்ட, செயலில் உள்ள 4 மாத அட்டை கிடைத்த பிறகு இங்கு டிஜிட்டல் அட்டை காண்பிக்கப்படும்.', 'tiny'); return; }
  const wrap = document.createElement('div'); wrap.className = 'card-id professional-id-card';
  const head = document.createElement('div'); head.className = 'card-head';
  const logo = document.createElement('img'); logo.src = 'logo.jpg'; logo.alt = 'TN NHMEF Logo';
  const title = document.createElement('div'); text(title, 'strong', 'தமிழ்நாடு NHM பணியாளர் கூட்டமைப்பு'); text(title, 'small', 'TAMIL NADU NHM EMPLOYEES FEDERATION');
  head.append(logo, title); wrap.appendChild(head);
  const body = document.createElement('div'); body.className='id-card-body';
  const photo = document.createElement('img'); photo.className='id-card-photo'; photo.src=member.photoData || 'logo.jpg'; photo.alt='உறுப்பினர் புகைப்படம்';
  const details = document.createElement('div'); details.className='id-card-details';
  text(details,'div',member.name,'card-name');
  [['உறுப்பினர் எண்',member.memberNumber],['மாவட்டம்',member.district]].forEach(([label,value])=>{const line=document.createElement('div');text(line,'small',label);text(line,'strong',value||'—');details.appendChild(line);});
  body.append(photo,details); wrap.appendChild(body);
  const qrWrap=document.createElement('div');qrWrap.className='id-card-qr-wrap';
  const verifyUrl=`${location.origin}/verify.html?id=${encodeURIComponent(member.memberNumber)}`;
  const qr=document.createElement('img');qr.className='id-card-qr';qr.alt='உறுப்பினர் QR சரிபார்ப்பு';qr.src=`https://api.qrserver.com/v1/create-qr-code/?size=110x110&data=${encodeURIComponent(verifyUrl)}`;
  text(qrWrap,'small','QR சரிபார்ப்பு');qrWrap.appendChild(qr);wrap.appendChild(qrWrap);
  const sign=document.createElement('div');sign.className='id-card-signatures';
  [['மாநிலத் தலைவர்',''],['மாநில பொதுச்செயலாளர்','']].forEach(([label])=>{const area=document.createElement('div');text(area,'span','');text(area,'small',label);sign.appendChild(area);});
  wrap.appendChild(sign);card.appendChild(wrap);
  const print = document.createElement('button'); print.className = 'btn secondary'; print.textContent = 'உறுப்பினர் அட்டை PDF பதிவிறக்கம்'; print.style.marginTop = '12px'; print.onclick = () => printMemberCard(member); card.appendChild(print);
}
function printMemberCard(member){
  const w=window.open('','_blank');if(!w){showMessage('Pop-up அனுமதியைத் திறந்து மீண்டும் முயற்சிக்கவும்.');return;}
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const verifyUrl=`${location.origin}/verify.html?id=${encodeURIComponent(member.memberNumber)}`;
  const qr=`https://api.qrserver.com/v1/create-qr-code/?size=120x120&data=${encodeURIComponent(verifyUrl)}`;
  w.document.write(`<!doctype html><html lang="ta"><meta charset="utf-8"><title>TN NHMEF ID Card</title><style>@page{size:86mm 54mm;margin:0}*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif}.card{width:86mm;height:54mm;padding:4mm 5mm;border:1px solid #b99a53;border-radius:3mm;position:relative;overflow:hidden;color:#132b48;background:linear-gradient(135deg,#fff,#f4f0e5)}header{display:flex;align-items:center;gap:3mm;border-bottom:1px solid #c7aa68;padding-bottom:2mm}header img{width:13mm;height:13mm;object-fit:contain}header strong{font-size:10pt;display:block}header small{font-size:5.5pt}.body{display:flex;gap:3mm;margin-top:3mm}.photo{width:19mm;height:23mm;object-fit:cover;border:1px solid #b99a53}.details{flex:1}.name{font-size:11pt;font-weight:bold;margin-bottom:2mm}.details small{display:block;font-size:6pt;color:#596575;margin-top:1mm}.details b{font-size:8pt}.qr{width:17mm;height:17mm;object-fit:contain}.qrbox{position:absolute;right:5mm;top:20mm;text-align:center;font-size:5pt}.sign{position:absolute;left:5mm;right:5mm;bottom:3mm;display:flex;justify-content:space-between}.sign div{width:35%;border-top:1px solid #65758a;text-align:center;padding-top:1mm;font-size:5.5pt}.id{font-size:8pt;font-weight:bold;color:#9b7730}</style><div class="card"><header><img src="${location.origin}/logo.jpg"><div><strong>தமிழ்நாடு NHM பணியாளர் கூட்டமைப்பு</strong><small>TAMIL NADU NHM EMPLOYEES FEDERATION</small></div></header><div class="body"><img class="photo" src="${member.photoData||location.origin+'/logo.jpg'}"><div class="details"><div class="name">${esc(member.name)}</div><small>உறுப்பினர் எண்</small><b class="id">${esc(member.memberNumber)}</b><small>மாவட்டம்</small><b>${esc(member.district)}</b></div></div><div class="qrbox"><img class="qr" src="${qr}"><div>QR சரிபார்ப்பு</div></div><div class="sign"><div>மாநிலத் தலைவர்</div><div>மாநில பொதுச்செயலாளர்</div></div></div></html>`);w.document.close();setTimeout(()=>w.print(),1200);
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
  if (memberLoading) { memberReloadQueued = true; return; }
  memberLoading = true;
  try {
  const data = await api('/api/member/me');
  memberRevision = data.revision || memberRevision;
  const member = data.member; currentMember = member; currentPayments = data.paymentHistory || [];
  const monthlyPanel = $('#monthlyPaymentPanel'); if (monthlyPanel) monthlyPanel.style.display = (Number(member.paidAmount) === 100 && member.status === 'approved' && !data.monthlyAccessActive) ? 'block' : 'none';
  if(data.monthlyPaymentPending && $('#monthlyPayMessage')) { $('#monthlyPayMessage').textContent='இந்த மாதக் கட்டணம் நிர்வாகி சரிபார்ப்பில் உள்ளது. மீண்டும் சமர்ப்பிக்க வேண்டாம்.'; $('#monthlyPayButton').disabled=true; }
  else if ($('#monthlyPayButton')) { $('#monthlyPayButton').disabled=false; if ($('#monthlyPayMessage')) $('#monthlyPayMessage').textContent=''; }
  // ₹100 members do not receive a card or directory access, but may upgrade via the ₹500 welfare-fund request.
  ['cardPanel','directoryPanel'].forEach(id=>{const el=document.getElementById(id);if(el) el.style.display=Number(member.paidAmount)===100?'none':'';});
  const renewalPanel = $('#renewalPanel');
  const renewalTitle = renewalPanel?.querySelector('h2');
  const renewalAmount = renewalPanel?.querySelector('.amount-chip');
  const renewalNote = renewalPanel?.querySelector('.workspace-note');
  const renewalQrText = renewalPanel?.querySelector('.renew-qr span');
  if (Number(member.paidAmount) === 100) {
    if (renewalTitle) renewalTitle.textContent = '₹500 நலநிதி செலுத்தி முழு உறுப்பினராக மேம்படுத்துதல்';
    if (renewalAmount) renewalAmount.textContent = '₹500';
    if (renewalNote) renewalNote.textContent = '₹500 நலநிதி செலுத்தி Transaction ID-ஐப் பதிவு செய்யவும். நிர்வாகச் சரிபார்ப்பு மற்றும் ஒப்புதலுக்குப் பிறகு Member ID மற்றும் 4 மாத உறுப்பினர் அட்டை வழங்கப்படும்.';
    if (renewalQrText) renewalQrText.textContent = 'UPI மூலம் ₹500 செலுத்தவும்.';
  } else {
    if (renewalTitle) renewalTitle.textContent = '4 மாத அட்டை புதுப்பித்தல்';
    if (renewalAmount) renewalAmount.textContent = '₹400';
    if (renewalNote) renewalNote.textContent = 'கட்டணத்தைச் செலுத்திய பிறகு UPI Transaction ID-ஐப் பதிவு செய்யவும். நிர்வாகச் சரிபார்ப்புக்குப் பிறகு அட்டை மேலும் 4 மாதங்களுக்கு நீட்டிக்கப்படும்.';
    if (renewalQrText) renewalQrText.textContent = 'UPI மூலம் ₹400 செலுத்தவும்.';
  }
  const profilePanel = $('#profile')?.closest('.workspace-card'); if(profilePanel && Number(member.paidAmount)===100 && !data.monthlyAccessActive) profilePanel.style.display='none';
  const status = $('#statusBox'); status.className = 'status';
  if (Number(member.paidAmount) === 100 && !data.monthlyAccessActive) { status.classList.add('bad'); status.textContent = 'இந்த மாத ₹100 கட்டணம் நிலுவையில் உள்ளது. கட்டணம் செலுத்தி நிர்வாக ஒப்புதல் பெற்ற பிறகு முழு உறுப்பினர் அணுகல் திறக்கப்படும்.'; }
  else if (member.status === 'pending') status.textContent = 'உங்கள் விண்ணப்பம் நிர்வாகி சரிபார்ப்பில் உள்ளது. உங்கள் மொபைல் எண் மற்றும் கடவுச்சொல் மூலம் Login செய்து விவரங்களைப் பார்க்கலாம்.';
  else if (member.status === 'rejected') { status.classList.add('bad'); status.textContent = 'உங்கள் விண்ணப்பம் நிராகரிக்கப்பட்டுள்ளது. விவரங்களுக்கு கூட்டமைப்பு நிர்வாகியைத் தொடர்புகொள்ளவும்.'; }
  else if (data.active) { status.classList.add('good'); status.textContent = `உங்கள் உறுப்பினர் அட்டை செயலில் உள்ளது. செல்லுபடியாகும் கடைசி நாள்: ${date(member.cardExpiresAt)}.`; }
  else status.textContent = Number(member.paidAmount) === 100 && !member.memberNumber ? '₹100 மாதாந்திர உறுப்பினர். Member ID அல்லது உறுப்பினர் அட்டை வழங்கப்படாது. ₹500 நலநிதி செலுத்தி நிர்வாக ஒப்புதல் பெற்றால் Member ID மற்றும் 4 மாத அட்டை கிடைக்கும்.' : 'உங்கள் பதிவு அங்கீகரிக்கப்பட்டுள்ளது. 4 மாத அட்டை தற்போது செயலில் இல்லை.';

  const profile = $('#profile'); profile.replaceChildren();
  addField(profile, 'உறுப்பினர் திட்டம்', Number(member.paidAmount) === 500 ? '₹500 நலநிதி + 4 மாத உறுப்பினர் அட்டை' : '₹100 மாதாந்திர உறுப்பினர்');
  addField(profile, 'உறுப்பினர் எண்', member.memberNumber || 'ஒதுக்கப்படவில்லை');
  addField(profile, 'முழுப் பெயர்', member.name); addField(profile, 'தந்தை / கணவர் பெயர்', member.fatherName); addField(profile, 'பிறந்த தேதி', member.dateOfBirth ? date(member.dateOfBirth) : '—'); addField(profile, 'பாலினம்', member.gender); addField(profile, 'முகவரி', member.address); addField(profile, 'மொபைல் எண்', member.phone);
  addField(profile, 'மாவட்டம்', member.district); addField(profile, 'பணிபுரியும் இடம்', member.workplace);
  addField(profile, 'பதவி / பணி', member.role); addField(profile, 'கணக்கு நிலை', member.status === 'pending' ? 'நிலுவை' : member.status === 'approved' ? 'அங்கீகரிக்கப்பட்டது' : 'நிராகரிக்கப்பட்டது');
  addField(profile, 'அட்டை செல்லுபடியாகும் நாள்', date(member.cardExpiresAt));
  renderCard(member, data.active);

  const renewButton = $('#renewButton');
  renewButton.disabled = Boolean(data.pendingRenewal || member.status !== 'approved' || !data.renewalEligible);
  if (data.pendingRenewal) renewButton.textContent = 'Renewal கோரிக்கை நிலுவையில் உள்ளது';
  else if (Number(member.paidAmount) === 100 && !member.memberNumber) { renewButton.textContent = '₹500 நலநிதி செலுத்தி Member ID / அட்டை பெற'; }
  else if (member.status !== 'approved') renewButton.textContent = 'முதலில் விண்ணப்ப அங்கீகாரம் தேவை';
  else if (!data.renewalEligible) renewButton.textContent = 'அட்டை காலாவதிக்கு 30 நாட்கள் முன் Renewal செய்யலாம்';
  else renewButton.textContent = Number(member.paidAmount) === 100 ? '₹500 நலநிதி கோரிக்கை அனுப்பு' : 'Renewal கோரிக்கை அனுப்பு – ₹400';

  const visibility = $('#directoryVisibility'); visibility.checked = Boolean(member.directoryVisible); visibility.disabled = member.status !== 'approved';
  visibility.onchange = saveDirectoryVisibility;
  $('#directoryVisibilityMsg').textContent = member.directoryVisible ? 'உங்கள் பெயர் உறுப்பினர் பட்டியலில் காட்டப்படும்.' : 'உங்கள் பெயர் உறுப்பினர் பட்டியலில் காட்டப்படாது.';

  const notices = $('#notices'); notices.replaceChildren();
  if (!data.notices.length) text(notices, 'p', 'புதிய அறிவிப்புகள் இல்லை.');
  data.notices.forEach(n => { const item = document.createElement('div'); item.className = 'notice-item'; text(item, 'strong', n.title); text(item, 'p', n.body); text(item, 'small', date(n.createdAt)); notices.appendChild(item); });

  if (data.active) await loadDirectory();
  else { const rows = $('#directoryRows'); rows.replaceChildren(); const tr = rows.insertRow(); const td = tr.insertCell(); td.colSpan = 3; td.textContent = 'செயலில் உள்ள 4 மாத அட்டை கொண்ட உறுப்பினர்கள் மட்டுமே இந்தப் பட்டியலைப் பார்க்க முடியும்.'; }
  renderHistory(member, data.renewalHistory || []);
  await loadMemberGallery();
  updateMemberSyncStatus('இப்போது புதுப்பிக்கப்பட்டது');
  } finally {
    memberLoading = false;
    if (memberReloadQueued) { memberReloadQueued = false; queueMicrotask(() => load().catch(e => showMessage(e.message))); }
  }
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
setInterval(checkMemberUpdates, 12000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkMemberUpdates(); });
