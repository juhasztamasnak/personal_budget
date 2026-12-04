const splitOther = owner => owner === 'tomi' ? 'timi' : 'tomi';
const splitName = owner => owner === 'tomi' ? 'Tomi' : 'Timi';
let splitPreview = null;
let splitLoading = false;

function splitEligible(row, owner, bank, manual=false) {
  const sign = owner === row.payer ? -1 : 1;
  return bank.owner === owner && bank.cents === sign * row.cents &&
    !['discarded', 'skip'].includes(bank.decision) && (row.payment || bank.decision !== 'own') &&
    (manual || row.links?.[owner]===bank.id || Math.abs(Date.parse(bank.date) - Date.parse(row.date)) <= 3 * 86400000);
}

function splitCandidates(rows, banks, month) {
  const used = new Set(rows.flatMap(r => Object.values(r.links)));
  const legs = [];
  const counts = new Map();
  for (const row of rows) {
    for (const owner of row.payment ? [row.payer, splitOther(row.payer)] : [row.payer]) {
      const current = banks.find(b => b.id === row.links[owner] && splitEligible(row, owner, b));
      const options = banks.filter(b => splitEligible(row, owner, b) && (!used.has(b.id) || b === current));
      if (!current) for (const b of options) counts.set(b.id, (counts.get(b.id) || 0) + 1);
      legs.push({row, owner, current, options});
    }
  }
  for (const leg of legs) leg.unique = !leg.current && leg.options.length === 1 && counts.get(leg.options[0].id) === 1;
  return legs.filter(l=>l.row.date.startsWith(month+'-'));
}

function manualMovement(t) {
  return {id:'manual/'+t.id, transactionId:t.id, owner:ownerOf(t), date:t.date,
    cents:Math.round(t.amount*100)*(t.type==='expense'?-1:1), memo:t.description, decision:'manual'};
}

function splitSources(data) {
  const banks = data.bankRows || [];
  const byTx = new Map(banks.filter(b=>b.transactionId).map(b=>[b.transactionId,b]));
  const manual = data.transactions.filter(t=>!byTx.has(t.id)).map(manualMovement);
  return [...banks,...manual];
}

// A manual entry may later acquire a bank statement line.
function canonicalSplits(data) {
  const byTx = new Map((data.bankRows || []).filter(b=>b.transactionId).map(b=>[b.transactionId,b.id]));
  return (data.splitwiseRows || []).map(r=>({...r,links:Object.fromEntries(
    Object.entries(r.links).map(([owner,id])=>[owner,id.startsWith('manual/') ? byTx.get(id.slice(7)) || id : id]))}));
}

function cleanSplitLinks(data) {
  const sources=new Map(splitSources(data).map(b=>[b.id,b]));
  return canonicalSplits(data).map(r=>({...r,links:Object.fromEntries(
    Object.entries(r.links).filter(([owner,id])=>{
      const b=sources.get(id);
      return b && splitEligible(r,owner,b);
    }))}));
}

function splitCategory(r, categories) {
  const names = {Groceries:'Élelmiszer','Dining out':'Éttermek',Furniture:'Vásárlás',
    'TV/Phone/Internet':'Előfizetések','Utilities - Other':'Lakhatás',Sports:'Sport'};
  const expenses = categories.filter(c=>c.type==='expense');
  return expenses.find(c=>c.id===r.categoryId) || expenses.find(c=>c.name===(names[r.category] || r.category)) ||
    expenses.find(c=>c.name==='Egyéb') || expenses[0];
}

function splitReport(data, profile, shared) {
  const sources = new Map(splitSources(data).map(b=>[b.id,b]));
  const byTx = new Map(data.transactions.map(t=>[t.id,t]));
  const replaced = new Set(), purchases = [];
  for (const r of canonicalSplits(data)) {
    let entry, source;
    for (const [owner,id] of Object.entries(r.links)) {
      const b=sources.get(id), t=byTx.get(b?.transactionId);
      if (!b || !splitEligible(r,owner,b)) continue;
      source=b;
      if (!t || ownerOf(t)!==owner || t.type!==bankType(b) || Math.round(t.amount*100)!==Math.abs(b.cents)) continue;
      entry=t;
      if (shared || (r.payment && profile==='both')) replaced.add(t.id);
    }
    if (!shared || r.payment) continue;
    const c=splitCategory(r,data.categories || []);
    const movement=entry || {id:'split/'+r.id,type:'expense',categoryId:c?.id,category:c?.name || r.category};
    const origin=source ? (source.decision==='manual'?'Kézi':source.decision==='existing'?'Kézi + CIB':'CIB')+' + Splitwise' : 'Splitwise';
    for (const [owner,cents] of [[r.payer,r.cents-r.otherCents],[splitOther(r.payer),r.otherCents]]) {
      if (cents) purchases.push({...movement,...(c && r.categoryId===c.id ? {categoryId:c.id,category:c.name} : {}),date:r.date,description:r.description,splitId:r.id,payer:r.payer,
        origin,virtual:!entry,owner,amount:cents/100});
    }
  }
  return [...data.transactions.filter(t=>!replaced.has(t.id)),...purchases];
}

function purchaseList(rows,profile) {
  if (profile!=='both') return rows;
  const merged=new Map(), result=[];
  for (const t of rows) {
    if (!t.splitId) { result.push(t); continue; }
    const prior=merged.get(t.splitId);
    if (prior) prior.amount+=t.amount;
    else { const item={...t,owner:t.payer}; merged.set(t.splitId,item); result.push(item); }
  }
  return result;
}

function availableSplits(bank, data=state) {
  return canonicalSplits(data).filter(r=>(r.payment || r.payer===bank.owner) &&
    (!r.links[bank.owner] || r.links[bank.owner]===bank.id) && splitEligible(r,bank.owner,bank));
}

function splitAllRows() {
  const rows = new Map(canonicalSplits(state).map(r=>[r.id,r]));
  for (const r of splitPreview || []) if (!rows.has(r.id)) rows.set(r.id,r);
  return [...rows.values()];
}

const splitChoices=new Map();
const choiceKey=(id,owner)=>JSON.stringify([id,owner]);

function splitCategoryOptions(current) {
  return state.categories.filter(c=>c.type==='expense' && (c.id===current || bankCategoryAvailable(c)))
    .map(c=>bankOption(c.id,categoryLabel(c),current)).join('');
}

function syncSplitSelection(panel) {
  const boxes=[...panel.querySelectorAll('[data-split-pick]')];
  const count=boxes.filter(b=>b.checked).length;
  const all=panel.querySelector('[data-split-all]');
  if (!all) return;
  all.checked=count>0 && count===boxes.length;
  all.indeterminate=count>0 && count<boxes.length;
  panel.querySelector('[data-batch-save]').disabled=!count || !panel.querySelector('[data-batch-category]').value;
  panel.querySelector('[data-batch-count]').textContent=count+' kijelölve';
}

function renderSplit() {
  const month = $('splitMonth').value;
  const rows = splitAllRows();
  const sources=splitSources(state);
  const legs = splitCandidates(rows,sources,month);
  const used=new Set(rows.flatMap(r=>Object.values(r.links)));
  const known = new Set((state.splitwiseRows || []).map(r=>r.id));
  const added = (splitPreview || []).filter(r=>!known.has(r.id)).length;
  $('splitSummary').textContent = splitPreview ? added+' új sor · '+(splitPreview.length-added)+' már mentve' : '';
  const openHistory=$('splitReview').querySelector('details[data-history]')?.open;
  function group(items,pending) {
    return '<div data-split-group>'+(items.some(l=>!l.row.payment)?'<div class="split-tools"><label><input type="checkbox" data-split-all> Összes kiadás</label><span data-batch-count>0 kijelölve</span>'+
    '<select aria-label="Közös költségkategória" data-batch-category>'+bankOption('','Válassz költségkategóriát','')+splitCategoryOptions('')+'</select>'+
    '<button data-batch-save disabled>Kijelöltek kategóriájának mentése</button></div>':'')+
    items.map(({row:r,owner,current,options,unique})=>{
      const part = who => r.payment ? '—' : fmt((who === r.payer ? r.cents-r.otherCents : r.otherCents)/100);
      const extra=sources.filter(b=>!used.has(b.id) && !options.includes(b) && splitEligible(r,owner,b,true));
      const initial=splitChoices.get(choiceKey(r.id,owner)) ?? (current?.id || (!known.has(r.id) && unique ? options[0].id : (!known.has(r.id) && options.length ? 'choose' : '')));
      const label=b=>b.date+' · '+fmt(b.cents/100)+' · '+(b.decision==='manual'?'Kézi · '+b.memo:'CIB · '+(bankProvider(b) || b.memo || b.kind));
      const choices=options.map(b=>bankOption(b.id,label(b),initial)).join('')+
        (extra.length?'<optgroup label="Azonos összeg, távolabbi dátum">'+extra.map(b=>bankOption(b.id,label(b),initial)).join('')+'</optgroup>':'');
      const picker=choices ? '<select aria-label="Kapcsolódó tétel" data-split="'+esc(r.id)+'" data-owner="'+owner+'">'+
        (initial==='choose'?bankOption('choose','Válassz az egyezésekből',initial):'')+bankOption('','Önálló tétel',initial)+choices+'</select>' :
        '<small>Nincs szabad, azonos összegű és irányú tétel ezen a számlán.</small>';
      const category=splitCategory(r,state.categories);
      const pick=r.payment?'':'<input type="checkbox" data-split-pick="'+esc(r.id)+'" aria-label="'+esc(r.description+' kijelölése')+'">';
      return '<div class="split-line"><div class="split-item">'+pick+'<div><strong>'+esc(r.description)+'</strong><small>'+esc(r.date)+' · '+
        esc(r.payment?'Elszámolás':category?categoryLabel(category):r.category)+'</small></div></div>'+
        '<div><b>'+fmt((owner===r.payer?-1:1)*r.cents/100)+'</b> · '+splitName(owner)+
        (r.payment?'':'<small>Tomi '+part('tomi')+' · Timi '+part('timi')+'</small>')+'</div>'+
        '<div><small>'+(current?'Párosítva':unique?'Javasolt egyezés':choices?'Párosítás':'Önálló tétel')+'</small>'+picker+'</div>'+
        '<div class="split-buttons">'+(owner===r.payer?'<button data-accept-split="'+esc(r.id)+'">'+(known.has(r.id)?'Mentés':'Elfogadás')+
        '</button><button data-edit-split="'+esc(r.id)+'">Szerkesztés</button>':'')+'</div></div>';
    }).join('')+(pending?'<button id="splitSave" class="primary">Import és kiválasztott párok mentése</button>':'')+'</div>';
  }
  const pending=legs.filter(l=>!known.has(l.row.id)), history=legs.filter(l=>known.has(l.row.id));
  const size=items=>new Set(items.map(l=>l.row.id)).size;
  $('splitReview').innerHTML=(pending.length?'<h3>Mentésre vár ('+size(pending)+')</h3>'+group(pending,true):
    '<p class="muted">Nincs mentésre váró tétel ebben a hónapban.</p>')+
    (history.length?'<details data-history '+(openHistory?'open':'')+'><summary>Mentett tételek ('+size(history)+')</summary>'+group(history,false)+'</details>':'');

}

$('splitMonth').onchange = () => { splitChoices.clear(); splitPreview=null; $('splitFile').value=''; renderSplit(); };
$('splitFile').onchange = async () => {
  const file=$('splitFile').files[0];
  splitChoices.clear(); splitPreview=null;
  renderSplit();
  if (!file || splitLoading) return;
  splitLoading=true;
  $('splitFile').disabled=$('splitMonth').disabled=true;
  try {
    const response=await fetch('/api/splitwise-preview/'+$('splitMonth').value,{method:'POST',body:file});
    const result=await response.json();
    if (!response.ok) throw Error(result.error);
    splitPreview=result.rows;
    renderSplit();
  } catch (error) { $('splitSummary').textContent=error.message; }
  finally { splitLoading=false; $('splitFile').disabled=$('splitMonth').disabled=false; }
};

$('splitReview').onchange=e=>{
  const panel=e.target.closest('[data-split-group]');
  if (!panel) return;
  if (e.target.hasAttribute('data-split-all')) {
    for (const box of panel.querySelectorAll('[data-split-pick]')) box.checked=e.target.checked;
  }
  syncSplitSelection(panel);
  if (e.target.dataset.split) splitChoices.set(choiceKey(e.target.dataset.split,e.target.dataset.owner),e.target.value);
};

function forgetSplit(id) {
  splitChoices.delete(choiceKey(id,'tomi'));
  splitChoices.delete(choiceKey(id,'timi'));
  if (splitPreview) splitPreview=splitPreview.filter(r=>r.id!==id);
}

$('splitReview').onclick = async e => {
  if (locked || saving || splitLoading) return;
  const edit=e.target.dataset.editSplit;
  if (edit) {
    const row=splitAllRows().find(r=>r.id===edit);
    if (!row) return;
    const form=$('splitEditForm');
    form.dataset.id=edit;
    form.elements.description.value=row.description;
    form.elements.category.value=row.category;
    form.elements.category.disabled=row.payment;
    const field=form.elements.expenseCategory;
    field.innerHTML=bankOption('','Automatikus besorolás',row.categoryId || '')+splitCategoryOptions(row.categoryId);
    field.disabled=row.payment;
    form.elements.date.value=row.date;
    form.elements.payer.value=row.payer;
    form.elements.amount.value=row.cents/100;
    form.elements.other.value=row.otherCents/100;
    form.elements.other.disabled=row.payment;
    $('splitEditError').textContent='';
    $('splitEditDialog').showModal();
    return;
  }
  const id=e.target.dataset.acceptSplit;
  const batch=e.target.hasAttribute('data-batch-save');
  const panel=e.target.closest('[data-split-group]');
  if (!id && !batch && e.target.id!=='splitSave') return;
  const selection=batch ? new Set([...panel.querySelectorAll('[data-split-pick]:checked')].map(b=>b.dataset.splitPick)) : null;
  const category=batch && state.categories.find(c=>c.id===panel.querySelector('[data-batch-category]').value && c.type==='expense' && bankCategoryAvailable(c));
  if (batch && (!selection.size || !category)) return;
  const all=splitAllRows(), sources=splitSources(state);
  const saved=new Map(canonicalSplits(state).map(r=>[r.id,r]));
  const targets=all.filter(r=>r.date.startsWith($('splitMonth').value+'-') && (batch?selection.has(r.id) && !r.payment:id?r.id===id:!saved.has(r.id)));
  for (const original of targets) {
    const r={...original,links:{...original.links}};
    if (batch) {
      r.categoryId=category.id;
      saved.set(r.id,r);
      continue;
    }
    for (const input of panel.querySelectorAll('select[data-split]')) {
      if (input.dataset.split!==r.id) continue;
      const owner=input.dataset.owner;
      if (input.value==='choose') { status('Válassz egyezést vagy jelöld önálló tételként.'); return; }
      delete r.links[owner];
      if (!input.value) continue;
      const bank=sources.find(b=>b.id===input.value);
      if (!bank || !splitEligible(r,owner,bank,true)) { status('A pár már nem elérhető.'); return; }
      r.links[owner]=bank.id;
    }
    saved.set(r.id,r);
  }
  const rows=[...saved.values()], ids=rows.flatMap(r=>Object.values(r.links));
  if (new Set(ids).size!==ids.length) {status('Egy banki sort csak egyszer választhatsz ki.');return;}
  if (await commit({...state,splitwiseRows:rows})) {
    for (const r of targets) {
      if (!batch) forgetSplit(r.id);
      else if (splitPreview) splitPreview=splitPreview.filter(p=>p.id!==r.id);
    }
    if (!splitPreview?.length) {splitPreview=null; $('splitFile').value='';}
    renderSplit(); status(batch?targets.length+' tétel kategóriája mentve.':id?'A Splitwise-tétel mentve.':'Splitwise mentve.');
  }
};

$('splitEditCancel').onclick=()=>$('splitEditDialog').close();
$('splitEditDelete').onclick=async ()=>{
  if (locked || saving) return;
  const id=$('splitEditForm').dataset.id;
  const saved=state.splitwiseRows || [];
  if (!confirm('Törlöd ezt a Splitwise-tételt mindkét fél nézetéből? A banki sorok megmaradnak.')) return;
  if (saved.some(r=>r.id===id) && !await commit({...state,splitwiseRows:saved.filter(r=>r.id!==id)})) return;
  forgetSplit(id); $('splitEditDialog').close(); renderSplit(); status('Splitwise-tétel törölve.');
};
$('splitEditForm').onsubmit=async e=>{
  e.preventDefault();
  if (locked || saving) return;
  const form=e.target, f=form.elements, id=form.dataset.id;
  const original=splitAllRows().find(r=>r.id===id);
  if (!original) return;
  const cents=Math.round(f.amount.valueAsNumber*100);
  const row={...original,date:f.date.value,payer:f.payer.value,description:f.description.value.trim(),
    category:f.category.value.trim(),cents,otherCents:original.payment?cents:Math.round(f.other.valueAsNumber*100)};
  if (!row.payment && f.expenseCategory.value) row.categoryId=f.expenseCategory.value;
  else delete row.categoryId;
  if (!row.description || !row.category || !(row.otherCents>0 && row.otherCents<=cents)) {
    $('splitEditError').textContent='Adj meg nevet, kategóriát és a végösszeget meg nem haladó pozitív részt.'; return;
  }
  const sources=splitSources(state);
  row.links={...original.links};
  for (const owner of ['tomi','timi']) {
    const draft=splitChoices.get(choiceKey(id,owner));
    if (draft!==undefined) row.links[owner]=draft;
    const bank=sources.find(b=>b.id===row.links[owner]);
    if ((!row.payment && owner!==row.payer) || !bank || !splitEligible(row,owner,bank,true)) delete row.links[owner];
  }
  const saved=canonicalSplits(state).filter(r=>r.id!==id);
  if (saved.some(r=>Object.values(r.links).some(b=>Object.values(row.links).includes(b)))) {
    $('splitEditError').textContent='A kiválasztott pár már foglalt.'; return;
  }
  if (await commit({...state,splitwiseRows:[...saved,row]})) {
    forgetSplit(id); $('splitEditDialog').close(); $('splitMonth').value=row.date.slice(0,7); renderSplit(); status('Splitwise-tétel mentve.');
  }
};

function updateManualPair() {
  const box=$('manualPairBox'), select=$('manualPair'), fields=$('txForm').elements;
  box.hidden=true;
  select.required=false;
  if (!fields.amount.value || !fields.date.value || !fields.owner.value ||
      state.bankRows?.some(b=>b.transactionId===fields.id.value)) return;
  const bank=manualMovement({id:fields.id.value,owner:fields.owner.value,type:fields.type.value,
    date:fields.date.value,amount:Number(fields.amount.value)});
  const options=availableSplits(bank);
  if (!options.length) return;
  const current=options.find(r=>r.links[bank.owner]===bank.id);
  const initial=current?.id || '';
  select.innerHTML=bankOption('','Válassz az egyezésekből',initial)+bankOption('separate','Külön tranzakció',initial)+
    options.map(r=>bankOption(r.id,r.date+' · '+r.description,initial)).join('');
  select.required=true;
  box.hidden=false;
}

function applyManualPair(next,t) {
  if (state.bankRows?.some(b=>b.transactionId===t.id)) return true;
  const bank=manualMovement(t), rows=canonicalSplits(state);
  for (const r of rows) {
    for (const [owner,id] of Object.entries(r.links)) if (id===bank.id) delete r.links[owner];
  }
  if (!$('manualPairBox').hidden) {
    const value=$('manualPair').value;
    if (!value) return false;
    if (value!=='separate') {
      const match=availableSplits(bank,{...next,splitwiseRows:rows}).find(r=>r.id===value);
      if (!match) { status('A kiválasztott egyezés megváltozott.'); return false; }
      match.links[t.owner]=bank.id;
    }
  }
  next.splitwiseRows=rows;
  return true;
}
$('txForm').addEventListener('input',e=>{
  if (['owner','type','date','amount'].includes(e.target.name)) updateManualPair();
});
