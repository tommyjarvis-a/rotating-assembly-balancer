// 0.2.0-alpha.9 rotor use-case check (Node, no browser): import a STEP, solve the crescent + rotor counterweights A/B
// (static + couple), export the smooth STEP with OpenCascade, read it back and recompute the leftover static and couple
// from the exported solids' OCC volume properties.
//   node tools/rotor-check.mjs [file.stp] [--out out.stp]
// Body names default to the made-up fixture test/fixtures/rotor-usecase.stp. Used by test/rotor-a9.test.mjs.
import { readFileSync, writeFileSync } from 'node:fs'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url'; import path from 'node:path';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), req = createRequire(import.meta.url);
const { importStep } = await import('../src/import-core.js');
const { solveRotor, polarExtent, momZ, momAdd, residual, pieceCadMesh } = await import('../src/rotor.js');
const { buildIndex, containTol } = await import('../src/contain.js');
const { staticOf, bodyMoments, sumMoments } = await import('../src/statics.js');
const { frame } = await import('../src/imbalance.js');
const { latin1, solidTable, subsetStep } = await import('../src/step-meta.js');
export const FIXTURE_ROLES = { rotor: ['Rotor core', 'Magnet 1', 'Magnet 2', 'Magnet 3', 'Magnet 4', 'Rivet 1', 'Rivet 2'], shaft: ['Driveshaft', 'Drive pin'], swing: ['Swinglink centre'], orbit: ['Orbiting scroll', 'Tip seal'], clrc: 'Crescent space', clra: 'Rotor CW space A', clrb: 'Rotor CW space B' };
export async function rotorCheck({ file = path.join(ROOT, 'test/fixtures/rotor-usecase.stp'), roles = FIXTURE_ROLES, rho = 7850, cad = true } = {}) {
  const bytes = new Uint8Array(readFileSync(file)), occt = await req(path.join(ROOT, 'vendor/occt-import-js/occt-import-js.js'))();
  const r = importStep(occt, bytes, { name: path.basename(file) }), B = Object.fromEntries(r.bodies.map(b => [b.name, b]));
  const axis = { p: [0, 0, 0], d: [0, 0, 1] }, fr = frame(axis.p, axis.d);
  const U = list => momZ(staticOf(sumMoments(list.map(n => bodyMoments(B[n]))), axis));
  const inp = { fr, mom: { rotor: U(roles.rotor), shaft: U(roles.shaft), cw: U([]), swing: U(roles.swing), orbit: U(roles.orbit) }, rho: { cres: rho, a: rho, b: rho }, clear: {}, extent: {}, excl: {}, tol: {} };
  const sb = B[roles.swing[0]].pos; let lo = [1e9, 1e9], hi = [-1e9, -1e9];
  for (let i = 0; i < sb.length; i += 3) { lo = [Math.min(lo[0], sb[i]), Math.min(lo[1], sb[i + 1])]; hi = [Math.max(hi[0], sb[i]), Math.max(hi[1], sb[i + 1])]; }
  inp.swingC = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2]; inp.swingR = 0;
  for (let i = 0; i < sb.length; i += 3) inp.swingR = Math.max(inp.swingR, Math.hypot(sb[i] - inp.swingC[0], sb[i + 1] - inp.swingC[1]));
  const idxOf = n => buildIndex(B[n].pos, B[n].idx), EX = [...roles.rotor, ...roles.shaft, ...roles.swing, ...roles.orbit].map(idxOf);
  for (const [k, n, c] of [['cres', roles.clrc, inp.swingC], ['a', roles.clra, [0, 0]], ['b', roles.clrb, [0, 0]]]) { inp.clear[k] = idxOf(n); inp.extent[k] = polarExtent(B[n].pos, fr, c); inp.excl[k] = EX; inp.tol[k] = containTol(inp.clear[k].diag, [B[n].mesh?.deflection || 0]); }
  const out = solveRotor(inp), res = { inp, out };
  if (!cad) return res;
  const { loadOcc } = await import('./occ-node.mjs'), Cad = req('../src/cad/cad-core.js'), oc = await loadOcc();
  const text = latin1(bytes), table = solidTable(text), si = r.bodies.indexOf(B[roles.swing[0]]);
  const ex = Cad.exportRotorStep(oc, { pieces: [['cres', 'Swinglink crescent'], ['a', 'Rotor counterweight A'], ['b', 'Rotor counterweight B']].map(([k, n]) => ({ key: k, name: n, mesh: pieceCadMesh(out.pieces[k].s, fr) })),
    swing: { name: 'Swinglink (finished)', steps: [subsetStep(text, table, [table.solids[si].id])] }, joinTo: 'cres' });
  // leftover from the exported solids (OCC volume, centroid and xz/yz products; densities g/mm³ = rho·1e-6)
  const occMom = p => { const k = rho * 1e-6; return { m: k * p.vol, U: [k * p.vol * p.cg[0], k * p.vol * p.cg[1]], Mz: [k * p.xz, k * p.yz], Z: k * p.vol * p.cg[2] }; };
  const before = residual(momAdd(inp.mom.rotor, inp.mom.shaft, inp.mom.cw, inp.mom.orbit, inp.mom.swing));
  const occLeft = residual(momAdd(inp.mom.rotor, inp.mom.shaft, inp.mom.cw, inp.mom.orbit, ...ex.readBack.map(s => occMom(s.props))));
  return { ...res, ex, before, occLeft };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const a = process.argv.slice(2), oi = a.indexOf('--out'), outFile = oi >= 0 ? a.splice(oi, 2)[1] : null;
  const t = Date.now(), { out, ex, before, occLeft } = await rotorCheck(a[0] ? { file: a[0] } : {});
  const f = v => v.toExponential(3);
  console.log(`solve + export ${Date.now() - t} ms · notes: ${out.notes.join(' | ') || 'none'}`);
  for (const k of ['cres', 'a', 'b']) { const p = out.pieces[k]; console.log(`${p.label}: ${p.mass.toFixed(3)} g · r ${p.s.rin.toFixed(2)}…${p.s.rout.toFixed(2)} mm · z ${p.s.z0}…${p.s.z1} mm · span ${(2 * p.s.phi * 180 / Math.PI).toFixed(1)}°`); }
  console.log(`counterweights A/B apart: ${out.targets.sep.toFixed(6)}°`);
  console.log(`before:            static ${before.mag.toFixed(3)} g·mm   couple ${before.cmag.toFixed(3)} g·mm²`);
  console.log(`after (solver):    static ${f(out.leftover.mag)} g·mm   couple ${f(out.leftover.cmag)} g·mm²`);
  console.log(`after (OCC STEP):  static ${f(occLeft.mag)} g·mm   couple ${f(occLeft.cmag)} g·mm²`);
  console.log(`STEP: ${JSON.stringify(ex.counts)} faces ${JSON.stringify(ex.faceTypes)} · read back ${ex.readBack.map(s => `${s.valid ? 'valid' : 'INVALID'} ${s.solids} solid ${s.faces} faces`).join(' / ')}${ex.notes.length ? ' · notes: ' + ex.notes.join(' | ') : ''}`);
  if (outFile) { writeFileSync(outFile, ex.bytes); console.log('wrote', outFile); }
}
