// Company files: GST, PAN, labour licence, Udyam and anything else the company needs to keep.
const COMPANY = ['GST certificate', 'Company PAN card', 'Labour licence', 'Udyam certificate'];
const companyFile = k => db.company.find(c => c.kind === k);

function companyView() {
  const others = db.company.filter(c => !COMPANY.includes(c.kind)).sort((a, b) => a.kind.localeCompare(b.kind));
  const card = (k, c) => `<article class="cfile${c ? '' : ' none'}"><h3>${esc(k)}</h3>
<p>${c?.number ? `<b>${esc(c.number)}</b>` : `<span class="mute">${c ? 'Number not entered' : 'Not added yet'}</span>`}</p>
${c?.to ? `<p>${status(c.to)} <span class="mute">Valid until ${dmy(c.to)}</span></p>` : ''}${c?.from ? `<p class="mute">From ${dmy(c.from)}</p>` : ''}${c?.note ? `<p class="mute">${esc(c.note)}</p>` : ''}
${(c?.files || []).map((x, i) => { const ref = esc('company/' + c.id + '/' + i), kind = x.type === 'application/pdf' ? 'PDF' : 'Photo'; return `<div class="cf"><span>${kind}${c.files.length > 1 ? ' ' + (i + 1) : ''}</span><button class="file" data-do="look" data-id="${ref}">View</button><button class="file" data-do="download" data-id="${ref}">Download</button></div>`; }).join('')}
<div class="row"><button class="${c ? '' : 'main'}" data-do="company" data-id="${esc(c ? c.id : 'new|' + k)}" aria-label="${c ? 'Edit' : 'Add'} ${esc(k)}">${c ? c.files?.length ? 'Edit' : 'Add file' : 'Add'}</button></div></article>`;
  return `<div class="top"><h2>Company files</h2><button class="main" data-do="company">Add other file</button></div><div class="cfiles">${COMPANY.map(k => card(k, companyFile(k))).join('')}${others.map(c => card(c.kind, c)).join('')}</div>`;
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
