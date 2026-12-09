// 0.2.0-alpha.10: parts-list order, rename identity, known mass, CG reference, undo history, session schema, snapping.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validName, idName, manualOrder, blockOrder, moveItems, massToG, LB_G, knownDensity, cleanKnown, cleanCgRef, relativeTo, cleanList, snapshot, snapDiffers, applySnapshot, createHistory } from '../src/parts.js';
import { bodyRef, matchBodies, restoreSession } from '../src/bodies.js';
import { cleanBody, BODY_SRC } from '../src/session-schema.js';
import { brepEdges, snapAt, fitCircle } from '../src/snap.js';
import { sortOrder } from '../src/ui.js';

const box = (name, vol, x = 0) => ({ name, origName: name, sign: 1, vol: { m: vol }, importVol: { m: vol }, bbox: [x, 0, 0, x + 1, 1, 1], rho: 7850, src: 'STEP' });

test('names: 1–80 characters, trimmed, no control characters; identity is the import name', () => {
  assert.ok(validName('Rotor core (renamed) #2'));
  for (const bad of ['', ' x', 'x ', 'a\u0007b', 'x'.repeat(81), 5, null]) assert.ok(!validName(bad), String(bad));
  assert.equal(idName({ name: 'New', origName: 'Old' }), 'Old'); assert.equal(idName({ name: 'Only' }), 'Only');
});

test('manual order: objects first, new bodies after; groups shown together at the first member; moves', () => {
  const B = ['a', 'b', 'c', 'd'].map(n => box(n, 1));
  assert.deepEqual(manualOrder(B, [B[2], B[0]]), [2, 0, 1, 3]);
  assert.deepEqual(manualOrder(B, [box('gone', 1), B[3]]), [3, 0, 1, 2]);
  B[1].group = 'G'; B[3].group = 'G';
  assert.deepEqual(blockOrder([0, 1, 2, 3], B), [0, 1, 3, 2]);
  assert.deepEqual(moveItems([0, 1, 2, 3], [3], 0, 'before'), [3, 0, 1, 2]);
  assert.deepEqual(moveItems([0, 1, 2, 3], [0, 2], 3, 'after'), [1, 3, 0, 2]);
  assert.deepEqual(moveItems([0, 1, 2, 3], [1], 1, 'after'), [0, 1, 2, 3], 'a drop on itself changes nothing');
});

test('sortOrder: ties keep the manual order (base)', () => {
  const B = [box('x', 1), box('y', 1), box('z', 1)];
  const o = sortOrder(B, { key: 'rho', dir: 1 }, { bmass: () => 0, roleOf: () => '', label: () => '' }, [2, 0, 1]);
  assert.deepEqual(o, [2, 0, 1]);
  assert.deepEqual(sortOrder(B, null, { bmass: () => 0, roleOf: () => '', label: () => '' }, [1, 2, 0]), [1, 2, 0]);
});

test('known mass: kg / lb, density = mass / net volume (a removal body counts negative)', () => {
  assert.equal(massToG(1, 'lb'), LB_G); assert.equal(massToG(0.5, 'kg'), 500);
  const r = knownDensity(785, [box('a', 1e5)]); assert.ok(Math.abs(r.rho - 7850) < 1e-9);
  const g = knownDensity(1000, [box('a', 2e5), { ...box('h', 5e4), sign: -1 }]); assert.ok(Math.abs(g.rho - 1000 / 1.5e5 * 1e6) < 1e-9);
  assert.ok(knownDensity(-1, [box('a', 1)]).error); assert.ok(knownDensity(1, []).error); assert.ok(knownDensity(1, [{ ...box('h', 1), sign: -1 }]).error);
  assert.deepEqual(cleanKnown({ value: 2.5, unit: 'lb' }), { value: 2.5, unit: 'lb' });
  for (const bad of [{ value: 0, unit: 'kg' }, { value: 1, unit: 'g' }, { value: '1', unit: 'kg' }, { value: Infinity, unit: 'kg' }, null]) assert.equal(cleanKnown(bad), null);
});

test('CG reference: schema and relative coordinates', () => {
  assert.equal(cleanCgRef(null).ref, null);
  assert.equal(cleanCgRef({ p: [1, 'x', 2] }).bad, 1);
  const { ref } = cleanCgRef({ p: [1, 2, 3], kind: 'arc', label: 'a\u0000b' }); assert.deepEqual(ref, { p: [1, 2, 3], kind: 'arc', label: 'a b' });
  assert.equal(cleanCgRef({ p: [0, 0, 0], kind: 'evil' }).ref.kind, 'typed');
  assert.deepEqual(relativeTo([5, 5, 5], ref), [4, 3, 2]); assert.deepEqual(relativeTo([5, 5, 5], null), [5, 5, 5]);
});

test('session list schema: order integers, valid group keys with a known mass, removed refs', () => {
  const { list, bad } = cleanList({ order: [2, 0, -1, 1.5, 'x'], groups: { 'Rotor parts': { known: { value: 1, unit: 'kg' } }, '<b>': { known: { value: 1, unit: 'kg' } }, ok: { known: { value: -1, unit: 'kg' } } }, removed: [{ name: 'Tip seal' }, 3] });
  assert.deepEqual(list.order, [2, 0]); assert.deepEqual(Object.keys(list.groups), ['Rotor parts']); assert.equal(list.removed.length, 1); assert.equal(bad, 2);
  assert.equal(cleanList('x').bad, 1); assert.deepEqual(cleanList(undefined).list.order, []);
});

test('cleanBody: a renamed name only with orig, and only if valid; known mass checked; src "known mass" allowed', () => {
  assert.ok(BODY_SRC.includes('known mass'));
  assert.deepEqual(cleanBody({ name: 'New', orig: 'Old' }).o, { name: 'New' });
  assert.deepEqual(cleanBody({ name: 'New' }).o, {}, 'no orig: the name is the identity, not applied');
  assert.equal(cleanBody({ name: 'a\u0001', orig: 'Old' }).bad, 1);
  assert.deepEqual(cleanBody({ known: { value: 3, unit: 'kg' } }).o, { known: { value: 3, unit: 'kg' } });
  assert.equal(cleanBody({ known: { value: 3, unit: 'stone' } }).bad, 1);
});

test('a renamed body is saved with orig and matched on it after a reload', () => {
  const b = box('Swinglink centre', 10); b.name = 'Swing hub';
  const ref = bodyRef(b, 0); assert.equal(ref.orig, 'Swinglink centre'); assert.equal(ref.name, 'Swing hub');
  assert.ok(!('orig' in bodyRef(box('Plain', 1), 1)), 'unrenamed bodies are saved as before');
  const fresh = [box('Driveshaft', 5, 3), box('Swinglink centre', 10)];
  const m = matchBodies([ref], fresh); assert.deepEqual(m.map, [1]);
  const out = restoreSession({ bodies: [{ ...ref, rho: 2700, src: 'user' }] }, fresh); assert.equal(fresh[1].name, 'Swing hub'); assert.equal(fresh[1].rho, 2700); assert.equal(out.densMatch.stale, false);
  // a restored name that would duplicate another body is refused
  const fresh2 = [box('Driveshaft', 5, 3), box('Swinglink centre', 10)], clash = { ...bodyRef({ ...box('Swinglink centre', 10), name: 'Driveshaft' }, 1) };
  restoreSession({ bodies: [clash] }, fresh2); assert.equal(fresh2[1].name, 'Swinglink centre');
});

test('undo history: snapshots undo only what the edit changed; removed bodies come back in place', () => {
  const B = ['a', 'b', 'c'].map(n => box(n, 1)), S = { bodies: B.slice(), man: [], cgRef: null, groupKnown: {} };
  const h = createHistory(), rec = (label, fn) => { const a = snapshot(S); fn(); const b = snapshot(S); if (snapDiffers(a, b)) h.push({ label, a, b }); };
  rec('rename', () => { B[0].name = 'A'; });
  rec('remove b', () => { S.bodies = S.bodies.filter(x => x !== B[1]); });
  rec('group', () => { B[2].group = 'G'; S.groupKnown = { G: { known: { value: 1, unit: 'kg' } } }; B[2].rho = 1234; B[2].src = 'known mass'; });
  rec('nothing', () => { });
  assert.equal(h.state().nUndo, 3);
  B[0].role = 'hub'; // an edit outside the history stays
  let e = h.undo(); applySnapshot(S, e.b, e.a); assert.equal(B[2].group, undefined); assert.equal(B[2].rho, 7850); assert.deepEqual(S.groupKnown, {});
  e = h.undo(); applySnapshot(S, e.b, e.a); assert.deepEqual(S.bodies.map(x => x.name), ['A', 'b', 'c']);
  e = h.redo(); applySnapshot(S, e.a, e.b); assert.deepEqual(S.bodies.map(x => x.name), ['A', 'c']);
  e = h.undo(); applySnapshot(S, e.b, e.a); e = h.undo(); applySnapshot(S, e.b, e.a); assert.equal(B[0].name, 'a'); assert.equal(B[0].role, 'hub');
  assert.equal(h.undo(), null); assert.equal(h.state().nRedo, 3);
  // a generated piece stays last when a body is put back
  const g = { ...box('gen', 1), generated: true }, S2 = { bodies: [B[0], g], man: [], groupKnown: {} }, a = snapshot({ bodies: [B[0], B[1]], man: [], groupKnown: {} }), b = snapshot({ bodies: [B[0]], man: [], groupKnown: {} });
  applySnapshot(S2, b, a); assert.deepEqual(S2.bodies.map(x => x.name), ['a', 'b', 'gen']);
});

// unit cube, each face meshed on its own vertices (as occt-import-js does), and a 32-gon disc
function cube() {
  const pos = [], idx = [], faces = []; let t = 0;
  const quad = (a, b, c, d) => { const n = pos.length / 3; pos.push(...a, ...b, ...c, ...d); idx.push(n, n + 1, n + 2, n, n + 2, n + 3); faces.push(t, t + 1); t += 2; };
  quad([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]); quad([0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]); quad([0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]);
  quad([0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]); quad([0, 0, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1]); quad([1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]);
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx), faces };
}
function disc(n = 32, r = 5, c = [10, -3, 2]) {
  const pos = [...c], idx = [], top = [], side = [];
  for (let i = 0; i < n; i++) { const a = 2 * Math.PI * i / n; pos.push(c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), c[2]); }
  for (let i = 0; i < n; i++) idx.push(0, 1 + i, 1 + (i + 1) % n);
  const base = pos.length / 3; for (let i = 0; i < n; i++) { const a = 2 * Math.PI * i / n; pos.push(c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), c[2], c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), c[2] - 1); }
  for (let i = 0; i < n; i++) { const p = base + 2 * i, q = base + 2 * ((i + 1) % n); idx.push(p, p + 1, q, q, p + 1, q + 1); }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx), faces: [0, n - 1, n, 3 * n - 1] };
}

test('snap: B-rep edges of a cube; end point, mid point, surface point and the filter', () => {
  const E = brepEdges(cube()); assert.equal(E.chains.length, 12); assert.ok(E.chains.every(c => c.ends.length === 2 && !c.circle && Math.abs(c.len - 1) < 1e-9));
  const all = { end: true, arc: true, mid: true, surface: true };
  assert.deepEqual(snapAt(E, [0.04, 0.02, 1], 0.1, all).kind, 'end');
  const m = snapAt(E, [0.5, 0.03, 1], 0.1, all); assert.equal(m.kind, 'mid'); assert.deepEqual(m.p, [0.5, 0, 1]); assert.equal(m.line.length, 6);
  assert.equal(snapAt(E, [0.5, 0.5, 1], 0.1, all).kind, 'surface');
  assert.equal(snapAt(E, [0.5, 0.5, 1], 0.1, { ...all, surface: false }), null);
  assert.equal(snapAt(E, [0.04, 0.02, 1], 0.1, { ...all, end: false }).kind, 'mid');
});

test('snap: a circular edge gives its arc centre (hovering on the edge or near the centre)', () => {
  const E = brepEdges(disc()), circ = E.chains.filter(c => c.circle);
  assert.equal(circ.length, 2); for (const c of circ) assert.ok(Math.abs(c.circle.r - 5) < 1e-4);
  const s = snapAt(E, [15.05, -3, 2], 0.2, { end: true, arc: true, mid: true, surface: true });
  assert.equal(s.kind, 'arc'); assert.ok(Math.hypot(s.p[0] - 10, s.p[1] + 3, s.p[2] - 2) < 1e-4); assert.ok(Math.abs(s.r - 5) < 1e-4);
  assert.equal(snapAt(E, [10.1, -3, 2], 0.2, { end: true, arc: true, mid: true, surface: false }).kind, 'arc', 'near the centre');
  assert.notEqual(snapAt(E, [15.05, -3, 2], 0.2, { end: true, arc: false, mid: true, surface: true }).kind, 'arc');
  assert.equal(fitCircle(Float64Array.from([0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0]), 4), null, 'a straight line is not an arc');
});
