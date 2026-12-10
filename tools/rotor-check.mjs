// 0.2.0-alpha.9 rotor use-case check (Node, no browser): import a STEP, solve the crescent + rotor counterweights A/B
// (static + couple), export the smooth STEP with OpenCascade, read it back and recompute the leftover static and couple
// from the exported solids' OCC volume properties.
//   node tools/rotor-check.mjs [file.stp] [--out out.stp]
// Body names default to the made-up fixture test/fixtures/rotor-usecase.stp. Used by test/rotor-a9.test.mjs.
import { readFileSync, writeFileSync } from 'node:fs'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url'; import path from 'node:path';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), req = createRequire(import.meta.url);
const { importStep } = await import('../src/import-core.js');
const { solveRotor, polarExtent, momZ, momAdd, residual, pieceCadMesh, pieceCadHoles, bodyHoles, holeRel, holeLigament } = await import('../src/rotor.js');
const { buildIndex, containTol } = await import('../src/contain.js');
const { staticOf, bodyMoments, sumMoments } = await import('../src/statics.js');
const { frame } = await import('../src/imbalance.js');
const { latin1, solidTable, subsetStep } = await import('../src/step-meta.js');
export const FIXTURE_ROLES = { rotor: ['Rotor core', 'Magnet 1', 'Magnet 2', 'Magnet 3', 'Magnet 4', 'Rivet 1', 'Rivet 2', 'Rivet 3', 'Rivet 4'], shaft: ['Driveshaft', 'Drive pin'], swing: ['Swinglink centre'], orbit: ['Orbiting scroll', 'Tip seal'], clrc: 'Crescent space', clra: 'Rotor CW space A', clrb: 'Rotor CW space B' };
export async function rotorCheck({ file = path.join(ROOT, 'test/fixtures/rotor-usecase.stp'), roles = FIXTURE_ROLES, rho = 7850, cad = true } = {}) {
  const bytes = new Uint8Array(readFileSync(file)), occt = await req(path.join(ROOT, 'vendor/occt-import-js/occt-import-js.js'))();
  const r = importStep(occt, bytes, { name: path.basename(file) }), B = Object.fromEntries(r.bodies.map(b => [b.name, b]));
  const axis = { p: [0, 0, 0], d: [0, 0, 1] }, fr = frame(axis.p, axis.d);
  const U = list => momZ(staticOf(sumMoments(list.map(n => bodyMoments(B[n]))), axis));
  const inp = { fr, mom: { rotor: U(roles.rotor), shaft: U(roles.shaft), cw: U([]), swing: U(roles.swing), orbit: U(roles.orbit) }, rho: { cres: rho, a: rho, b: rho }, clear: {}, extent: {}, excl: {}, tol: {}, holes: {} };
  const sb = B[roles.swing[0]].pos; let lo = [1e9, 1e9], hi = [-1e9, -1e9];
  for (let i = 0; i < sb.length; i += 3) { lo = [Math.min(lo[0], sb[i]), Math.min(lo[1], sb[i + 1])]; hi = [Math.max(hi[0], sb[i]), Math.max(hi[1], sb[i + 1])]; }
  inp.swingC = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2]; inp.swingR = 0;
  for (let i = 0; i < sb.length; i += 3) inp.swingR = Math.max(inp.swingR, Math.hypot(sb[i] - inp.swingC[0], sb[i + 1] - inp.swingC[1]));
  const idxOf = n => buildIndex(B[n].pos, B[n].idx), EX = [...roles.rotor, ...roles.shaft, ...roles.swing, ...roles.orbit].map(idxOf);
  for (const [k, n, c] of [['cres', roles.clrc, inp.swingC], ['a', roles.clra, [0, 0]], ['b', roles.clrb, [0, 0]]]) { inp.clear[k] = idxOf(n); inp.extent[k] = polarExtent(B[n].pos, fr, c); inp.excl[k] = EX; inp.tol[k] = containTol(inp.clear[k].diag, [B[n].mesh?.deflection || 0]); inp.holes[k] = bodyHoles(B[n].pos, B[n].idx, B[n].faces, fr, c); }
  const out = solveRotor(inp), res = { inp, out };
  if (!cad) return res;
  const { loadOcc } = await import('./occ-node.mjs'), Cad = req('../src/cad/cad-core.js'), oc = await loadOcc();
  const text = latin1(bytes), table = solidTable(text), si = r.bodies.indexOf(B[roles.swing[0]]);
  const ex = Cad.exportRotorStep(oc, { pieces: [['cres', 'Swinglink counterweight'], ['a', 'Rotor counterweight A'], ['b', 'Rotor counterweight B']].map(([k, n]) => ({ key: k, name: n, mesh: pieceCadMesh(out.pieces[k].s, fr), holes: pieceCadHoles(out.pieces[k].s, fr) })),
    swing: { name: 'Swinglink (finished)', steps: [subsetStep(text, table, [table.solids[si].id])] }, joinTo: 'cres' });
  // leftover from the exported solids (OCC volume, centroid and xz/yz products; densities g/mm³ = rho·1e-6)
  const occMom = p => { const k = rho * 1e-6; return { m: k * p.vol, U: [k * p.vol * p.cg[0], k * p.vol * p.cg[1]], Mz: [k * p.xz, k * p.yz], Z: k * p.vol * p.cg[2] }; };
  const before = residual(momAdd(inp.mom.rotor, inp.mom.shaft, inp.mom.cw, inp.mom.orbit, inp.mom.swing));
  const occLeft = residual(momAdd(inp.mom.rotor, inp.mom.shaft, inp.mom.cw, inp.mom.orbit, ...ex.readBack.map(s => occMom(s.props))));
  // hole evidence: what the app detected in each clearance body (bore = no-go inner area, through holes), which holes
  // each piece carries (with the smallest ligament to its edge), and the hole cylinders found in the exported B-rep
  // (reversed = concave cylindrical faces parallel to the axis) with the exported vs analytic volume
  const back = Cad.readStep(oc, latin1(ex.bytes), 'rb'), sol = Cad.solidsOf(oc, back), evid = {};
  for (const [k, si2] of [['cres', 0], ['a', 1], ['b', 2]]) {
    const p = out.pieces[k], H = out.holes[k] || { holes: [], bore: null, partial: 0 }, occH = holesOf(oc, sol[si2]).filter(h => h.reversed);
    evid[k] = { bore: H.bore, holes: H.holes, partial: H.partial, carried: (p.s.holes || []).map(h => ({ ...h, ligament: holeLigament(p.s, h), inStep: occH.some(o => Math.hypot(o.c[0] - h.c[0], o.c[1] - h.c[1]) < 1e-3 && Math.abs(o.r - h.r) < 1e-3) })),
      notCarried: H.holes.filter(h => !(p.s.holes || []).includes(h)).map(h => ({ ...h, rel: holeRel(p.s, h) })), stepVol: Cad.volumeProps(oc, sol[si2]).vol, pieceVol: p.vol, solidVol: p.solidVol, holeVol: p.holeVol };
  }
  // no-go evidence: volume of each exported body outside its clearance body with the detected through holes filled in
  // (the crescent's body also may sit on the swinglink centre); 0 = it stays in the go zone
  const PR = () => new oc.Message_ProgressRange_1(), opsh = (C, a, b) => { const o = new C(a, b, PR()); o.Build(PR()); return o.Shape(); };
  const swingShape = Cad.readStep(oc, subsetStep(text, table, [table.solids[si].id]), 'sw0');
  for (const [k, n, si2] of [['cres', roles.clrc, 0], ['a', roles.clra, 1], ['b', roles.clrb, 2]]) {
    let go = Cad.readStep(oc, subsetStep(text, table, [table.solids[r.bodies.indexOf(B[n])].id]), 'go' + k);
    for (const h of evid[k].holes) go = opsh(oc.BRepAlgoAPI_Fuse_3, go, new oc.BRepPrimAPI_MakeCylinder_3(new oc.gp_Ax2_3(new oc.gp_Pnt_3(h.c[0], h.c[1], h.z0), new oc.gp_Dir_4(0, 0, 1)), h.r, h.z1 - h.z0).Shape());
    if (k === 'cres') { evid[k].controlNoSwing = Cad.volumeProps(oc, opsh(oc.BRepAlgoAPI_Cut_3, sol[si2], go)).vol; go = opsh(oc.BRepAlgoAPI_Fuse_3, go, swingShape); } // control: without the centre, its volume shows up
    else evid[k].controlShrunk = Cad.volumeProps(oc, opsh(oc.BRepAlgoAPI_Cut_3, sol[si2], opsh(oc.BRepAlgoAPI_Cut_3, go, new oc.BRepPrimAPI_MakeCylinder_3(new oc.gp_Ax2_3(new oc.gp_Pnt_3(0, 0, -100), new oc.gp_Dir_4(0, 0, 1)), 20, 300).Shape()))).vol; // control: go zone minus r < 20 → the piece's inner part shows up
    evid[k].outsideGo = Cad.volumeProps(oc, opsh(oc.BRepAlgoAPI_Cut_3, sol[si2], go)).vol;
  }
  if (evid.cres) evid.cres.swingVol = Cad.volumeProps(oc, Cad.readStep(oc, subsetStep(text, table, [table.solids[si].id]), 'sw')).vol;
  return { ...res, ex, before, occLeft, evid };
}
// Cylindrical faces of a shape parallel to the spin axis (world Z here): centre (x, y), radius, reversed (concave).
export function holesOf(oc, shape) {
  const out = [], ex = new oc.TopExp_Explorer_2(shape, oc.TopAbs_ShapeEnum.TopAbs_FACE, oc.TopAbs_ShapeEnum.TopAbs_SHAPE);
  for (; ex.More(); ex.Next()) {
    const f = oc.TopoDS.Face_1(ex.Current()), a = new oc.BRepAdaptor_Surface_2(f, true);
    if (a.GetType() === oc.GeomAbs_SurfaceType.GeomAbs_Cylinder) { const cy = a.Cylinder(), l = cy.Location(), d = cy.Axis().Direction();
      if (Math.abs(Math.abs(d.Z()) - 1) < 1e-9) { const h = { c: [+l.X().toFixed(6), +l.Y().toFixed(6)], r: +cy.Radius().toFixed(6), reversed: f.Orientation_1() === oc.TopAbs_Orientation.TopAbs_REVERSED }; if (!out.some(o => Math.hypot(o.c[0] - h.c[0], o.c[1] - h.c[1]) < 1e-6 && Math.abs(o.r - h.r) < 1e-6 && o.reversed === h.reversed)) out.push(h); } }
    a.delete();
  }
  ex.delete(); return out;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const a = process.argv.slice(2), oi = a.indexOf('--out'), outFile = oi >= 0 ? a.splice(oi, 2)[1] : null;
  const t = Date.now(), { out, ex, before, occLeft, evid } = await rotorCheck(a[0] ? { file: a[0] } : {});
  const f = v => v.toExponential(3);
  console.log(`solve + export ${Date.now() - t} ms · notes: ${out.notes.join(' | ') || 'none'}`);
  for (const k of ['cres', 'a', 'b']) { const p = out.pieces[k]; console.log(`${p.label}: ${p.mass.toFixed(3)} g · r ${p.s.rin.toFixed(2)}…${p.s.rout.toFixed(2)} mm · z ${p.s.z0}…${p.s.z1} mm · span ${(2 * p.s.phi * 180 / Math.PI).toFixed(1)}°`); }
  console.log(`counterweights A/B apart: ${out.targets.sep.toFixed(6)}°`);
  console.log(`before:            static ${before.mag.toFixed(3)} g·mm   couple ${before.cmag.toFixed(3)} g·mm²`);
  console.log(`after (solver):    static ${f(out.leftover.mag)} g·mm   couple ${f(out.leftover.cmag)} g·mm²`);
  console.log(`after (OCC STEP):  static ${f(occLeft.mag)} g·mm   couple ${f(occLeft.cmag)} g·mm²`);
  console.log(`STEP: ${JSON.stringify(ex.counts)} faces ${JSON.stringify(ex.faceTypes)} · read back ${ex.readBack.map(s => `${s.valid ? 'valid' : 'INVALID'} ${s.solids} solid ${s.faces} faces`).join(' / ')}${ex.notes.length ? ' · notes: ' + ex.notes.join(' | ') : ''}`);
  const deg = v => (v * 180 / Math.PI).toFixed(3), f3 = v => v.toFixed(3);
  for (const k of ['cres', 'a', 'b']) { const p = out.pieces[k], s = p.s, e = evid[k];
    console.log(`${p.label}: OD ${f3(2 * s.rout)} ID ${f3(2 * s.rin)} t ${f3(s.z1 - s.z0)} mm · z ${f3(s.z0)}…${f3(s.z1)} · start ${deg(s.th - s.phi)}° end ${deg(s.th + s.phi)}° centre ${deg(s.th)}° (about ${k === 'cres' ? 'the swinglink axis' : 'the pump axis'}) · ${p.mass.toFixed(4)} g`);
    console.log(`   clearance: bore ${e.bore ? `Ø${f3(2 * e.bore.r)} at (${e.bore.c.map(f3).join(', ')})` : 'none'} · ${e.holes.length} through hole(s) · ${e.partial} open concave face group(s) left as no-go`);
    for (const h of e.carried) console.log(`   carries hole Ø${f3(2 * h.r)} at (${h.c.map(f3).join(', ')}) z ${f3(h.z0)}…${f3(h.z1)} · ligament ${f3(h.ligament)} mm · in exported B-rep: ${h.inStep}`);
    for (const h of e.notCarried) console.log(`   hole Ø${f3(2 * h.r)} at (${h.c.map(f3).join(', ')}) not covered (${h.rel})`);
    console.log(`   volume: sector ${f3(e.solidVol)} − holes ${f3(e.holeVol)} = ${f3(e.pieceVol)} mm³ · exported ${k === 'cres' ? `${f3(e.stepVol)} − swinglink centre ${f3(e.swingVol)} = ${f3(e.stepVol - e.swingVol)}` : f3(e.stepVol)} mm³ · outside the go zone (OCC cut): ${e.outsideGo.toExponential(2)} mm³ (control ${f3(e.controlNoSwing ?? e.controlShrunk)} mm³)`); }
  if (outFile) { writeFileSync(outFile, ex.bytes); console.log('wrote', outFile); }
}
