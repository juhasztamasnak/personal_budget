'use strict';

// Backup and orderly shutdown.
const sessionDialog = $('sessionDialog');
let sessionBusy = false;
function sessionMessage(title, message, path = '') {
  $('sessionTitle').textContent = title;
  $('sessionMessage').textContent = message;
  $('sessionPath').textContent = path;
  $('sessionPath').hidden = !path;
}
function unfinishedImport() {
  const saved = new Set((state.splitwiseRows || []).map(row => row.id));
  return !!$('receiptInput').value.trim() || !$('receiptForm').hidden || (bankPreview && bankItems().length) || bankChoices.size || noteEdits.size ||
    providerEdits.size || splitChoices.size || splitPreview?.some(row => !saved.has(row.id));
}
async function sessionAction(exit, discard = false) {
  if (sessionBusy) return;
  if (!sessionDialog.open) sessionDialog.showModal();
  $('sessionDiscard').hidden = true;
  $('sessionBack').hidden = true;
  sessionBusy = true;
  try {
    sessionMessage(exit ? 'Kilépés' : 'Biztonsági másolat', 'Folyamatban…');
    if (pendingSave && !await pendingSave) throw Error('A folyamatban lévő mentés sikertelen. Ellenőrizd a módosításaidat.');
    if (bankBusy || splitLoading) throw Error('Az import feldolgozása folyamatban van. Próbáld újra a befejezése után.');
    if (exit && !discard && unfinishedImport()) {
      sessionMessage('Félbehagyott import', 'A még nem mentett importsorok vagy módosítások kilépéskor elvesznek.');
      $('sessionBack').hidden = $('sessionDiscard').hidden = false;
      $('sessionBack').focus();
      return;
    }
    const response = await fetch(exit ? '/api/shutdown' : '/api/backup', {
      method:'POST', headers:{'Content-Type':'application/json'}, body:''
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error);
    sessionMessage(exit ? 'A NOCTIS leállt' : 'Biztonsági másolat elkészült',
      exit ? 'Bezárhatod a böngészőlapot. Újraindítás a Start.bat fájllal.' : 'Az ellenőrzött másolat helye', data.backup);
    locked = exit || locked;
    $('sessionBack').hidden = exit;
    if (exit) sessionDialog.dataset.closed = 'true';
  } catch (error) {
    sessionMessage('A művelet sikertelen', error.message);
    $('sessionBack').hidden = false;
  } finally {
    sessionBusy = false;
  }
}
sessionDialog.addEventListener('cancel', event => {
  if (sessionBusy || sessionDialog.dataset.closed) event.preventDefault();
});
$('backupButton').onclick = () => sessionAction(false);
$('exitButton').onclick = () => sessionAction(true);
$('sessionBack').onclick = () => sessionDialog.close();
$('sessionDiscard').onclick = () => sessionAction(true, true);

// Keep recovery separate from the existing one-click manual backup.
{
  const dialog=$('restoreDialog'), list=$('backupList'), keep=$('keepCount');
  const info=$('restoreInfo'), preview=$('restorePreview'), restore=$('restoreConfirm');
  let selected, busy=false;
  function reset(){
    selected=null;
    restore.hidden=true;
    info.textContent='';
  }
  async function run(action){
    if(busy)return;
    const id=list.value;
    busy=true;
    for(const el of [list,keep,preview,restore,$('restoreClose')])el.disabled=true;
    info.textContent='Ellenőrzés folyamatban…';
    try{
      if(pendingSave && !await pendingSave)throw Error('Sikertelen mentés.');
      if(action==='restore' && (locked||bankBusy||splitLoading||unfinishedImport()))
        throw Error('Fejezd be a függőben lévő műveleteket a visszaállítás előtt.');
      const payload=action==='restore'
        ? {action,id,token:selected.token,revision:selected.current,confirm:true}
        : {action,id,keep:Number(keep.value)};
      const response=await fetch('/api/recovery',{method:'POST',
        headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const result=await response.json();
      if(!response.ok)throw Error(result.error);
      reset();
      if(action==='restore'){
        locked=true;
        location.reload();
        return;
      }
      if(action==='preview'){
        selected={token:result.token,current:revision};
        info.textContent='Ellenőrzött mentés • '+result.days+' nap megtakarítási előzmény\n'+
          'Tranzakciók: '+state.transactions.length+' → '+result.transactions+
          '\nMegtakarítások: '+state.assets.length+' → '+result.assets+
          '\nA jelenlegi adatokról előbb külön másolat készül. A többi megnyitott lapot töltsd újra.';
        restore.hidden=false;
        return;
      }
      keep.replaceChildren(...[0,5,10,30,60].map(n=>new Option(n?n+' legutóbbi':'Összes',String(n))));
      keep.value=String(result.keep);
      const kinds={auto:'Automatikus',safety:'Visszaállítás előtti',manual:'Kézi vagy korábbi'};
      list.replaceChildren(...result.items.map(b=>new Option(
        new Date(b.time).toLocaleString('hu-HU')+' · '+kinds[b.kind]+' · '+Math.ceil(b.size/1024)+' KB',b.id)));
      if(!list.value)info.textContent='Még nincs mentés.';
      else if(action==='limit')info.textContent='Megőrzési beállítás mentve.';
      keep.dataset.saved=keep.value;
    }catch(error){
      reset();
      if(action==='limit')keep.value=keep.dataset.saved;
      info.textContent=error.message;
    }finally{
      busy=false;
      for(const el of [list,keep,restore,$('restoreClose')])el.disabled=false;
      preview.disabled=!list.value;
    }
  }
  $('historyButton').onclick=()=>{
    reset();list.replaceChildren();keep.replaceChildren();dialog.showModal();run('list');
  };
  dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  $('restoreClose').onclick=()=>dialog.close();
  list.onchange=reset;
  keep.onchange=()=>{
    if(Number(keep.value)&&!confirm('A korláton felüli automatikus mentések a következő automatikus mentéskor törlődnek. Folytatod?')){
      keep.value=keep.dataset.saved;return;
    }
    run('limit');
  };
  preview.onclick=()=>run('preview');
  restore.onclick=()=>{
    if(selected && confirm('Visszaállítod mindkét profil adatait a kiválasztott mentésből?'))run('restore');
  };
}
