// 0.2.0-alpha.10: parts-list organisation (manual order, rename, group membership, remove), known mass, the relative CG
// reference point and the list / set-up undo history. Pure helpers (no DOM); unit tests in test/parts-a10.test.mjs.
import { finiteVec, validGroup, validName, cleanKnown, MASS_UNITS, NAME_MAX } from './session-schema.js';
export { validName, cleanKnown, MASS_UNITS, NAME_MAX };

// ---------- names ----------
// The stable identity of a body for session matching: the name it had at import. A rename only changes the label.
export const idName = b => b?.origName ?? b?.name ?? '';

// ---------- manual list order ----------
// man: body objects in the user's order. Bodies not in it (new imports, a generated piece) follow in file order.
export function manualOrder(bodies, man = []) {
  const seen = new Set(), out = [];
  for (const b of man) { const i = bodies.indexOf(b); if (i >= 0 && !seen.has(i)) { seen.add(i); out.push(i); } }
  bodies.forEach((_, i) => { if (!seen.has(i)) out.push(i); });
  return out;
}
// The order the list shows: a group's members sit together at the place of its first member (in `order`).
export function blockOrder(order, bodies) {
  const out = [], done = new Set();
  for (const i of order) {
    const g = bodies[i]?.group;
    if (!g) { out.push(i); continue; }
    if (done.has(g)) continue; done.add(g);
    for (const j of order) if (bodies[j]?.group === g) out.push(j);
  }
  return out;
}
// Move `items` (indices, kept in their current relative order) before / after `target` in `order`.
export function moveItems(order, items, target, where = 'before') {
  const set = new Set(items); if (set.has(target) || !items.length) return order.slice();
  const moving = order.filter(i => set.has(i)), rest = order.filter(i => !set.has(i)), at = rest.indexOf(target);
  if (at < 0) return order.slice();
  rest.splice(where === 'after' ? at + 1 : at, 0, ...moving);
  return rest;
}

// ---------- known mass ----------
export const LB_G = 453.59237;
export const massToG = (value, unit) => unit === 'lb' ? value * LB_G : value * 1000;
// Average density (kg/m³) that gives `massG` grams over the bodies (net volume Σ sign·V, mm³).
export function knownDensity(massG, bodies) {
  const v = bodies.reduce((a, b) => a + (b.sign < 0 ? -1 : 1) * (b.vol?.m ?? b.vol ?? 0), 0);
  if (!(massG > 0)) return { error: 'enter a positive mass' };
  if (!bodies.length) return { error: 'no material bodies to apply the mass to' };
  if (!(v > 0)) return { error: 'the net volume is not positive' };
  return { rho: massG / v * 1e6, vol: v };
}
export const knownText = k => k ? `${+k.value.toPrecision(8)} ${k.unit}` : '';

// ---------- CG reference point ----------
export const REF_KINDS = ['end', 'arc', 'mid', 'surface', 'typed'];
export function cleanCgRef(r) {
  if (r == null) return { ref: null, bad: 0 };
  if (typeof r !== 'object' || !finiteVec(r.p)) return { ref: null, bad: 1 };
  const label = typeof r.label === 'string' ? r.label.slice(0, 120).replace(/[\u0000-\u001f\u007f]/g, ' ') : '';
  return { ref: { p: r.p.slice(0, 3).map(Number), kind: REF_KINDS.includes(r.kind) ? r.kind : 'typed', label }, bad: 0 };
}
export const relativeTo = (c, ref) => ref ? c.map((v, k) => v - ref.p[k]) : c.slice();

// ---------- session: list order, group known masses, removed parts ----------
// saved: { order: [saved body index…], groups: { name: { known } }, removed: [bodyRef…] }
export function cleanList(l) {
  const out = { order: [], groups: {}, removed: [] }; let bad = 0;
  if (l == null) return { list: out, bad };
  if (typeof l !== 'object') return { list: out, bad: 1 };
  if (Array.isArray(l.order)) out.order = l.order.filter(i => Number.isInteger(i) && i >= 0).slice(0, 100000); else if ('order' in l) bad++;
  if (l.groups && typeof l.groups === 'object') for (const [g, v] of Object.entries(l.groups).slice(0, 1000)) { const k = cleanKnown(v?.known); if (validGroup(g) && k) out.groups[g] = { known: k }; else bad++; }
  if (Array.isArray(l.removed)) out.removed = l.removed.filter(r => r && typeof r === 'object' && typeof r.name === 'string').slice(0, 100000); else if ('removed' in l) bad++;
  return { list: out, bad };
}

// ---------- undo / redo (list and set-up edits) ----------
// A history entry is a pair of snapshots (before, after). Undo applies after → before, but only the fields that the
// edit changed, so edits that are not in the history (roles, visibility, …) are left alone.
export const SNAP_KEYS = ['name', 'group', 'rho', 'src', 'mat', 'known'];
const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export function snapshot(S) {
  return { list: S.bodies.slice(), man: (S.man || []).slice(), cgRef: clone(S.cgRef ?? null), groupKnown: clone(S.groupKnown || {}),
    props: new Map(S.bodies.map(b => [b, Object.fromEntries(SNAP_KEYS.map(k => [k, clone(b[k])]))])) };
}
const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
export function snapDiffers(a, b) {
  if (!sameList(a.list, b.list) || !sameList(a.man, b.man) || !same(a.cgRef, b.cgRef) || !same(a.groupKnown, b.groupKnown)) return true;
  for (const [o, p] of b.props) { const q = a.props.get(o); if (!q || !same(p, q)) return true; }
  return false;
}
// Move the state S from snapshot `from` to snapshot `to`. Returns { membership } (true when bodies were removed / re-inserted).
export function applySnapshot(S, from, to) {
  const removed = from.list.filter(b => !to.list.includes(b)), added = to.list.filter(b => !from.list.includes(b));
  let membership = false;
  if (removed.length || added.length) {
    const list = S.bodies.filter(b => !removed.includes(b));
    for (const b of added) {
      if (list.includes(b)) continue;
      let at = -1; for (let j = to.list.indexOf(b) + 1; j < to.list.length && at < 0; j++) at = list.indexOf(to.list[j]);
      if (at < 0) { at = list.findIndex(x => x.generated); if (at < 0) at = list.length; } // the generated piece stays last
      list.splice(at, 0, b);
    }
    S.bodies = list; membership = true;
  }
  for (const [b, p] of to.props) {
    const q = from.props.get(b); if (!q) continue;
    for (const k of SNAP_KEYS) if (!same(p[k], q[k])) { if (p[k] === undefined) delete b[k]; else b[k] = clone(p[k]); }
  }
  if (!sameList(from.man, to.man)) S.man = to.man.slice();
  if (!same(from.cgRef, to.cgRef)) S.cgRef = clone(to.cgRef);
  // group known masses: only the groups this edit changed
  const gk = { ...(S.groupKnown || {}) };
  for (const g of new Set([...Object.keys(from.groupKnown), ...Object.keys(to.groupKnown)])) if (!same(from.groupKnown[g], to.groupKnown[g])) { if (to.groupKnown[g] === undefined) delete gk[g]; else gk[g] = clone(to.groupKnown[g]); }
  S.groupKnown = gk;
  return { membership };
}
export function createHistory(limit = 200) {
  let un = [], re = [];
  return {
    push(e) { un.push(e); if (un.length > limit) un.shift(); re = []; },
    undo() { const e = un.pop(); if (e) re.push(e); return e || null; },
    redo() { const e = re.pop(); if (e) un.push(e); return e || null; },
    clear() { un = []; re = []; },
    state: () => ({ undo: un.at(-1)?.label ?? null, redo: re.at(-1)?.label ?? null, nUndo: un.length, nRedo: re.length }),
  };
}
