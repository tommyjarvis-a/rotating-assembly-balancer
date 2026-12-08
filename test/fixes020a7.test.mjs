// 0.2.0-alpha.7 fixes from Gate 1272eb0: L21 STEP-significant characters in exported names, L22 keep minimising |R|
// when |R| + U ≤ tol is not reached, L23 conservative fine-mesh ±, (L24 queued-Generate Cancel: tools/ui-smoke-020a7.cjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { generate } from '../src/generator.js';
import { ccInput } from './cc-cases.mjs';
import { toFacetedStep, safeName, stepSafe } from '../src/mesh-export.js';
import { toStep } from '../src/step-export.js';
import { makeTool } from '../src/tools.js';
import { importStep } from '../src/import-core.js';
import { remeshBody, HUB_FINE } from '../src/hub-mesh.js';
import { momentUncParts, MESH_UNC, verdictU } from '../src/statics.js';
import { bodyBBox, cadFloor } from '../src/bodies.js';
import { derive } from '../src/mass.js';
import { unlatin1 } from '../src/step-meta.js';
const occtP = createRequire(import.meta.url)('../vendor/occt-import-js/occt-import-js.js')();
const Rm = r => Math.hypot(...r.residual);
const cube = (name, x0 = 0) => { const pos = [], idx = [], F = [[[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]];
  for (const f of F) { const o = pos.length / 3; for (const p of f) pos.push(p[0] * 10 + x0, p[1] * 10, p[2] * 10); idx.push(o, o + 1, o + 2, o, o + 2, o + 3); }
  return { name, pos: Float64Array.from(pos), idx: Uint32Array.from(idx), rho: 7850 }; };
// names that made plain OCCT (and occt-import-js) drop the body before alpha.7: a doubled quote followed by ) , or ;
const BAD = ["x');#1=FOO('", "');", "',", "')", "hub'A';"];

test('L21: apostrophe and semicolon in exported names become "_" (safeName, stepSafe)', () => {
  assert.equal(safeName("x');#1=FOO('"), 'x_)_#1=FOO('); assert.equal(safeName("O'Brien; hub"), 'O_Brien__hub');
  assert.equal(safeName("';';"), 'body', 'nothing left → default'); assert.equal(stepSafe("Bob's weight; 2"), 'Bob_s weight_ 2', 'tool names keep spaces');
  for (const n of BAD) assert.ok(!/[';]/.test(safeName(n)) && !/[';]/.test(stepSafe(n)), n);
});

test('L21: faceted STEP — every body survives a name with STEP-significant characters (read back by OCCT)', async () => {
  const occt = await occtP;
  for (const n of BAD) {
    const r = toFacetedStep([cube(n), cube('second', 20)], { name: n });
    const back = importStep(occt, unlatin1(r.text), {}); assert.equal(back.bodies.length, 2, n);
    assert.deepEqual(back.bodies.map(b => b.name).sort(), [safeName(n), 'second'].sort(), n);
  }
});

test('L21: counterweight STEP — a tool named with ); keeps its solid (read back by OCCT)', async () => {
  const occt = await occtP, t = [makeTool('cylinder', { name: "cw');#9=X('", x: 30 }), makeTool('sector', { name: "a';b" })];
  const txt = toStep(t); assert.ok(!txt.includes("cw');") && txt.includes("'cw_)_#9=X(_'"));
  const back = importStep(occt, unlatin1(txt), {}); assert.equal(back.bodies.length, 2);
});

test('L22: tol just above U — the generator keeps minimising |R| instead of stopping at a poor candidate', async () => {
  const { T, checkTol, ...base } = await ccInput('default'), tol = base.tol;
  const near = generate({ ...base, unc: 0.98 * tol }), min = generate({ ...base, unc: 2 * tol });
  assert.equal(near.goal, 'pass'); assert.equal(near.minimised, true); assert.ok(Math.abs(near.stopTol - 0.02 * tol) < 1e-12);
  assert.ok(near.notes.some(s => /kept minimising/.test(s)), 'note says so');
  assert.equal(near.contained, true);
  // alpha.6 ended at |R| ≈ 2 × tol here; now within a tenth of tol and no worse than the 'minimal' goal
  assert.ok(Rm(near) < 0.1 * tol, `|R| ${Rm(near)} vs tol ${tol}`); assert.ok(Rm(near) <= Rm(min) + 1e-9, `${Rm(near)} vs minimal ${Rm(min)}`);
  const easy = generate({ ...base, unc: 0 }); assert.equal(easy.minimised, false, 'reachable stop tol: no extra iterations'); assert.ok(Rm(easy) <= tol);
});

test('L23: tessellation ± — ⊥ term is max(3 × ⊥ shift, ¼ × 3-D shift); without vectors or axis unchanged', () => {
  assert.deepEqual(MESH_UNC, { perpK: 3, isoK: 0.25 });
  const u = { dV: 1e-4, dc: Math.hypot(1e-5, 1e-3), dcv: [[0, 1e-5, 1e-3], [0, -5e-6, -4e-4]] };
  // a near-axisymmetric body: refinement moves the CG along the axis; ⊥ shift 1e-5 mm, axial 1e-3 mm
  const p = momentUncParts(200, 40, u, [0, 0, 1]); assert.ok(Math.abs(p.mesh - (200 * 0.25 * u.dc + 40 * 1e-4)) < 1e-12, JSON.stringify(p));
  const q = momentUncParts(200, 40, { dV: 0, dc: 0.01, dcv: [[0.01, 0, 0]] }, [0, 0, 1]); assert.ok(Math.abs(q.mesh - 200 * 0.03) < 1e-12, '⊥ shift ×3');
  assert.ok(Math.abs(momentUncParts(200, 40, u).mesh - (200 * u.dc + 40 * 1e-4)) < 1e-12, 'no axis: 3-D distance as before');
  assert.ok(Math.abs(momentUncParts(200, 40, { dV: 1e-4, dc: 2e-3 }, [0, 0, 1]).mesh - (200 * 2e-3 + 40 * 1e-4)) < 1e-12, 'no vectors: as before');
});

test('L23: fine re-mesh ± bounds the measured moment error against the exact solid (scroll-hub, several mesh settings)', async () => {
  const occt = await occtP, buf = new Uint8Array(readFileSync(new URL('./fixtures/scroll-hub.stp', import.meta.url)));
  const r = importStep(occt, buf, { mode: 'accurate' }), h = r.bodies[0], V0 = Math.PI * 900 * 20, mx = V0 * 7850e-6 * 1.5;
  const chk = (vol, unc, lab) => { const d = derive(vol), m = d.m * 7850e-6, U = Math.hypot(d.c[0], d.c[1]) * m, err = Math.hypot(d.c[0] * m - mx, d.c[1] * m);
    const b = momentUncParts(m, U, unc, [0, 0, 1]).mesh; assert.ok(b >= err, `${lab}: ± ${b} < measured ${err}`); };
  chk(h.vol, h.unc.mesh || h.unc, 'import');
  for (const [ratio, angular] of [[2e-3, 0.5], [1e-3, 0.5], [2e-3, 0.2], [5e-4, 0.2], [HUB_FINE.ratio, HUB_FINE.angular]]) {
    const f = remeshBody(occt, buf, 0, { expect: { bbox: bodyBBox(h), count: r.bodies.length }, L: { ...HUB_FINE, ratio, angular } }); chk(f.vol, f.unc, `${ratio}/${angular}`);
  }
});

test('L26: the CAD floor "sets" U only when it accounts for the whole total (Fast mode: the coarse mesh ± still adds); total and verdict unchanged', () => {
  // NX-file numbers: hub 239 g, |U| 39.76 g·mm, file tolerance 0.1 mm → floor 0.02 mm CG / 0.001 volume
  const m = 239, Um = 39.756, fast = cadFloor({ dV: 0.0075, dc: 0.0049, dcv: [[0, 0, 0.0049], [0, 0, 0.0049]] }, 0.1), fine = cadFloor({ dV: 1.8e-4, dc: 7e-4, dcv: [[0, 0, 7e-4]] }, 0.1);
  const pf = momentUncParts(m, Um, fast, [0, 0, 1]), pn = momentUncParts(m, Um, fine, [0, 0, 1]);
  assert.ok(Math.abs(pf.total - (m * 0.02 + Um * 0.0075)) < 1e-9 && Math.abs(pf.floor - (m * 0.02 + Um * 0.001)) < 1e-9, JSON.stringify(pf)); // the floor values and total are as before
  assert.equal(pf.floorSets, false, 'Fast: the mesh volume ± is above the floor — a finer mesh lowers U');
  assert.ok(pf.total > pf.floor * 1.05, 'U 5.08 vs floor 4.82');
  assert.equal(pn.floorSets, true, 'Fine: the floor is the whole U — a finer mesh cannot lower it'); assert.ok(Math.abs(pn.total - pn.floor) < 1e-9);
  // the verdict only reads total: tolerance 5 is CAN'T RESOLVE in Fast (U 5.08), PASS with the fine ± (U 4.82) and a small leftover
  assert.equal(verdictU(0.1, pf.total, 5), 'unresolved'); assert.equal(verdictU(0.1, pn.total, 5), 'pass');
  assert.equal(verdictU(0.1, pf.total, 5.05), 'unresolved');
});
