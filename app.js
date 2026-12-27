// Screens and saving. Records live in the page's private database: vehicles, trips, expenses, plazas, settings.
const CATS = ['Service', 'Mechanic', 'Spare parts', 'Engine oil', 'Tyres', 'National permit', 'Insurance', 'Road tax', 'Fitness certificate', 'Pollution certificate', 'Lorry loan EMI', 'Other'];
const DOCS = ['National permit', 'Insurance', 'Road tax', 'Fitness certificate', 'Pollution certificate'];
const PAPERS = ['National permit', 'Insurance', 'Road tax', 'RC copy', 'Fitness certificate', 'Pollution certificate'];
const COLS = ['vehicles', 'trips', 'expenses', 'plazas', 'settings', 'papers', 'loans', 'drivers', 'attendance', 'transports', 'company', 'gps', 'spots', 'paths'];
const db = Object.fromEntries(COLS.map(c => [c, []]));
let store = null, loaded = false, period = 'month', lorry = '', tripPeriod = 'all', tripLorry = '', towns = [], router = null, roads = null, editing = null;
const $ = (s, el = document) => el.querySelector(s), dlg = $('#dlg');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const rs = v => (v < 0 ? '-' : '') + '₹' + Math.abs(Math.round(v)).toLocaleString('en-IN');
const money = v => `<span class="${v < 0 ? 'neg' : ''}">${rs(v)}</span>`;
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, 0)}-${String(d.getDate()).padStart(2, 0)}`, today = () => iso(new Date());
const dmy = s => s ? s.split('-').reverse().join('/') : '';
const newId = () => crypto.randomUUID();
const vname = id => { const v = db.vehicles.find(x => x.id === id); return v ? v.number || v.name : 'All lorries'; };
const plate = id => id ? `<span class="plate">${esc(vname(id))}</span>` : 'All lorries';
const phone = p => p ? `<a href="tel:${esc(String(p).replace(/[^\d+]/g, ''))}">${esc(p)}</a>` : '';
const short = s => String(s || '').split(',')[0];
const defaultToll = () => n(db.settings.find(s => s.id === 'main')?.defaultToll ?? 500);

const problem = e => ({ quota_exceeded: 'Storage is full. Delete some old records.', revoked: 'Lost the connection to your records. Close and open the app again.', invalid_argument: 'This account cannot change these records.' }[e?.code] || (e?.code ? 'Not saved. Check the internet and try again.' : e?.message || 'Something went wrong. Try again.'));
const guard = f => async (...a) => { try { return await f(...a); } catch (e) { toast(problem(e)); } };
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.popover = 'manual'; try { t.hidePopover(); } catch {} try { t.showPopover(); } catch {} clearTimeout(toast.t); toast.t = setTimeout(() => { try { t.hidePopover(); } catch {} }, 4500); }
function ask(text, yes) { const d = $('#ask'); d.innerHTML = `<p>${esc(text)}</p><div class="row"><button data-x="0">Cancel</button><button class="main" data-x="1">${esc(yes)}</button></div>`; d.showModal(); return new Promise(r => { d.onclick = e => { const b = e.target.closest('[data-x]'); if (b) { d.close(); r(b.dataset.x === '1'); } }; d.oncancel = () => r(false); }); }
async function put(col, item) { if (!store) throw new Error('Your records are not open yet. Wait a moment and try again.'); const { id, ...data } = JSON.parse(JSON.stringify(item)); await store.doc(col + '/' + id).set(data); const i = db[col].findIndex(x => x.id === id), saved = { ...data, id }; i < 0 ? db[col].push(saved) : db[col][i] = saved; }
async function drop(col, id) { await store.doc(col + '/' + id).delete(); db[col] = db[col].filter(x => x.id !== id); }

function range(p = period) {
  const d = new Date(), y = d.getFullYear(), m = d.getMonth(), fy = m >= 3 ? y : y - 1;
  return { month: [iso(new Date(y, m, 1)), iso(new Date(y, m + 1, 0))], last: [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))], year: [fy + '-04-01', fy + 1 + '-03-31'], all: ['0000', '9999'] }[p];
}
// After saving, move the filters so the saved trip or expense is always in the list.
function reveal(kind, o) {
  const trip = kind === 'trip', inside = p => { const [a, z] = range(p); return o.date >= a && o.date <= z; };
  if (trip) { unfolded.add('r' + roundId(o)); if (!inside(tripPeriod)) tripPeriod = 'all'; if (tripLorry && o.vehicleId !== tripLorry) tripLorry = ''; return; }
  if (lorry && o.vehicleId !== lorry) lorry = '';
  if (!inside(period)) period = ['month', 'last', 'year', 'all'].find(inside) || 'all';
}
// The diesel price typed on the newest trip is used for the next one.
const lastRate = () => [...db.trips].filter(t => n(t.dieselRate) > 0).sort((a, b) => b.date.localeCompare(a.date))[0]?.dieselRate || Calc.DIESEL_RATE;
const pick = (list, p = period, l = lorry) => { const [a, b] = range(p); return list.filter(x => x.date >= a && x.date <= b && (!l || x.vehicleId === l)).sort((p, q) => q.date.localeCompare(p.date)); };
const opt = (v, l, on) => `<option value="${esc(v)}" ${v === on ? 'selected' : ''}>${esc(l)}</option>`;
const lorries = () => [...db.vehicles].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
const filters = (p = period, w = lorry) => `<div class="filters"><select id="period" aria-label="Period">${[['month', 'This month'], ['last', 'Last month'], ['year', 'This financial year'], ['all', 'All time']].map(([k, l]) => opt(k, l, p)).join('')}</select><select id="lorry" aria-label="Lorry">${opt('', 'All lorries', w)}${lorries().map(v => opt(v.id, v.number || v.name, w)).join('')}</select></div>`;
// Papers of one kind for a lorry, newest first. A date typed with a Maintenance payment also counts.
const papersOf = (vid, kind) => db.papers.filter(p => p.vehicleId === vid && p.kind === kind).sort((a, b) => (b.to || b.from || '').localeCompare(a.to || a.from || ''));
const expiry = (vid, cat) => [...db.expenses.filter(e => e.vehicleId === vid && e.category === cat).map(e => e.validUntil), ...papersOf(vid, cat).map(p => p.to)].filter(Boolean).sort().at(-1);
const status = d => { if (!d) return '<span class="mute">Date not entered</span>'; const k = daysTo(d); return k < 0 ? `<b class="neg">Expired ${-k} ${k === -1 ? 'day' : 'days'} ago</b>` : k === 0 ? '<b class="neg">Expires today</b>' : `<b class="${k <= 30 ? 'neg' : 'ok'}">${k} ${k === 1 ? 'day' : 'days'} left</b>`; };
// Papers kept with each trip. A file saved before these kinds existed is a fuel slip.
const TRIPDOCS = [['loading', 'Loading receipt'], ['unloading', 'Unloading receipt'], ['fuel', 'Fuel slip']];
const docOf = f => f.doc || 'fuel', tripDocs = (t, k) => (t.files || []).filter(f => docOf(f) === k);
const fileButtons = (col, x, doc) => (x?.files || []).map((f, i) => [f, i]).filter(([f]) => !doc || docOf(f) === doc).map(([f, i], no, all) => `<button class="file" data-do="look" data-id="${esc(col + '/' + x.id + '/' + i)}">View${all.length > 1 ? ' ' + (no + 1) : ''}</button>`).join('');
const daysTo = d => Math.round((Date.parse(d) - Date.parse(today())) / 864e5);
const dueText = d => { const k = daysTo(d); return k < 0 ? `<b class="neg">Expired ${dmy(d)}</b>` : k <= 30 ? `<b class="neg">${dmy(d)}, ${k} days left</b>` : dmy(d); };
const LENDER = 'Sundaram Finance';
const loans = () => lorries().flatMap(v => db.loans.filter(l => l.vehicleId === v.id)).map(l => ({ l, s: Calc.loan(l, db.expenses) }));
const emiWhen = (d, short) => { const k = daysTo(d); return k < 0 ? `<b class="neg">${-k} ${k === -1 ? 'day' : 'days'} late</b>` : k === 0 ? '<b class="neg">Pay today</b>' : `<b class="${k <= 10 ? 'neg' : 'ok'}">${short ? '' : dmy(d) + ', '}in ${k} ${k === 1 ? 'day' : 'days'}</b>`; };
const ic = k => `<svg class="ic" aria-hidden="true"><use href="#i-${k}"/></svg>`;
const blank = (k, title, text, act = '', label = '', id = '') => `<div class="empty blank"${id && ` id="${id}"`}>${ic(k)}<h3>${title}</h3><p>${text}</p>${act && `<button class="main" data-do="${act}">${label}</button>`}</div>`;
const pageTop = (title, sub, mid = '', btn = '') => `<section class="ttop${mid ? '' : ' ctop'}"><div class="htop"><div><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div>${mid}${btn}</div></section>`;
const num = (l, v) => `<div><span>${l}</span><b>${v}</b></div>`;

const wide = matchMedia('(min-width:1000px)'); // computer screens get tables and side-by-side panels
// One trip: the route, the details, the money, then the buttons.
const region = p => { const a = String(p || '').split(',').map(x => x.trim()).filter(Boolean); return a.slice(Math.max(1, a.length - 2)).join(', '); };
// A round is one lorry's loads, one after another. Each load is a trip of its own; they share the first load's id.
const roundId = t => t.round || t.id;
const loadsOf = id => db.trips.filter(t => roundId(t) === id).sort((a, b) => a.date.localeCompare(b.date) || (a.unloadDate || '9999').localeCompare(b.unloadDate || '9999') || n(a.added) - n(b.added));
const stops = loads => loads.flatMap(t => [short(t.from), short(t.to)]).filter((x, i, a) => x !== a[i - 1]);
// The empty run from one unload place to the next load place, from the same road map. Worked out after the page shows.
const emptyRuns = new Map(), runKey = (a, b) => [a.lat, a.lon, b.lat, b.lon].join();
const emptyRun = (a, b) => a.toGeo && b.fromGeo && gap(a.toGeo.lat, a.toGeo.lon, b.fromGeo.lat, b.fromGeo.lon) > 3000 ? runKey(a.toGeo, b.fromGeo) : '';
async function findRuns() {
  for (const el of document.querySelectorAll('[data-run]')) {
    const k = el.dataset.run; if (emptyRuns.has(k)) continue;
    try { const find = await router; await new Promise(r => setTimeout(r, 30)); const [a, b, c, d] = k.split(',').map(Number); emptyRuns.set(k, find({ lat: a, lon: b }, { lat: c, lon: d })?.km || 0); } catch { return; }
    if (view() === 'trips' && !dlg.open) return render();
  }
}
// The places of a round with the km between them. A drive to the next load place without a load is marked empty.
function chain(loads) {
  const place = x => `<span class="stop">${esc(x)}</span>`, leg = (km, empty) => `<span class="leg${empty ? ' bare' : ''}"><small>${[km > 0 && km.toLocaleString('en-IN') + ' km', empty && 'empty'].filter(Boolean).join(' ')}</small></span>`;
  return loads.map((t, i) => { const from = short(t.from), prev = i && loads[i - 1], moved = prev && short(prev.to) !== from; return (moved ? leg(emptyRuns.get(emptyRun(prev, t)) || 0, true) : '') + (!i || moved ? place(from) : '') + leg(n(t.km)) + place(short(t.to)); }).join('');
}
// The down arrow on a round or a load. What is open stays open while the app is in use.
const unfolded = new Set();
const arrow = (key, what) => `<button class="fold" data-do="unfold" data-id="${esc(key)}" aria-expanded="${unfolded.has(key)}" aria-label="Full details of ${esc(what)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>`;
function tripMore(t) {
  const p = Calc.pending(t), gain = Calc.tripProfit(t), row = (k, v, c = '') => `<div${c && ` class="${c}"`}><dt>${k}</dt><dd>${v}</dd></div>`, amt = (k, v) => n(v) ? row(k, rs(n(v))) : '';
  const fact = (k, v, sub = '') => v ? `<div><dt>${k}</dt><dd>${v}${sub && `<small>${sub}</small>`}</dd></div>` : '', rest = s => esc(String(s || '').split(',').slice(1).join(',').trim());
  const at = g => g?.pin ? `<a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${n(g.lat)},${n(g.lon)}">See on map</a>` : '', place = (s, g) => [rest(s), at(g)].filter(Boolean).join('<br>');
  const who = (k, name, tel) => fact(k, esc(name) || phone(tel), name ? phone(tel) : ''), tons = n(t.tons) ? n(t.tons) + ' tons' + (n(t.tonPrice) ? ' at ' + rs(n(t.tonPrice)) : '') : '';
  const facts = fact('Load location', esc(short(t.from)), place(t.from, t.fromGeo)) + fact('Unload location', esc(short(t.to)), place(t.to, t.toGeo)) + fact('Load date', dmy(t.date)) + fact('Unload date', dmy(t.unloadDate)) + fact('Distance', n(t.km) ? n(t.km).toLocaleString('en-IN') + ' km' : '')
    + fact('Material', esc(t.material) || tons, t.material ? tons : '') + fact('Driver', esc(t.driver)) + who('Transport', t.transportName, t.transportPhone) + who('Party', t.partyName, t.partyPhone) + who('Unload person', t.unloadName, t.unloadPhone);
  const costs = amt('Fuel' + (n(t.dieselLitres) ? ', ' + n(t.dieselLitres) + ' litres' : ''), t.diesel) + amt('Toll' + (n(t.tollCount) ? ', ' + n(t.tollCount) + (n(t.tollCount) === 1 ? ' plaza' : ' plazas') : '') + (tollNote(t) && ',' + tollNote(t)), t.tollAmount)
    + amt('Transport office commission', t.transportCommission) + amt('Driver commission', t.driverCommission) + amt('Loading', t.loadingCost) + amt('Unloading', t.unloadingCost) + amt('Other' + (t.otherNote ? ', ' + esc(t.otherNote) : ''), t.otherCost);
  return `<dl class="tfacts">${facts}</dl><div class="tmoney"><section><h4>Expenses</h4><dl>${costs}${row('Total expenses', rs(Calc.tripCost(t)), 'tot')}</dl>${t.fastag?.length ? `<details><summary>See each toll</summary>${tollList(t)}</details>` : ''}</section>`
    + `<section><h4>Payment</h4><dl>${amt('Load price', t.freight)}${amt('Advance taken', t.advance)}${amt('Balance received', t.received)}${t.commissionCut ? amt('Commission cut by the office', t.transportCommission) : ''}${row(p < 0 ? 'Extra received' : 'Balance to collect', p ? rs(Math.abs(p)) : 'Fully paid', 'tot' + (p > 0 ? ' due' : p ? '' : ' good'))}</dl></section>`
    + `<section><h4>Profit</h4><dl>${row('Load price', rs(n(t.freight)))}${row('Total expenses', '− ' + rs(Calc.tripCost(t)))}${row(gain < 0 ? 'Loss' : 'Profit', rs(Math.abs(gain)), 'tot gainrow ' + (gain < 0 ? 'bad' : 'good'))}</dl></section></div>`;
}
function roundCard(id) {
  const key = 'r' + id, open = unfolded.has(key);
  const loads = loadsOf(id), sum = f => loads.reduce((a, t) => a + f(t), 0), gain = sum(Calc.tripProfit), due = sum(t => Math.max(0, Calc.pending(t))), last = loads.at(-1), end = loads.map(t => t.unloadDate || t.date).sort().at(-1);
  const km = sum(t => n(t.km)), runs = loads.slice(1).map((t, i) => emptyRun(loads[i], t)), empty = runs.reduce((a, k) => a + (emptyRuns.get(k) || 0), 0), litres = Calc.litres(empty, last.mileage || Calc.MILEAGE);
  const cell = (k, v, c = '') => `<p class="${c}"><span>${k}</span><b>${v}</b></p>`;
  return `<article class="round"><div class="rhead"><div><p class="when">${plate(last.vehicleId)}<span>${dmy(loads[0].date)}${end > loads[0].date ? ' to ' + dmy(end) : ''}</span><span>${loads.length} loads</span></p>
<h3 class="chain">${chain(loads)}</h3></div>${arrow(key, stops(loads).join(', '))}<button class="del deltrip" data-do="deltrip" data-id="${esc(id)}">Delete trip</button>
<div class="cash">${cell('Load price', rs(sum(t => n(t.freight))))}${cell('Expenses', rs(sum(Calc.tripCost)))}${due > 0 ? cell('Balance', rs(due), 'owed') : cell('Balance', 'Paid', 'won')}${cell(gain < 0 ? 'Round loss' : 'Round profit', rs(Math.abs(gain)), gain < 0 ? 'loss' : 'won')}</div></div>
<div class="rbody" ${open ? '' : 'hidden'}><ol>${loads.map((t, i) => (i && runs[i - 1] ? `<li class="run" data-run="${esc(runs[i - 1])}">Empty from ${esc(short(loads[i - 1].to))} to ${esc(short(t.from))}${emptyRuns.get(runs[i - 1]) ? ', ' + emptyRuns.get(runs[i - 1]) + ' km' : ''}</li>` : '') + '<li>' + tripCard(t, i + 1) + '</li>').join('')}</ol>
<div class="rfoot"><p>${km.toLocaleString('en-IN')} km with load${empty ? `, ${empty.toLocaleString('en-IN')} km empty. Diesel for the empty km, about ${rs(Calc.dieselCost(litres, last.dieselRate || lastRate()))}, is not in the expenses.` : ''}</p><button class="main" data-do="nextload" data-id="${esc(last.id)}">Add next load</button></div></div></article>`;
}
function tripCard(t, no) {
  const p = Calc.pending(t), id = esc(t.id), gain = Calc.tripProfit(t), money = (k, v, c = '') => `<p class="${c}"><span>${k}</span><b>${rs(v)}</b></p>`;
  const facts = [n(t.km) > 0 && n(t.km).toLocaleString('en-IN') + ' km', t.tollCount !== '' && t.tollCount != null && t.tollCount + (Number(t.tollCount) === 1 ? ' toll, ' : ' tolls, ') + rs(n(t.tollAmount)) + tollNote(t), [n(t.tons) > 0 && t.tons + ' tons', esc(t.material)].filter(Boolean).join(' ') + (n(t.tonPrice) > 0 ? ' at ' + rs(n(t.tonPrice)) : ''), esc(t.driver)].filter(Boolean), done = t.unloadDate && t.unloadDate <= today();
  const people = [['Transport', t.transportName, t.transportPhone], ['Party', t.partyName, t.partyPhone], ['Unload', t.unloadName, t.unloadPhone]].filter(x => x[1] || x[2]);
  return `<${no ? 'div' : 'article'} class="trip"><div class="tinfo"><p class="when">${no ? `<b class="lno">Load ${no}</b>` : plate(t.vehicleId)}<span>${dmy(t.date)}${t.unloadDate ? ' to ' + dmy(t.unloadDate) : ''}</span>${no ? `<span class="${done ? 'ok' : 'wait'}">${done ? 'Unloaded' : 'Not unloaded yet'}</span>` : ''}</p><div class="tname"><h3>${esc(short(t.from))} to ${esc(short(t.to))}</h3>${arrow('t' + t.id, short(t.from) + ' to ' + short(t.to))}</div><p class="facts">${facts.map(x => `<span>${x}</span>`).join('')}</p></div>
<div class="cash">${money('Load price', n(t.freight))}${p > 0 ? money('Balance', p, 'owed') : p < 0 ? money('Extra received', -p) : '<p class="won"><span>Balance</span><b>Paid</b></p>'}${gain < 0 ? money('Loss', -gain, 'loss') : money('Profit', gain, 'won')}</div>
<div class="tpeople">${people.map(([k, name, tel]) => `<p><span>${k}</span> ${esc(name)} ${phone(tel)}</p>`).join('')}</div>
<div class="tacts">${p > 0 ? `<button class="main" data-do="paid" data-id="${id}">Balance received</button>` : ''}<button data-do="slip" data-id="${id}">${t.files?.length ? `Receipts (${t.files.length})` : 'Add receipts'}</button><button data-do="trip" data-id="${id}">Open</button>${no ? (done ? '' : `<button class="full" data-do="unloaded" data-id="${id}">Unloaded today</button>`) : `<button class="full" data-do="nextload" data-id="${id}">Add next load</button><button class="full del" data-do="deltrip" data-id="${id}">Delete trip</button>`}</div><div class="tmore" ${unfolded.has('t' + t.id) ? '' : 'hidden'}>${tripMore(t)}</div></${no ? 'div' : 'article'}>`;
}

// Lorry papers, shown on the Lorries page.
function papersPart() {
    const vs = lorries();
    const period = (from, to) => from && to ? `${dmy(from)} to ${dmy(to)}` : to ? 'Valid until ' + dmy(to) : from ? 'From ' + dmy(from) : '';
    const row = (v, k, name) => { const [p, ...past] = papersOf(v.id, k), to = expiry(v.id, k); return `<div class="paper"><div>${name}<small>${period(p?.to === to || !to ? p?.from : '', to)}</small>${to || k !== 'RC copy' ? status(to) : p ? '' : '<span class="mute">Not added</span>'}</div><div class="row">${fileButtons('papers', p)}<button data-do="paper" data-id="${esc(p ? p.id : v.id + '|' + k)}">${p ? 'Edit' : 'Add'}</button></div>${past.length ? `<details><summary>Older papers (${past.length})</summary>${past.map(o => `<div class="row"><span>${period(o.from, o.to) || 'No dates'}</span>${fileButtons('papers', o)}<button data-do="paper" data-id="${esc(o.id)}">Edit</button></div>`).join('')}</details>` : ''}</div>`; };
    if (wide.matches) {
      const cell = (v, k) => { const [p, ...past] = papersOf(v.id, k), to = expiry(v.id, k); return `<td>${to ? `${status(to)}<small>${p?.to === to && p.from ? dmy(p.from) + ' to<br>' : 'Until '}${dmy(to)}</small>` : p ? '<b class="ok">Added</b>' : '<span class="mute">Not added</span>'}<div class="row">${fileButtons('papers', p)}<button data-do="paper" data-id="${esc(p ? p.id : v.id + '|' + k)}" aria-label="${p ? 'Edit' : 'Add'} ${k}, ${esc(vname(v.id))}">${p ? 'Edit' : 'Add'}</button></div>${past.length ? `<details><summary>Older (${past.length})</summary>${past.map(o => `<small>${period(o.from, o.to) || 'No dates'}</small><div class="row">${fileButtons('papers', o)}<button data-do="paper" data-id="${esc(o.id)}">Edit</button></div>`).join('')}</details>` : ''}</td>`; };
      return `<section class="panel"><h3>Papers</h3><table class="grid papers"><thead><tr><th>Lorry</th>${PAPERS.map(k => `<th>${k}</th>`).join('')}</tr></thead><tbody>${vs.map(v => `<tr><td>${plate(v.id)}</td>${PAPERS.map(k => cell(v, k)).join('')}</tr>`).join('')}</tbody></table></section>`;
    }
    return `<h2 class="sub">Papers</h2><section><h3>National permit dates</h3>${vs.map(v => row(v, 'National permit', plate(v.id))).join('')}</section>
${vs.map(v => `<section><h3>${plate(v.id)} other papers</h3>${PAPERS.slice(1).map(k => row(v, k, k)).join('')}</section>`).join('')}`;
}

const views = {
  trips() {
    // A round always shows with all its loads, even when only some are in the chosen period.
    const ids = [...new Set(pick(db.trips, tripPeriod, tripLorry).map(roundId))], list = ids.flatMap(loadsOf);
    const sum = f => list.reduce((a, t) => a + f(t), 0), km = sum(t => n(t.km)), gain = sum(Calc.tripProfit);
    return `<section class="ttop"><div class="htop"><div><h2>Trips</h2><p>${ids.length} ${ids.length === 1 ? 'trip' : 'trips'}${list.length > ids.length ? ` with ${list.length} loads` : ''}, ${km.toLocaleString('en-IN')} km</p></div>${filters(tripPeriod, tripLorry)}<div class="two"><button data-do="bbtolls">BlackBuck tolls</button><button class="main" data-do="trip">Add trip</button></div></div>${ids.length > 1 ? `<div class="sums" role="group" aria-label="Total of these ${ids.length} trips">${num('Load price', rs(sum(t => n(t.freight))))}${num('Expenses', rs(sum(Calc.tripCost)))}${num('Balance to collect', rs(sum(Calc.pending)))}${num(gain < 0 ? 'Loss' : 'Profit', rs(gain))}</div>` : ''}</section><div class="trips">${ids.map(k => { const l = loadsOf(k); return l.length > 1 ? roundCard(k) : tripCard(l[0]); }).join('') || blank('trips', db.trips.length ? 'No trips here' : 'No trips yet', db.trips.length ? 'Choose another period or lorry above to see your trips.' : 'Enter a load and an unload location. The distance, tolls, diesel and profit are worked out for you.', db.trips.length ? '' : 'trip', 'Add your first trip')}</div>`;
  },
  profit() {
    const trips = pick(db.trips), exp = pick(db.expenses), s = Calc.summary(trips, exp);
    const due = db.trips.filter(t => Calc.pending(t) > 0 && (!lorry || t.vehicleId === lorry)).sort((a, b) => a.date.localeCompare(b.date));
    const parts = Object.entries(s.parts).filter(p => p[1] > 0).sort((a, b) => b[1] - a[1]), max = parts[0]?.[1];
    const renew = lorries().filter(v => !lorry || v.id === lorry).flatMap(v => DOCS.map(c => ({ v, c, d: expiry(v.id, c) }))).filter(x => x.d && daysTo(x.d) <= 30).sort((a, b) => a.d.localeCompare(b.d));
    const emis = loans().filter(({ l, s }) => (!lorry || l.vehicleId === lorry) && s.due && daysTo(s.due) <= 10);
    const rows = [...lorries().filter(v => !lorry || v.id === lorry).map(v => v.id), ...(exp.some(e => !e.vehicleId) ? [''] : [])].map(id => ({ id, s: Calc.summary(trips.filter(t => t.vehicleId === id), exp.filter(e => (e.vehicleId || '') === id)) }));
    return `${pageTop('Profit', `${trips.length} ${trips.length === 1 ? 'trip' : 'trips'} in this period`, filters(), '<button class="only" data-do="csv">Save for Excel</button>')}<section class="big"><div><span>${s.profit < 0 ? 'Net loss' : 'Net profit'}</span><b>${money(s.profit)}</b></div><div class="nums">${num('Load income', rs(s.income))}${num('Trip costs', rs(s.tripCost))}${num('Maintenance', rs(s.maintenance))}${num('Loan EMI', rs(s.emi))}${num('Driver salary', rs(s.salary))}</div></section>
<div class="cols"><div>${emis.length ? `<section class="panel"><h3>EMI to pay</h3><table>${emis.map(({ l, s }) => `<tr><td>${plate(l.vehicleId)}<small>${esc(l.lender)}, ${rs(n(l.emi))}</small></td><td class="r">${emiWhen(s.due)}</td></tr>`).join('')}</table></section>` : ''}${renew.length ? `<section class="panel"><h3>Renew soon</h3><table>${renew.map(x => `<tr><td>${plate(x.v.id)}<small>${x.c}</small></td><td class="r">${dueText(x.d)}</td></tr>`).join('')}</table></section>` : ''}${licencePanel()}${companyPanel()}
<section class="panel"><h3>Balance to collect: ${rs(due.reduce((a, t) => a + Calc.pending(t), 0))}</h3>${due.length ? `<table>${due.map(t => `<tr><td>${esc(t.partyName || t.transportName || short(t.from) + ' to ' + short(t.to))} ${phone(t.partyPhone || t.transportPhone)}<small>${esc(short(t.from))} to ${esc(short(t.to))}, ${dmy(t.date)}</small></td><td class="r">${rs(Calc.pending(t))}</td></tr>`).join('')}</table>` : '<p class="mute">Nothing pending.</p>'}</section></div>
<section class="panel first"><h3>Lorry by lorry</h3><table><tr><th>Lorry</th><th class="r">Income</th><th class="r">Expenses</th><th class="r">Profit</th></tr>${rows.map(({ id, s }) => `<tr><td>${id ? plate(id) : 'Shared by all'}<small>${id ? s.trips + (s.trips === 1 ? ' trip, ' : ' trips, ') + s.km.toLocaleString('en-IN') + ' km' : ''}</small></td><td class="r">${rs(s.income)}</td><td class="r">${rs(s.totalCost)}</td><td class="r">${money(s.profit)}</td></tr>`).join('')}<tfoot><tr><td>Total</td><td class="r">${rs(s.income)}</td><td class="r">${rs(s.totalCost)}</td><td class="r">${money(s.profit)}</td></tr></tfoot></table></section>
<section class="panel"><h3>Where the money went</h3>${parts.map(([k, v]) => `<div class="hb"><div><span>${esc(k)}</span><span class="r">${rs(v)}</span></div><i style="width:${v / max * 100}%"></i></div>`).join('') || '<p class="mute">No expenses in this period.</p>'}</section></div><button class="phone" data-do="csv">Save for Excel</button>`;
  },
  maintenance() {
    const list = pick(db.expenses).filter(e => !e.loanId && !e.driverId);
    return `${pageTop('Maintenance', list.length ? `${list.length} ${list.length === 1 ? 'expense' : 'expenses'}, ${rs(list.reduce((a, e) => a + n(e.amount), 0))}` : 'Service, repairs, permits and insurance', filters(), '<button class="main" data-do="expense">Add expense</button>')}${list.length && wide.matches ? `<section class="panel"><table class="grid"><thead><tr><th>Date</th><th>Type</th><th>Lorry</th><th>Shop or mechanic</th><th>Details</th><th>Valid until</th><th class="r">Amount</th><th></th></tr></thead><tbody>${list.map(e => `<tr><td>${dmy(e.date)}</td><td>${esc(e.category)}</td><td>${plate(e.vehicleId)}</td><td>${esc(e.shop)} ${phone(e.shopPhone)}</td><td>${esc(e.note)}</td><td>${e.validUntil ? dmy(e.validUntil) : ''}</td><td class="r"><b>${rs(n(e.amount))}</b></td><td><div class="row end">${fileButtons('expenses', e)}<button data-do="expense" data-id="${esc(e.id)}">Open</button></div></td></tr>`).join('')}</tbody><tfoot><tr><td colspan="6">Total</td><td class="r">${rs(list.reduce((a, e) => a + n(e.amount), 0))}</td><td></td></tr></tfoot></table></section>` : list.length ? `<table>${list.map(e => `<tr><td>${esc(e.category)} ${plate(e.vehicleId)}<small>${[dmy(e.date), esc(e.shop), esc(e.note), e.validUntil && 'Valid until ' + dmy(e.validUntil)].filter(Boolean).join(', ')} ${phone(e.shopPhone)}</small></td><td class="r"><b>${rs(n(e.amount))}</b><br>${fileButtons('expenses', e)} <button data-do="expense" data-id="${esc(e.id)}">Open</button></td></tr>`).join('')}<tfoot><tr><td>Total</td><td class="r">${rs(list.reduce((a, e) => a + n(e.amount), 0))}</td></tr></tfoot></table>` : blank('maintenance', 'No expenses in this period', 'Add service, mechanic, spare parts, engine oil, permit, insurance or road tax.', 'expense', 'Add expense')}`;
  },
  drivers: () => driversView(),
  transports: () => transportsView(),
  company: () => companyView(),
  receipts: () => receiptsView(),
  live: () => liveView(),
  finance() {
    const all = loans(), open = all.filter(x => x.s.next), sum = f => all.reduce((a, x) => a + f(x), 0), due = open.map(x => x.s.due).sort()[0], same = open.filter(x => x.s.due === due), total = same.reduce((a, x) => a + n(x.l.emi), 0);
    const history = (l, s) => s.paid.length ? `<details><summary>EMIs paid (${s.paid.length})</summary>${s.paid.map(e => `<div class="row"><span>EMI ${e.emiNo}, paid ${dmy(e.date)}, ${rs(n(e.amount))}</span>${fileButtons('expenses', e)}<button data-do="emi" data-id="${esc(e.id)}">Open</button></div>`).join('')}</details>` : '';
    const acts = (l, s) => `${s.next ? `<button data-do="emi" data-id="${esc(l.id + '|' + s.next)}">EMI paid</button>` : ''}<button data-do="loan" data-id="${esc(l.id)}">Edit</button>`;
    const next = s => s.next ? `${dmy(s.due)}<small>${emiWhen(s.due, true)}</small>` : '<b class="ok">Loan finished</b>';
    return `${pageTop('Sundaram Finance', all.length ? `${all.length} ${all.length === 1 ? 'loan' : 'loans'}` : 'Lorry loans and monthly EMI', '', `<button class="${all.length ? '' : 'main'}" data-do="loan">Add loan</button>`)}${!all.length ? blank('finance', 'No loans yet', 'Enter a lorry, its EMI and the first EMI date.', 'loan', 'Add loan') : `<section class="big"><div><span>${due ? 'Next EMI on ' + dmy(due) : 'All loans finished'}</span><b>${rs(total)}</b>${same.length && daysTo(due) <= 10 ? `<button data-do="emiall" data-id="${due}">Mark ${same.length === 1 ? 'it' : `all ${same.length}`} as paid</button>` : ''}</div><div class="nums">${num('EMI every month', rs(open.reduce((a, x) => a + n(x.l.emi), 0)))}${num('Paid so far', rs(sum(x => x.s.paidAmount)))}${num('Left to pay', rs(sum(x => x.s.toPay)))}</div></section>
${wide.matches ? `<section class="panel"><table class="grid emis"><thead><tr><th>Lorry</th><th class="r">EMI</th><th>Next EMI</th><th>EMIs paid</th><th class="r">Left to pay</th><th>Last EMI</th><th></th></tr></thead><tbody>${all.map(({ l, s }) => `<tr><td>${plate(l.vehicleId)}${l.number ? `<small>Loan ${esc(l.number)}</small>` : ''}${l.lender !== LENDER ? `<small>${esc(l.lender)}</small>` : ''}</td><td class="r"><b>${rs(n(l.emi))}</b></td><td>${next(s)}</td><td>${s.count} of ${s.months}<div class="bar"><i style="width:${s.count / s.months * 100}%"></i></div>${history(l, s)}</td><td class="r">${rs(s.toPay)}</td><td>${dmy(s.end)}</td><td><div class="row end">${acts(l, s)}</div></td></tr>`).join('')}</tbody></table></section>`
: all.map(({ l, s }) => `<article class="item loan"><div class="row">${plate(l.vehicleId)}<b>${rs(n(l.emi))} a month</b></div>${l.number || l.lender !== LENDER ? `<div class="mute">${esc([l.lender !== LENDER && l.lender, l.number && 'Loan ' + l.number].filter(Boolean).join(', '))}</div>` : ''}<div class="nums"><div><span>Next EMI</span>${next(s)}</div>${num('EMIs paid', s.count + ' of ' + s.months)}${num('Left to pay', rs(s.toPay))}</div><div class="bar"><i style="width:${s.count / s.months * 100}%"></i></div><div class="mute">Last EMI ${dmy(s.end)}</div><div class="row acts">${acts(l, s)}</div>${history(l, s)}</article>`).join('')}<p class="mute note">An EMI is taken out of your profit when you mark it as paid. From 10 days before the date, one button here marks all the lorries together.</p>`}`;
  },
  lorries() {
    return `${pageTop('Lorries', `${lorries().length} ${lorries().length === 1 ? 'lorry' : 'lorries'}, with photos and papers`, '', '<button class="main" data-do="vehicle">Add lorry</button>')}<div class="cols side"><div>${wide.matches ? `<section class="panel"><table class="grid"><thead><tr><th>Lorry number</th><th>Photos</th><th>Driver</th><th>Driver phone</th><th>Tyres</th><th></th></tr></thead><tbody>${lorries().map(v => `<tr><td>${plate(v.id)}</td><td>${lorryPhotos(v)}</td><td>${esc(v.driver) || '<span class="mute">Not entered</span>'}</td><td>${phone(v.driverPhone) || '<span class="mute">Not entered</span>'}</td><td>${esc(v.tyres)}</td><td><div class="row end"><button data-do="vehicle" data-id="${esc(v.id)}">Edit</button></div></td></tr>`).join('')}</tbody></table></section>` : lorries().map(v => `<article class="item"><div class="row">${plate(v.id)}<button data-do="vehicle" data-id="${esc(v.id)}">Edit</button></div><div>${esc(v.tyres)} tyres. Driver: ${esc(v.driver) || '<span class="mute">not entered</span>'} ${phone(v.driverPhone)}</div>${lorryPhotos(v)}</article>`).join('')}</div>
${wide.matches ? '' : papersPart()}<section class="panel"><h3>Toll rates</h3><form id="tollform" style="padding:0"><label>Estimated toll per plaza (₹)<input id="deftoll" type="number" inputmode="numeric" min="0" required value="${defaultToll()}"></label><button style="margin-top:10px">Save rate</button></form>${db.plazas.length ? `<table>${db.plazas.map(p => `<tr><td>${esc(p.name)}<small>${rs(n(p.rate))}</small></td><td class="r"><button class="del" data-do="delplaza" data-id="${esc(p.id)}">Remove</button></td></tr>`).join('')}</table>` : ''}</section></div>${wide.matches ? papersPart() : ''}`;
  },
};
wide.addEventListener('change', () => render());
const view = () => location.hash === '#papers' ? 'lorries' :  views[location.hash.slice(1)] ? location.hash.slice(1) : 'trips';
// Small lorry pictures: the first three, then the rest inside the lorry's form.
function lorryPhotos(v) {
  const all = v.files || [], id = esc(v.id); if (!all.length) return `<button class="addpic" data-do="vehicle" data-id="${id}|photo">Add photo</button>`;
  return `<div class="pics">${all.slice(0, 3).map((x, i) => `<button class="pic" data-do="look" data-id="vehicles/${id}/${i}" aria-label="View photo ${i + 1} of ${esc(vname(v.id))}"><img data-pic="${esc(x.id)}" alt=""></button>`).join('')}${all.length > 3 ? `<button class="addpic" data-do="vehicle" data-id="${id}|photo">+${all.length - 3} more</button>` : ''}</div>`;
}
function showPics() {
  document.querySelectorAll('#main img[data-pic]').forEach(async im => { try { im.src = window.fileUrl ? await window.fileUrl(im.dataset.pic) : '/_blob/' + encodeURIComponent(im.dataset.pic); } catch { im.parentElement.textContent = 'View'; } });
}
function render() { if (!loaded) return; if (view() === 'live' && $('#gpsnow')) { drawLive(); return showNav(); } /* keep the maps as they are when a record changes */ $('#main').innerHTML = views[view()](); showPics(); if (view() === 'trips') findRuns(); if (view() === 'transports') findNow(); else tQuery = ''; showNav(); }
const menu = $('#nav'), more = $('#more');
function showNav(open = false) { if (!more) return; // on a phone the bottom menu has four pages, and More opens the others
  document.querySelectorAll('#nav a').forEach(a => { const on = a.hash === '#' + view(); a.classList.toggle('on', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
  menu.classList.toggle('open', open); more.setAttribute('aria-expanded', open); more.classList.toggle('on', open || !!$('#nav a.x.on'));
}
if (more) more.onclick = () => showNav(!menu.classList.contains('open'));
addEventListener('click', e => { if (menu.classList.contains('open') && !e.target.closest('#more')) showNav(); });
addEventListener('keydown', e => { if (e.key === 'Escape' && menu.classList.contains('open')) { showNav(); more.focus(); } });

const inp = (o, name, label, type = 'text', extra = '') => `<label>${label}<input id="f-${name}" name="${name}" type="${type}" ${type === 'number' ? 'min="0" step="any" inputmode="decimal"' : ''} value="${esc(o[name])}" ${extra}></label>`;
const lorrySel = (id, all) => `<label>Lorry<select id="f-vehicleId" name="vehicleId" ${all ? '' : 'required'}>${all ? opt('', 'All lorries', id || '') : ''}${lorries().map(v => opt(v.id, v.number || v.name, id)).join('')}</select></label>`;
const foot = (old, top = '') => `<div class="foot">${top}<div class="row">${old ? '<button type="button" class="del" data-act="delete" style="margin-right:auto">Delete record</button>' : ''}<button type="button" data-act="cancel">Cancel</button><button class="main">Save</button></div></div>`;
function form(kind, col, item, old, html, what, before = o => o) {
  dlg.innerHTML = `<form>${html}</form>`; const f = $('form', dlg);
  const shut = done => { if (done !== true) editing?.files?.undo(); editing = null; dlg.close(); dlg.innerHTML = ''; render(); };
  f.onsubmit = guard(async ev => {
    ev.preventDefault(); const fc = editing?.files; if (fc?.busy) throw new Error('Wait until the file has finished uploading.');
    const o = { ...item, ...Object.fromEntries(new FormData(f)) }; if (fc) o.files = fc.list;
    f.querySelectorAll('input[type=number]').forEach(i => { if (i.name) o[i.name] = i.value === '' ? '' : Number(i.value); });
    const b = $('button.main', f); b.disabled = true; b.textContent = 'Saving';
    try { await put(col, await before(o)); } finally { b.disabled = false; b.textContent = 'Save'; }
    fc?.done(); if (kind === 'trip' || kind === 'expense') reveal(kind, o); shut(true); toast('Saved');
  });
  const leave = guard(async () => { if (!editing?.files?.unsaved?.() || await ask('Your new photo or PDF is not saved. Close without saving it?', 'Close without saving')) shut(); });
  $('[data-act=cancel]', f).onclick = leave; dlg.oncancel = e => { e.preventDefault(); leave(); };
  const d = $('[data-act=delete]', f);
  if (d) d.onclick = guard(async () => {
    if (col === 'vehicles' && [...db.trips, ...db.expenses, ...db.papers, ...db.loans, ...db.drivers].some(x => x.vehicleId === item.id)) throw new Error('This lorry has trips, expenses, papers, a loan or a driver, so it cannot be deleted.');
    if (col === 'drivers') { const fc = editing?.files; if (await actions.deldriver(item.id)) { fc?.all(); shut(true); } return; }
    if (col === 'loans' && db.expenses.some(e => e.loanId === item.id)) throw new Error('This loan has paid EMIs, so it cannot be deleted. Delete those EMIs first.');
    if (await ask(`Delete this ${what}? This cannot be undone.`, 'Delete')) { const fc = editing?.files; await drop(col, item.id); fc?.all(); shut(true); toast('Deleted'); }
  });
  editing = { kind, col, id: old ? item.id : null, f, extra: () => ({}) };
  if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; return f;
}

// Photos and PDFs. They upload when chosen; the record keeps only their ids.
async function smaller(file) { // phone photos are large: keep them readable but light
  if (!file.type.startsWith('image/')) return file;
  const url = URL.createObjectURL(file);
  try {
    const im = new Image(); im.src = url; await im.decode(); const k = Math.min(1, 2200 / Math.max(im.naturalWidth, im.naturalHeight));
    if (k === 1 && file.size < 1.5e6 && /jpeg|png|webp/.test(file.type)) return file;
    const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
    return await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('This photo could not be read.')), 'image/jpeg', .86));
  } catch { throw new Error('This photo could not be read. Try a JPG photo or a PDF.'); } finally { URL.revokeObjectURL(url); }
}
const fileProblem = e => ({ too_large: 'This file is too big. The limit is 10 MB.', unsupported_type: 'Only photos and PDF files can be added.', quota_or_state: 'File storage is full. Delete some old files.' }[e?.code] || (e?.code ? 'The file did not upload. Check the internet and try again.' : e.message));
function fileField(f, start) {
  const boxes = [...f.querySelectorAll('.files')], kept = (start || []).slice(), added = []; const c = { list: kept.slice(), busy: 0 }, loading = {};
  const wipe = async ids => { const a = await window.claude?.use('assets'); for (const id of ids) try { await a?.delete(id); } catch {} };
  c.undo = () => { c.closed = true; wipe(added); }; c.done = () => wipe([...kept.map(x => x.id), ...added].filter(id => !c.list.some(x => x.id === id))); c.all = () => wipe([...new Set([...kept, ...c.list].map(x => x.id).concat(added))]);
  const isIn = (x, doc) => !doc || docOf(x) === doc;
  const show = () => { for (const box of boxes) { const doc = box.dataset.doc || '', mine = c.list.map((x, i) => [x, i]).filter(([x]) => isIn(x, doc)); $('.flist', box).innerHTML = mine.map(([x, i]) => `<div class="row frow"><span>${esc(x.name)}</span><div class="row"><button type="button" data-see="${i}">View</button><button type="button" data-save="${i}">Download</button><button type="button" class="del" data-rm="${i}">Delete</button></div></div>`).join('') + (loading[doc] ? '<p class="mute">Uploading…</p>' : mine.some(([x]) => added.includes(x.id)) ? '<p class="keep">Not saved yet. Tap Save to keep this file.</p>' : ''); }
    c.unsaved = () => c.busy > 0 || c.list.some(x => added.includes(x.id));
    // A saved file is deleted at once; a file added just now only leaves this form.
    const cut = async x => { const e = editing, saved = kept.some(k => k.id === x.id); if (!await ask(`Delete ${x.name}? This cannot be undone.`, 'Delete')) return false; if (saved && e?.id) await removeFile(e.col, e.id, x.id); else { added.splice(added.indexOf(x.id) >>> 0, 1); wipe([x.id]); } c.list = c.list.filter(y => y.id !== x.id); show(); toast('File deleted'); return true; };
    const on = (k, fn) => f.querySelectorAll('.files [data-' + k + ']').forEach(b => { const x = c.list[+b.dataset[k]]; b.onclick = guard(() => fn(x)); });
    on('see', x => lookAt({ x, name: x.name, cut: () => cut(x) })); on('save', x => download({ x, name: x.name })); on('rm', cut); };
  for (const box of boxes) $('.pickfile', box).onchange = guard(async e => {
    const doc = box.dataset.doc || '';
    const files = [...e.target.files]; e.target.value = ''; const a = await window.claude?.use('assets'); if (!a) throw new Error('Files cannot be added with this account.');
    for (const file of files) { c.busy++; loading[doc] = (loading[doc] || 0) + 1; show(); try { const b = await smaller(file), type = b.type || (/\.pdf$/i.test(file.name) ? 'application/pdf' : ''); if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(type)) throw { code: 'unsupported_type' }; const r = await a.upload(b, { type }); if (c.closed) wipe([r.id]); else { added.push(r.id); c.list = [...c.list, { id: r.id, name: file.name || 'Photo', type, ...(doc && { doc }) }]; if (type === 'application/pdf') c.read?.(file); } } catch (err) { toast(fileProblem(err)); } finally { c.busy--; loading[doc]--; show(); } }
  });
  show(); return c;
}
const filesHtml = (label, doc = '', title = '') => `<div class="wide files" ${doc ? `data-doc="${doc}"` : ''}>${title ? `<h4>${title}</h4>` : ''}<div class="flist" aria-live="polite"></div><label class="btn" for="pickfile${doc}">${label}</label><input class="pickfile" id="pickfile${doc}" type="file" accept="image/jpeg,image/png,application/pdf" multiple ${title ? `aria-label="Add ${title.toLowerCase()}"` : ''}></div>`;
const tripFiles = () => `<div class="wide docs3">${TRIPDOCS.map(([k, name]) => filesHtml('Add photo or PDF', k, name)).join('')}</div>`;
// Shows a saved photo or PDF inside the app.
// A clear name for a downloaded file, like "GST certificate.pdf" or "Insurance TS00X0000.jpg".
function fileFor(ref) {
  const [col, id, i] = ref.split('/'), o = db[col].find(x => x.id === id), x = o.files[i], lorry = o.vehicleId ? vname(o.vehicleId) : '';
  const base = { vehicles: [vname(id), 'photo'], company: [o.kind], papers: [o.kind, lorry], drivers: [o.name, 'papers'], trips: [TRIPDOCS.find(d => d[0] === docOf(x))[1], lorry, o.date, short(o.from) + ' to ' + short(o.to)], expenses: [o.category, lorry, o.date] }[col] || [x.name.replace(/\.\w+$/, '')];
  const same = col === 'trips' ? tripDocs(o, docOf(x)) : o.files;
  const ext = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/webp': 'webp' }[x.type] || 'jpg';
  return { x, name: [...base, same.length > 1 ? same.indexOf(x) + 1 : ''].filter(Boolean).join(' ').replace(/[\\/:*?"<>|]+/g, '-') + '.' + ext };
}
async function fileBlob(x) {
  try { const r = await fetch(window.fileUrl ? await window.fileUrl(x.id) : '/_blob/' + encodeURIComponent(x.id)); if (!r.ok) throw 0; return await r.blob(); } catch { throw new Error('This file did not download. Check the internet and try again.'); }
}
function saveBlob(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); toast('Downloading ' + name); }
async function download({ x, name }) {
  const blob = await fileBlob(x);
  const file = new File([blob], name, { type: x.type }), apple = /iPhone|iPad/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  if (apple && navigator.canShare?.({ files: [file] })) try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; } // iPhone: Save to Files or Save Image
  saveBlob(file, name);
}
async function removeFile(col, id, fileId) {
  const o = db[col].find(r => r.id === id); if (!o) throw new Error('This record is no longer there.');
  await put(col, { ...o, files: (o.files || []).filter(y => y.id !== fileId) });
  const a = await window.claude?.use('assets'); try { await a?.delete(fileId); } catch {}
}
async function askRemove(ref) {
  const { x, name } = fileFor(ref), [col, id] = ref.split('/'); if (!await ask(`Delete ${name}? This cannot be undone.`, 'Delete')) return false;
  await removeFile(col, id, x.id); toast('File deleted'); return true;
}
async function lookAt({ x, name, cut }) {
  const d = $('#look'); let url = '/_blob/' + encodeURIComponent(x.id); d.innerHTML = `<div class="row bar"><b>${esc(name)}</b><span class="row"><button data-get class="main">Download</button>${cut ? '<button data-cut class="del">Delete</button>' : ''}<button data-shut>Close</button></span></div><div id="sheet"><p class="empty">Opening…</p></div>`;
  $('[data-shut]', d).onclick = () => d.close(); $('[data-get]', d).onclick = guard(() => download({ x, name })); if (cut) $('[data-cut]', d).onclick = guard(async () => { if (await cut()) d.close(); }); d.showModal(); const s = $('#sheet', d);
  if (window.fileUrl) try { url = await window.fileUrl(x.id); } catch { s.innerHTML = '<p class="empty">This file did not open. Check the internet and try again.</p>'; return; }
  if (x.type !== 'application/pdf') { const im = new Image(); im.alt = x.name; im.onload = () => s.replaceChildren(im); im.onerror = () => { s.innerHTML = '<p class="empty">This photo did not open. Check the internet and try again.</p>'; }; im.src = url; return; }
  try {
    await pdfReady();
    const r = await fetch(url); if (!r.ok) throw new Error('missing'); const pdf = await pdfjsLib.getDocument({ data: await r.arrayBuffer(), isEvalSupported: false }).promise; s.replaceChildren();
    for (let i = 1; i <= Math.min(pdf.numPages, 30); i++) { const p = await pdf.getPage(i), w = Math.min(1600, s.clientWidth * Math.min(devicePixelRatio, 2)), v = p.getViewport({ scale: w / p.getViewport({ scale: 1 }).width }), c = document.createElement('canvas'); c.width = v.width; c.height = v.height; s.append(c); await p.render({ canvasContext: c.getContext('2d'), viewport: v }).promise; }
  } catch { s.innerHTML = `<p class="empty">This PDF did not open here. <a target="_blank" rel="noopener" href="${url}">Open the file</a></p>`; }
}
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
async function pdfReady() {
  if (!window.pdfjsLib) await new Promise((ok, no) => { const t = document.createElement('script'); t.src = PDFJS + 'pdf.min.js'; t.onload = ok; t.onerror = no; document.head.append(t); });
  pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js';
}
async function pdfText(file) { // empty for a scanned page: that is only a picture
  await pdfReady(); const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise; let out = '';
  for (let i = 1; i <= Math.min(pdf.numPages, 3); i++) out += ' ' + (await (await pdf.getPage(i)).getTextContent()).items.map(x => x.str).join(' ');
  return out.replace(/\s+/g, ' ');
}
// From and Upto as printed on the government's national permit receipt.
function permitDates(text) {
  const m = text.match(/\bFrom\b.{0,40}?\bUpto\b.{0,160}?(\d{2})-(\d{2})-(\d{4}) (\d{2})-(\d{2})-(\d{4})/i); if (!m) return null;
  const from = m[3] + '-' + m[2] + '-' + m[1], to = m[6] + '-' + m[5] + '-' + m[4]; return from < to && !isNaN(new Date(from)) && !isNaN(new Date(to)) ? { from, to } : null;
}
async function readPaper(f, kind, vehicleId, file) {
  const box = $('#readout', f); box.innerHTML = '<p class="mute">Reading the PDF…</p>'; let text = ''; try { text = await pdfText(file); } catch {} if (!box.isConnected) return;
  const plain = x => String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), all = plain(text), here = $('[name=vehicleId]', f)?.value || vehicleId, has = v => v.number && all.includes(plain(v.number));
  const other = !has(db.vehicles.find(v => v.id === here) || {}) && lorries().find(has), d = kind === 'National permit' ? permitDates(text) : null; let msg = '';
  if (d) { const a = f.elements.from, b = f.elements.to, same = a.value === d.from && b.value === d.to, free = !a.value && !b.value; if (free) { a.value = d.from; b.value = d.to; }
    msg = free || same ? `<p class="ok">Dates read from the PDF: ${dmy(d.from)} to ${dmy(d.to)}. Check them, then tap Save.</p>` : `<p class="keep">The PDF says ${dmy(d.from)} to ${dmy(d.to)}, but you typed other dates. Please check.</p>`; }
  else if (kind === 'National permit') msg = '<p class="mute">The dates could not be read from this PDF. Please type them.</p>';
  if (other) msg += `<p class="keep">This paper is for ${esc(vname(other.id))}, not ${esc(vname(here))}.</p><button type="button" id="moveto">Save it under ${esc(vname(other.id))}</button>`;
  box.innerHTML = msg; if (other) $('#moveto', f).onclick = () => { let i = $('[name=vehicleId]', f); if (!i) { i = document.createElement('input'); i.type = 'hidden'; i.name = 'vehicleId'; f.append(i); } i.value = other.id; $('#forlorry', f).innerHTML = plate(other.id); $('#moveto', f).previousElementSibling.remove(); $('#moveto', f).outerHTML = `<p class="ok">It will be saved under ${esc(vname(other.id))}.</p>`; };
}

// Draws the route over India's main highways, with numbered toll plazas.
function drawMap(el, line, plazas, all = [], pick = 0, choose) {
  el.hidden = !line?.length; if (el.hidden) return;
  const W = el.clientWidth, H = el.clientHeight || 280, my = la => Math.asinh(Math.tan(la * Math.PI / 180)) * 180 / Math.PI;
  const every = [line, ...all.map(r => r.line)].flat(), xs = every.map(p => p[0]), ys = every.map(p => my(p[1])), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const k = Math.min((W - 90) / Math.max(x1 - x0, .05), (H - 90) / Math.max(y1 - y0, .05)), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const X = lo => +(W / 2 + (lo - cx) * k).toFixed(1), Y = la => +(H / 2 - (my(la) - cy) * k).toFixed(1), on = (lo, la, m = 0) => { const x = X(lo), y = Y(la); return x > -m && x < W + m && y > -m && y < H + m; };
  let path = ''; if (roads) for (const l of roads.lines(k > 150 ? 2 : 1)) if (l.some(p => on(p[1], p[0], 40))) path += 'M' + l.map(p => X(p[1]) + ' ' + Y(p[0])).join('L');
  const boxes = [], ends = [[line[0], 'Load', '#0b5a3c'], [line.at(-1), 'Unload', '#b3261e']]; ends.forEach(([p]) => boxes.push([X(p[0]), Y(p[1])]));
  const tags = all.length > 1 ? all.map((r, i) => { const p = apart(all, i), x = Math.max(44, Math.min(W - 44, X(p[0]))), y = Y(p[1]); boxes.push([x, y]); return `<g data-route="${i}" class="rtag${i === pick ? ' on' : ''}"><rect x="${x - 36}" y="${y - 14}" width="72" height="28" rx="14"/><text x="${x}" y="${y + 5}">${esc(r.label || 'Route ' + (i + 1))}</text></g>`; }).join('') : '';
  const label = towns.filter(t => (t.city || k > 150) && on(t.lon, t.lat, -20)).sort((a, b) => b.city - a.city).filter(t => { const x = X(t.lon), y = Y(t.lat); if (boxes.some(b => Math.abs(b[0] - x) < 74 && Math.abs(b[1] - y) < 26)) return false; boxes.push([x, y]); return boxes.length < 22; }).map(t => `<text x="${X(t.lon)}" y="${Y(t.lat)}">${esc(t.name)}</text>`).join('');
  const draw = l => l.map(p => X(p[0]) + ',' + Y(p[1])).join(' '), pts = draw(line), spots = [];
  const others = all.map((r, i) => i === pick ? '' : `<g data-route="${i}" class="other"><polyline points="${draw(r.line)}" stroke="#fff" stroke-width="7"/><polyline points="${draw(r.line)}" stroke="#8496a3" stroke-width="4"/><polyline points="${draw(r.line)}" stroke="transparent" stroke-width="24"/></g>`).join('');
  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Map of the route with toll plazas"><path d="${path}" stroke="#d9cfae" stroke-width="1.6"/>${label}${others}<polyline points="${pts}" stroke="#fff" stroke-width="8"/><polyline points="${pts}" stroke="#257de0" stroke-width="4.5"/>${(plazas || []).map((p, i) => { const x = X(p.lon), y = Y(p.lat); if (spots.some(q => Math.hypot(q[0] - x, q[1] - y) < 18)) return `<circle cx="${x}" cy="${y}" r="3.5" fill="#f7c61b" stroke="#111"/>`; spots.push([x, y]); return `<circle cx="${x}" cy="${y}" r="9.5" fill="#f7c61b" stroke="#111" stroke-width="1.4"/><text class="t" x="${x}" y="${y + 4}">${i + 1}</text>`; }).join('')}${ends.map(([p, t, c]) => `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="8" fill="${c}" stroke="#fff" stroke-width="3"/><text class="e" x="${X(p[0])}" y="${Y(p[1]) - 13}">${t}</text>`).join('')}${tags}</svg>`;
  if (choose) el.querySelectorAll('[data-route]').forEach(g => g.onclick = () => choose(+g.dataset.route));
}
// Roads the owner fixed for a journey, with their real tolls. One is offered first when both ends are close to it.
const twos = a => { const o = []; for (let i = 0; i + 1 < a.length; i += 2) o.push([a[i], a[i + 1]]); return o; };
const pathFor = (from, to) => db.paths.map(p => ({ p, d: Math.max(gap(p.from.lat, p.from.lon, from.lat, from.lon), gap(p.to.lat, p.to.lon, to.lat, to.lon)) })).filter(x => x.d < Math.min(20000, x.p.km * 60)).sort((a, b) => a.d - b.d)[0]?.p;
function sameRoad(line, own) { // most of this line runs within 2 km of the owner's road
  const k = Math.cos(line[0][1] * Math.PI / 180), close = line.filter(([x, y]) => own.some((b, j) => { if (!j) return false; const a = own[j - 1], ax = (a[0] - x) * k, ay = a[1] - y, dx = (b[0] - a[0]) * k, dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0; return Math.hypot(ax + t * dx, ay + t * dy) * 111195 < 2000; })).length;
  return close > .85 * line.length;
}
function ways(find, from, to, rated) {
  const p = pathFor(from, to), own = p && { own: p.id, km: p.km, plazas: structuredClone(p.plazas || []), line: twos(p.line) }, all = find.choices(from, to).map(rated);
  return own ? [own, ...all.filter(r => !sameRoad(r.line, own.line))].slice(0, 3) : all;
}
// The point of route i that is farthest from the other routes, where its name is written on the map.
function apart(all, i) { const rest = all.filter((_, j) => j !== i).flatMap(r => r.line.filter((_, k) => k % 3 === 0)); let best = -1, at = all[i].line[all[i].line.length >> 1]; if (rest.length) for (const p of all[i].line) { let m = Infinity; for (const q of rest) m = Math.min(m, Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1])); if (m > best) { best = m; at = p; } } return at; }
// Names each route by the towns it passes, first those the other routes do not pass.
function nameRoutes(all) {
  let count = 0; for (const r of all) r.label = r.own ? 'Your road' : 'Route ' + ++count;
  const pass = all.map(r => { const a = r.line[0], z = r.line.at(-1); return towns.filter(t => t.city).map(t => { let m = Infinity, at = 0; r.line.forEach((p, j) => { const d = gap(p[1], p[0], t.lat, t.lon); if (d < m) { m = d; at = j; } }); return { name: t.name, m, at, end: Math.min(gap(a[1], a[0], t.lat, t.lon), gap(z[1], z[0], t.lat, t.lon)) }; }).filter(t => t.m < 9000 && t.end > 20000); });
  all.forEach((r, i) => { const own = pass[i].filter(t => !pass.some((o, j) => j !== i && o.some(x => x.name === t.name))), pickFrom = l => l.length > 3 ? [l[0], l[l.length >> 1], l.at(-1)] : l, few = pickFrom(own), more = pass[i].filter(t => !own.includes(t)); while (few.length < 2 && more.length) few.push(more.splice(more.length >> 1, 1)[0]); r.via = few.sort((x, y) => x.at - y.at).map(t => t.name).join(', '); });
  return all;
}
const findPlaza = p => db.plazas.find(k => gap(k.lat, k.lon, p.lat, p.lon) < 1500);
const OLD = { bangalore: 'Bengaluru', vizag: 'Visakhapatnam', bellary: 'Ballari', tumkur: 'Tumakuru', mysore: 'Mysuru', mangalore: 'Mangaluru', belgaum: 'Belagavi', gulbarga: 'Kalaburagi', bijapur: 'Vijayapura', shimoga: 'Shivamogga', hospet: 'Hosapete', pondicherry: 'Puducherry', trichy: 'Tiruchirappalli', tuticorin: 'Thoothukudi', calicut: 'Kozhikode', cochin: 'Kochi', trivandrum: 'Thiruvananthapuram', baroda: 'Vadodara', calcutta: 'Kolkata', bombay: 'Mumbai', madras: 'Chennai', bhubaneswar: 'Bhubaneshwar', allahabad: 'Prayagraj', aurangabad: 'Chhatrapati Sambhajinagar', rajahmundry: 'Rajamahendravaram', cuddapah: 'Kadapa', delhi: 'New Delhi' };
function places(q) {
  q = q.toLowerCase(); for (const o in OLD) if (q.length > 3 && o.startsWith(q) && towns.some(t => t.name === OLD[o])) { const hit = towns.filter(t => t.name === OLD[o]).sort((a, b) => b.city - a.city)[0]; return [hit, ...search(q).filter(t => t !== hit)].slice(0, 6); }
  return search(q);
}
function search(q) { const out = [];
  for (const t of towns) { const s = t.name.toLowerCase(), r = s === q ? 0 : s.startsWith(q) ? 1 : s.includes(q) ? 3 : -1; if (r >= 0) out.push([r - (t.city ? .5 : 0), t]); }
  return out.sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).slice(0, 6).map(x => x[1]);
}

// Villages with their mandal and district, from the free OpenStreetMap search. Only the typed place is sent out.
// Where websites are not allowed the built-in town list is used alone.
// Exact points the owner saved, such as a loading yard. They are for every lorry and come first in the list.
const bySpot = (a, b) => n(b.top) - n(a.top) || a.name.localeCompare(b.name); // top: when the owner chose "Show first"
const savedSpots = q => { const w = q.toLowerCase().split(/[ ,]+/).filter(Boolean); return db.spots.filter(p => w.every(x => (p.name + ' ' + p.text).toLowerCase().includes(x))).sort(bySpot).slice(0, 6).map(p => ({ ...p, saved: true, point: true })); };
const spotAt = p => db.spots.find(s => gap(s.lat, s.lon, p.lat, p.lon) < 60);
const near = (a, b) => Math.hypot(a.lat - b.lat, a.lon - b.lon) < .05;
const getJson = async url => { const x = await fetch(url, { signal: AbortSignal.timeout(9000) }); if (!x.ok) throw new Error('map'); return x.json(); };
const stem = w => w.toLowerCase().replace(/[^a-z]/g, '').replace(/(.{3})u$/, '$1');
async function villages(q) {
  const alt = q.replace(/^([a-z]{4,}?)u(?=$|[ ,])/i, '$1'), asks = alt === q ? [q] : [q, alt];
  const got = await Promise.allSettled(asks.map(x => getJson('https://photon.komoot.io/api/?q=' + encodeURIComponent(x) + '&limit=12&lang=en&lat=16.8&lon=79.5&bbox=68,6,97.5,37.5&osm_tag=place')));
  if (got.every(g => g.status === 'rejected')) throw new Error('map');
  const first = stem(q.split(/[ ,]/)[0]), rows = got.map(g => g.value?.features || []), out = [];
  for (let i = 0; i < 12; i++) for (const row of rows) { const f = row[i], p = f?.properties; if (!p?.name || p.countrycode !== 'IN' || p.type === 'state' || !stem(p.name).startsWith(first.slice(0, 3))) continue;
    const x = { name: p.name, mandal: p.county || '', district: '', region: p.state || '', online: true, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] };
    if (!out.some(o => o.name === x.name && near(o, x))) out.push(x); }
  return out.map((x, i) => [stem(x.name) === first ? 0 : stem(x.name).startsWith(first) ? 1 : 2, i, x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
}
const placeText = p => p.saved ? p.text : p.online ? [...new Set([p.name, p.mandal, p.district, p.region].filter(Boolean))].join(', ') : p.name + (p.state ? ', ' + p.state : '');
async function describe(p) { // fills in the district of a chosen village, or the whole name of a map point
  const a = (await getJson('https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&accept-language=en&lat=' + p.lat + '&lon=' + p.lon)).address || {};
  if (p.point) { p.name = a.village || a.town || a.city || a.suburb || a.hamlet || p.name; p.mandal = a.county || ''; p.region = a.state || ''; }
  p.district = (a.state_district || '').replace(/ District$/i, ''); return p;
}
// The exact point inside a pasted map link or message: a pin, then coordinates, then degrees, minutes and seconds.
const inIndia = (lat, lon) => lat > 6 && lat < 37.5 && lon > 68 && lon < 97.5;
const pinAt = (lat, lon) => ({ name: 'Map point', mandal: lat.toFixed(5) + ' ' + lon.toFixed(5), district: '', region: '', online: true, point: true, lat, lon });
function mapPoint(q) {
  try { q = decodeURIComponent(q); } catch {}
  const pin = [...q.matchAll(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/g)].at(-1), dms = q.match(/(\d{1,2})°\s*(\d{1,2})['′’]\s*([\d.]+)["″”]\s*N[\s,+]*(\d{2,3})°\s*(\d{1,2})['′’]\s*([\d.]+)["″”]\s*E/i);
  const m = pin || !dms && (q.match(/(?:^|[=\/:( ])(\d{1,2}\.\d+)°?\s*N?\s*,[\s+]*(\d{2,3}\.\d+)/i) || q.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/));
  const [lat, lon] = m ? [+m[1], +m[2]] : dms ? [+dms[1] + dms[2] / 60 + dms[3] / 3600, +dms[4] + dms[5] / 60 + dms[6] / 3600] : full(q) || [];
  return inIndia(lat, lon) ? pinAt(+lat.toFixed(6), +lon.toFixed(6)) : null;
}
// Google's plus codes, like 7J9C5G2W+8Q, or the short 5G2W+8Q with a town name after it.
const PLUS = '23456789CFGHJMPQRVWX', plusCode = q => q.toUpperCase().match(/(?:^|[^A-Z0-9])((?:[23456789CFGHJMPQRVWX]{4})?[23456789CFGHJMPQRVWX]{4}\+[23456789CFGHJMPQRVWX]{2,3})(?![A-Z0-9])/)?.[1];
function openCode(code) { const c = code.replace('+', ''); let lat = -90, lon = -180, u = 20; for (let i = 0; i < 10; i += 2) { lat += PLUS.indexOf(c[i]) * u; lon += PLUS.indexOf(c[i + 1]) * u; if (i < 8) u /= 20; } return [lat + u / 2, lon + u / 2]; }
const full = q => { const c = plusCode(q); return c?.length > 9 ? openCode(c) : null; };
function nearCode(code, p) { // the short code's point nearest to a town
  const la = Math.floor((p.lat + 90) / 20), lo = Math.floor((p.lon + 180) / 20), la2 = Math.floor((p.lat + 90) % 20), lo2 = Math.floor((p.lon + 180) % 20);
  let [lat, lon] = openCode(PLUS[la] + PLUS[lo] + PLUS[la2] + PLUS[lo2] + code); if (lat - p.lat > .5) lat--; else if (p.lat - lat > .5) lat++; if (lon - p.lon > .5) lon--; else if (p.lon - lon > .5) lon++; return [lat, lon];
}
const mapLink = q => q.match(/https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl|g\.co|maps\.google\.[a-z.]+|(?:www\.)?google\.[a-z.]+\/maps|maps\.apple\.com|maps\.apple)[^\s"'<>]*/i)?.[0];

// Short links hide the point. This helper (maplink/Code.gs, in the owner's Google account) opens Google Maps links only and sends back the point.
const LINK_HELPER = 'https://script.google.com/macros/s/AKfycbyvgEQi1T7C_K35Ru1Llbi5QkUvylPyrrGBs6Bf1XnHb-OI4ObsudA9Z93g-nIfO9kX/exec';
async function openShort(link) {
  const r = await fetch(LINK_HELPER + '?u=' + encodeURIComponent(link), { signal: AbortSignal.timeout(20000) }), p = await r.json();
  return Number.isFinite(p.lat) && Number.isFinite(p.lon) && inIndia(p.lat, p.lon) ? pinAt(p.lat, p.lon) : { name: String(p.name || '') };
}

async function saveCsv(filename, rows) {
  const cell = v => { v = String(v ?? ''); if (/^[=+\-@]/.test(v) && isNaN(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
  const d = await window.claude?.use('downloads'); if (!d) throw new Error('Saving files is not available here.');
  try { await d.save({ filename, data: '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n') }); } catch { toast('File was not saved.'); }
}

const actions = {
  ...driverActions, ...transportActions, ...companyActions, ...receiptActions, ...tollActions,
  look(ref) { return lookAt({ ...fileFor(ref), cut: () => askRemove(ref) }); },
  cutfile(ref) { return askRemove(ref); },
  download(ref) { return download(fileFor(ref)); },
  slip(ref) { // the receipts and the fuel amount, without the whole trip form
    const [id, doc] = String(ref).split('|'), t = db.trips.find(x => x.id === id); if (!t) return;
    const f = form('slip', 'trips', t, null, `<h2>Trip receipts</h2><p>${plate(t.vehicleId)} ${esc(short(t.from))} to ${esc(short(t.to))}, ${dmy(t.date)}</p><fieldset>${tripFiles()}${inp(t, 'diesel', 'Total fuel amount for this trip (₹)', 'number')}</fieldset>${foot(null)}`, 'trip');
    editing.id = id; editing.files = fileField(f, t.files); if (doc) $(`[data-doc=${doc}]`, f)?.scrollIntoView({ block: 'nearest' }); return f;
  },
  paper(id, back) {
    const old = db.papers.find(p => p.id === id), [vid, kind] = old ? [] : String(id || '').split('|');
    const p = old || { id: newId(), vehicleId: vid, kind: kind || 'National permit' };
    const f = form('paper', 'papers', p, old, `<h2>${esc(p.kind)}</h2><div id="forlorry">${plate(p.vehicleId)}</div><fieldset>${inp(p, 'from', 'Start date', 'date')}${inp(p, 'to', 'Valid until', 'date')}${inp(p, 'number', 'Paper number')}${filesHtml('Add photo or PDF')}<div id="readout" class="wide" aria-live="polite"></div></fieldset>${old ? '<p><button type="button" id="renew">Add renewed paper</button></p>' : ''}${foot(old)}`, 'paper', o => {
      if (o.from && o.to && o.to < o.from) throw new Error('Valid until cannot be before the start date.');
      if (!o.from && !o.to && !o.files.length) throw new Error('Add a date or a file first.'); return o;
    });
    if (!old) editing.id = vid + '|' + p.kind;
    editing.files = fileField(f, back?.files || p.files); editing.files.read = file => readPaper(f, p.kind, p.vehicleId, file); if (old) $('#renew', f).onclick = () => { editing.files.undo(); actions.paper(p.vehicleId + '|' + p.kind); };
    return f;
  },
  vehicle(ref) {
    const [id, photo] = String(ref || '').split('|'), old = db.vehicles.find(v => v.id === id), v = old || { id: newId(), name: 'Lorry ' + (db.vehicles.length + 1), tyres: 14 };
    const f = form('vehicle', 'vehicles', v, old, `<h2>${old ? 'Edit' : 'Add'} lorry</h2><fieldset>${inp(v, 'number', 'Lorry number', 'text', 'placeholder="AP 00 XX 0000" autocapitalize="characters"')}${inp(v, 'name', 'Short name', 'text', 'required')}${inp(v, 'driver', 'Driver name')}${inp(v, 'driverPhone', 'Driver phone', 'tel')}${inp(v, 'tyres', 'Tyres', 'number')}</fieldset><fieldset><legend>Lorry photos</legend>${filesHtml('Add lorry photos').replace(',application/pdf', '')}</fieldset>${foot(old)}`, 'lorry', o => ({ ...o, number: o.number.trim().toUpperCase() }));
    editing.files = fileField(f, v.files); if (photo) $('.files', f).scrollIntoView({ block: 'center' }); return f;
  },
  loan(id) {
    const old = db.loans.find(l => l.id === id), l = old || { id: newId(), lender: LENDER, months: 60, vehicleId: lorries().find(v => !db.loans.some(x => x.vehicleId === v.id))?.id };
    return form('loan', 'loans', l, old, `<h2>${old ? 'Edit' : 'Add'} loan</h2><fieldset>${lorrySel(l.vehicleId)}${inp(l, 'emi', 'EMI every month (₹)', 'number', 'required')}${inp(l, 'first', 'First EMI date', 'date', 'required')}${inp(l, 'months', 'Number of EMIs (5 years = 60)', 'number', 'required')}${inp(l, 'lender', 'Loan company', 'text', 'required')}${inp(l, 'number', 'Loan number')}${inp(l, 'phone', 'Loan company phone', 'tel')}</fieldset>${foot(old)}`, 'loan', o => {
      if (!(o.emi > 0)) throw new Error('Enter the EMI amount.'); if (!Number.isInteger(o.months) || o.months < 1 || o.months > 360) throw new Error('Enter the number of EMIs, like 60.');
      if (db.expenses.some(e => e.loanId === o.id && (e.emiNo > o.months || e.vehicleId !== o.vehicleId))) throw new Error('EMIs are already paid on this loan, so the lorry cannot change and the number of EMIs cannot be less than those paid.'); return o;
    });
  },
  emi(id) { // one paid EMI, kept with the other expenses so the profit is right
    const old = db.expenses.find(e => e.id === id), [lid, no] = old ? [old.loanId, old.emiNo] : String(id).split('|'), l = db.loans.find(x => x.id === lid); if (!l) return;
    const e = old || { id: 'emi-' + lid + '-' + no, loanId: lid, emiNo: Number(no), vehicleId: l.vehicleId, category: 'Lorry loan EMI', shop: l.lender, amount: l.emi, date: today() };
    const f = form('emi', 'expenses', e, old, `<h2>EMI ${e.emiNo} of ${esc(l.months)}</h2><div>${plate(l.vehicleId)} due on ${dmy(Calc.emiDue(l, e.emiNo))}</div><fieldset>${inp(e, 'amount', 'Amount paid (₹)', 'number', 'required')}${inp(e, 'date', 'Paid on', 'date', 'required')}${filesHtml('Add receipt photo or PDF')}</fieldset>${foot(old)}`, 'EMI');
    if (!old) editing.id = id; editing.files = fileField(f, e.files); return f;
  },
  async emiall(due) {
    const list = loans().filter(x => x.s.due === due); if (!list.length) return;
    if (!await ask(`Mark the ${dmy(due)} EMI as paid today for ${list.map(x => vname(x.l.vehicleId)).join(', ')}? Total ${rs(list.reduce((a, x) => a + n(x.l.emi), 0))}.`, 'Mark as paid')) return;
    try { for (const { l, s } of list) await put('expenses', { id: 'emi-' + l.id + '-' + s.next, loanId: l.id, emiNo: s.next, vehicleId: l.vehicleId, category: 'Lorry loan EMI', shop: l.lender, amount: l.emi, date: today(), files: [] }); } finally { render(); }
    toast('EMI marked as paid');
  },
  expense(id) {
    const old = db.expenses.find(e => e.id === id); if (old?.loanId) return actions.emi(id); if (old?.driverId) return actions.money(id); const e = old || { id: newId(), date: today(), vehicleId: lorry || lorries()[0]?.id, category: 'Service' };
    const f = form('expense', 'expenses', e, old, `<h2>${old ? 'Edit' : 'Add'} expense</h2><fieldset><label>Type<select id="f-category" name="category">${CATS.filter(c => c !== 'Lorry loan EMI' || c === e.category).map(c => opt(c, c, e.category)).join('')}</select></label>${lorrySel(e.vehicleId, true)}${inp(e, 'amount', 'Amount (₹)', 'number', 'required')}${inp(e, 'date', 'Date', 'date', 'required')}<label id="vu" class="wide">Valid until<input id="f-validUntil" name="validUntil" type="date" value="${esc(e.validUntil)}"></label>${inp(e, 'shop', 'Shop or mechanic')}${inp(e, 'shopPhone', 'Phone', 'tel')}<label class="wide">Details<input id="f-note" name="note" value="${esc(e.note)}" placeholder="Part name, km reading, bill number"></label>${filesHtml('Add bill photo or PDF')}</fieldset>${foot(old)}`, 'expense', o => ({ ...o, validUntil: DOCS.includes(o.category) ? o.validUntil : '' }));
    editing.files = fileField(f, e.files); const t = () => $('#vu', f).hidden = !DOCS.includes(f.category.value); f.category.onchange = t; t(); return f;
  },
  async topspot(id) { const p = db.spots.find(x => x.id === id); if (p) { await put('spots', { ...p, top: Date.now() }); render(); toast(p.name + ' shows first now'); } },
  async delspot(id) { const p = db.spots.find(x => x.id === id); if (p && await ask('Delete the saved point ' + p.name + '? Your trips do not change.', 'Delete')) { await drop('spots', id); render(); toast('Point deleted'); } },
  gpsmap(name) { gpsPick = name; render(); if (!wide.matches) $('.gmap')?.scrollIntoView({ block: 'center' }); },
  async deltrip(id) {
    const loads = loadsOf(id), files = loads.flatMap(t => t.files || []); if (!loads.length) return;
    const also = [loads.length > 1 && 'All ' + loads.length + ' loads', files.length > 0 && files.length + (files.length === 1 ? ' receipt' : ' receipts')].filter(Boolean).join(' and ');
    if (!await ask(`Delete the whole trip ${stops(loads).join(' to ')}? ${also ? also + ' will be deleted. ' : ''}This cannot be undone.`, 'Delete trip')) return;
    try { for (const t of loads) await drop('trips', t.id); } finally { render(); }
    toast('Trip deleted'); if (files.length) { const a = await window.claude?.use('assets'); for (const x of files) a?.delete(x.id).catch(() => {}); }
  },
  unfold(key) { const b = $(`.fold[data-id="${CSS.escape(key)}"]`), open = !unfolded.has(key); unfolded[open ? 'add' : 'delete'](key); b.setAttribute('aria-expanded', open); (key[0] === 'r' ? $('.rbody', b.closest('.round')) : $('.tmore', b.closest('.trip'))).hidden = !open; },
  // The next load of the same round: same lorry and driver, starting from the last unload place.
  nextload(id) { const p = db.trips.find(x => x.id === id); return actions.trip(null, null, { round: roundId(p), vehicleId: p.vehicleId, driver: p.driver, mileage: p.mileage, date: p.unloadDate || today(), from: p.to, fromGeo: p.toGeo || null }); },
  async unloaded(id) { const t = db.trips.find(x => x.id === id); if (t.date > today()) throw new Error('The load date is after today. Tap Open to correct it.'); if (await ask(`Mark ${short(t.from)} to ${short(t.to)} as unloaded today, ${dmy(today())}?`, 'Unloaded')) { await put('trips', { ...t, unloadDate: today() }); render(); toast('Marked as unloaded'); } },
  trip(id, back, next) {
    const old = db.trips.find(t => t.id === id), t = structuredClone(old || { id: newId(), added: Date.now(), date: today(), vehicleId: tripLorry || lorries()[0]?.id, plazas: null, ...next });
    const f = form('trip', 'trips', t, old, `<h2>${old ? 'Edit trip' : next ? 'Add next load' : 'Add trip'}</h2>
<fieldset><div class="wide spots">${['from', 'to'].map(k => `<div class="pick">${inp(t, k, k === 'from' ? 'Load location' : 'Unload location', 'text', 'required autocomplete="off" autocorrect="off" placeholder="Type a place or paste a location"')}<p class="pin" data-pin="${k}" hidden></p><div class="opts" data-k="${k}" hidden></div></div>`).join('')}${inp(t, 'material', 'Load material')}</div>
<div class="wide route"><div id="map" hidden></div><div id="route" aria-live="polite"></div></div>${inp(t, 'date', 'Load date', 'date', 'required')}${inp(t, 'unloadDate', 'Unload date', 'date')}${lorrySel(t.vehicleId)}${inp(t, 'driver', 'Driver name')}<label class="wide">Round<select id="f-round" name="round"></select></label></fieldset>
<fieldset><legend>Load price</legend>${inp(t, 'tons', 'How many tons', 'number')}${inp(t, 'tonPrice', 'Price per ton (₹)', 'number')}${inp(t, 'freight', 'Total load price (₹)', 'number', 'required')}${inp(t, 'advance', 'Advance taken (₹)', 'number')}<label>Balance amount (₹)<input id="balance" readonly tabindex="-1"></label>${inp(t, 'received', 'Balance received later (₹)', 'number')}</fieldset>
<fieldset><legend>Diesel</legend>${inp({ mileage: t.mileage || Calc.MILEAGE }, 'mileage', 'Mileage (km per litre)', 'number')}${inp(t, 'dieselLitres', 'Diesel needed (litres)', 'number')}${inp({ dieselRate: t.dieselRate || lastRate() }, 'dieselRate', 'Diesel price per litre (₹)', 'number')}${inp(t, 'diesel', 'Fuel amount (₹)', 'number')}<p class="wide mute" id="dieselsum" aria-live="polite"></p></fieldset>
<fieldset><legend>Receipts for GST</legend>${tripFiles()}</fieldset>
<fieldset><legend>Trip expenses</legend>${inp(t, 'transportCommission', 'Transport office commission (₹)', 'number')}${inp(t, 'driverCommission', `Driver commission, ${Calc.DRIVER_PERCENT}% (₹)`, 'number')}${inp(t, 'tollAmount', 'Toll to pay (₹)', 'number')}${inp(t, 'loadingCost', 'Loading amount (₹)', 'number')}${inp(t, 'unloadingCost', 'Unloading amount (₹)', 'number')}${inp(t, 'otherCost', 'Other costs (₹)', 'number')}${inp(t, 'otherNote', 'Other costs are for')}
<label class="chk wide"><input id="f-commissionCut" type="checkbox" name="commissionCut" ${t.commissionCut ? 'checked' : ''}> Transport office commission is cut from my balance</label></fieldset>
<fieldset><legend>Distance and tolls</legend>${inp(t, 'km', 'Distance (km)', 'number')}${inp(t, 'tollCount', 'Number of tolls', 'number')}</fieldset>
<fieldset><legend>Phone numbers</legend>${inp(t, 'transportName', 'Transport name', 'text', 'list="tlist" autocomplete="off"')}${transportOptions()}${inp(t, 'transportPhone', 'Transport number', 'tel')}${inp(t, 'partyName', 'Party name')}${inp(t, 'partyPhone', 'Party number', 'tel')}${inp(t, 'unloadName', 'Unload person')}${inp(t, 'unloadPhone', 'Unload person number', 'tel')}</fieldset>${foot(old, '<div class="nums" id="totals"></div>')}`, 'trip', async o => {
      if (o.unloadDate && o.unloadDate < o.date) throw new Error('Unload date cannot be before the load date.');
      // Taking the first load out of a round needs a new id, because the other loads keep using the old one.
      if (!o.round || o.round === o.id) o.round = !o.round && db.trips.some(x => x.id !== o.id && x.round === o.id) ? newId() : '';
      Object.assign(o, { commissionCut: f.commissionCut.checked, tollManual: st.tollManual, fromGeo: st.from, toGeo: st.to, plazas: st.plazas && st.plazas.map(({ edited, ...p }) => p), line: st.line && st.line.flat() });
      for (const p of st.plazas || []) if (p.edited) await put('plazas', { id: findPlaza(p)?.id || newId(), name: p.name, lat: p.lat, lon: p.lon, rate: p.rate });
      return o;
    });
    const pairs = a => a ? a.reduce((r, v, i) => (i % 2 ? r.at(-1).push(v) : r.push([v]), r), []) : null;
    const st = back || { from: t.fromGeo || null, to: t.toGeo || null, plazas: t.plazas || null, line: pairs(t.line), tollManual: !!t.tollManual };
    editing.extra = () => ({ st }); editing.files = fileField(f, t.files); const box = $('#route', f);
    const real = !!t.fastag?.length; if (real) { st.tollManual = true; f.tollAmount.readOnly = f.tollCount.readOnly = true; }
    const pins = () => { for (const k of ['from', 'to']) { const el = $(`[data-pin=${k}]`, f), p = st[k]; el.hidden = !p?.pin; const kept = p?.pin && spotAt(p); el.innerHTML = p?.pin ? `${kept ? `<b>${esc(kept.name)}</b>. ` : ''}Exact point: ${p.lat.toFixed(5)}, ${p.lon.toFixed(5)} <a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}">See it on the map</a>${kept ? '' : ` <button type="button" data-keep="${k}">Save this point</button>`}` : ''; const b = $('[data-keep]', el); if (b) b.onclick = () => keepSpot(k, el); } };
    const keepSpot = (k, el) => {
      const p = st[k], text = f.elements[k].value; el.innerHTML = '<label>Name for this point<input maxlength="60" autocomplete="off"></label><button type="button" class="main">Save point</button>'; const box = $('input', el); box.value = short(text) + (k === 'from' ? ' loading point' : ' unloading point');
      const save = guard(async () => { const name = box.value.trim(); if (!name) throw new Error('Type a name for this point.'); if (st[k] !== p) return pins(); await put('spots', { id: newId(), name, text, lat: p.lat, lon: p.lon }); pins(); toast('Point saved'); });
      $('button', el).onclick = save; box.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); save(); } }; box.focus(); box.select();
    };
    const show = () => {
      const all = st.routes || []; pins(); drawMap($('#map', f), st.from && st.to ? st.line : null, st.plazas, all, st.pick, choose);
      if (!st.from || !st.to || !st.line) { box.innerHTML = '<span class="mute">Choose both locations from the list to see the distance and tolls.</span>'; return; }
      const sel = all[st.pick], mid = all.length > 1 && apart(all, st.pick);
      box.innerHTML = `${all.length > 1 ? `<div class="rpick" role="group" aria-label="Choose the road"><p><b>Choose the road your lorry takes</b></p>${all.map((r, i) => `<button type="button" data-pick="${i}" aria-pressed="${r === sel}"><b>${r.label}</b><span>${r.km} km, ${r.plazas.length} ${r.plazas.length === 1 ? 'toll' : 'tolls'}</span>${r.via ? `<small>Through ${esc(r.via)}</small>` : ''}</button>`).join('')}</div>` : ''}${sel ? `<p class="fixroad">${sel.own ? 'This road and its tolls are saved for this journey, for every lorry. <button type="button" data-unfix>Remove saved road</button>' : '<button type="button" data-fix>Always use this road</button>'}</p>` : ''}<div class="answer"><b>${esc(f.km.value)} km</b><b id="tollnum"></b><b id="tollsum"></b></div>${real ? tollList(t) : st.plazas.length ? `<div class="tl">${st.plazas.map((p, i) => `<label for="toll-${i}" style="display:block;color:inherit">${i + 1}. ${esc(p.name)} <small>at ${p.atKm} km</small></label><input id="toll-${i}" type="number" inputmode="decimal" min="0" data-i="${i}" value="${esc(p.rate)}">`).join('')}</div>` : ''}<p class="mute" style="margin:6px 0">${real ? 'These are the real tolls from BlackBuck. To change them, use BlackBuck tolls on the Trips page.' : 'Toll amounts are estimates. After the trip, use BlackBuck tolls on the Trips page to put the real FASTag tolls. The map can miss some plazas.'}</p><a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&origin=${st.from.lat},${st.from.lon}&destination=${st.to.lat},${st.to.lon}${mid ? `&waypoints=${mid[1]},${mid[0]}` : ''}">Check in Google Maps</a><br><small class="mute">Road data © OpenStreetMap contributors</small>`;
      const fix = $('[data-fix]', box), unfix = $('[data-unfix]', box);
      if (fix) fix.onclick = guard(async () => { const old = pathFor(st.from, st.to), r = st.routes[st.pick], id = old?.id || newId(), { from, to } = st; await put('paths', { id, name: short(f.from.value) + ' to ' + short(f.to.value), from: { lat: from.lat, lon: from.lon }, to: { lat: to.lat, lon: to.lon }, km: n(f.km.value), line: r.line.flat(), plazas: st.plazas.map(({ edited, ...p }) => p) }); for (const x of st.routes) delete x.own; r.own = id; nameRoutes(st.routes); show(); totals(); toast('Road saved for this journey'); });
      if (unfix) unfix.onclick = guard(async () => { const id = st.routes[st.pick].own; if (!await ask('Stop offering this road for this journey? Saved trips do not change.', 'Remove')) return; await drop('paths', id); for (const x of st.routes) if (x.own === id) delete x.own; nameRoutes(st.routes); show(); totals(); toast('Saved road removed'); });
      box.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { choose(+b.dataset.pick); $(`[data-pick="${b.dataset.pick}"]`, box)?.focus(); });
      box.querySelectorAll('[data-i]').forEach(i => i.oninput = () => { const p = st.plazas[i.dataset.i]; p.rate = n(i.value); p.edited = true; st.tollManual = false; fill(); });
    };
    // Diesel follows the distance until litres or an amount is typed. Clearing a box makes it automatic again.
    let autoLitres = !old || (n(t.dieselLitres) > 0 ? n(t.dieselLitres) === Calc.litres(t.km, t.mileage) : !n(t.diesel));
    let autoDiesel = !old || !n(t.diesel) || n(t.dieselLitres) > 0 && n(t.diesel) === Calc.dieselCost(t.dieselLitres, t.dieselRate);
    const diesel = () => {
      const busy = document.activeElement, km = n(f.km.value), need = Calc.litres(km, f.mileage.value), rate = n(f.dieselRate.value);
      if (autoLitres && busy !== f.dieselLitres) f.dieselLitres.value = need || '';
      if (autoDiesel && busy !== f.diesel) f.diesel.value = Calc.dieselCost(f.dieselLitres.value, rate) || '';
      $('#dieselsum', f).textContent = need ? `Estimate, one way: ${km} km ÷ ${n(f.mileage.value)} = ${need} litres × ${rs(rate)} = ${rs(Calc.dieselCost(need, rate))}` : 'Choose both locations to see how much diesel is needed.';
    };
    const totals = () => {
      diesel();
      const o = Object.fromEntries(new FormData(f)); o.commissionCut = f.commissionCut.checked;
      $('#balance', f).value = Math.round(Calc.pending(o)).toLocaleString('en-IN'); $('#totals', f).innerHTML = num('Balance', rs(Calc.pending(o))) + num('Expenses', rs(Calc.tripCost(o))) + num('Profit', money(Calc.tripProfit(o)));
      const s = $('#tollsum', f); if (s) { s.textContent = rs(n(f.tollAmount.value)); $('#tollnum', f).textContent = n(f.tollCount.value) + (n(f.tollCount.value) === 1 ? ' toll' : ' tolls'); }
    };
    const fill = () => { if (st.plazas && !st.tollManual) { f.tollAmount.value = st.plazas.reduce((a, p) => a + n(p.rate), 0); f.tollCount.value = st.plazas.filter(p => n(p.rate) > 0).length; } totals(); };
    const rated = r => ({ ...r, plazas: r.plazas.map(p => { const k = findPlaza(p); return { ...p, name: k?.name || p.name, rate: k ? n(k.rate) : defaultToll() }; }) });
    const choose = i => {
      const r = st.routes?.[i]; if (!r || i === st.pick) return; const typed = (st.plazas || []).filter(p => p.edited);
      for (const p of r.plazas) { const same = typed.find(q => q.lat === p.lat && q.lon === p.lon); if (same) Object.assign(p, { rate: same.rate, edited: true }); }
      Object.assign(st, { pick: i, line: r.line, plazas: r.plazas }); f.km.value = r.km; if (!real) { f.tollCount.value = r.plazas.length; st.tollManual = false; } show(); fill();
    };
    // A saved trip keeps its own road and amounts. The other roads are only offered beside it.
    const offer = async () => {
      const { from, to, line } = st; try {
        const find = await router; await new Promise(r => setTimeout(r, 60)); if (line !== st.line || !f.isConnected || st.routes) return;
        const all = ways(find, from, to, rated), mine = { km: n(f.km.value), plazas: st.plazas || [], line }, i = all.findIndex(r => r.km === mine.km && r.plazas.length === mine.plazas.length);
        if (i >= 0) all[i] = { ...all[i], ...mine }; else { all.unshift(mine); all.length = Math.min(all.length, 3); } st.routes = nameRoutes(all); st.pick = Math.max(i, 0); show(); totals();
      } catch {}
    };
    const calc = async () => {
      if (!st.from || !st.to) return pins(); box.textContent = 'Finding the road, distance and tolls…'; const { from, to } = st;
      try {
        const find = await router; await new Promise(r => setTimeout(r, 30)); if (from !== st.from || to !== st.to || !f.isConnected) return;
        const all = ways(find, from, to, rated), r = all[0]; if (!r) throw new Error('none');
        Object.assign(st, { routes: nameRoutes(all), pick: 0, line: r.line, plazas: r.plazas });
        f.km.value = r.km; if (!real) { f.tollCount.value = st.plazas.length; st.tollManual = false; } show(); fill();
      } catch { box.innerHTML = '<span class="neg">Could not work out this road. Type the distance and tolls below.</span>'; }
    };
    for (const k of ['from', 'to']) {
      const i = f.elements[k], opts = $(`[data-k=${k}]`, f); let wait, pasted = false;
      const draw = (list, note) => {
        opts.innerHTML = list.map((p, x) => { if (p.saved) return `<button type="button" class="mine" data-x="${x}"><b>${esc(p.name)}</b><span class="mute">${esc(p.text)}</span><small>Saved point</small></button>`; const t = placeText(p), rest = t.slice(p.name.length); return `<button type="button" data-x="${x}">${esc(p.name)}<span class="mute">${esc(rest)}</span></button>`; }).join('') + (note ? `<button type="button" disabled>${note}</button>` : '');
        const take = async p => {
          const spot = { lat: p.lat, lon: p.lon, ...(p.point && { pin: true }) }; clearTimeout(wait); i.value = placeText(p); st[k] = spot; opts.hidden = true; i.blur(); calc();
          if (p.online && !p.district) { const was = i.value; try { await describe(p); if (st[k] === spot && i.value === was) i.value = placeText(p); } catch {} }
        };
        opts.querySelectorAll('[data-x]').forEach(b => b.onclick = () => take(list[b.dataset.x])); return take;
      };
      if (k === 'from') i.addEventListener('focus', () => { if (i.value || !db.spots.length) return; opts.hidden = false; draw(savedSpots('')); });
      i.addEventListener('paste', () => { pasted = true; setTimeout(() => { pasted = false; }); });
      i.oninput = e => {
        if (st[k]) { st[k] = st.line = st.plazas = st.routes = null; f.km.value = ''; if (!real) { f.tollCount.value = f.tollAmount.value = ''; st.tollManual = false; } show(); }
        const q = i.value.trim(); opts.hidden = q.length < 2; if (!q && k === 'from' && db.spots.length) { clearTimeout(wait); opts.hidden = false; draw(savedSpots('')); } if (q.length < 2) return;
        clearTimeout(wait); const point = mapPoint(q), link = mapLink(q); if (point) { const take = draw([point]); if (link || pasted || e?.inputType === 'insertFromPaste') take(point); return; } // pasted: used at once
        const code = plusCode(q);
        if (code) { // a short plus code needs its town
          const town = q.slice(q.toUpperCase().indexOf(code) + code.length).replace(/^[\s,]+/, '').split(',')[0].trim(); if (town.length < 3) return draw([], 'Type the town name after this code, like ' + esc(code) + ' Kallur.');
          draw([], 'Finding ' + esc(town) + '…');
          wait = setTimeout(async () => { let more = []; try { more = await villages(town); } catch {} if (i.value.trim() !== q || st[k]) return; const seen = [...more, ...places(town)].filter((p, x, a) => a.findIndex(o => near(o, p)) === x).slice(0, 8); draw(seen.map(p => { const [lat, lon] = nearCode(code, p); return { ...pinAt(lat, lon), name: p.name, mandal: p.mandal || p.state || '', region: p.region || '' }; }), seen.length ? '' : 'Town not found. Try another spelling.'); }, 400); return;
        }
        if (link || /^https?:/i.test(q)) {
          const byHand = name => { opts.innerHTML = `<div class="linkhelp"><b>One more step for this link</b><p>${name ? 'It is for <b>' + esc(name) + '</b>, but Google hides the exact point of a named place.' : 'The exact point is hidden inside it.'}</p>${link ? `<a class="btn" target="_blank" rel="noopener" href="${esc(link)}">Open the link</a>` : ''}<p><b>On the phone:</b> hold your finger on the red pin. Copy the numbers, like 17.2001, 80.5473.</p><p><b>On the computer:</b> copy the long address at the top of the map page.</p><p>Then paste it in this box.</p></div>`; };
          if (!link || /apple/i.test(link)) return byHand();
          const take = draw([], 'Opening the link to find the exact point…');
          wait = setTimeout(async () => { let p = null; try { p = await openShort(link.replace(/^http:/i, 'https:')); } catch {} if (i.value.trim() !== q || st[k] || !f.isConnected) return; p?.point ? take(p) : byHand(p?.name); }, 300); return;
        }
        const own = places(q), mine = savedSpots(q); draw([...mine, ...own.filter(o => o.city)], 'Searching villages…');
        wait = setTimeout(async () => {
          let more = [], bad = false; try { more = await villages(q); } catch { bad = true; } if (i.value.trim() !== q || st[k]) return;
          const rest = own.filter(o => { const same = more.find(m => stem(m.name) === stem(o.name) && near(m, o)); if (same) same.district = (o.state || '').split(', ').slice(0, -1).join(', '); return !same; });
          const big = rest.filter(o => o.city), small = rest.filter(o => !o.city), list = [...mine, ...big, ...more.slice(0, 10), ...small].slice(0, 12);
          draw(list, bad ? (list.length ? '' : 'No town found. Check the internet, or try the nearest bigger town.') : list.length ? '' : 'Not found. Try another spelling, or paste the numbers from Google Maps (hold your finger on the place to see them).');
        }, 400);
      };
      i.closest('.pick').addEventListener('focusout', () => setTimeout(() => { if (!i.closest('.pick')?.contains(document.activeElement) && !$('.linkhelp', opts)) opts.hidden = true; }, 250));
    }
    for (const k of ['tons', 'tonPrice']) f.elements[k].addEventListener('input', () => { const a = n(f.tons.value) * n(f.tonPrice.value); if (a > 0) f.freight.value = Math.round(a); }); // the total can still be typed by hand
    f.tollAmount.addEventListener('input', () => { st.tollManual = true; });
    f.addEventListener('input', e => { if (e.target === f.dieselLitres) autoLitres = f.dieselLitres.value === ''; if (e.target === f.diesel) autoDiesel = f.diesel.value === ''; });
    f.addEventListener('focusout', e => { if (e.target === f.dieselLitres || e.target === f.diesel) setTimeout(() => { if (f.isConnected) totals(); }); });
    // Driver commission follows the load price until another amount is typed. Clearing the box makes it automatic again.
    let autoCommission = !old || n(t.driverCommission) > 0 && n(t.driverCommission) === Calc.driverCommission(t.freight);
    f.addEventListener('input', e => {
      if (e.target === f.driverCommission) autoCommission = f.driverCommission.value === '';
      else if (autoCommission && [f.tons, f.tonPrice, f.freight].includes(e.target)) f.driverCommission.value = Calc.driverCommission(f.freight.value) || '';
    });
    f.addEventListener('input', totals); f.commissionCut.onchange = totals;
    const usualOf = () => db.vehicles.find(v => v.id === f.vehicleId.value)?.driver || ''; let usual = usualOf(); if (!old && !f.driver.value) f.driver.value = usual;
    f.vehicleId.addEventListener('change', () => { const next = usualOf(); if (!f.driver.value || f.driver.value === usual) f.driver.value = next; usual = next; });
    // Rounds of the chosen lorry, newest first, so a load saved on its own can join one.
    const rounds = want => {
      const own = [...new Set(db.trips.filter(x => x.vehicleId === f.vehicleId.value && x.id !== t.id).sort((a, b) => b.date.localeCompare(a.date)).map(roundId))], list = own.filter((k, i) => i < 8 || k === want);
      f.round.innerHTML = opt('', 'A separate trip', '') + list.map(k => { const l = loadsOf(k).filter(x => x.id !== t.id); return opt(k, 'Same round as ' + stops(l).join(', ') + ' (' + dmy(l[0].date) + ')', want); }).join('');
    };
    rounds(old || next ? roundId(t) : ''); f.vehicleId.addEventListener('change', () => rounds(f.round.value));
    if (next?.from) f.from.onfocus = () => f.from.select(); // typing replaces the filled-in place
    transportPicker(f); show(); totals(); if (st.from && st.to) { if (!st.line) calc(); else if (!st.routes) offer(); } return f;
  },
  async paid(id) { const t = db.trips.find(x => x.id === id), p = Calc.pending(t); if (await ask(`Mark ${rs(p)} as received for ${short(t.from)} to ${short(t.to)}?`, 'Received')) { await put('trips', { ...t, received: n(t.received) + p }); render(); toast('Balance marked as received'); } },
  async delplaza(id) { if (await ask('Remove this saved toll rate?', 'Remove')) { await drop('plazas', id); render(); } },
  async csv() {
    const s = Calc.summary(pick(db.trips), pick(db.expenses)), rows = [['TRIPS'], ['Load date', 'Unload date', 'Lorry', 'Driver', 'Load location', 'Unload location', 'Km', 'Tolls', 'Material', 'Transport', 'Transport number', 'Party', 'Party number', 'Unload person', 'Unload number', 'Tons', 'Price per ton', 'Load price', 'Advance', 'Balance received', 'Balance pending', 'Diesel litres', 'Diesel price per litre', 'Fuel', 'Toll amount', 'Transport office commission', 'Driver commission', 'Loading', 'Unloading', 'Other costs', 'Total cost', 'Profit'],
      ...pick(db.trips).map(t => [dmy(t.date), dmy(t.unloadDate), vname(t.vehicleId), t.driver, t.from, t.to, t.km, t.tollCount, t.material, t.transportName, t.transportPhone, t.partyName, t.partyPhone, t.unloadName, t.unloadPhone, t.tons, t.tonPrice, t.freight, t.advance, t.received, Calc.pending(t), t.dieselLitres, t.dieselRate, t.diesel, t.tollAmount, t.transportCommission, t.driverCommission, t.loadingCost, t.unloadingCost, t.otherCost, Calc.tripCost(t), Calc.tripProfit(t)]),
      [], ['MAINTENANCE, LOAN EMI AND DRIVERS'], ['Date', 'Lorry', 'Type', 'Shop', 'Phone', 'Details', 'Valid until', 'Amount'], ...pick(db.expenses).map(e => [dmy(e.date), vname(e.vehicleId), e.category, e.shop, e.shopPhone, e.note, dmy(e.validUntil), e.amount]), [], ['Total income', s.income], ['Total expenses', s.totalCost], ['Net profit', s.profit]];
    await saveCsv(`BGK-Apex-${today()}.csv`, rows);
  },
};
$('#main').addEventListener('click', guard(async e => { const b = e.target.closest('[data-do]') || !e.target.closest('a') && !String(getSelection()) && e.target.closest('.rhead,.tinfo')?.querySelector('.fold'); if (b) await actions[b.dataset.do](b.dataset.id); }));
$('#main').addEventListener('change', e => { const v = e.target.value, trips = view() === 'trips'; if (e.target.id === 'recmonth') { recMonth = v; render(); } if (e.target.id === 'reclorry') { recLorry = v; render(); } if (e.target.id === 'period') { if (trips) tripPeriod = v; else period = v; render(); } if (e.target.id === 'lorry') { if (trips) tripLorry = v; else lorry = v; render(); } });
$('#main').addEventListener('submit', guard(async e => { e.preventDefault(); await put('settings', { id: 'main', defaultToll: Number($('#deftoll').value) }); toast('Saved'); }));
addEventListener('hashchange', () => { render(); scrollTo(0, 0); });

// The highway map loads once; the phone keeps it for later visits.
router = (async () => {
  const [r, t] = await Promise.all(['roads.json', 'towns.json'].map(async u => { const x = await fetch(u); if (!x.ok) throw new Error(u); return x.json(); }));
  towns = t.map(([name, state, lat, lon, city]) => ({ name, state, lat, lon, city }));
  const find = makeRouter(r); roads = find; return find;
})(); router.catch(() => toast('The road map did not load. Close and open the app again.'));

// An unfinished form comes back if the page updates while it is open.
const hot = window.claude?.hot; let restore = null;
hot?.snapshot?.(() => editing ? { kind: editing.kind, id: editing.id, vals: [...editing.f.querySelectorAll('[name]')].map(i => [i.name, i.type === 'checkbox' ? i.checked : i.value]), ...editing.extra() } : null);
function reopen() { const s = restore; restore = null; if (!s?.kind) return; const f = actions[s.kind](s.id, s.st); for (const [k, v] of s.vals) { const i = f.elements[k]; if (i) i.type === 'checkbox' ? i.checked = v : i.value = v; } f.dispatchEvent(new Event('input')); }
async function start(data) {
  restore = data; const wait = setTimeout(() => { if (!loaded) $('#main').innerHTML = '<p class="empty">Your records are taking long to open. Check the internet and that you are signed in with your own account.</p>'; }, 12000);
  store = await window.claude?.use('db');
  if (!store) { clearTimeout(wait); $('#main').innerHTML = '<p class="empty">Sign in with your own account to open your records.</p>'; return; }
  const got = new Set();
  for (const c of COLS) store.collection(c).onSnapshot(s => {
    db[c] = s.docs.map(d => ({ ...d.data(), id: d.id })); if (!s.metadata?.fromCache || s.docs.length) got.add(c);
    if (got.size === COLS.length || !s.metadata?.fromCache && COLS.every(x => got.has(x))) { clearTimeout(wait); const first = !loaded; loaded = true; if (!document.activeElement?.closest('#main input, #main select')) render(); if (first) reopen(); }
  }, e => toast(problem(e)));
}
bbListen();
hot?.ready ? hot.ready(start) : start(null);
