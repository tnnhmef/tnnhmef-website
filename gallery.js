'use strict';
const host=document.getElementById('publicGalleryAlbums');
const date=value=>value?new Date(value).toLocaleDateString('ta-IN'):'—';
let galleryRevision='';
let galleryLoading=false;
async function loadPublicGallery(){
  if(galleryLoading)return;
  galleryLoading=true;
  try{
    const response=await fetch('/api/gallery',{cache:'no-store'});
    const data=await response.json();
    if(!response.ok)throw new Error(data.message||'Gallery ஏற்ற முடியவில்லை.');
    host.replaceChildren();
    if(!data.albums.length){host.textContent='பொதுமக்களுக்காக வெளியிடப்பட்ட புகைப்படங்கள் இன்னும் இல்லை.';return;}
    data.albums.forEach(album=>{
      const card=document.createElement('article');card.className='member-gallery-album';
      const title=document.createElement('h3');title.textContent=album.title;
      const meta=document.createElement('p');meta.className='gallery-meta';meta.textContent=date(album.eventDate)+(album.district?' • '+album.district:'');
      const grid=document.createElement('div');grid.className='member-gallery-photos';
      (album.photos||[]).forEach((src,index)=>{
        const img=document.createElement('img');img.src=src;img.alt=album.title+' '+(index+1);img.loading='lazy';
        img.addEventListener('click',()=>{const viewer=document.createElement('div');viewer.className='gallery-lightbox';const full=document.createElement('img');full.src=src;full.alt=img.alt;viewer.appendChild(full);viewer.addEventListener('click',()=>viewer.remove());document.body.appendChild(viewer);});
        grid.appendChild(img);
      });
      card.append(title,meta,grid);host.appendChild(card);
    });
  }catch(error){host.textContent=error.message;}
  finally{galleryLoading=false;}
}
async function checkPublicGallery(){
  if(document.visibilityState!=='visible'||galleryLoading)return;
  try{
    const response=await fetch('/api/public/revision',{cache:'no-store'});if(!response.ok)return;
    const data=await response.json();
    if(!galleryRevision)galleryRevision=data.revision||'';
    else if(data.revision&&data.revision!==galleryRevision){galleryRevision=data.revision;await loadPublicGallery();}
  }catch{}
}
async function startPublicGallery(){await loadPublicGallery();await checkPublicGallery();}
startPublicGallery();
setInterval(checkPublicGallery,15000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')checkPublicGallery();});
