// Real FASTag tolls: the text of one lorry's FASTag page on BlackBuck is pasted here, and each toll goes to a load.
// A load keeps its tolls in `fastag`: [{ at: '2026-12-24T17:34', name, amount }]. Its toll amount is then their total.
const FASTAG = 'https://blackbuck.com/boss/fastag';
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const tollKey = x => x.at + '|' + n(x.amount), tollSum = a => a.reduce((s, x) => s + n(x.amount), 0);
function readTolls(text) {
  const s = String(text || '').replace(/\s+/g, ' ').replace(/^.*CLOSING BALANCE/i, ''), out = new Map(); let other = 0;
  for (const m of s.matchAll(/(.*?) ?(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4}),? (\d{1,2}):(\d{2}) ?([AP])M (Debit|Credit) ₹ ?(-?[\d,.]+)(?: ₹ ?-?[\d,.]+){0,2}/gi)) {
    const mo = MONTHS.indexOf(m[3].toLowerCase()) + 1; if (!mo) continue; if (/credit/i.test(m[8])) { other++; continue; }
    const two = v => String(v).padStart(2, '0'), h = m[5] % 12 + (/p/i.test(m[7]) ? 12 : 0), x = { at: `${m[4]}-${two(mo)}-${two(m[2])}T${two(h)}:${m[6]}`, name: m[1].trim().slice(-60) || 'Toll', amount: Number(m[9].replace(/,/g, '')) };
    if (x.amount > 0) out.set(tollKey(x), x);
  }
  return { tolls: [...out.values()].sort((a, b) => a.at.localeCompare(b.at)), other };
}
const plainNo = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const lorryIn = text => { const head = plainNo(String(text).split(/TRANSACTION/i)[0].slice(-3000)); return lorries().find(v => v.number && head.includes(plainNo(v.number)))?.id; };
const lorryLoads = id => db.trips.filter(t => t.vehicleId === id).sort((a, b) => a.date.localeCompare(b.date) || n(a.added) - n(b.added));
// Loads that were on the road on this day. On a day when one load ends and the next begins there are two.
function loadsOn(loads, day) { return loads.filter((t, i) => { const later = loads.slice(i + 1).find(x => x.date > t.date); return t.date <= day && (t.unloadDate ? day <= t.unloadDate : !later || day <= later.date); }); }
const when = at => { const [d, t] = at.split('T'), h = Number(t.slice(0, 2)); return `${dmy(d)}, ${h % 12 || 12}:${t.slice(3)} ${h < 12 ? 'AM' : 'PM'}`; };
const loadName = t => `${short(t.from)} to ${short(t.to)}, ${dmy(t.date)}`;
const tollNote = t => t.fastag?.length ? (t.unloadDate && t.unloadDate <= today() ? ' from BlackBuck' : ' from BlackBuck so far') : n(t.tollAmount) && !t.tollManual ? ' estimate' : '';
const tollList = t => `<ul class="bbl">${t.fastag.map(x => `<li><span>${esc(x.name)}<small>${when(x.at)}</small></span><b>${rs(n(x.amount))}</b></li>`).join('')}</ul>`;
const tollActions = {
  bbtolls() {
    let found = [], place = new Map();
    dlg.innerHTML = `<form class="bbt"><h2>BlackBuck tolls</h2><p>Put the real FASTag tolls on your trips.</p>
<ol class="steps"><li><a target="_blank" rel="noopener noreferrer" href="${FASTAG}">Open BlackBuck</a>, click <b>FASTag</b>, then click the lorry number.</li><li>Press <b>Ctrl + A</b>, then <b>Ctrl + C</b>, to copy that page. On the phone, use Select All and Copy.</li><li>Paste it in this box.</li></ol>
<label>Paste the BlackBuck page here<textarea id="bbtext" rows="4" autocomplete="off" spellcheck="false"></textarea></label><div class="bblorry">${lorrySel(tripLorry || lorries()[0]?.id)}</div><div id="bbout" aria-live="polite"></div>
<div class="foot"><div class="row"><button type="button" data-act="cancel">Cancel</button><button class="main" disabled>Save tolls</button></div></div></form>`;
    const f = $('form', dlg), box = $('#bbtext', f), out = $('#bbout', f), pickL = f.elements.vehicleId, save = $('button.main', f);
    const close = () => { dlg.close(); dlg.innerHTML = ''; render(); };
    const totals = () => { const loads = lorryLoads(pickL.value); $('#bbsum', f).innerHTML = loads.map(t => { const a = found.filter(x => place.get(tollKey(x)) === t.id); return a.length ? `<div><span>${esc(loadName(t))}<small>${a.length} ${a.length === 1 ? 'toll' : 'tolls'}, now ${rs(n(t.tollAmount))}${t.fastag?.length || t.tollManual ? '' : ' estimate'}</small></span><b>${rs(tollSum(a))}</b></div>` : ''; }).join(''); };
    const show = () => {
      const { tolls } = readTolls(box.value), loads = lorryLoads(pickL.value); found = []; place = new Map(); save.disabled = true; out.innerHTML = '';
      if (!box.value.trim()) return;
      if (/\bLedger\b/i.test(box.value.split(/TRANSACTION/i)[0].slice(-300)) && !lorryIn(box.value)) { out.innerHTML = '<p class="neg">This is the list for all lorries together. In BlackBuck, click one lorry number, then copy that page.</p>'; return; }
      if (!tolls.length) { out.innerHTML = '<p class="neg">No tolls found in this text. Copy the whole page that opens after you click the lorry number.</p>'; return; }
      if (!loads.length) { out.innerHTML = `<p class="neg">${esc(vname(pickL.value))} has no trips yet. Add the trip first.</p>`; return; }
      found = tolls.filter(x => x.at.slice(0, 10) >= loads[0].date); const early = tolls.length - found.length;
      const check = new Set(); for (const x of found) { const k = tollKey(x), had = loads.find(t => t.fastag?.some(y => tollKey(y) === k)), can = loadsOn(loads, x.at.slice(0, 10)); place.set(k, had?.id || can[0]?.id || ''); if (!had && can.length > 1) check.add(k); }
      out.innerHTML = `${early ? `<p class="mute">${early} older ${early === 1 ? 'toll is' : 'tolls are'} from before your first trip, so ${early === 1 ? 'it is' : 'they are'} left out.</p>` : ''}${found.length ? `${check.size ? `<p class="bbwarn">On some days two loads are possible. Check the ${check.size === 1 ? 'toll' : check.size + ' tolls'} marked in yellow.</p>` : ''}<ul class="bbrows">${found.map((x, i) => `<li class="${check.has(tollKey(x)) ? 'chk2' : ''}"><span>${esc(x.name)}<small>${when(x.at)}</small></span><b>${rs(x.amount)}</b><select data-t="${i}" aria-label="Load for ${esc(x.name)}, ${when(x.at)}">${loads.map(t => opt(t.id, loadName(t), place.get(tollKey(x)))).join('')}${opt('', 'Not for a trip', place.get(tollKey(x)))}</select></li>`).join('')}</ul><div id="bbsum" class="bbsum"></div>` : ''}`;
      if (found.length) { totals(); save.disabled = false; }
      out.querySelectorAll('[data-t]').forEach(s => s.onchange = () => { place.set(tollKey(found[s.dataset.t]), s.value); s.closest('li').classList.remove('chk2'); totals(); });
    };
    box.oninput = () => { const id = lorryIn(box.value); if (id) pickL.value = id; show(); }; pickL.onchange = () => { const id = lorryIn(box.value); if (id && id !== pickL.value) { pickL.value = id; toast('This page is for ' + vname(id)); } show(); };
    $('[data-act=cancel]', f).onclick = close; dlg.oncancel = e => { e.preventDefault(); close(); };
    f.onsubmit = guard(async e => {
      e.preventDefault(); save.disabled = true; save.textContent = 'Saving'; const pasted = new Set(found.map(tollKey)); let count = 0;
      try {
        for (const t of lorryLoads(pickL.value)) {
          const was = t.fastag || [], now = [...was.filter(x => !pasted.has(tollKey(x))), ...found.filter(x => place.get(tollKey(x)) === t.id)].sort((a, b) => a.at.localeCompare(b.at));
          if (!was.length && !now.length || JSON.stringify(was) === JSON.stringify(now) && n(t.tollAmount) === tollSum(now)) continue;
          // When its last real toll is taken away, a load goes back to the estimate.
          const est = (t.plazas || []).filter(p => n(p.rate) > 0);
          await put('trips', now.length ? { ...t, fastag: now, tollAmount: tollSum(now), tollCount: now.length, tollManual: true } : { ...t, fastag: [], tollAmount: est.reduce((a, p) => a + n(p.rate), 0), tollCount: est.length, tollManual: false }); count++;
        }
      } finally { save.disabled = false; save.textContent = 'Save tolls'; }
      close(); toast(count ? 'Tolls saved' : 'These tolls were already saved');
    });
    editing = null; if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; box.focus();
  },
};
