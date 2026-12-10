# Changelog

## 0.2.0-alpha.11 — 2026-12-09 (alpha, branch only — not merged, tagged or deployed)

Next build (work order `rab-alpha11`). Base: 0.2.0-alpha.10 (667a9e5). Balance math unchanged.
Tests and screenshots use the made-up `test/fixtures/rotor-usecase.stp`; neither `test.stp` nor the CAD demo file is in the repo.
- **Roles** relabelled: Rotor group, Driveshaft group, Swinglink hub group, Orbiting scroll group, Existing
  counterweight group (each takes one or more bodies; the hover text says so), Swinglink counterweight space, Rotor CW
  space A / B (one body each) and Ignore. The dropdown has sections Groups / Clearance spaces / Other; each role has
  its own colour, used for the name-line tint in the list and for the body in the 3-D view. There is no Part role any
  more: new bodies (STEP and STL) start with no role, and Generate stays locked until every body has one.
- **Single-counterweight path removed**: the Boundary role, the guide's choice of path, the Generate counterweight
  section, Check containment and the Needed counterweight row are gone. Rotor balance is the one way to generate.
  Older sessions (alpha.8–10) still open; a Boundary body comes up with a blank role and a note, and an old generated
  piece is dropped with a card.
- **Wording**: every user-visible "crescent" is now "Swinglink counterweight" (labels, notes, cards, exports, help).
  Internal ids (`clrc`, `cres`), session keys and the math are unchanged.
- **Parts list, style A**: two-line entries — name line with the ! / ✓ status (hover says what is missing) and an
  **i** button; Role and Material dropdowns below, with the mass estimate small in the corner. Material has the
  presets plus **Custom…** (a density popup, kg/m³ or g/cc) and **Known mass…** (a kg / lb popup; on a group row it is
  the whole group's mass). The i menu holds the details, **Rename** and a red trash can (remove part; Undo puts it
  back). A master checkbox shows / hides every body (mixed state when some are hidden). Group buttons are filled with
  icons. The list height can be dragged with the handle under it and is remembered (localStorage
  `rab.partsHeight.v1`). The dropdowns draw their own box, so Safari no longer clips them. Grouped rows keep the tree guide.
- **3-D Rotate / Select**: a toggle in the view bar. In Select mode drag a box to select the bodies in it; click
  selects one, Shift adds, Ctrl/⌘ removes. The selection follows the list both ways, and a role or material picked on
  one selected entry applies to all selected entries.
- **Help**: a "How this works" panel and role hints with colour swatches (text in `src/help-text.js`, used verbatim
  from the final help text, including the Rotor CW space A / B note).
- **Tester Lows**: L-a10-1 a swap rename (A↔B) now survives a session reload (names are checked against the final
  names); L-a10-2 material edits are in Undo / Redo; L-a10-3 the Firefox smokes wait about 240 s for an import.
- **Tests**: new `test/alpha11.test.mjs` and `tools/ui-smoke-alpha11.cjs`; the older smokes got replacement checks
  for every removed feature (none just deleted). CAD demo (read in place, not in the repo): Swinglink counterweight
  72.285 g, CW A 19.035 g, CW B 17.236 g, separation 179.9661° — unchanged from alpha.10.
- **Known issues (fixed in alpha.12)**:
  - At narrow windows with the default panel width, long Role and Material names are cut off with "…"; dragging the
    panel wider shows them in full.
  - The 3-D view bar's Select button reads "Se" on windows up to 1280 px wide.
  - Two older Firefox smoke tests still wait 90 s for an import.

## 0.2.0-alpha.10 — 2026-12-09 (alpha, branch only — not merged, tagged or deployed)

Next build (work order `rab-next-build`, approved by Steven 2026-12-09 7:45 AM ET). Base: live 0.2.0-alpha.9 (d78a59e).
Tests and screenshots use the made-up `test/fixtures/rotor-usecase.stp`; `test.stp` is not in the repo.
- **Leftover "Hub" wording → "Rotor"**: the generate prompt ("set a Rotor and one Boundary to generate"), the band notes
  ("rotor full axial extent …", "rotor axial extent within ±…° of the drive pin"), the fine re-mesh progress
  ("Rotor fine mesh: …"), and the remaining generator / mesh / session messages. Internal ids stay `hub`, so older
  sessions load unchanged.
- **Parts list**: drag a row to reorder (the manual order; with a column sort on, a drag switches the list to that
  order plus the move); drag onto a member row or onto the middle of a group row to put a body in that group, onto an
  ungrouped row to take it out; a group row drags as a block. Alt+↑ / Alt+↓ move the selected rows. **Rename** a body
  or a group (double-click the name, F2, or Rename; names are unique, 1–80 characters, always escaped). A renamed body
  keeps its import name as its identity, so a saved session reloads onto a fresh import of the STEP. **Add to group…**
  and **Remove from group** change one group's membership without ungrouping the rest; **Ungroup** dissolves the
  group. **Remove part** (or Delete) takes parts out of the list and the 3-D view — not hidden, not Ignore; the
  residuals change; Undo puts them back. Grouped rows are indented 30 px under a tree guide line (alpha.9: 16 px).
- **Known mass** for a part or a whole group, in kg or lb. A part's density = mass / volume. A group's density =
  known mass / the group's net material volume, one average density on the members (members with their own known
  mass keep it; Boundary / clearance-space members are regions and are left out). The known mass follows membership
  changes and the fine rotor volume; typing a density or picking a material on a member replaces it.
- **CG reference point**: "Pick reference point" under Calculate CG; the readout then gives X, Y, Z relative to that
  point along model X, Y, Z and says which reference is in use, with the absolute WCS values on the line below;
  "Use WCS origin" goes back to (0, 0, 0) (the default). The point is drawn in the view. Exports keep the absolute
  `c` and add `relative` (JSON) / "rel" rows (CSV).
- **Point snapping and hover**: picking the CG reference, the axis point ("pick on model") or the two axis points
  shows a snap filter in the 3-D view — End point, Arc centre, Mid point, Surface point (all on by default; the
  surface point is the fallback when no edge feature is near). B-rep edges are rebuilt from the mesh (edges between
  different B-rep faces, chained into CAD edges; dihedral > 30° for STL). As the mouse moves, the edge and the point a
  click would select are highlighted with a label (e.g. "Arc centre · r 20 mm · Rotor core"); face picks (cylinder,
  circle edge, plane normal, band face, drive pin) highlight the B-rep face under the pointer.
- **Save** in the header (also Ctrl/⌘+S): writes the session file — parts with their names, list order, groups, known
  masses, removed parts, CG reference, and everything the session already held. Drop it back in to continue; older
  session files still load (the new fields are optional and schema-checked). "Parameters JSON" under Advanced writes
  the same file.
- **Undo / Redo** in the header (Ctrl/⌘+Z, Ctrl/⌘+Shift+Z or Ctrl+Y outside text boxes) for this build's list and set-up
  edits: reorder, rename, grouping (group, add, remove, ungroup), remove part, known mass, CG reference. Each undo
  reverts only what that edit changed; the button tooltip names the edit. Loading a session starts a fresh history.
  The optimiser's Undo under Advanced is unchanged and separate.
- **Walkthrough additions** (Steven, 2026-12-09 8:50 AM ET, work order `rab-alpha10-walkthrough-additions`):
  - **Guided setup** opens on a choice: **Rotor balance** or the older **Single counterweight** flow. The rotor-balance
    guide (6 steps) assigns Rotor and Driveshaft, Swinglink centre and Orbiting unit, then Crescent space, Rotor CW
    space A and Rotor CW space B (one body each), the drive pin, and the spin axis, and ends with a summary and
    "Open Rotor balance". It needs no Boundary. The drive-pin step says the pin is picked as a cylindrical face and that
    the Drive pin body itself belongs with the Driveshaft (there is still no drive-pin role). The guide opens with
    nothing selected (alpha.9 could open with an unrelated body selected). In the single-counterweight flow "Set as
    rotor" is the primary button on the rotor step and "Add as counterweight" is a plain button. Back from step 1 returns
    to the choice; "Skip guide — use all controls" is on every step. Start Balance's requirements popup lists the
    rotor-balance roles and says Boundary is for the older flow only.
  - **Role dropdown**: Role sits above Material at full column width, so "Swinglink centre", "Crescent space",
    "Rotor CW space A/B" and "Counterweight (existing)" show in full (alpha.9 cut them off).
  - **"CW space A / B" → "Rotor CW space A" / "Rotor CW space B"** (ids `clra`, `clrb` unchanged; older sessions load).
  - **Rotor static balance readout**: the rotor shows once ("Rotor (17 bodies)", not "Rotor Rotor (17 bodies)"); when
    rotor-balance roles are assigned the "Needed counterweight" row is labelled as the older single-counterweight
    result and points to Rotor balance for the rotor-balance result. The calculation and the row are unchanged.
- Out of scope, unchanged: role meanings (Part counts in Spin axis & residuals and is stationary in Rotor balance);
  the drive pin stays a picked cylinder.
- Tests: `test/parts-a10.test.mjs` (order, rename identity, known mass, CG reference, undo snapshots, session schema,
  snapping), `tools/ui-smoke-alpha10.cjs` (browser).

## 0.2.0-alpha.9 — 2026-12-08 (alpha, branch only — not merged, tagged or deployed)

Rotor use case (work order `rab-rotor-usecase`). For the general case, not for one assembly; the example file
`test.stp` is not in the repo. Tests use the made-up `test/fixtures/rotor-usecase.stp` (`tools/make-rotor-fixture.mjs`).
- **Hub → Rotor** everywhere the user sees it (role, guide, folds, messages, mesh select). The internal role id stays
  `hub`, so older sessions load unchanged. **Several bodies can be the Rotor** (core, magnets, rivets …) and act as one
  entity: one combined mass, CG and inertia for the residuals and the generators. The fine re-mesh (alpha.6) runs only
  when the rotor is a single body; a multi-body rotor uses its import meshes (said in the mesh note).
- **New roles**: Driveshaft, Swinglink centre (the user-supplied central portion), Orbiting unit (scroll, tip seal and
  parts that ride with them), Crescent space, CW space A, CW space B (one body each: the acceptable space for each
  generated piece; drawn as ghosts, not in the residuals).
- **Parts-list groups**: select bodies (Ctrl/⌘/Shift-click), name them and "Group selected"; a group row collapses /
  expands, a click on it selects the whole group, its role select gives every member that role, its checkbox shows /
  hides all members; "Ungroup" removes the group. Group names are saved in the session (schema-checked, escaped).
- **Hide all / Unhide all** above the parts list; every row keeps its checkbox. **Behaviour change**: the checkbox now
  only shows / hides a body in the 3-D view; it no longer removes the body from the residuals (use Ignore for that).
  A session saved before alpha.9 that has an unticked Part or Counterweight (existing) loads it as Ignore, with a note,
  so its numbers stay the same.
- **Missing parts** (pocket rings, centre bearing …): Rotor balance → "Parts not in the file" adds a named mass that
  rides with the Orbiting unit or the Swinglink, or is ignored.
- **Rotor balance** (new fold): generates three pieces, each inside its own clearance body and clear of every other
  role body: (1) the **swinglink crescent**, which cancels the orbiting unit + swinglink centre static imbalance, and
  (2–3) **rotor counterweights A and B** at the two ends of the rotor. **Couple correction added** (Steven,
  2026-12-08 9:54 PM ET, "please correct for the couple"; this overrides the earlier static-only default): A and B solve
  the two-plane equations U_A + U_B = −U and z_A·U_A + z_B·U_B = −M for the rotor + shaft + orbiting load + crescent,
  so both the static imbalance and the couple go to zero. They are 180° apart whenever the remaining static and
  couple lie in one axial plane and the load acts outside the two planes (the usual case); their masses may differ.
  Any other separation is reported with a note (never forced). The earlier fixed A/B split ratio *k* is removed. With
  only one counterweight clearance body, the static imbalance alone is corrected and the result says so.
  Runs in a worker with Cancel. The result lists mass, volume, m·r, size and material per piece and the leftover
  static |U| and couple |C|; no press angle is reported.
- **Matched side counterweights, holes** (Steven, 2026-12-08 10:49–10:56 PM ET). CW space A and CW space B are one
  disc each. The solver places each counterweight in its own disc: A and B have the **same inner diameter, outer
  diameter and thickness**, and their axial positions, angular positions and start / end angles differ as needed
  (`pairSectors`: every common band and thickness, largest first; every axial position in each disc; the lightest
  pair that fits). Static and couple stay exactly corrected. Holes are read from each clearance body's B-rep faces
  (`bodyHoles`): the **bore** (concave cylinder coaxial with the piece) is the no-go inner area and sets the inner
  diameter (if the two discs' bores differ, both use the larger); a closed concave cylinder elsewhere is a **through
  hole** (a rivet hole): it is *not* a keep-out — a piece may cover it, and then carries the same hole (cut as an exact
  cylinder in the STEP export, shown in the preview) with its missing material taken out of the mass, the static
  moment and the couple. A hole may not cross a piece's edge: it is either wholly inside with at least 1 mm of material
  to the edge (`ROTOR.lig`) or clear of the piece. The swinglink crescent uses the same rules: its clearance may be
  any shape that is cylindrical in character (steps, flats, pockets are no-go and stay excluded through the occupancy
  grid); holes in it are optional and are carried when covered. The swinglink's small pivot is treated as locked.
- Fix: the crescent's sector solve could miss a solution when the piece centre is off the pump axis (the piece's own
  mass at the centre makes the moment non-monotonic in its span); it now takes the first span that reaches the target.
- **Material per piece**: the crescent follows the Swinglink centre, the counterweights follow the Rotor; each can be
  set to a preset or a typed density.
- **Shapes**: each piece is an annular sector (constant thickness, inner / outer radius, angular span). The voxel
  occupancy used to find the free space is a **preview** toggle (off by default).
- **Export STEP (smooth)**: "Export STEP" writes `rotor-balance.stp` with three MANIFOLD_SOLID_BREP solids made of
  planes and cylinders (no faceted B-rep): **Swinglink (finished)** = the central portion read from its own STEP
  B-rep fused with the crescent, **Rotor counterweight A** and **B**. It reuses the PDF 3D Extractor's reconstruction
  (`vendor/recon`, copied unmodified) and opencascade.js (`vendor/opencascade`, LGPL-2.1, ~50 MB, loaded on first
  export in its own worker with progress and Cancel). The file is read back and every body checked (valid, one solid).
- **Viewer toolbar** (same options as the PDF tool, without PRC wires): Display (shaded with edges, face groups,
  smooth, wireframe, transparent), Background (default, black, white, black-to-white gradient) and a floor grid; View
  (iso, top, front, right, perspective / orthographic); Fit; Reset; More (explode, free / turntable orbit, dimmed
  hidden edges, triangle-mesh overlay, flat shading). Saved in localStorage (`rab.viewprefs.v1`).
- Tests: `test/rotor-a9.test.mjs` (two-plane targets, residual, settings and group schema, fixture solve + Node OCC
  export and read-back), `tools/rotor-check.mjs` (CLI of the same check), `tools/ui-smoke-alpha9.cjs`. Role tests in
  `test/balance020.test.mjs` updated for several rotor bodies and the display-only checkbox; smoke texts accept
  "rotor" for "hub".

## 0.2.0-alpha.8 — 2026-12-08 (alpha)

UI cleanup and guided setup (work order `rab-ui-cleanup`, approved mockups 00–09). The light look is kept and every
control and element id from alpha.7 is still there. The counterweight shape, mesh budget and CAD-tolerance floor are
unchanged.
- **Import**: after import the drop zone becomes a file chip (name · bodies · triangles · import notes · add bodies).
  Import options move under Advanced.
  Later change (2026-12-08): the chip button "Replace file…" is now labelled **add bodies**. It still opens the same file
  picker and *adds* the chosen file's bodies to the loaded model (nothing is replaced or cleared); a body whose name is
  already taken is renamed "name #n" (`uniqueNames`), in STEP and in STL. The file input is cleared after each pick, so
  the same file can be added again.
- **Parts list**: same columns and content, but rows are 18 px instead of 54. Role and material sit side by side.
  Click the Body, Role / material, ρ or Mass header to sort (click again to reverse). A caption shows the sort. Ties
  keep file order, and a Boundary ("region") sorts last by mass. The detail line that used to be printed in each row is
  in a round ⓘ popover beside the name, which opens on hover/focus or stays open on click; Esc, × or a click outside
  closes it. It shows volume ±, density source, mass, CG, CoM uncertainty and why, mesh, deflection/passes, mesh check,
  the source line and the role badge. ⚠ stays in the row for an unreliable mesh.
- **Spin axis & residuals**: axis select plus one "Pick in 3-D ▾" menu, one line for the axis with an "axis numbers"
  button for the point/direction boxes, three headline numbers (|U|, |C|, mass) and e, with an "all numbers" popover
  for the full parts / + tools residual table.
- **Folds**: Hub static balance, Generate counterweight and Advanced (import options, tools, optimiser, body table,
  export, about) are collapsed rows, and nothing was removed.
- **Start Balance**: a large button after import. The guide does not start by itself. The button opens a requirements
  popup ("Set the masses first"; densities or masses, spin axis, hub, boundary, drive pin if any). Cancel (or Esc /
  outside click) closes it and leaves the model as it is. Continue starts a 5-step guide: rotor & counterweights →
  drive pin → spin axis → boundary → generate. Every step has "Skip guide — use all controls", which opens all the
  folds. The guide only drives the existing controls (role selects, pin pick / typed pin, axis presets and picks,
  Generate). After it finishes or is skipped, the button still reads "Start Balance".
- Tests: `test/ui-alpha8.test.mjs` (sort order, popover content and escaping) and `tools/ui-smoke-alpha8.cjs` (compact
  rows, sort, popovers, Start Balance / popup / guide / Skip on every step, boundary "region", all alpha.7 ids
  present, no CSP violations). The older smokes open the folds before driving the full control set. `ui-smoke-020` now
  reads role markers from the role selects, because the row badge moved into the popover.

## 0.2.0-alpha.7 — 2026-12-08 (alpha)

The four Lows (L21–L24) from the alpha.6 gate. The CAD-tolerance floor and the CAN'T RESOLVE label at the default
tolerance are unchanged (Steven accepted the ±4.82 g·mm floor on the NX file on 2026-12-08).
- **L21** exported names: `'` and `;` become `_` (`safeName` for the faceted STEP / STL names, `stepSafe` for the
  counterweight STEP product / header names). A name like `x');#1=FOO('` is valid STEP, but plain OCCT dropped that
  body. Tests read both STEP kinds back with OCCT; OCP check: every body survives.
- **L22** when |R| + U ≤ tol is not reached after the normal iterations, a 'pass' run keeps minimising |R| (up to
  `maxIter` more iterations, every one a candidate) and stops early once a contained candidate meets tol − U; a note
  says so. NX file, tol 4.9 (U 4.82): leftover 0.214 CAN'T RESOLVE → 0.0408 **PASS**. The CAN'T RESOLVE hint now depends on
  the cause: U ≥ tol → lower U or loosen tol (no "finer mesh" advice when the CAD floor sets U); U < tol → the leftover
  is too large, regenerate / loosen.
- **L23** tessellation ± perpendicular term = max(3 × ⊥ shift, ¼ × 3-D shift) (`MESH_UNC`), so it bounds the real
  error of a near-axisymmetric body. NX hub, fine mesh: ± 0.0090 → 0.050 g·mm vs measured error 0.0137 (OCP exact
  B-rep); import mesh ± 1.18 vs 0.237. Scroll-hub fixture: ± covers the measured error for the import mesh and five
  fine-mesh settings (unit test). The CAD floor is untouched.
- **L24** a Generate queued behind the fine hub re-mesh shows the generator card; its Cancel drops the queued run and the
  re-mesh carries on. Cancelling the re-mesh (or choosing Fast) still starts the queued run on the import mesh.
  Smoke 021 "Cancel stops the generator" passes in Chromium, Firefox and WebKit (the failing Firefox restore race in
  that smoke is also fixed).
- **L25** a Cancel in the few ms after the re-mesh ends (its deferred start was already scheduled) reported "cancelled"
  but the run started anyway. The deferred start now runs only if the queued job is still there (`gjob?.queued`).
  Smoke 020a6 cancels inside that gap (from a MutationObserver microtask on `#hjob`): without the guard the run starts
  ("generated in 1.7 s"), with it nothing starts.
- **L26** in Fast mode (coarse hub mesh ±) the CAD floor was reported as "setting" U (hint: "a finer mesh cannot lower
  it") although the mesh ± still added to it: NX file, Fast U 5.079 vs floor 4.82; Fine U 4.82 passes at tol 5.
  `floorSets` is now true only when the floor accounts for the whole total; otherwise the hint says a finer hub mesh
  (Hub mesh: Fine) lowers the ± toward the floor. The floor (±4.82) and the verdict (which reads the total) are unchanged.

## 0.2.0-alpha.6 — 2026-11-24 (alpha)

Fine hub mesh by default, plus the Lows L16–L20 from the alpha.4/alpha.5 gate.
- **Fine hub mesh (default).** When a body gets the Hub role it is re-meshed on its own (`src/hub-mesh.js`,
  `src/hub-worker.js`: STEP subset of that solid, 2 passes d = 2.5e-4 × bbox diagonal / 0.07 rad then d/4 and half
  the angle, never coarser than the import mesh, ≤ 2.5 M triangles, Richardson), in a worker with progress and
  Cancel; Cancel or a failure keeps the import mesh with a message and a *Re-mesh hub finely* button; Generate waits
  for a running re-mesh. *Hub mesh: Fast (coarse)* uses the import mesh; the choice is saved in the session
  (`balance.hubMesh`, schema-checked: anything but `fine` / `fast` is rejected with a note). Only vol / ± change (the
  display / contact geometry stays the import mesh); the session fingerprint uses the import volume.
  NX test file (local only): import 32.6 s, hub re-mesh 37 s (841k triangles, 0.006 mm) in Chromium.
- **Axis-aware ±.** The tessellation ± keeps the CG change as vectors; only the part perpendicular to the spin axis
  enters U. The CAD-tolerance floor stays isotropic and separate: the readout shows "hub ± X [mesh ± Y; set by the
  CAD-tolerance floor]" and CAN'T RESOLVE says when a finer mesh cannot help. NX test file: hub tessellation ±
  0.59 → 0.009 g·mm, but U stays 4.82 g·mm (floor 239 g × 0.02 mm + 0.04), so the default tolerances still read
  CAN'T RESOLVE (see README, *Fine hub mesh and the CAD-tolerance floor*).
- **L16** the generator says "touches the hub" only for a gap ≤ 0.001 cell; otherwise "seated on the hub within the
  contact tolerance: measured gap X mm ≤ tol" (the L14 rule), e.g. 0.084 mm ≤ 0.1 mm on the NX file.
- **L17** stop criterion |R| + U ≤ tol (U = hub + load input uncertainty). When U ≥ tol the generator minimises |R|
  (every iteration is a candidate) and says so. NX file: tol 6 → PASS (0.225 ± 4.82); pin case leftover 0.398 → 0.025.
- **L18** a candidate that is still not contained after enforcement is not accepted: grid nodes within 1.5 cells of the
  offending points are excluded and the piece retreats (kept connected to the hub; ≤ 6 rounds); a contained candidate
  always wins over a non-contained one. Edge-test budget of the containment check 4e6 → 3e7 (a large piece in the
  slotted drum was reported as "skipped"). Tester's 5 concave-slot cases (default, pin, pin-big, 0.5 mm cell, 4 mm
  cell) are all contained now (were 3 FAIL); fixture `test/fixtures/concave-slots-ap242.stp` (from Tester).
- **L19** faceted STEP: bodies are welded (quantized, 1e-7 × diagonal), collinear facets removed topologically,
  checked closed / oriented / positive volume; the hub is one closed FACETED_BREP (was 49 open shells in OCP), or a
  `_REFERENCE` open-shell surface model with a note if its mesh cannot be closed; the piece must be closed.
  **STEP REAL fix:** the number formatter stripped trailing zeros from exponents (−6.5e-11 → `-6.5E-1`), tilting a
  few facet planes; that is what made plain OCCT raise vertex tolerances to ~0.35 mm and move the volume by
  +0.27 % / −0.50 %. Now, with plain OCCT (`tools/ocp-step-check.py`): one solid and one closed shell per body, all
  vertex tolerances 1e-7 mm, OCCT volume = facet volume to ≤ 1e-14 relative (concave fixture and NX file, hub + piece).
  The tools STEP export (`step-export.js`) used the same formatter and is fixed too.
- **L20** STEP strings: apostrophes and backslashes doubled, non-ASCII as `\X2\…\X0\`, length-limited; FILE_NAME /
  FILE_DESCRIPTION escaped.
- Tests: 110 Node tests (108 pass, 2 optional OCP checks skipped): `test/finehub020a6.test.mjs` (6) and
  `test/fixes020a6.test.mjs` (10, incl. the 5 slot cases); `tools/ui-smoke-020a6.cjs` (Playwright, 19 checks: re-mesh
  job, Cancel / retry, Fast ⇄ Fine, session save / restore / rejection, Generate queued, L16 label, L19 export, CAD
  floor breakdown).

## 0.2.0-alpha.5 — 2026-11-24 (alpha)

Slice 3: export of the generated counterweight and STL import (re-import for check mode).
- **Export** (section 2c, worker with progress and Cancel, blob-URL downloads): binary STL (default) or ASCII STL, and
  STEP AP214 (AUTOMOTIVE_DESIGN) as a **faceted** solid — FACETED_BREP of planar FACE_SURFACEs with triangular
  POLY_LOOPs (the form shown to re-import with exact volume in the app's own occt-import-js reader — in plain OCCT a number-format bug moved the volume by +0.27 % / −0.50 %, fixed in alpha.6; not FACE + POLY_LOOP, not TESSELLATED_SOLID), mm, absolute
  model coordinates, product / body `Generated_CW`, density as a per-product measure. Optional *with hub*: hub
  tessellation + piece as two separate bodies in one STEP. Zero-area facets are left out of the STEP (counted).
- **STL import**: binary and ASCII, size (256 MB) and triangle (5 M) guards, finite / |x| ≤ 1e7 mm coordinates, parsed,
  welded, closure-checked and measured in `src/stl-worker.js`; *STL units* mm (default) / cm / m / inch. The body
  becomes a Counterweight (existing) with the added-material density (density source `added material`, allowed by the
  session schema); open / non-manifold STLs are warned, inside-out ones flipped; a warning if the generated piece is
  still present (both would count).
- **Faceted STEP import**: a FACETED_BREP-only file without curved surfaces is read in one pass (its mesh is the exact
  solid, ± 0), e.g. 18k triangles in ~9 s instead of four passes.
- **About** section: STEP export is faceted (planar triangles, not B-spline surfaces); NX imports it as a faceted or
  sewn solid.
- Small fixes: the generated-piece readout says "Piece *Generated CW*" (was "Generated *Generated CW*").
- Hardening: export / STL names are printable ASCII (`safeName`), STL names and errors are escaped in cards, no
  inline scripts or styles; blob downloads and the two new module workers (`stl-worker`, `export-worker`, from 'self')
  run under the unchanged CSP with no violations.
- Tests: 94 Node tests (92 pass, 2 optional OCP checks skipped), new `test/export024.test.mjs` (6): faceted STEP round
  trip of a generated piece (volume, mass via the written density, CG; ≤ 1e-6 / 1e-4 mm), hub + piece as two bodies,
  STL binary / ASCII round trip and units, STL guards, planar-faceted detection, session density source;
  `tools/ui-smoke-024.cjs` (Playwright, 20 checks, also run locally on the NX test file: export → re-import → check
  mode PASS for STL and STEP with a check-mode tolerance above that file's ± — `CHKTOL=6`, as its residual is
  0.0095 ± 5.08 g·mm; the generator verdict there is CAN'T RESOLVE at the default 0.0795 g·mm, M10; nothing derived
  from that file is committed). The generator's containment step (alpha.4) replaces the parked chord snapping:
  measured protrusion 0 mm on that file (alpha.3 dip ≤ 0.161 mm).

## 0.2.0-alpha.4 — 2026-11-24 (alpha)

Fix build for the alpha.3 gate (NO-GO: M10, M11, L12–L15). The STL / faceted-STEP export moves to 0.2.0-alpha.5.
- **M10 — residual uncertainty.** The hub, orbiting-load and counterweight mass-property ± are propagated into a
  residual ± U (worst case: |m|·δc + |U|·δV per body; the generated piece's own mesh is exact). Verdict, in check mode
  and for the generated piece alike: **PASS** only if |R| + U ≤ tol, **FAIL** if |R| − U > tol, otherwise
  **CAN'T RESOLVE** ("residual X ± U g·mm exceeds tolerance resolution", with a finer-mesh / looser-tolerance hint and
  the smallest tolerance that would resolve it). The residual is shown as "X ± U" everywhere; the generator's
  default-tolerance line warns when the tolerance is below the uncertainty. (On a real NX file with a 0.020 mm CG ±
  the default 0.2 % tolerance now reads CAN'T RESOLVE instead of a false PASS.)
- **M11 — containment is part of the generator.** After smoothing, vertices outside the Boundary or within the
  margin (= the boundary mesh deflection) are put on the boundary minus the margin; edges whose midpoint is outside
  or that cross a boundary triangle are split there (mesh stays closed), ends of chords that still cross go further
  in (2×, 4×… the margin, ≤ ¼ cell), repeated up to 8 passes. The result is then verified with **the same function
  as Check containment** (`checkBody` in `src/contain.js`, edge-crossing test included) in world coordinates at the
  Check tolerance, with a measured max protrusion (every vertex, samples along near-surface and crossing edges). If
  it still fails, the result is **FAIL** with the count, crossings and max protrusion, and the outside points are
  marked red in 3-D; a containment failure blocks PASS in check mode too. Generator readout and Check containment
  now agree.
- **L12** — the session's assembly CG is schema-checked (bad centre / mass / body list → "invalid assembly CG
  ignored", never throws); session restore is atomic: the new state is built on copies first, then committed, and a
  failing commit rolls back to the previous state.
- **L13** — a piece restored from a session is re-verified in the worker (containment and hub contact with the same
  functions; verdict and tolerance recomputed from the current inputs); the stored summary is not trusted.
- **L14** — hub contact is judged within the hub mesh deflection + 1.5 × the margin (capped at 0.1 cell), not 0.5 mm;
  the measured closest distance is shown.
- **L15** — the worker also builds the view buffers (Float32 positions, normals) and the piece's mass properties and
  transfers them; the view adds / removes just that body; the DOM refresh is deferred a frame. Long Tasks observer in
  the smoke: no task ≥ 50 ms of app work during generate, render, restore or re-verify (render loop paused, as
  SwiftShader frames are ~50 ms each in headless Chromium).
- **Performance** (needed for M11 on large CAD meshes): a 3-D triangle grid for nearest-point / segment / edge
  crossing queries, projection grids that grow with the mesh, a scalar ray-parity loop, and the containment step run
  only on candidate meshes. On a 62k-triangle NX boundary: default case 1.8 s, pin case 5.3 s in Chromium.
- Tests: 88 Node tests (86 pass, 2 optional OCP checks skipped), new `test/fixes020a4.test.mjs` (9): M10 verdicts and
  check mode, M11 pin and defaults cases on a star-shaped (re-entrant) Boundary checked independently with the Check
  function, M11 without enforcement reported as not contained (readout == Check), L14, L13 (moved / scaled mesh
  caught, stored summary cleaned), L12 (incl. the malicious fixture), L15 view buffers, 3-D grid queries vs brute
  force. New `tools/ui-smoke-020a4.cjs` (18 checks): ± U, CAN'T RESOLVE / FAIL / PASS around the tolerance,
  generator vs Check containment agreement, hub contact, a tampered session piece → outside / FAIL / red marks /
  check-mode PASS blocked, invalid assembly CG, malicious fixture, long tasks. ui-smoke-020/020a2/021 pass unchanged.

## 0.2.0-alpha.3 — 2026-11-24 (alpha)

Slice 2: the counterweight generator and the axial band. Static balance only; no export of the piece yet (slice 3).
- **Axial band** (section 2c): *auto* = the hub's axial extent next to the drive pin (hub geometry within ±30° of the
  pin angle; the hub's full axial extent without a pin), *planar face + thickness* (pick a face square to the axis;
  the sign of the thickness picks the side), or *typed start / end* (mm along the axis from the axis point). Shown as
  translucent slab planes in the view and passed to `correctionTarget({ constraints: { axialBand } })`.
- **Generator** (worker with progress and Cancel): voxelizes the allowed region (inside the Boundary, outside the
  Hub, inside the band) at an adjustable cell size (default from the boundary size, 1-2-5 steps; a 2.5M-node guard
  raises it with a note), then grows ONE 6-connected piece from the best allowed cell next to the hub, always adding
  the frontier cell with the largest lever along the needed-correction direction (bridges cost mass), and refines at
  the margin (add / remove a removable cell, keeping hub contact and connectivity) until the leftover is under the
  tolerance — this also removes the angle error. Default tolerance: the check-mode tolerance (g·mm, or G grade at the
  RPM for the hub mass), else 0.2 % of the needed correction.
- **Surface**: marching tetrahedra (consistent 6-tet split, closed and manifold), vertices placed exactly on the hub
  surface, boundary surface or band planes where the piece meets them; light Taubin (λ/μ, volume-preserving)
  smoothing of the free vertices only, with any vertex that would leave the region put back. Exact mass properties
  from the final mesh with the added material; if the leftover after meshing is over tolerance the voxel target is
  corrected and the piece re-meshed (up to 8 iterations; the count is shown).
- **Readout**: mass, volume, CG, m·r and angle, angle from the pin, leftover hub + load + piece with PASS / FAIL, cell
  count, iterations, triangles, pieces, closure, hub contact (or the gap), vertices outside the boundary / inside the
  hub / outside the band, and the facet-chord dip at concave boundary corners. The piece is shown magenta, counts as
  a Counterweight in check mode (and *Check containment*), and gets a row in the NX body table. *Remove generated*
  deletes it; changing any input marks it stale.
- **Sessions** store the generated mesh (base64, ≤ 8 MB; larger pieces are noted as "regenerate"), the band and the
  generator settings; earlier sessions still load.
- **Hardening (as alpha.2)**: every restored generator field is schema-checked (`cleanBand`, `cleanGenSettings`,
  `cleanGenMeta` in `src/session-schema.js`): band mode allowlist, finite face point / non-zero normal, numeric
  thickness / start / end; cell 1e-4–1e4 mm and tolerance > 0; the stored summary keeps only known numeric / vector
  fields, ≤ 10 notes of ≤ 300 chars and the input key. The generated mesh must be valid base64 under the size cap,
  decode to whole finite vertices (|x| ≤ 1e7 mm) and in-range triangle indices, with a checked density; its name must
  match `Generated CW [n]` and its material a preset id. Anything else is dropped and counted in a session card (a bad
  mesh becomes "regenerate"). All data text in the readout is escaped; the worker loads from 'self' and no inline
  scripts or styles are added, so the alpha.2 CSP is unchanged.
- Tests: 79 Node tests (77 pass, 2 optional OCP checks skipped; corrected in alpha.4 — this entry said 81), new: synthetic hub + boundary ring (leftover under
  tolerance, one closed piece touching the hub, inside boundary and band, opposite the needed angle, mass within 15 %
  of the lightest annular sector), tilted axis + typed band, Cancel and error cases, cell guard, column / segment
  helpers, band modes and session round trip, generated-mesh session packing and default tolerance, schema checks on every generator session field (incl. the
  malicious-session fixture, which now also carries generator payloads); `tools/ui-smoke-021.cjs` (Playwright, 24
  checks) and one more check in `tools/ui-smoke-020a2.cjs` (19 checks, of which 18 passed at alpha.3: the malicious-session
  assembly-CG case failed — L12, fixed in alpha.4; the malicious generator fields are rejected and shown as text, no
  script runs, no CSP violation).

## 0.2.0-alpha.2 — 2026-11-24 (alpha)

Fix release for the c8cc29d (alpha.1) gate. The counterweight generator moves to 0.2.0-alpha.3.
- **H4 — session files can no longer run script.** Every restored field is schema-checked (`src/session-schema.js`):
  body `rho` (finite, 0–1e5 kg/m³), `src` (allowlist), `on` (boolean), `mat` (preset ids), `role` (string, then
  the role rules); tools are rebuilt from checked fields only (known kind, name ≤ 80 chars, role allowlist, finite
  numbers, `free` bounds as finite pairs on known parameters, prism `pts` as ≤ 2000 finite pairs); pin radius and the
  assembly CG must be finite numbers. Rejected fields are dropped (current values or defaults stay) and counted in a
  session card. The sinks the gate found (`src`, ρ, free bounds, prism points, tool kind) are escaped, and a strict
  Content-Security-Policy meta is added (`default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self';
  style-src 'self'`; no `unsafe-inline` / `unsafe-eval`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`).
  This was in every version since 0.1.0.
- **M7** — an orbiting-load body that becomes Hub or Boundary (or is gone) clears the load (status line says so), so
  the maths always matches the selector; `balanceState` also ignores such a load.
- **M8** — a picked drive pin stays geometry (axis point + direction): the e / ∠ boxes and the pin message are refreshed
  on every update, so they follow axis changes. Editing e or ∠ of a picked pin moves the pin about the spin axis
  (an unchanged box keeps the current value; the tilt is kept) instead of turning it into a typed pin with a stale e.
- **M9** — the containment edge-crossing test uses the same touching tolerance: a crossing needs the edge's ends on
  opposite sides of a boundary triangle by more than the tolerance. A counterweight whose OD sits on a curved bore
  (or is proud by less than the tolerance) is now inside; genuine crossings through a concave boundary are still caught.
- **L8** — a G-grade tolerance without an RPM says "enter an RPM to grade against G…".
- **L9** — files declaring a modelling uncertainty δ ≥ 0.01 mm floor every per-body ± at 0.01·δ/mm relative volume and
  0.2·δ CG (1e-3 and 20 µm at δ = 0.1 mm, covering the 9e-4 / 16 µm seen on the NX test file vs OCP) and mark it "≥".
- **L10** — no "-0.0000" in the body table.
- **L11** — the panel width follows the window (clamp 360–600 px, 34 vw; drag its edge to widen), and Role and Material
  share one column in the body list, so it fits at 470 px and an 800 px window keeps a 440 px view.
- Tests: 73 Node tests (71 pass, 2 optional OCP checks skipped), new `test/fixes020a2.test.mjs` (schema incl. the
  malicious-session fixture `test/fixtures/malicious-session.json`, picked-pin geometry, touching containment on a
  curved bore plus a real concave crossing, CAD floor); `tools/ui-smoke-020a2.cjs` (Playwright, 18 checks: CSP with
  import / WASM / workers, malicious session, M7, M8, L8, L10, L11, no CSP violations).

## 0.2.0-alpha.1 — 2026-11-24 (alpha)

Slice 1 of the counterweight generator: set-up, static readout and check mode. No material is generated yet.
- **Body roles**: Hub (exactly one), Boundary (exactly one, not a union), Counterweight (existing; one or more) and
  Ignore, with list badges / row markers and 3-D looks (hub teal, boundary see-through ghost that does not block
  picks, counterweight orange, ignore faded). Picking a new Hub or Boundary clears the old one. No keep-out role in
  v0.2.0. Boundary and Ignore bodies are left out of the section-2 residuals.
- **Materials**: Steel 7.85 and tungsten heavy alloy 17.0 / 17.6 / 18.0 / 18.5 g/cc presets per body, custom density;
  *Added material* (defaults to the hub's, stored for slice 2).
- **Spin axis as point + vector**, reusing the 0.1.x axis tools (typed point / direction with the M2 commit rule,
  cylinder, circular edge, two points, presets) plus a planar-face normal, a point picked on the model and a point
  snapped to the CG of the selection. Cylinder fits fall back to a mesh-region fit without B-rep face ids. The axis
  is drawn as a rod through the model with an arrow and a point marker.
- **Static readout**: hub |U| g·mm and angle (frame and zero reference shown), CG offset = perpendicular distance
  from the CG to the axis line, optional RPM → ISO 1940 G (achieved, nearest, finest met).
- **Drive pin** pick (cylinder-axis fit; > 0.5° off parallel warns and is projected parallel), orbit radius e and
  angle, typed fallback. **Orbiting load** at the pin from a body (Ignore allowed) or a typed mass; readout shows hub,
  load, total and the needed counterweight vector.
- **Check mode**: counterweight contribution, residual, % corrected, ISO grade of the residual, PASS / FAIL against a
  g·mm or G-grade tolerance, counterweight angle from the pin, over / under ratio with colour, separate angle-error
  flag, and a containment check in a worker with Cancel (ray-parity point-in-mesh, majority of X/Y/Z rays with a
  top-left tie rule for edge hits, plus an edge-crossing test); outside vertices are marked red.
- **Solver API hook** for slices 2+: `correctionTarget({ parts, points, axis, planes, constraints: { axialBand } })`.
- **Mesh accuracy (held fix from the NX STEP diagnosis)**: per-body mesh budgets (each body's deflection from its own
  size; only bodies over the per-body budget are coarsened; STEP subsets per mesh group), a calibration probe for the
  triangle prediction, honest uncertainty (max of the Richardson and pass-to-pass change; coarsened bodies flagged
  "≥"), an info card for a loose declared modelling uncertainty, and body names from `MANIFOLD_SOLID_BREP`
  (else "Body n"). The import worker and its Cancel button are unchanged.
- **Body table** for NX Measure Bodies (volume 0.001 mm³, CG 0.0001 mm from the model origin, density g/cc, mesh ±)
  with *Copy table* (TSV with header).
- Sessions save roles, materials, the added material, pin, load, RPM and tolerance; 0.1.x sessions still load.
- Faceted STEP (FACETED_BREP with planar FACE_SURFACE + POLY_LOOP) re-imports exactly (new fixture), for the slice-3
  export. A FACE (not FACE_SURFACE) with POLY_LOOP imports no body, and AP242 TESSELLATED_SOLID does not read in the
  vendored occt-import-js.
- Tests: 66 Node tests (64 pass, 2 optional OCP checks skipped) incl. roles, materials, line distance, direction
  normalisation, static imbalance, ISO grades, cylinder fit, pin e / angle, orbiting load, check mode, containment,
  per-body budgets, names and sessions; `tools/ui-smoke-020.cjs` (Playwright, 36 checks).


## 0.1.8-alpha — 2026-11-13

- **Fix (High, H3):** a session exported while the assembly CG was stale no longer restores that CG as current.
  A restored CG is current only if the saved CG was not stale *and* every saved body matches exactly with the
  same body count. A missing `stale` flag in an older session is treated as stale. In every other case the
  numbers are kept but marked stale, or dropped, and a notice is shown. `touchCG` / load completion still cannot
  clear the flag; only a successful *Calculate CG* does.
- Export writes `assemblyCG.stale` (and the CSV stale row) from the live flag, including after a density,
  selection or body-set change made after *Calculate CG*. Re-export after restore round-trips the flag.
- An extra hole found in the restore sweep: a same-count body-set change (for example a `REMOVE_` twin in
  place of a positive body) could previously look like an exact match because the CG subset still mapped and
  the counts were equal. The whole session body list must now match for the CG to be current.
- Tests: generated 48-case restore/stale matrix (saved current / stale / legacy × same or other file × body
  count changed or not × `REMOVE_` twin or not × density edit or not), plus the Tester case D repro and
  truthful-export checks (48 Node tests incl. the optional OCP check). `tools/ui-smoke.cjs` covers a headed
  subset: current same-file restore, stale-after-density restore, a legacy session with no flag, and an
  other-file drop.


## 0.1.7-alpha — 2026-11-13

- **Fix (High, H2):** finishing a file load no longer clears a stale assembly-CG flag. `touchCG()` can only *set*
  stale (via `holdStale`); only a successful *Calculate CG* clears it. A session restore keeps the saved CG
  numbers only on an exact full match of every saved body (and the same body count). Anything else drops the
  values and the marker, leaves the result stale, keeps any partial selection, and shows a notice — so a CG
  saved from a different file cannot appear as current.
- **Fix (Medium, M6):** session matching treats `REMOVE_*` status (the mass sign) as a hard key, so a body is
  never paired with its removal counterpart even when the volume and bbox are identical. The base name (without
  a ` #n` suffix) is also a hard key when it is unique on both sides; the volume + bbox fingerprint only decides
  among same-name, same-sign candidates. A changed body count leaves unmatched bodies untouched and the CG
  dropped/stale, with a notice.
- Tests: mismatched restore + load completion stays stale; a cross-file session drops the CG; a `REMOVE_` twin
  is not matched; add/remove a body leaves the CG stale; a unique base name blocks a fingerprint match to a
  different name (45 Node tests incl. the optional OCP check).


## 0.1.6-alpha — 2026-11-13

- **Fix (Medium, M3):** the gold assembly-CG marker, the RGB origin arrows and the dashed origin-to-CG line
  were hidden by the (transparent) body meshes; only the DOM labels showed through. They now render in an
  overlay pass after a depth clear (`depthTest`/`depthWrite` off, `transparent`, high `renderOrder`), so they
  stay a constant size on screen and draw on top of the parts.
- **Fix (Medium, M4):** session restore no longer matches bodies by name alone. Densities, on/off flags and the
  saved assembly-CG selection are keyed by body index plus a volume + bbox fingerprint (relative tolerance
  1e-3); the name is only a hint when fingerprints collide. If a body is ambiguous or does not match, it is
  left untouched, the CG is marked stale, and a notice is shown. 0.1.x sessions with unique names still load.
- **L7:** duplicate display names (e.g. a single-product NX file whose solids all inherit the file name) are
  numbered `name #1`…`#n`. Unique names are unchanged. The same names are used in the list, exports and session.
- Tests: unique-name suffixes; fingerprint match with duplicate names, a reordered set, a mismatch, identical
  twins and a legacy name-only session (40 Node tests incl. the optional OCP check); `tools/ui-smoke.cjs`
  checks the overlay material flags and that gold / RGB marker pixels are visible.


## 0.1.5-alpha — 2026-11-13

- **Assembly CG**: *Calculate CG* next to the body list computes the mass-weighted combined centre of gravity of
  the bodies currently selected on the left (each body's density and mass; `REMOVE_*` bodies count as negative
  mass). Multi-select: Ctrl/⌘-click to add or remove a body, Shift-click a range (click still selects one;
  Esc / empty space clears). The readout shows X, Y, Z in mm from the WCS origin (0, 0, 0), the total mass (g)
  and how many bodies were included. A gold sphere + crosshair with a constant-size "CG" label (drawn through
  geometry) marks the point in the 3-D view, distinct from the red residual CoM ball. The readout still works
  when WebGL is unavailable.
  - No bodies selected, or net mass zero/negative: an inline message, no marker.
  - **Stale handling:** the result and marker stay visible after a calculation. If the selection, a density, or
    the body set then changes, both are marked stale until *Calculate CG* is clicked again (they are not
    recalculated automatically).
  - The result is written to the JSON (`assemblyCG`) and CSV exports and restored from a session (selection is
    recovered by body name; the result is marked stale if the current bodies do not match).
- **Model-space origin** at (0, 0, 0): small X/Y/Z axes in red/green/blue with a constant-size "Origin 0,0,0"
  label, drawn through geometry. Separate from the lower-left WCS triad and from the gold assembly-CG marker.
  A dashed line is drawn from the origin to the CG while a CG result is shown.
- Tests: combined CoM vs closed form and OpenCascade `BRepGProp` on fixture `cg-assembly.stp` (includes a
  `REMOVE_*` body and a subset selection) (33 Node tests incl. the optional OCP check); `tools/ui-smoke.cjs`
  covers Calculate CG, the marker, the no-selection message, stale handling, the origin marker, and JSON/CSV/session.


## 0.1.4-alpha — 2026-11-13

- **Fix (Medium, M2):** typing the spin-axis direction one field at a time no longer changes the axis.
  Previously every change on the direction boxes normalised the (still incomplete) vector and wrote all three
  fields back, so a unit vector entered as 0.40558, −0.40558, 0.81915 became (0.36047, −0.38899, 0.84779),
  4.3° off, and residuals were wrong (|U| 274.6 instead of 108 on the QA tilted two-body case). The boxes now
  keep the values as typed; the direction is normalised only internally (on change, blur or Enter, and before
  computing). A zero or non-numeric entry shows an inline error and keeps the last valid axis. Presets, picks
  and session restore still fill the boxes. A read-only unit-vector readout is shown next to the fields.
  JSON/CSV axis output and session reload are unchanged.
- Tests: field-by-field QA repro (raw values kept, |U| ≈ 108 vs the previous 274.6) (29 Node tests incl. the
  optional OCP check); `tools/ui-smoke.cjs` covers the same path, the unit readout, and a non-numeric rejection.

## 0.1.3-alpha — 2026-11-13

- **User-defined spin axis**: point + direction, typed (normalised, zero rejected) or picked in the 3-D view from a
  cylindrical face (least-squares cylinder: normals' null space + circle fit), a circular edge loop (plane + circle
  fit) or two points; poor fits are rejected with a message. Presets (X/Y/Z, principal axis) set the same axis
  object. Residuals, two-plane readout and optimiser use it; u/v/w is derived deterministically; axial positions are
  measured along w from the axis point; new tools are placed on the axis. Drawn as line + arrow through the point.
  Point, direction, source and u/v/w are in the JSON/CSV export and the session (0.1.x sessions still load).
  Principal-axis directions now use the fixed sign rule (largest component positive), so u/v may flip vs 0.1.2.
- **WCS triad** (X/Y/Z red/green/blue, labelled) in a lower-left inset that follows the camera; crisp on HiDPI and
  after resize / zoom.
- **Body selection** synced between the list and the 3-D view (raycast), highlight, scroll-into-view, Esc / empty
  click deselects; orbit drags (> 5 px) are not clicks.
- **L5**: "mesh coarsened" / fast-fallback is a warning only if the estimated error matters (relative volume
  > 1e-4 or CoM > 1 µm for any body), otherwise a quiet info card. Fast mode gets a rough probe-based uncertainty.
- **L6**: ⚠ "unreliable" only when the mesh does not close — volume closure `|ΣA|·(D/2)/(3|V|)` > 1e-4 — or > 5 % of
  edges are open/non-manifold; isolated bad edges get a quiet ⓘ.
- Without WebGL the app keeps working (error card; no 3-D view) instead of failing to start.
- Tests: tilted-axis invariance, cylinder/loop fits and rejections, optimiser about a tilted axis, closure check,
  error-gated notes (28 Node tests incl. the optional OCP check); `tools/ui-smoke.cjs` headed UI smoke; both browser scripts
  can run installed Microsoft Edge (`BROWSERS=msedge`). Synthetic fixture `tilted-rotor.stp`.

## 0.1.2-alpha — 2026-11-13

- **Renamed** to **Rotating Assembly Balancer** (repo `rotating-assembly-balancer`; the old
  `compressor-balancer` Pages URL no longer serves the app). Description is generic, e-compressors are one example.
- **Fix (High): importing a STEP file froze the page and the tab crashed** on real-world parts (Edge/Chrome, also
  reproduced in WebKit). Root cause: accurate mode meshed every file twice, synchronously on the main thread, with
  fixed fine tessellation settings (bbox ratio 1e-4 / 2.5e-5, 0.02 / 0.01 rad). Filleted parts produced 1.5M–12M
  triangles and needed 100–600+ s and up to 2.6 GB (a 135 KB, 40-face shaft: 1.49M triangles / 106 s for pass 1).
  The 0.1.x fixtures have ≤ 20 simple faces, so tests and headless smoke runs never hit it.
  - Import, tessellation, density and mass properties now run in a module Web Worker (one per file, terminated
    afterwards to free the WASM heap; WASM compiled once). Progress, Cancel, 180 s timeout with an error card.
  - Tessellation budget: deflection relative to the bbox diagonal (clamped), triangle prediction from a probe pass,
    1.2M total / 600k per body; coarsens or falls back to fast mode with a warning card.
  - Faster closed-mesh check (numeric edge keys).
- Tests: clamp/budget/prediction, fast fallback, import-pipeline accuracy (21 Node tests + optional OCP);
  `tools/browser-smoke.cjs` Playwright responsiveness check for Chromium and WebKit.

## 0.1.1-alpha — 2026-11-13

Fixes from the 0.1.0-alpha release gate (QA GATE-69afba1).

- **M1:** a STEP density now applies only to the body whose product it belongs to. Previously, when a file
  carried density for some products only, every other body took that density (tagged *STEP*), giving wrong mass
  and residuals (QA repro: shaft 32.57 g instead of 94.70 g). A file-wide density is used only if no record
  matches any body and the file has a single value (tag *STEP (file)*); otherwise the default applies.
- **L1:** for spin axis X, Y or a principal axis, residuals are labelled u/v (frame components) with the world
  basis shown; JSON/CSV exports carry the component names and basis. Axis +Z keeps x/y.
- **L2:** editing a body's density updates its source tag to *user* immediately.
- **L3:** removal tools are flagged (`removal` in JSON/CSV) and `REMOVE_*` solids re-imported from STEP count as
  negative mass.
- Tests: QA partial-density repro, mixed-density fixture, frame labels, removal STEP round trip (17 + 1 optional).

## 0.1.0-alpha — 2026-11-13

- STEP (AP214/AP242) drag-and-drop import via occt-import-js 0.0.23 (WASM, lazy-loaded); three.js 0.187.0 viewer.
- Exact mesh mass properties (signed tetrahedra) with two-pass Richardson extrapolation and per-body uncertainty;
  open-mesh warning; density read from STEP when present, per-body override, material presets.
- Spin axis X/Y/Z or a body's principal axis; static imbalance U (g·mm), couple C (g·mm², ∫xz/∫yz dm), e (µm),
  equivalent two-plane residuals; CoM / axis / imbalance arrows in 3D.
- Parametric tools: annular sector, cylinder/tube, extruded polygon; add or remove material; closed-form mass properties.
- Nelder–Mead optimiser with box bounds (sin transform), deterministic multi-start, mass penalty.
- Export: session JSON, CSV, AP214 STEP of tools (validated by occt-import-js re-import and OpenCascade BRepCheck/BRepGProp).
