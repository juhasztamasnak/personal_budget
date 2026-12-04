const categoryForm = $('categoryForm');
const categoryFields = categoryForm.elements;
let categoryMap = new Map();

function showCustomIcon() {
  $('customIconGroup').hidden = categoryFields.icon.value !== '';
}
categoryFields.icon.onchange = () => {
  showCustomIcon();
  if (!categoryFields.icon.value) categoryFields.customIcon.focus();
};

function categoryLabel(c) {
  const parent = categoryMap.get(c.parent);
  return c.icon + ' ' + (parent ? parent.name + ' › ' : '') + c.name;
}

function available(c) {
  return !c.archived && !categoryMap.get(c.parent)?.archived;
}

function setCats(currentId) {
  const choices = state.categories.filter(c => c.type === tx.elements.type.value &&
    (available(c) || c.id === currentId));
  tx.elements.category.replaceChildren(...choices.map(c => new Option(categoryLabel(c), c.id)));
  if (currentId) tx.elements.category.value = currentId;
}

function categoryTotals(expenses) {
  const groups = new Map();
  for (const t of expenses) {
    const c = categoryMap.get(t.categoryId);
    const root = categoryMap.get(c.parent) || c;
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(t);
  }
  return [...groups].map(([category, rows]) => [categoryLabel(category), sum(rows), category.color, rows])
    .sort((a, b) => b[1] - a[1]);
}

function renderCategories() {
  const children = new Map();
  for (const c of state.categories) {
    if (!children.has(c.parent)) children.set(c.parent, []);
    children.get(c.parent).push(c);
  }
  function row(c) {
    return '<div class="catrow"><span style="color:' + c.color + '">' + esc(c.icon) + '</span><span>' +
      esc(c.name) + (available(c) ? '' : ' · Archivált') + '</span><button data-category="' +
      esc(c.id) + '">Szerkesztés</button></div>';
  }
  $('categoryList').innerHTML = ['expense', 'income'].map(type =>
    '<div class="card"><h2>' + (type === 'expense' ? 'Kiadások' : 'Bevételek') + '</h2>' +
    (children.get(null) || []).filter(c => c.type === type).map(c => row(c) +
      '<div class="subcats">' + (children.get(c.id) || []).map(row).join('') + '</div>').join('') + '</div>'
  ).join('');
}

$('deleteCategory').onclick = async () => {
  const c = categoryMap.get(categoryFields.id.value);
  if (!c || locked || saving) return;
  if (state.categories.some(other => other.parent === c.id))
    return status('Törlés előtt helyezd át vagy töröld az alkategóriákat.');
  const used = [...state.transactions,...(state.splitwiseRows || [])].filter(t => t.categoryId === c.id).length;
  if (used) return status(used+' tranzakció tartozik ide. Válassz célkategóriát az átsoroláshoz, majd kattints a Mentésre.');
  const rules = bankRules();
  const kept = rules.filter(rule => rule.categoryId !== c.id);
  const count = rules.length-kept.length;
  const detail = count ? ' A kapcsolódó importszabályok is törlődnek ('+count+' db).' : '';
  if (!confirm('Törlöd a(z) „'+c.name+'” kategóriát?'+detail)) return;
  const next = {...state,categories:state.categories.filter(other => other.id !== c.id)};
  if (count) next.bankRules = kept;
  if (await commit(next)) {
    for (const [id,choice] of bankChoices) {
      if (choice === 'cat/'+c.id) bankChoices.delete(id);
    }
    renderBank();
    $('categoryDialog').close();
    status('Kategória törölve.');
  }
};

function fillParents(current) {
  const parents = state.categories.filter(c => c.type === categoryFields.type.value &&
    !c.parent && c.id !== current?.id && (available(c) || c.id === current?.parent));
  categoryFields.parent.replaceChildren(new Option('Főkategória', ''),
    ...parents.map(c => new Option(c.name, c.id)));
  categoryFields.parent.value = current?.parent || '';
  categoryFields.parent.disabled = !!current && state.categories.some(c => c.parent === current.id);
}

function editCategory(id) {
  if (locked || saving) return;
  const c = categoryMap.get(id);
  categoryForm.reset();
  $('deleteCategory').hidden = !c;
  categoryFields.id.value = c?.id || '';
  $('catTitle').textContent = c ? 'Kategória szerkesztése' : 'Új kategória';
  categoryFields.type.value = c?.type || 'expense';
  categoryFields.type.disabled = !!c;
  categoryFields.name.value = c?.name || '';
  categoryFields.color.value = c?.color || '#a78bfa';
  const icon = c?.icon || '◆';
  const preset = Array.from(categoryFields.icon.options).some(option => option.value === icon);
  categoryFields.icon.value = preset ? icon : '';
  categoryFields.customIcon.value = preset ? '' : icon;
  showCustomIcon();
  categoryFields.archived.checked = !!c?.archived;
  fillParents(c);
  const count = c ? [...state.transactions,...(state.splitwiseRows || [])].filter(t => t.categoryId === id).length : 0;
  $('moveGroup').hidden = !count;
  $('moveLabel').textContent = count + ' tranzakció átsorolása (minden hónap)';
  categoryFields.target.replaceChildren(new Option('Marad ebben a kategóriában', ''),
    ...state.categories.filter(other => other.type === c?.type && other.id !== id && available(other))
      .map(other => new Option(categoryLabel(other), other.id)));
  status('');
  $('categoryDialog').showModal();
}
categoryFields.type.onchange = () => fillParents();
$('newCategory').onclick = () => editCategory();
$('categoryList').onclick = event => {
  const button = event.target.closest('button[data-category]');
  if (button) editCategory(button.dataset.category);
};
categoryForm.onsubmit = async event => {
  event.preventDefault();
  const id = categoryFields.id.value || crypto.randomUUID();
  const c = {id, name: categoryFields.name.value.trim(), type: categoryFields.type.value,
    parent: categoryFields.parent.value || null, color: categoryFields.color.value,
    icon: categoryFields.icon.value || categoryFields.customIcon.value.trim() || '◆',
    archived: categoryFields.archived.checked};
  if (!c.name) return status('Adj meg nevet a kategóriának.');
  if (state.categories.some(other => other.id !== id && other.parent === c.parent &&
      other.type === c.type && other.name.toLocaleLowerCase('hu') === c.name.toLocaleLowerCase('hu'))) {
    return status('Ezen a szinten már létezik ilyen nevű kategória.');
  }
  const target = categoryMap.get(categoryFields.target.value) || c;
  if (target.id !== id && !confirm('Az összes ide tartozó tranzakció átkerül ide: ' + categoryLabel(target) + '. Folytatod?')) return;
  const categories = categoryMap.has(id) ? state.categories.map(other => other.id === id ? c : other) : [...state.categories, c];
  const transactions = state.transactions.map(t => t.categoryId === id ?
    {...t, categoryId: target.id, category: target.name} : t);
  const splitwiseRows=(state.splitwiseRows || []).map(r=>r.categoryId===id ? {...r,categoryId:target.id} : r);
  if (await commit({...state, categories, transactions, splitwiseRows})) $('categoryDialog').close();
};
