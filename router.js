// Finds the road between two places using the built-in highway map (roads.json), without calling any website.
// Road map: { nodes:[lat,lon,...]*1e4 as running differences, edges:[[a,b,metres,class,[plaza...],[dlat,dlon,...]*1e3],...], plazas:[[name,lat,lon],...] }
const SPEED = [90, 75, 55, 35, 40]; // motorway, trunk, primary, link, secondary: km per hour, only used to prefer bigger roads
const R = Math.PI / 180;
function gap(aLat, aLon, bLat, bLon) { const x = (bLon - aLon) * Math.cos((aLat + bLat) / 2 * R); return Math.hypot(x, bLat - aLat) * 111195; }
function makeRouter(d) {
  const N = d.nodes.length / 2, lat = new Float64Array(N), lon = new Float64Array(N);
  for (let i = 0, a = 0, b = 0; i < N; i++) { a += d.nodes[2 * i]; b += d.nodes[2 * i + 1]; lat[i] = a / 1e4; lon[i] = b / 1e4; }
  const E = d.edges, start = new Int32Array(N + 1);
  for (const e of E) { start[e[0] + 1]++; start[e[1] + 1]++; }
  for (let i = 0; i < N; i++) start[i + 1] += start[i];
  const fill = start.slice(), adj = new Int32Array(E.length * 2);
  E.forEach((e, i) => { adj[fill[e[0]]++] = i; adj[fill[e[1]]++] = i; });
  const line = e => { let y = Math.round(lat[e[0]] * 1e3), x = Math.round(lon[e[0]] * 1e3); const p = [[lat[e[0]], lon[e[0]]]]; for (let i = 0; i < e[5].length; i += 2) { y += e[5][i]; x += e[5][i + 1]; p.push([y / 1e3, x / 1e3]); } p.push([lat[e[1]], lon[e[1]]]); return p; };
  // Nearest point on any road: edge, how far along it (0 to 1), and distance from the place.
  function snap(la, lo) {
    let best = { d: Infinity };
    for (const w of [0.1, 0.4, 1.5]) {
      for (let i = 0; i < E.length; i++) {
        const e = E[i], m = e[2] / 111195 + w;
        if (Math.abs(lat[e[0]] - la) > m || Math.abs(lon[e[0]] - lo) > m * 1.3) continue;
        const p = line(e), k = Math.cos(la * R); let run = 0, at = 0, bd = Infinity, bs = 0;
        for (let j = 1; j < p.length; j++) {
          const ax = (p[j - 1][1] - lo) * k, ay = p[j - 1][0] - la, dx = (p[j][1] - p[j - 1][1]) * k, dy = p[j][0] - p[j - 1][0], l2 = dx * dx + dy * dy, l = Math.sqrt(l2);
          const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0, dd = Math.hypot(ax + t * dx, ay + t * dy) * 111195;
          if (dd < bd) { bd = dd; at = run + t * l; bs = j; } run += l;
        }
        if (bd < best.d) best = { i, d: bd, f: run ? at / run : 0, seg: bs };
      }
      if (best.d < w * 111195) return best;
    }
    return best.d < Infinity ? best : null;
  }
  function solve(a, b, s, t, pen) { // pen: how much slower each road counts, used to look for a different way
    if (!s || !t) return null;
    const off = (s.d + t.d) * 1.25, time = (i, f) => E[i][2] * f / SPEED[E[i][3]] * (pen ? pen[i] : 1), used = [];
    const dist = new Float64Array(N).fill(Infinity), via = new Int32Array(N).fill(-1), done = new Uint8Array(N), heap = [];
    const push = (v, k) => { let i = heap.length; heap.push([k, v]); while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[i], heap[c]] = [heap[c], heap[i]]; i = c; } } return top; };
    const se = E[s.i], te = E[t.i];
    dist[se[0]] = time(s.i, s.f); push(se[0], dist[se[0]]); const o = time(s.i, 1 - s.f); if (o < dist[se[1]]) { dist[se[1]] = o; push(se[1], o); }
    let goal = Infinity, end = -1;
    if (s.i === t.i) { goal = time(s.i, Math.abs(s.f - t.f)); end = -2; }
    while (heap.length) {
      const [k, u] = pop(); if (done[u]) continue; done[u] = 1; if (k >= goal) break;
      if (u === te[0] && k + time(t.i, t.f) < goal) { goal = k + time(t.i, t.f); end = u; }
      if (u === te[1] && k + time(t.i, 1 - t.f) < goal) { goal = k + time(t.i, 1 - t.f); end = u; }
      for (let j = start[u]; j < start[u + 1]; j++) { const i = adj[j], e = E[i], v = e[0] === u ? e[1] : e[0], c = k + time(i, 1); if (c < dist[v]) { dist[v] = c; via[v] = i; push(v, c); } }
    }
    if (end === -1) return null;
    let metres = off, pts = [], tolls = new Map(); const seen = (e, at) => e[4].forEach(p => { if (!tolls.has(p)) tolls.set(p, at); });
    if (end === -2) { metres += se[2] * Math.abs(s.f - t.f); pts = [[a.lat, a.lon], [b.lat, b.lon]]; }
    else {
      const path = []; let u = end; while (via[u] >= 0) { const e = E[via[u]]; path.push([via[u], u]); u = e[0] === u ? e[1] : e[0]; } path.reverse();
      // Part edges at both ends: a plaza there counts only if it lies on the driven side.
      const part = (e, q, node) => { const p = line(e), cut = q.seg, half = node === e[0] ? p.slice(0, cut) : p.slice(cut).reverse(); return half; };
      const partTolls = (e, half, place) => e[4].forEach(pi => { const P = d.plazas[pi], hp = [...half, [place.lat, place.lon]]; let m = Infinity; for (let j = 1; j < hp.length; j++) { const k = Math.cos(P[1] * R), ax = (hp[j - 1][1] - P[2]) * k, ay = hp[j - 1][0] - P[1], dx = (hp[j][1] - hp[j - 1][1]) * k, dy = hp[j][0] - hp[j - 1][0], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0; m = Math.min(m, Math.hypot(ax + t * dx, ay + t * dy) * 111195); } if (m < 700 && !tolls.has(pi)) tolls.set(pi, metres); });
      const h1 = part(se, s, u); partTolls(se, h1, a); metres += se[2] * (u === se[0] ? s.f : 1 - s.f); pts = [[a.lat, a.lon], ...h1.reverse()];
      for (const [i, v] of path) { const e = E[i], p = line(e); used.push(i); seen(e, metres + e[2] / 2); if (e[1] !== v) p.reverse(); pts.push(...p); metres += e[2]; }
      const h2 = part(te, t, end); partTolls(te, h2, b); pts.push(...h2, [b.lat, b.lon]); metres += te[2] * (end === te[0] ? t.f : 1 - t.f);
    }
    const step = Math.ceil(pts.length / 250);
    // Order plazas by their place along the drawn road.
    let run = 0; const cum = pts.map((p, i) => i ? run += gap(p[0], p[1], pts[i - 1][0], pts[i - 1][1]) : 0);
    const plazas = [...tolls.keys()].map(i => { const P = d.plazas[i]; let m = Infinity, at = 0; pts.forEach((p, j) => { const g = gap(p[0], p[1], P[1], P[2]); if (g < m) { m = g; at = cum[j]; } }); return { name: P[0], lat: P[1], lon: P[2], atKm: Math.round(at / (run || 1) * metres / 1000) }; }).sort((x, y) => x.atKm - y.atKm)
      .filter((p, i, all) => !i || gap(p.lat, p.lon, all[i - 1].lat, all[i - 1].lon) > 1500); // two booths side by side are one stop
    return { used, km: Math.round(metres / 1000), plazas, line: pts.filter((_, i) => i % step === 0 || i === pts.length - 1).map(p => [+p[1].toFixed(3), +p[0].toFixed(3)]) };
  }
  const route = (a, b) => { const r = solve(a, b, snap(a.lat, a.lon), snap(b.lat, b.lon)); if (r) delete r.used; return r; };
  // Up to three clearly different roads, best first: roads already found are made slower, then it looks again.
  route.choices = (a, b, most = 3) => {
    const s = snap(a.lat, a.lon), t = snap(b.lat, b.lon), first = solve(a, b, s, t); if (!first) return [];
    const size = i => E[i][2], sum = l => l.reduce((x, i) => x + size(i), 0), hours = l => l.reduce((x, i) => x + size(i) / SPEED[E[i][3]], 0), out = [first], best = hours(first.used), pen = new Float32Array(E.length).fill(1);
    let last = first;
    for (let k = 0; k < 9 && out.length < most && first.used.length; k++) {
      for (const i of last.used) pen[i] *= 1.35;
      last = solve(a, b, s, t, pen); if (!last || hours(last.used) > best * 1.45 || last.km > first.km * 1.5) continue;
      const set = new Set(last.used), len = sum(last.used); if (out.every(o => sum(o.used.filter(i => set.has(i))) < 0.7 * Math.min(len, sum(o.used)))) out.push(last);
    }
    return out.map(({ used, ...r }) => r);
  };
  route.lines = maxClass => E.filter(e => e[3] <= maxClass && e[2] > 1500).map(line); // for drawing the map
  return route;
}
if (typeof module !== 'undefined') module.exports = { makeRouter };
