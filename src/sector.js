// 0.2.0-alpha.9: annular-sector counterweight pieces (rotor use case). A piece is the solid between two cylinders
// about the spin axis (radii rin < rout), two planes square to the axis (w = z0, z1) and — unless it is a full ring —
// two half-planes through the axis at θc ± φ. Every face is a plane or a cylinder, so the piece is a continuous,
// machinable shape and the CAD reconstruction (vendor/recon) rebuilds it as an exact solid for the STEP export.
// All geometry here is in the spin-axis frame (u, v, w) of src/imbalance.js; densities in kg/m³, lengths in mm.
import { KGM3 } from './mass.js';
const TAU = 2 * Math.PI;
// Exact properties of the analytic piece (not the preview mesh). Static moment = ∫ r̂⊥ dm, pointing at θc.
export function sectorProps(s, rho) {
  const t = s.z1 - s.z0, A = s.phi * (s.rout ** 2 - s.rin ** 2), vol = A * t, m = vol * rho * KGM3;
  const mr = rho * KGM3 * t * (2 / 3) * (s.rout ** 3 - s.rin ** 3) * Math.sin(s.phi);
  const rc = m > 0 ? mr / m : 0;
  return { vol, mass: m, mr, U: [mr * Math.cos(s.th), mr * Math.sin(s.th)], rc, zc: (s.z0 + s.z1) / 2 };
}
// Largest static moment the box (rin, rout, z0, z1) can give at half-angle ≤ phiMax (sin φ peaks at 90°).
export const sectorCapacity = (s, rho, phiMax) => rho * KGM3 * (s.z1 - s.z0) * (2 / 3) * (s.rout ** 3 - s.rin ** 3) * Math.sin(Math.min(phiMax, Math.PI / 2));
// Half-angle that gives static moment `mr` (null if the box cannot reach it).
export function phiFor(s, rho, mr) {
  const k = rho * KGM3 * (s.z1 - s.z0) * (2 / 3) * (s.rout ** 3 - s.rin ** 3); if (!(k > 0)) return null;
  const x = mr / k; return x > 1 ? null : Math.asin(Math.max(0, x));
}
// Closed, outward-oriented triangle mesh of the piece in the axis frame, with a face id per triangle
// (0 bottom w=z0, 1 top w=z1, 2 outer cylinder, 3 inner cylinder, 4 side θc−φ, 5 side θc+φ). Vertices on face
// borders are shared, so the mesh is 2-manifold (the reconstruction needs that). nrm / cn: the exact surface normal
// at every triangle corner (flat xyz list and an index per corner), so the fitter sees true cylinders.
export function sectorMesh(s, { perTurn = 144, nr = 3, nz = 3 } = {}) {
  const full = s.phi >= Math.PI - 1e-9, span = full ? TAU : 2 * s.phi, na = Math.max(full ? 24 : 4, Math.ceil(span / TAU * perTurn));
  const a0 = full ? s.th : s.th - s.phi, R = [], A = [], Z = [];
  for (let i = 0; i <= nr; i++) R.push(s.rin + (s.rout - s.rin) * i / nr);
  for (let j = 0; j <= na; j++) A.push(a0 + span * j / na);
  for (let k = 0; k <= nz; k++) Z.push(s.z0 + (s.z1 - s.z0) * k / nz);
  const key = (i, j, k) => (full && j === na ? 0 : j) * 1e6 + i * 1e3 + k, map = new Map(), pos = [], idx = [], fid = [];
  const V = (i, j, k) => { const q = key(i, j, k); let v = map.get(q); if (v == null) { v = pos.length / 3; map.set(q, v); const a = A[full && j === na ? 0 : j]; pos.push(R[i] * Math.cos(a), R[i] * Math.sin(a), Z[k]); } return v; };
  // quad p0 p1 p2 p3 counter-clockwise seen from outside
  const nrm = [], cn = [];
  const nOf = (v, f) => { const x = pos[3 * v], y = pos[3 * v + 1], r = Math.hypot(x, y) || 1, a = A[0];
    return f === 0 ? [0, 0, -1] : f === 1 ? [0, 0, 1] : f === 2 ? [x / r, y / r, 0] : f === 3 ? [-x / r, -y / r, 0] : f === 4 ? [Math.sin(a), -Math.cos(a), 0] : [-Math.sin(A[na]), Math.cos(A[na]), 0]; };
  const corner = (v, f) => { cn.push(nrm.length / 3); nrm.push(...nOf(v, f)); };
  const quad = (p, f) => { idx.push(p[0], p[1], p[2], p[0], p[2], p[3]); fid.push(f, f); for (const v of [p[0], p[1], p[2], p[0], p[2], p[3]]) corner(v, f); };
  for (let i = 0; i < nr; i++) for (let j = 0; j < na; j++) {
    quad([V(i, j, 0), V(i, j + 1, 0), V(i + 1, j + 1, 0), V(i + 1, j, 0)], 0);          // bottom: normal −w
    quad([V(i, j, nz), V(i + 1, j, nz), V(i + 1, j + 1, nz), V(i, j + 1, nz)], 1);     // top: +w
  }
  for (let j = 0; j < na; j++) for (let k = 0; k < nz; k++) {
    quad([V(nr, j, k), V(nr, j + 1, k), V(nr, j + 1, k + 1), V(nr, j, k + 1)], 2);     // outer: +r
    quad([V(0, j, k), V(0, j, k + 1), V(0, j + 1, k + 1), V(0, j + 1, k)], 3);         // inner: −r
  }
  if (!full) for (let i = 0; i < nr; i++) for (let k = 0; k < nz; k++) {
    quad([V(i, 0, k), V(i + 1, 0, k), V(i + 1, 0, k + 1), V(i, 0, k + 1)], 4);         // side at a0: normal −θ
    quad([V(i, na, k), V(i, na, k + 1), V(i + 1, na, k + 1), V(i + 1, na, k)], 5);     // side at a0+span: +θ
  }
  return { pos: Float64Array.from(pos), idx: Uint32Array.from(idx), fid: Int32Array.from(fid), nrm: Float64Array.from(nrm), cn: Int32Array.from(cn) };
}
