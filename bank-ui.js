// The upload is a read-only preview. Budget entries and the review log share one save.
let bankPreview = null;
let bankChoices = new Map();
let bankBusy = false;
const providerEdits = new Map(), noteEdits = new Map();

function pickBox(group, row) {
  const all = !row;
  const label = all ? 'Összes kijelölése' : 'Kijelölés: '+(row.name || row.date+' · '+(row.description || row.kind));
  const split = group === 'transactions' && row?.splitId ? ' data-split-id="'+esc(row.splitId)+'"' : '';
  const virtual = group === 'transactions' && row?.virtual ? ' data-virtual' : '';
  return '<input'+split+virtual+' type="checkbox" aria-label="'+esc(label)+'" title="'+esc(label)+'" data-pick="'+group+'" '+
    (all ? 'data-all' : 'value="'+esc(row.id)+'"')+'>';
}
function pickButton(group,label) {
  return '<button type="button" data-picked-action="'+group+'" disabled>'+label+' (<span>0</span>)</button>';
}
function pickRows(group) {
  return [...document.querySelectorAll('input[data-pick="'+group+'"]:not([data-all])')];
}
document.addEventListener('change',e=>{
  const input = e.target, group = input.dataset.pick;
  if (!group) return;
  const rows = pickRows(group);
  if (input.hasAttribute('data-all')) rows.forEach(r=>{r.checked=input.checked;});
  const count = rows.filter(r=>r.checked).length;
  const all = document.querySelector('input[data-pick="'+group+'"][data-all]');
  all.checked = count>0 && count===rows.length;
  all.indeterminate = count>0 && count<rows.length;
  const button = document.querySelector('button[data-picked-action="'+group+'"]');
  button.disabled = !count;
  button.querySelector('span').textContent=count;
});

function withoutTransactions(ids) {
  const next = {...state, transactions:state.transactions.filter(t=>!ids.has(t.id))};
  if (state.bankRows) {
    next.bankRows = state.bankRows.filter(r=>!(ids.has(r.transactionId) && r.decision==='booked'))
      .map(r=>{
        if (!ids.has(r.transactionId)) return r;
        const {transactionId,...row}=r;
        return {...row,decision:'pending'};
      });
  }
  return next;
}

document.addEventListener('click',async e=>{
  const group=e.target.closest('button')?.dataset.pickedAction;
  if (!group || locked || saving || bankBusy) return;
  const selected=pickRows(group).filter(r=>r.checked);
  const ids=new Set(selected.filter(r=>!r.hasAttribute('data-virtual')).map(r=>r.value));
  const splitIds=new Set(selected.map(r=>r.dataset.splitId).filter(Boolean));
  const discard=group==='pending';
  const preview=discard && bankPreview!==null;
  const message=preview ? 'Kihagyod a kijelölt sorokat ebből az előnézetből?' :
    discard ? 'Elveted a kijelölt banki tételeket? A későbbi import is kihagyja őket.' : 'Törlöd a kijelölt tranzakciókat?';
  const details=splitIds.size ? ' A kijelölt Splitwise-vásárlások mindkét fél nézetéből törlődnek, a hozzájuk könyvelt tranzakcióval együtt.' : '';
  if (!selected.length || !confirm(selected.length+' tétel · '+message+details)) return;
  if (preview) {
    bankPreview=bankPreview.filter(r=>!ids.has(r.id));
    for (const id of ids) { bankChoices.delete(id); noteEdits.delete(id); }
    renderBank();
    return;
  }
  let next;
  if (discard) {
    next={...state,bankRows:state.bankRows.map(r=>ids.has(r.id)?{...r,decision:'discarded'}:r)};
  } else {
    const txIds=group==='booked' ? new Set(state.bankRows.filter(r=>ids.has(r.id)).map(r=>r.transactionId)) : ids;
    next=withoutTransactions(txIds);
    if (splitIds.size) next.splitwiseRows=state.splitwiseRows.filter(r=>!splitIds.has(r.id));
  }
  if (await commit(next)) status(selected.length+(discard?' tétel elvetve.':' tranzakció törölve.'));
});

function providerInfo(row) {
  const lines = row.memo.split('\n').map(s=>s.trim()).filter(Boolean);
  let name = '', key = '';
  if (row.kind === 'KÁRTYATRANZAKCIÓ' && lines.length >= 4) {
    name = lines.at(-1).replace(/\s+\d{5,}\s*$/, '').trim();
    if (/^vinted\b/i.test(name)) name = 'Vinted';
    key = name.toLocaleLowerCase('hu').replace(/\s+/g,' ');
  } else if (row.party) {
    name = lines[1] && !lines[1].includes(':') ? lines[1] : '';
    key = row.party;
  }
  return {name, key:row.owner + '/' + (key || row.id)};
}

function bankProvider(row, draft=false) {
  const {name,key} = providerInfo(row);
  const alias = draft && providerEdits.has(key) ? providerEdits.get(key) : state.bankAliases?.[key];
  return alias || name;
}

function annotationCells(row) {
  const {key} = providerInfo(row);
  return '<td><input aria-label="Szolgáltató / partner" maxlength="160" placeholder="Ismeretlen" data-provider="'+esc(key)+'" value="'+esc(bankProvider(row,true))+'"></td>'+
    '<td><input aria-label="Megjegyzés" maxlength="500" placeholder="Saját megjegyzés" data-note="'+esc(row.id)+'" value="'+esc(noteEdits.get(row.id) ?? row.note ?? '')+'"></td>';
}
const bankType = row => row.cents > 0 ? 'income' : 'expense';
const bankCategoryAvailable = c => !c.archived && !state.categories.find(p => p.id === c.parent)?.archived;

function existingMatches(row) {
  return state.transactions.filter(t => (t.owner || 'tomi') === row.owner &&
    t.date === row.date && t.type === bankType(row) && Math.round(t.amount * 100) === Math.abs(row.cents));
}

// Older budgets acquire the starter rule; an explicitly empty list stays empty.
function bankRules() {
  return state.bankRules ?? [{owner:'tomi', text:'SIMPLEP', cents:-895000,
    categoryId:'eabe7700-4921-510d-ac22-892b0a67cf2b'}];
}

const ruleText = text => text.trim().toLocaleLowerCase('hu').replace(/\s+/g,' ');

function suggestion(row) {
  if (existingMatches(row).length || availableSplits(row).some(r=>!r.links[row.owner])) return 'pending';
  if (row.party && (state.bankRows || []).some(r => r.party === row.party &&
      r.owner === row.owner && r.decision === 'own')) return 'own';
  const targets = new Set(bankRules().filter(rule => rule.owner === row.owner &&
    (rule.cents == null ? state.categories.some(c=>c.id === rule.categoryId && c.type === bankType(row)) :
      rule.cents === row.cents) && ruleText(row.memo).includes(ruleText(rule.text)))
    .map(rule => rule.categoryId));
  if (targets.size) {
    const category = state.categories.find(c => targets.has(c.id) && c.type === bankType(row) && bankCategoryAvailable(c));
    return targets.size === 1 && category ? 'cat/'+category.id : 'pending';
  }
  let name;
  if (row.cents > 0 && /közlemény:\s*munkabér\s*(?:\n|$)/i.test(row.memo)) name = 'Fizetés';
  if (row.cents < 0 && /közlemény:\s*edzés díj befizetés/i.test(row.memo)) name = 'Sport';
  if (row.cents < 0 && row.kind === 'KÁRTYATRANZAKCIÓ' &&
      /\b(ALDI|LIDL|TESCO|INTERSPAR|SPAR)\b/i.test(row.memo.split('\n').at(-1))) name = 'Élelmiszer';
  const category = state.categories.find(c => bankCategoryAvailable(c) && c.type === bankType(row) && c.name === name);
  return category ? 'cat/' + category.id :
    (name === 'Sport' && !state.categories.some(c=>c.type==='expense' && c.name===name) ? 'sport' : 'pending');
}

function bankItems() {
  const owner = $('bankOwner').value;
  const log = state.bankRows || [];
  if (!bankPreview) return log.filter(r => r.owner === owner && r.decision === 'pending');
  const known = new Set(log.map(r => r.id));
  return bankPreview.filter(r => !known.has(r.id)).map(r => ({...r, owner}));
}

function bankOption(value, label, choice) {
  return '<option value="' + esc(value) + '"' + (value === choice ? ' selected' : '') + '>' + esc(label) + '</option>';
}

function renderRules() {
  const owner = $('bankOwner').value;
  const entries = bankRules().map((rule,index) => {
    if (rule.owner !== owner) return '';
    const category = state.categories.find(c=>c.id === rule.categoryId);
    const label = category && bankCategoryAvailable(category) ? category.name : 'Inaktív kategória';
    return '<li>'+esc(rule.text)+' · '+(rule.cents == null ? 'Bármely összeg' : fmt(rule.cents/100))+' → '+esc(label)+
      ' <button type="button" data-remove-rule="'+index+'">Törlés</button></li>';
  }).join('');
  const choices = state.categories.filter(bankCategoryAvailable).map(c=>
    bankOption(c.id,(c.type === 'expense' ? 'Kiadás · ' : 'Bevétel · ')+categoryLabel(c),'')).join('');
  return '<details><summary>Állandó besorolások</summary><ul>'+entries+'</ul>'+
    '<form id="bankRuleForm" class="row"><label>Közlemény tartalmazza<input name="pattern" maxlength="160" required></label>'+
    '<label>Előjeles összeg (Ft, opcionális)<input name="amount" type="number" step="0.01" placeholder="Bármely összeg"></label>'+
    '<label>Kategória<select name="category" required>'+choices+'</select></label>'+
    '<button>Szabály mentése</button></form></details>';
}

function renderBank() {
  const rows = bankItems();
  const history = (state.bankRows || []).filter(r => r.owner === $('bankOwner').value && !['pending','discarded'].includes(r.decision));
  const bookedCount = history.filter(r=>r.decision === 'booked').length;
  const labels = {booked:'Könyvelve', own:'Saját átvezetés', skip:'Kimutatásból kihagyva', existing:'Meglévő tételhez kapcsolva'};
  const title = bankPreview ? 'Import előnézete' : 'Tisztázandó tételek';
  const count = bankPreview ? rows.length + ' új · ' + (bankPreview.length - rows.length) + ' már importált' :
    rows.length + ' tisztázandó';
  let previousGroup;
  const grouped = rows.map(r=>({r, pending:suggestion(r)==='pending'})).sort((a,b)=>b.pending-a.pending);
  const table = grouped.map(({r,pending}) => {
    const heading = bankPreview && pending !== previousGroup ?
      '<tr><th colspan="7">'+(pending ? 'Tisztázandó tételek' : 'Javasolt besorolások')+'</th></tr>' : '';
    previousGroup = pending;
    const choice = bankChoices.get(r.id) ?? suggestion(r);
    const matches = existingMatches(r);
    const options = [['pending','Tisztázandó'], ['own','Saját számlák közötti átvezetés'],
      ['skip','Kimutatásból kihagyva']];
    for (const split of availableSplits(r)) options.push(['split/'+split.id,'Splitwise · '+split.description+' · '+split.date]);
    for (const t of matches) options.push(['match/'+t.id,'Már rögzítve · '+t.description]);
    if (suggestion(r) === 'sport') options.push(['sport','Sport (új kategória)']);
    for (const c of state.categories.filter(c => bankCategoryAvailable(c) && c.type === bankType(r)))
      options.push(['cat/'+c.id, categoryLabel(c)]);
    return heading+'<tr><td>'+pickBox('pending',r)+'</td><td>'+esc(r.date)+'</td><td>'+esc(r.kind)+'<details><summary>Közlemény</summary><span style="white-space:pre-line">'+esc(r.memo || 'Nincs közlemény')+'</span></details>'+
      (availableSplits(r).length ? '<small>Lehetséges Splitwise-egyezés</small>' : '')+(matches.length ? '<small>Egyező dátumú és összegű rögzített tétel</small>' : '')+'</td><td>'+fmt(r.cents/100)+
      '</td>'+annotationCells(r)+'<td><select aria-label="Besorolás" data-bank-id="'+esc(r.id)+'">'+options.map(o=>bankOption(...o,choice)).join('')+'</select></td></tr>';
  }).join('');
  $('bankReview').innerHTML = renderRules()+'<div class="row"><h2>'+title+'</h2><span>'+count+'</span></div>'+
    (!bankPreview ? '<div class="row"><button id="bankClearBooked" '+(bookedCount ? '' : 'disabled')+'>Eddig felvett tranzakciók törlése ('+bookedCount+')</button>'+
      '<button id="bankDiscardPending" '+(rows.length ? '' : 'disabled')+'>Besorolásra váró tranzakciók elvetése ('+rows.length+')</button></div>' : '')+
    (rows.length ? pickButton('pending',bankPreview?'Kijelöltek kihagyása az előnézetből':'Kijelöltek elvetése')+'<div class="tablewrap"><table><thead><tr><th>'+pickBox('pending')+'</th><th>Dátum</th><th>Banki tétel</th><th>Összeg</th><th>Szolgáltató / partner</th><th>Megjegyzés</th><th>Besorolás</th></tr></thead><tbody>'+table+'</tbody></table></div>' : '')+
    '<div class="row">'+(rows.length ? '<button class="primary" id="bankSave">'+(bankPreview ? 'Import mentése' : 'Besorolások mentése')+'</button>' : '')+
    (bankPreview ? '<button id="bankCancel">Előnézet elvetése mentés nélkül</button>' : '')+'</div>'+
    (!bankPreview && history.length ? '<details id="bankHistory"><summary>Feldolgozott banki tételek ('+history.length+')</summary>'+
      (bookedCount ? pickButton('booked','Kijelöltek törlése') : '')+'<div class="tablewrap"><table><thead><tr><th>'+(bookedCount ? pickBox('booked') : '')+'</th><th>Dátum</th><th>Tétel</th><th>Összeg</th><th>Szolgáltató / partner</th><th>Megjegyzés</th><th>Besorolás</th></tr></thead><tbody>'+
      history.map(r=>'<tr><td>'+(r.decision==='booked'?pickBox('booked',r):'')+'</td><td>'+esc(r.date)+'</td><td>'+esc(r.kind)+'<details><summary>Közlemény</summary>'+esc(r.memo || 'Nincs közlemény')+'</details></td><td>'+
        fmt(r.cents/100)+'</td>'+annotationCells(r)+'<td>'+labels[r.decision]+
        (r.decision==='booked' ? '' : '<button type="button" data-edit-history="'+esc(r.id)+'">Szerkesztés / törlés</button>')+'</td></tr>').join('')+'</tbody></table></div><button id="bankAnnotations">Szolgáltatók és megjegyzések mentése</button></details>' : '');
}

function resetBank() {
  bankPreview = null;
  bankChoices.clear();
  providerEdits.clear();
  noteEdits.clear();
  $('bankFile').value = '';
  renderBank();
}

$('bankOwner').onchange = () => { resetBank(); $('bankMessage').textContent = ''; };
$('bankFile').onchange = async () => {
  const file = $('bankFile').files[0];
  if (!file || locked || bankBusy) return;
  resetBank();
  bankBusy = true;
  $('bankFile').disabled = $('bankOwner').disabled = true;
  try {
    const response = await fetch('/api/cib-preview', {method:'POST', body:file});
    const data = await response.json();
    if (!response.ok) throw Error(data.error);
    bankPreview = data.rows;
    $('bankMessage').textContent = 'A tisztázandó sorok mentés után is besorolhatók. Csak a kategóriához rendelt tételek kerülnek a költségvetésbe.';
    renderBank();
  } catch (error) {
    $('bankMessage').textContent = error.message || 'Az előnézet nem tölthető be.';
  } finally {
    bankBusy = false;
    $('bankFile').disabled = $('bankOwner').disabled = false;
  }
};

$('bankReview').onchange = e => {
  if (e.target.dataset.bankId) bankChoices.set(e.target.dataset.bankId, e.target.value);
};
$('bankReview').onsubmit = async e => {
  if (e.target.id !== 'bankRuleForm') return;
  e.preventDefault();
  if (bankBusy || saving || locked) return;
  const fields = e.target.elements;
  const rule = {owner:$('bankOwner').value, text:fields.pattern.value.trim(),
    cents:fields.amount.value === '' ? null : Math.round(fields.amount.valueAsNumber*100), categoryId:fields.category.value};
  const category = state.categories.find(c=>c.id===rule.categoryId);
  if (!rule.text || !category || (rule.cents !== null &&
      (!rule.cents || Math.abs(rule.cents)>1e14 || category.type !== bankType(rule)))) {
    $('bankMessage').textContent = 'Adj meg közleményrészletet és kategóriát. A megadott összeg kiadásnál negatív, bevételnél pozitív legyen.';
    return;
  }
  const rules = bankRules().filter(r=>r.owner!==rule.owner || r.cents!==rule.cents || ruleText(r.text)!==ruleText(rule.text) ||
    (rule.cents === null && state.categories.find(c=>c.id===r.categoryId)?.type !== category.type));
  if (await commit({...state, bankRules:[...rules,rule]})) $('bankMessage').textContent='Besorolási szabály mentve.';
};
$('bankReview').oninput = e => {
  const {provider, note} = e.target.dataset;
  if (note) noteEdits.set(note,e.target.value);
  if (provider) {
    providerEdits.set(provider,e.target.value);
    for (const input of $('bankReview').querySelectorAll('[data-provider]')) {
      if (input !== e.target && input.dataset.provider === provider) input.value = e.target.value;
    }
  }
};
$('bankReview').onclick = async e => {
  if (bankBusy || saving || locked) return;
  const historyId = e.target.dataset.editHistory;
  if (historyId && !bankPreview) {
    const row = state.bankRows.find(r => r.id === historyId && r.owner === $('bankOwner').value);
    if (!row || !['own','skip','existing'].includes(row.decision)) return;
    const dialog = $('bankHistoryDialog');
    dialog.dataset.rowId = historyId;
    dialog.querySelector('[role="alert"]').textContent = '';
    $('bankHistoryItem').textContent = [row.date,row.kind,fmt(row.cents/100)].join(' · ');
    dialog.showModal();
    return;
  }
  if (!bankPreview && ['bankClearBooked','bankDiscardPending'].includes(e.target.id)) {
    const owner = $('bankOwner').value;
    const booked = e.target.id === 'bankClearBooked';
    const log = state.bankRows || [];
    const affected = log.filter(r=>r.owner === owner && r.decision === (booked ? 'booked' : 'pending'));
    const who = owner === 'tomi' ? 'Tomi' : 'Timi';
    const message = booked ? 'Törlöd a banki importtal könyvelt tranzakciókat minden hónapból? A törölt sorok újra importálhatók.' :
      'Elveted a teljes tisztázandó listát minden hónapból? Ezeket a sorokat a következő import is kihagyja.';
    if (!affected.length || !confirm(who+' · '+affected.length+' tétel\n'+message)) return;
    const ids = new Set(affected.map(r=>r.id));
    const next = {...state};
    if (booked) {
      const txIds = new Set(affected.map(r=>r.transactionId));
      next.transactions = state.transactions.filter(t=>!txIds.has(t.id));
      next.bankRows = log.filter(r=>!ids.has(r.id));
    } else {
      next.bankRows = log.map(r=>ids.has(r.id) ? {...r,decision:'discarded'} : r);
    }
    if (await commit(next)) {
      for (const id of ids) { bankChoices.delete(id); noteEdits.delete(id); }
      $('bankMessage').textContent = who+' · '+affected.length+(booked ? ' könyvelt banki tétel törölve.' : ' tisztázandó tétel elvetve.');
    }
    return;
  }
  if (e.target.dataset.removeRule !== undefined) {
    const index = Number(e.target.dataset.removeRule);
    if (await commit({...state,bankRules:bankRules().filter((_,i)=>i!==index)})) $('bankMessage').textContent='Besorolási szabály törölve.';
    return;
  }
  if (e.target.id === 'bankCancel') { resetBank(); $('bankMessage').textContent = ''; return; }
  const annotationsOnly = e.target.id === 'bankAnnotations';
  if (!annotationsOnly && e.target.id !== 'bankSave') return;
  const log = new Map((state.bankRows || []).map(r=>[r.id,r]));
  const splitwiseRows = canonicalSplits(state);
  const transactions = [...state.transactions], categories = [...state.categories];
  const linked = new Set([...log.values()].map(r=>r.transactionId).filter(Boolean));
  for (const row of annotationsOnly ? [] : bankItems()) {
    const choice = bankChoices.get(row.id) ?? suggestion(row);
    let decision = choice, transactionId;
    if (choice.startsWith('split/')) {
      const split=splitwiseRows.find(r=>r.id===choice.slice(6));
      if (!split || (split.links[row.owner] && split.links[row.owner]!==row.id) ||
          splitwiseRows.some(r=>r!==split && Object.values(r.links).includes(row.id))) {
        $('bankMessage').textContent='Ezt a tételt már párosítottad.'; return;
      }
      split.links[row.owner]=row.id;
      const c=row.cents<0 ? splitCategory(split,categories) : categories.find(c=>c.type==='income' && c.name==='Egyéb') || categories.find(c=>c.type==='income');
      if (!c) { status('A könyveléshez hozz létre kategóriát.'); return; }
      transactionId='cib-'+row.id;
      transactions.push({id:transactionId,owner:row.owner,type:bankType(row),date:row.date,
        amount:Math.abs(row.cents)/100,categoryId:c.id,category:c.name,description:split.description});
      decision='booked';
    } else if (choice.startsWith('match/')) {
      transactionId = choice.slice(6);
      if (linked.has(transactionId)) {
        $('bankMessage').textContent = 'Egy rögzített tételhez csak egy banki sor kapcsolható. Ellenőrizd a kiválasztást.';
        return;
      }
      decision = 'existing';
    } else if (choice.startsWith('cat/') || choice === 'sport') {
      let c = choice === 'sport' ? categories.find(c=>c.type==='expense' && !c.parent && c.name==='Sport') :
        categories.find(c=>c.id === choice.slice(4));
      if (!c) {
        c = {id:crypto.randomUUID(), name:'Sport', type:'expense', parent:null, archived:false, color:'#60a5fa', icon:'◆'};
        categories.push(c);
      }
      transactionId = 'cib-'+row.id;
      const lines = row.memo.split('\n').filter(Boolean);
      const label = lines.find(s=>/^Közlemény:/i.test(s))?.replace(/^Közlemény:\s*/i,'') ||
        (row.kind==='KÁRTYATRANZAKCIÓ' ? lines.at(-1) : lines[1]) || row.kind;
      transactions.push({id:transactionId, type:bankType(row), date:row.date, owner:row.owner,
        amount:Math.abs(row.cents)/100, categoryId:c.id, category:c.name, description:label.slice(0,160)});
      decision = 'booked';
    }
    if (transactionId) linked.add(transactionId);
    log.set(row.id,{...row,decision,...(transactionId ? {transactionId} : {})});
  }
  const bankAliases = {...state.bankAliases};
  for (const [key, name] of providerEdits) {
    if (name.trim()) bankAliases[key] = name.trim();
    else delete bankAliases[key];
  }
  for (const [id,note] of noteEdits) {
    if (log.has(id)) log.set(id,{...log.get(id),note:note.trim()});
  }
  bankBusy = true;
  $('bankFile').disabled = $('bankOwner').disabled = true;
  try {
    if (await commit({...state, splitwiseRows, categories, transactions, bankAliases, bankRows:[...log.values()]})) {
      if (annotationsOnly) {
        providerEdits.clear();
        noteEdits.clear();
        renderBank();
      } else resetBank();
      $('bankMessage').textContent = 'A banki tételek besorolását mentettük.';
    }
  } finally {
    bankBusy = false;
    $('bankFile').disabled = $('bankOwner').disabled = false;
  }
};

$('cancelHistoryDelete').onclick = () => $('bankHistoryDialog').close();
$('confirmHistoryDelete').onclick = async () => {
  const dialog = $('bankHistoryDialog');
  const id = dialog.dataset.rowId;
  const row = state.bankRows?.find(r => r.id === id && r.owner === $('bankOwner').value);
  if (!row || !['own','skip','existing'].includes(row.decision) || saving || locked) return;
  const next = {...state, bankRows:state.bankRows.filter(r => r.id !== id)};
  if (await commit(next)) {
    noteEdits.delete(id);
    dialog.close();
    if ($('bankHistory')) $('bankHistory').open = true;
    $('bankMessage').textContent = 'A banki sor törölve.';
  }
};