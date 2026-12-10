// 0.2.0-alpha.11: roles (sections, colours, legacy roles blank), completeness (! / ✓), the final help text used
// verbatim, the user-visible "crescent" → "Swinglink counterweight" wording, and L-a10-1 (a swap rename restores).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ROLES, SECTIONS, ROLE_IDS, SINGLE, normalizeRoles, roleIndex, missingOf, complete, materialSet, setRole } from '../src/roles.js';
import { HOW_TITLE, HOW_STEPS, ROLE_HINT_ROWS, ROLE_HINTS } from '../src/help-text.js';
import { restoreSession, bodyRef } from '../src/bodies.js';

const body = (name, extra = {}) => ({ name, role: '', on: true, sign: 1, rho: 7850, src: 'default', vol: { m: 1000, M1: [0, 0, 0], S: [0, 0, 0, 0, 0, 0, 0, 0, 0] }, bbox: [0, 0, 0, 10, 10, 10], ...extra });

test('roles: the alpha.11 labels, three sections, a colour each, no Part / Boundary', () => {
  assert.deepEqual(ROLES.map(r => r.label), ['Rotor group', 'Driveshaft group', 'Swinglink hub group', 'Orbiting scroll group', 'Existing counterweight group', 'Swinglink counterweight space', 'Rotor CW space A', 'Rotor CW space B', 'Ignore']);
  assert.deepEqual(SECTIONS.map(s => s[1]), ['Groups', 'Clearance spaces', 'Other']);
  for (const r of ROLES) { assert.ok(SECTIONS.some(s => s[0] === r.sec), r.id); assert.ok(Number.isInteger(r.color) && r.color >= 0 && r.color <= 0xffffff, r.id); assert.match(String(r.tint), /^#[0-9a-f]{6}$/i, r.id); }
  assert.equal(new Set(ROLES.map(r => r.color)).size, ROLES.length, 'every role has its own colour');
  assert.ok(!ROLE_IDS.has('boundary') && !ROLES.some(r => /^(Part|Boundary)$/.test(r.label)));
  assert.ok(ROLE_IDS.has(''), 'blank is a valid (unset) role');
  assert.ok(!ROLES.some(r => /crescent/i.test(r.label + ' ' + (r.title || ''))), 'no visible "crescent" in the role labels');
});

test('clearance spaces stay one body each; groups take several', () => {
  const B = [body('a'), body('b'), body('c')];
  setRole(B, 0, 'hub'); setRole(B, 1, 'hub'); assert.deepEqual(roleIndex(B).hubs, [0, 1]);
  setRole(B, 0, 'clrc'); const cleared = setRole(B, 2, 'clrc'); assert.deepEqual(cleared, [0]); assert.equal(B[0].role, ''); assert.ok(SINGLE.has('clrc'));
  assert.throws(() => setRole(B, 0, 'boundary'));
});

test('older sessions: Boundary and unknown roles come up blank with a note; blank bodies are listed (Generate locks on them)', () => {
  const B = [body('rotor', { role: 'hub' }), body('box', { role: 'boundary' }), body('odd', { role: 'nope' }), body('gen', { role: '', generated: true })];
  const notes = normalizeRoles(B);
  assert.deepEqual(B.map(b => b.role), ['hub', '', '', '']);
  assert.ok(notes.some(n => /Boundary role is no longer used/.test(n) && /box/.test(n)));
  assert.ok(notes.some(n => /unknown role 'nope'/.test(n)));
  assert.deepEqual(roleIndex(B).blank, [1, 2], 'a generated piece is not a blank body');
});

test('completeness: a role, plus a material or known mass for roles with mass', () => {
  assert.deepEqual(missingOf(body('x')), ['a role', 'a material or known mass']);
  assert.deepEqual(missingOf(body('x', { role: 'hub' })), ['a material or known mass']);
  assert.deepEqual(missingOf(body('x', { role: 'hub', src: 'user', mat: 'steel' })), []);
  assert.deepEqual(missingOf(body('x', { role: 'hub', known: { value: 0.1, unit: 'kg' } })), []);
  assert.deepEqual(missingOf(body('x', { role: 'clra' })), [], 'clearance spaces need no material');
  assert.deepEqual(missingOf(body('x', { role: 'ignore' })), []);
  assert.deepEqual(missingOf(body('x', { role: 'orbit', group: 'G' }), { G: { known: { value: 1, unit: 'kg' } } }), [], 'a group known mass covers its members');
  assert.ok(!materialSet(body('x')) && materialSet(body('x', { src: 'file' })));
  assert.ok(complete(body('x', { role: 'shaft', src: 'user' })));
});

test('help text: the final text from the work order, used verbatim (steps and role hints, CW A / B note)', () => {
  assert.equal(HOW_TITLE, 'How this works');
  assert.equal(HOW_STEPS.length, 6);
  assert.ok(HOW_STEPS.some(s => /A and B are only names/.test(s)), 'step 3 carries the A / B note');
  assert.ok(ROLE_HINT_ROWS.some(([l, , t]) => l === 'Rotor CW space A / B' && /A and B are only names/.test(t)));
  assert.ok(ROLE_HINT_ROWS.some(([l]) => /Rotor CW space A/.test(l)));
  for (const r of ROLES) assert.ok(ROLE_HINTS[r.id], 'a hint for ' + r.id);
  const all = HOW_STEPS.join(' ') + ROLE_HINT_ROWS.map(r => r[0] + r[2]).join(' ');
  assert.ok(!/crescent/i.test(all), 'no "crescent" in the help text');
  let md = null; try { md = readFileSync('/workspace/work-orders/rab-alpha11-help-text.md', 'utf8'); } catch { /* the work order is not in the repo */ }
  if (md) {
    assert.deepEqual([...md.matchAll(/^\d\. (.*)$/gm)].map(m => m[1]), HOW_STEPS);
    assert.deepEqual([...md.matchAll(/^- (.*)$/gm)].map(m => m[1]), ROLE_HINT_ROWS.map(([l, , t]) => l + ': ' + t));
  }
});

test('L-a10-1: a swap rename (A↔B) restores from a session instead of being refused as a duplicate', () => {
  const cur = () => [body('Magnet 1', { vol: { m: 100 }, bbox: [0, 0, 0, 1, 1, 1] }), body('Magnet 2', { vol: { m: 200 }, bbox: [5, 5, 5, 7, 7, 7] }), body('Rotor', { vol: { m: 900 }, bbox: [-9, -9, 0, 9, 9, 3] })];
  const c1 = cur(); const saved = c1.map((b, i) => ({ ...bodyRef(b, i), on: true }));
  saved[0].name = 'Magnet 2'; saved[0].orig = 'Magnet 1'; saved[1].name = 'Magnet 1'; saved[1].orig = 'Magnet 2';
  const c2 = cur(); const out = restoreSession({ bodies: saved }, c2);
  assert.deepEqual(c2.map(b => b.name), ['Magnet 2', 'Magnet 1', 'Rotor']);
  assert.ok(!out.roleNotes.some(n => /invalid/.test(n)), JSON.stringify(out.roleNotes));
  // a real duplicate is still refused (that body keeps its name)
  const dup = c1.map((b, i) => ({ ...bodyRef(b, i), on: true })); dup[0].name = 'Rotor'; dup[0].orig = 'Magnet 1';
  const c3 = cur(); restoreSession({ bodies: dup }, c3);
  assert.equal(new Set(c3.map(b => b.name)).size, 3);
});

test('no user-visible "crescent" in the shipped UI strings (internal ids clrc / cres stay)', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ');
  assert.ok(!/crescent/i.test(html), 'index.html text');
});
