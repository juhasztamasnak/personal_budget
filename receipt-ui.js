const foodCategories = ['Hús és hal', 'Tejtermék', 'Zöldség és gyümölcs', 'Pékáru', 'Édesség', 'Nasi', 'Üdítő', 'Egyéb élelmiszer', 'Kedvezmény', 'Visszaváltási díj', 'Nem élelmiszer'];
const receiptPrompt = `Olvasd ki a magyar nyugtát. Csak JSON-t adj vissza ebben a formában:
{"bolt":"Lidl","datum":"2026-12-04","vegosszeg":1000,"tetelek":[{"nev":"Termék nyugta szerinti neve","osszeg":1000,"kategoria":"Egyéb élelmiszer"}]}
Forintban, egész számként add meg a sor teljes árát. A külön feltüntetett kedvezmény negatív sor, a visszaváltási díj külön sor. Részösszeget és fizetési sort ne vegyél fel. Olvashatatlan mező legyen null. Kategóriák: ` + foodCategories.join(', ');
const foodKey = text => String(text ?? '').trim().toLocaleLowerCase('hu').replace(/\s+/g,' ');
const receiptForm = $('receiptForm');
const receiptMessage = message => $('receiptMessage').textContent = message;
$('receiptPrompt').value = receiptPrompt;
$('copyReceipt').onclick = async () => {
  try {
    await navigator.clipboard.writeText(receiptPrompt);
    receiptMessage('Az utasítás a vágólapra került.');
  } catch {
    $('receiptInstructions').open = true;
    $('receiptPrompt').select();
    receiptMessage('Másold ki a kijelölt utasítást.');
  }
};
function addFoodRow(item = {}) {
  const row = document.createElement('div');
  row.className = 'food-row';
  row.innerHTML = '<label>Termék<input required maxlength="160"></label><label>Sorösszeg (Ft)<input type="number" step="1" required></label><label>Kategória<select required><option value="">Válassz…</option>'+foodCategories.map(c=>'<option>'+esc(c)+'</option>').join('')+'</select></label><button type="button">Sor törlése</button>';
  const [name, amount, category] = row.querySelectorAll('input,select');
  name.value = item.nev ?? '';
  amount.value = item.osszeg ?? '';
  const previous = [...(state.receipts || [])].reverse().filter(r=>foodKey(r.bolt)===foodKey($('receiptStore').value))
    .flatMap(r=>r.tetelek).find(i=>foodKey(i.nev)===foodKey(name.value));
  category.value = previous?.kategoria || item.kategoria || '';
  row.querySelector('button').onclick = () => { row.remove(); updateReceiptSum(); };
  $('foodRows').append(row);
}
function getFoodItems() {
  return [...$('foodRows').children].map(row => {
    const [name, amount, category] = row.querySelectorAll('input,select');
    return {nev:name.value.trim(),osszeg:amount.valueAsNumber,kategoria:category.value};
  });
}
function updateReceiptSum() {
  const sum = getFoodItems().reduce((s,i)=>s+i.osszeg,0);
  const delta = $('receiptTotal').valueAsNumber - sum;
  $('receiptSum').textContent = Number.isFinite(delta) ? 'Tételek összege: '+fmt(sum)+' · Eltérés: '+fmt(delta) : 'Töltsd ki a hiányzó összegeket.';
}
$('parseReceipt').onclick = () => {
  try {
    const data = JSON.parse($('receiptInput').value.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));
    if (!Array.isArray(data?.tetelek) || !data.tetelek.length || data.tetelek.some(i=>!i || typeof i !== 'object' || Array.isArray(i))) throw Error();
    $('receiptStore').value = data.bolt ?? '';
    $('receiptDate').value = data.datum ?? '';
    $('receiptTotal').value = data.vegosszeg ?? '';
    $('foodRows').replaceChildren();
    data.tetelek.forEach(addFoodRow);
    receiptForm.hidden = false;
    updateReceiptSum();
    receiptMessage('');
  } catch { receiptMessage('A beillesztett lista nem olvasható. Használd a másolható utasítás JSON-formátumát.'); }
};
$('addFoodRow').onclick = () => { addFoodRow(); updateReceiptSum(); };
receiptForm.oninput = updateReceiptSum;
receiptForm.onsubmit = async event => {
  event.preventDefault();
  const receipt = {bolt:$('receiptStore').value.trim(),datum:$('receiptDate').value,vegosszeg:$('receiptTotal').valueAsNumber,tetelek:getFoodItems()};
  if (!receipt.bolt || !receipt.tetelek.length || receipt.tetelek.some(i=>!i.nev || !Number.isSafeInteger(i.osszeg)) || receipt.tetelek.reduce((s,i)=>s+i.osszeg,0)!==receipt.vegosszeg) {
    receiptMessage('Ellenőrizd a nevet, a tételeket és a végösszeget. Az eltérésnek nullának kell lennie.');
    return;
  }
  const receipts = state.receipts || [];
  const signature = r => JSON.stringify([foodKey(r.bolt),r.datum,r.vegosszeg,r.tetelek.map(i=>[foodKey(i.nev),i.osszeg])]);
  if (receipts.some(r=>signature(r)===signature(receipt))) { receiptMessage('Ezt a nyugtát már mentetted.'); return; }
  if (await commit({...state,receipts:[...receipts,receipt]})) {
    receiptForm.hidden = true;
    $('receiptInput').value = '';
    $('month').value = receipt.datum.slice(0,7);
    render();
    receiptMessage('Nyugta mentve.');
  }
};
function renderFood() {
  const receipts = (state.receipts || []).filter(r=>r.datum.startsWith($('month').value));
  const totals = new Map();
  for (const receipt of receipts) for (const item of receipt.tetelek)
    totals.set(item.kategoria,(totals.get(item.kategoria)||0)+item.osszeg);
  $('foodTotals').innerHTML = receipts.length ? '<p>'+receipts.length+' nyugta · Összesen '+fmt(receipts.reduce((s,r)=>s+r.vegosszeg,0))+'</p>'+[...totals].sort((a,b)=>b[1]-a[1]).map(([category,total])=>'<div class="food-total"><span>'+esc(category)+'</span><strong>'+fmt(total)+'</strong></div>').join('') : 'Ebben a hónapban még nincs mentett nyugta.';
  const history = $('foodHistory');
  const sorted = receipts.slice().sort((a,b)=>b.datum.localeCompare(a.datum));
  history.innerHTML = sorted.map(r=>'<details><summary>'+esc(r.datum)+' · '+esc(r.bolt)+' · '+fmt(r.vegosszeg)+'</summary>'+r.tetelek.map(i=>'<div class="food-total"><span>'+esc(i.nev)+' · '+esc(i.kategoria)+'</span><span>'+fmt(i.osszeg)+'</span></div>').join('')+'<button type="button" class="delete-receipt">Nyugta törlése</button></details>').join('');
  history.querySelectorAll('.delete-receipt').forEach((button, index) => {
    const receipt = sorted[index];
    button.onclick = async () => {
      if (locked || saving) return;
      if (!confirm('Törlöd ezt a nyugtát az összes tételével együtt?\n' + receipt.datum + ' · ' + receipt.bolt + ' · ' + fmt(receipt.vegosszeg))) return;
      const position = state.receipts.indexOf(receipt);
      if (position < 0) return;
      const remaining = state.receipts.slice();
      remaining.splice(position, 1);
      if (await commit({...state, receipts:remaining})) receiptMessage('Nyugta törölve.');
    };
  });
}
