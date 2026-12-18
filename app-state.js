'use strict';

// Shared browser state and persistence.
const $=id=>document.getElementById(id);
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const fmt=n=>new Intl.NumberFormat('hu-HU',{style:'currency',currency:'HUF',minimumFractionDigits:0,maximumFractionDigits:2}).format(n);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let state={transactions:[],assets:[],categories:[]}, revision=0, locked=true, saving=false;
function setFormOwner(form, row) {
  const profile = $('profile').value;
  if (row || profile !== 'both') {
    form.elements.owner.value = row ? ownerOf(row) : profile;
  } else {
    form.elements.owner.selectedIndex = -1;
  }
}
function status(message){
  $('notice').textContent=message;
  document.querySelectorAll('dialog [role="alert"]').forEach(alert=>alert.textContent=message);
}
async function load(){
  status('Helyi adatok betöltése…');
  try {
    const response=await fetch('/api/catalog-state', {cache:'no-store'});
    if(!response.ok){
      const hint=response.status===404
        ? 'Ezen a címen a kategóriakezelő nem érhető el. Indítsd el a friss Start.bat fájlt, és az általa megnyitott lapot használd.'
        : 'Az adatok lekérése sikertelen ('+response.status+'). Ellenőrizd a NOCTIS indítóablakának utolsó sorát.';
      status(hint);
      return;
    }
    ({state,revision}=await response.json());
  } catch {
    status('A böngésző nem kapott olvasható választ a NOCTIS-tól. Nyisd meg az indítóablakban kiírt pontos címet.');
    return;
  }
  if(revision===0){
    try {
      const raw=localStorage.getItem('noctis-budget-v1');
      if(raw!==null){
        const legacy=JSON.parse(raw);
        if(!Array.isArray(legacy?.transactions)||!Array.isArray(legacy?.assets))throw Error();
        if(legacy.transactions.length||legacy.assets.length){
          const migration=await fetch('/api/migrate',{
            method:'POST',headers:{'Content-Type':'application/json'},body:raw
          });
          if(!migration.ok)throw Error();
          const refreshed=await fetch('/api/catalog-state');
          if(!refreshed.ok)throw Error();
          ({state,revision}=await refreshed.json());
        }
      }
    } catch {
      status('A korábbi böngészőadatok átvitele sikertelen. Az eredeti adatok megmaradtak. Töltsd újra az oldalt az újrapróbálkozáshoz.');
      return;
    }
  }
  render();
  locked=false;
  $('backupButton').disabled=$('exitButton').disabled=false;
  status('');
  refreshSavingsHistory();
}
let pendingSave = null;
function commit(next){
  if(locked || saving) return Promise.resolve(false);
  pendingSave = writeChanges(next);
  return pendingSave;
}
async function writeChanges(next){
  if (next.splitwiseRows) next = {...next,splitwiseRows:cleanSplitLinks(next)};
  saving=true;
  status('Mentés…');
  try {
    const response=await fetch('/api/state',{
      method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({revision,state:next})
    });
    if(response.status===409){
      locked=true;
      status('Az adatok megváltoztak. Töltsd újra az oldalt a folytatáshoz.');
      return false;
    }
    if(!response.ok)throw Error();
    ({revision}=await response.json());
    state=next;
    render();
    refreshSavingsHistory();
    status('');
    return true;
  } catch {
    status('A mentést nem sikerült visszaigazolni. Ellenőrizd, hogy fut-e a NOCTIS.');
    return false;
  } finally {
    saving=false;
    pendingSave=null;
  }
}
