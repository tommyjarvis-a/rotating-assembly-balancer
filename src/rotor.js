// 0.2.0-alpha.9 rotor use case (scroll pump): swinglink crescent + two rotor counterweights. Pure JS (worker + Node).
//
// What rotates with the driveshaft (pump axis = the spin axis):
//   rotor        several bodies acting as one entity (core, magnets, rivets, …)
//   driveshaft   spins on the pump axis; the rotor is pressed onto it
//   swinglink    the user-supplied central portion; rides in the scroll's centre bearing, pivots on the drive pin
//   orbiting unit scroll + tip seal + parts that ride with them (bodies or typed masses), at the orbit radius
// Static + couple (0.2.0-alpha.9), in the axis frame:
//   crescent target   T_c = −(U_orbit + U_swing)                        — the crescent completes the swinglink
//   rotor pair        A and B cancel the static U and the moment M of everything else (two planes, pairTargets)
// Each piece is an annular sector (src/sector.js) inside its own clearance body, outside every role body. The crescent
// is centred on the swinglink axis and starts at the central portion's outer radius, so it touches it. The two rotor
// counterweights sit in their own clearance discs (Rotor CW space A / B) and are a matched pair (Steven, 2026-12-08 10:49 PM
// ET): the same inner and outer diameter and the same thickness; the solver chooses that common band and thickness,
// each piece's axial position in its disc, and each piece's angular position and start / end angles (pairSectors).
// The swinglink's small pivot is treated as locked (it turns with the shaft as one rigid body).
import { classify } from './contain.js';
import { fromFrame } from './generator.js';
import { sectorProps, sectorMesh } from './sector.js';
import { KGM3 } from './mass.js';
import { fitCylinderTris } from './fit.js';
// lig: the least material (mm) between a carried hole and the piece's edge
export const ROTOR = { nr: 36, na: 144, nz: 18, phiMax: Math.PI / 2, verify: 40, iters: 8, lig: 1 };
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
// Holes of a clearance body (0.2.0-alpha.9), from its B-rep faces (faces: flat [first, last] triangle ranges): every
// cylindrical face parallel to the spin axis, grouped by circle. Concave faces (the material is outside the circle):
// one coaxial with the piece centre c is the bore (the no-go inner area: it sets the piece's inner radius); a closed one
// elsewhere is a through hole (a rivet hole): the generated piece may cover it and then carries the same hole, its
// missing material counted. A concave arc that does not close (a notch or step) stays a no-go region (the grid sees it as
// outside the clearance). Convex coaxial faces are the rims. Returns { bore, holes: [{ c: [u, v], r, z0, z1 }], partial }.
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export function bodyHoles(pos, idx, faces, fr, c = [0, 0], tol = 1e-3) {
  const W = [fr.R[6], fr.R[7], fr.R[8]], groups = [], out = { bore: null, holes: [], partial: 0, rims: [] };
  if (!faces || !faces.length) return out;
  for (let f = 0; f + 1 < faces.length; f += 2) {
    const tris = []; for (let t = faces[f]; t <= faces[f + 1]; t++) tris.push(t);
    if (tris.length < 2) continue;
    const cy = fitCylinderTris(pos, idx, tris); if (cy.error) continue;
    if (Math.abs(cy.d[0] * W[0] + cy.d[1] * W[1] + cy.d[2] * W[2]) < 1 - 1e-6) continue;
    const q = toF(fr, cy.p), cu = [q[0], q[1]], ang = []; let conc = 0, z0 = 1 / 0, z1 = -1 / 0;
    for (const t of tris) {
      const P = [0, 1, 2].map(k => { const v = idx[3 * t + k]; return toF(fr, [pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]]); });
      const n = cross3(sub3(P[1], P[0]), sub3(P[2], P[0])), mx = (P[0][0] + P[1][0] + P[2][0]) / 3 - cu[0], my = (P[0][1] + P[1][1] + P[2][1]) / 3 - cu[1];
      conc += n[0] * mx + n[1] * my;
      for (const x of P) { z0 = Math.min(z0, x[2]); z1 = Math.max(z1, x[2]); ang.push(Math.atan2(x[1] - cu[1], x[0] - cu[0])); }
    }
    let g = groups.find(g => hyp(g.c[0] - cu[0], g.c[1] - cu[1]) < tol * (1 + cy.r) && Math.abs(g.r - cy.r) < tol * (1 + cy.r));
    if (!g) groups.push(g = { c: cu, r: cy.r, conc: 0, z0, z1, ang: [] });
    g.conc += conc; g.z0 = Math.min(g.z0, z0); g.z1 = Math.max(g.z1, z1); g.ang.push(...ang);
  }
  const closed = a => { const s = a.map(x => (x + 2 * Math.PI) % (2 * Math.PI)).sort((x, y) => x - y); let gap = s[0] + 2 * Math.PI - s[s.length - 1]; for (let i = 1; i < s.length; i++) gap = Math.max(gap, s[i] - s[i - 1]); return gap < Math.PI / 3; };
  for (const g of groups) {
    const coax = hyp(g.c[0] - c[0], g.c[1] - c[1]) < tol * (1 + g.r), h = { c: g.c, r: g.r, z0: g.z0, z1: g.z1 };
    if (g.conc >= 0) { if (coax) out.rims.push(h); continue; }
    if (coax) { if (!out.bore || g.r > out.bore.r) out.bore = h; }
    else if (closed(g.ang)) out.holes.push(h); else out.partial++;
  }
  return out;
}
// Where a through hole h sits relative to piece s: 'in' (wholly inside: the piece carries the hole), 'out' (clear of
// it) or 'cross' (it would cut the piece's edge or leave less than lig of material to it, or it does not run through
// the piece's thickness).
export function holeRel(s, h, lig = ROTOR.lig) {
  if (h.z1 <= s.z0 + 1e-9 || h.z0 >= s.z1 - 1e-9) return 'out';
  const x = h.c[0] - (s.cx || 0), y = h.c[1] - (s.cy || 0), rho = hyp(x, y), a = Math.atan2(y, x), d = Math.atan2(Math.sin(a - s.th), Math.cos(a - s.th)), full = s.phi >= Math.PI - 1e-9;
  const inAng = full || Math.abs(d) <= s.phi; let sd;
  if (inAng && rho >= s.rin && rho <= s.rout) { let m = Math.min(rho - s.rin, s.rout - rho); if (!full) { const e = s.phi - Math.abs(d); m = Math.min(m, e >= Math.PI / 2 ? rho : rho * Math.sin(e)); } sd = -m; }
  else if (inAng) sd = rho < s.rin ? s.rin - rho : rho - s.rout;
  else { sd = 1 / 0; for (const e of [s.th - s.phi, s.th + s.phi]) { const ux = Math.cos(e), uy = Math.sin(e), t = Math.min(s.rout, Math.max(s.rin, x * ux + y * uy)); sd = Math.min(sd, hyp(x - t * ux, y - t * uy)); } }
  if (sd >= h.r) return 'out';
  if (sd <= -(h.r + lig) && h.z0 <= s.z0 + 1e-6 && h.z1 >= s.z1 - 1e-6) return 'in';
  return 'cross';
}
// Smallest material ligament (mm) between a carried hole and the piece's edge (diagnostic).
export function holeLigament(s, h) { const t = { ...s }; let lo = 0, hi = h.r + Math.max(s.rout, 1); for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (holeRel(s, { ...h, r: h.r + m }, 0) === 'in') lo = m; else hi = m; } return lo; }
const holeMass = (h, t, rho) => rho * KGM3 * Math.PI * h.r ** 2 * t;
// Solve a piece for static moment T when it may carry holes: the sector itself must give T + Σ m_h·c_h of the holes it
// ends up containing (fixed point over the set of contained holes). null if a hole would cross the piece's edge.
function withHoles(T, holes, t, rho, solve) {
  if (!holes || !holes.length) { const s = solve(T); if (s) s.holes = []; return s; }
  let inside = [];
  for (let it = 0; it < 12; it++) {
    const T2 = [T[0], T[1]]; for (const h of inside) { const m = holeMass(h, t, rho); T2[0] += m * h.c[0]; T2[1] += m * h.c[1]; }
    const s = solve(T2); if (!s) return null;
    const rel = holes.map(h => holeRel(s, h)), nin = holes.filter((h, i) => rel[i] === 'in');
    if (nin.length === inside.length && nin.every(h => inside.includes(h))) { if (rel.includes('cross')) return null; s.holes = nin; return s; }
    inside = nin;
  }
  return null;
}
// Allowed-node grid: nodes (r_i, a_j, z_k) about c that are inside the clearance and outside every excluded body.
// Rs / Zs: explicit node lists (the matched counterweight pair shares one radial grid and one axial spacing).
export function occupancy({ clear, excl = [], fr, c = [0, 0], rLo, rHi, zLo, zHi, nr = ROTOR.nr, na = ROTOR.na, nz = ROTOR.nz, Rs = null, Zs = null, fill = [], tol = 0, cancelled = () => false }) {
  if (Rs) nr = Rs.length; if (Zs) nz = Zs.length;
  const R = [], A = [], Z = [], ok = new Uint8Array(nr * na * nz), pad = 1e-9;
  for (let i = 0; i < nr; i++) R.push(Rs ? Rs[i] : rLo + (rHi - rLo) * i / (nr - 1));
  for (let j = 0; j < na; j++) A.push(2 * Math.PI * j / na);
  for (let k = 0; k < nz; k++) Z.push(Zs ? Zs[k] : zLo + (zHi - zLo) * k / (nz - 1));
  const P = new Float64Array(3);
  for (let j = 0; j < na; j++) {
    if (cancelled()) throw new Error('cancelled');
    for (let i = 0; i < nr; i++) for (let k = 0; k < nz; k++) {
      P[0] = c[0] + R[i] * Math.cos(A[j]); P[1] = c[1] + R[i] * Math.sin(A[j]); P[2] = Z[k];
      if (fill.length && fill.some(h => hyp(P[0] - h.c[0], P[1] - h.c[1]) <= h.r + tol && P[2] >= h.z0 - tol && P[2] <= h.z1 + tol)) { ok[(j * nr + i) * nz + k] = 1; continue; } // a through hole the piece may carry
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
  // f is not monotonic when the centre is off the pump axis (the piece's own mass at c works against T as φ grows):
  // take the first φ where it reaches 0 (the smallest piece), found by sampling and then bisection
  let lo = 0, hi = -1; for (let n = 1; n <= 96; n++) { const x = phiMax * n / 96; if (need(x).f >= 0) { hi = x; break; } lo = x; }
  if (hi < 0) return null;
  for (let it = 0; it < 60; it++) { const mid = (lo + hi) / 2; if (need(mid).f >= 0) hi = mid; else lo = mid; }
  const d = need(hi).d; return { phi: hi, th: Math.atan2(d[1], d[0]) };
}
// Best piece in grid G for target moment T (g·mm, about the pump axis). Candidate boxes (radial / axial node ranges)
// are tried in order of capacity; the first whose solved sector fits the free angular span wins (the largest box
// gives the smallest angular span). When no box reaches T, the piece with the largest moment along T̂ is returned
// (short = true). rinFixed: the inner radius is the first radial node (crescent: touch the swinglink).
export function bestSector(G, rho, T, { rinFixed = false, phiMax = ROTOR.phiMax, minCells = 2, cancelled = () => false, accept = () => true, tries = ROTOR.verify, onlyBox = null, holes = [] } = {}) {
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
    const sol = withHoles(T, holes, b.z1 - b.z0, rho, T2 => { const r = solveSector(b, rho, T2, c, phiMax); return r && { ...b, cx: c[0], cy: c[1], th: r.th, phi: r.phi }; });
    if (sol) {
      const free = freeHalf(G, b.idx, ((sol.th % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), sol.phi);
      if (free >= sol.phi && sol.phi > 0) { if (accept(sol)) return { s: sol, short: false }; if (--tries <= 0) break; }
      continue;
    }
    if (holes.length && solveSector(b, rho, T, c, phiMax)) continue; // reachable, but only with a hole across the edge
    // short fallback: the largest moment along T̂ with the free span at θ = direction of T − m c (≈ T̂)
    const th = Math.atan2(that[1], that[0]), free = Math.min(phiMax, freeHalf(G, b.idx, ((th % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), phiMax));
    if (!(free > 0)) continue;
    const s = { ...b, cx: c[0], cy: c[1], th, phi: free }, rel = holes.map(h => holeRel(s, h)); if (rel.includes('cross')) continue;
    s.holes = holes.filter((h, i) => rel[i] === 'in'); const p = pieceProps(s, rho), along = p.U[0] * that[0] + p.U[1] * that[1];
    if (!best || along > best.along) best = { s, along };
  }
  // short: the best fallback that passes the check (a few tries, shrinking it by one node each time)
  for (let t = 0; best && t < 6; t++) { if (accept(best.s)) return { s: best.s, short: true }; const [i0, i1, k0, k1] = best.s.idx; if (i1 - i0 <= minCells || k1 - k0 <= minCells) break;
    const ni = [i0, i1 - 1, k0 + 1, k1 - 1], ns = { ...best.s, idx: ni, rout: G.R[ni[1]], z0: G.Z[ni[2]], z1: G.Z[ni[3]], phi: best.s.phi * 0.95 }, rel = holes.map(h => holeRel(ns, h));
    if (rel.includes('cross')) break; ns.holes = holes.filter((h, i) => rel[i] === 'in'); best = { s: ns }; }
  return { none: true };
}
// Matched rotor counterweight pair (0.2.0-alpha.9). GA, GB: grids of the two clearance discs about the pump axis with
// the same radial nodes and the same axial spacing. S, M: the static imbalance and its moment about the frame origin
// that the pair must cancel. Every common band (rin, rout) and thickness (nk axial cells) is tried, largest capacity
// first; for each, every axial position of A in disc A and of B in disc B: the two-plane targets at those mid-planes
// give each piece's angle θ (the target direction) and half-span φ (m·r = k·sin φ). The first band whose pair fits
// both free angular spans (and passes accept) wins; within a band the lightest pair. Same OD, ID and thickness by
// construction; θ, φ (start / end angles) and the axial positions differ. Returns null if no pair reaches scale·(S, M).
export function pairSectors(GA, GB, rho, S, M, { scale = 1, phiMax = ROTOR.phiMax, minCells = 2, cancelled = () => false, acceptA = () => true, acceptB = () => true, tries = ROTOR.verify, holesA = [], holesB = [], rinFixed = true } = {}) {
  const R = GA.R, dz = GA.Z[1] - GA.Z[0], nzMax = Math.min(GA.nz, GB.nz) - 1, Sx = [S[0] * scale, S[1] * scale], Mx = [M[0] * scale, M[1] * scale], boxes = [];
  for (let i0 = 0; i0 < (rinFixed ? 1 : R.length - minCells); i0++) for (let i1 = i0 + minCells; i1 < R.length; i1++) for (let nk = minCells; nk <= nzMax; nk++)
    boxes.push({ i0, i1, nk, cap: nk * dz * (R[i1] ** 3 - R[i0] ** 3) });
  boxes.sort((a, b) => b.cap - a.cap);
  const norm = a => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const side = (G, i0, i1, k0, nk, X, r, holes) => { // one piece of the pair (carrying the holes it covers), or null
    const rin = R[i0], rout = R[i1], z0 = G.Z[k0], z1 = G.Z[k0 + nk], t = z1 - z0, kM = r * KGM3 * t * (2 / 3) * (rout ** 3 - rin ** 3);
    const s = withHoles(X.U, holes, t, r, T2 => { const x = hyp(...T2) / kM; if (!(x <= Math.sin(phiMax))) return null; const phi = Math.asin(Math.max(0, x)); if (!(phi > 0)) return null;
      return { rin, rout, z0, z1, idx: [i0, i1, k0, k0 + nk], cx: 0, cy: 0, th: Math.atan2(T2[1], T2[0]), phi }; });
    if (!s) return null;
    const free = freeHalf(G, s.idx, norm(s.th), s.phi); if (free < s.phi) return null;
    s.mass = pieceProps(s, r).mass; return s;
  };
  let n = 0;
  for (const b of boxes) {
    const cands = [];
    for (let kA = 0; kA + b.nk < GA.nz; kA++) for (let kB = 0; kB + b.nk < GB.nz; kB++) {
      if ((++n & 4095) === 0 && cancelled()) throw new Error('cancelled');
      const zA = (GA.Z[kA] + GA.Z[kA + b.nk]) / 2, zB = (GB.Z[kB] + GB.Z[kB + b.nk]) / 2; if (!(Math.abs(zA - zB) > 1e-9)) continue;
      const t = pairTargets(Sx, Mx, zA, zB), sA = side(GA, b.i0, b.i1, kA, b.nk, t.A, rho.a, holesA); if (!sA) continue;
      const sB = side(GB, b.i0, b.i1, kB, b.nk, t.B, rho.b, holesB); if (!sB) continue;
      cands.push({ sA, sB, t, mass: sA.mass + sB.mass });
    }
    cands.sort((a, c) => a.mass - c.mass);
    for (const c of cands) { if (acceptA(c.sA) && acceptB(c.sB)) return { A: c.sA, B: c.sB, targets: c.t }; if (--tries <= 0) return null; }
  }
  return null;
}
// Properties of a piece about the pump axis (the sector's own moment is about its centre c).
// Holes the piece carries (s.holes: through holes wholly inside it) are taken out of its volume, mass and moment.
export function pieceProps(s, rho) {
  const p = sectorProps(s, rho), cx = s.cx || 0, cy = s.cy || 0, t = s.z1 - s.z0, U = [p.U[0] + p.mass * cx, p.U[1] + p.mass * cy];
  let vol = p.vol, mass = p.mass;
  for (const h of s.holes || []) { const m = holeMass(h, t, rho); vol -= Math.PI * h.r ** 2 * t; mass -= m; U[0] -= m * h.c[0]; U[1] -= m * h.c[1]; }
  return { ...p, vol, mass, U, mr: hyp(...U), holeVol: p.vol - vol, solidVol: p.vol };
}
// The carried holes as world cylinders for the CAD export (cut through the rebuilt sector solid).
export function pieceCadHoles(s, fr) {
  const W = [fr.R[6], fr.R[7], fr.R[8]];
  return (s.holes || []).map(h => ({ p: Array.from(fromFrame([h.c[0], h.c[1], s.z0 - 1], fr)), d: W, r: h.r, h: s.z1 - s.z0 + 2 }));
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
      const pu = G.c[0] + G.R[i] * Math.cos(G.A[j]), pv = G.c[1] + G.R[i] * Math.sin(G.A[j]); if ((s.holes || []).some(h => hyp(pu - h.c[0], pv - h.c[1]) < h.r)) continue;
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
export function pieceFits(s, fr, clearI, exclI, tol, fill = []) {
  const m = pieceMesh(s, fr, { perTurn: 96, nr: 2, nz: 2 }), P = m.pos, ix = m.idx, pts = [];
  for (let i = 0; i < P.length; i += 3) pts.push([P[i], P[i + 1], P[i + 2]]);
  for (let t = 0; t < ix.length; t += 3) pts.push([0, 1, 2].map(k => (P[3 * ix[t] + k] + P[3 * ix[t + 1] + k] + P[3 * ix[t + 2] + k]) / 3));
  for (const x of pts) {
    if (fill.length) { const q = toF(fr, x); if (fill.some(h => hyp(q[0] - h.c[0], q[1] - h.c[1]) <= h.r + tol && q[2] >= h.z0 - tol && q[2] <= h.z1 + tol)) continue; }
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
  const { fr } = inp, out = { pieces: {}, notes: [] }, M = inp.mom, grids = {}, HO = inp.holes || {};
  const holesOf = k => (HO[k] && HO[k].holes) || [], boreOf = k => (HO[k] && HO[k].bore) || null;
  out.holes = Object.fromEntries(['cres', 'a', 'b'].filter(k => HO[k]).map(k => [k, { bore: boreOf(k), holes: holesOf(k), partial: HO[k].partial || 0 }]));
  const grid = (key, label, c, rLo, nodes = {}) => {
    if (grids[key] !== undefined) return grids[key];
    const I = inp.clear[key]; if (!I) { out.notes.push(`${label}: no clearance body — skipped`); return (grids[key] = null); }
    const ex = inp.extent[key]; progress(`${label}: mapping the clearance`, 0);
    const G = occupancy({ clear: I, excl: inp.excl[key] || [], fr, c, rLo: Math.max(rLo, 1e-6), rHi: ex.r1, zLo: ex.z0, zHi: ex.z1, ...nodes, fill: holesOf(key), tol: inp.tol[key], cancelled });
    if (!G.allowed) { out.notes.push(`${label}: no free space found in the clearance body`); return (grids[key] = null); }
    return (grids[key] = G);
  };
  const one = (key, label, T, c, rLo, rinFixed, onlyBox, quiet) => {
    const G = grid(key, label, c, rLo); if (!G) return null;
    const I = inp.clear[key], rho = inp.rho[key]; progress(`${label}: fitting the piece`, 0.5);
    const r = bestSector(G, rho, T, { rinFixed, cancelled, onlyBox, holes: holesOf(key), accept: s => pieceFits(s, fr, I, inp.excl[key] || [], inp.tol[key], holesOf(key)) });
    if (r.none) { if (!quiet) out.notes.push(`${label}: no piece fits the clearance body`); return null; }
    const p = pieceProps(r.s, rho);
    const short = r.short ? Math.max(0, hyp(...T) - (p.U[0] * T[0] + p.U[1] * T[1]) / hyp(...T)) : 0;
    return { key, label, s: r.s, rho, ...p, target: T, short: r.short, shortBy: short, voxels: null, G };
  };
  const finish = p => { if (!p) return null; if (p.short && p.key === 'cres') out.notes.push(`${p.label}: the clearance body is too small — the piece reaches ${(100 * (1 - p.shortBy / hyp(...p.target))).toPrecision(6)} % of its target (the rotor counterweights take the rest)`);
    p.voxels = pieceVoxels(p.G, p.s, fr); p.grid = { nr: p.G.nr, na: p.G.na, nz: p.G.nz, allowed: p.G.allowed }; delete p.G; return p; };
  const set = momAdd(M.rotor, M.shaft, M.cw, M.swing, M.orbit), Tc = crescentTarget(M.orbit.U, M.swing.U);
  out.targets = { crescent: Tc }; out.before = residual(set);
  const cresIn = Math.max(inp.swingR, boreOf('cres')?.r || 0), cres = hyp(...Tc) > 0 ? one('cres', 'Swinglink counterweight', Tc, inp.swingC, cresIn, true) : null;
  out.pieces.cres = finish(cres);
  const after = momAdd(set, cres && pieceMom(cres)), rA = boreOf('a')?.r ?? inp.extent.a?.r0 ?? 0, rB = boreOf('b')?.r ?? inp.extent.b?.r0 ?? 0;
  out.afterCrescent = residual(after);
  let pA = null, pB = null, pt = null;
  if (!inp.clear.a || !inp.clear.b) {
    // one plane only: static correction alone (a couple needs two planes)
    const key = inp.clear.a ? 'a' : inp.clear.b ? 'b' : null;
    if (!inp.clear.a) out.notes.push('Rotor counterweight A: no clearance body — skipped'); if (!inp.clear.b) out.notes.push('Rotor counterweight B: no clearance body — skipped');
    if (key && hyp(...after.U) > 0) { const p = one(key, key === 'a' ? 'Rotor counterweight A' : 'Rotor counterweight B', [-after.U[0], -after.U[1]], [0, 0], key === 'a' ? rA : rB, !!boreOf(key));
      if (key === 'a') pA = p; else pB = p; out.notes.push('Only one counterweight clearance: static imbalance corrected, couple not corrected (needs two planes)'); }
  } else {
    // the matched pair: one radial grid (the union of both discs' radial extents) and one axial spacing for both discs
    const eA = inp.extent.a, eB = inp.extent.b, rLo = Math.max(1e-6, rA, rB), rHi = Math.max(eA.r1, eB.r1);
    if (Math.abs(rA - rB) > 1e-3) out.notes.push(`The two clearance discs have different bores (Ø${(2 * rA).toFixed(3)} / Ø${(2 * rB).toFixed(3)} mm): both counterweights use the larger, so they keep the same inner diameter`);
    const Rs = Array.from({ length: ROTOR.nr }, (_, i) => rLo + (rHi - rLo) * i / (ROTOR.nr - 1));
    const dz = Math.min(eA.z1 - eA.z0, eB.z1 - eB.z0) / (ROTOR.nz - 1), zs = e => { const z = []; for (let k = 0; e.z0 + k * dz <= e.z1 + 1e-9 * (1 + Math.abs(e.z1)); k++) z.push(e.z0 + k * dz); return z; };
    const GA = grid('a', 'Rotor counterweight A', [0, 0], rLo, { Rs, Zs: zs(eA) }), GB = GA && grid('b', 'Rotor counterweight B', [0, 0], rLo, { Rs, Zs: zs(eB) });
    if (GA && GB && hyp(...after.U) + hyp(...after.Mz) > 0) {
      progress('Rotor counterweights A and B: fitting the matched pair', 0.6);
      const opt = sc => ({ scale: sc, cancelled, holesA: holesOf('a'), holesB: holesOf('b'), acceptA: s => pieceFits(s, fr, inp.clear.a, inp.excl.a || [], inp.tol.a, holesOf('a')), acceptB: s => pieceFits(s, fr, inp.clear.b, inp.excl.b || [], inp.tol.b, holesOf('b')) });
      let sol = pairSectors(GA, GB, inp.rho, after.U, after.Mz, opt(1)), reach = 1;
      if (!sol) { // the discs cannot take the full correction: the largest common fraction of it (keeps the pair's angles)
        let lo = 0, hi = 1, best = null; for (let it = 0; it < 12; it++) { const mid = (lo + hi) / 2, r = pairSectors(GA, GB, inp.rho, after.U, after.Mz, opt(mid)); if (r) { lo = mid; best = r; } else hi = mid; }
        sol = best; reach = lo;
        out.notes.push(sol ? `Rotor counterweights A and B: the clearance discs are too small for the full correction — the matched pair reaches ${(100 * reach).toFixed(1)} % of it` : 'Rotor counterweights A and B: no matched pair fits the clearance discs');
      }
      const mk = (key, label, s, G) => { const p = pieceProps(s, inp.rho[key]); return { key, label, s, rho: inp.rho[key], ...p, target: p.U, short: reach < 1, shortBy: 0, voxels: null, G }; };
      if (sol) { pA = mk('a', 'Rotor counterweight A', sol.A, GA); pB = mk('b', 'Rotor counterweight B', sol.B, GB); pt = pairTargets(after.U, after.Mz, (sol.A.z0 + sol.A.z1) / 2, (sol.B.z0 + sol.B.z1) / 2); out.reach = reach; }
    }
    if (!pt) pt = pairTargets(after.U, after.Mz, (eA.z0 + eA.z1) / 2, (eB.z0 + eB.z1) / 2);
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
