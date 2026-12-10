// 0.2.0-alpha.8: parts-list sort order and the body details popover content (pure functions from src/ui.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { sortOrder, bodyInfoHtml } from '../src/ui.js';

const B = [
  { name: 'PARTBODY #10', rho: 7850, m: 30, role: 'cw' },
  { name: 'Body 2', rho: 2700, m: 240, role: '' },
  { name: 'PARTBODY #2', rho: 7850, m: 30, role: 'hub' },
  { name: 'Body 3', rho: 7850, m: 460, role: 'clra' },
  { name: 'body 1', rho: 1200, m: 5, role: '' },
];
const L = { '': 'no role', hub: 'Rotor group', clra: 'Rotor CW space A', cw: 'Existing counterweight group', ignore: 'Ignore' };
const o = { bmass: b => b.m, roleOf: b => b.role, label: r => L[r], region: b => ['clrc', 'clra', 'clrb'].includes(b.role) };
const names = order => order.map(i => B[i].name);

test('no sort keeps file order', () => assert.deepEqual(sortOrder(B, null, o), [0, 1, 2, 3, 4]));
test('name sort is natural and case-insensitive', () => {
  assert.deepEqual(names(sortOrder(B, { key: 'name', dir: 1 }, o)), ['body 1', 'Body 2', 'Body 3', 'PARTBODY #2', 'PARTBODY #10']);
  assert.deepEqual(names(sortOrder(B, { key: 'name', dir: -1 }, o)), ['PARTBODY #10', 'PARTBODY #2', 'Body 3', 'Body 2', 'body 1']);
});
test('mass sort: clearance space (region, alpha.11; was Boundary) last in both directions, ties keep file order', () => {
  assert.deepEqual(names(sortOrder(B, { key: 'mass', dir: -1 }, o)), ['Body 2', 'PARTBODY #10', 'PARTBODY #2', 'body 1', 'Body 3']);
  assert.deepEqual(names(sortOrder(B, { key: 'mass', dir: 1 }, o)), ['body 1', 'PARTBODY #10', 'PARTBODY #2', 'Body 2', 'Body 3']);
});
test('density sort, ties keep file order', () => assert.deepEqual(sortOrder(B, { key: 'rho', dir: -1 }, o), [0, 2, 3, 1, 4]));
test('role sort by label', () => assert.deepEqual(names(sortOrder(B, { key: 'role', dir: 1 }, o)), ['PARTBODY #10', 'Body 2', 'body 1', 'Body 3', 'PARTBODY #2']));
test('unknown key falls back to file order', () => assert.deepEqual(sortOrder(B, { key: 'x', dir: 1 }, o), [0, 1, 2, 3, 4]));

test('bodyInfoHtml escapes the name and shows the old row details', () => {
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const c = { esc, fmt: (v, n = 6) => (+v).toPrecision(n).replace(/\.?0+$/, ''), bmass: () => 12.5, roleOf: b => b.role,
    ROLES: [{ id: 'hub', short: 'ROT', title: 'Rotor group', label: 'Rotor group' }, { id: 'clra', short: 'CWA', title: 'Rotor CW space A', label: 'Rotor CW space A' }], REGION: new Set(['clrc', 'clra', 'clrb']), derive: () => ({ m: 1000, c: [1, 2, 3] }), pct: x => x,
    openTxt: () => 'open', materialName: () => 'Steel', materialId: () => 'steel', srcText: () => 'src-line' };
  const b = { name: '<img onerror=x>', rho: 7850, src: 'file', vol: {}, unc: { dV: 1e-4, dc: 2e-4 }, mesh: { tris: 1234, deflection: 0.01, passes: 2 }, role: 'hub' };
  const h = bodyInfoHtml(b, c);
  assert.ok(!h.includes('<img'), 'name escaped');
  for (const s of ['Volume', 'Density source', 'Mass', 'CG (model origin)', 'CoM uncertainty', 'Why', 'Mesh check', 'Source line', 'src-line', '>ROT<', 'Rotor group', '1,234 triangles']) assert.ok(h.includes(s), s);
  assert.ok(bodyInfoHtml({ ...b, role: 'clra' }, c).includes('no mass (a clearance space is not material)'), 'a clearance space shows no mass');
  // 0.2.0-alpha.11: rename and delete live in the i menu; delete is the red trash can
  assert.ok(h.includes('data-act="rename"') && /class="[^"]*trash[^"]*"[^>]*data-act="delete"|data-act="delete"[^>]*class="[^"]*trash/.test(h), 'i menu has rename + trash');
});
