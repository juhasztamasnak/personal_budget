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
let rowStorage=false, storedSnapshot=null;
function saveEnvelope(previous,next,revision){
  if(!previous||Object.keys(previous).some(k=>!(k in next)))return {revision,state:next};
  const changes={};
  for(const [key,value] of Object.entries(next)){
    const before=previous[key];
    if(Array.isArray(value)){
      const rows=[];
      value.forEach((row,i)=>{
        if(JSON.stringify(row)!==JSON.stringify(before?.[i]))rows.push([i,row]);
      });
      if(rows.length||value.length!==before?.length)changes[key]={length:value.length,rows};
    }else if(JSON.stringify(before)!==JSON.stringify(value))changes[key]=value;
  }
  return Object.keys(changes).length?{revision,changes}:{revision,state:next};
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
    ({state,revision,rowStorage=false}=await response.json());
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
  if(rowStorage){
    storedSnapshot=JSON.parse(JSON.stringify(state));
    document.title="N01 • "+document.title;
    const label=document.createElement("strong");
    label.textContent="N01 • Külön próbaadatbázis";
    document.body.prepend(label);
  }
  locked=false;
  $('historyButton').disabled=$('backupButton').disabled=$('exitButton').disabled=false;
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
      body:JSON.stringify(saveEnvelope(storedSnapshot,next,revision))
    });
    if(response.status===409){
      locked=true;
      status('Az adatok megváltoztak. Töltsd újra az oldalt a folytatáshoz.');
      return false;
    }
    if(!response.ok)throw Error();
    ({revision}=await response.json());
    state=next;
    if(rowStorage)storedSnapshot=JSON.parse(JSON.stringify(next));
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
