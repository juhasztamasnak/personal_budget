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
