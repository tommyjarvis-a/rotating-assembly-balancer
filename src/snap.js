// 0.2.0-alpha.10: point snapping for the axis point and the CG reference point.
// The B-rep edges of a body are rebuilt from its mesh: a mesh edge whose two triangles lie on different B-rep faces (or
// that has one triangle only) is a feature edge; feature edges are chained into polylines that end where three or more
// edges meet or where the face pair changes, so a chain is one CAD edge. Each chain gives its end points, its
// arc-length mid point and, when its points lie on a circle, the arc centre. Without B-rep face ids (STL) the
// feature edges are the edges with a dihedral angle above 30°. Built once per body on the first hover, then cached.
import { eig3 } from './mass.js';

export const SNAP_KINDS = ['end', 'arc', 'mid', 'surface'];
export const SNAP_LABEL = { end: 'End point', arc: 'Arc centre', mid: 'Mid point', surface: 'Surface point' };
export const SNAP_DEFAULT = () => ({ end: true, arc: true, mid: true, surface: true });

const d3 = (P, i, p) => Math.hypot(P[3 * i] - p[0], P[3 * i + 1] - p[1], P[3 * i + 2] - p[2]);
const at = (P, i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];

export function brepEdges(b, { angle = 30 } = {}) {
  const pos = b.pos, idx = b.idx, nT = (idx?.length || 0) / 3, nV = (pos?.length || 0) / 3;
  if (!nT) return { P: new Float64Array(0), chains: [] };
  const F = b.faces || [], fid = new Int32Array(nT).fill(-1), hasFaces = F.length > 0;
  for (let f = 0; f < F.length; f += 2) for (let t = F[f]; t <= F[f + 1] && t < nT; t++) fid[t] = f / 2;
  // weld coincident vertices (B-rep faces are meshed separately, so the shared edge has two copies)
  let span = 0; for (let i = 0; i < pos.length; i++) { const a = Math.abs(pos[i]); if (a > span) span = a; }
  const q = 1e6 / (span || 1), key2id = new Map(), wid = new Int32Array(nV), Pl = [];
  for (let v = 0; v < nV; v++) {
    const k = Math.round(pos[3 * v] * q) + ',' + Math.round(pos[3 * v + 1] * q) + ',' + Math.round(pos[3 * v + 2] * q);
    let id = key2id.get(k); if (id === undefined) { id = Pl.length / 3; key2id.set(k, id); Pl.push(pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]); } wid[v] = id;
  }
  const P = Float64Array.from(Pl), N = P.length / 3, E = new Map();
  for (let t = 0; t < nT; t++) for (let k = 0; k < 3; k++) {
    const a = wid[idx[3 * t + k]], c = wid[idx[3 * t + (k + 1) % 3]]; if (a === c) continue;
    const key = a < c ? a * N + c : c * N + a, e = E.get(key);
    if (!e) E.set(key, [t, -1, 1]); else { e[2]++; if (e[1] < 0) e[1] = t; }
  }
  const nrm = t => { const [a, c, d] = [0, 1, 2].map(k => at(P, wid[idx[3 * t + k]])), u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1; return n.map(x => x / l); };
  const cosA = Math.cos(angle * Math.PI / 180), edges = []; // [a, c, pairKey]
  for (const [key, [t0, t1, n]] of E) {
    const a = Math.floor(key / N), c = key - a * N;
    let feat, pair;
    if (n === 1 || t1 < 0) { feat = true; pair = 'b' + (hasFaces ? fid[t0] : ''); }
    else if (hasFaces) { feat = fid[t0] !== fid[t1]; pair = Math.min(fid[t0], fid[t1]) + ',' + Math.max(fid[t0], fid[t1]); }
    else { const u = nrm(t0), v = nrm(t1); feat = u[0] * v[0] + u[1] * v[1] + u[2] * v[2] < cosA; pair = 'm'; }
    if (feat) edges.push([a, c, pair]);
  }
  // chain the feature edges
  const adj = new Map(); edges.forEach((e, i) => { for (const v of [e[0], e[1]]) { if (!adj.has(v)) adj.set(v, []); adj.get(v).push(i); } });
  const isNode = v => { const l = adj.get(v); return l.length !== 2 || edges[l[0]][2] !== edges[l[1]][2]; };
  const used = new Uint8Array(edges.length), chains = [];
  const walk = (v0, e0) => {
    const pts = [v0]; let v = v0, e = e0;
    for (;;) {
      used[e] = 1; const nx = edges[e][0] === v ? edges[e][1] : edges[e][0]; pts.push(nx); v = nx;
      if (v === v0 || isNode(v)) break;
      const l = adj.get(v), ne = l.find(i => !used[i]); if (ne === undefined) break; e = ne;
    }
    return pts;
  };
  for (const [v, l] of adj) if (isNode(v)) for (const e of l) if (!used[e]) chains.push(walk(v, e));
  edges.forEach((e, i) => { if (!used[i]) chains.push(walk(e[0], i)); });
  return { P, chains: chains.map(pts => chainInfo(P, pts)) };
}

function chainInfo(P, pts) {
  const closed = pts.length > 2 && pts[0] === pts.at(-1), n = pts.length;
  let len = 0; const cum = [0]; for (let i = 1; i < n; i++) { len += Math.hypot(...[0, 1, 2].map(k => P[3 * pts[i] + k] - P[3 * pts[i - 1] + k])); cum.push(len); }
  const xyz = Float64Array.from(pts.flatMap(i => at(P, i)));
  const lo = [1 / 0, 1 / 0, 1 / 0], hi = [-1 / 0, -1 / 0, -1 / 0]; for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const v = xyz[3 * i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  const c = { xyz, closed, len, lo, hi, ends: closed ? [] : [at(xyz, 0), at(xyz, n - 1)], mid: null, circle: null };
  if (!closed && len > 0) { const h = len / 2; let i = 1; while (i < n - 1 && cum[i] < h) i++; const f = (h - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1); c.mid = [0, 1, 2].map(k => xyz[3 * (i - 1) + k] + f * (xyz[3 * i + k] - xyz[3 * (i - 1) + k])); }
  c.circle = fitCircle(xyz, closed ? n - 1 : n, len);
  return c;
}
// Circle through the chain's points: plane by PCA, Kåsa fit in it; accepted when planar, the radial RMS is < 1 % of r
// and the arc turns through at least 20°.
export function fitCircle(xyz, n, len = 0) {
  if (n < 4) return null;
  const c0 = [0, 0, 0]; for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) c0[k] += xyz[3 * i + k] / n;
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0]; for (let i = 0; i < n; i++) { const d = [0, 1, 2].map(k => xyz[3 * i + k] - c0[k]); for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[3 * a + b] += d[a] * d[b] / n; }
  const { val, vec } = eig3(C), o = [0, 1, 2].sort((a, b) => val[a] - val[b]), nrm = vec[o[0]], u = vec[o[2]], v = vec[o[1]];
  if (!(val[o[1]] > 1e-12 * (val[o[2]] || 1))) return null; // a straight line
  const ext = Math.sqrt(Math.max(val[o[2]], 0)) || 1;
  let A = [0, 0, 0, 0, 0, 0, 0, 0, 0], r = [0, 0, 0], off = 0;
  const q = []; for (let i = 0; i < n; i++) { const d = [0, 1, 2].map(k => xyz[3 * i + k] - c0[k]); off = Math.max(off, Math.abs(d[0] * nrm[0] + d[1] * nrm[1] + d[2] * nrm[2])); q.push([d[0] * u[0] + d[1] * u[1] + d[2] * u[2], d[0] * v[0] + d[1] * v[1] + d[2] * v[2]]); }
  if (off > 1e-3 * ext + 1e-9) return null; // not planar
  for (const [x, y] of q) { const row = [x, y, 1], z = -(x * x + y * y); for (let i = 0; i < 3; i++) { r[i] += row[i] * z; for (let j = 0; j < 3; j++) A[3 * i + j] += row[i] * row[j]; } }
  const s = solve3(A, r); if (!s) return null;
  const cx = -s[0] / 2, cy = -s[1] / 2, R = Math.sqrt(cx * cx + cy * cy - s[2]); if (!(R > 0) || !Number.isFinite(R)) return null;
  let rms = 0; for (const [x, y] of q) rms += (Math.hypot(x - cx, y - cy) - R) ** 2; rms = Math.sqrt(rms / n);
  if (rms > 0.01 * R) return null;
  if (len && len / R < 20 * Math.PI / 180) return null; // less than 20° of arc: treat as straight
  return { c: [0, 1, 2].map(k => c0[k] + cx * u[k] + cy * v[k]), r: R, n: nrm, rms };
}
function solve3(A, b) {
  const M = [[A[0], A[1], A[2], b[0]], [A[3], A[4], A[5], b[1]], [A[6], A[7], A[8], b[2]]];
  for (let i = 0; i < 3; i++) {
    let p = i; for (let k = i + 1; k < 3; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
    if (Math.abs(M[p][i]) < 1e-300) return null; [M[i], M[p]] = [M[p], M[i]];
    for (let k = 0; k < 3; k++) if (k !== i) { const f = M[k][i] / M[i][i]; for (let j = i; j < 4; j++) M[k][j] -= f * M[i][j]; }
  }
  return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
}
function distPoly(xyz, p) {
  let best = 1 / 0;
  for (let i = 0; i + 5 < xyz.length; i += 3) {
    const a = [xyz[i], xyz[i + 1], xyz[i + 2]], b = [xyz[i + 3], xyz[i + 4], xyz[i + 5]], ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
    const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / L)) : 0;
    const d = Math.hypot(a[0] + t * ab[0] - p[0], a[1] + t * ab[1] - p[1], a[2] + t * ab[2] - p[2]); if (d < best) best = d;
  }
  return best;
}
// What a click at body point p would select: tol is the snap distance in model units (about 12 px on screen).
// Priority: an end point near the pointer, then a mid point / arc centre near the pointer, then the edge under the
// pointer (its arc centre, else its mid point), then the surface point. Returns null when nothing is enabled nearby.
export function snapAt(E, p, tol, kinds = SNAP_DEFAULT()) {
  let best = null; const offer = (kind, q, chain, d, pri) => { if (!best || pri < best.pri || (pri === best.pri && d < best.d)) best = { kind, p: q, chain, d, pri }; };
  const near = 1.4 * tol;
  for (const c of E?.chains || []) {
    const out = [0, 1, 2].some(k => p[k] < c.lo[k] - near || p[k] > c.hi[k] + near);
    const cc = c.circle?.c, nearC = kinds.arc && cc && Math.hypot(cc[0] - p[0], cc[1] - p[1], cc[2] - p[2]) <= near;
    if (out && !nearC) continue;
    if (kinds.end) for (const e of c.ends) { const d = Math.hypot(e[0] - p[0], e[1] - p[1], e[2] - p[2]); if (d <= near) offer('end', e, c, d, 0); }
    if (kinds.mid && c.mid) { const d = Math.hypot(c.mid[0] - p[0], c.mid[1] - p[1], c.mid[2] - p[2]); if (d <= near) offer('mid', c.mid, c, d, 1); }
    if (nearC) offer('arc', cc, c, Math.hypot(cc[0] - p[0], cc[1] - p[1], cc[2] - p[2]), 1);
    if (out) continue;
    const dc = distPoly(c.xyz, p);
    if (dc <= tol) { if (kinds.arc && cc) offer('arc', cc, c, dc, 2); else if (kinds.mid && c.mid) offer('mid', c.mid, c, dc, 2); }
  }
  if (best) return { kind: best.kind, p: best.p.slice(), line: best.chain.xyz, r: best.kind === 'arc' ? best.chain.circle.r : null, len: best.chain.len };
  if (kinds.surface) return { kind: 'surface', p: p.slice(), line: null, r: null, len: null };
  return null;
}
