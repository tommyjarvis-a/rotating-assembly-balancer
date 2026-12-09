// 0.2.0-alpha.9 rotor use case (scroll pump): swinglink crescent + two rotor counterweights. Pure JS (worker + Node).
//
// What rotates with the driveshaft (pump axis = the spin axis):
//   rotor        several bodies acting as one entity (core, magnets, rivets, …)
//   driveshaft   spins on the pump axis; the rotor is pressed onto it
//   swinglink    the user-supplied central portion; rides in the scroll's centre bearing, pivots on the drive pin
//   orbiting unit scroll + tip seal + parts that ride with them (bodies or typed masses), at the orbit radius
// Static balance only (no couple balancing), in the axis frame:
//   crescent target   T_c = −(U_orbit + U_swing)                        — the crescent completes the swinglink
//   rotor pair target T_r = −(U_rotor + U_shaft + U_cw + U_orbit + U_swing + U_crescent as built)
//   pair split        A at θ, B at θ + 180°, m·r_A − m·r_B = |T_r|, m·r_B = k · m·r_A (masses may differ; k default ½)
// Each piece is an annular sector (src/sector.js) inside its own clearance body, outside every role body. The crescent
// is centred on the swinglink axis and starts at the central portion's outer radius, so it touches it.
import { classify } from './contain.js';
import { fromFrame } from './generator.js';
import { sectorProps, sectorMesh } from './sector.js';
import { KGM3 } from './mass.js';
export const ROTOR = { nr: 36, na: 144, nz: 18, phiMax: Math.PI / 2, verify: 40, iters: 8 };
const hyp = Math.hypot;
export const crescentTarget = (orbitU, swingU) => [-(orbitU[0] + swingU[0]), -(orbitU[1] + swingU[1])];
// Two-plane correction for the rotor counterweights (static + couple, 0.2.0-alpha.9). S: the static imbalance the pair
// must cancel (g·mm), M: the moment of that imbalance about the frame origin, Σ U_i·z_i (g·mm²), zA ≠ zB: the axial
// centres of the two pieces. Solves U_A + U_B = −S and z_A·U_A + z_B·U_B = −M. The two correction vectors are opposite
// (180° apart, masses free) whenever S and M are parallel, which holds for a pump whose orbiting load, swinglink and
// rotor imbalances lie in one axial plane; otherwise the exact solution sets their angles and sep reports it.
export function pairTargets(S, M, zA, zB) {
  const d = zA - zB; if (!(Math.abs(d) > 1e-9)) throw new Error('the two counterweight clearances must be at different axial positions');
  const UA = [(S[0] * zB - M[0]) / d, (S[1] * zB - M[1]) / d], UB = [-S[0] - UA[0], -S[1] - UA[1]];
  const mrA = hyp(...UA), mrB = hyp(...UB), thA = Math.atan2(UA[1], UA[0]), thB = Math.atan2(UB[1], UB[0]);
  let sep = Math.abs(thB - thA) * 180 / Math.PI; if (sep > 180) sep = 360 - sep;
  return { A: { mr: mrA, th: thA, U: UA }, B: { mr: mrB, th: thB, U: UB }, sep };
}
// Mass moments of a group about the axis frame: m (g), U (g·mm), Mz = Σ (x z, y z) dm (g·mm²), Z = Σ z dm (g·mm).
export const momZ = r => ({ m: r.m, U: r.U.slice(), Mz: [r.C[0] + r.zc * r.U[0], r.C[1] + r.zc * r.U[1]], Z: r.m * r.zc });
export const momAdd = (...l) => l.filter(Boolean).reduce((a, b) => ({ m: a.m + b.m, U: [a.U[0] + b.U[0], a.U[1] + b.U[1]], Mz: [a.Mz[0] + b.Mz[0], a.Mz[1] + b.Mz[1]], Z: a.Z + b.Z }), { m: 0, U: [0, 0], Mz: [0, 0], Z: 0 });
// Residual of a moment set: static U (g·mm) and couple C (g·mm², about the axial plane through the CoM).
export function residual(t) { const zc = t.m ? t.Z / t.m : 0, C = [t.Mz[0] - zc * t.U[0], t.Mz[1] - zc * t.U[1]]; return { U: t.U, mag: hyp(...t.U), C, cmag: hyp(...C), zc }; }
// A sector piece is a prism along w, so its moment about the origin is U · (axial centre).
export const pieceMom = p => { const zm = (p.s.z0 + p.s.z1) / 2; return { m: p.mass, U: p.U.slice(), Mz: [p.U[0] * zm, p.U[1] * zm], Z: p.mass * zm }; };
// Frame coordinates of world points.
function toF(fr, p) { const R = fr.R, x = p[0] - fr.o[0], y = p[1] - fr.o[1], z = p[2] - fr.o[2]; return [R[0] * x + R[1] * y + R[2] * z, R[3] * x + R[4] * y + R[5] * z, R[6] * x + R[7] * y + R[8] * z]; }
const inBox = (I, x, pad) => x[0] >= I.lo[0] - pad && x[0] <= I.hi[0] + pad && x[1] >= I.lo[1] - pad && x[1] <= I.hi[1] + pad && x[2] >= I.lo[2] - pad && x[2] <= I.hi[2] + pad;
// Extent of a body in polar coordinates about centre c (frame u, v) and along w.
export function polarExtent(pos, fr, c) {
  let r0 = 1 / 0, r1 = 0, z0 = 1 / 0, z1 = -1 / 0;
  for (let i = 0; i < pos.length; i += 3) { const q = toF(fr, [pos[i], pos[i + 1], pos[i + 2]]), r = hyp(q[0] - c[0], q[1] - c[1]); r0 = Math.min(r0, r); r1 = Math.max(r1, r); z0 = Math.min(z0, q[2]); z1 = Math.max(z1, q[2]); }
  return { r0, r1, z0, z1 };
}
// Allowed-node grid: nodes (r_i, a_j, z_k) about c that are inside the clearance and outside every excluded body.
export function occupancy({ clear, excl = [], fr, c = [0, 0], rLo, rHi, zLo, zHi, nr = ROTOR.nr, na = ROTOR.na, nz = ROTOR.nz, tol = 0, cancelled = () => false }) {
  const R = [], A = [], Z = [], ok = new Uint8Array(nr * na * nz), pad = 1e-9;
  for (let i = 0; i < nr; i++) R.push(rLo + (rHi - rLo) * i / (nr - 1));
  for (let j = 0; j < na; j++) A.push(2 * Math.PI * j / na);
  for (let k = 0; k < nz; k++) Z.push(zLo + (zHi - zLo) * k / (nz - 1));
  const P = new Float64Array(3);
  for (let j = 0; j < na; j++) {
    if (cancelled()) throw new Error('cancelled');
    for (let i = 0; i < nr; i++) for (let k = 0; k < nz; k++) {
      P[0] = c[0] + R[i] * Math.cos(A[j]); P[1] = c[1] + R[i] * Math.sin(A[j]); P[2] = Z[k];
      const x = fromFrame(P, fr); const w = [x[0], x[1], x[2]];
      if (!inBox(clear, w, tol + pad) || classify(clear, w, tol) === 'out') continue; // on the clearance surface counts as inside (touching)
      let bad = false; for (const I of excl) if (inBox(I, w, 0) && classify(I, w, tol) === 'in') { bad = true; break; }
      if (!bad) ok[(j * nr + i) * nz + k] = 1;
    }
  }
  // per angle: 2-D prefix sums of blocked nodes over (i, k)
  const S = new Int32Array(na * (nr + 1) * (nz + 1));
  for (let j = 0; j < na; j++) for (let i = 0; i < nr; i++) for (let k = 0; k < nz; k++) {
    const b = ok[(j * nr + i) * nz + k] ? 0 : 1, o = j * (nr + 1) * (nz + 1);
    S[o + (i + 1) * (nz + 1) + k + 1] = b + S[o + i * (nz + 1) + k + 1] + S[o + (i + 1) * (nz + 1) + k] - S[o + i * (nz + 1) + k];
  }
  const blocked = (j, i0, i1, k0, k1) => { const o = ((j % na + na) % na) * (nr + 1) * (nz + 1), W = nz + 1; return S[o + (i1 + 1) * W + k1 + 1] - S[o + i0 * W + k1 + 1] - S[o + (i1 + 1) * W + k0] + S[o + i0 * W + k0]; };
  return { R, A, Z, nr, na, nz, ok, blocked, c, allowed: ok.reduce((a, b) => a + b, 0) };
}
// Free angular half-width (rad) of box (i0..i1, k0..k1) around angle th: every node within it is allowed. One extra
// node beyond each edge must be allowed too (the true sector edge falls between nodes).
function freeHalf(G, box, th, cap) {
  const da = 2 * Math.PI / G.na, j0 = Math.round(th / da), off = Math.abs(th - j0 * da); let n = 0;
  if (G.blocked(j0, ...box)) return -1;
  const maxN = Math.min(Math.floor(G.na / 2) - 1, Math.ceil((cap + off) / da) + 2);
  while (n < maxN && !G.blocked(j0 + n + 1, ...box) && !G.blocked(j0 - n - 1, ...box)) n++;
  return Math.max(0, (n - 1) * da - off);
}
// Sector s (centre c) giving static moment T about the pump axis: U = m(φ)·c + mr(φ)·(cos θ, sin θ). Returns φ, θ.
function solveSector(box, rho, T, c, phiMax) {
  const t = box.z1 - box.z0, kA = rho * KGM3 * t * (box.rout ** 2 - box.rin ** 2), kM = rho * KGM3 * t * (2 / 3) * (box.rout ** 3 - box.rin ** 3);
  const need = phi => { const m = kA * phi, d = [T[0] - m * c[0], T[1] - m * c[1]]; return { f: kM * Math.sin(phi) - hyp(...d), d }; };
  if (need(phiMax).f < 0) return null;
  let lo = 0, hi = phiMax; for (let it = 0; it < 60; it++) { const mid = (lo + hi) / 2; if (need(mid).f >= 0) hi = mid; else lo = mid; }
  const d = need(hi).d; return { phi: hi, th: Math.atan2(d[1], d[0]) };
}
// Best piece in grid G for target moment T (g·mm, about the pump axis). Candidate boxes (radial / axial node ranges)
// are tried in order of capacity; the first whose solved sector fits the free angular span wins (the largest box
// gives the smallest angular span). When no box reaches T, the piece with the largest moment along T̂ is returned
// (short = true). rinFixed: the inner radius is the first radial node (crescent: touch the swinglink).
export function bestSector(G, rho, T, { rinFixed = false, phiMax = ROTOR.phiMax, minCells = 2, cancelled = () => false, accept = () => true, tries = ROTOR.verify, onlyBox = null } = {}) {
  const c = G.c, Tm = hyp(...T); if (!(Tm > 0)) return { none: true };
  const that = [T[0] / Tm, T[1] / Tm], boxes = [];
  for (let i0 = 0; i0 < G.nr - minCells; i0++) { if (rinFixed && i0 > 0) break;
    for (let i1 = i0 + minCells; i1 < G.nr; i1++) for (let k0 = 0; k0 < G.nz - minCells; k0++) for (let k1 = k0 + minCells; k1 < G.nz; k1++) {
      if (onlyBox && (i0 !== onlyBox[0] || i1 !== onlyBox[1] || k0 !== onlyBox[2] || k1 !== onlyBox[3])) continue;
      const b = { rin: G.R[i0], rout: G.R[i1], z0: G.Z[k0], z1: G.Z[k1], idx: [i0, i1, k0, k1] };
      b.cap = (b.z1 - b.z0) * (b.rout ** 3 - b.rin ** 3); boxes.push(b);
    } }
  boxes.sort((a, b) => b.cap - a.cap);
  let best = null, n = 0;
  for (const b of boxes) {
    if ((++n & 1023) === 0 && cancelled()) throw new Error('cancelled');
    const sol = solveSector(b, rho, T, c, phiMax);
    if (sol) {
      const free = freeHalf(G, b.idx, ((sol.th % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), sol.phi);
      if (free >= sol.phi && sol.phi > 0) { const s = { ...b, cx: c[0], cy: c[1], th: sol.th, phi: sol.phi }; if (accept(s)) return { s, short: false }; if (--tries <= 0) break; }
      continue;
    }
    // short fallback: the largest moment along T̂ with the free span at θ = direction of T − m c (≈ T̂)
    const th = Math.atan2(that[1], that[0]), free = Math.min(phiMax, freeHalf(G, b.idx, ((th % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), phiMax));
    if (!(free > 0)) continue;
    const s = { ...b, cx: c[0], cy: c[1], th, phi: free }, p = pieceProps(s, rho), along = p.U[0] * that[0] + p.U[1] * that[1];
    if (!best || along > best.along) best = { s, along };
  }
  // short: the best fallback that passes the check (a few tries, shrinking it by one node each time)
  for (let t = 0; best && t < 6; t++) { if (accept(best.s)) return { s: best.s, short: true }; const [i0, i1, k0, k1] = best.s.idx; if (i1 - i0 <= minCells || k1 - k0 <= minCells) break;
    const ni = [i0, i1 - 1, k0 + 1, k1 - 1]; best = { s: { ...best.s, idx: ni, rout: G.R[ni[1]], z0: G.Z[ni[2]], z1: G.Z[ni[3]], phi: best.s.phi * 0.95 } }; }
  return { none: true };
}
// Properties of a piece about the pump axis (the sector's own moment is about its centre c).
export function pieceProps(s, rho) {
  const p = sectorProps(s, rho), cx = s.cx || 0, cy = s.cy || 0;
  return { ...p, U: [p.U[0] + p.mass * cx, p.U[1] + p.mass * cy] };
}
// Preview mesh in world coordinates (+ face ids and exact corner normals for the CAD reconstruction, frame coords).
export function pieceMesh(s, fr, opt) {
  const m = sectorMesh(s, opt), cx = s.cx || 0, cy = s.cy || 0, pf = Float64Array.from(m.pos);
  for (let i = 0; i < pf.length; i += 3) { pf[i] += cx; pf[i + 1] += cy; }
  return { posF: pf, pos: fromFrame(pf, fr), idx: m.idx, fid: m.fid, nrm: m.nrm, cn: m.cn };
}
// Voxel preview: the allowed grid nodes inside the piece (frame → world), for display only.
export function pieceVoxels(G, s, fr, cap = 6000) {
  const out = [], da = 2 * Math.PI / G.na;
  for (let j = 0; j < G.na; j++) { let d = G.A[j] - s.th; d = Math.atan2(Math.sin(d), Math.cos(d)); if (Math.abs(d) > s.phi) continue;
    for (let i = 0; i < G.nr; i++) { if (G.R[i] < s.rin - 1e-9 || G.R[i] > s.rout + 1e-9) continue;
      for (let k = 0; k < G.nz; k++) { if (G.Z[k] < s.z0 - 1e-9 || G.Z[k] > s.z1 + 1e-9 || !G.ok[(j * G.nr + i) * G.nz + k]) continue;
        out.push(G.c[0] + G.R[i] * Math.cos(G.A[j]), G.c[1] + G.R[i] * Math.sin(G.A[j]), G.Z[k]); } } }
  const step = Math.max(1, Math.ceil(out.length / 3 / cap)), sel = [];
  for (let n = 0; n < out.length / 3; n += step) sel.push(out[3 * n], out[3 * n + 1], out[3 * n + 2]);
  const cell = Math.min((G.R[1] - G.R[0]) || 1, (G.Z[1] - G.Z[0]) || 1, ((s.rin + s.rout) / 2) * da) * 0.8;
  return { pts: fromFrame(Float64Array.from(sel), fr), cell };
}

// Check a piece: every vertex and triangle centre of its preview mesh is inside the clearance or on its surface (within
// tol: touching is allowed) and not inside any excluded body. Vertices plus centres, not edge crossings: the piece's
// and the clearance's facets are different chords of the same curved surfaces, so their edges cross at sub-tol depth.
export function pieceFits(s, fr, clearI, exclI, tol) {
  const m = pieceMesh(s, fr, { perTurn: 96, nr: 2, nz: 2 }), P = m.pos, ix = m.idx, pts = [];
  for (let i = 0; i < P.length; i += 3) pts.push([P[i], P[i + 1], P[i + 2]]);
  for (let t = 0; t < ix.length; t += 3) pts.push([0, 1, 2].map(k => (P[3 * ix[t] + k] + P[3 * ix[t + 1] + k] + P[3 * ix[t + 2] + k]) / 3));
  for (const x of pts) {
    if (!inBox(clearI, x, tol) || classify(clearI, x, tol) === 'out') return false;
    for (const I of exclI) if (inBox(I, x, 0) && classify(I, x, tol) === 'in') return false;
  }
  return true;
}
// Whole solve (src/rotor-worker.js). in: { fr, mom: { rotor, shaft, cw, swing, orbit } (momZ, axis frame), swingC,
// swingR (crescent centre + contact radius), clear: { cres, a, b } (buildIndex), extent: { cres, a, b }, excl: { cres, a, b }
// ([buildIndex]), rho: { cres, a, b }, tol }. Pieces that have no clearance body are skipped.
// 1. The crescent (on the swinglink) cancels the static imbalance of the orbiting unit + swinglink central portion.
// 2. The two rotor counterweights cancel what is left of the whole rotating set, static and couple (two planes). Their
//    axial centres depend on the boxes chosen, so the targets are re-solved with the chosen centres until the boxes stop
//    changing; the last pass keeps the boxes and solves only the angular spans, so the targets are met exactly.
export function solveRotor(inp, { progress = () => { }, cancelled = () => false } = {}) {
  const { fr } = inp, out = { pieces: {}, notes: [] }, M = inp.mom, grids = {};
  const grid = (key, label, c, rLo) => {
    if (grids[key] !== undefined) return grids[key];
    const I = inp.clear[key]; if (!I) { out.notes.push(`${label}: no clearance body — skipped`); return (grids[key] = null); }
    const ex = inp.extent[key]; progress(`${label}: mapping the clearance`, 0);
    const G = occupancy({ clear: I, excl: inp.excl[key] || [], fr, c, rLo: Math.max(rLo, 1e-6), rHi: ex.r1, zLo: ex.z0, zHi: ex.z1, tol: inp.tol[key], cancelled });
    if (!G.allowed) { out.notes.push(`${label}: no free space found in the clearance body`); return (grids[key] = null); }
    return (grids[key] = G);
  };
  const one = (key, label, T, c, rLo, rinFixed, onlyBox, quiet) => {
    const G = grid(key, label, c, rLo); if (!G) return null;
    const I = inp.clear[key], rho = inp.rho[key]; progress(`${label}: fitting the piece`, 0.5);
    const r = bestSector(G, rho, T, { rinFixed, cancelled, onlyBox, accept: s => pieceFits(s, fr, I, inp.excl[key] || [], inp.tol[key]) });
    if (r.none) { if (!quiet) out.notes.push(`${label}: no piece fits the clearance body`); return null; }
    const p = pieceProps(r.s, rho);
    const short = r.short ? Math.max(0, hyp(...T) - (p.U[0] * T[0] + p.U[1] * T[1]) / hyp(...T)) : 0;
    return { key, label, s: r.s, rho, ...p, target: T, short: r.short, shortBy: short, voxels: null, G };
  };
  const finish = p => { if (!p) return null; if (p.short) out.notes.push(`${p.label}: the clearance body is too small — the piece reaches ${(100 * (1 - p.shortBy / hyp(...p.target))).toFixed(1)} % of its target`);
    p.voxels = pieceVoxels(p.G, p.s, fr); p.grid = { nr: p.G.nr, na: p.G.na, nz: p.G.nz, allowed: p.G.allowed }; delete p.G; return p; };
  const set = momAdd(M.rotor, M.shaft, M.cw, M.swing, M.orbit), Tc = crescentTarget(M.orbit.U, M.swing.U);
  out.targets = { crescent: Tc }; out.before = residual(set);
  const cres = hyp(...Tc) > 0 ? one('cres', 'Swinglink crescent', Tc, inp.swingC, inp.swingR, true) : null;
  out.pieces.cres = finish(cres);
  const after = momAdd(set, cres && pieceMom(cres)), rA = inp.extent.a?.r0 ?? 0, rB = inp.extent.b?.r0 ?? 0;
  out.afterCrescent = residual(after);
  let pA = null, pB = null, pt = null;
  if (!inp.clear.a || !inp.clear.b) {
    // one plane only: static correction alone (a couple needs two planes)
    const key = inp.clear.a ? 'a' : inp.clear.b ? 'b' : null;
    if (!inp.clear.a) out.notes.push('Rotor counterweight A: no clearance body — skipped'); if (!inp.clear.b) out.notes.push('Rotor counterweight B: no clearance body — skipped');
    if (key && hyp(...after.U) > 0) { const p = one(key, key === 'a' ? 'Rotor counterweight A' : 'Rotor counterweight B', [-after.U[0], -after.U[1]], [0, 0], key === 'a' ? rA : rB, false);
      if (key === 'a') pA = p; else pB = p; out.notes.push('Only one counterweight clearance: static imbalance corrected, couple not corrected (needs two planes)'); }
  } else {
    let zA = (inp.extent.a.z0 + inp.extent.a.z1) / 2, zB = (inp.extent.b.z0 + inp.extent.b.z1) / 2, boxA = null, boxB = null;
    for (let it = 0; it < ROTOR.iters; it++) {
      if (cancelled()) throw new Error('cancelled');
      pt = pairTargets(after.U, after.Mz, zA, zB);
      const last = it === ROTOR.iters - 1;
      // keep the boxes once chosen (exact pass); fall back to a free search when a kept box cannot reach its new target
      const fit = (key, label, t, rLo, box) => { let p = box ? one(key, label, t.U, [0, 0], rLo, false, box, true) : null; if (!p || p.short) p = one(key, label, t.U, [0, 0], rLo, false, null, !last) || p; return p; };
      pA = pt.A.mr > 0 ? fit('a', 'Rotor counterweight A', pt.A, rA, boxA) : null;
      pB = pt.B.mr > 0 ? fit('b', 'Rotor counterweight B', pt.B, rB, boxB) : null;
      const nA = pA ? (pA.s.z0 + pA.s.z1) / 2 : zA, nB = pB ? (pB.s.z0 + pB.s.z1) / 2 : zB;
      const same = Math.abs(nA - zA) < 1e-9 && Math.abs(nB - zB) < 1e-9;
      boxA = pA?.s.idx || null; boxB = pB?.s.idx || null; zA = nA; zB = nB;
      if (same) break;
    }
    out.targets.A = pt.A; out.targets.B = pt.B; out.targets.sep = pt.sep;
    if (pt.sep < 0.5) out.notes.push('The remaining imbalance acts between the two counterweight planes, so correcting static and couple together puts both counterweights on the same side (0° apart); 180° apart would need material removed from one plane');
    else if (pt.sep < 179.5) out.notes.push(`The static imbalance and the couple are not in one axial plane: the exact two-plane correction puts the counterweights ${pt.sep.toFixed(1)}° apart instead of 180°`);
  }
  out.pieces.a = finish(pA); out.pieces.b = finish(pB);
  const fin = momAdd(after, pA && pieceMom(pA), pB && pieceMom(pB));
  out.leftover = residual(fin);
  return out;
}
// Mesh of a piece for the CAD reconstruction (src/cad/cad-core.js): world positions, face ids, exact corner normals
// rotated to world (n_world = Rᵀ n_frame).
export function pieceCadMesh(s, fr) {
  const m = pieceMesh(s, fr), R = fr.R, N = new Float64Array(m.nrm.length);
  for (let i = 0; i < N.length; i += 3) { const x = m.nrm[i], y = m.nrm[i + 1], z = m.nrm[i + 2];
    N[i] = R[0] * x + R[3] * y + R[6] * z; N[i + 1] = R[1] * x + R[4] * y + R[7] * z; N[i + 2] = R[2] * x + R[5] * y + R[8] * z; }
  return { V: Float64Array.from(m.pos), T: Int32Array.from(m.idx), F: Int32Array.from(m.fid), NN: N, CN: Int32Array.from(m.cn) };
}
