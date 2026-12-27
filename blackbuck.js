// Lorry places and tolls from BlackBuck. BlackBuck refuses to be framed and has no public API, so a bookmark
// clicked by the owner on their own signed-in BlackBuck page sends that page's visible text to this app.
// The last places are kept in gps/now, and which lorry a GPS name belongs to in gps/names.
const GPS = 'https://sharegps.blackbuck.com/'; // the only BlackBuck site that may be framed; takes the sharing login, not OTP
const BB = ['https://blackbuck.com', 'https://www.blackbuck.com'];
const bbMark = () => { const app = location.origin + location.pathname; return 'javascript:' + encodeURIComponent(`(()=>{if(!/(^|\\.)blackbuck\\.com$/.test(location.hostname))return alert('Drag this button to your bookmarks bar. Then click it when you are on the BlackBuck page.');const O=${JSON.stringify(location.origin)},gps=/\\/gps/.test(location.pathname),w=window.open(${JSON.stringify(app)}+(gps?'#live':'#trips'),'bgkapex');if(!w)return alert('Allow pop-ups for BlackBuck, then click this again.');clearInterval(window.bgkT);let got=0,n=0,last='';const send=()=>{last=document.body.innerText.slice(0,200000);w.postMessage({bgk:1,page:location.pathname,text:last},O)};addEventListener('message',e=>{if(e.origin===O&&e.source===w&&e.data==='bgk-got')got=1});window.bgkT=setInterval(()=>{n++;if(w.closed||(!got&&n>180)||(got&&!gps))return clearInterval(window.bgkT);if(!got||(n%20===0&&document.body.innerText.slice(0,200000)!==last))send()},1000)})()`); };
function readGps(text) {
  const L = String(text || '').split('\n').map(x => x.trim()).filter(Boolean), out = [], val = x => !x || x === '-' ? '' : x;
  for (let i = 0; i < L.length; i++) {
    if (!/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{3,4}$/.test(L[i]) || !/^\d{1,2}:\d{2} [AP]M/.test(L[i + 1] || '')) continue;
    const end = L.findIndex((x, j) => j > i + 1 && j < i + 9 && x === 'Ignition'); if (end < 0) continue;
    const mid = L.slice(i + 2, end), status = mid.length > 1 ? mid.pop() : '', next = k => { const j = L.findIndex((x, q) => q >= end && q < end + 8 && x === k); return j < 0 ? '' : val(L[j + 1]); };
    out.push({ name: L[i], seen: L[i + 1], place: mid.join(', '), status, speed: next('Speed'), today: next('Travelled Today') });
  }
  return out;
}
const gpsDoc = id => db.gps.find(x => x.id === id), gpsLorry = name => { const m = gpsDoc('names')?.map?.[name]; return lorries().find(v => v.id === m) || lorries().find(v => plainNo(v.number) === name); };
// A long road's name makes Google drop its pin far away, so the map is asked for the town and PIN code after it.
const townOf = place => { const p = String(place).split(',').map(x => x.trim()).filter(x => x && !/ Division$/i.test(x)), i = p.findLastIndex(x => /\b(road|rd|highway|expressway|bypass|marg)\b/i.test(x)), rest = p.slice(i + 1); return (rest.length >= 3 ? rest : p).join(', '); };
let gpsPick = '', gpsHtml = '';
function gpsNow() {
  const now = gpsDoc('now'), list = now?.list || [];
  if (!list.length) return '<section class="panel gnone"><h3>No lorry places yet</h3><p>Follow the steps below once. Then your lorries show here, on this computer and on your phone.</p></section>';
  const sel = list.find(x => x.name === gpsPick) || list.find(x => /^moving/i.test(x.status)) || list[0], at = new Date(now.at);
  const card = x => {
    const v = gpsLorry(x.name), load = v && lorryLoads(v.id).find(t => t.date <= today() && !(t.unloadDate && t.unloadDate <= today())), moving = /^moving/i.test(x.status);
    return `<article class="gcard${x === sel ? ' on' : ''}"><div class="gtop">${v ? plate(v.id) : `<b>${esc(x.name)}</b>`}<span class="${moving ? 'ok' : 'wait'}">${esc(x.status)}</span></div><p class="gplace">${esc(x.place)}</p>
<p class="gfacts">${[x.speed && esc(x.speed), x.today && esc(x.today) + ' today', load && `Load: ${esc(short(load.from))} to ${esc(short(load.to))}`].filter(Boolean).map(s => `<span>${s}</span>`).join('')}</p><p class="gseen">Seen ${esc(x.seen)}${v && plainNo(v.number) !== x.name ? `. BlackBuck calls it ${esc(x.name)}` : ''}</p>
${plainNo(v?.number) === x.name ? '' : `<label>Which lorry is this GPS in?<select data-gps="${esc(x.name)}">${opt('', 'Choose', v?.id || '')}${lorries().map(l => opt(l.id, l.number, v?.id)).join('')}</select></label>`}<button data-do="gpsmap" data-id="${esc(x.name)}" aria-pressed="${x === sel}">Show on map</button></article>`;
  };
  return `<p class="gpsnote gpsup">From BlackBuck, ${at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })} on ${dmy(new Date(now.at - at.getTimezoneOffset() * 6e4).toISOString().slice(0, 10))}. For newer places, click <b>Send to BGK</b> on the BlackBuck GPS page again. The map shows the nearest town, not the exact spot.</p><div class="glive"><div class="gcards">${list.map(card).join('')}</div><iframe class="gmap" title="Map near ${esc(townOf(sel.place))}" loading="lazy" referrerpolicy="no-referrer" src="https://www.google.com/maps?q=${encodeURIComponent(townOf(sel.place))}&z=11&output=embed"></iframe></div>`;
}
const liveView = () => pageTop('Live location', 'Your lorries on BlackBuck', '', `<a class="golink" href="https://blackbuck.com/boss/gps" target="_blank" rel="noopener noreferrer">Open BlackBuck</a>`) + `<div id="gpsnow">${gpsHtml = gpsNow()}</div><div id="spots">${spotsHtml = spotsPart()}</div>
<section class="panel gsteps"><h3>How to update from BlackBuck</h3><p>Do this on the computer. Your phone then shows the same places and tolls.</p><ol><li><b>Only once:</b> press <b>Ctrl + Shift + B</b> to see the bookmarks bar in Chrome. Drag this button up to it: <a class="bbmark" href="${esc(bbMark())}">Send to BGK</a></li><li>Click <b>Open BlackBuck</b> and sign in with your mobile number and OTP.</li><li><b>For places:</b> open <b>GPS</b> there, then click <b>Send to BGK</b> in the bookmarks bar.</li><li><b>For tolls:</b> open <b>FASTag</b>, click the lorry number, then click <b>Send to BGK</b>. Check the tolls and save.</li></ol></section>
<details class="panel gshare"><summary>Sign in with the sharing username instead</summary></details>`;
let spotsHtml = '';
const spotsPart = () => `<section class="panel"><h3>Saved points</h3>${db.spots.length ? `<ul class="spots">${[...db.spots].sort(bySpot).map((p, i) => `<li><div><b>${esc(p.name)}</b><p class="mute">${esc(p.text)}</p></div><a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}">See it on the map</a>${i ? `<button data-do="topspot" data-id="${esc(p.id)}">Show first</button>` : ''}<button class="del" data-do="delspot" data-id="${esc(p.id)}">Delete</button></li>`).join('')}</ul>` : ''}<p class="mute">These show in the load and unload boxes when you add a trip, for every lorry. To save a new one, paste its location in a trip and tap <b>Save this point</b>.</p></section>`;
function drawLive() { const p = spotsPart(); if (p !== spotsHtml) $('#spots').innerHTML = spotsHtml = p; const h = gpsNow(); if (h !== gpsHtml) $('#gpsnow').innerHTML = gpsHtml = h; }
let lastSent = '';
async function takeBB({ page, text }) {
  const key = page + text; if (key === lastSent) return; lastSent = key; setTimeout(() => { if (lastSent === key) lastSent = ''; }, 5000);
  if (/\/gps/.test(page)) {
    const list = readGps(text); if (!list.length) return toast('No lorries found on that page. Open GPS in BlackBuck, wait for the list, then click again.');
    await put('gps', { id: 'now', at: Date.now(), list }); if (view() === 'live') render(); else if (!dlg.open) location.hash = '#live'; return toast('Lorry places updated');
  }
  if (!/fastag/.test(page)) return toast('Open GPS or FASTag in BlackBuck, then click Send to BGK.');
  if (dlg.open) return toast('Save or cancel the open form first. Then click Send to BGK again.');
  location.hash = '#trips'; actions.bbtolls(); const box = $('#bbtext', dlg); box.value = text; box.oninput(); box.blur(); dlg.scrollTop = 0;
}
function bbListen() {
  addEventListener('message', e => { if (!BB.includes(e.origin) || e.data?.bgk !== 1 || typeof e.data.text !== 'string' || e.data.text.length > 200000 || !loaded) return; e.source.postMessage('bgk-got', e.origin); takeBB({ page: String(e.data.page), text: e.data.text }).catch(x => toast(problem(x))); });
  $('#main').addEventListener('change', guard(async e => { const s = e.target.closest('[data-gps]'); if (!s) return; await put('gps', { id: 'names', map: { ...gpsDoc('names')?.map, [s.dataset.gps]: s.value } }); s.blur(); render(); toast('Saved'); }));
  $('#main').addEventListener('toggle', e => { const d = e.target; if (d.matches?.('.gshare') && d.open && !$('.gps', d)) d.insertAdjacentHTML('beforeend', `<iframe class="gps" src="${GPS}" title="BlackBuck live location of your lorries" allow="fullscreen; clipboard-write" sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads"></iframe><p class="gpsnote">This box is BlackBuck's own page. Your BGK app does not see or save the password.</p>`); }, true);
}
