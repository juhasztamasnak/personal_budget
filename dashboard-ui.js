'use strict';

// Dashboard, transaction table and charts.
const palette=['#a78bfa','#60a5fa','#e879b9','#38bdf8','#2dd4bf','#818cf8','#fbbf77','#c084fc','#94a3b8','#f472b6'];
$('month').value=today().slice(0,7);
function ring(items,center,caption,interactive=false) {
  const total = items.reduce((a,b) => a+b[1],0);
  let offset = 0;
  const segments = items.filter(x => x[1]>0).map(x => {
    const start = offset;
    offset += x[1]/total*100;
    return x[2]+' '+start+'% '+offset+'%';
  });
  const legend = items.map(([name,amount,color],i) => {
    const content = '<i class="dot" style="background:'+color+'"></i><span>'+esc(name)+'</span><strong>'+fmt(amount)+'</strong>';
    return interactive ? '<button type="button" class="category-key" data-expense-index="'+i+'">'+content+'<span aria-hidden="true">›</span></button>' : '<div>'+content+'</div>';
  }).join('');
  return '<div class="chartrow"><div class="ring" role="img" aria-label="'+esc(items.map(x=>x[0]+': '+fmt(x[1])).join(', ')||'Nincs adat')+'" style="background:'+(segments.length?'conic-gradient('+segments.join(',')+')':'#292d45')+'"><div class="hole"><strong>'+esc(center)+'</strong><small>'+esc(caption)+'</small></div></div><div class="legend">'+(legend||'<p class="muted">Még nincs adat.</p>')+'</div></div>';
}
function bindExpenseDetails(groups,total) {
  $('expenseCategories').onclick = event => {
    const key = event.target.closest('[data-expense-index]');
    let index;
    if (key) index = Number(key.dataset.expenseIndex);
    else {
      const chart = event.target.closest('.ring');
      if (!chart || event.target.closest('.hole') || !total) return;
      const rect = chart.getBoundingClientRect();
      const dx = event.clientX - rect.left - rect.width/2;
      const dy = event.clientY - rect.top - rect.height/2;
      const turn = (Math.atan2(dx,-dy)/(2*Math.PI)+1)%1;
      let cumulative = 0;
      index = groups.findIndex(group => (cumulative += group[1]) > turn*total);
    }
    if (!groups[index]) return;
    const [label,amount,,rows] = groups[index];
    $('expenseTitle').textContent = label;
    $('expenseSummary').textContent = [$('month').value, $('profile').selectedOptions[0].text, $('basis').selectedOptions[0].text, rows.length+' tétel', 'Összesen '+fmt(amount)].join(' · ');
    $('expenseItems').innerHTML = txTable([...rows].sort((a,b)=>b.date.localeCompare(a.date)));
    $('expenseDetail').showModal();
  };
}
$('expenseBack').onclick = () => $('expenseDetail').close();
function metric(label,value,cls=''){return '<div class="card"><small>'+label+'</small><div class="metric '+cls+'">'+value+'</div><small>Kiválasztott hónap</small></div>'}
function txTable(items,actions=false){const linked=new Map((state.bankRows||[]).map(r=>[r.transactionId,r]));return items.length?(actions?pickButton('transactions','Kijelöltek törlése'):'')+'<div class="tablewrap"><table><thead><tr>'+(actions?'<th>'+pickBox('transactions')+'</th>':'')+'<th>Dátum</th><th>Megnevezés</th><th>Szolgáltató / partner</th><th>Megjegyzés</th><th>Kategória</th><th>Összeg</th>'+(actions?'<th>Művelet</th>':'')+'</tr></thead><tbody>'+items.map(t=>'<tr>'+(actions?'<td>'+pickBox('transactions',t)+'</td>':'')+'<td>'+esc(t.date)+'</td><td>'+esc(t.description)+' <small>'+esc(t.origin || (linked.has(t.id)?(linked.get(t.id).decision==='existing'?'Kézi + CIB':'CIB'):'Kézi'))+'</small>'+($('profile').value==='both'?' <small>('+ownerName(t)+')</small>':'')+(t.allocation?' <small>('+esc(t.allocation.start)+' · '+t.allocation.months+' hó)</small>':'')+'</td><td>'+esc(linked.has(t.id)?bankProvider(linked.get(t.id)):'')+'</td><td>'+esc(linked.get(t.id)?.note??t.note??'')+'</td><td>'+esc(categoryLabel(categoryMap.get(t.categoryId)))+'</td><td class="'+(t.type==='income'?'positive':'negative')+'">'+(t.type==='income'?'+':'−')+fmt(t.amount)+'</td>'+(actions && t.virtual?'<td>Splitwise-import</td>':actions?'<td><div class="actions"><button data-edit="'+esc(t.id)+'">Szerkesztés</button><button data-delete="'+esc(t.id)+'">Törlés</button></div></td>':'')+'</tr>').join('')+'</tbody></table></div>':'<div class="empty">Nincs tranzakció ebben az időszakban.</div>'}
function cumulativeSavingsChart(recorded, forecast) {
  const monthly = new Map(recorded.map(p => [p.m,p.saving]));
  // The forecast already includes any amounts recorded in the same month.
  for (const p of forecast) monthly.set(p.m,p.saving);
  const last = Math.max(...monthly.keys());
  const firstEstimate = forecast.length ? Math.min(...forecast.map(p => p.m)) : 12;
  let balance = 0;
  const points = [];
  for (let m = 0; m <= last; m++) {
    balance += monthly.get(m) || 0;
    points.push({m,balance});
  }
  const low = Math.min(0,...points.map(p => p.balance));
  const high = Math.max(0,...points.map(p => p.balance));
  const x = m => 154 + 54*m;
  const y = value => 145 - 122*(value-low)/(high-low || 1);
  let svg = '<svg width="100%" style="min-width:560px" viewBox="0 0 780 186" role="img" aria-label="Megtakarítás év elejétől, hónaponként összegezve">';
  for (const value of new Set([low,0,high])) {
    if (value && Math.abs(y(value)-y(0)) < 14) continue;
    svg += '<path stroke="#333850" d="M100 '+y(value)+' H748"/><text x="92" y="'+(y(value)+4)+'" text-anchor="end">'+fmt(value)+'</text>';
  }
  annualMonths.forEach((name,m) => { svg += '<text x="'+x(m)+'" y="170" text-anchor="middle">'+name+'</text>'; });
  for (const [segment,dash] of [[points.slice(0,firstEstimate),''],[points.slice(Math.max(0,firstEstimate-1)),' stroke-dasharray="6 5"']]) {
    if (segment.length > 1) svg += '<polyline fill="none" stroke="#68d7c1" stroke-width="3"'+dash+' points="'+segment.map(p => x(p.m)+','+y(p.balance)).join(' ')+'"/>';
  }
  for (const p of points) svg += '<circle cx="'+x(p.m)+'" cy="'+y(p.balance)+'" r="3" fill="#68d7c1"><title>'+annualMonths[p.m]+' · '+fmt(p.balance)+(p.m >= firstEstimate ? ' (becslés)' : ' (rögzített)')+'</title></circle>';
  return '<h3>Megtakarítás év elejétől</h3><p class="muted">A vonal minden hónapnál az addig összegyűlt megtakarítást mutatja.'+(forecast.length ? ' A szaggatott szakasz becslést is tartalmaz.' : '')+'</p><div style="overflow-x:auto">'+svg+'</svg></div>';
}
function annualCard(month, allocated, transactions, profile) {
  if (!month) return '';
  const year = Number(month.slice(0,4));
  const {recorded, forecast, total, samples, monthlySalary, salaryMonths, rate, typicalExpense} = (profile === 'both' ? combinedAnnualSummary : annualSummary)(
    transactions, year, allocated, today(), state.categories);
  const head = '<div class="card"><small>ÉVES ÖSSZESÍTŐ · '+year+'</small><h2>Havi kiadás és megtakarítás</h2>';
  const all = recorded.concat(forecast);
  if (!all.length) return head+'<p class="muted">Erre az évre még nincs kimutatható adat.</p></div>';
  const values = all.flatMap(p => [p.expense,p.saving]);
  const low = Math.min(0,...values), high = Math.max(0,...values);
  const x = m => 100 + m * 54;
  const y = v => 145 - (v-low)/(high-low || 1)*122;
  let chart = '<svg width="100%" style="min-width:560px" viewBox="0 0 780 186" role="img" aria-label="Havi kiadás és megtakarítás forintban">';
  for (const v of new Set([high, Math.round((high+low)/2), low, 0])) {
    if (v !== 0 && Math.abs(y(v)-y(0)) < 14) continue;
    chart += '<path stroke="#333850" d="M100 '+y(v)+' H748"/><text x="92" y="'+(y(v)+4)+'" text-anchor="end">'+fmt(v)+'</text>';
  }
  annualMonths.forEach((name,m) => { chart += '<text x="'+x(m+1)+'" y="170" text-anchor="middle">'+name+'</text>'; });
  let legend = '';
  for (const [key,label,color] of [['expense','Kiadás','#b397ff'],['saving','Megtakarítás','#68d7c1']]) {
    legend += '<span style="color:'+color+'">'+label+' <strong>'+fmt(total[key])+'</strong></span>';
    for (const p of recorded) {
      const value = p[key];
      const left = x(p.m+1) + (key === 'expense' ? -14 : 1);
      chart += '<rect x="'+left+'" y="'+Math.min(y(0),y(value))+'" width="13" height="'+Math.abs(y(value)-y(0))+'" fill="'+color+'"><title>'+annualMonths[p.m]+' · '+label+' · '+fmt(value)+' (rögzített)</title></rect>';
    }
    if (forecast.length) {
      chart += '<polyline fill="none" stroke="'+color+'" stroke-width="2" stroke-dasharray="5 5" points="'+forecast.map(p=>x(p.m+1)+','+y(p[key])).join(' ')+'"/>';
      for (const p of forecast) chart += '<circle cx="'+x(p.m+1)+'" cy="'+y(p[key])+'" r="3" fill="'+color+'"><title>'+annualMonths[p.m]+' · '+label+' · '+fmt(p[key])+' (havi becslés)</title></circle>';
    }
  }
  const basis = monthlySalary && forecast.length ? '<p class="muted">A becslés alapja ('+salaryMonths.map(monthLabel).join(', ')+'): havi '+fmt(monthlySalary)+' fizetés, '+(100*rate).toLocaleString('hu-HU',{maximumFractionDigits:2})+'% megtakarítási ráta. A fizetés nélküli hátralévő hónapokra '+fmt(typicalExpense)+' kiadással számolunk, vagy a már rögzített kiadással, ha az magasabb.</p>' : '';
  const note = forecast.length && profile === 'both' ? ' A szaggatott vonal Tomi és Timi külön számolt havi értékeit összesíti.' : forecast.length && !monthlySalary ? ' A szaggatott vonal havi becslés az utolsó '+samples+' lezárt hónap átlaga alapján, a rögzített tételeket figyelembe véve.' : (forecast.length ? ' A szaggatott vonal a havi becslést jelöli.' : '');
  return head+'<p class="muted">Az oszlopok a rögzített havi összegeket mutatják. Megtakarítás = bevétel mínusz '+(allocated?'elhatárolt kiadás':'kiadás')+'.'+note+'</p><div style="overflow-x:auto">'+chart+'</svg></div>'+cumulativeSavingsChart(recorded,forecast)+'<small>'+(forecast.length?'Becsült éves összesen':'Rögzített éves összesen')+'</small><div class="row" style="justify-content:flex-start;gap:24px;flex-wrap:wrap">'+legend+'</div>'+basis+'</div>';
}
function comparisonCard(month, allocated, transactions, date = today()) {
  if (!month || month > date.slice(0,7)) return '';
  const previous = monthLabel(monthIndex(month) - 1);
  function lastDay(period) {
    const [year, number] = period.split('-').map(Number);
    return new Date(year, number, 0).getDate();
  }
  const currentMonth = month === date.slice(0,7);
  const cutoff = currentMonth ? Math.min(Number(date.slice(-2)), lastDay(previous)) : null;
  const totals = new Map();
  const hasData = [false,false];
  const periods = [previous, month];
  const endDates = periods.map(period => period + '-' + String(cutoff ?? lastDay(period)).padStart(2,'0'));
  periods.forEach((period, i) => {
    for (const t of transactions) {
      if (t.date > endDates[i]) continue;
      const amount = allocated ? reportingAmount(t, period) : (t.date.startsWith(period) ? t.amount : 0);
      if (!amount) continue;
      hasData[i] = true;
      if (t.type !== 'expense') continue;
      const category = categoryMap.get(t.categoryId);
      const root = categoryMap.get(category.parent) || category;
      const pair = totals.get(root) || [0,0];
      pair[i] += amount;
      totals.set(root,pair);
    }
  });
  const title = '<div class="card"><h2>Költésváltozás kategóriánként</h2>';
  const labels = endDates.map(end => {
    const [year, number, day] = end.split('-').map(Number);
    return year + '. ' + annualMonths[number-1] + ' 1–' + day + '.';
  });
  const range = '<p class="muted">'+labels[1]+' összevetve ezzel az időszakkal: '+labels[0]+'</p>';
  if (!hasData[0] || !hasData[1]) {
    const bothMissing = !hasData[0] && !hasData[1];
    const label = hasData[0] ? labels[1] : labels[0];
    return title+range+'<p class="muted">'+(bothMissing ? 'Egyik időszakra sincs rögzített adat.' : 'Hiányzik az összehasonlítás alapja. Erre az időszakra nincs rögzített adat: '+label)+'</p></div>';
  }
  const rows = [...totals].map(([category,[before,now]]) => ({category,before,now,delta:now-before}))
    .sort((a,b) => Math.abs(b.delta)-Math.abs(a.delta) || b.now-a.now);
  if (!rows.length) return title+range+'<p>Egyik időszakban sincs rögzített kiadás.</p></div>';
  const top = rows[0];
  const insight = top.delta ? esc(top.category.name)+' · '+fmt(Math.abs(top.delta))+' '+(top.delta>0?'többlet':'csökkenés')+' az előző időszakhoz képest.' : 'Minden kategóriában ugyanannyit költöttél a két időszakban.';
  const body = rows.map(r => '<tr><td>'+esc(categoryLabel(r.category))+'</td><td>'+fmt(r.before)+'</td><td>'+fmt(r.now)+'</td><td class="'+(r.delta>0?'negative':r.delta<0?'positive':'')+'">'+(r.delta>0?'+':'')+fmt(r.delta)+'</td></tr>').join('');
  return title+range+'<p><strong>'+insight+'</strong></p><div class="tablewrap"><table><thead><tr><th>Főkategória</th><th>Előző időszak</th><th>Kiválasztott időszak</th><th>Eltérés</th></tr></thead><tbody>'+body+'</tbody></table></div></div>';
}
function render() {
  categoryMap = new Map(state.categories.map(c => [c.id, c]));
  renderBank();
  renderSplit();
  renderFood();

  const profile = $('profile').value;
  const ownCost = $('basis').value === 'shared';
  const transactions = profileRows(splitReport(state, profile, ownCost), profile);
  const assets = profileRows(state.assets, profile);
  const month = $('month').value;
  const rows = transactions.filter(t => t.date.slice(0, 7) === month)
    .sort((a, b) => b.date.localeCompare(a.date));
  const reported = ownCost
    ? transactions.map(t => ({...t, amount: reportingAmount(t, month)})).filter(t => t.amount > 0)
    : rows;
  const inc = sum(reported.filter(t => t.type === 'income'));
  const expenses = reported.filter(t => t.type === 'expense');
  const out = sum(expenses);
  const net = inc - out;
  const rate = inc ? Math.round(net / inc * 100) : null;
  const cats = categoryTotals(expenses);
  renderCategories();

  $('dashboardContent').innerHTML='<div class="grid">'
    + metric('Bevétel',fmt(inc),'positive')
    + metric('Kiadás',fmt(out),'negative')
    + metric('Havi egyenleg',fmt(net),net>=0?'positive':'negative')
    + metric('Megtakarítási ráta',rate===null?'—':rate+'%')
    + '</div><div class="two"><div class="card"><h2>Bevétel / kiadás</h2>'+ring([['Bevétel',inc,palette[1]],['Kiadás',out,palette[0]]],fmt(net),'Egyenleg')
    + '</div><div class="card" id="expenseCategories"><h2>Költési kategóriák</h2>'+ring(cats,fmt(out),'Összes kiadás',true)+'</div></div>'
    + annualCard(month,ownCost,transactions,profile)
    + comparisonCard(month,ownCost,transactions);
  bindExpenseDetails(cats, out);

  const visibleTransactions = ownCost ? purchaseList(rows, profile)
    : profileRows(state.transactions, profile).filter(t => t.date.startsWith(month + '-'))
      .sort((a, b) => b.date.localeCompare(a.date));
  $('transactions').innerHTML = '<div class="card"><div class="row"><h2>Tranzakciók</h2>' +
    '<button id="backup">Teljes JSON-mentés</button></div>' + txTable(visibleTransactions, true) + '</div>';
  renderSavings(assets, profile);
}
