'use strict';

// Transaction forms and application navigation.
const tx=$('txForm'),af=$('assetForm');
tx.elements.type.addEventListener('change',()=>setCats());
function updateAllocation() {
  const expense = tx.elements.type.value === 'expense';
  const enabled = expense && $('allocate').checked;
  $('allocationBox').hidden = !expense;
  $('allocationFields').hidden = !enabled;
  const start = $('firstMonth'), count = $('monthCount');
  start.disabled = count.disabled = !enabled;
  const first = monthIndex(start.value);
  const months = count.valueAsNumber, amount = tx.elements.amount.valueAsNumber;
  count.max = Number.isFinite(first) ? monthIndex('9999-12') - first + 1 : 119988;
  const preview = $('allocationPreview');
  preview.textContent = '';
  if (!enabled || !start.value || !start.validity.valid || !count.validity.valid ||
      !Number.isFinite(amount) || amount < 0.01) return;
  const remainder = Math.round(amount * (Number.isInteger(amount) ? 1 : 100)) % months;
  function range(offset, length) {
    const from = monthLabel(first + offset), to = monthLabel(first + offset + length - 1);
    return (length === 1 ? from : from + ' – ' + to) + ' · ' + fmt(share(amount, months, offset)) + '/hó';
  }
  preview.textContent = [remainder && range(0, remainder), range(remainder, months - remainder)].filter(Boolean).join(' | ');
}
$('profile').onchange = render;
$('basis').onchange = render;
tx.addEventListener('input', event => {
  if (event.target === $('allocate') && $('allocate').checked && !$('firstMonth').value)
    $('firstMonth').value = tx.elements.date.value.slice(0,7);
  updateAllocation();
});
function openTx(transaction) {
  if (locked || saving) return;
  tx.reset();
  setFormOwner(tx, transaction);
  const fields = tx.elements;
  fields.id.value = transaction?.id || '';
  fields.type.value = transaction?.type || 'expense';
  setCats(transaction?.categoryId);
  fields.date.value = transaction?.date || today();
  fields.amount.value = transaction?.amount ?? '';
  fields.description.value = transaction?.description || '';
  fields.note.value = (transaction && state.bankRows?.find(row => row.transactionId === transaction.id)?.note)
    ?? transaction?.note ?? '';
  $('allocate').checked = !!transaction?.allocation;
  updateManualPair();
  $('firstMonth').value = transaction?.allocation?.start || '';
  $('monthCount').value = transaction?.allocation?.months ?? '';
  updateAllocation();
  $('txDialog').showModal();
}

function openAsset(asset) {
  if (locked || saving) return;
  af.reset();
  setFormOwner(af, asset);
  const fields = af.elements;
  fields.id.value = asset?.id || '';
  fields.name.value = asset?.name || '';
  fields.type.value = asset?.type || 'Bankszámla';
  fields.amount.value = asset?.amount ?? '';
  fields.date.value = asset?.date || today();
  prepareInvestment(asset);
  $('assetDialog').showModal();
}

async function saveTransaction() {
  const row = Object.fromEntries(new FormData(tx));
  row.amount = Number(row.amount);
  if (!Number.isFinite(row.amount) || row.amount < 0.01) return;
  row.description = row.description.trim();
  if (!row.description) {
    tx.elements.description.focus();
    return;
  }
  row.id = row.id || (globalThis.crypto?.randomUUID?.() || Date.now() + '-' + Math.random());
  if (row.type === 'expense' && $('allocate').checked) {
    row.allocation = {start: $('firstMonth').value, months: $('monthCount').valueAsNumber};
  }
  row.categoryId = row.category;
  row.category = categoryMap.get(row.categoryId).name;
  const previous = state.transactions.find(t => t.id === row.id);
  if (previous?.subscription && row.type === 'expense') row.subscription = previous.subscription;
  if (previous?.monthlyReview && monthlyKey(previous) === monthlyKey(row)
      && previous.date === row.date && previous.amount === row.amount) {
    row.monthlyReview = previous.monthlyReview;
  }
  const next = {
    ...state,
    transactions: [...state.transactions.filter(t => t.id !== row.id), row],
  };
  if (state.bankRows?.some(bankRow => bankRow.transactionId === row.id)) {
    next.bankRows = state.bankRows.map(bankRow =>
      bankRow.transactionId === row.id ? {...bankRow, note: row.note} : bankRow);
    delete row.note;
  }
  if (!applyManualPair(next, row)) return;
  if (await commit(next)) $('txDialog').close();
}

tx.addEventListener('submit', event => {
  event.preventDefault();
  saveTransaction();
});
af.addEventListener('submit', event => {
  event.preventDefault();
  saveAsset();
});
$('add').onclick = () => openTx();
$('month').onchange = render;

const titles = {
  food: 'Élelmiszer-megoszlás',
  categories: 'Kategóriák',
  dashboard: 'Pénzügyi áttekintés',
  transactions: 'Tranzakciók',
  savings: 'Megtakarítások',
  import: 'Import és egyeztetés',
};

function exportJson() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], {type: 'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'noctis-backup-' + today() + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const d = button.dataset;
  if (d.page) {
    for (const page of Object.keys(titles)) $(page).hidden = page !== d.page;
    document.querySelectorAll('nav button').forEach(x => x.classList.toggle('active', x === button));
    $('heading').textContent = titles[d.page];
  }
  if (d.close) $(d.close).close();
  if (d.edit) openTx(state.transactions.find(t => t.id === d.edit));
  if (d.assetEdit) openAsset(state.assets.find(a => a.id === d.assetEdit));
  if (d.delete && !locked && !saving && confirm('Törlöd ezt a tranzakciót?')) {
    commit(withoutTransactions(new Set([d.delete])));
  }
  if (d.assetDelete && !locked && !saving && confirm('Törlöd ezt a megtakarítást?')) {
    commit({...state, assets: state.assets.filter(a => a.id !== d.assetDelete)});
  }
  if (button.id === 'addAsset') openAsset();
  if (button.id === 'backup' && !locked && !saving) exportJson();
});
