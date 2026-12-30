let savingsHistoryRows=[];
let savingsHistoryRange='30d';
let savingsHistoryDay='';
let savingsHistoryError=false;
let savingsHistoryRequest=0;
const savingsRanges=[['30d','30 nap'],['6m','6 hónap'],['1y','1 év'],['5y','5 év'],['all','Összesen']];
const msDay=86400000;

function savingsCutoff(range,end) {
  if(range==='all')return '';
  const d=new Date(end+'T00:00:00Z');
  if(range==='30d')d.setUTCDate(d.getUTCDate()-29);
  else {
    const months={'6m':6,'1y':12,'5y':60}[range];
    const day=d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth()-months);
    const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
    d.setUTCDate(Math.min(day,last));
  }
  return d.toISOString().slice(0,10);
}
function portfolioPoints(rows,profile,range,end) {
  const cutoff=savingsCutoff(range,end);
  return rows.filter(r=>r.day>=cutoff&&r.day<=end)
    .map(r=>({day:r.day,value:profile==='both'?r.tomi+r.timi:r[profile]}))
    .filter(r=>Number.isFinite(r.value))
    .sort((a,b)=>a.day.localeCompare(b.day));
}
function historyChange(points) {
  if(points.length<2)return null;
  const first=points[0].value,last=points.at(-1).value;
  return {difference:last-first,percent:first>0?(last-first)/first*100:null};
}
function savingsChart(points) {
  const w=800,h=250,l=104,r=24,t=18,b=44,plotW=w-l-r,plotH=h-t-b;
  const first=Date.parse(points[0].day),last=Date.parse(points.at(-1).day);
  const values=points.map(p=>p.value);
  const low=Math.min(...values),high=Math.max(...values);
  const pad=low===high?Math.max(high*.05,100):Math.max((high-low)*.12,1);
  const min=Math.max(0,low-pad),max=high+pad;
  const x=p=>l+(last===first?plotW/2:(Date.parse(p.day)-first)/(last-first)*plotW);
  const y=p=>t+(max-p.value)/(max-min)*plotH;
  const path=points.map((p,i)=>(i?'L':'M')+x(p).toFixed(2)+' '+y(p).toFixed(2)).join(' ');
  const color=points.at(-1).value>=points[0].value?'#68d7c1':'#f5a4c7';
  let svg='<svg width="100%" style="min-width:520px;display:block" viewBox="0 0 '+w+' '+h+'" role="img" aria-label="Megtakarítások napi rögzített értéke forintban">';
  for(let i=0;i<5;i++){
    const yy=t+i*plotH/4,v=max-i*(max-min)/4;
    svg+='<line x1="'+l+'" y1="'+yy+'" x2="'+(w-r)+'" y2="'+yy+'" stroke="#2b3048" stroke-dasharray="4 5"/><text x="'+(l-10)+'" y="'+(yy+4)+'" text-anchor="end">'+esc(fmt(Math.round(v)))+'</text>';
  }
  const spanDays=Math.round((last-first)/msDay);
  const ticks=spanDays?Math.min(5,spanDays+1):1;
  for(let i=0;i<ticks;i++){
    const stamp=first+(ticks===1?0:Math.round(i*spanDays/(ticks-1))*msDay);
    const xx=last===first?l+plotW/2:l+(stamp-first)/(last-first)*plotW;
    const label=new Date(stamp).toISOString().slice(0,10);
    svg+='<text x="'+xx+'" y="'+(h-15)+'" text-anchor="'+(ticks===1?'middle':i===0?'start':i===ticks-1?'end':'middle')+'">'+label+'</text>';
  }
  if(points.length>1){
    const fill=path+' L'+x(points.at(-1))+' '+(h-b)+' L'+x(points[0])+' '+(h-b)+' Z';
    svg+='<path d="'+fill+'" fill="'+color+'" opacity=".10"/><path d="'+path+'" stroke="'+color+'" stroke-width="2.8" fill="none" stroke-linejoin="round"/>';
  }
  for(const p of points){
    const radius=points.length<40?4:points.length<180?2:1;
    svg+='<circle cx="'+x(p)+'" cy="'+y(p)+'" r="'+radius+'" fill="'+color+'"><title>'+esc(p.day+' · '+fmt(p.value))+'</title></circle>';
  }
  return '<div style="overflow-x:auto">'+svg+'</svg></div>';
}
function renderSavingsHistory(profile) {
  const root=$('savingsHistory');
  if(!root)return;
  const points=portfolioPoints(savingsHistoryRows,profile,savingsHistoryRange,today());
  const change=historyChange(points);
  const rangeButtons=savingsRanges.map(([key,label])=>'<button type="button" data-savings-range="'+key+'" aria-pressed="'+(key===savingsHistoryRange)+'" class="'+(key===savingsHistoryRange?'primary':'')+'" style="padding:7px 12px">'+label+'</button>').join('');
  let content='<div class="row"><h2 style="margin:0">Megtakarítások alakulása</h2><div class="row" style="gap:6px;justify-content:flex-start">'+rangeButtons+'</div></div>';
  if(savingsHistoryError)content+='<p class="negative" role="status">Az előzmények lekérése sikertelen. Újrapróbáljuk.</p>';
  if(!points.length) {
    content+='<p class="empty">'+(!savingsHistoryDay&&!savingsHistoryError?'Előzmények betöltése…':'Ebben az időszakban még nincs rögzített érték.')+'</p>';
  } else {
    content+='<div class="row" style="margin-top:16px;justify-content:flex-start;gap:26px"><div><small>Utolsó rögzített érték</small><div class="metric">'+fmt(points.at(-1).value)+'</div></div>'+
      (change?'<div><small>Változás a rögzített időszakban</small><div class="metric '+(change.difference>=0?'positive':'negative')+'">'+(change.difference>0?'+':'')+fmt(change.difference)+(change.percent===null?'':' ('+(change.percent>0?'+':'')+change.percent.toLocaleString('hu-HU',{maximumFractionDigits:2})+'%)')+'</div></div>':'')+'</div>'+
      savingsChart(points)+'<p class="muted" style="margin:0">'+esc(points[0].day)+' – '+esc(points.at(-1).day)+' · '+points.length+' rögzített nap. '+(points.length===1?'A változás a következő rögzített naptól látható. ':'')+'Az összérték változása befizetéseket és kivéteket is tartalmazhat; nem befektetési hozam.</p>';
  }
  root.innerHTML=content;
}
async function refreshSavingsHistory() {
  if(locked)return;
  const request=++savingsHistoryRequest;
  try {
    const response=await fetch('/api/savings-history',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
    if(!response.ok)throw Error();
    const result=await response.json();
    if(request!==savingsHistoryRequest)return;
    savingsHistoryRows=result.history;
    savingsHistoryDay=today();
    savingsHistoryError=false;
  } catch {
    if(request!==savingsHistoryRequest)return;
    savingsHistoryError=true;
  }
  renderSavingsHistory($('profile').value);
  if(typeof dashboardHistory==='function')dashboardHistory($('profile').value);
}
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-savings-range]');
  if(!button)return;
  savingsHistoryRange=button.dataset.savingsRange;
  renderSavingsHistory($('profile').value);
});
setInterval(()=>{
  if(!locked&&!saving&&(savingsHistoryDay!==today()||savingsHistoryError))refreshSavingsHistory();
},60000);
