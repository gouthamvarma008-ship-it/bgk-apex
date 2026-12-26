// Google sign-in and online storage (Firebase, free plan). Gives app.js the same storage functions it uses elsewhere.
// The keys in config.js only name the project. The database rules decide who can read or write.
const SDK = 'https://www.gstatic.com/firebasejs/13.4.0/';
const PART = 900000; // a photo or PDF is kept in pieces, since one database record holds under 1 MB
const main = document.getElementById('main'), nav = document.getElementById('nav'), out = document.getElementById('signout');
const fail = (code, message) => Object.assign(new Error(message || code), { code });
const inTime = (p, ms = 25000) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(fail('unavailable')), ms))]);

function card(title, text, button, click) {
  nav.hidden = true; main.innerHTML = '<section class="login"><div class="lbrand"><span class="mark">BGK</span> Apex Logistics</div><h2></h2><p></p><button class="main"></button><p class="neg" role="alert"></p></section>';
  main.querySelector('h2').textContent = title; main.querySelector('p').textContent = text;
  const b = main.querySelector('button'), msg = main.querySelector('.neg'); b.textContent = button || ''; b.hidden = !button;
  b.onclick = async () => { msg.textContent = ''; b.disabled = true; try { await click(); } catch (e) { msg.textContent = signInProblem(e); main.querySelector('p').textContent = text; } finally { b.disabled = false; } };
}
const signInProblem = e => ({ 'auth/popup-closed-by-user': 'The Google window was closed. Try again.', 'auth/cancelled-popup-request': 'Try again.', 'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this page, then try again.', 'auth/network-request-failed': 'No internet. Try again.' }[e?.code] || 'Sign-in did not work. Try again. (' + (e?.code || 'error') + ')');

(async () => {
  if (!window.FIREBASE?.apiKey) return card('Almost ready', 'The Google login is not connected yet.');
  let A, S, app;
  try { [app, A, S] = await Promise.all(['app', 'auth', 'firestore'].map(m => import(SDK + 'firebase-' + m + '.js'))); }
  catch { return card('No connection', 'The app could not load. Check the internet.', 'Try again', () => location.reload()); }
  const fb = app.initializeApp(window.FIREBASE), auth = A.getAuth(fb), store = S.getFirestore(fb);
  const google = new A.GoogleAuthProvider(); google.setCustomParameters({ prompt: 'select_account' });
  out.onclick = async () => { await A.signOut(auth); location.reload(); };
  let opened = false;
  A.onAuthStateChanged(auth, async user => {
    if (!user) { if (opened) return location.reload(); out.hidden = true; document.title = 'SIGN IN HERE - BGK Apex'; return card('Sign in', 'Use your own Gmail account to open your lorry records.', 'Sign in with Google', () => { main.querySelector('p').textContent = 'A small Google window is open. Choose your Gmail there. If you cannot see it, look behind this window.'; return A.signInWithPopup(auth, google); }); }
    if (opened) return; out.hidden = false; main.innerHTML = '<p class="empty">Opening your records…</p>';
    try { await inTime(S.getDocFromServer(S.doc(store, 'settings', 'main'))); }
    catch (e) {
      if (e.code === 'permission-denied') return card('Not allowed', user.email + ' cannot open these records. Sign in with the owner\'s Gmail account.', 'Use another account', async () => { await A.signOut(auth); });
      return card('No connection', 'Your records could not open. Check the internet.', 'Try again', () => location.reload());
    }
    opened = true; document.title = 'BGK Apex Logistics'; nav.hidden = false; connect(S, store);
    for (const src of ['calc.js', 'router.js', 'drivers.js', 'transports.js', 'company.js', 'receipts.js', 'tolls.js', 'blackbuck.js', 'app.js']) await new Promise((ok, no) => { const t = document.createElement('script'); t.src = src + '?v=a1df1cbc'; t.onload = ok; t.onerror = no; document.body.append(t); });
  });
})();

function connect(S, store) {
  const at = p => S.doc(store, ...p.split('/')), full = e => { throw e.code === 'resource-exhausted' ? fail('quota_exceeded') : e; };
  const db = {
    doc: p => ({ set: d => inTime(S.setDoc(at(p), d)).catch(full), delete: () => inTime(S.deleteDoc(at(p))) }),
    collection: c => ({ onSnapshot: (next, bad) => S.onSnapshot(S.collection(store, c), next, bad) }),
  };
  const part = (id, i) => S.doc(store, 'files', id, 'parts', String(i));
  const assets = {
    async upload(blob, { type }) {
      if (blob.size > 10e6) throw fail('too_large');
      const id = crypto.randomUUID().replace(/-/g, ''), bytes = new Uint8Array(await blob.arrayBuffer()), count = Math.ceil(bytes.length / PART);
      try {
        await inTime(S.setDoc(S.doc(store, 'files', id), { type, count, size: bytes.length }));
        for (let i = 0; i < count; i++) await inTime(S.setDoc(part(id, i), { data: S.Bytes.fromUint8Array(bytes.slice(i * PART, (i + 1) * PART)) }), 90000);
      } catch (e) { assets.delete(id).catch(() => {}); throw e.code === 'resource-exhausted' ? fail('quota_or_state') : e; }
      return { id, sizeBytes: bytes.length, contentType: type };
    },
    async delete(id) {
      const m = await inTime(S.getDoc(S.doc(store, 'files', id))); if (!m.exists()) return { deleted: false };
      for (let i = 0; i < m.data().count; i++) await inTime(S.deleteDoc(part(id, i)));
      await inTime(S.deleteDoc(S.doc(store, 'files', id))); return { deleted: true };
    },
  };
  const seen = new Map();
  window.fileUrl = async id => {
    if (seen.has(id)) return seen.get(id);
    const m = await inTime(S.getDoc(S.doc(store, 'files', id))); if (!m.exists()) throw fail('missing');
    const parts = await Promise.all(Array.from({ length: m.data().count }, (_, i) => inTime(S.getDoc(part(id, i)), 60000)));
    if (parts.some(p => !p.exists())) throw fail('missing');
    const url = URL.createObjectURL(new Blob(parts.map(p => p.data().data.toUint8Array()), { type: m.data().type })); seen.set(id, url); return url;
  };
  const downloads = { async save({ filename, data }) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'text/csv' })); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); } };
  window.claude = { use: async n => ({ db, assets, downloads }[n] || null) };
}
