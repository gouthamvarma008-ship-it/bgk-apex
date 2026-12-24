// Receipts page: every trip's loading receipt, unloading receipt and fuel slips, to view, download or show for GST.
let recMonth = 'all', recLorry = '';
const recTrips = () => db.trips.filter(t => (recMonth === 'all' || t.date.startsWith(recMonth)) && (!recLorry || t.vehicleId === recLorry)).sort((a, b) => b.date.localeCompare(a.date));

function receiptsView() {
  const months = [...new Set(db.trips.map(t => t.date.slice(0, 7)))].sort().reverse(); if (recMonth !== 'all' && !months.includes(recMonth)) recMonth = 'all';
  const list = recTrips(), files = list.reduce((a, t) => a + (t.files?.length || 0), 0), missing = list.reduce((a, t) => a + TRIPDOCS.filter(([k]) => !tripDocs(t, k).length).length, 0);
  const cell = (t, [k, name]) => {
    const own = (t.files || []).map((x, i) => [x, i]).filter(([x]) => docOf(x) === k);
    return `<div class="rdoc"><h4>${name}${own.length > 1 ? 's' : ''}</h4>${own.map(([, i], no) => { const ref = esc('trips/' + t.id + '/' + i), nr = own.length > 1 ? ' ' + (no + 1) : ''; return `<div class="rbtns"><button data-do="look" data-id="${ref}" aria-label="View ${name}${nr}">View${nr}</button><button data-do="download" data-id="${ref}" aria-label="Download ${name}${nr}">Download</button></div>`; }).join('') || `<div class="rbtns"><span class="mute">Not added</span><button class="quiet" data-do="slip" data-id="${esc(t.id)}|${k}" aria-label="Add ${name}">Add</button></div>`}${k === 'fuel' && own.length ? `<div class="rbtns"><button class="quiet more" data-do="slip" data-id="${esc(t.id)}|fuel">Add more fuel slips</button></div>` : ''}</div>`;
  };
  return `<section class="ttop"><div class="htop"><div><h2>Receipts</h2><p>${files} ${files === 1 ? 'receipt' : 'receipts'}${missing ? `, ${missing} not added` : ''}</p></div>
<div class="filters"><select id="recmonth" aria-label="Month">${opt('all', 'All months', recMonth)}${months.map(m => opt(m, monthName(m), recMonth)).join('')}</select><select id="reclorry" aria-label="Lorry">${opt('', 'All lorries', recLorry)}${lorries().map(v => opt(v.id, v.number || v.name, recLorry)).join('')}</select></div>
${files ? '<button class="main" data-do="recall">Download all</button>' : ''}</div></section>
${list.length ? `<ul class="rlist">${list.map(t => `<li><div class="rtrip"><p class="when">${plate(t.vehicleId)}<span>${dmy(t.date)}</span></p><h3>${esc(short(t.from))} to ${esc(short(t.to))}</h3></div>${TRIPDOCS.map(d => cell(t, d)).join('')}</li>`).join('')}</ul>` : blank('receipts', db.trips.length ? 'No trips for this month and lorry' : 'No receipts yet', db.trips.length ? 'Choose another month or lorry above.' : 'Add a trip first. Then add its loading receipt, unloading receipt and fuel slips.', db.trips.length ? '' : 'trip', 'Add trip')}`;
}

// A plain ZIP file (no compression: photos and PDFs are already small), so all receipts come in one download.
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function zip(files) {
  const parts = [], index = []; let at = 0, size = 0; const d = new Date(), time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, day = d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate();
  for (const { name, bytes } of files) {
    let crc = -1; for (const b of bytes) crc = CRC[(crc ^ b) & 255] ^ (crc >>> 8); crc = (crc ^ -1) >>> 0; const nm = new TextEncoder().encode(name);
    const head = central => { const h = new DataView(new ArrayBuffer(central ? 46 : 30)); let p = 0; const w = (v, k) => { k === 4 ? h.setUint32(p, v, true) : h.setUint16(p, v, true); p += k; };
      w(central ? 0x02014b50 : 0x04034b50, 4); if (central) w(20, 2); w(20, 2); w(0x800, 2); w(0, 2); w(time, 2); w(day, 2); w(crc, 4); w(bytes.length, 4); w(bytes.length, 4); w(nm.length, 2); w(0, 2); if (central) { w(0, 2); w(0, 2); w(0, 2); w(0, 4); w(at, 4); } return h; };
    index.push(head(true), nm); size += 46 + nm.length; parts.push(head(false), nm, bytes); at += 30 + nm.length + bytes.length;
  }
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
  return new Blob([...parts, ...index, e], { type: 'application/zip' });
}

const receiptActions = {
  async recall() {
    const all = recTrips().flatMap(t => (t.files || []).map((x, i) => fileFor('trips/' + t.id + '/' + i))), b = $('[data-do=recall]'), used = new Set(), out = [];
    if (!all.length || b.disabled) return; b.disabled = true;
    try {
      for (const f of all) { b.textContent = `Getting ${out.length + 1} of ${all.length}`; let name = f.name, k = 2; while (used.has(name)) name = f.name.replace(/(\.\w+)$/, ` (${k++})$1`); used.add(name); out.push({ name, bytes: new Uint8Array(await (await fileBlob(f.x)).arrayBuffer()) }); }
      saveBlob(zip(out), ['Trip receipts', recMonth === 'all' ? '' : monthName(recMonth), recLorry && vname(recLorry)].filter(Boolean).join(' ') + '.zip');
    } finally { if (b.isConnected) { b.disabled = false; b.textContent = 'Download all'; } }
  },
};
