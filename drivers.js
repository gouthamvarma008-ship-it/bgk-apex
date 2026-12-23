// The Drivers page: attendance, advances and salary. Uses the helpers in app.js and the money rules in calc.js.
// drivers: { name, phone, vehicleId, start, end, rates: [{ from: 'yyyy-mm', type: 'month' | 'day', pay }] }
// attendance: id driver_yyyy-mm, { driverId, month, days: { 1: 'P' | 'A' | 'H' } }
// Money given to a driver is an expense with driverId, forMonth and kind 'advance' or 'salary', so profit counts it once.
let sheetMonth = today0().slice(0, 7);
function today0() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, 0) + '-' + String(d.getDate()).padStart(2, 0); }
const monthName = m => new Date(m + '-01T00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const moveMonth = (m, k) => Calc.emiDue({ first: m + '-01' }, 1 + k).slice(0, 7);
const marksOf = (id, m) => db.attendance.find(a => a.id === id + '_' + m)?.days || {};
const account = (d, m) => Calc.driver(d, m, x => marksOf(d.id, x), db.expenses.filter(e => e.driverId === d.id), today());
const MARK = { P: 'Present', A: 'Absent', H: 'Half day' };
const sheetDrivers = () => db.drivers.filter(d => d.start.slice(0, 7) <= sheetMonth && (!d.end || d.end.slice(0, 7) >= sheetMonth || Math.round(account(d, sheetMonth).due) !== 0)).sort((a, b) => a.name.localeCompare(b.name));
const dueText2 = v => v < 0 ? `<span class="neg">${rs(-v)} extra taken</span>` : rs(v);

function driversView() {
  const m = sheetMonth, list = sheetDrivers().map(d => ({ d, a: account(d, m) })), sum = f => list.reduce((t, x) => t + f(x), 0), size = Calc.monthDays(m), now = today();
  const paid = db.expenses.filter(e => e.driverId && e.forMonth === m).sort((a, b) => b.date.localeCompare(a.date));
  const head = `<div class="top"><h2>Drivers</h2><button class="main" data-do="driver">Add driver</button></div>`;
  if (!db.drivers.length) return head + '<p class="empty">No drivers yet. Tap Add driver to enter a name, lorry and salary.</p>';
  const cell = (d, k) => { const day = m + '-' + String(k).padStart(2, 0), v = marksOf(d.id, m)[k] || '', off = day > now || day < d.start || d.end && day > d.end; return `<button class="day ${v}" ${off ? 'disabled' : ''} data-do="mark" data-id="${esc(d.id + '|' + k)}" aria-label="${esc(d.name)}, ${dmy(day)}, ${MARK[v] || 'not marked'}">${wide.matches ? v || (off ? '' : '·') : `<small>${k}</small>${v || '&nbsp;'}`}</button>`; };
  const days = Array.from({ length: size }, (_, i) => i + 1), count = a => `${a.P} present, ${a.A} absent${a.H ? `, ${a.H} half` : ''}${a.blank ? `<small class="neg">${a.blank} not marked, not paid</small>` : ''}`;
  const rate = a => rs(a.rate.pay) + (a.rate.type === 'day' ? ' a day' : ` a month<small>${rs(a.perDay)} a day</small>`);
  const earned = a => `${rs(a.earned)}<small>${a.paidDays} days × ${rs(a.perDay)}</small>`, blanks = sum(x => x.a.blank);
  const acts = d => `<button data-do="money" data-id="${esc(d.id)}|advance">Give advance</button><button data-do="money" data-id="${esc(d.id)}|salary">Pay salary</button><button data-do="driver" data-id="${esc(d.id)}">Edit</button>`;
  const who = d => `<b>${esc(d.name)}</b>${d.vehicleId ? ' ' + plate(d.vehicleId) : ''}`;
  const canToday = m === now.slice(0, 7) && list.some(({ d }) => d.start <= now && (!d.end || d.end >= now) && !marksOf(d.id, m)[Number(now.slice(8))]);
  const money = paid.map(e => ({ e, name: db.drivers.find(d => d.id === e.driverId)?.name || '', kind: e.kind === 'advance' ? 'Advance' : 'Salary' }));
  return `${head}<div class="months"><button data-do="month" data-id="-1" aria-label="Month before">‹</button><b>${monthName(m)}</b><button data-do="month" data-id="1" aria-label="Next month" ${m >= now.slice(0, 7) ? 'disabled' : ''}>›</button></div>
<section class="big"><div><span>Left to pay drivers</span><b>${rs(sum(x => Math.max(0, x.a.due)))}</b></div><div class="nums">${num(m === now.slice(0, 7) ? 'Earned so far' : 'Salary earned', rs(sum(x => x.a.earned)))}${num('Advances given', rs(sum(x => x.a.advance)))}${num('Salary paid', rs(sum(x => x.a.salary)))}</div></section>
<section class="panel"><div class="top"><h3>Attendance sheet</h3><div class="row">${canToday ? '<button data-do="alltoday">Mark everyone present today</button>' : ''}${blanks ? '<button data-do="fillmonth">Mark empty days present</button>' : ''}</div></div>
<p class="mute">Tap a day to change it: <b class="key P">P</b> present, <b class="key A">A</b> absent, <b class="key H">H</b> half day.</p>
${!list.length ? '<p class="mute">No drivers were working in this month.</p>' : wide.matches ? `<table class="att"><thead><tr><th>Driver</th>${days.map(k => `<th>${k}</th>`).join('')}</tr></thead><tbody>${list.map(({ d }) => `<tr><td>${esc(d.name)}</td>${days.map(k => `<td>${cell(d, k)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    : list.map(({ d, a }) => `<div class="who">${who(d)}<div class="mute">${count(a)}</div><div class="cal">${days.map(k => cell(d, k)).join('')}</div></div>`).join('')}</section>
<section class="panel"><h3>Salary</h3>${wide.matches ? `<table class="grid sal"><thead><tr><th>Driver</th><th>Salary</th><th>Days</th><th class="r">Earned</th><th class="r">From earlier months</th><th class="r">Advances</th><th class="r">Salary paid</th><th class="r">Left to pay</th><th></th></tr></thead><tbody>${list.map(({ d, a }) => `<tr><td>${who(d)}<small>${phone(d.phone)}</small></td><td>${rate(a)}</td><td>${count(a)}</td><td class="r">${earned(a)}</td><td class="r">${a.before < 0 ? dueText2(a.before) : rs(a.before)}</td><td class="r">${rs(a.advance)}</td><td class="r">${rs(a.salary)}</td><td class="r"><b>${dueText2(a.due)}</b></td><td><div class="row end">${acts(d)}</div></td></tr>`).join('')}</tbody></table>`
    : list.map(({ d, a }) => `<article class="item"><div class="row">${who(d)}</div><div class="mute">${rate(a)} ${phone(d.phone)}</div><div class="nums">${num('Earned', earned(a))}${num('Advances', rs(a.advance))}${num('Salary paid', rs(a.salary))}${a.before ? num('From earlier', dueText2(a.before)) : ''}${num('Left to pay', dueText2(a.due))}</div><div class="row acts">${acts(d)}</div></article>`).join('')}</section>
<section class="panel"><h3>Advances and salary paid for ${monthName(m)}</h3>${!paid.length ? '<p class="mute">Nothing paid for this month yet.</p>' : wide.matches ? `<table class="grid"><thead><tr><th>Date</th><th>Driver</th><th>Type</th><th>Details</th><th class="r">Amount</th><th></th></tr></thead><tbody>${money.map(({ e, name, kind }) => `<tr><td>${dmy(e.date)}</td><td>${esc(name)}</td><td>${kind}</td><td>${esc(e.note)}</td><td class="r"><b>${rs(n(e.amount))}</b></td><td><div class="row end">${fileButtons('expenses', e)}<button data-do="money" data-id="${esc(e.id)}">Open</button></div></td></tr>`).join('')}</tbody></table>`
    : `<table>${money.map(({ e, name, kind }) => `<tr><td>${esc(name)}<small>${kind}, ${dmy(e.date)}${e.note ? ', ' + esc(e.note) : ''}</small></td><td class="r"><b>${rs(n(e.amount))}</b><br>${fileButtons('expenses', e)} <button data-do="money" data-id="${esc(e.id)}">Open</button></td></tr>`).join('')}</table>`}</section>
<p class="mute note">Salary comes from the attendance sheet: a present day is paid in full, a half day is paid half, and absent or empty days are not paid. A full month is counted as 30 days, so a month of 28 or 31 days pays the same salary. Driver commission in a trip is separate. Advances and salary come out of your profit on the date you pay them.</p><button data-do="drivercsv">Save this month for Excel</button>`;
}

const driverActions = {
  month(k) { const m = moveMonth(sheetMonth, Number(k)); if (m <= today().slice(0, 7)) sheetMonth = m; render(); },
  async mark(id) {
    const [did, k] = id.split('|'), key = did + '_' + sheetMonth, days = { ...marksOf(did, sheetMonth) }, next = { '': 'P', P: 'A', A: 'H', H: '' }[days[k] || ''];
    if (next) days[k] = next; else delete days[k];
    await saveMarks([{ id: key, driverId: did, month: sheetMonth, days }]); document.querySelector(`[data-do=mark][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  },
  async alltoday() {
    const now = today(), k = Number(now.slice(8)), m = now.slice(0, 7);
    await saveMarks(db.drivers.filter(d => d.start <= now && (!d.end || d.end >= now) && !marksOf(d.id, m)[k]).map(d => ({ id: d.id + '_' + m, driverId: d.id, month: m, days: { ...marksOf(d.id, m), [k]: 'P' } }))); toast('Everyone is marked present today');
  },
  async fillmonth() {
    const m = sheetMonth, now = today(), rows = []; let count = 0;
    for (const d of sheetDrivers()) { const days = { ...marksOf(d.id, m) }; let k = 0;
      for (let i = 1; i <= Calc.monthDays(m); i++) { const day = m + '-' + String(i).padStart(2, 0); if (!days[i] && day >= d.start && day <= now && !(d.end && day > d.end)) { days[i] = 'P'; k++; } }
      if (k) { rows.push({ id: d.id + '_' + m, driverId: d.id, month: m, days }); count += k; } }
    if (rows.length && await ask(`Mark ${count} empty days as present for ${rows.map(r => db.drivers.find(d => d.id === r.driverId).name).join(', ')}? Absent and half days stay as they are.`, 'Mark present')) { await saveMarks(rows); toast('Empty days are marked present'); }
  },
  driver(id) {
    const old = db.drivers.find(d => d.id === id), now = today(), last = old?.rates.at(-1), d = old || { id: newId(), start: now.slice(0, 8) + '01', vehicleId: '' };
    const f = form('driver', 'drivers', d, old, `<h2>${old ? 'Edit' : 'Add'} driver</h2><fieldset>${inp(d, 'name', 'Driver name', 'text', 'required')}${inp(d, 'phone', 'Phone', 'tel')}<label>Lorry<select id="f-vehicleId" name="vehicleId">${opt('', 'No fixed lorry', d.vehicleId)}${lorries().map(v => opt(v.id, v.number || v.name, d.vehicleId)).join('')}</select></label>
<label>Salary is paid<select id="f-type" name="type">${opt('month', 'Every month', last?.type)}${opt('day', 'For each day worked', last?.type)}</select></label>${inp({ pay: last?.pay ?? 18000 }, 'pay', 'Salary (₹)', 'number', 'required')}${inp(d, 'start', 'Count salary from', 'date', 'required')}${inp(d, 'end', 'Last working day (if left)', 'date')}</fieldset>${old ? '<p class="mute">A changed salary counts from this month. Earlier months stay the same.</p>' : '<p class="mute">₹18,000 every month is ₹600 for each day.</p>'}${foot(old)}`, 'driver', async o => {
      const { type, pay, ...rest } = o; if (!(pay > 0)) throw new Error('Enter the salary.'); if (rest.end && rest.end < rest.start) throw new Error('The last working day cannot be before the first day.');
      rest.name = rest.name.trim(); rest.rates = Calc.newRates(old?.rates || [], { type, pay }, rest.start.slice(0, 7), today().slice(0, 7));
      const v = db.vehicles.find(x => x.id === rest.vehicleId); if (v && !rest.end && (v.driver !== rest.name || v.driverPhone !== rest.phone)) await put('vehicles', { ...v, driver: rest.name, driverPhone: rest.phone });
      return rest;
    });
    return f;
  },
  money(id) {
    const old = db.expenses.find(e => e.id === id), [did, kind] = old ? [old.driverId, old.kind] : id.split('|'), d = db.drivers.find(x => x.id === did); if (!d) return;
    const adv = kind === 'advance', now = today(), a = account(d, sheetMonth), inMonth = sheetMonth === now.slice(0, 7) ? now : sheetMonth + '-' + String(Calc.monthDays(sheetMonth)).padStart(2, 0);
    const e = old || { id: newId(), driverId: did, kind, forMonth: sheetMonth, vehicleId: d.vehicleId || '', category: adv ? 'Driver advance' : 'Driver salary', shop: d.name, date: adv ? inMonth : now, amount: adv ? '' : Math.max(0, Math.round(a.due)) || '' };
    const f = form('money', 'expenses', e, old, `<h2>${adv ? 'Advance' : 'Salary for ' + monthName(e.forMonth)}</h2><div><b>${esc(d.name)}</b></div><fieldset>${inp(e, 'amount', adv ? 'Advance amount (₹)' : 'Salary paid (₹)', 'number', 'required')}${inp(e, 'date', adv ? 'Advance date' : 'Paid on', 'date', 'required')}<label class="wide">Details<input id="f-note" name="note" value="${esc(e.note)}" placeholder="Cash, PhonePe, reason"></label>${filesHtml('Add receipt photo or PDF')}</fieldset><p class="mute">${adv ? 'This is cut from the salary of the month in the advance date.' : old ? '' : `Earned ${rs(a.earned)} (${a.paidDays} days × ${rs(a.perDay)})${a.before ? ', earlier months ' + rs(a.before) : ''}, advances ${rs(a.advance)}, already paid ${rs(a.salary)}.`}</p>${foot(old)}`, adv ? 'advance' : 'salary payment', o => {
      if (!(o.amount > 0)) throw new Error('Enter the amount.'); if (adv) { o.forMonth = o.date.slice(0, 7); if (o.date < d.start) throw new Error('This date is before the driver\'s salary starts. Change "Count salary from" first.'); } return o;
    });
    if (!old) editing.id = id; editing.files = fileField(f, e.files); return f;
  },
  async drivercsv() {
    const m = sheetMonth, days = Array.from({ length: Calc.monthDays(m) }, (_, i) => i + 1), list = sheetDrivers();
    await saveCsv(`BGK-Drivers-${m}.csv`, [['ATTENDANCE', monthName(m)], ['Driver', 'Lorry', ...days, 'Present', 'Absent', 'Half day'], ...list.map(d => { const a = account(d, m), k = marksOf(d.id, m); return [d.name, d.vehicleId ? vname(d.vehicleId) : '', ...days.map(x => k[x] || ''), a.P, a.A, a.H]; }),
      [], ['SALARY'], ['Driver', 'Salary', 'Paid by', 'Paid days', 'Earned', 'From earlier months', 'Advances', 'Salary paid', 'Left to pay'], ...list.map(d => { const a = account(d, m); return [d.name, a.rate.pay, a.rate.type, a.paidDays, a.earned, a.before, a.advance, a.salary, a.due]; }),
      [], ['PAYMENTS'], ['Date', 'Driver', 'Type', 'Details', 'Amount'], ...db.expenses.filter(e => e.driverId && e.forMonth === m).map(e => [dmy(e.date), e.shop, e.category, e.note, e.amount])]);
  },
};
// Shows the marks at once, then saves them, so quick taps are never lost.
async function saveMarks(rows) {
  if (!store) throw new Error('Your records are not open yet. Wait a moment and try again.');
  const before = rows.map(r => db.attendance.find(x => x.id === r.id));
  for (const r of rows) { const i = db.attendance.findIndex(x => x.id === r.id); i < 0 ? db.attendance.push(r) : db.attendance[i] = r; } render();
  try { await Promise.all(rows.map(({ id, ...data }) => store.doc('attendance/' + id).set(data))); }
  catch (e) { rows.forEach((r, k) => { const i = db.attendance.indexOf(r); if (i >= 0) before[k] ? db.attendance[i] = before[k] : db.attendance.splice(i, 1); }); render(); throw e; } // never show a mark that was not saved
}
