// 0.2.0-alpha.11: every piece of help / hint wording the app shows lives in this one file, so it can be edited in one
// place. Text: work-orders/rab-alpha11-help-text.md, APPROVED by Steven 2026-12-09 (9:01 PM ET, updated 9:03 PM ET: A / B note),
// used word for word. Nothing else in the app should hard-code these sentences.

// "How this works" panel (top of the side panel, also opened from the ? button in the Parts header)
export const HOW_TITLE = 'How this works';
export const HOW_STEPS = [
  "Import your assembly STEP file.",
  "Give every body a role and a material. A yellow ! means a body still needs something; a green check means it's done. Bodies you don't want counted get Ignore.",
  "Import three volumes or bodies in your assembly to indicate permissible areas to generate counterweight geometry and give them their roles: the swinglink counterweight space, and the two rotor counterweight spaces, one at each end of the rotor (A and B are only names; what matters is that they sit at different heights along the shaft).",
  "Pick the drive pin's round face and the spin axis.",
  "Press Generate. The app grows a swinglink counterweight on the swinglink hub to balance the orbiting scroll, then two rotor counterweights 180° apart that cancel what's left, both the static imbalance and the couple.",
  "Check the leftover numbers, then Export STEP to get the finished swinglink and the two counterweights as solid parts.",
];

// Role hints, one line each, exactly as approved: [label as written in the hint, internal role ids, text]
export const ROLE_HINT_ROWS = [
  ['Rotor group', ['hub'], "everything pressed onto the shaft as the rotor: core, end plates, magnets, rivets."],
  ['Driveshaft group', ['shaft'], "the shaft and anything fixed to it: drive pin, limit pad, keys, set screws, nuts, spacers. Not the rotor stack."],
  ['Swinglink hub group', ['swing'], "the central part of the swinglink. The swinglink counterweight is grown from it."],
  ['Orbiting scroll group', ['orbit'], "everything that orbits together: scroll, tip seal, pocket rings, center bearing."],
  ['Existing counterweight group', ['cw'], "counterweights already in the model. Counted as spinning mass."],
  ['Swinglink counterweight space', ['clrc'], "the zone the swinglink counterweight may fill. Adds no mass."],
  ['Rotor CW space A / B', ['clra', 'clrb'], "the zones for the two rotor counterweights. A and B are only names; either end can be A. Put them at different heights along the shaft, ideally one at each end of the rotor; the farther apart they are, the less mass it takes to cancel the couple. Holes in them are cut into the finished counterweight. Adds no mass."],
  ['Ignore', ['ignore'], "left out of the balance entirely."],
];
// role id -> "Label: hint" (the approved line), used as the hover text of each role
export const ROLE_HINTS = Object.fromEntries(ROLE_HINT_ROWS.flatMap(([l, ids, t]) => ids.map(id => [id, l + ': ' + t])));
// Work order section 1: hover text says each group takes one or more bodies (a clearance space is one body).
export const MULTI_NOTE = 'Takes one or more bodies.';
export const SINGLE_NOTE = 'One body.';
// Role menu section headings (work order section 1)
export const ROLE_SECTIONS = { group: 'Groups', space: 'Clearance spaces', other: 'Other' };
// Status glyph hover text in the parts list
export const STATUS_DONE = 'Done: role and material set';
export const STATUS_NEEDS = 'Needs: '; // + what is missing
