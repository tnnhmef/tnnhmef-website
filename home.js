"use strict";
const menuButton=document.getElementById('menuButton');
const links=document.getElementById('mainLinks');
if(menuButton&&links){
  menuButton.addEventListener('click',()=>{const open=links.classList.toggle('open');menuButton.setAttribute('aria-expanded',String(open));});
  links.querySelectorAll('a').forEach(a=>a.addEventListener('click',()=>{links.classList.remove('open');menuButton.setAttribute('aria-expanded','false');}));
}
const year=document.getElementById('year');if(year)year.textContent=new Date().getFullYear();
function el(tag,className,text){const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;}
function showEmpty(target,message){target.replaceChildren(el('div','empty-state',message));}
async function loadNotices(){
  const target=document.getElementById('publicNotices');if(!target)return;
  try{
    const response=await fetch('/api/notices',{cache:'no-store'});if(!response.ok)throw new Error('Notices unavailable');
    const data=await response.json();target.replaceChildren();
    if(!Array.isArray(data.notices)||!data.notices.length){showEmpty(target,'தற்போது அறிவிப்புகள் இல்லை.');return;}
    data.notices.forEach(notice=>{
      const item=el('article','notice-item');item.appendChild(el('h3','',notice.title));item.appendChild(el('p','',notice.body));
      const date=new Date(notice.createdAt);item.appendChild(el('small','',Number.isNaN(date.getTime())?'':date.toLocaleDateString('ta-IN')));target.appendChild(item);
    });
  }catch{showEmpty(target,'அறிவிப்புகளை ஏற்ற முடியவில்லை. பின்னர் மீண்டும் முயற்சிக்கவும்.');}
}
async function loadOfficers(){
  const stateTarget=document.getElementById('stateContacts');
  const districtTarget=document.getElementById('districtOfficers');
  const districtSection=document.getElementById('districtGovernance');
  const districtNav=document.querySelector('.district-nav-link');
  try{
    const response=await fetch('/api/office-bearers',{cache:'no-store'});if(!response.ok)throw new Error('Office bearers unavailable');
    const data=await response.json();const all=Array.isArray(data.officeBearers)?data.officeBearers:[];
    const stateList=all.filter(person=>person.level==='state');
    const districtList=all.filter(person=>person.level==='district');
    // Keep the official state contacts supplied in the HTML when the Admin list is empty.
    if(stateTarget&&stateList.length){stateTarget.replaceChildren();stateList.forEach(person=>{
      const card=el('article','leader');card.appendChild(el('span','leader-role',person.position));card.appendChild(el('strong','leader-name',person.name));
      if(person.phone){const phone=el('a','',person.phone);phone.href='tel:'+String(person.phone).replace(/[^0-9+]/g,'');card.appendChild(phone);}stateTarget.appendChild(card);
    });}
    if(districtTarget&&districtList.length){
      districtTarget.replaceChildren();
      districtList.forEach(person=>{const card=el('article','officer');card.appendChild(el('strong','',person.name));card.appendChild(el('span','',person.district?`${person.position} · ${person.district}`:person.position));if(person.phone)card.appendChild(el('span','',`தொடர்பு: ${person.phone}`));districtTarget.appendChild(card);});
      if(districtSection)districtSection.hidden=false;
      if(districtNav)districtNav.hidden=false;
    } else {
      if(districtSection)districtSection.hidden=true;
      if(districtNav)districtNav.hidden=true;
    }
  }catch{
    // Keep the official state contacts in place. Do not show an empty district block.
    if(districtSection)districtSection.hidden=true;
    if(districtNav)districtNav.hidden=true;
  }
}
// Refresh public announcements and committee information in the background without reloading the page.
let publicContentRevision='';
let publicContentSyncBusy=false;
async function checkPublicContentUpdates(){
  if(document.visibilityState!=='visible'||publicContentSyncBusy)return;
  publicContentSyncBusy=true;
  try{
    const response=await fetch('/api/public/revision',{cache:'no-store'});
    if(!response.ok)return;
    const data=await response.json();
    if(!publicContentRevision)publicContentRevision=data.revision||'';
    else if(data.revision&&data.revision!==publicContentRevision){
      publicContentRevision=data.revision;
      await Promise.all([loadNotices(),loadOfficers()]);
    }
  }catch{}
  finally{publicContentSyncBusy=false;}
}
Promise.all([loadNotices(),loadOfficers()]).then(checkPublicContentUpdates);
setInterval(checkPublicContentUpdates,15000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')checkPublicContentUpdates();});
