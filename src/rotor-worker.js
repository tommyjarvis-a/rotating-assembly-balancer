// 0.2.0-alpha.9 rotor balance solve, off the main thread (Cancel = terminate).
// in : { fr, mom, swingC, swingR, rho: { cres, a, b }, clear: { cres|a|b: { pos, idx, defl } }, excl: [{ pos, idx }] }
// out: { type: 'progress', stage, frac } … { type: 'done', out } | { type: 'error', message }
import { buildIndex, containTol } from './contain.js';
import { solveRotor, polarExtent, pieceMesh } from './rotor.js';
self.onmessage = ({ data: m }) => {
  try {
    const post = (stage, frac) => self.postMessage({ type: 'progress', stage, frac });
    post('indexing the clearance and part meshes', 0.05);
    const bbox = P => { const lo = [1 / 0, 1 / 0, 1 / 0], hi = [-1 / 0, -1 / 0, -1 / 0]; for (let i = 0; i < P.length; i++) { const k = i % 3; if (P[i] < lo[k]) lo[k] = P[i]; if (P[i] > hi[k]) hi[k] = P[i]; } return { lo, hi }; };
    const overlap = (a, b) => [0, 1, 2].every(k => a.lo[k] <= b.hi[k] && b.lo[k] <= a.hi[k]);
    const exclB = m.excl.map(e => ({ e, bb: bbox(e.pos) })), idxCache = new Map();
    const inp = { fr: m.fr, mom: m.mom, swingC: m.swingC, swingR: m.swingR, rho: m.rho, clear: {}, extent: {}, excl: {}, tol: {} };
    for (const k of ['cres', 'a', 'b']) {
      const c = m.clear[k]; if (!c) continue;
      const I = buildIndex(c.pos, c.idx), bb = { lo: I.lo, hi: I.hi };
      inp.clear[k] = I; inp.extent[k] = polarExtent(c.pos, m.fr, k === 'cres' ? m.swingC : [0, 0]); inp.tol[k] = containTol(I.diag, [c.defl || 0]);
      inp.excl[k] = exclB.filter(x => overlap(x.bb, bb)).map((x, j) => { let J = idxCache.get(x.e); if (!J) idxCache.set(x.e, J = buildIndex(x.e.pos, x.e.idx)); return J; });
    }
    const out = solveRotor(inp, { progress: (s, f) => post(s, 0.1 + 0.85 * f) });
    // display meshes (world) for the pieces; the voxel preview points come from the solve
    for (const p of Object.values(out.pieces)) if (p) { const pm = pieceMesh(p.s, m.fr, { perTurn: 192, nr: 2, nz: 2 }); p.view = { pos: Float32Array.from(pm.pos), idx: Uint32Array.from(pm.idx) }; p.voxels.pts = Float32Array.from(p.voxels.pts); }
    self.postMessage({ type: 'done', out });
  } catch (e) { self.postMessage({ type: 'error', message: String(e && e.message || e) }); }
};
