// 0.2.0-alpha.9: rotor use case — two-plane static + couple counterweights, solver on the made-up fixture, smooth STEP
// export (OpenCascade, Node), rotor settings + group schema.
import test from 'node:test'; import assert from 'node:assert/strict';
import { pairTargets, momAdd, residual, pieceMom, crescentTarget, holeRel, pieceProps, pairSectors } from '../src/rotor.js';
import { KGM3 } from '../src/mass.js';
import { restoreRotor, exportRotor, ROT_DEFAULT } from '../src/rotor-ui.js';
import { validGroup, cleanBody } from '../src/session-schema.js';
const hyp = (a, b) => Math.hypot(a, b);

test('pairTargets: A + B cancel the static S and the moment M; 180° apart for a planar load outside both planes; masses differ', () => {
  const S = [100, 0], M = [100 * 90, 0], zA = 40, zB = 0; // load acts at z = 90, beyond plane A
  const t = pairTargets(S, M, zA, zB);
  assert.ok(hyp(t.A.U[0] + t.B.U[0] + S[0], t.A.U[1] + t.B.U[1] + S[1]) < 1e-9);
  assert.ok(hyp(zA * t.A.U[0] + zB * t.B.U[0] + M[0], zA * t.A.U[1] + zB * t.B.U[1] + M[1]) < 1e-6);
  assert.ok(Math.abs(t.sep - 180) < 1e-9); assert.ok(Math.abs(t.A.mr - t.B.mr) > 1);
  // a load between the two planes puts both on the same side (0°)
  assert.ok(Math.abs(pairTargets([100, 0], [100 * 20, 0], 40, 0).sep) < 1e-9);
  // a non-planar load: still exact, not 180°
  const n = pairTargets([100, 0], [0, 4000], 40, 0); assert.ok(n.sep > 1 && n.sep < 179);
  assert.ok(hyp(n.A.U[0] + n.B.U[0] + 100, n.A.U[1] + n.B.U[1]) < 1e-9);
  assert.deepEqual(crescentTarget([3, 4], [1, 1]), [-4, -5]);
});

test('residual: static U and couple C about the mass centre; a piece moment uses its mid-plane', () => {
  const a = { m: 10, U: [50, 0], Mz: [50 * 10, 0], Z: 100 }, b = { m: 10, U: [-50, 0], Mz: [-50 * 30, 0], Z: 300 };
  const r = residual(momAdd(a, b)); assert.ok(r.mag < 1e-12); assert.ok(Math.abs(r.cmag - 1000) < 1e-9);
  const p = pieceMom({ mass: 2, U: [4, 0], s: { z0: 10, z1: 20 } }); assert.deepEqual(p, { m: 2, U: [4, 0], Mz: [60, 0], Z: 30 });
});

test('holes: a through hole is carried (in), clear (out) or rejected (cross, or < 1 mm ligament); carried holes come out of mass and moment', () => {
  const s = { rin: 7, rout: 28, z0: 0, z1: 8, th: Math.PI, phi: 0.3, cx: 0, cy: 0 };
  assert.equal(holeRel(s, { c: [-13, 0], r: 1.6, z0: -1, z1: 9 }), 'in');
  assert.equal(holeRel(s, { c: [13, 0], r: 1.6, z0: -1, z1: 9 }), 'out');
  assert.equal(holeRel(s, { c: [-13 * Math.cos(0.3), 13 * Math.sin(0.3)], r: 1.6, z0: -1, z1: 9 }), 'cross'); // on the edge
  assert.equal(holeRel({ ...s, phi: 0.15 }, { c: [-13, 0], r: 1.6, z0: -1, z1: 9 }), 'cross'); // 0.35 mm ligament < 1 mm
  assert.equal(holeRel(s, { c: [-13, 0], r: 1.6, z0: 2, z1: 9 }), 'cross'); // blind: does not run through the piece
  assert.equal(holeRel(s, { c: [-13, 0], r: 1.6, z0: 20, z1: 30 }), 'out');
  const h = { c: [-13, 0], r: 1.6, z0: -1, z1: 9 }, p0 = pieceProps(s, 7850), p1 = pieceProps({ ...s, holes: [h] }, 7850), mh = 7850 * KGM3 * Math.PI * 1.6 ** 2 * 8;
  assert.ok(Math.abs(p0.mass - p1.mass - mh) < 1e-12 && Math.abs((p1.U[0] - p0.U[0]) - mh * 13) < 1e-9 && Math.abs(p0.vol - p1.vol - Math.PI * 1.6 ** 2 * 8) < 1e-9);
});

test('pairSectors: discs of different size still give one OD, ID and thickness; exact targets with a carried hole', () => {
  const R = Array.from({ length: 12 }, (_, i) => 7 + i * 2), dz = 1, G = (z0, n, rmax) => { const Z = Array.from({ length: n }, (_, k) => z0 + k * dz), na = 72, nr = R.length, nz = n, ok = new Uint8Array(nr * na * nz);
    for (let j = 0; j < na; j++) for (let i = 0; i < nr; i++) for (let k = 0; k < nz; k++) ok[(j * nr + i) * nz + k] = R[i] <= rmax ? 1 : 0;
    const blocked = (j, i0, i1, k0, k1) => { j = ((j % na) + na) % na; let b = 0; for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) b += 1 - ok[(j * nr + i) * nz + k]; return b; };
    return { R, Z, A: Array.from({ length: na }, (_, j) => 2 * Math.PI * j / na), nr, na, nz, ok, blocked, c: [0, 0], allowed: 1 }; };
  const GA = G(40, 9, 21), GB = G(-14, 13, 29), S = [100, 0], M = [100 * 90, 0], hole = { c: [-13, 0], r: 1.6, z0: 30, z1: 60 };
  const r = pairSectors(GA, GB, { a: 7850, b: 7850 }, S, M, { holesA: [hole] });
  assert.ok(r); assert.equal(r.A.rin, r.B.rin); assert.equal(r.A.rout, r.B.rout); assert.ok(Math.abs((r.A.z1 - r.A.z0) - (r.B.z1 - r.B.z0)) < 1e-12);
  assert.ok(r.A.rout <= 21); assert.equal(r.A.holes.length, 1);
  const pA = pieceProps(r.A, 7850), pB = pieceProps(r.B, 7850), zA = (r.A.z0 + r.A.z1) / 2, zB = (r.B.z0 + r.B.z1) / 2;
  assert.ok(Math.hypot(pA.U[0] + pB.U[0] + S[0], pA.U[1] + pB.U[1] + S[1]) < 1e-6);
  assert.ok(Math.hypot(zA * pA.U[0] + zB * pB.U[0] + M[0], zA * pA.U[1] + zB * pB.U[1] + M[1]) < 1e-4);
});

test('rotor settings: schema-checked restore, defaults (crescent follows the swinglink, counterweights follow the rotor)', () => {
  const d = ROT_DEFAULT(); assert.deepEqual(Object.values(d.mats).map(m => m.mode), ['follow', 'follow', 'follow']);
  const ok = restoreRotor({ orbitPos: 'pin', voxels: true, extras: [{ name: 'Bearing', mass: 12.5, with: 'orbit' }], mats: { cres: { mode: 'custom', rho: 17600 }, a: { mode: 'wha180' }, b: { mode: 'follow', rho: null } } });
  assert.equal(ok.rot.orbitPos, 'pin'); assert.equal(ok.rot.extras.length, 1); assert.equal(ok.rot.mats.cres.rho, 17600); assert.equal(ok.rot.mats.a.mode, 'wha180'); assert.equal(ok.bad, 0);
  assert.deepEqual(exportRotor(ok.rot).extras, [{ name: 'Bearing', mass: 12.5, with: 'orbit' }]);
  const bad = restoreRotor({ orbitPos: 'x', extras: [{ name: '<img src=x>', mass: 1, with: 'orbit' }, { name: 'A', mass: -1, with: 'orbit' }, { name: 'B', mass: 1, with: 'elsewhere' }], mats: { cres: { mode: 'custom', rho: -5 } } });
  assert.equal(bad.rot.orbitPos, 'model'); assert.equal(bad.rot.extras.length, 0); assert.equal(bad.rot.mats.cres.mode, 'follow'); assert.equal(bad.bad, 5);
  assert.deepEqual(restoreRotor(undefined).rot, ROT_DEFAULT());
});

test('parts-list group names: schema-checked in a saved body', () => {
  assert.ok(validGroup('Rotor parts') && validGroup('Magnets (4) #1') && validGroup('Läufer'));
  for (const g of ['', ' x', '<b>', 'a'.repeat(41), 5, null, 'x"y']) assert.ok(!validGroup(g), String(g));
  assert.deepEqual(cleanBody({ group: 'Rotor parts' }).o, { group: 'Rotor parts' });
  assert.equal(cleanBody({ group: '<img src=x onerror=alert(1)>' }).bad, 1);
});

test('fixture: crescent + CW A/B leave no static and no couple; A/B 180° apart with different masses; smooth STEP solids', { timeout: 600000 }, async () => {
  const { rotorCheck } = await import('../tools/rotor-check.mjs');
  const { out, ex, before, occLeft, evid } = await rotorCheck();
  assert.deepEqual(out.notes, []);
  for (const k of ['cres', 'a', 'b']) { assert.ok(out.pieces[k] && out.pieces[k].mass > 0, k); assert.ok(!out.pieces[k].short, k); }
  assert.ok(before.mag > 100 && before.cmag > 1000);
  assert.ok(out.leftover.mag < 1e-9 && out.leftover.cmag < 1e-6, JSON.stringify(out.leftover));
  assert.ok(Math.abs(out.targets.sep - 180) < 1e-6); assert.ok(Math.abs(out.pieces.a.mass - out.pieces.b.mass) > 0.1);
  // exported STEP: 3 smooth manifold solids (finished swinglink = centre fused with the crescent, CW A, CW B), no facets
  assert.deepEqual(ex.counts, { ...ex.counts, manifoldSolid: 3, faceted: 0 }); assert.equal(ex.faceTypes.cylinder, 10); // 7 + one hole in each piece assert.equal(ex.faceTypes.bspline, 0); assert.ok(ex.faceTypes.cylinder > 0);
  assert.deepEqual(ex.notes, []); assert.equal(ex.readBack.length, 3); assert.ok(ex.readBack.every(s => s.valid && s.solids === 1));
  // matched pair: same ID (the disc bore, Ø14), OD and thickness; the rivet hole each covers is carried
  const A = out.pieces.a.s, B = out.pieces.b.s; assert.equal(A.rin, B.rin); assert.equal(A.rout, B.rout); assert.ok(Math.abs((A.z1 - A.z0) - (B.z1 - B.z0)) < 1e-9);
  assert.ok(Math.abs(2 * A.rin - 14) < 1e-6); assert.ok(Math.abs(A.phi - B.phi) > 1e-3);
  for (const k of ['cres', 'a', 'b']) {
    const e = evid[k]; assert.ok(e.bore && Math.abs(2 * e.bore.r - 14) < 1e-6, k); assert.equal(e.holes.length, k === 'cres' ? 1 : 4, k);
    assert.equal(e.carried.length, 1, k); assert.ok(e.carried.every(h => h.inStep && h.ligament >= 1 - 1e-9), k);
    assert.ok(e.notCarried.every(h => h.rel === 'out'), k); assert.ok(Math.abs(e.outsideGo) < 1e-6, k);
    assert.ok(Math.abs((k === 'cres' ? e.stepVol - e.swingVol : e.stepVol) - e.pieceVol) < 1e-3 * e.pieceVol, k);
  }
  const txt = new TextDecoder('latin1').decode(ex.bytes); assert.match(txt, /Swinglink \(finished\)/); assert.match(txt, /Rotor counterweight A/); assert.match(txt, /Rotor counterweight B/);
  // leftover recomputed from the exported solids' exact OCC properties: well below 0.01 % of the start
  assert.ok(occLeft.mag < 1e-4 * before.mag && occLeft.cmag < 1e-4 * before.cmag, JSON.stringify({ U: occLeft.mag, C: occLeft.cmag }));
});
