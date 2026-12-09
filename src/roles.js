// Body roles for the counterweight problem (0.2.0; rotor use case 0.2.0-alpha.9). The internal id of the Rotor is
// 'hub' (sessions from 0.2.0-alpha.8 and earlier keep working); the user sees "Rotor".
//   hub      – Rotor: the fixed rotating part to be balanced. Since 0.2.0-alpha.9 several bodies can be the Rotor
//              (rotor core, magnets, rivets…); they are combined into one rotor entity.
//   boundary – the region the alpha.8 single-piece counterweight must stay inside (one body; the rotor is excluded)
//   cw       – existing counterweight geometry to check (check mode)
//   ignore   – not part of the balance problem (can still be picked as the orbiting load)
// Rotor use case (0.2.0-alpha.9, section "Rotor balance"):
//   shaft    – Driveshaft (spins with the rotor, any number of bodies)
//   swing    – Swinglink central portion (rides on the drive pin; the crescent is added to it; any number)
//   orbit    – Orbiting unit: orbiting scroll, tip seal and parts that ride with them (any number)
//   clrc / clra / clrb – clearance volumes for the swinglink crescent and rotor counterweights A and B (one each)
// Boundary, Ignore and clearance bodies are left out of the section-2 residuals (they are regions, not material).
export const ROLES = [
  { id: '', label: 'Part', short: '', title: 'Part of the assembly residuals (no balance role); stationary in the rotor balance' },
  { id: 'hub', label: 'Rotor', short: 'ROT', title: 'Rotor to balance (one or more bodies form one rotor)' },
  { id: 'shaft', label: 'Driveshaft', short: 'SHF', title: 'Driveshaft: spins on the pump axis with the rotor (rotor balance)' },
  { id: 'swing', label: 'Swinglink centre', short: 'SWL', title: 'Swinglink central portion: carries the orbiting unit; the generated crescent completes it (rotor balance)' },
  { id: 'orbit', label: 'Orbiting unit', short: 'ORB', title: 'Orbiting unit: scroll, tip seal and parts that ride with them (rotor balance)' },
  { id: 'clrc', label: 'Crescent space', short: 'CRS', title: 'Clearance volume for the swinglink crescent (one; rotor balance)' },
  { id: 'clra', label: 'Rotor CW space A', short: 'CWA', title: 'Clearance volume for rotor counterweight A (one; rotor balance)' },
  { id: 'clrb', label: 'Rotor CW space B', short: 'CWB', title: 'Clearance volume for rotor counterweight B, at the other end of the rotor (one; rotor balance)' },
  { id: 'boundary', label: 'Boundary', short: 'BND', title: 'Single-piece counterweight must stay inside this body (one); the rotor is excluded' },
  { id: 'cw', label: 'Counterweight (existing)', short: 'CW', title: 'Existing counterweight to check (one or more)' },
  { id: 'ignore', label: 'Ignore', short: 'IGN', title: 'Left out of the balance problem' },
];
export const ROLE_IDS = new Set(ROLES.map(r => r.id));
export const SINGLE = new Set(['boundary', 'clrc', 'clra', 'clrb']);
export const REGION = new Set(['boundary', 'clrc', 'clra', 'clrb']); // regions, not material
export const roleOf = b => ROLE_IDS.has(b?.role) ? b.role : '';
// Set body i's role. A single-instance role (boundary, clearance volumes) is cleared from any other body that had it.
// Returns the indexes whose role was cleared.
export function setRole(bodies, i, role) {
  if (!ROLE_IDS.has(role)) throw new Error(`unknown role '${role}'`);
  const cleared = [];
  if (SINGLE.has(role)) bodies.forEach((b, j) => { if (j !== i && b.role === role) { b.role = ''; cleared.push(j); } });
  bodies[i].role = role;
  return cleared;
}
// After a session restore or an import: unknown roles → '', and only the first boundary / clearance of each kind is kept.
export function normalizeRoles(bodies) {
  const seen = new Set(), notes = [];
  bodies.forEach((b, i) => {
    if (b.role != null && !ROLE_IDS.has(b.role)) { notes.push(`unknown role '${b.role}' on ${b.name} ignored`); b.role = ''; }
    b.role ??= '';
    if (SINGLE.has(b.role)) { if (seen.has(b.role)) { notes.push(`second ${b.role} (${b.name}) cleared`); b.role = ''; } else seen.add(b.role); }
  });
  return notes;
}
// hub: the Rotor body when there is exactly one, else the first (−1 when none); hubs: every Rotor body.
export function roleIndex(bodies) {
  const r = { hub: -1, hubs: [], boundary: -1, cw: [], ignore: [], shaft: [], swing: [], orbit: [], clrc: -1, clra: -1, clrb: -1 };
  bodies.forEach((b, i) => { const k = roleOf(b); if (k === 'hub') { r.hubs.push(i); if (r.hub < 0) r.hub = i; } else if (SINGLE.has(k)) r[k] = i; else if (k) r[k].push(i); });
  return r;
}
// Bodies that count as material in the section-2 residuals. Since 0.2.0-alpha.9 the row checkbox only shows or hides a
// body; leaving a body out of the balance is the Ignore role (an older session's unticked Part body becomes Ignore).
export const inResiduals = b => !REGION.has(roleOf(b)) && roleOf(b) !== 'ignore';
