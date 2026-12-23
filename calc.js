// Money rules, shared by the screens and the tests.
const n = v => Number(v) || 0;
const Calc = {
  DRIVER_PERCENT: 6, // driver commission, as a share of the load price
  driverCommission: freight => Math.round(n(freight) * Calc.DRIVER_PERCENT / 100),
  MILEAGE: 3, DIESEL_RATE: 103, // km for each litre, and rupees for each litre, until the user types others
  litres: (km, mileage) => n(km) > 0 && n(mileage) > 0 ? Math.round(n(km) / n(mileage) * 10) / 10 : 0,
  dieselCost: (litres, rate) => Math.round(n(litres) * n(rate)),
  tripCost: t => n(t.diesel) + n(t.tollAmount) + n(t.transportCommission) + n(t.driverCommission) + n(t.loadingCost) + n(t.unloadingCost) + n(t.otherCost),
  tripProfit: t => n(t.freight) - Calc.tripCost(t),
  // If the transport office cuts its commission from the payment, that part never reaches us.
  pending: t => n(t.freight) - n(t.advance) - n(t.received) - (t.commissionCut ? n(t.transportCommission) : 0),
  // EMI number k (1 is the first) falls on the same day each month, or the month's last day if it is shorter.
  emiDue(loan, k) {
    const [y, m, d] = loan.first.split('-').map(Number), t = m - 1 + k - 1, yy = y + Math.floor(t / 12), mm = t % 12;
    return yy + '-' + String(mm + 1).padStart(2, 0) + '-' + String(Math.min(d, new Date(yy, mm + 1, 0).getDate())).padStart(2, 0);
  },
  monthDays: m => new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate(),
  // A new salary starts this month (or the first working month), so earlier months keep the old one.
  newRates(rates, rate, first, now) {
    const last = rates.at(-1); if (last && last.type === rate.type && n(last.pay) === n(rate.pay)) return rates;
    const from = !rates.length ? first : now > first ? now : first; return [...rates.filter(r => r.from < from), { from, type: rate.type, pay: n(rate.pay) }];
  },
  // One driver's month up to today, from the attendance sheet. Days not marked are not paid.
  // Monthly pay is for 30 days whatever the month's length: one day is pay / 30, and each absent day takes one day off.
  driverMonth(d, m, marks, today) {
    const rate = d.rates.filter(r => r.from <= m).at(-1) || d.rates[0], size = Calc.monthDays(m), c = { P: 0, A: 0, H: 0, blank: 0 };
    for (let k = 1; k <= size; k++) { const day = m + '-' + String(k).padStart(2, 0); if (day < d.start || day > today || d.end && day > d.end) continue; c[marks[k] || 'blank']++; }
    const worked = c.P + c.H / 2, passed = c.P + c.A + c.H + c.blank, perDay = rate.type === 'day' ? n(rate.pay) : n(rate.pay) / 30;
    const base = passed === size ? 30 : Math.min(passed, 30); // a full month counts as 30 days
    const paidDays = rate.type === 'day' || !worked ? worked : Math.max(0, base - (passed - worked));
    return { ...c, rate, perDay, paidDays, earned: Math.round(paidDays * perDay) };
  },
  // The driver's account for month m, with anything unpaid or overpaid from earlier months.
  driver(d, m, marksOf, payments, today) {
    const now = Calc.driverMonth(d, m, marksOf(m), today), paid = (test) => payments.filter(test).reduce((a, e) => a + n(e.amount), 0);
    let before = -paid(e => e.forMonth < m);
    for (let x = d.start.slice(0, 7); x < m; x = Calc.emiDue({ first: x + '-01' }, 2).slice(0, 7)) before += Calc.driverMonth(d, x, marksOf(x), today).earned;
    const advance = paid(e => e.forMonth === m && e.kind === 'advance'), salary = paid(e => e.forMonth === m && e.kind === 'salary');
    return { ...now, before, advance, salary, due: before + now.earned - advance - salary };
  },
  // Where a loan stands. A paid EMI is an expense with this loan's id and its EMI number.
  loan(loan, expenses) {
    const paid = expenses.filter(e => e.loanId === loan.id).sort((a, b) => b.emiNo - a.emiNo), done = new Set(paid.map(e => e.emiNo)), months = n(loan.months);
    let next = 1; while (done.has(next)) next++;
    const left = Math.max(0, months - done.size);
    return { paid, count: done.size, months, left, toPay: left * n(loan.emi), paidAmount: paid.reduce((a, e) => a + n(e.amount), 0), next: next <= months ? next : null, due: next <= months ? Calc.emiDue(loan, next) : '', end: Calc.emiDue(loan, months) };
  },
  summary(trips, expenses) {
    const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
    const income = sum(trips, t => n(t.freight));
    const tripCost = sum(trips, Calc.tripCost);
    const emi = sum(expenses.filter(e => e.loanId), e => n(e.amount)); // loan EMIs marked as paid
    const salary = sum(expenses.filter(e => e.driverId), e => n(e.amount)); // driver advances and salary
    const maintenance = sum(expenses, e => n(e.amount)) - emi - salary;
    const parts = {
      'Fuel': sum(trips, t => n(t.diesel)),
      'Tolls': sum(trips, t => n(t.tollAmount)),
      'Transport office commission': sum(trips, t => n(t.transportCommission)),
      'Driver commission': sum(trips, t => n(t.driverCommission)),
      'Loading': sum(trips, t => n(t.loadingCost)),
      'Unloading': sum(trips, t => n(t.unloadingCost)),
      'Other trip costs': sum(trips, t => n(t.otherCost)),
    };
    for (const e of expenses) parts[e.category] = (parts[e.category] || 0) + n(e.amount);
    return { trips: trips.length, km: sum(trips, t => n(t.km)), income, tripCost, maintenance, emi, salary,
      totalCost: tripCost + maintenance + emi + salary, profit: income - tripCost - maintenance - emi - salary, parts };
  },
};
if (typeof module !== 'undefined') module.exports = Calc;
