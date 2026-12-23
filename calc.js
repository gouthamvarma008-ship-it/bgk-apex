// Money rules, shared by the screens and the tests.
const n = v => Number(v) || 0;
const Calc = {
  tripCost: t => n(t.diesel) + n(t.tollAmount) + n(t.transportCommission) + n(t.driverCommission) + n(t.otherCost),
  tripProfit: t => n(t.freight) - Calc.tripCost(t),
  // If the transport office cuts its commission from the payment, that part never reaches us.
  pending: t => n(t.freight) - n(t.advance) - n(t.received) - (t.commissionCut ? n(t.transportCommission) : 0),
  // EMI number k (1 is the first) falls on the same day each month, or the month's last day if it is shorter.
  emiDue(loan, k) {
    const [y, m, d] = loan.first.split('-').map(Number), t = m - 1 + k - 1, yy = y + Math.floor(t / 12), mm = t % 12;
    return yy + '-' + String(mm + 1).padStart(2, 0) + '-' + String(Math.min(d, new Date(yy, mm + 1, 0).getDate())).padStart(2, 0);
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
    const maintenance = sum(expenses, e => n(e.amount)) - emi;
    const parts = {
      'Fuel': sum(trips, t => n(t.diesel)),
      'Tolls': sum(trips, t => n(t.tollAmount)),
      'Transport commission': sum(trips, t => n(t.transportCommission)),
      'Driver commission': sum(trips, t => n(t.driverCommission)),
      'Other trip costs': sum(trips, t => n(t.otherCost)),
    };
    for (const e of expenses) parts[e.category] = (parts[e.category] || 0) + n(e.amount);
    return { trips: trips.length, km: sum(trips, t => n(t.km)), income, tripCost, maintenance, emi,
      totalCost: tripCost + maintenance + emi, profit: income - tripCost - maintenance - emi, parts };
  },
};
if (typeof module !== 'undefined') module.exports = Calc;
