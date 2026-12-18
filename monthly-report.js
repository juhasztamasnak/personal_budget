function monthlyReportData(month, profile, cutoff) {
  const historical = rows => profileRows(rows, profile).filter(t => t.date <= cutoff);
  const own = historical(splitReport(state, profile, true));
  const cash = historical(splitReport(state, profile, false));
  const end = monthIndex(month);
  function summarize(index) {
    const period = monthLabel(index);
    const expenses = [];
    let income = 0;
    for (const t of own) {
      const amount = reportingAmount(t, period);
      if (!amount) continue;
      if (t.type === 'income') income += amount;
      else expenses.push({...t, amount});
    }
    const expense = sum(expenses);
    return {period, income, expense, net: income - expense, categories: categoryTotals(expenses)};
  }
  const rows = [];
  let cumulative = 0;
  for (let index = monthIndex(month.slice(0, 4) + '-01'); index <= end; index++) {
    const row = summarize(index);
    cumulative += row.net;
    rows.push({...row, cumulative});
  }
  const current = rows[rows.length - 1];
  const previous = summarize(end - 1);
  const cashFlow = cash.filter(t => t.date.startsWith(month + '-'))
    .reduce((total, t) => total + (t.type === 'income' ? t.amount : -t.amount), 0);
  const insights = [];
  if (current.categories.length) {
    const [label, amount] = current.categories[0];
    insights.push('A legnagyobb kiadás ' + label + ' volt (' + fmt(amount) + ').');
  }
  if (cutoff.slice(0,7) > month && (current.expense || current.income) && (previous.expense || previous.income)) {
    const difference = current.net - previous.net;
    insights.push(difference ? 'Az előző hónaphoz képest ' + fmt(Math.abs(difference)) +
      (difference > 0 ? '-tal nőtt' : '-tal csökkent') + ' a megtakarítás.' : 'A megtakarítás megegyezett az előző havival.');
    const history = [3, 2, 1].map(offset => summarize(end - offset));
    if (history.every(row => row.expense > 0)) {
      const trend = current.categories.find(([name, value]) => {
        const series = history.map(row => row.categories.find(([label]) => label === name)?.[1]);
        series.push(value);
        return series.every(Number.isFinite) && [1, -1].some(sign =>
          series.slice(1).every((v, i) => sign * (v - series[i]) > 0));
      });
      if (trend) {
        const first = history[0].categories.find(([name]) => name === trend[0])[1];
        insights[1] = trend[0] + ' kiadása három egymást követő hónapban ' +
          (trend[1] > first ? 'emelkedett' : 'csökkent') + ' (' + fmt(first) + ' → ' + fmt(trend[1]) + ').';
      }
    }
  }
  const assets = profileRows(state.assets || [], profile);
  return {rows, current, previous, cashFlow, insights, assetTotal: sum(assets), assetCount: assets.length};
}

function reportChart(rows, line) {
  const values = line ? rows.map(r => r.cumulative) : rows.flatMap(r => [r.income, r.expense]);
  const low = Math.min(0, ...values), high = Math.max(0, ...values);
  const y = v => 82 - (v - low) / (high - low || 1) * 62;
  const step = 248 / rows.length;
  const x = i => 45 + step * (i + 0.5);
  const width = Math.min(12, step * 0.36);
  const ticks = [...new Set([high, 0, low])].map(v =>
    '<text x="40" y="' + (y(v)+3) + '" text-anchor="end">' +
    new Intl.NumberFormat('hu-HU',{notation:'compact',maximumFractionDigits:1}).format(v) +
    '</text><path stroke="#b0b4ba" d="M44 ' + y(v) + 'h250"/>').join('');
  const marks = line ? '<polyline fill="none" stroke="#262f46" stroke-width="2.5" points="' +
    rows.map((r,i) => x(i) + ',' + y(r.cumulative)).join(' ') + '"/>' +
    rows.map((r,i) => '<circle fill="#262f46" cx="' + x(i) + '" cy="' + y(r.cumulative) + '" r="3"/>').join('') :
    rows.map((r,i) => [r.income,r.expense].map((v,j) => '<rect x="' + (x(i)+(j-1)*width) +
      '" y="' + y(v) + '" width="' + width + '" height="' + (y(0)-y(v)) +
      '" stroke="#303746" fill="' + (j ? '#303746' : 'white') + '"/>').join('')).join('');
  return '<svg viewBox="0 0 300 102" role="img" aria-label="' + (line?'Halmozott megtakarítás':'Havi bevétel és kiadás') +
    '">' + ticks + marks + rows.map((r,i) => '<text x="' + x(i) + '" y="98" text-anchor="middle">' +
    Number(r.period.slice(-2)) + '.</text>').join('') + '</svg>';
}

function reportDocument(month, profileName, cutoff, data, detail) {
  const {rows, current, previous, cashFlow, insights} = data;
  const totals = rows.reduce((a,r) => [a[0]+r.income,a[1]+r.expense],[0,0]);
  const rate = r => r.income ? Math.round(r.net / r.income * 100) : null;
  const rateNow = rate(current), rateBefore = rate(previous);
  const compare = cutoff.slice(0,7) > month && (current.income || current.expense) && (previous.income || previous.expense);
  const delta = (n, percent) => compare && n !== null ? '<small>Előző hóhoz: ' + (n>0?'+':'') +
    (percent ? n + ' százalékpont' : fmt(n)) + '</small>' : '';
  const metric = (name,value,n=null,percent=false) => '<div><small>'+name+'</small><strong>'+value+'</strong>'+delta(n,percent)+'</div>';
  const top = '<header><b>NOCTIS</b><span>'+esc(profileName)+' · Saját költség</span></header>';
  const categoryRows = current.categories;
  // Keep the printable appendix within one sheet for unusually large custom catalogs.
  const visible = categoryRows.slice(0, 47);
  if (categoryRows.length > 48) visible.push(['További kategóriák (' + (categoryRows.length-47) + ')',
    categoryRows.slice(47).reduce((a,r) => a+r[1],0)]);
  else if (categoryRows.length === 48) visible.push(categoryRows[47]);
  const appendix = detail ? '<section>'+top+'<h1>Kategóriabontás</h1><p>'+month+' · Összes kiadás: '+fmt(current.expense)+'</p><div class="categories">'+
    visible.map(([name,value]) => '<div class="category"><div><span>'+esc(name)+'</span><b>'+fmt(value)+'</b></div><svg viewBox="0 0 100 2" preserveAspectRatio="none"><rect width="'+
      (100*value/Math.max(...visible.map(r=>r[1])))+'" height="2" fill="#40495a"/></svg></div>').join('')+
    '</div>'+(!visible.length?'<p>Nincs rögzített kiadás.</p>':'')+'</section>' : '';
  return '<!doctype html><html lang="hu"><meta charset="utf-8"><title>NOCTIS-'+month+'-'+esc(profileName)+'</title><style>'+
    '@page{size:A4 portrait;margin:13mm}*{box-sizing:border-box}body{font:10pt Arial,sans-serif;color:#202737;margin:0;background:#eee}section,nav{max-width:184mm;margin:8mm auto;padding:7mm;background:white}header,.category div{display:flex;justify-content:space-between;align-items:baseline;gap:8px}header{border-bottom:2px solid;padding-bottom:2mm}header b{letter-spacing:.18em}h1{font-size:23pt;margin:5mm 0 1mm}h2{font-size:12pt;margin:4mm 0 1mm}p{margin:1.5mm 0}.metrics,.charts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3mm}.metrics{margin:4mm 0;border-block:1px solid #999;padding:3mm 0;grid-template-columns:repeat(3,minmax(0,1fr))}small,strong{display:block}strong{font-size:14pt;margin:1mm 0}.hero strong{font-size:18pt}.asset-total{grid-column:1/-1;border-top:1px solid #ccc;padding-top:2mm;display:flex;align-items:center;justify-content:space-between;gap:3mm}svg{display:block;width:100%}svg text{font:9px Arial;fill:#333}table{border-collapse:collapse;width:100%;font-size:9pt;font-variant-numeric:tabular-nums}th,td{text-align:right;border-bottom:1px solid #ddd;padding:1.2mm}th:first-child,td:first-child{text-align:left}tfoot td{font-weight:bold;border-top:1.5px solid}footer{margin-top:3mm;font-size:8pt}.categories{columns:2;column-gap:7mm;margin-top:5mm}.category{break-inside:avoid;padding:1.4mm 0;font-size:9pt}.category span{overflow-wrap:anywhere}.category b{white-space:nowrap}.category svg{height:1mm;margin-top:1mm}nav button{padding:8px}@media print{body{background:white}nav{display:none}section{margin:0;padding:0;max-width:none}section+section{break-before:page}}'+
    '</style><nav><button id="reportPrint" type="button">Nyomtatás / Mentés PDF-ként</button></nav><section>'+top+'<h1>Havi pénzügyi jelentés</h1><p>'+month+
    (cutoff.slice(0,7)===month?' · Hóközi állapot: '+cutoff:'')+'</p><div class="metrics"><div class="hero">'+
    metric('Havi megtakarítás',fmt(current.net),current.net-previous.net)+'</div><div class="hero">'+metric('Év eleje óta',fmt(current.cumulative))+'</div>'+
    metric('Megtakarítási ráta',rateNow===null?'—':rateNow+'%',rateNow===null||rateBefore===null?null:rateNow-rateBefore,true)+
    metric('Havi bevétel',fmt(current.income),current.income-previous.income)+metric('Havi saját költség',fmt(current.expense),current.expense-previous.expense)+
    metric('Nettó pénzforgalom',fmt(cashFlow))+'<div class="asset-total"><div><b>Nyilvántartott megtakarítások összértéke</b><small>Aktuálisan rögzített eszközök · Export: '+esc(cutoff)+'</small></div><strong>' +
    (data.assetCount ? fmt(data.assetTotal) : 'Nincs rögzített eszköz')+'</strong></div></div><div class="charts"><div><h2>Bevétel és kiadás</h2><small>□ Bevétel　■ Saját költség · Ft</small>'+reportChart(rows,false)+
    '</div><div><h2>Halmozott megtakarítás</h2><small>Év elejétől · Ft</small>'+reportChart(rows,true)+'</div></div><h2>Az év hónapjai</h2><table><thead><tr>'+
    ['Hónap','Bevétel','Saját költség','Megtakarítás','Halmozott'].map(s=>'<th>'+s+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map((r,i)=>'<tr><td>'+annualMonths[i]+'</td>'+[r.income,r.expense,r.net,r.cumulative].map(v=>'<td>'+fmt(v)+'</td>').join('')+'</tr>').join('')+
    '</tbody><tfoot><tr><td>Év elejétől</td>'+totals.concat(current.cumulative).map(v=>'<td>'+fmt(v)+'</td>').join('')+'<td>—</td></tr></tfoot></table>'+
    (insights.length?'<h2>Havi megfigyelések</h2>'+insights.map(s=>'<p>'+esc(s)+'</p>').join(''):current.income?'<p>Ebben a hónapban csak bevétel szerepel.</p>':'<p>Nincs rögzített havi bevétel vagy kiadás.</p>')+
    '<footer>A megtakarítás a bevétel és a megosztásokkal, elhatárolásokkal számolt saját költség különbsége. A nettó pénzforgalom a tényleges pénzmozgásokat összesíti. Az összegek a rögzített adatokon alapulnak.</footer></section>'+appendix+'</html>';
}

$('monthlyReport').onclick = () => {
  const month = $('month').value, cutoff = today();
  if (locked || saving) return status('Várd meg az adatok betöltését vagy mentését.');
  if (!month || month > cutoff.slice(0,7)) return status('A jelentéshez válassz jelenlegi vagy korábbi hónapot.');
  const profile = $('profile');
  const html = reportDocument(month, profile.selectedOptions[0].textContent, cutoff,
    monthlyReportData(month, profile.value, cutoff), $('reportCategories').checked);
  const preview = window.open('', '_blank');
  if (!preview) return status('A jelentés megnyitásához engedélyezd a felugró ablakot.');
  preview.opener = null;
  preview.document.write(html);
  preview.document.close();
  preview.document.getElementById("reportPrint").addEventListener("click", () => preview.print());
  preview.focus();
  preview.print();
};
