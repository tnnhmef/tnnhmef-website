"use strict";
const $ = s => document.querySelector(s);
const api = async (url, options = {}) => {
  const response = await fetch(url, { credentials: 'same-origin', ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } });
  let data; try { data = await response.json(); } catch { data = { message: 'சர்வரிலிருந்து பதில் கிடைக்கவில்லை.' }; }
  if (!response.ok) throw new Error(data.message || 'செயல்பாடு தோல்வியடைந்தது.');
  return data;
};
let selectedPlan = '';
const planDetails = {
  registration: { amount: 100, label: '₹100 மாதாந்திர உறுப்பினர்', card: false },
  registration_card: { amount: 500, label: 'நலநிதி + 4 மாத உறுப்பினர் அட்டை', card: true }
};
function showFormMessage(message, color = '#a32929') {
  const el = $('#formMsg');
  el.textContent = message;
  el.style.color = color;
  el.classList.toggle('is-visible', Boolean(message));
}
function setStep(active) {
  ['step1','step2','step3'].forEach((id,i) => $('#'+id).classList.toggle('active', i === active-1));
}
$('#continuePayment').addEventListener('click', () => {
  const choice = document.querySelector('input[name="membershipPlan"]:checked');
  if (!choice) { alert('உறுப்பினர் வகையைத் தேர்வு செய்யவும்.'); return; }
  selectedPlan = choice.value;
  const plan = planDetails[selectedPlan];
  $('#selectedPlanText').textContent = `நீங்கள் தேர்வு செய்தது: ${plan.label} – ₹${plan.amount}`;
  const upi = new URL('upi://pay');
  upi.search = new URLSearchParams({ pa: 'tnnhmemployeesfederation@okhdfcbank', pn: 'TN NHM Employees Federation', am: String(plan.amount), cu: 'INR', tn: `TN NHMEF ${plan.label}` }).toString();
  $('#openUpiPayment').href = upi.toString();
  $('#openUpiPayment').setAttribute('aria-label', `₹${plan.amount} UPI மூலம் செலுத்தவும்`);
  $('#planSection').classList.add('hidden'); $('#paymentSection').classList.remove('hidden');
  setStep(2); window.scrollTo({top:0,behavior:'smooth'});
});
$('#paidContinue').addEventListener('click', async () => {
  const plan = planDetails[selectedPlan];
  if (!plan) return;
  $('#paymentSection').classList.add('hidden'); $('#formSection').classList.remove('hidden');
  $('#formPlanText').textContent = `தேர்வு செய்த கட்டணம்: ${plan.label} – ₹${plan.amount}`;
  $('#paidAmountDisplay').value = `₹${plan.amount}`;
  setStep(3); window.scrollTo({top:0,behavior:'smooth'});
});
$('#joinForm').addEventListener('submit', async e => {
  e.preventDefault();
  const form=e.currentTarget, message=$('#formMsg'), button=$('#submitJoin');
  const data=Object.fromEntries(new FormData(form).entries());
  if (!selectedPlan || !planDetails[selectedPlan]) { showFormMessage('முதலில் கட்டணத் தேர்வை முடிக்கவும்.'); return; }
  if (data.password !== data.confirmPassword) { showFormMessage('இரண்டு கடவுச்சொற்களும் ஒன்றாக இல்லை.'); return; }
  delete data.confirmPassword; data.membershipPlan=selectedPlan;
  delete data.memberPhoto;
  const photoFile = $('#memberPhoto')?.files?.[0];
  if (selectedPlan === 'registration_card' && !photoFile) { showFormMessage('₹500 உறுப்பினர் அட்டைக்குப் புகைப்படம் அவசியம்.'); return; }
  if (photoFile) {
    try { data.photoData = await compressMemberPhoto(photoFile); }
    catch (err) { showFormMessage(err.message || 'புகைப்படத்தைச் செயலாக்க முடியவில்லை.'); return; }
  }

  button.disabled=true; button.textContent='சமர்ப்பிக்கப்படுகிறது...'; showFormMessage('');
  try {
    const result=await api('/api/register',{method:'POST',body:JSON.stringify(data)});
    showFormMessage(`${result.message} விண்ணப்பக் குறிப்பு எண்: ${result.reference}. நிர்வாகம் கட்டணத்தைச் சரிபார்த்து ஒப்புதல் அளித்த பிறகு Member Login மூலம் தொடரலாம். 3 விநாடிகளில் Login பக்கத்திற்குச் செல்கிறீர்கள்...`, '#17643a');
    form.reset(); button.textContent='பதிவு வெற்றிகரமாக முடிந்தது';
    window.setTimeout(() => window.location.replace('member-login.html?registered=1'), 3000);
  } catch (err) {
    showFormMessage(err.message || 'பதிவு செய்ய முடியவில்லை. இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.');
    button.disabled=false; button.textContent='விண்ணப்பத்தைச் சமர்ப்பிக்கவும்';
  }
});

async function compressMemberPhoto(file){
  if(!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('JPG, PNG அல்லது WEBP புகைப்படத்தை மட்டும் தேர்வு செய்யவும்.');
  return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(new Error('புகைப்படத்தைப் படிக்க முடியவில்லை.'));reader.onload=()=>{const img=new Image();img.onerror=()=>reject(new Error('புகைப்படத்தைத் திறக்க முடியவில்லை.'));img.onload=()=>{const scale=Math.min(1,600/Math.max(img.width,img.height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);let q=.68,data=canvas.toDataURL('image/jpeg',q);while(data.length>220000&&q>.35){q-=.06;data=canvas.toDataURL('image/jpeg',q);}if(data.length>240000)reject(new Error('புகைப்படத்தின் அளவு அதிகமாக உள்ளது. சிறிய புகைப்படத்தைத் தேர்வு செய்யவும்.'));else resolve(data);};img.src=reader.result;};reader.readAsDataURL(file);});
}
