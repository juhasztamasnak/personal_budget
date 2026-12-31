'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const context = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, 'budget-calculations.js'), 'utf8'), context);
const { monthIndex, monthLabel, share, reportingAmount, annualSummary, combinedAnnualSummary, profileRows } =
  vm.runInContext('({monthIndex, monthLabel, share, reportingAmount, annualSummary, combinedAnnualSummary, profileRows})', context);
const plain = value => JSON.parse(JSON.stringify(value));
const transaction = (type, date, amount, owner = 'tomi', extra = {}) => ({type, date, amount, owner, ...extra});

// Calendar transitions and exact allocation of whole and fractional forints.
assert.equal(monthLabel(monthIndex('2026-12') + 1), '2027-01');
assert.equal(monthLabel(monthIndex('2027-01') - 1), '2026-12');
assert.deepEqual([0, 1, 2].map(n => share(100, 3, n)), [34, 33, 33]);
assert.deepEqual([0, 1, 2].map(n => share(100.01, 3, n)), [33.34, 33.34, 33.33]);
const catFood = transaction('expense', '2026-12-03', 60000, 'tomi', {
  allocation: {start: '2026-12', months: 4},
});
assert.deepEqual(['2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04']
  .map(month => reportingAmount(catFood, month)), [0, 15000, 15000, 15000, 15000, 0]);
assert.equal(reportingAmount(transaction('expense', '2026-12-03', 1700), '2026-12'), 1700);
assert.equal(reportingAmount(transaction('expense', '2026-12-03', 1700), '2027-01'), 0);

const cash = annualSummary([catFood], 2026, false, '2027-06-01');
assert.deepEqual(plain(cash.recorded), [{m: 11, expense: 60000, saving: -60000}]);
const allocated = annualSummary([catFood], 2027, true, '2028-01-01');
assert.deepEqual(plain(allocated.recorded), [0, 1, 2].map(m => ({m, expense: 15000, saving: -15000})));
assert.equal(allocated.total.expense, 45000);

const categories = [{id: 'bf943ada-b945-59e1-baab-88736259e377', name: 'Renamed salary', parent: null}];
const tomi = [
  transaction('income', '2027-01-05', 500000, 'tomi', {categoryId: categories[0].id}),
  transaction('expense', '2027-01-20', 400000),
];
const timi = [
  transaction('income', '2027-01-06', 300000, 'timi', {categoryId: categories[0].id}),
  transaction('expense', '2027-01-20', 200000, 'timi'),
];
const salary = annualSummary(tomi, 2027, true, '2027-01-31', categories);
assert.equal(salary.monthlySalary, 500000);
assert.equal(salary.typicalExpense, 400000);
assert.equal(salary.forecast.length, 11);
assert.deepEqual(plain(salary.forecast[0]), {m: 1, expense: 400000, saving: 100000});
assert.equal(salary.total.saving, 1200000);
const both = combinedAnnualSummary([...tomi, ...timi], 2027, true, '2027-01-31', categories);
assert.equal(both.total.saving, 2400000);
assert.equal(both.total.expense, 7200000);
assert.deepEqual(plain(both.forecast[0]), {m: 1, expense: 600000, saving: 200000});
assert.equal(profileRows([{amount: 5}, ...timi], 'tomi').length, 1);

const empty = annualSummary([], 2027, true, '2027-01-01');
assert.deepEqual(plain(empty.total), {expense: 0, saving: 0});
assert.equal(empty.forecast.length, 0);
const nonSalary = annualSummary([
  transaction('income', '2026-10-01', 900),
  transaction('expense', '2026-10-02', 300),
  transaction('income', '2026-11-01', 900),
  transaction('expense', '2026-11-02', 300),
  transaction('income', '2026-12-01', 900),
  transaction('expense', '2026-12-02', 300),
], 2027, false, '2027-01-15');
assert.equal(nonSalary.samples, 3);
assert.deepEqual(plain(nonSalary.forecast[0]), {m: 0, expense: 300, saving: 600});
console.log('Budget calculations: allocation, calendar, cash/accrual, forecasts, combined profiles passed.');
const dashboardMonths = vm.runInContext('dashboardMonths',context);
const overviewFixture = [
  transaction('expense','2026-12-01',101,'tomi',{allocation:{start:'2026-12',months:2}}),
  transaction('income','2027-01-03',500),
  transaction('expense','2026-07-01',10000)
];
const shared = plain(dashboardMonths(overviewFixture,'2027-01',true));
assert.equal(shared.length,6);
assert.deepEqual(shared[0],{month:'2026-08',income:0,expense:0});
assert.deepEqual(shared[4],{month:'2026-12',income:0,expense:51});
assert.deepEqual(shared[5],{month:'2027-01',income:500,expense:50});
const cashSeries = plain(dashboardMonths(overviewFixture,'2027-01',false));
assert.equal(cashSeries[4].expense,101);
assert.equal(cashSeries[5].expense,0);
assert.deepEqual(plain(dashboardMonths([], '', false)),[]);
console.log('N03: month boundaries, allocation and empty periods passed.');

const {monthlySeries}=vm.runInContext('({monthlySeries})',context);
const bills=['2026-11-30','2026-12-31','2027-01-31','2027-02-28'].map((date,i)=>({
  id:String(i),date,description:i?'Havi  díj':' havi DÍJ ',category:'Internet',owner:'tomi',type:'expense',amount:1000+i*30
}));
const findBills=(rows,month='2027-02')=>plain(monthlySeries(rows,month));
assert.equal(findBills(bills)[0].series.length,4);
assert.equal(findBills(bills,'2026-12').length,0);
assert.equal(findBills(bills,'2027-04').length,0);
assert.equal(findBills(bills.slice(1),'2027-03')[0].series.length,3);
assert.equal(findBills([bills[0],...bills.slice(2)]).length,0);
assert.equal(findBills([...bills,bills[2]]).length,0);
for (const patch of [{date:'2027-01-03'},{amount:1300},{type:'income'},{owner:'timi'},{category:'Más'},{virtual:true}]) {
  assert.equal(findBills(bills.map((t,i)=>i===2?{...t,...patch}:t)).length,0);
}
assert.equal(findBills([...bills,...bills.map(t=>({...t,owner:'timi'}))]).length,2);
assert.equal(findBills(bills)[0].anchor.id,findBills(bills,'2027-01')[0].anchor.id);
bills[2].monthlyReview='dismissed';
assert.equal(findBills(bills)[0].decision,'dismissed');
console.log('N04 monthly series tests passed');

const {subscriptions}=vm.runInContext('({subscriptions})',context);
const fee = {owner:'tomi',id:'a',type:'expense',description:'Gym',category:'Sports',amount:1000,date:'2027-01-31',subscription:'monthly'};
const yearFee = {...fee,owner:'timi',id:'b',amount:12001,subscription:'annual'};
const feb = {...fee,id:'c',date:'2027-02-28',amount:1150};
delete feb.subscription;
const asOf = '2027-03-01';
const pair = subscriptions([yearFee,fee,feb],asOf);
assert.equal(pair.annual,25801);
assert.equal(pair.monthly,25801/12);
assert.equal(pair.items[0].change,150);
assert.equal(pair.items[0].due,'2027-03-31');
assert.equal(pair.items[1].due,'2028-01-31');
assert.equal(subscriptions([fee],asOf).items[0].overdue,true);
assert.equal(subscriptions([fee,feb,{...feb,id:'d'}],asOf).items[0].latest.id,'a');
assert.equal(subscriptions([fee,feb],'2027-02-27').items[0].due,'2027-02-28');
assert.equal(subscriptions([fee,{...feb,amount:990}],asOf).items[0].change,-10);
assert.equal(subscriptions([{...yearFee,date:'2028-02-29'}],'2028-03-01').items[0].due,'2029-02-28');
assert.equal(subscriptions([fee,{...feb,subscription:'monthly'}],asOf).annual,13800);
assert.equal(subscriptions([feb,{...fee,type:'income'},{...fee,virtual:true}],asOf).annual,0);
assert.equal(subscriptions([fee,{...feb,owner:'timi'}],asOf).annual,12000);
assert.equal(subscriptions([fee,{...feb,date:'2027-03-31'}],'2027-04-01').annual,12000);
console.log('N05 subscription tests passed');
