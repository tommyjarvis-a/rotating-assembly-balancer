// 0.2.0-alpha.9 rotor balance solve, off the main thread (Cancel = terminate).
// in : { fr, mom, swingC, swingR, rho: { cres, a, b }, clear: { cres|a|b: { pos, idx, defl } }, excl: [{ pos, idx }] }
// out: { type: 'progress', stage, frac } … { type: 'done', out } | { type: 'error', message }
import { buildIndex, containTol } from './contain.js';
import { solveRotor, polarExtent, pieceMesh, bodyHoles } from './rotor.js';
import { fromFrame } from './generator.js';
import { Shape, Path, ExtrudeGeometry } from '../vendor/three/three.lite.min.js';
self.onmessage = ({ data: m }) => {
  try {
    const post = (stage, frac) => self.postMessage({ type: 'progress', stage, frac });
    post('indexing the clearance and part meshes', 0.05);
    const bbox = P => { const lo = [1 / 0, 1 / 0, 1 / 0], hi = [-1 / 0, -1 / 0, -1 / 0]; for (let i = 0; i < P.length; i++) { const k = i % 3; if (P[i] < lo[k]) lo[k] = P[i]; if (P[i] > hi[k]) hi[k] = P[i]; } return { lo, hi }; };
    const overlap = (a, b) => [0, 1, 2].every(k => a.lo[k] <= b.hi[k] && b.lo[k] <= a.hi[k]);
    const exclB = m.excl.map(e => ({ e, bb: bbox(e.pos) })), idxCache = new Map();
    const inp = { fr: m.fr, mom: m.mom, swingC: m.swingC, swingR: m.swingR, rho: m.rho, clear: {}, extent: {}, excl: {}, tol: {}, holes: {} };
    for (const k of ['cres', 'a', 'b']) {
      const c = m.clear[k]; if (!c) continue;
      const I = buildIndex(c.pos, c.idx), bb = { lo: I.lo, hi: I.hi };
      inp.clear[k] = I; inp.extent[k] = polarExtent(c.pos, m.fr, k === 'cres' ? m.swingC : [0, 0]); inp.tol[k] = containTol(I.diag, [c.defl || 0]);
      inp.holes[k] = bodyHoles(c.pos, c.idx, c.faces || [], m.fr, k === 'cres' ? m.swingC : [0, 0]); // bore (no-go inner area) + through holes
      inp.excl[k] = exclB.filter(x => overlap(x.bb, bb)).map((x, j) => { let J = idxCache.get(x.e); if (!J) idxCache.set(x.e, J = buildIndex(x.e.pos, x.e.idx)); return J; });
    }
    const out = solveRotor(inp, { progress: (s, f) => post(s, 0.1 + 0.85 * f) });
    // display meshes (world) for the pieces; the voxel preview points come from the solve
    for (const p of Object.values(out.pieces)) if (p) { p.view = p.s.holes?.length ? holedView(p.s, m.fr) : (pm => ({ pos: Float32Array.from(pm.pos), idx: Uint32Array.from(pm.idx) }))(pieceMesh(p.s, m.fr, { perTurn: 192, nr: 2, nz: 2 })); p.voxels.pts = Float32Array.from(p.voxels.pts); }
    self.postMessage({ type: 'done', out });
  } catch (e) { self.postMessage({ type: 'error', message: String(e && e.message || e) }); }
};
// Display mesh of a piece that carries holes: its outline (annular sector about its centre) with the holes cut,
// extruded over its thickness (three.js ExtrudeGeometry, frame coordinates → world).
function holedView(s, fr) {
  const cx = s.cx || 0, cy = s.cy || 0, full = s.phi >= Math.PI - 1e-9, sh = new Shape();
  if (full) { sh.absarc(cx, cy, s.rout, 0, 2 * Math.PI, false); const inner = new Path(); inner.absarc(cx, cy, s.rin, 0, 2 * Math.PI, true); sh.holes.push(inner); }
  else { const a0 = s.th - s.phi, a1 = s.th + s.phi; sh.moveTo(cx + s.rin * Math.cos(a0), cy + s.rin * Math.sin(a0)); sh.absarc(cx, cy, s.rout, a0, a1, false); sh.absarc(cx, cy, s.rin, a1, a0, true); sh.closePath(); }
  for (const h of s.holes) { const p = new Path(); p.absarc(h.c[0], h.c[1], h.r, 0, 2 * Math.PI, true); sh.holes.push(p); }
  const g = new ExtrudeGeometry(sh, { depth: s.z1 - s.z0, bevelEnabled: false, curveSegments: 96 }), a = g.attributes.position.array, P = new Float64Array(a.length);
  for (let i = 0; i < a.length; i += 3) { P[i] = a[i]; P[i + 1] = a[i + 1]; P[i + 2] = a[i + 2] + s.z0; }
  const n = a.length / 3, idx = g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: n }, (_, i) => i); g.dispose();
  return { pos: Float32Array.from(fromFrame(P, fr)), idx };
}

