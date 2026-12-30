'use strict';
// This test uses a minimal DOM double. It checks script order, render and
// persistence wiring but cannot replace a real browser or visual review.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

async function main() {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  function element() {
    return {
      value: '', innerHTML: '', textContent: '', hidden: false, disabled: true,
      dataset: {}, addEventListener() {}, querySelectorAll: () => [], querySelector: () => null,
      elements: new Proxy({}, {get(target, key) { return target[key] ||= element(); }}),
    };
  }
  const elements = new Map(Array.from(html.matchAll(/\bid="([^"]+)"/g), match => [match[1], element()]));
  const get = id => {
    if (!elements.has(id)) {
      if (![...elements.values()].some(el => el.innerHTML.includes('id="' + id + '"'))) return null;
      elements.set(id, element());
    }
    return elements.get(id);
  };
  get('profile').value = 'tomi';
  get('basis').value = 'shared';
  get('bankOwner').value = 'tomi';
  get('splitMonth').value = '2026-12';
  const date = '2026-12-18';
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [date + 'T12:00:00'])); }
    static now() { return new Date(date + 'T12:00:00').getTime(); }
  }
  const initial = {
    categories: [
      {id:'salary',type:'income',name:'Salary',parent:null,icon:'?',color:'#abcdef',archived:false},
      {id:'expense',type:'expense',name:'Grocery',parent:null,icon:'?',color:'#123456',archived:false},
    ],
    transactions: [
      {id:'1',owner:'tomi',type:'income',categoryId:'salary',category:'Salary',date,description:'Fixture income',amount:500000},
      {id:'2',owner:'tomi',type:'expense',categoryId:'expense',category:'Grocery',date,description:'<img src=x onerror=alert(1)>',amount:60000,allocation:{start:'2026-12',months:4}},
      {id:'3',owner:'timi',type:'expense',categoryId:'expense',category:'Grocery',date,description:'Fixture expense',amount:12000},
    ],
    assets:[{id:'4',name:'Fixture savings',type:'Cash',date,owner:'tomi',amount:250000}],
    receipts:[{bolt:'Fixture store',datum:date,vegosszeg:1200,tetelek:[{nev:'Fixture food',osszeg:1200,kategoria:'Food'}]}],
  };
  let saved = initial, revision = 1, conflict = false;
  const response = (data, status=200) => ({ok:status===200,status,json:async()=>structuredClone(data)});
  const context = vm.createContext({
    Date:FixedDate,
    document:{getElementById:get, addEventListener(){}, querySelectorAll:()=>[], querySelector:()=>null},
    setInterval(){},
    fetch:async (url, options) => {
      if(url==='/api/catalog-state') return response({state:saved,revision});
      if(url==='/api/savings-history') return response({history:[{day:date,tomi:250000,timi:0}]});
      if(url==='/api/state' && options.method==='PUT') {
        if(conflict) return response({},409);
        const body=JSON.parse(options.body);
        assert.equal(body.revision,revision);
        saved=body.state;
        return response({revision:++revision});
      }
      throw Error('Unexpected request: '+url);
    },
  });
  const scripts = [...html.matchAll(/<script src="\/([^"]+)"><\/script>/g)].map(match=>match[1]);
  assert.equal(scripts.at(-1), 'boot.js');
  for(const name of scripts) vm.runInContext(fs.readFileSync(path.join(__dirname,name),'utf8'),context,{filename:name});
  await new Promise(setImmediate);
  const evaluate = source => vm.runInContext(source,context);
  assert.equal(evaluate('locked'),false);
  assert.equal(get('notice').textContent,'');
  assert.equal(get('backupButton').disabled,false);
  assert.ok(get('dashboardContent').innerHTML.includes(evaluate('fmt(15000)')));
  assert.ok(get('dashboardContent').innerHTML.includes(evaluate('fmt(485000)')));
  assert.ok(get('transactions').innerHTML.includes('&lt;img'));
  assert.ok(!get('transactions').innerHTML.includes('<img src=x'));
  assert.ok(get('foodHistory').innerHTML.includes('Fixture store'));
  assert.ok(get('savings').innerHTML.includes('Fixture savings'));
  assert.ok(get('savingsHistory').innerHTML.includes(evaluate('fmt(250000)')));
  const view = get('dashboardContent').innerHTML;
  assert.equal((view.match(/class="barpair"/g)||[]).length,6);
  assert.equal((view.match(/<div[ >]/g)||[]).length,(view.match(/<\/div>/g)||[]).length);
  assert.ok(view.includes('Havi összefoglaló'));
  assert.ok(!view.includes('NaN'));
  assert.ok(evaluate("overviewCards([],0,0,0,null,[],[],'both')").includes('még nincs rögzített'));
  assert.ok(evaluate("overviewCards([],0,100,-100,null,[['<script>',100,'#ffffff',[]]],[],'timi')").includes('&lt;script&gt;'));
  const report = evaluate("monthlyReportData('2026-12','tomi',today())");
  assert.equal(report.current.net,485000);
  assert.equal(report.cashFlow,440000);
  assert.equal(report.assetTotal,250000);
  assert.ok(evaluate("reportDocument('2026-12','Tomi',today(),monthlyReportData('2026-12','tomi',today()),true)").includes('id="reportPrint"'));
  get('profile').value='both';
  evaluate('render()');
  assert.ok(get('dashboardContent').innerHTML.includes(evaluate('fmt(27000)')));
  get('basis').value='cash';
  evaluate('render()');
  assert.ok(get('dashboardContent').innerHTML.includes(evaluate('fmt(72000)')));
  assert.equal(await evaluate('commit({...state, transactions:state.transactions.filter(t=>t.id!=="3")})'),true);
  assert.equal(saved.transactions.length,2);
  assert.equal(evaluate('revision'),2);
  conflict=true;
  assert.equal(await evaluate('commit({...state,transactions:[]})'),false);
  assert.equal(evaluate('locked'),true);
  assert.equal(saved.transactions.length,2);
  console.log('Frontend smoke test: script startup, profiles, views, escaping, PDF data, save and conflict passed.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
