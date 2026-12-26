'use strict';
const csrf = sessionStorage.getItem('tnnhmef_admin_csrf');
if (!csrf) location.replace('admin-login.html');
const $ = s => document.querySelector(s);
let messageHideTimer = null;
const msg = (text, good = false) => {
  const el = $('#message');
  if (!el) return;
  clearTimeout(messageHideTimer);
  el.textContent = text;
  el.style.display = 'block';
  el.style.background = good ? '#e7f6ed' : '#fff0ef';
  el.style.color = good ? '#17643a' : '#9e2d26';
  // Success/error notices should clear themselves; no manual page refresh needed.
  messageHideTimer = setTimeout(() => {
    el.style.display = 'none';
    el.textContent = '';
  }, 4000);
};
async function api(url, options = {}) {
  const r = await fetch(url, { credentials:'same-origin', ...options, headers:{ 'Content-Type':'application/json', 'X-CSRF-Token':csrf, ...(options.headers || {}) } });
  let data; try { data = await r.json(); } catch { data = {}; }
  if (r.status === 401) { sessionStorage.removeItem('tnnhmef_admin_csrf'); location.replace('admin-login.html'); throw new Error('Session முடிந்தது. மீண்டும் Login செய்யவும்.'); }
  if (!r.ok) throw new Error(data.message || 'செயல்பாடு தோல்வியடைந்தது.');
  const method = String(options.method || 'GET').toUpperCase();
  // Any successful write refreshes the complete Admin view (members, payments,
  // notices, gallery and finance) without requiring a manual browser refresh.
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !/\/logout(?:\?|$)/.test(url)) {
    clearTimeout(window.__tnnhmefAdminRefreshTimer);
    window.__tnnhmefAdminRefreshTimer = setTimeout(() => {
      if (document.visibilityState === 'visible') load().catch(e => msg(e.message));
    }, 0);
  }
  return data;
}
function cell(row, tag, text) { const e = document.createElement(tag); e.textContent = text ?? ''; row.appendChild(e); return e; }
function date(v) { return v ? new Date(v).toLocaleDateString('ta-IN') : '—'; }
function statusLabel(s) { return ({pending:'நிலுவை',approved:'அங்கீகரிக்கப்பட்டது',rejected:'நிராகரிக்கப்பட்டது'})[s] || s; }
let latestMembers = [];
let dashboardRevision = '';
let dashboardLoading = false;
let dashboardReloadQueued = false;
let dashboardSyncBusy = false;
function wirePrintButton(w) { const button=w.document.getElementById('printNow'); if(!button)return; button.addEventListener('click',()=>{w.focus();w.print();}); }
function printable(title, rows, filename) { const w=window.open('', '_blank'); if(!w){msg('Pop-up அனுமதியைத் திறந்து மீண்டும் முயற்சிக்கவும்.');return;} const safe=rows.map(([k,v])=>`<tr><th>${String(k).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))}</th><td>${String(v??'—').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))}</td></tr>`).join(''); w.document.write(`<!doctype html><html lang=ta><meta charset=utf-8><title>${title}</title><style>body{font-family:Arial,sans-serif;padding:32px;color:#172033}header{text-align:center;border-bottom:2px solid #183b64;padding-bottom:16px}header img{height:65px}h1{font-size:22px}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{border:1px solid #bbb;padding:10px;text-align:left}th{width:35%;background:#f2f5f8}.actions{text-align:center;margin-top:24px}@media print{.actions{display:none}}</style><header><img src="${location.origin}/logo.jpg"><h1>தமிழ்நாடு NHM பணியாளர்கள் கூட்டமைப்பு</h1><p>${title}</p></header><table>${safe}</table><div class=actions><button id=printNow type=button>Print / Save PDF</button></div></html>`); w.document.close(); wirePrintButton(w); }

function printAdminMemberCard(member){
  const w=window.open('','_blank');if(!w){msg('Pop-up அனுமதியைத் திறந்து மீண்டும் முயற்சிக்கவும்.');return;}
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const verifyUrl=`${location.origin}/verify.html?id=${encodeURIComponent(member.memberNumber||'')}`;
  const qr=`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(verifyUrl)}`;
  const photo=member.photoData||`${location.origin}/logo.jpg`;
  const styles=`*{box-sizing:border-box}.tn-card{width:86mm;height:54mm;position:relative;overflow:hidden;border:0.45mm solid #c7a24b;border-radius:2.5mm;background:linear-gradient(135deg,#fff 0%,#f5f7fb 100%);color:#122747;font-family:Arial,sans-serif;box-shadow:0 2mm 5mm #0b1d3826}.tn-card:before{content:"";position:absolute;left:0;right:0;top:0;height:15.5mm;background:linear-gradient(112deg,#071b3d 0%,#123d70 68%,#1d527f 100%)}.tn-card:after{content:"";position:absolute;left:0;right:0;bottom:0;height:1.5mm;background:linear-gradient(90deg,#b58a32,#f1d68b,#b58a32)}.tn-head{position:absolute;z-index:1;top:1.5mm;left:3mm;right:2.5mm;height:12mm;display:flex;align-items:center;gap:2.2mm;color:#fff}.tn-logo{width:10.5mm;height:10.5mm;object-fit:contain;background:#fff;border-radius:50%;padding:.5mm;border:.35mm solid #d6b45e}.tn-title-ta{font-weight:800;font-size:7.6pt;line-height:1.2;letter-spacing:.05px}.tn-title-en{font-weight:700;font-size:5.6pt;color:#f3d68d;margin-top:.8mm;letter-spacing:.35px}.tn-motto{font-size:4pt;color:#e7edf7;letter-spacing:.55px;margin-top:.6mm}.tn-photo{position:absolute;left:3.5mm;top:18mm;width:18mm;height:23mm;object-fit:cover;border:.7mm solid #c8a24b;border-radius:1.6mm;background:#eaf0f8;box-shadow:0 1mm 2mm #10213a20}.tn-details{position:absolute;left:24mm;top:17.8mm;width:39mm}.tn-card-label{font-size:4.5pt;color:#65758b;margin-top:.75mm;letter-spacing:.25px;font-weight:700}.tn-card-name{font-size:8.1pt;font-weight:800;line-height:1.12;max-height:6mm;overflow:hidden;overflow-wrap:anywhere;color:#102b50}.tn-card-id{font-size:7.6pt;font-weight:900;color:#9a7120;overflow-wrap:anywhere;letter-spacing:.25px}.tn-card-district{font-size:6.3pt;font-weight:800;color:#18385f;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tn-card-workplace{font-size:5.8pt;font-weight:700;color:#334b68;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tn-validity{position:absolute;left:24mm;bottom:4mm;width:42mm;white-space:nowrap;overflow:hidden;font-size:4.8pt;font-weight:800;color:#102b50;letter-spacing:-.05px}.tn-validity span{color:#9a7120;white-space:nowrap}.tn-qrbox{position:absolute;right:2.5mm;top:18.5mm;width:15mm;text-align:center;font-size:4.1pt;color:#334b68;font-weight:700}.tn-qr{width:13.5mm;height:13.5mm;object-fit:contain;background:white;padding:.5mm;border:.3mm solid #d9c58e;border-radius:1mm}.tn-signs{position:absolute;right:2.5mm;bottom:3.5mm;width:15mm;border-top:.25mm solid #b18a3c;padding-top:.7mm;text-align:center;font-size:4.2pt;font-weight:800;color:#17365c}.tn-sign em{display:block;font-style:normal;font-size:3.4pt;font-weight:500;color:#64748b}.tn-card-tag{position:absolute;left:3.5mm;bottom:2mm;font-size:3.7pt;font-weight:800;color:#9a7120;letter-spacing:.45px}`;
  const validity=member.cardExpiresAt?new Date(member.cardExpiresAt).toLocaleDateString('ta-IN'):'—';
  const markup=`<div class="tn-card"><header class="tn-head"><img class="tn-logo" src="${location.origin}/logo.jpg"><div><div class="tn-title-ta">தமிழ்நாடு NHM பணியாளர்கள் கூட்டமைப்பு</div><div class="tn-title-en">TAMIL NADU NHM EMPLOYEES FEDERATION</div><div class="tn-motto">MEMBER IDENTITY CARD · OFFICIAL MEMBER</div></div></header><img class="tn-photo" src="${photo}" alt="Member photo"><section class="tn-details"><div class="tn-card-label">உறுப்பினர் பெயர் / MEMBER NAME</div><div class="tn-card-name">${esc(member.name)}</div><div class="tn-card-label">உறுப்பினர் எண் / MEMBER ID</div><div class="tn-card-id">${esc(member.memberNumber)}</div><div class="tn-card-label">மாவட்டம் / DISTRICT</div><div class="tn-card-district">${esc(member.district||'—')}</div><div class="tn-card-label">பணிபுரியும் இடம் / WORKPLACE</div><div class="tn-card-workplace">${esc(member.workplace||'—')}</div></section><div class="tn-qrbox"><img class="tn-qr" src="${qr}" alt="QR"><div>SCAN TO VERIFY</div></div><div class="tn-validity">VALID UP TO: <span>${esc(validity)}</span></div><footer class="tn-signs">மாநிலத் தலைவர்<em>STATE PRESIDENT</em></footer><div class="tn-card-tag">TN NHMEF · OFFICIAL MEMBERSHIP</div></div>`;
  w.document.write(`<!doctype html><html lang="ta"><meta charset="utf-8"><title>TN NHMEF ID Card</title><style>@page{size:86mm 54mm;margin:0}html,body{margin:0;padding:0;width:86mm;height:54mm}body{print-color-adjust:exact;-webkit-print-color-adjust:exact}${styles}.print-actions{position:fixed;top:10px;left:0;right:0;text-align:center}@media print{.print-actions{display:none}}</style>${markup}<div class="print-actions"><button id="printNow" type="button">Print / Save PDF</button></div></html>`);w.document.close();wirePrintButton(w);
}

function exportCsv() {
  const headers = ['உறுப்பினர் எண்','பெயர்','மொபைல் எண்','மாவட்டம்','பணியிடம்','பதவி','கட்டணம்','Transaction ID','நிலை','அட்டை முடிவு'];
  const rows = latestMembers.map(m => [m.memberNumber,m.name,m.phone,m.district,m.workplace,m.role,m.paidAmount,m.transactionId,statusLabel(m.status),m.cardExpiresAt ? new Date(m.cardExpiresAt).toLocaleDateString('ta-IN') : '']);
  const quote = value => { const raw = String(value ?? ''); const safe = /^[\t\r ]*[=+\-@]/.test(raw) ? "'" + raw : raw; return '"' + safe.replaceAll('"','""') + '"'; };
  const csv = '\uFEFF' + [headers,...rows].map(row => row.map(quote).join(',')).join('\r\n');
  const blob = new Blob([csv], {type:'text/csv;charset=utf-8;'}); const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href=url; a.download='TN_NHMEF_Members.csv'; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}
function btn(parent, label, className, action) { const b = document.createElement('button'); b.className = 'btn ' + className; b.textContent = label; b.addEventListener('click', action); parent.appendChild(b); return b; }
async function refreshDashboardAfterNoticeChange() {
  while (dashboardLoading) await new Promise(resolve => setTimeout(resolve, 50));
  await load();
}

async function load() {
  if (dashboardLoading) { dashboardReloadQueued = true; return; }
  dashboardLoading = true;
  try {
  const data = await api('/api/admin/data');
  dashboardRevision = data.revision || dashboardRevision;
  latestMembers = data.members;
  $('#totalMembers').textContent = data.members.length;
  $('#activeMembers').textContent = data.members.filter(m => m.status === 'approved' && m.cardActive).length;
  $('#pendingMembers').textContent = data.members.filter(m => m.status === 'pending').length;
  $('#pendingRenewals').textContent = data.renewals.filter(r => r.status === 'pending').length;
  const testCount=$('#testCount'); if(testCount) testCount.textContent=`TEST பதிவுகள்: ${data.members.filter(m=>m.isTest).length}`;
  const members = $('#memberRows'); members.replaceChildren();
  if (!data.members.length) cell(members.insertRow(), 'td', 'விண்ணப்பங்கள் இன்னும் இல்லை.').colSpan = 7;
  data.members.forEach(m => {
    const tr = members.insertRow(); tr.dataset.memberPhone = String(m.phone || '').replace(/\D/g, ''); const first = tr.insertCell(); if(m.photoData){const photo=document.createElement('img');photo.src=m.photoData;photo.alt='உறுப்பினர் புகைப்படம்';photo.className='admin-member-photo';first.appendChild(photo);} const bold = document.createElement('strong'); bold.textContent = m.name; first.appendChild(bold); const small = document.createElement('div'); small.className='muted'; small.textContent = m.memberNumber || 'Member No. ஒதுக்கப்படவில்லை'; first.appendChild(small);
    const contact=tr.insertCell(); contact.textContent=m.phone; const emailLine=document.createElement('div'); emailLine.className='muted'; emailLine.textContent=m.email||'Email இல்லை'; contact.appendChild(emailLine); const place = tr.insertCell(); place.textContent = `${m.district}\n${m.workplace}`; place.style.whiteSpace='pre-line';
    cell(tr,'td',`₹${m.paidAmount}`); const txn = tr.insertCell(); txn.textContent=m.transactionId || '—'; txn.style.wordBreak='break-all';
    const st = tr.insertCell(); const badge=document.createElement('span');badge.className='status '+m.status;badge.textContent=statusLabel(m.status);st.appendChild(badge); if(m.isTest){const testTag=document.createElement('div');testTag.className='muted';testTag.textContent='TEST பதிவு';st.appendChild(testTag);}
    const act=tr.insertCell();act.className='actions'; btn(act,'Email திருத்தம்','secondary',async()=>{const value=prompt(`${m.name} – பதிவு செய்யப்பட்ட Email முகவரியை உள்ளிடவும்:`,m.email||'');if(value===null)return;try{await api(`/api/admin/members/${m.id}/email`,{method:'POST',body:JSON.stringify({email:value.trim()})});msg('Email முகவரி புதுப்பிக்கப்பட்டது.',true);await load();}catch(e){msg(e.message);}}); if(!m.isTest) btn(act,'TEST எனக் குறி','danger',async()=>{if(!confirm(`${m.memberNumber||m.name} என்பது சோதனைப் பதிவு மட்டுமே என்றும் உண்மையான உறுப்பினர் அல்ல என்றும் உறுதிப்படுத்துகிறீர்களா?`))return;try{await api(`/api/admin/members/${m.id}/mark-test`,{method:'POST',body:JSON.stringify({confirmText:'MARK AS TEST'})});msg('பதிவு TEST எனக் குறிக்கப்பட்டது.',true);await load();}catch(e){msg(e.message);}}); else btn(act,'TEST குறியை நீக்கு','secondary',async()=>{if(!confirm('இந்தப் பதிவை TEST பட்டியலிலிருந்து மீட்கவா?'))return;try{await api(`/api/admin/members/${m.id}/unmark-test`,{method:'POST',body:JSON.stringify({confirmText:'UNMARK TEST'})});msg('TEST குறி நீக்கப்பட்டது.',true);await load();}catch(e){msg(e.message);}});
    if (m.status === 'pending') { btn(act,'Approve','secondary',async()=>{if(!confirm(`${m.name} – கட்டணத்தைச் சரிபார்த்தீர்களா?`))return;try{await api(`/api/admin/members/${m.id}/approve`,{method:'POST',body:'{}'});msg('விண்ணப்பம் அங்கீகரிக்கப்பட்டது.',true);await load();}catch(e){msg(e.message);}}); btn(act,'Reject','danger',async()=>{if(!confirm('இந்த விண்ணப்பத்தை நிராகரிக்கவா?'))return;try{await api(`/api/admin/members/${m.id}/reject`,{method:'POST',body:'{}'});msg('விண்ணப்பம் நிராகரிக்கப்பட்டது.');await load();}catch(e){msg(e.message);}}); }
    else { btn(act,'ரசீது PDF','secondary',()=>printable('கட்டண ரசீது',[['ரசீது எண்',`TNH-R-${m.id.slice(0,8).toUpperCase()}`],['பெயர்',m.name],['Member ID',m.memberNumber||'வழங்கப்படவில்லை'],['மொபைல்',m.phone],['மாவட்டம்',m.district],['கட்டணம்',`₹${m.paidAmount}`],['Transaction ID',m.transactionId||'—'],['தேதி',date(m.approvedAt||m.createdAt)],['நிலை',statusLabel(m.status)] ])); if(m.cardActive) btn(act,'அட்டை PDF','secondary',()=>printAdminMemberCard(m)); const detail=document.createElement('span');detail.className='muted';detail.textContent=`அட்டை முடிவு: ${m.cardExpiresAt ? date(m.cardExpiresAt) : '—'} · நல நிதி முடிவு: ${m.welfareFundExpiresAt ? date(m.welfareFundExpiresAt) : '—'}`;act.appendChild(detail); }
  });
  const payRows=$('#paymentRows'); if(payRows){payRows.replaceChildren(); $('#pendingAmountTotal').textContent=`நிலுவைத் தொகை: ₹${data.pendingAmount || 0}`; if(!data.payments?.length){const tr=payRows.insertRow();const td=cell(tr,'td','கட்டணப் பதிவுகள் இல்லை.');td.colSpan=7;} (data.payments||[]).forEach(p=>{const tr=payRows.insertRow();cell(tr,'td',p.member?.name||'—');cell(tr,'td',p.member?.district||'—');cell(tr,'td',`${p.type==='new_member_100'?'புதிய உறுப்பினர் பதிவு ₹100':p.type==='welfare_500'?'நல நிதி ₹500 (4 மாதம்)':p.type==='monthly_100'?'பழைய மாதாந்திர ₹100':p.type==='initial_500'?'பழைய புதிய உறுப்பினர் ₹500':'கட்டணம்'} ${p.monthKey||''}`);cell(tr,'td',`₹${p.amount}`);cell(tr,'td',p.transactionId||'—');cell(tr,'td',statusLabel(p.status));const act=tr.insertCell();act.className='actions';if(p.status==='pending'){btn(act,'Approve','secondary',async()=>{if(!confirm(`₹${p.amount} கட்டணம் வங்கியில் வந்ததைச் சரிபார்த்தீர்களா?`))return;try{await api(`/api/admin/payments/${p.id}/approve`,{method:'POST',body:'{}'});msg('கட்டணம் அங்கீகரிக்கப்பட்டது.',true);await load();}catch(e){msg(e.message);}});btn(act,'Reject','danger',async()=>{if(!confirm('இந்தக் கட்டணத்தை நிராகரிக்கவா?'))return;try{await api(`/api/admin/payments/${p.id}/reject`,{method:'POST',body:'{}'});msg('கட்டணம் நிராகரிக்கப்பட்டது.');await load();}catch(e){msg(e.message);}});}else btn(act,'ரசீது PDF','secondary',()=>printable('கட்டண ரசீது',[['ரசீது எண்',`TNH-R-${p.id.slice(0,8).toUpperCase()}`],['பெயர்',p.member?.name],['Member ID',p.member?.memberNumber||'வழங்கப்படவில்லை'],['மாவட்டம்',p.member?.district],['கட்டணம்',`₹${p.amount}`],['Transaction ID',p.transactionId],['தேதி',date(p.approvedAt||p.createdAt)],['நிலை',statusLabel(p.status)]]));});}
  const officerRows=$('#officeBearerRows');if(officerRows){officerRows.replaceChildren();if(!data.officeBearers?.length){const empty=document.createElement('div');empty.className='empty';empty.textContent='நிர்வாகிகள் விவரம் இன்னும் சேர்க்கப்படவில்லை.';officerRows.appendChild(empty);}else data.officeBearers.forEach(o=>{const item=document.createElement('div');item.className='notice-item';const title=document.createElement('strong');title.textContent=o.name;item.appendChild(title);const p=document.createElement('p');p.textContent=(o.district?`${o.position} • ${o.district}`:o.position)+(o.phone?` • செல்: ${o.phone}`:'');item.appendChild(p);btn(item,'நீக்கு','danger',async()=>{if(!confirm(`${o.name} – நிர்வாகி விவரத்தை நீக்கவா?`))return;try{await api(`/api/admin/office-bearers/${o.id}`,{method:'DELETE'});msg('நிர்வாகி விவரம் நீக்கப்பட்டது.',true);await load();}catch(e){msg(e.message);}});officerRows.appendChild(item);});}
  const renewals = $('#renewalRows'); renewals.replaceChildren();
  if (!data.renewals.length) { const tr=renewals.insertRow();const td=cell(tr,'td','Renewal கோரிக்கைகள் இல்லை.');td.colSpan=7; }
  data.renewals.forEach(r=>{const tr=renewals.insertRow();cell(tr,'td',`${r.member?.name || '—'} (${r.member?.memberNumber || '—'})`);cell(tr,'td',r.member?.district || '—');cell(tr,'td',`₹${r.amount}`);const tx=cell(tr,'td',r.transactionId);tx.style.wordBreak='break-all';cell(tr,'td',date(r.createdAt));const st=tr.insertCell();const badge=document.createElement('span');badge.className='status '+r.status;badge.textContent=statusLabel(r.status);st.appendChild(badge);const act=tr.insertCell();act.className='actions';if(r.status==='pending'){btn(act,'Approve','secondary',async()=>{if(!confirm('இந்த Renewal தொகையைச் சரிபார்த்தீர்களா?'))return;try{await api(`/api/admin/renewals/${r.id}/approve`,{method:'POST',body:'{}'});msg('₹100 மாதாந்திர உறுப்பினர் அட்டை Renewal அங்கீகரிக்கப்பட்டது.',true);await load();}catch(e){msg(e.message);}});btn(act,'Reject','danger',async()=>{if(!confirm('Renewal நிராகரிக்கவா?'))return;try{await api(`/api/admin/renewals/${r.id}/reject`,{method:'POST',body:'{}'});msg('Renewal கோரிக்கை நிராகரிக்கப்பட்டது.');await load();}catch(e){msg(e.message);}});}else if(r.status==='approved'){btn(act,'ரசீது PDF','secondary',()=>printable('Renewal கட்டண ரசீது',[['ரசீது எண்',`TNH-R-${r.id.slice(0,8).toUpperCase()}`],['பெயர்',r.member?.name],['Member ID',r.member?.memberNumber||'—'],['மாவட்டம்',r.member?.district],['கட்டணம்',`₹${r.amount}`],['Transaction ID',r.transactionId],['தேதி',date(r.approvedAt||r.createdAt)],['நிலை',statusLabel(r.status)]]));}});
  const notices=$('#noticeRows'), archivedNotices=$('#archivedNoticeRows');notices.replaceChildren();archivedNotices.replaceChildren();
  const activeItems=(data.notices||[]).filter(n=>n.archived!==true), archivedItems=(data.notices||[]).filter(n=>n.archived===true);
  if(!activeItems.length){const empty=document.createElement('div');empty.className='empty';empty.textContent='வெளியிடப்பட்ட அறிவிப்புகள் இல்லை.';notices.appendChild(empty);}
  if(!archivedItems.length){const empty=document.createElement('div');empty.className='empty';empty.textContent='Archive அறிவிப்புகள் இல்லை.';archivedNotices.appendChild(empty);}
  const renderNotice=(n,host,isArchived)=>{const item=document.createElement('div');item.className='notice-item';const title=document.createElement('strong');title.textContent=n.title;item.appendChild(title);const body=document.createElement('p');body.textContent=n.body;body.style.whiteSpace='pre-wrap';item.appendChild(body);const small=document.createElement('small');small.className='muted';small.textContent=(isArchived?'Archive: ':'வெளியிட்ட நாள்: ')+date(isArchived?n.archivedAt:n.createdAt)+(n.updatedAt?' • திருத்தம்: '+date(n.updatedAt):'');item.appendChild(small);if(!isArchived)btn(item,'Edit','secondary',()=>{editingNoticeId=n.id;$('#noticeTitle').value=n.title;$('#noticeBody').value=n.body;$('#noticeSubmit').textContent='மாற்றத்தைச் சேமிக்கவும்';$('#noticeCancelEdit').hidden=false;$('#noticeTitle').focus();});else btn(item,'மீண்டும் வெளியிடு','secondary',async()=>{if(!confirm('இந்த Archive அறிவிப்பை மீண்டும் வெளியிடவா?'))return;try{await api(`/api/admin/notices/${n.id}/restore`,{method:'POST',body:'{}'});msg('அறிவிப்பு மீண்டும் வெளியிடப்பட்டது.',true);await load();}catch(e){msg(e.message);}});btn(item,'நீக்கு','danger',async()=>{if(!confirm('இந்த அறிவிப்பை நிரந்தரமாக நீக்கவா?'))return;try{await api(`/api/admin/notices/${n.id}`,{method:'DELETE'});await refreshDashboardAfterNoticeChange();msg('அறிவிப்பு நீக்கப்பட்டது.',true);}catch(e){msg(e.message);}});host.appendChild(item);};
  activeItems.forEach(n=>renderNotice(n,notices,false)); archivedItems.forEach(n=>renderNotice(n,archivedNotices,true));
  await loadGalleryAlbums();
  await loadOrders();
  await loadFinance();
  updateDashboardSyncStatus('இப்போது புதுப்பிக்கப்பட்டது');
  } finally {
    dashboardLoading = false;
    if (dashboardReloadQueued) { dashboardReloadQueued = false; queueMicrotask(() => load().catch(e => msg(e.message))); }
  }
}
async function loadFinance(){
  const data=await api('/api/admin/finance');
  $('#financeIncome').textContent='₹'+Number(data.incomeTotal||0).toLocaleString('en-IN');
  $('#financeExpense').textContent='₹'+Number(data.expenseTotal||0).toLocaleString('en-IN');
  $('#financeBalance').textContent='₹'+Number(data.balance||0).toLocaleString('en-IN');
  const expenses=$('#expenseRows');expenses.replaceChildren();
  if(!data.expenses.length)cell(expenses.insertRow(),'td','செலவு பதிவுகள் இல்லை.').colSpan=4;
  data.expenses.forEach(e=>{const tr=expenses.insertRow();cell(tr,'td',date(e.date));const detail=tr.insertCell();detail.textContent=`${e.category} · ${e.description}${e.note?' · '+e.note:''}`;cell(tr,'td','₹'+Number(e.amount).toLocaleString('en-IN'));const action=tr.insertCell();btn(action,'நீக்கு','danger',async()=>{if(!confirm('இந்த செலவு பதிவை நீக்கவா?'))return;try{await api(`/api/admin/expenses/${e.id}`,{method:'DELETE'});msg('செலவு பதிவு நீக்கப்பட்டது.',true);await loadFinance();}catch(err){msg(err.message);}});});
  const income=$('#incomeRows');income.replaceChildren();
  if(!data.income.length)cell(income.insertRow(),'td','வரவு பதிவுகள் இல்லை.').colSpan=5;
  data.income.forEach(e=>{const tr=income.insertRow();cell(tr,'td',date(e.date));cell(tr,'td',e.source==='manual'?'கைமுறை வரவு':`${e.memberName||'—'}${e.memberNumber?' · '+e.memberNumber:''}`);cell(tr,'td',`${e.category||''} · ${e.description||''}${e.note?' · '+e.note:''}`);cell(tr,'td','₹'+Number(e.amount).toLocaleString('en-IN'));const action=tr.insertCell();if(e.source==='manual'){btn(action,'திருத்து','secondary',()=>{editingIncomeId=e.id;$('#incomeDate').value=e.date;$('#incomeCategory').value=e.category;$('#incomeDescription').value=e.description;$('#incomeAmount').value=e.amount;$('#incomeNote').value=e.note||'';$('#incomeSubmit').textContent='மாற்றத்தைச் சேமிக்கவும்';$('#incomeCancelEdit').hidden=false;$('#incomeForm').scrollIntoView({behavior:'smooth',block:'center'});});btn(action,'நீக்கு','danger',async()=>{if(!confirm('இந்த கைமுறை வரவு பதிவை நீக்கவா?'))return;try{await api(`/api/admin/incomes/${e.id}`,{method:'DELETE'});msg('கைமுறை வரவு நீக்கப்பட்டது.',true);await loadFinance();}catch(err){msg(err.message);}});}else action.textContent='Approved Payment';});
  const exportButton=$('#exportFinance');if(exportButton)exportButton.onclick=()=>{const rows=[['வகை','தேதி','பெயர் / விவரம்','தொகை','Transaction ID'],...data.income.map(e=>['வரவு',date(e.date),`${e.memberName} ${e.memberNumber}`,e.amount,e.transactionId]),...data.expenses.map(e=>['செலவு',date(e.date),`${e.category} - ${e.description}`,e.amount,''])];const q=v=>'"'+String(v??'').replaceAll('"','""')+'"';const blob=new Blob(['\uFEFF'+rows.map(r=>r.map(q).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='TN_NHMEF_Financial_Statement.csv';a.click();URL.revokeObjectURL(url);};
}
let editingIncomeId = null;
const incomeForm=$('#incomeForm');
function resetIncomeForm(){editingIncomeId=null;incomeForm?.reset();if($('#incomeDate'))$('#incomeDate').value=new Date().toISOString().slice(0,10);if($('#incomeSubmit'))$('#incomeSubmit').textContent='வரவைச் சேமிக்கவும்';if($('#incomeCancelEdit'))$('#incomeCancelEdit').hidden=true;}
if(incomeForm){$('#incomeDate').value=new Date().toISOString().slice(0,10);incomeForm.addEventListener('submit',async e=>{e.preventDefault();const button=$('#incomeSubmit');button.disabled=true;const payload={date:$('#incomeDate').value,category:$('#incomeCategory').value,description:$('#incomeDescription').value,amount:$('#incomeAmount').value,note:$('#incomeNote').value};const wasEditing=Boolean(editingIncomeId);try{await api(wasEditing?`/api/admin/incomes/${editingIncomeId}`:'/api/admin/incomes',{method:wasEditing?'PUT':'POST',body:JSON.stringify(payload)});resetIncomeForm();msg(wasEditing?'கைமுறை வரவு திருத்தப்பட்டது.':'கைமுறை வரவு சேமிக்கப்பட்டது.',true);await loadFinance();}catch(err){msg(err.message);}finally{button.disabled=false;}});$('#incomeCancelEdit').addEventListener('click',resetIncomeForm);}

const expenseForm=$('#expenseForm');
if(expenseForm){$('#expenseDate').value=new Date().toISOString().slice(0,10);expenseForm.addEventListener('submit',async e=>{e.preventDefault();const button=$('#expenseSubmit');button.disabled=true;try{await api('/api/admin/expenses',{method:'POST',body:JSON.stringify({date:$('#expenseDate').value,category:$('#expenseCategory').value,description:$('#expenseDescription').value,amount:$('#expenseAmount').value,note:$('#expenseNote').value})});expenseForm.reset();$('#expenseDate').value=new Date().toISOString().slice(0,10);msg('செலவு பதிவு சேமிக்கப்பட்டது.',true);await loadFinance();}catch(err){msg(err.message);}finally{button.disabled=false;}});}

$('#exportMembers').addEventListener('click', exportCsv);
const exportPaymentsButton=$('#exportPayments');
if(exportPaymentsButton) exportPaymentsButton.addEventListener('click', async()=>{
  try {
    const d=await api('/api/admin/data');
    const rows=[['பெயர்','மாவட்டம்','வகை','மாதம்','தொகை','Transaction ID','நிலை','தேதி'], ...(d.payments||[]).map(p=>[p.member?.name,p.member?.district,p.type,p.monthKey,p.amount,p.transactionId,statusLabel(p.status),date(p.approvedAt||p.createdAt)])];
    const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"';
    const blob=new Blob(['\uFEFF'+rows.map(r=>r.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
    const url=URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download='TN_NHMEF_Payments.csv'; a.click(); URL.revokeObjectURL(url);
  } catch(e) { msg(e.message); }
});
let editingNoticeId=null;
function cancelNoticeEdit(){editingNoticeId=null;$('#noticeForm').reset();$('#noticeSubmit').textContent='அறிவிப்பை வெளியிடு';$('#noticeCancelEdit').hidden=true;}
$('#noticeCancelEdit').addEventListener('click',cancelNoticeEdit);
$('#noticeForm').addEventListener('submit',async e=>{e.preventDefault();const button=$('#noticeSubmit');button.disabled=true;const editing=Boolean(editingNoticeId);try{const payload=JSON.stringify({title:$('#noticeTitle').value,body:$('#noticeBody').value});await api(editing?`/api/admin/notices/${editingNoticeId}`:'/api/admin/notices',{method:editing?'PUT':'POST',body:payload});cancelNoticeEdit();msg(editing?'அறிவிப்பு திருத்தப்பட்டு பழைய செய்தி மாற்றப்பட்டது.':'அறிவிப்பு வெளியிடப்பட்டது.',true);await load();}catch(err){msg(err.message);}finally{button.disabled=false;}});
$('#logout').addEventListener('click',async()=>{try{await api('/api/admin/logout',{method:'POST',body:'{}'});}catch{}sessionStorage.removeItem('tnnhmef_admin_csrf');location.replace('admin-login.html');});
const liveStatus = $('#liveStatus');
function updateDashboardSyncStatus(label) {
  if (!liveStatus) return;
  liveStatus.textContent = `● தானியங்கி புதுப்பிப்பு இயங்குகிறது · ${label}`;
  liveStatus.title = 'புதிய தகவல்கள் பின்னணியில் தானாகச் சரிபார்க்கப்படும்.';
}
async function checkDashboardUpdates() {
  if (document.visibilityState !== 'visible' || dashboardSyncBusy || dashboardLoading) return;
  dashboardSyncBusy = true;
  try {
    const state = await api('/api/admin/revision');
    if (state.revision && dashboardRevision && state.revision !== dashboardRevision) {
      updateDashboardSyncStatus('புதிய தகவல் கிடைத்தது');
      await load();
    } else {
      updateDashboardSyncStatus('Live');
    }
  } catch (e) {
    if (e.message && !/Session/.test(e.message)) updateDashboardSyncStatus('இணைப்பு சரிபார்க்கப்படுகிறது');
  } finally { dashboardSyncBusy = false; }
}
const memberPhoneSearch = $('#memberPhoneSearch');
if (memberPhoneSearch) {
  const applyMemberPhoneSearch = () => {
    const query = memberPhoneSearch.value.replace(/\D/g, '');
    const rows = Array.from($('#memberRows')?.rows || []);
    let visible = 0;
    rows.forEach(row => { const match = !query || (row.dataset.memberPhone || '').includes(query); row.hidden = !match; if (match) visible++; });
    const status = $('#memberSearchStatus');
    if (status) status.textContent = query ? (visible ? `${visible} உறுப்பினர் பதிவு(கள்) கிடைத்தது.` : 'இந்த மொபைல் எண்ணுக்கு உறுப்பினர் விவரம் கிடைக்கவில்லை.') : 'அனைத்து உறுப்பினர் விண்ணப்பங்களும் காட்டப்படுகின்றன.';
  };
  memberPhoneSearch.addEventListener('input', applyMemberPhoneSearch);
  const memberRowsHost = $('#memberRows');
  if (memberRowsHost) new MutationObserver(applyMemberPhoneSearch).observe(memberRowsHost, { childList: true });
}

load().catch(e=>msg(e.message));
// Server-Sent Events deliver cross-session changes immediately. The 12-second
// revision check remains as a fallback if the streaming connection is interrupted.
const liveUpdates = new EventSource('/api/admin/events');
liveUpdates.onmessage = event => {
  if (document.visibilityState !== 'visible') return;
  try {
    const update = JSON.parse(event.data);
    if (update.revision && dashboardRevision && update.revision !== dashboardRevision && !dashboardSyncBusy && !dashboardLoading) {
      updateDashboardSyncStatus('புதிய தகவல் கிடைத்தது');
      load().catch(e => msg(e.message));
    }
  } catch { /* Ignore malformed keep-alive or stale events. */ }
};
liveUpdates.onerror = () => updateDashboardSyncStatus('Live இணைப்பு மீண்டும் முயற்சிக்கப்படுகிறது');
setInterval(checkDashboardUpdates, 12000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkDashboardUpdates(); });

const officerLevel=$('#officerLevel');const officerDistrictField=$('#officerDistrictField');if(officerLevel){officerLevel.addEventListener('change',()=>{officerDistrictField.style.display=officerLevel.value==='district'?'block':'none';});fetch('/api/districts').then(r=>r.json()).then(d=>d.districts.forEach(x=>$('#officerDistrict').add(new Option(x,x)))).catch(()=>{});$('#officerForm').addEventListener('submit',async e=>{e.preventDefault();const button=$('#officerSubmit');button.disabled=true;try{await api('/api/admin/office-bearers',{method:'POST',body:JSON.stringify({name:$('#officerName').value,position:$('#officerPosition').value,phone:$('#officerPhone').value,level:officerLevel.value,district:$('#officerDistrict').value})});$('#officerForm').reset();officerDistrictField.style.display='none';msg('நிர்வாகி விவரம் சேர்க்கப்பட்டது.',true);await load();}catch(err){msg(err.message);}finally{button.disabled=false;}});}


async function loadGalleryAlbums(){
  const host=$('#galleryAlbumRows'); if(!host)return;
  try{
    const data=await api('/api/admin/gallery'); host.replaceChildren();
    if(!data.albums.length){const empty=document.createElement('div');empty.className='empty';empty.textContent='Gallery Album இன்னும் இல்லை.';host.appendChild(empty);return;}
    data.albums.slice().sort((a,b)=>String(b.eventDate).localeCompare(String(a.eventDate))).forEach(album=>{
      const item=document.createElement('div');item.className='notice-item';
      const title=document.createElement('strong');title.textContent=album.title;item.appendChild(title);
      const meta=document.createElement('p');meta.textContent=`${date(album.eventDate)}${album.district?' • '+album.district:''} • ${album.photos.length} புகைப்படங்கள் • ${album.isPublic?'Public':'Members Only'}`;item.appendChild(meta);
      const thumbs=document.createElement('div');thumbs.className='gallery-admin-thumbs';
      album.photos.slice(0,4).forEach(src=>{const img=document.createElement('img');img.src=src;img.alt=album.title;thumbs.appendChild(img);});item.appendChild(thumbs);
      btn(item,'Album நீக்கு','danger',async()=>{if(!confirm(`“${album.title}” Album மற்றும் அதிலுள்ள புகைப்படங்களை நீக்கவா?`))return;try{await api(`/api/admin/gallery/${album.id}`,{method:'DELETE'});msg('Gallery Album நீக்கப்பட்டது.',true);await loadGalleryAlbums();}catch(e){msg(e.message);}});
      host.appendChild(item);
    });
  }catch(e){host.textContent=e.message;}
}
function compressGalleryImage(file){
  return new Promise((resolve,reject)=>{
    if(!/^image\/(jpeg|png|webp)$/.test(file.type)){reject(new Error('JPG, PNG அல்லது WEBP புகைப்படங்களை மட்டும் தேர்வு செய்யவும்.'));return;}
    const reader=new FileReader();reader.onerror=()=>reject(new Error('புகைப்படத்தைப் படிக்க முடியவில்லை.'));reader.onload=()=>{
      const img=new Image();img.onerror=()=>reject(new Error('புகைப்படத்தைத் திறக்க முடியவில்லை.'));img.onload=()=>{
        const scale=Math.min(1,1280/Math.max(img.width,img.height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
        const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0,canvas.width,canvas.height);let quality=.72;let data=canvas.toDataURL('image/jpeg',quality);
        while(data.length>480000 && quality>.42){quality-=.07;data=canvas.toDataURL('image/jpeg',quality);}
        if(data.length>500000)reject(new Error('ஒரு புகைப்படத்தின் அளவைச் சுருக்க முடியவில்லை. சிறிய புகைப்படத்தைத் தேர்வு செய்யவும்.'));else resolve(data);
      };img.src=reader.result;
    };reader.readAsDataURL(file);
  });
}
const galleryDistrict=$('#galleryDistrict');
if(galleryDistrict) fetch('/api/districts').then(r=>r.json()).then(d=>d.districts.forEach(x=>galleryDistrict.add(new Option(x,x)))).catch(()=>{});
const galleryForm=$('#galleryForm');
if(galleryForm) galleryForm.addEventListener('submit',async e=>{
  e.preventDefault();const button=$('#gallerySubmit');const files=[...$('#galleryPhotos').files];
  if(!files.length||files.length>8){msg('1 முதல் 8 புகைப்படங்கள் வரை தேர்வு செய்யவும்.');return;}
  button.disabled=true;button.textContent='புகைப்படங்கள் தயாராகின்றன...';
  try{
    const photos=[];for(const file of files)photos.push(await compressGalleryImage(file));
    await api('/api/admin/gallery',{method:'POST',body:JSON.stringify({title:$('#galleryTitle').value,eventDate:$('#galleryDate').value,district:galleryDistrict.value,isPublic:$('#galleryIsPublic').checked,photos})});
    galleryForm.reset();msg('Gallery Album வெற்றிகரமாகச் சேர்க்கப்பட்டது.',true);await loadGalleryAlbums();
  }catch(err){msg(err.message);}finally{button.disabled=false;button.textContent='Gallery-ல் சேர்க்கவும்';}
});

async function loadOrders(){const host=$('#orderRows');if(!host)return;try{const d=await api('/api/admin/orders');host.replaceChildren();if(!d.orders.length){host.textContent='G.O.s / Orders இன்னும் பதிவேற்றப்படவில்லை.';return;}d.orders.forEach(o=>{const item=document.createElement('div');item.className='notice-item';const title=document.createElement('strong');title.textContent=o.title;const meta=document.createElement('p');meta.textContent='PDF • '+date(o.createdAt)+' • '+Math.ceil(o.size/1024)+' KB';const open=document.createElement('a');open.className='btn btn-outline-dark';open.href='/api/admin/orders/'+encodeURIComponent(o.id)+'/pdf';open.target='_blank';open.rel='noopener';open.textContent='PDF திறக்க';const del=btn(item,'நீக்கு','danger',async()=>{if(!confirm('இந்த G.O. / Order PDF-ஐ நீக்கவா?'))return;try{await api('/api/admin/orders/'+encodeURIComponent(o.id),{method:'DELETE'});msg('PDF நீக்கப்பட்டது.',true);await loadOrders();}catch(e){msg(e.message);}});item.append(title,meta,open);host.append(item);});}catch(e){host.textContent=e.message;}}
const ordersForm=$('#ordersForm');if(ordersForm)ordersForm.addEventListener('submit',async e=>{e.preventDefault();const file=$('#orderPdf').files[0];const title=$('#orderTitle').value.trim();const button=$('#orderSubmit');if(!file||file.type!=='application/pdf'||!file.name.toLowerCase().endsWith('.pdf')){msg('PDF கோப்பை மட்டும் தேர்வு செய்யவும்.');return;}if(file.size>4*1024*1024){msg('PDF கோப்பு 4 MB-க்குள் இருக்க வேண்டும்.');return;}button.disabled=true;button.textContent='Upload ஆகிறது...';try{const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onerror=()=>reject(new Error('PDF படிக்க முடியவில்லை.'));r.onload=()=>resolve(String(r.result));r.readAsDataURL(file);});await api('/api/admin/orders',{method:'POST',body:JSON.stringify({title,fileName:file.name,data})});ordersForm.reset();msg('G.O. / Orders PDF பதிவேற்றப்பட்டது.',true);await loadOrders();}catch(e){msg(e.message);}finally{button.disabled=false;button.textContent='PDF Upload செய்யவும்';}});

const backupButton=$('#downloadBackup');
if(backupButton) backupButton.addEventListener('click',async()=>{
  backupButton.disabled=true;try{const r=await fetch('/api/admin/backup',{credentials:'same-origin',headers:{'X-CSRF-Token':csrf}});if(!r.ok){let d={};try{d=await r.json();}catch{}throw new Error(d.message||'Backup பதிவிறக்கம் தோல்வியடைந்தது.');}const blob=await r.blob();const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`TN_NHMEF_Backup_${new Date().toISOString().slice(0,10)}.json`;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);msg('Database Backup பதிவிறக்கம் தொடங்கியது. பாதுகாப்பான இடத்தில் வைத்துக்கொள்ளவும்.',true);}catch(e){msg(e.message);}finally{backupButton.disabled=false;}
});
const clearButton=$('#clearTestData');
if(clearButton) clearButton.addEventListener('click',async()=>{
  const phrase=prompt('முதலில் Database Backup பதிவிறக்கம் செய்துள்ளீர்களா? TEST பதிவுகள் மட்டுமே நீங்கும். தொடர CLEAR TEST DATA என்று உள்ளிடவும்.');
  if(phrase!=='CLEAR TEST DATA')return;
  if(!confirm('TEST எனக் குறிக்கப்பட்ட உறுப்பினர்கள் மற்றும் அவர்களின் Payment / Renewal பதிவுகள் நிரந்தரமாக நீக்கப்படும். உண்மையான உறுப்பினர் பதிவுகள் நீங்காது. தொடரவா?'))return;
  clearButton.disabled=true;try{const result=await api('/api/admin/test-data/clear',{method:'POST',body:JSON.stringify({confirmText:phrase})});msg(result.message,true);await load();}catch(e){msg(e.message);}finally{clearButton.disabled=false;}
});
