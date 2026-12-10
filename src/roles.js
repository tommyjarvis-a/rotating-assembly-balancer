// Body roles (0.2.0; rotor use case 0.2.0-alpha.9; labels, sections and colours 0.2.0-alpha.11). Internal ids are
// unchanged so older sessions keep working; only the labels the user sees changed in alpha.11.
//   hub      – Rotor group (internal id 'hub' since 0.2.0-alpha.8): one or more bodies combined into one rotor
//   shaft    – Driveshaft group (spins with the rotor)
//   swing    – Swinglink hub group (rides on the drive pin; the swinglink counterweight is grown from it)
//   orbit    – Orbiting scroll group: orbiting scroll, tip seal and parts that ride with them
//   cw       – Existing counterweight group (counted as rotating mass in the rotor balance)
//   clrc / clra / clrb – clearance spaces for the swinglink counterweight and rotor counterweights A and B (one each)
//   ignore   – left out of the balance
//   ''       – no role yet (blank). New bodies start blank; Generate stays locked until every body has a role.
// 0.2.0-alpha.11: the Part role and the Boundary role (older single-counterweight path) are gone. A session that still
// has them opens with those bodies blank.
import { ROLE_HINTS, MULTI_NOTE, SINGLE_NOTE, ROLE_SECTIONS } from './help-text.js';
const R = (id, label, short, sec, color, tint) => ({ id, label, short, sec, color, tint, hint: ROLE_HINTS[id] || '',
  title: (ROLE_HINTS[id] || '') + (sec === 'group' ? ' ' + MULTI_NOTE : sec === 'space' ? ' ' + SINGLE_NOTE : '') });
// color: 3-D body colour; tint: name-line background in the parts list (the colour at about 15 % on white)
export const ROLES = [
  R('hub', 'Rotor group', 'ROT', 'group', 0x2f6fdb, '#e2ebfb'),
  R('shaft', 'Driveshaft group', 'SHF', 'group', 0x7a4fd0, '#ece6f8'),
  R('swing', 'Swinglink hub group', 'SWL', 'group', 0xc9940a, '#f8efd6'),
  R('orbit', 'Orbiting scroll group', 'ORB', 'group', 0x0e8fb0, '#dcf0f5'),
  R('cw', 'Existing counterweight group', 'CW', 'group', 0x8a6d3b, '#efe9df'),
  R('clrc', 'Swinglink counterweight space', 'SCS', 'space', 0x2b9a66, '#dcf1e7'),
  R('clra', 'Rotor CW space A', 'CWA', 'space', 0xe8902a, '#fcecd9'),
  R('clrb', 'Rotor CW space B', 'CWB', 'space', 0xd6309a, '#f9dfee'),
  R('ignore', 'Ignore', 'IGN', 'other', 0x8a93a3, '#eceef1'),
];
export const SECTIONS = [['group', ROLE_SECTIONS.group], ['space', ROLE_SECTIONS.space], ['other', ROLE_SECTIONS.other]];
export const ROLE_IDS = new Set(['', ...ROLES.map(r => r.id)]);
export const LEGACY = { boundary: 'Boundary', '': 'Part' }; // roles of older sessions that now come up blank
export const SINGLE = new Set(['clrc', 'clra', 'clrb']);
export const REGION = new Set(['clrc', 'clra', 'clrb']); // regions, not material
export const roleOf = b => ROLE_IDS.has(b?.role) ? b.role : '';
export const roleInfo = id => ROLES.find(r => r.id === id) || null;
export const roleLabel = id => roleInfo(id)?.label ?? 'no role';
// a role whose bodies count as material (needs a material or a known mass to be complete)
export const massRole = id => !!id && !REGION.has(id) && id !== 'ignore';
// Set body i's role. A single-instance role (clearance spaces) is cleared from any other body that had it.
// Returns the indexes whose role was cleared.
export function setRole(bodies, i, role) {
  if (!ROLE_IDS.has(role)) throw new Error('unknown role \'' + role + '\'');
  const cleared = [];
  if (SINGLE.has(role)) bodies.forEach((b, j) => { if (j !== i && b.role === role) { b.role = ''; cleared.push(j); } });
  bodies[i].role = role;
  return cleared;
}
// After a session restore or an import: unknown roles → '' (a Boundary from an older session says so), and only the
// first clearance space of each kind is kept.
export function normalizeRoles(bodies) {
  const seen = new Set(), notes = [], legacy = [];
  bodies.forEach(b => {
    if (b.role === 'boundary') { legacy.push(b.name); b.role = ''; }
    else if (b.role != null && !ROLE_IDS.has(b.role)) { notes.push('unknown role \'' + b.role + '\' on ' + b.name + ' ignored'); b.role = ''; }
    b.role ??= '';
    if (SINGLE.has(b.role)) { if (seen.has(b.role)) { notes.push('second ' + roleLabel(b.role) + ' (' + b.name + ') cleared'); b.role = ''; } else seen.add(b.role); }
  });
  if (legacy.length) notes.push('the Boundary role is no longer used (the older single-counterweight path was removed): ' + legacy.join(', ') + ' now ha' + (legacy.length > 1 ? 've' : 's') + ' a blank role');
  return notes;
}
// hub: the first Rotor-group body (−1 when none); hubs: every Rotor-group body. boundary stays −1 (kept for callers).
export function roleIndex(bodies) {
  const r = { hub: -1, hubs: [], boundary: -1, cw: [], ignore: [], shaft: [], swing: [], orbit: [], clrc: -1, clra: -1, clrb: -1, blank: [] };
  bodies.forEach((b, i) => { const k = roleOf(b); if (k === 'hub') { r.hubs.push(i); if (r.hub < 0) r.hub = i; } else if (SINGLE.has(k)) r[k] = i; else if (k) r[k].push(i); else if (!b.generated) r.blank.push(i); });
  return r;
}
// Bodies that count as material in the section-2 residuals. Since 0.2.0-alpha.9 the row checkbox only shows or hides a
// body; leaving a body out of the balance is the Ignore role (an older session's unticked Part body becomes Ignore).
export const inResiduals = b => !REGION.has(roleOf(b)) && roleOf(b) !== 'ignore';
// 0.2.0-alpha.11: completeness for the status glyph. Complete = a role, plus (for roles with mass) a material or a known
// mass. A material counts once it was chosen (or came from the file / a known mass); the import default does not.
export const materialSet = b => !!b && (!!b.known || (b.src != null && b.src !== 'default'));
export function missingOf(b, groupKnown = null) {
  const m = [], r = roleOf(b);
  if (!r) m.push('a role');
  if ((!r || massRole(r)) && !materialSet(b) && !(groupKnown && b.group && groupKnown[b.group])) m.push('a material or known mass');
  return m;
}
export const complete = (b, groupKnown) => missingOf(b, groupKnown).length === 0;
