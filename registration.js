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
  if (!selectedPlan || !planDetails[selectedPlan]) { message.textContent='முதலில் கட்டணத் தேர்வை முடிக்கவும்.'; return; }
  if (data.password !== data.confirmPassword) { message.textContent='இரண்டு கடவுச்சொற்களும் ஒன்றாக இல்லை.'; message.style.color='#a32929'; return; }
  delete data.confirmPassword; data.membershipPlan=selectedPlan;
  button.disabled=true; button.textContent='சமர்ப்பிக்கப்படுகிறது...'; message.textContent='';
  try {
    const result=await api('/api/register',{method:'POST',body:JSON.stringify(data)});
    message.style.color='#17643a';
    message.textContent=`${result.message} விண்ணப்பக் குறிப்பு எண்: ${result.reference}. கட்டணத்தை நிர்வாகி சரிபார்த்து ஒப்புதல் அளித்த பிறகு கட்டண ரசீது நிர்வாகப் பதிவில் கிடைக்கும்.`;
    form.reset(); button.classList.add('hidden');
  } catch (err) { message.textContent=err.message; message.style.color='#a32929'; }
  finally { button.disabled=false; if(!button.classList.contains('hidden')) button.textContent='விண்ணப்பத்தைச் சமர்ப்பிக்கவும்'; }
});
