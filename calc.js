// Money rules, shared by the screens and the tests.
const n = v => Number(v) || 0;
const Calc = {
  tripCost: t => n(t.diesel) + n(t.tollAmount) + n(t.transportCommission) + n(t.driverCommission) + n(t.otherCost),
  tripProfit: t => n(t.freight) - Calc.tripCost(t),
  // If the transport office cuts its commission from the payment, that part never reaches us.
  pending: t => n(t.freight) - n(t.advance) - n(t.received) - (t.commissionCut ? n(t.transportCommission) : 0),
  summary(trips, expenses) {
    const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
    const income = sum(trips, t => n(t.freight));
    const tripCost = sum(trips, Calc.tripCost);
    const maintenance = sum(expenses, e => n(e.amount));
    const parts = {
      'Fuel': sum(trips, t => n(t.diesel)),
      'Tolls': sum(trips, t => n(t.tollAmount)),
      'Transport commission': sum(trips, t => n(t.transportCommission)),
      'Driver commission': sum(trips, t => n(t.driverCommission)),
      'Other trip costs': sum(trips, t => n(t.otherCost)),
    };
    for (const e of expenses) parts[e.category] = (parts[e.category] || 0) + n(e.amount);
    return { trips: trips.length, km: sum(trips, t => n(t.km)), income, tripCost, maintenance,
      totalCost: tripCost + maintenance, profit: income - tripCost - maintenance, parts };
  },
};
if (typeof module !== 'undefined') module.exports = Calc;
