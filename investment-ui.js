let investmentRefreshBusy = false;
let investmentMessage = 'Automatikus frissítés naponta egyszer, a NOCTIS használata közben.';
const attemptedToday = new Map();
const investmentType = type => ['Részvény / ETF','Részvény','ETF'].includes(type);
const marketTicker = /^[A-Z0-9^][A-Z0-9.^=-]{0,29}$/;
const decimal = n => Number(n).toLocaleString('hu-HU',{maximumFractionDigits:8});
const bondType = type => type === 'Állampapír / kötvény';
const EUR_HUF_KEY = '@EUR-HUF';
const isEurBond = a => a.bondEur != null;
const trackingKey = a => isEurBond(a) ? EUR_HUF_KEY : a.ticker;
const isTracked = a => !!trackingKey(a);
function marketFields() {
  const show = investmentType(af.elements.type.value);
  $('marketFields').hidden = !show;
  for (const control of $('marketFields').querySelectorAll('input')) control.disabled = !show;
  const track = show && af.elements.ticker.value.trim() !== '';
  af.elements.quantity.required = track;
  const bond = bondType(af.elements.type.value);
  const eur = bond && af.elements.bondCurrency.value === 'EUR';
  $('bondFields').hidden = !bond;
  af.elements.bondCurrency.disabled = !bond;
  $('bondEurLabel').hidden = $('bondFxHint').hidden = !eur;
  af.elements.bondEur.disabled = !eur;
  af.elements.bondEur.required = eur;
  af.elements.amount.required = !track && !eur;
}
function prepareInvestment(a) {
  af.elements.ticker.value = a?.ticker || '';
  af.elements.quantity.value = a?.quantity ?? '';
  af.elements.costBasis.value = a?.costBasis ?? '';
  af.elements.bondCurrency.value = a && isEurBond(a) ? 'EUR' : 'HUF';
  af.elements.bondEur.value = a?.bondEur ?? '';
  marketFields();
}
af.elements.type.addEventListener('change',marketFields);
af.elements.ticker.addEventListener('input',marketFields);
af.elements.bondCurrency.addEventListener('change',marketFields);
function assetFromForm() {
  const f = af.elements;
  const old = state.assets.find(a=>a.id===f.id.value);
  const a = {id:f.id.value || (globalThis.crypto?.randomUUID?.() || Date.now()+'-'+Math.random()),
    owner:f.owner.value,name:f.name.value.trim(),type:f.type.value,
    amount:Number(f.amount.value || (investmentType(f.type.value) && f.ticker.value.trim() ? f.costBasis.value || 0 : '0')),date:f.date.value};
  if (!a.name || !Number.isInteger(a.amount) || a.amount<0 || a.amount>1e12) throw Error('Érvényes nevet és forintértéket adj meg.');
  if (investmentType(a.type) && f.ticker.value.trim()) {
    a.ticker = f.ticker.value.trim().toUpperCase();
    a.quantity = Number(f.quantity.value);
    if (!marketTicker.test(a.ticker) || !Number.isFinite(a.quantity) || a.quantity<=0 || a.quantity>1e12)
      throw Error('Érvényes tőzsdei ticker és pozitív darabszám szükséges.');
    if (f.costBasis.value !== '') {
      a.costBasis = Number(f.costBasis.value);
      if (!Number.isInteger(a.costBasis) || a.costBasis<0 || a.costBasis>1e12) throw Error('Érvénytelen bekerülési érték.');
    }
    if (old?.ticker===a.ticker && old.marketQuote) {
      a.marketQuote = old.marketQuote;
      if(old.checkedOn) a.checkedOn=old.checkedOn;
      a.amount = Math.round(a.quantity*a.marketQuote.price*a.marketQuote.fxRate);
      a.date = a.marketQuote.priceDate;
      if (!Number.isSafeInteger(a.amount) || a.amount>1e12) throw Error('A számított érték túl nagy.');
    }
  }
  if (bondType(a.type) && f.bondCurrency.value==='EUR') {
    a.bondEur = Number(f.bondEur.value);
    if (!f.bondEur.value || !Number.isFinite(a.bondEur) || a.bondEur<0 || a.bondEur>1e12 ||
        Math.abs(a.bondEur*100-Math.round(a.bondEur*100))>0.00001)
      throw Error('Érvényes euróösszeget adj meg (legfeljebb két tizedesjegy).');
    if (old && isEurBond(old) && old.bondFx) {
      a.bondFx = old.bondFx;
      if(old.checkedOn) a.checkedOn=old.checkedOn;
      a.amount=Math.round(a.bondEur*a.bondFx.fxRate);
      if(!Number.isSafeInteger(a.amount)||a.amount>1e12) throw Error('A számított érték túl nagy.');
    }
  }
  return a;
}
async function saveAsset() {
  let a;
  try { a=assetFromForm(); } catch(error) { status(error.message); return; }
  if(await commit({...state,assets:[...state.assets.filter(x=>x.id!==a.id),a]})) {
    $('assetDialog').close();
    if(isTracked(a)) { attemptedToday.delete(trackingKey(a)); refreshInvestments(false); }
  }
}
function marketDetail(a) {
  if(isEurBond(a)) {
    const q=a.bondFx;
    return '<strong>'+Number(a.bondEur).toLocaleString('hu-HU',{minimumFractionDigits:2,maximumFractionDigits:2})+' EUR</strong><br>'+
      (q ? '<small>'+decimal(q.fxRate)+' Ft/EUR · '+esc(q.fxDate)+'</small>'+
      (Date.parse(today())-Date.parse(q.fxDate)>5*86400000?'<br><small class="negative">Régi árfolyam</small>':'') :
      '<small>Devizaárfolyamra vár · kezdeti forintérték</small>')+
      (a.checkedOn?'<br><small>Ellenőrizve: '+esc(a.checkedOn)+'</small>':'');
  }
  if (!a.ticker) return '<span class="muted">Kézi értékelés</span>';
  const q = a.marketQuote;
  const stale = q && (Date.parse(today())-Date.parse(q.priceDate)>5*86400000 ||
    Date.parse(today())-Date.parse(q.fxDate)>5*86400000);
  return '<strong>'+esc(a.ticker)+'</strong> · '+decimal(a.quantity)+' db<br>'+
    (q ? decimal(q.price)+' '+esc(q.currency)+' <small>('+esc(q.priceDate)+')</small><br>'+
      '<small>'+decimal(q.fxRate)+' Ft/'+esc(q.currency)+' · '+esc(q.fxDate)+'</small>'+
      (stale ? '<br><small class="negative">Régi árfolyam</small>' : '') :
      '<small>Árfolyamra vár · kezdeti érték</small>')+
    (a.checkedOn ? '<br><small>Ellenőrizve: '+esc(a.checkedOn)+'</small>' : '');
}
function marketGain(a) {
  if (!a.marketQuote || a.costBasis==null) return '';
  const gain=a.amount-a.costBasis;
  return '<br><small class="'+(gain>=0?'positive':'negative')+'">'+
    (gain>0?'+':'')+fmt(gain)+(a.costBasis>0?' ('+(gain/a.costBasis*100).toLocaleString('hu-HU',{maximumFractionDigits:2})+'%)':'')+'</small>';
}
function renderSavings(assets,profile) {
  const total=sum(assets), tracked=assets.filter(isTracked);
  $('savings').innerHTML='<div class="two"><div class="card"><small>Nyilvántartott megtakarítások</small><div class="metric">'+fmt(total)+'</div><p class="muted">Havi egyenlegtől független eszközérték.</p><div class="row" style="justify-content:flex-start"><button class="primary" id="addAsset">+ Megtakarítás</button><button id="refreshInvestments" '+(!state.assets.some(isTracked)||investmentRefreshBusy?'disabled':'')+'>Árfolyamok frissítése</button></div><p id="marketStatus" class="muted" role="status">'+esc(investmentMessage)+'</p></div><div class="card"><h2>Eszközmegoszlás</h2>'+ring(grouped(assets,'type').map((x,i)=>[...x,palette[i%palette.length]]),fmt(total),'összes érték')+'</div></div>'+
    '<div id="savingsHistory" class="card" style="margin-bottom:16px"></div>'+
    (tracked.length?'<div class="card" style="margin-bottom:16px"><small>Árfolyamkövetett portfólió</small><div class="metric">'+fmt(sum(tracked))+'</div><small>Utolsó ismert érték · '+tracked.filter(a=>a.marketQuote||a.bondFx).length+'/'+tracked.length+' árfolyammal rendelkező tétel</small></div>':'')+
    '<div class="card"><h2>Eszközök</h2>'+(assets.length?'<div class="tablewrap"><table><thead><tr><th>Név / típus</th><th>Árfolyam</th><th>Értékelés</th><th>Érték / eredmény</th><th>Művelet</th></tr></thead><tbody>'+assets.map(a=>'<tr><td>'+esc(a.name)+(profile==='both'?' <small>('+ownerName(a)+')</small>':'')+'<br><small>'+esc(a.type)+'</small></td><td>'+marketDetail(a)+'</td><td>'+esc(a.date)+'</td><td>'+fmt(a.amount)+marketGain(a)+'</td><td><div class="actions"><button data-asset-edit="'+esc(a.id)+'">Szerkesztés</button><button data-asset-delete="'+esc(a.id)+'">Törlés</button></div></td></tr>').join('')+'</tbody></table></div>':'<div class="empty">Még nincs rögzített megtakarítás.</div>')+'</div>';
  renderSavingsHistory(profile);
}
function applyMarketQuote(a,q,day) {
  if (!q || q.error || !Number.isFinite(q.price) || q.price<=0 || !Number.isFinite(q.fxRate) || q.fxRate<=0 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(q.priceDate) || !/^\d{4}-\d{2}-\d{2}$/.test(q.fxDate) ||
      !/^[A-Z]{3}$/.test(q.currency) || (a.marketQuote && (q.priceDate<a.marketQuote.priceDate || q.fxDate<a.marketQuote.fxDate))) return a;
  const amount=Math.round(a.quantity*q.price*q.fxRate);
  if (!Number.isSafeInteger(amount) || amount<0 || amount>1e12) return a;
  return {...a,amount,date:q.priceDate,marketQuote:q,checkedOn:day};
}
function applyBondFx(a,q,day) {
  if(!q||q.error||!Number.isFinite(q.fxRate)||q.fxRate<=0||
     !/^\d{4}-\d{2}-\d{2}$/.test(q.fxDate)||(a.bondFx&&q.fxDate<a.bondFx.fxDate)) return a;
  const amount=Math.round(a.bondEur*q.fxRate);
  if(!Number.isSafeInteger(amount)||amount<0||amount>1e12) return a;
  return {...a,amount,bondFx:{fxRate:q.fxRate,fxDate:q.fxDate},checkedOn:day};
}
function marketStatus(message) {
  investmentMessage=message;
  if($('marketStatus')) $('marketStatus').textContent=message;
  if($('refreshInvestments')) $('refreshInvestments').disabled=investmentRefreshBusy || !state.assets.some(isTracked);
}
async function refreshInvestments(force=false) {
  if(locked||saving||investmentRefreshBusy||document.querySelector('dialog[open]')) return;
  const day=today(), now=Date.now();
  const candidates=state.assets.filter(a=>isTracked(a) && (force || (a.checkedOn!==day && (now-(attemptedToday.get(trackingKey(a))||0)>3600000))));
  const keys=[...new Set(candidates.map(trackingKey))];
  const symbols=keys.filter(k=>k!==EUR_HUF_KEY);
  if(!keys.length) return;
  investmentRefreshBusy=true;
  marketStatus('Napi záróárfolyamok lekérése…');
  try {
    let quotes={}, bondFx=null;
    if(keys.includes(EUR_HUF_KEY)) {
      try {
        const response=await fetch('/api/eur-huf',{cache:'no-store'});
        if(response.ok) bondFx=await response.json();
      } catch {}
    }
    for(let i=0;i<symbols.length;i+=50){
      try {
        const response=await fetch('/api/market-quotes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(symbols.slice(i,i+50))});
        if(response.ok) Object.assign(quotes,(await response.json()).quotes);
      } catch {}
    }
    for(const symbol of keys) attemptedToday.set(symbol,now);
    if(locked||saving||document.querySelector('dialog[open]')) { for(const symbol of keys) attemptedToday.delete(symbol); marketStatus('Frissítés elhalasztva; próbáld újra.'); return; }
    let count=0, failed=0;
    const assets=state.assets.map(a=>{
      if(!keys.includes(trackingKey(a)))return a;
      const updated=isEurBond(a)?applyBondFx(a,bondFx,day):applyMarketQuote(a,quotes[a.ticker],day);
      if(updated===a)failed++;else count++;
      return updated;
    });
    if(count && !await commit({...state,assets})) {marketStatus('Az árfolyamok mentése sikertelen.');return;}
    marketStatus(count+' eszköz frissítve.'+(failed?' '+failed+' eszköznél sikertelen lekérés; a korábbi érték megmaradt.':''));
  } catch {
    for(const symbol of keys) attemptedToday.set(symbol,now);
    marketStatus('Az árfolyamok nem érhetők el. A korábbi értékek megmaradtak.');
  } finally {investmentRefreshBusy=false;marketStatus(investmentMessage);}
}
document.addEventListener('click',e=>{if(e.target.closest('#refreshInvestments'))refreshInvestments(true)});
setInterval(()=>refreshInvestments(false),60000);
