// Company files: GST, PAN, labour licence, Udyam and anything else the company needs to keep.
const COMPANY = ['GST certificate', 'Company PAN card', 'Labour licence', 'Udyam certificate'];
const companyFile = k => db.company.find(c => c.kind === k);

function companyView() {
  const others = db.company.filter(c => !COMPANY.includes(c.kind)).sort((a, b) => a.kind.localeCompare(b.kind));
  const row = (k, c) => {
    const files = c?.files || [], label = files.length ? files[0].type === 'application/pdf' ? 'PDF' : 'Photo' : '';
    const dates = c ? [c.to ? status(c.to) + ' <span>Valid until ' + dmy(c.to) + '</span>' : '', c.from ? '<span>From ' + dmy(c.from) + '</span>' : '', c.note ? '<span>' + esc(c.note) + '</span>' : ''].filter(Boolean).join('') : '';
    return `<li class="${c ? '' : 'none'}"><div class="sheet ${label ? 'has' : ''}" aria-hidden="true">${label}</div>
<div class="cinfo"><h3>${esc(k)}</h3>${c?.number ? `<p class="cnum">${esc(c.number)}</p>` : c ? '' : '<p class="mute">Not added yet</p>'}${dates ? `<p class="cdates">${dates}</p>` : ''}</div>
<div class="cacts">${files.map((x, i) => { const ref = esc('company/' + c.id + '/' + i), no = files.length > 1 ? ' ' + (i + 1) : ''; return `<span><button data-do="look" data-id="${ref}" aria-label="View ${esc(k)}${no}">View${no}</button><button data-do="download" data-id="${ref}" aria-label="Download ${esc(k)}${no}">Download${no}</button><button class="del" data-do="cutfile" data-id="${ref}" aria-label="Delete ${esc(k)}${no}">Delete${no}</button></span>`; }).join('')}<span><button class="${files.length ? 'quiet' : 'main'}" data-do="company" data-id="${esc(c ? c.id : 'new|' + k)}" aria-label="${c ? 'Edit' : 'Add'} ${esc(k)}">${c ? files.length ? 'Edit' : 'Add file' : 'Add'}</button></span></div></li>`;
  };
  const all = [...COMPANY.map(k => [k, companyFile(k)]), ...others.map(c => [c.kind, c])], saved = all.filter(x => x[1]?.files?.length).length;
  return `<section class="ttop ctop"><div class="htop"><div><h2>Company files</h2><p>${saved} of ${all.length} files added</p></div><button class="main" data-do="company">Add other file</button></div></section><ul class="cfiles">${all.map(x => row(...x)).join('')}</ul>`;
}

function companyPanel() { // for the Profit page: company files that end within 30 days
  const list = db.company.filter(c => c.to && daysTo(c.to) <= 30).sort((a, b) => a.to.localeCompare(b.to));
  return list.length ? `<section class="panel"><h3>Company files to renew</h3><table>${list.map(c => `<tr><td>${esc(c.kind)}</td><td class="r">${dueText(c.to)}</td></tr>`).join('')}</table></section>` : '';
}

const companyActions = {
  company(id) {
    const old = db.company.find(c => c.id === id), fixed = old ? COMPANY.includes(old.kind) && old.kind : String(id || '').startsWith('new|') && id.slice(4);
    const c = old || { id: newId(), kind: fixed || '' };
    const f = form('company', 'company', c, old, `<h2>${fixed ? esc(fixed) : old ? 'Edit company file' : 'Add company file'}</h2><fieldset>${fixed ? '' : inp(c, 'kind', 'File name', 'text', 'required placeholder="Certificate of incorporation"')}${inp(c, 'number', fixed === 'GST certificate' ? 'GST number' : fixed === 'Company PAN card' ? 'PAN number' : 'Number on the paper', 'text', 'autocomplete="off" autocapitalize="characters"')}${inp(c, 'from', 'Start date', 'date')}${inp(c, 'to', 'Valid until (if it expires)', 'date')}${inp(c, 'note', 'Notes')}${filesHtml('Add photo or PDF')}</fieldset>${foot(old)}`, 'company file', o => {
      o.kind = String(o.kind || '').trim(); o.number = String(o.number || '').trim().toUpperCase(); o.note = String(o.note || '').trim();
      if (!o.kind) throw new Error('Enter the file name.');
      if (db.company.some(x => x.id !== o.id && x.kind.toLowerCase() === o.kind.toLowerCase()) || !fixed && COMPANY.some(k => k.toLowerCase() === o.kind.toLowerCase())) throw new Error(`${o.kind} is already on this page. Use its own button there.`);
      if (/^(GST certificate|Company PAN card)$/.test(o.kind)) o.number = squash(o.number);
      if (o.kind === 'GST certificate' && o.number && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]{3}$/.test(o.number)) throw new Error('Check the GST number. It has 15 letters and digits, like 36ABCDE1234F1Z5.');
      if (o.kind === 'Company PAN card' && o.number && !/^[A-Z]{5}\d{4}[A-Z]$/.test(o.number)) throw new Error('Check the PAN number. It has 5 letters, 4 digits and 1 letter, like ABCDE1234F.');
      if (o.from && o.to && o.to < o.from) throw new Error('Valid until cannot be before the start date.');
      if (!o.number && !o.from && !o.to && !o.files.length) throw new Error('Add a photo, a PDF or the number first.');
      return o;
    });
    if (!old && id) editing.id = id;
    editing.files = fileField(f, c.files); return f;
  },
};
