// The Transports page: owner name, number, company and location. Uses the helpers in app.js.
// transports: { company, owner, phone, phone2, place, note }. A trip keeps its own copy of the name and number.
const digits = v => String(v || '').replace(/\D/g, '');
const tLabel = t => [t.owner, t.company].filter(Boolean).join(', ');
const same = (a, b) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
// A listed transport for a name typed in a trip: the full label, or an owner or company name that only one entry has.
function findTransport(name) {
  const full = db.transports.filter(t => same(tLabel(t), name)); if (full.length) return full.length === 1 ? full[0] : null;
  const part = db.transports.filter(t => same(t.owner, name) || same(t.company, name)); return part.length === 1 ? part[0] : null;
}
// Transports typed in trips that are not in the list yet.
function newTransports() {
  const seen = new Map();
  for (const t of db.trips) {
    const name = (t.transportName || '').trim(), tel = digits(t.transportPhone).slice(-10); if (!name) continue;
    if (db.transports.some(x => same(tLabel(x), name) || same(x.owner, name) || same(x.company, name) || tel && [x.phone, x.phone2].some(p => digits(p).slice(-10) === tel))) continue;
    const key = name.toLowerCase(); if (!seen.has(key) || !seen.get(key).phone) seen.set(key, { id: t.id, name, phone: t.transportPhone || '', route: short(t.from) + ' to ' + short(t.to), all: [t.from, t.to].join(' ') });
  }
  return [...seen.values()];
}

let tQuery = ''; // the search stays while you add or edit
function transportsView() {
  const list = [...db.transports].sort((a, b) => (a.company || a.owner).localeCompare(b.company || b.owner)), extra = newTransports();
  const words = (...v) => esc(v.filter(Boolean).join(' ').toLowerCase()), find = t => words(t.company, t.owner, t.place, t.phone, t.phone2, digits(t.phone), digits(t.phone2), t.note), tel = t => [t.phone, t.phone2].filter(Boolean).map(phone).join('<br>');
  const edit = t => `<button data-do="transport" data-id="${esc(t.id)}">Edit</button>`;
  return `${pageTop('Transports', list.length ? `${list.length} saved` : 'Companies, owners and numbers', '', '<button class="main" data-do="transport">Add transport</button>')}
<div class="tsearch"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.500"/><path d="M16 16l5 5"/></svg><input id="tfind" type="search" value="${esc(tQuery)}" placeholder="Search company, owner, number or location" aria-label="Search transports" autocomplete="off"></div><p id="tcount" class="mute" role="status" hidden></p>
${extra.length ? `<section class="panel"><h3>From your trips, not in this list yet</h3>${extra.map(x => `<div class="row tnew" data-find="${words(x.name, x.phone, digits(x.phone), x.all)}"><span>${esc(x.name)} ${phone(x.phone)}<small class="mute">Trip: ${esc(x.route)}</small></span><button data-do="transport" data-id="trip|${esc(x.id)}">Add to list</button></div>`).join('')}</section>` : ''}
${!list.length ? blank('transports', 'No transports yet', 'Save the company, owner, number and location. They then fill in by themselves in your trips.', 'transport', 'Add transport', 'tempty')
    : wide.matches ? `<section class="panel"><table class="grid"><thead><tr><th>Transport company</th><th>Owner</th><th>Number</th><th>Location</th><th>Notes</th><th></th></tr></thead><tbody>${list.map(t => `<tr data-find="${find(t)}"><td><b>${esc(t.company)}</b></td><td>${esc(t.owner)}</td><td>${tel(t)}</td><td>${esc(t.place)}</td><td>${esc(t.note)}</td><td><div class="row end">${edit(t)}</div></td></tr>`).join('')}</tbody></table></section>`
    : list.map(t => `<article class="item" data-find="${find(t)}"><div class="row"><b>${esc(t.company || t.owner)}</b>${edit(t)}</div>${t.company && t.owner ? `<div>${esc(t.owner)}</div>` : ''}<div>${tel(t)}</div><div class="mute">${esc([t.place, t.note].filter(Boolean).join(' · '))}</div></article>`).join('')}
<p class="empty" id="tnone" hidden>No transport matches this search.</p>`;
}

function findNow() {
  const box = document.getElementById('tfind'); if (!box) return; tQuery = box.value;
  const words = tQuery.toLowerCase().split(/\s+/).filter(Boolean), rows = [...document.querySelectorAll('[data-find]')]; let shown = 0;
  rows.forEach(x => { x.hidden = !words.every(w => x.dataset.find.includes(w)); if (!x.hidden) shown++; });
  document.querySelectorAll('main .panel').forEach(p => { p.hidden = !!p.querySelector('[data-find]') && !p.querySelector('[data-find]:not([hidden])'); });
  const c = document.getElementById('tcount'); c.hidden = !words.length || !shown; c.textContent = shown + (shown === 1 ? ' transport found' : ' transports found');
  document.getElementById('tnone').hidden = !words.length || shown > 0; const none = document.getElementById('tempty'); if (none) none.hidden = words.length > 0;
}
document.getElementById('main').addEventListener('input', e => { if (e.target.id === 'tfind') findNow(); });

const transportActions = {
  transport(id) {
    const old = db.transports.find(t => t.id === id), trip = String(id || '').startsWith('trip|') && db.trips.find(t => t.id === id.slice(5));
    const t = old || { id: newId(), owner: trip ? trip.transportName : '', phone: trip ? trip.transportPhone : '' };
    return form('transport', 'transports', t, old, `<h2>${old ? 'Edit' : 'Add'} transport</h2><fieldset>${inp(t, 'company', 'Transport company name')}${inp(t, 'owner', 'Owner name')}${inp(t, 'phone', 'Number', 'tel')}${inp(t, 'phone2', 'Second number', 'tel')}${inp(t, 'place', 'Location', 'text', 'placeholder="Town or area"')}${inp(t, 'note', 'Notes')}</fieldset>${foot(old)}`, 'transport', o => {
      for (const k of ['company', 'owner', 'phone', 'phone2', 'place', 'note']) o[k] = String(o[k] || '').trim();
      if (!o.company && !o.owner) throw new Error('Enter the company name or the owner name.');
      for (const k of ['phone', 'phone2']) if (o[k] && digits(o[k]).length < 10) throw new Error(`The number ${o[k]} has only ${digits(o[k]).length} digits. Check it.`);
      return o;
    });
  },
};

// In the trip form: suggest names from the list and fill in the number.
function transportPicker(f) {
  let filled = '';
  f.transportName.addEventListener('input', () => {
    const t = findTransport(f.transportName.value); if (!t?.phone) return;
    if (!f.transportPhone.value || f.transportPhone.value === filled) { f.transportPhone.value = t.phone; filled = t.phone; }
  });
}
const transportOptions = () => `<datalist id="tlist">${db.transports.map(t => `<option value="${esc(tLabel(t))}">${esc([t.place, t.phone].filter(Boolean).join(' '))}</option>`).join('')}</datalist>`;
