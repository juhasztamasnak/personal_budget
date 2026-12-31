'use strict';

// Pure calculations, independent of the DOM, state and network.
const ownerOf = row => row.owner ?? 'tomi';
const ownerName = row => ownerOf(row) === 'timi' ? 'Timi' : 'Tomi';
function profileRows(rows, profile) {
  return profile === 'both' ? rows : rows.filter(row => ownerOf(row) === profile);
}

const sum = items => items.reduce((total, row) => total + row.amount, 0);
function grouped(items, field) {
  const totals = new Map();
  for (const row of items) {
    totals.set(row[field], (totals.get(row[field]) || 0) + row.amount);
  }
  return [...totals].sort((a, b) => b[1] - a[1]);
}

function monthIndex(month) {
  const [year, number] = month.split('-').map(Number);
  return year * 12 + number - 1;
}
function monthLabel(index) {
  return String(Math.floor(index / 12)).padStart(4,'0') + '-' + String(index % 12 + 1).padStart(2,'0');
}
function share(amount, months, offset) {
  const scale = Number.isInteger(amount) ? 1 : 100;
  const units = Math.round(amount * scale);
  return (Math.floor(units / months) + Number(offset < units % months)) / scale;
}
function reportingAmount(t, month) {
  if (!t.allocation) return t.date.slice(0,7) === month ? t.amount : 0;
  const offset = monthIndex(month) - monthIndex(t.allocation.start);
  const months = t.allocation.months;
  return offset >= 0 && offset < months ? share(t.amount, months, offset) : 0;
}
const annualMonths = ['jan.', 'febr.', 'márc.', 'ápr.', 'máj.', 'jún.', 'júl.', 'aug.', 'szept.', 'okt.', 'nov.', 'dec.'];

function annualSummary(transactions, year, allocated, date, categories = []) {
  const current = monthIndex(date.slice(0,7));
  const first = year * 12;
  const monthly = new Map();
  const posted = new Map();
  const salaryByMonth = new Map();
  // Stable default category ID also recognizes a renamed Fizetés category.
  const salaryId = 'bf943ada-b945-59e1-baab-88736259e377';
  const byId = new Map(categories.map(c => [c.id,c]));
  function add(map, index, type, amount) {
    const totals = map.get(index) || {income:0, expense:0};
    totals[type] += amount;
    map.set(index, totals);
  }
  for (const t of transactions) {
    const category = byId.get(t.categoryId);
    const root = byId.get(category?.parent) || category;
    if (t.type === 'income' && (root?.id === salaryId || (root?.name ?? t.category) === 'Fizetés')) {
      const index = monthIndex(t.date.slice(0,7));
      salaryByMonth.set(index, (salaryByMonth.get(index) || 0) + t.amount);
    }
    const allocation = allocated && t.allocation;
    const start = monthIndex(allocation ? allocation.start : t.date.slice(0,7));
    const count = allocation ? allocation.months : 1;
    for (let offset = 0; offset < count; offset++) {
      const amount = share(t.amount, count, offset);
      add(monthly, start + offset, t.type, amount);
      if (t.date <= date) add(posted, start + offset, t.type, amount);
    }
  }
  const baseline = {income:0, expense:0};
  let samples = 0;
  let hasHistory = false;
  for (const index of posted.keys()) if (index <= current - 3) hasHistory = true;
  for (let i = current - 3; i < current; i++) {
    const row = posted.get(i);
    if (row) hasHistory = true;
    if (!hasHistory) continue;
    samples++;
    baseline.income += row?.income || 0;
    baseline.expense += row?.expense || 0;
  }
  // Prefer the selected year's entered salary months, including planned months.
  let salaryMonths = [...salaryByMonth.keys()].filter(i => i >= first && i < first + 12);
  if (!salaryMonths.length) {
    salaryMonths = [...salaryByMonth.keys()].filter(i => i < first && i <= current)
      .sort((a,b) => b-a).slice(0,3);
  }
  salaryMonths.sort((a,b) => a-b);
  const monthlySalary = salaryByMonth.get(salaryMonths.at(-1)) || 0;
  const sampleIncome = salaryMonths.reduce((sum,i) => sum + monthly.get(i).income, 0);
  const sampleExpense = salaryMonths.reduce((sum,i) => sum + monthly.get(i).expense, 0);
  const rate = sampleIncome ? 1 - sampleExpense / sampleIncome : null;
  const typicalExpense = sampleIncome ? Math.round(monthlySalary * sampleExpense / sampleIncome) : 0;
  const recorded = [], forecast = [];
  const total = {expense:0, saving:0};
  for (let m = 0; m < 12; m++) {
    const index = first + m;
    const known = monthly.get(index);
    let expense = known?.expense || 0;
    let income = known?.income || 0;
    if (known) recorded.push({m, expense, saving:income-expense});
    const monthEnd = monthLabel(index) + '-' + new Date(year, m + 1, 0).getDate();
    if (monthlySalary && date < monthEnd && !salaryByMonth.has(index)) {
      income += monthlySalary;
      expense = Math.max(expense, typicalExpense);
      forecast.push({m, expense, saving:income-expense});
    } else if (!monthlySalary && samples && date < monthEnd) {
      income = Math.max(income, Math.round(baseline.income / samples));
      expense = Math.max(expense, Math.round(baseline.expense / samples));
      forecast.push({m, expense, saving:income-expense});
    }
    total.expense += expense;
    total.saving += income-expense;
  }
  return {recorded, forecast, total, samples, monthlySalary, salaryMonths, rate, typicalExpense};
}

function combinedAnnualSummary(transactions, year, allocated, date, categories) {
  const summaries = ['tomi', 'timi'].map(owner =>
    annualSummary(profileRows(transactions, owner), year, allocated, date, categories));
  const recorded = [], forecast = [];
  for (let m = 0; m < 12; m++) {
    const actual = summaries.map(s => s.recorded.find(row => row.m === m));
    const predicted = summaries.map(s => s.forecast.find(row => row.m === m));
    function sumMonth(parts) {
      return {m, expense:parts.reduce((n,row) => n + (row?.expense ?? 0), 0),
        saving:parts.reduce((n,row) => n + (row?.saving ?? 0), 0)};
    }
    if (actual.some(Boolean)) recorded.push(sumMonth(actual));
    if (predicted.some(Boolean)) forecast.push(sumMonth(predicted.map((row,i) => row ?? actual[i])));
  }
  const total = {expense:0, saving:0};
  for (const summary of summaries) {
    total.expense += summary.total.expense;
    total.saving += summary.total.saving;
  }
  return {recorded, forecast, total};
}

// The six calendar months ending in the selected month, including empty months.
function dashboardMonths(transactions, month, allocated) {
  const end = monthIndex(month);
  if (!Number.isInteger(end) || end < 12) return [];
  const first = Math.max(12, end - 5);
  const months = Array.from({length:end-first+1}, (_,i) =>
    ({month:monthLabel(first+i),income:0,expense:0}));
  for (const t of transactions) {
    if (allocated && t.allocation) {
      for (const point of months) point[t.type] += reportingAmount(t,point.month);
    } else {
      const point = months[monthIndex(t.date.slice(0,7))-first];
      if (point) point[t.type] += t.amount;
    }
  }
  return months;
}

// Only booked rows, never projections, allocated months or virtual Splitwise entries.
function monthlyKey(row) {
  return JSON.stringify([ownerOf(row), row.type, row.categoryId || row.category,
    row.description.trim().replace(/\s+/gu, ' ').toLocaleLowerCase('hu')]);
}
function monthlySeries(rows, month) {
  const end = monthIndex(month), groups = new Map(), result = [];
  for (const row of rows) {
    if (row.virtual || !row.description?.trim()) continue;
    const index = monthIndex(row.date.slice(0,7));
    if (index > end) continue;
    const key = monthlyKey(row);
    if (!groups.has(key)) groups.set(key, new Map());
    const months = groups.get(key);
    // Multiple matches in a month are ambiguous, e.g. regular supermarket purchases.
    months.set(index, months.has(index) ? null : row);
  }
  for (const months of groups.values()) {
    const last = months.has(end) ? end : end - 1;
    const series = [];
    let low = Infinity, high = 0, firstDay = 32, lastDay = 0;
    for (let i = last; months.get(i); i--) {
      const row = months.get(i), day = Number(row.date.slice(-2));
      low = Math.min(low,row.amount);
      high = Math.max(high,row.amount);
      firstDay = Math.min(firstDay,day);
      lastDay = Math.max(lastDay,day);
      if (lastDay - firstDay > 5 || high * 100 > low * 110 + 1e-6) break;
      series.push(row);
    }
    if (series.length >= 3) {
      const anchor = series.find(row => row.monthlyReview) || series[series.length - 3];
      result.push({series, anchor, decision:anchor.monthlyReview || 'pending'});
    }
  }
  return result;
}

// Estimate the billing date from the original day, including short months.
function billingDate(index, day) {
  const month = monthLabel(index), year = Math.floor(index/12);
  const leap = year%4===0 && (year%100!==0 || year%400===0);
  const limit = [31,leap?29:28,31,30,31,30,31,31,30,31,30,31][index%12];
  return month+'-'+String(Math.min(day,limit)).padStart(2,'0');
}
function subscriptions(rows, asOf) {
  const tracked = new Map();
  for (const row of rows) {
    if (!row.subscription || row.virtual || row.type!=='expense' || row.date>asOf) continue;
    const key = monthlyKey(row);
    if (!tracked.has(key) || tracked.get(key).anchor.date<row.date) {
      tracked.set(key,{anchor:row,charges:new Map()});
    }
  }
  for (const row of rows) {
    if (row.virtual || row.type!=='expense' || row.date>asOf || !row.description) continue;
    const group = tracked.get(monthlyKey(row));
    if (!group) continue;
    const index = monthIndex(row.date.slice(0,7));
    const {charges,anchor} = group;
    if (Math.abs(Number(anchor.date.slice(-2))-Number(row.date.slice(-2)))>5) continue;
    charges.set(index,charges.has(index)?null:row);
  }
  let annualCents = 0;
  const items = [];
  for (const {anchor,charges} of tracked.values()) {
    const interval = anchor.subscription==='annual'?12:1;
    const start = monthIndex(anchor.date.slice(0,7));
    let index = start, latest = anchor, previous = charges.get(start-interval);
    // Stop at a missing or ambiguous period instead of guessing across gaps.
    while (charges.get(index+interval)) {
      index += interval;
      previous = latest;
      latest = charges.get(index);
    }
    const change = previous ? (Math.round(latest.amount*100)-Math.round(previous.amount*100))/100 : null;
    const due = index+interval<120000 ? billingDate(index+interval,Number(anchor.date.slice(-2))) : null;
    annualCents += Math.round(latest.amount*100)*(12/interval);
    items.push({anchor,latest,change,previous,due,overdue:!!due && due<asOf});
  }
  items.sort((a,b)=>(a.due||'z').localeCompare(b.due||'z'));
  return {items,annual:annualCents/100,monthly:annualCents/1200};
}
