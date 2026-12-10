# Rotating Assembly Balancer

Client-side (no backend) web app for mass properties and **two-plane balancing** of rotating assemblies —
rotors, shafts, crank/eccentric parts, counterweights, swing links. Electric automotive AC-compressor rotating
assemblies (rotor, shaft, scroll/swash parts) are one example.
Drop STEP solids in, pick the spin axis, add parametric counterweights, let the optimiser drive the residual
static and couple imbalance to ~0, and export the suggested geometry as STEP or a parameter list.

Plain ES modules, no framework, no build step. Files never leave the browser.

## Usage

1. Open the page (GitHub Pages, or any static server: `python3 -m http.server` in the repo root — opening
   `index.html` via `file://` does not work because browsers block module/WASM loads there).
2. **Import**: drop one or more `.stp/.step` files (or click *browse*). Each solid body becomes a row.
   Duplicate display names (common when a STEP file has one product and several solids) are shown as
   `name #1`…`#n`; unique names are left as they are.
   - Density is taken from the STEP file when a density record belongs to that body's product (tag *STEP*). A
     file-wide value is used only if no record matches any body and the file has a single density (tag
     *STEP (file)*). Otherwise the *Default* preset
     (steel 7850, aluminium 2700, cast iron 7200, copper 8900 kg/m³). Edit any body's ρ directly (tag *user*).
   - *Mass props*: **accurate (2-pass)** (default) tessellates twice and extrapolates (see accuracy below) and
     shows a per-body CoM uncertainty estimate; **fast** is a single pass.
   - Import runs in a Web Worker (the page stays responsive) with a progress line, **Cancel**, and a 180 s timeout.
     Tessellation is budgeted: deflection is relative to the bounding-box diagonal (clamped 1e-4…1 mm), a cheap
     probe pass predicts the triangle count, and the mesh is coarsened to stay within 1.2M triangles in total and
     600k per body. If the refined accurate pass would not fit, the import falls back to fast mode. Either case is a
     yellow warning card only if the estimated error matters — relative volume error > 1e-4 or CoM uncertainty
     > 1 µm for any body (1 µm of CoM is 1 g·mm of static imbalance per kg; G2.5 at 10 000 rpm allows e ≈ 2.4 µm);
     otherwise a quiet grey info card with the estimate.
   - ⚠ next to a body means its mesh does not close: the signed volume depends on the origin by more than 1e-4
     (relative, for a half-diagonal shift: `|ΣA|·(D/2)/(3|V|)`, ΣA = vector area of the mesh) or more than 5 % of its
     edges are open/non-manifold (sheet body / bad export) — mass properties unreliable. A few bad edges that do
     not change the volume (T-junctions, duplicated seam nodes, slivers) only get a quiet ⓘ.
   - Click a row (or the body in the 3-D view) to select and highlight it; **Ctrl/⌘-click** adds or removes a body,
     **Shift-click** selects a range; Esc or a click on empty space deselects. Orbit drags are not clicks
     (> 5 px pointer travel).
   - Untick a body to exclude it from residuals and the 3-D view (e.g. housings that do not rotate).
   - **Calculate CG** computes the mass-weighted combined centre of gravity of the *selected* bodies (not the
     visibility ticks), using each body's density and mass. `REMOVE_*` solids count as negative mass, the same
     way as the residual mass properties. The readout is X, Y, Z in mm from the WCS origin (0, 0, 0), plus total
     mass (g) and the number of bodies. A gold sphere and crosshair with a constant-size "CG" label (drawn through
     geometry, stays the same size when you zoom or orbit) marks the point; it is distinct from the red residual
     CoM ball of the enabled bodies + tools. The numbers still appear if the 3-D view is unavailable.
     An inline message is shown if nothing is selected or the net mass is zero or negative. The result is **not**
     recalculated automatically: if the selection, a density, or the body set changes, the readout and marker are
     marked *stale* until you click *Calculate CG* again. Loading a file or session never clears that flag — only
     a successful *Calculate CG* does. The result is included in the JSON and CSV exports and in a saved session
     (the `stale` flag is written truthfully, including after a later density, selection or body-set change).
     On reload, bodies are matched by sign (`REMOVE_*` vs a positive body), by unique base name (the name without
     a ` #n` suffix), and otherwise by volume + bbox fingerprint among same-name, same-sign candidates. The saved
     CG is restored as current only if it was not stale when exported (a missing flag in an older session is
     treated as stale) and every saved body matches exactly with the same body count. Otherwise the numbers are
     kept but marked stale, or dropped, and a notice is shown. Unmatched bodies are left untouched.
3. **Spin axis** = a **point + direction** (world mm). Set it by
   - a preset: world X/Y/Z through the point (default Z through 0,0,0), or a body's principal axis (the
     eigenvector whose principal moment is most distinct, i.e. the symmetry axis of a shaft/rotor, through its CoM);
   - typing point and direction (normalised internally; the boxes keep the values as typed; a zero or non-numeric vector is rejected and the last valid axis is kept);
   - picking in the 3-D view: **cylinder** (click a cylindrical face: its facet normals' null space gives the axis,
     a circle fit the radius and position; the axis point is the foot of the clicked point), **circle edge** (click a
     face next to a circular edge — hole, boss, planar circular face, end of a torus fillet: the face's boundary loop
     nearest the click is fitted with a plane + circle; centre = axis point), or **2 points**. Poor fits are rejected
     with a message (RMS > 1 % of r, non-planar loop, loop with a gap > 60°, flat/conical/freeform faces).
   The axis is drawn as a black line with an arrow head (+w) and a dot at the axis point. Static/couple residuals,
   the two-plane readout and the optimiser all use it; axial positions (plane A/B, new tools) are measured along w
   from the axis point. New tools are placed on the axis (local z = w). For world Z the residuals are labelled x/y
   (world X/Y). Otherwise they are labelled **u/v**: components along u, v (⊥ w, u × v = w), derived
   deterministically from the direction, shown under the table and written with the point and direction to the
   JSON/CSV exports and the session (e.g. axis X: u = −Z, v = +Y). Picked and principal directions use a fixed sign
   (largest component positive). The triad in the lower-left corner shows the world X/Y/Z axes.
   - **Static U = m·e** (g·mm): first mass moment perpendicular to the axis. Goal ≈ (0, 0).
   - **Couple C** (g·mm²): products of inertia ∫x·z dm, ∫y·z dm (i.e. −I<sub>xz</sub>, −I<sub>yz</sub>) about the axial
     plane through the CoM. Goal ≈ (0, 0). With U = 0 the axis is a principal axis (dynamically balanced).
   - e = |U|/m (µm) for comparison with ISO 21940-11 (ex-1940) grades, and the equivalent two-plane residuals at
     the axial ends of the parts (plane A / B, g·mm).
   - 3D view: red ball = residual CoM of the enabled bodies + tools, black line = spin axis, red arrow = static
     imbalance direction, blue arrows = couple (as an opposed pair at two planes). Arrow length is log-scaled;
     arrows disappear when the residual is ~0. A small RGB (X/Y/Z) triad with an "Origin 0,0,0" label sits at the
     model-space origin, constant size on screen and drawn through geometry (an overlay pass, so the markers
     stay visible inside a part); it is separate from the lower-left WCS inset triad and from the gold
     assembly-CG marker. A dashed line runs from the origin to the assembly CG while one is shown.
4. **Correction tools**: *Sector* (annular sector: ri, ro, start angle a0, sweep), *Cylinder* (r, optional bore ri),
   *Profile* (extruded polygon, local `x,y; x,y; …` in mm, with a scale). All are extruded along their local +Z by h,
   rotated by rx→ry→rz (R = Rz·Ry·Rx, degrees) and placed at x, y, z. Each tool has its own ρ, a role
   (counterweight / swinglink, colour only) and add / **remove** (material removal, e.g. drilling — negative mass).
   Tool mass properties are **closed-form exact** (Green's theorem on the profile × extrusion).
5. **Optimise**: tick ☐ next to any tool value to free it and set its bounds (new tools come with sensible
   defaults, e.g. sector a0/sweep/h). *Run optimiser* minimises
   `J = |U|² + (w·|C|/L)² + λ·(Δm)²` (L defaults to the axial span, converting g·mm² to g·mm; λ trades residual for
   added mass). Results: suggested values, residuals before → after, added tool mass. *Undo* restores the tools.
   For full static + couple balance use at least two tools in two axial planes (4 free values: e.g. a0 and h of each).
6. **Export**: *Parameters JSON* (session: axis, bodies + densities, tools, residuals, assembly CG, last optimisation; drop it
   back in to reload the tools and the last CG), *CSV* (tool, param, value + residuals + assembly CG), *Counterweights STEP* (AP214, one solid
   per tool, mm). Removal tools are written as solids named `REMOVE_<name>` with the removed material's
   density, and carry `"removal": true` (JSON) / a `removal` column (CSV).
   - **Re-importing a `REMOVE_` solid** (e.g. the counterweights STEP dropped back in with the parts) counts it as
     **material removal: negative mass** (tag *removal (−m)*, status message says so), so parts + exported tools
     reproduce the tool-side residuals. Untick the row to ignore it.

## NX export notes

- Export **solid bodies** (not sheets/facets) as STEP **AP214** or **AP242** (File ▸ Export ▸ STEP). Sheet bodies or
  open shells give ⚠ and wrong mass.
- Units: any STEP length unit is converted to mm by OpenCascade on import (verified with a metre-unit fixture).
- Density: assign NX materials; whether density is written depends on the STEP export settings/AP (AP242 with
  validation/material properties). This app reads `PROPERTY_DEFINITION`/`MEASURE_REPRESENTATION_ITEM` entries named
  *density* (unit from `DERIVED_UNIT` mass·length⁻³, else guessed from magnitude) and links them to bodies by product
  name. If nothing is found, set ρ per body in the table. Always sanity-check total mass against NX *Measure Bodies*.
- Export the rotating assembly in its assembled position; one STEP with all parts is easiest. Keep real parts out
  of this repository (`private/` is git-ignored).

## Mass-property method and accuracy

occt-import-js gives a triangulated mesh per solid (not exact B-rep integrals). Volume, first and second moments are
computed **exactly for that closed mesh** with the signed-tetrahedron (divergence-theorem) method, about the bbox
centre for numerical precision. Remaining error is purely tessellation (chord) error on curved faces, which scales
~θ² with the angular deflection θ. *Accurate* mode meshes at θ = 0.02 and 0.01 rad (linear deflection 5.8e-5 and
1.45e-5 × bbox diagonal) and Richardson-extrapolates `M ≈ (4·M(θ/2) − M(θ))/3`; *fast* uses θ = 0.05. Planar faces
are exact in both modes. These are the settings whenever they fit the triangle budget (all fixtures do; the table
below is unchanged). Larger or heavily filleted parts are coarsened to fit the budget, with a warning: e.g. a
135 KB filleted shaft (40 faces) is meshed at ×20 coarser settings to 349k triangles in ~8 s — the 0.1.1 fixed
settings needed 1.49M triangles and 106 s for the first pass alone and froze the browser.

Measured against closed-form values (`npm run accuracy`, `npm test`):

| Part | Mode | rel. volume error | CoM error | rel. inertia error |
|---|---|---|---|---|
| box (planar) | any | 1e-16 | 0 | 0 |
| cylinder r15×30 | fast (θ 0.05) | 1.0e-4 | 0 (symmetric) | 1.7e-4 |
| cylinder | single θ 0.01 | 4.2e-6 | 0 | 6.7e-6 |
| cylinder | accurate (extrapolated) | 1.8e-8 | 0 | 2.8e-8 |
| offset, tilted Al sector | fast (θ 0.05) | 4.1e-5 | 0.81 µm | 1.1e-4 |
| offset sector | single θ 0.01 | 4.2e-6 | 0.049 µm | 8.3e-6 |
| offset sector | accurate (extrapolated) | 2.1e-11 | 7e-7 µm | 2.1e-10 |

The analytic tool formulas and the exported STEP were cross-checked against OpenCascade's exact `BRepGProp`
(cadquery-ocp, optional test `CB_OCP_PY=/path/to/python npm test`): agreement to ~1e-15 relative, all solids pass
`BRepCheck`. A custom OpenCascade.js build with `BRepGProp` was therefore **not** needed: it would add a second
multi-MB WASM for accuracy that extrapolation already provides for these geometry types. Caveat: extrapolation assumes
the two tessellations refine consistently (true for OCCT's per-edge angular subdivision); exotic surfaces
(B-splines, tori) are less regular — the UI shows the fine-vs-extrapolated difference as a CoM uncertainty (µm).

## Tests

`npm test` (Node ≥ 20, no dependencies): exact mesh moments, analytic region integrals vs an 8000-gon, transforms
and principal axes, static/couple/two-plane math on point-like masses, optimiser convergence on a synthetic
unbalanced rotor (fixture `rotor-unbalanced.stp`: |U| 85 g·mm, |C| 4557 g·mm² → ~1e-12, deterministic, ~30 ms),
bound handling when balance is infeasible, STEP export → occt-import-js round trip (volume/CoM/inertia, mm & metre
units, closed meshes), density read-back, tessellation convergence and extrapolation, tessellation clamps,
triangle-budget prediction and fast fallback, import-pipeline accuracy. Fixtures are generated by
`npm run fixtures` (synthetic only).

Also: mesh closure check (T-junction / sliver / missing face), error-gated coarsening notes, residuals about a tilted
axis vs the geometry rotated onto Z, cylinder and edge-loop fits on a tilted fixture (plus rejection cases),
optimiser about a tilted axis, M2 field-by-field direction entry (boxes not rewritten, |U| ≈ 108), assembly CG of a
multi-body fixture including a `REMOVE_*` solid and a subset selection (vs closed form and optional OpenCascade
`BRepGProp`), unique display-name suffixes, and session restore by sign, unique base name, and volume/bbox
fingerprint (duplicate names, reordered or mismatched sets, `REMOVE_` twins, cross-file / changed body counts,
legacy name-only sessions, a stale or flag-less CG restore). Synthetic fixture `cg-assembly.stp`.

Browser responsiveness: `tools/browser-smoke.cjs` imports the fixtures (or given files) in Chromium and WebKit via
Playwright and fails if any animation frame gap exceeds 1.5 s or the import takes longer than 60 s.
UI: `HEADED=1 node tools/ui-smoke.cjs [url]` checks the triad (pixels, follows orbit, resize), the model-space
origin marker (overlay flags and RGB pixels drawn on top of the parts), selection (view ⇄ list, drag ≠ click,
Esc, empty space, Ctrl-click multi-select), Calculate CG (no-selection message, gold marker pixels, stale on
selection/density change, dashed line from the origin), typed axis
(fields kept as typed, M2 field-by-field unit vector, zero / non-numeric rejection, unit readout), picking
(cylinder, circle edge, 2 points), the optimiser about a tilted axis and JSON/CSV export + session reload
(including a current, a stale-after-density, a legacy and an other-file assembly-CG restore), on `test/fixtures/tilted-rotor.stp`.
Both accept `BROWSERS=chromium,webkit,msedge` (msedge = installed Microsoft Edge).
- `tools/ui-smoke-020.cjs` (0.2.0): roles, materials, axis point/vector tools, drive pin, orbiting load, static readout,
  check mode with containment and Cancel, NX table copy, session round trip and an older session
  (`python3 -m http.server 8765 & node tools/ui-smoke-020.cjs`).
- `tools/ui-smoke-020a2.cjs` (0.2.0-alpha.2): CSP (import, WASM, workers, no violations), malicious session, orbiting
  load cleared on role change, picked pin following the axis, RPM prompt, no "-0.0000", panel / body list widths.
- `tools/ui-smoke-021.cjs` (0.2.0-alpha.3): axial band modes and slabs, generator Cancel, generated piece (PASS,
  one closed piece touching the hub, angle, colour, check mode, containment, body table, < 20 s), session round trip
  with the mesh, stale flag and Remove.
- `tools/ui-smoke-020a4.cjs` (0.2.0-alpha.4): residual ± U and CAN'T RESOLVE, generator containment == Check
  containment, hub contact, a tampered restored piece re-measured (outside, FAIL, red marks), invalid assembly CG,
  malicious session, Long Tasks observer (< 100 ms).
- `tools/ui-smoke-024.cjs` (0.2.0-alpha.5): export (binary / ASCII STL, faceted STEP, hub + piece) as blob-URL downloads,
  re-import of each as a Counterweight (existing) with volume / mass / CG matching and check mode PASS, STL guards,
  hostile STL names, About note, no CSP violations. `STP=/path/file.stp HUB=n BND=m [CHKTOL=g·mm]` runs it on any local file
  (1-based body rows); downloads go to a temp dir, nothing is written into the repo.
- `tools/ui-smoke-alpha8.cjs` (0.2.0-alpha.8): compact 18 px parts list, header sort, ⓘ body popover, "all numbers"
  residual popover, Start Balance → requirements popup (Continue / Cancel) → 5-step guide with Skip on every step,
  boundary "region", every alpha.7 control id still present.

## Size, dependencies, token/code efficiency

| Asset | Raw | gzip | When loaded |
|---|---|---|---|
| App code (`src/*.js`, html, css; ~1260 lines) | 96 KB | 35 KB | page load (worker modules on first STEP drop) |
| three.js 0.187.0 tree-shaken (`vendor/three/three.lite.min.js`) | 607 KB | 152 KB | page load |
| occt-import-js 0.0.23 JS | 97 KB | 27 KB | first STEP drop |
| occt-import-js 0.0.23 WASM | 7.60 MB | 3.10 MB | first STEP drop |

- Two dependencies, vendored and pinned; nothing fetched from CDNs; no bundler for the app (three.js is pre-shaken
  once with `tools/vendor-three.mjs`).
- All mass properties are kept as additive raw moments (m, ∫r dm, ∫rrᵀ dm), so assemblies, tools, removal and
  axis changes are sums and one frame transform — the optimiser evaluates thousands of candidates per second
  without remeshing. Tool meshes are only for display.
- One small module per concern (`mass`, `imbalance`, `tools`, `nm`, `optimize`, `step-export`, `mesh-export`, `stl`, `step-meta`, `fit`, `view`, `ui`,
  `app`) to keep future edits and reviews cheap.

## Counterweight setup (0.2.0-alpha.1, slice 1)

> 0.2.0-alpha.11 removed the older single-counterweight path described in this section and the next (the Hub /
> Boundary roles, Check containment, the Needed counterweight readout and *Generate counterweight*). Balancing is done
> in **Rotor balance** (see *Rotor use case* below). The text is kept as a record of how those versions worked.

- **Roles** (Role column of the body list): **Hub** (one; picking another moves it), **Boundary** (one; the added
  counterweight must stay inside it, the hub is excluded from that region), **Counterweight (existing)** (any number,
  check mode) and **Ignore**. Boundary and Ignore bodies are not material in the section-2 residuals.
- **Materials**: per-body presets Steel 7.85 and tungsten heavy alloy 17.0 / 17.6 / 18.0 / 18.5 g/cc, or a custom
  density (ρ column, kg/m³). *Added material* defaults to the hub's material; the generator uses it.
- **Spin axis** = point + vector. Vector: cylinder axis (also sets the point), circular edge, planar-face normal, two
  points, X/Y/Z presets, a principal axis, or typed i/j/k (normalised once on commit; the boxes keep what you typed).
  Point: pick on the model, snap to the CG of the selected bodies, or type X/Y/Z. Faces come from the B-rep face ids;
  without them a smooth mesh region around the click is fitted.
- **Static readout** (section 2b): hub |U| (g·mm) and angle, CG offset (perpendicular distance from the hub CG to the
  axis line), orbiting load, hub + load, and the needed counterweight vector. Angles: 0° = +u, 90° = +v of the axis
  frame (u = world X, v = world Y for a +Z axis), right-handed about the axis direction. With an RPM: ISO 1940
  G = e·ω (mm/s, e = |U| / rotor mass), the nearest standard grade and the finest grade met.
- **Drive pin**: pick its cylindrical face (axis fit). More than 0.5° off parallel → warning, projected parallel.
  Orbit radius e and angle are shown; typed e / angle is the fallback. **Orbiting load**: a body (its volume × its
  density, Ignore bodies allowed) or a typed mass, as a point mass at the pin.
- **Check mode** (existing counterweights): contribution, residual, % corrected, over/under ratio (projection of the
  counterweight on −(hub + load) ÷ |hub + load|), angle error, counterweight angle from the pin, ISO grade of the
  residual (rotor = hub + counterweights), PASS / FAIL against a g·mm or G-grade tolerance, and *Check containment*
  (worker with Cancel): ray-parity point-in-mesh on X/Y/Z rays with a majority vote, plus an edge-crossing test.
  Vertices within 2 × the mesh deflection of the boundary count as inside (touching), and so do edges that only
  touch the boundary surface within that tolerance (a counterweight OD on a curved bore).
- **Body table** for NX Measure Bodies: volume, mass, density, CG from the model origin and mesh ± per body;
  *Copy table* puts tab-separated text with a header on the clipboard.

## Security

Everything runs in the browser; files never leave it. Session JSON is treated as untrusted: each field is
schema-checked on restore (`src/session-schema.js`; this includes the generator's band, cell, tolerance, stored
summary and generated mesh, which must decode to finite in-range geometry) and data-derived text is escaped where it is shown. The page sets a
strict Content-Security-Policy (`script-src 'self' 'wasm-unsafe-eval'`, no inline script or style).

## Counterweight generator (0.2.0-alpha.3, slice 2; removed in 0.2.0-alpha.11)

Section **2c · Generate counterweight** (needs one Hub and one Boundary; the drive pin and orbiting load are optional):
1. **Axial band** — *auto* (hub axial extent next to the pin, or the full hub extent without a pin), *planar face +
   thickness* (pick a face; thickness along the axis, sign = side) or *typed start / end* (mm along the axis from the
   axis point). Drawn as magenta slab planes.
2. **Cell** (mm; blank = default from the boundary size) and **leftover tolerance** (g·mm; blank = the check-mode
   tolerance, the G grade at the RPM, or 0.2 % of the needed correction).
3. **Generate** (worker; progress bar and Cancel). Method: voxel nodes inside the Boundary, outside the Hub and inside
   the band; one 6-connected set grown from the hub with the largest lever along the needed direction first; margin
   refinement to the tolerance; marching tetrahedra with vertices exactly on the hub / boundary / band surfaces;
   Taubin smoothing of the free surface; exact mass properties of the final mesh with the added material, re-targeted
   and re-meshed while the leftover is over tolerance.
   0.2.0-alpha.4: the piece is kept inside the Boundary (margin = boundary mesh deflection) and verified with the
   Check-containment function; leftover is shown as X ± U with PASS / FAIL / CAN'T RESOLVE (see Limitations).
4. The piece (magenta) is a Counterweight in check mode (residual, PASS / FAIL, *Check containment*) and a row in the
   body table; it is saved in sessions. *Remove generated* deletes it.
5. **Export** (0.2.0-alpha.4) — binary STL (default), ASCII STL or STEP AP214, in mm and absolute model coordinates (it
   lands in place in NX), named `Generated_CW`. The STEP is **faceted**: one FACETED_BREP whose faces are planar
   FACE_SURFACEs bounded by triangular POLY_LOOPs (not B-spline surfaces; NX imports it as a faceted or sewn solid),
   with the density written per product. *with hub* writes the hub's tessellation and the piece as two separate
   bodies in one STEP. Runs in a worker with Cancel; downloads are blob URLs. 0.2.0-alpha.6: every body is welded
   (quantized positions), collinear facets are removed topologically and the mesh is checked (every edge shared by
   exactly 2 facets, consistent orientation, positive volume) before writing, so the hub is one closed FACETED_BREP
   too; a hub mesh that cannot be closed is written as a reference surface (`<name>_REFERENCE`, an open shell) with a
   note, and the piece must be closed (else no export). Checked with plain OCCT (`tools/ocp-step-check.py`): one solid
   and one closed shell per body, all vertex tolerances 1e-7 mm, OCCT volume = facet volume to ~1e-14 relative.
6. **STL import** — binary or ASCII (≤ 256 MB, ≤ 5 M triangles), parsed and welded in a worker; choose *STL units*
   (default mm). The body gets the Counterweight (existing) role and the added-material density, so a re-imported
   piece is judged in check mode (remove the generated piece first, or both count). Open / inside-out STLs are
   reported (inside-out ones are flipped). A planar faceted STEP (this export) is read in one exact pass.

## Fine hub mesh and the CAD-tolerance floor (0.2.0-alpha.6)

The rotor sets the imbalance, so by default (*Rotor mesh: Fine*) it is re-meshed on its own when it gets the Rotor role:
a STEP subset holding just that solid, two passes (deflection 2.5e-4 × the hub's bbox diagonal and 0.07 rad, then
d/4 and half the angle — never coarser than the import mesh), Richardson extrapolation, up to 2.5 M triangles in the
fine pass, in a worker with progress and Cancel (the generator waits for it). Only the hub's mass properties change;
its display / contact / export geometry stays the import mesh. *Fast (coarse)* uses the import mesh (big files). The
choice is saved in the session (`balance.hubMesh`, schema-checked).

The tessellation part of a body's ± now keeps the CG change as vectors, and only its component perpendicular to the
spin axis enters U (an axial CG error does not change the static imbalance). On the NX test file (hub 239 g) the
fine mesh gives a tessellation ± of 0.009 g·mm (import mesh: 0.59 g·mm); the remaining difference to OCP's exact
B-rep value is 0.014 g·mm. But that file declares a 0.1 mm modelling uncertainty, and the CAD floor
(0.2 · δ of CG, 0.01 · δ of volume) is applied to every body: 239 g × 0.02 mm = 4.78 g·mm (+0.04 from volume) =
**± 4.82 g·mm**, which a finer mesh cannot lower. The readout says when the floor sets the hub's ±. The floor is
kept as is: it is a valid bound for U (|perpendicular CG error| ≤ the 3-D error) and the one body on that file with a
measured CAD-gap error showed it entirely perpendicular to the axis; it is conservative because it models a rigid
shift of the whole body (scales with mass), where the measured gap errors were small misplaced volumes.

0.2.0-alpha.7: the perpendicular term of the tessellation ± is max(3 × ⊥ shift, ¼ × 3-D shift) so that it bounds the
measured error (NX hub, fine mesh: ± 0.050 g·mm vs 0.0137 measured). A Generate queued behind the hub re-mesh can be
cancelled from the generator card (the re-mesh continues).

0.2.0-alpha.8: UI cleanup. A compact sortable parts list with ⓘ detail popovers, a shorter spin axis & residuals
block, collapsed Hub static balance / Generate / Advanced folds, and a Start Balance button that opens a requirements
popup and an optional 5-step guided setup (rotor & counterweights, drive pin, spin axis, boundary, generate). Every
control is still available ("Skip guide — use all controls").

## Parts list and roles (0.2.0-alpha.11)

- **How this works** (top of the panel, or the **?** next to *Parts*) explains the steps and every role in plain words.
- **Roles** (the Role dropdown has three headed sections):
  - *Groups* (each takes one or more bodies): **Rotor group**, **Driveshaft group**, **Swinglink hub group**,
    **Orbiting scroll group**, **Existing counterweight group**.
  - *Clearance spaces* (one body each): **Swinglink counterweight space**, **Rotor CW space A**, **Rotor CW space B**.
  - *Other*: **Ignore**.
  Every role has its own colour, used for the name line in the list and for the body in the 3-D view. New bodies start
  with no role, and **Generate stays locked until every body has a role**. The Part and Boundary roles are gone; older
  sessions still open, and bodies that had those roles come up blank (an older unticked Part becomes Ignore, as in
  alpha.9). A generated piece saved by an older version is dropped with a note.
- **Each entry has two lines**: the name, a status mark and the **i** button on top (tinted in the role colour);
  the **Role** and **Material** dropdowns below; the mass estimate in the corner. The yellow **!** lists what is
  still needed; the green **✓** means done. Ignore and clearance spaces are done once they have the role; other
  bodies also need a material or a known mass; a group is done when all its members are.
- **Material**: the presets, **Custom…** (a small window for the density, kg/m³ or g/cc) or **Known mass…** (kg or
  lb; a group gets one average density on its members). Material and known-mass edits are part of Undo / Redo.
- **Rename** and **Remove** (red trash can) are in the **i** menu (double-click a name or F2 still renames). The
  checkbox at the top of the list shows or hides every body. **Group selected**, **Ungroup** and **Remove from group**
  are the filled buttons above the list. Drag the handle under the list to change its height (remembered).
- **3-D Rotate / Select** (view toolbar): in Select, drag a box to select every visible body it touches; click selects
  one, Shift adds, Ctrl/⌘ removes. The selection is shared with the list, so a role or material can be set for all
  selected bodies at once.
- Wording: the piece made in the swinglink counterweight space is the **Swinglink counterweight** (readouts, notes,
  exports). Internal ids and session keys are unchanged.

## Parts list, known mass, CG reference, Save, Undo (0.2.0-alpha.10)

- **Guided setup (Start Balance)** walks through the Rotor and Driveshaft groups, the Swinglink hub and Orbiting
  scroll groups, the Swinglink counterweight space + Rotor CW space A / B, the drive pin (picked as a cylindrical face;
  the Drive pin body belongs with the Driveshaft group), and the spin axis, then opens Rotor balance. (alpha.11: the
  older single-counterweight guide and the Needed counterweight row were removed.) "Skip guide — use all controls" is
  on every step.

- **Organise the parts list**: drag rows to reorder (manual order); drop on a member row or the middle of a group row
  to join that group, on an ungrouped row to leave it. Double-click a name (or F2 / Rename in the i menu) to rename a
  body or a group. "Add to group…" / "Remove from group" change one group's members; "Ungroup" dissolves it. Remove
  (the trash can in the i menu, or Delete) takes the selected parts out of the list and the view (not hide, not Ignore).
- **Known mass** (alpha.11: Material → Known mass…): kg or lb. A group gets one average density = mass / group volume
  on its members.
- **CG reference**: "Pick reference point" under Calculate CG, then click an edge end, arc centre, edge mid point or
  surface point (snap filter in the 3-D view; the element a click would select is highlighted as you move). The CG
  readout is then relative to that point along model X, Y, Z. "Use WCS origin" returns to (0, 0, 0). The axis point
  pick uses the same snapping.
- **Save** (header, Ctrl/⌘+S) writes the session (.json, including order, names, groups, known masses, removed parts
  and the CG reference); drop it back in after the STEP to continue. **Undo / Redo** (header) cover these list and
  set-up edits.

## Rotor use case (0.2.0-alpha.9)

For an orbiting-scroll compressor: driveshaft on the pump axis, rotor pressed on the shaft, a swinglink on the
drive pin carrying the orbiting unit (scroll, tip seal and what rides with them).
1. Give every body a role in the parts list (a group or a selection can get a role in one go): **Rotor group**,
   **Driveshaft group**, **Swinglink hub group** (the central portion you supply), **Orbiting scroll group**, and the
   three clearance spaces **Swinglink counterweight space**, **Rotor CW space A**, **Rotor CW space B** (the space each
   generated piece may fill); anything else is **Ignore**.
2. Rotor balance → add any **parts not in the file** as a mass (rides with the orbiting unit or the swinglink) or
   ignore them; choose each piece's material (defaults: swinglink counterweight = swinglink hub, counterweights = rotor).
   Rotor CW space A and B are **one disc each**; the disc's bore is the no-go inner area and sets the inner diameter, and
   through holes in it (rivet holes) are carried into the counterweight that covers them (mass and balance count the
   missing material). The swinglink counterweight space may be any cylindrical-in-character shape (steps, flats and pockets are no-go);
   holes in it are optional and handled the same way.
3. **Generate**: the swinglink counterweight cancels the static imbalance of the orbiting scroll group + swinglink hub; counterweights A
   and B then cancel the **static imbalance and the couple** of everything (two planes). A and B share inner
   diameter, outer diameter and thickness; the solver chooses where in each disc they go and their angles. They come out 180° apart
   when the load is in one axial plane and outside the two planes; their masses may differ; any other separation is
   reported. The leftover |U| and |C| are shown.
4. **Export STEP**: finished swinglink (hub + swinglink counterweight fused) and counterweights A, B as smooth solids.

Check from the command line on any file with the same body names: `node tools/rotor-check.mjs file.stp --out out.stp`
(prints the leftover static / couple from the solver and from the exported solids' exact OCC properties).

## Limitations (0.2.0-alpha.10)

- The generator is static only (one correction plane); the solver API (`correctionTarget` in `src/statics.js`) takes
  a list of correction planes for two-plane later. The orbiting
  load is a point mass; it is not in the couple.
- The generator balances hub + orbiting load only; existing Counterweight bodies are not subtracted from its target
  (check mode adds them all up, so use one or the other).
- The piece is voxel-shaped (cell size) with a lightly smoothed surface. It is kept inside the Boundary *mesh* by
  at least the margin (the boundary's mesh deflection) and verified with the Check-containment test at the Check
  tolerance; against the exact CAD surface it can still differ by up to the boundary's chordal deflection. If the
  containment step cannot clear every crossing (8 passes), the grid nodes next to the offending points are excluded
  and the piece retreats (up to 6 rounds, alpha.6 — narrow concave slots); if it still is not contained the result
  is reported as FAIL with the measured protrusion, not hidden. Retreating costs time (a 5000-cell piece in a slotted
  drum: ~100 s in Node). Hub contact is judged within the hub deflection + 1.5 × margin (≤ 0.1 cell).
- The residual ± U is a worst-case linear sum of the per-body mass-property ± (from tessellation / declared CAD
  tolerance). With loose CAD tolerances U can be several g·mm, so a tight tolerance reads CAN'T RESOLVE: use a finer
  import (accurate mode) or a looser tolerance. The generator stops at |R| + U ≤ tol (alpha.6); when U ≥ tol no
  piece can PASS and it minimises |R| instead (said in the result).
- Rotor balance pieces are annular sectors (one thickness, one radius band, one angular span) found on a polar grid
  of the clearance body (36 × 144 × 18 cells), so they can be smaller than the clearance allows. Holes are recognised
  only from B-rep cylindrical faces parallel to the spin axis (not from STL, not tapped / countersunk / slanted holes); a
  carried hole must run through the piece's thickness and keep ≥ 1 mm of material to its edge. The matched pair is the
  first common band in largest-capacity order, so a pair that must carry a hole on its centre line can come out thin. The orbiting unit
  and swinglink are taken at their positions in the file (or at the drive pin), as rigid bodies turning with the shaft;
  the swinglink's few degrees of pivot are not modelled. A multi-body rotor is not re-meshed fine.
- The counterweight generator's (Generate counterweight) STEP export is faceted (planar triangles), not a B-spline / analytic B-rep, and the file is large (~400 bytes per
  triangle: ~1.6 MB for a 4k-triangle piece). Binary STL has float32 coordinates (~1e-5 relative). Re-importing a
  faceted STEP costs ~0.4 ms per triangle in OpenCascade.
- Mass is near-minimal for the voxel grid (greedy by lever arm + margin refinement), not a proven optimum.
- Per-body meshing needs a file without assembly structure (no NEXT_ASSEMBLY_USAGE_OCCURRENCE / MAPPED_ITEM) whose
  solids map 1:1 onto meshes; otherwise the whole-file plan of 0.1.x is used. It adds a calibration probe and up to
  three mesh groups, so large multi-body files take longer to import (a 9-body, 0.5M-triangle NX file: ~31 s in Chromium).
- The per-body ± comes from tessellation. For files that declare a loose modelling uncertainty δ (e.g. 0.1 mm) it is
  floored empirically at 0.01·δ/mm relative volume and 0.2·δ CG and marked "≥", since CAD edge-tolerance gaps shift
  volume and CG at any mesh size; a body that OCP itself reports as invalid can still be off by more.
- Containment uses the meshes: a counterweight touching a curved boundary can sit up to the chordal deflection
  outside; that is what the tolerance absorbs.

- Very large assemblies are meshed coarser to fit the triangle budget (warning shown); a single OCCT call cannot be
  interrupted except by Cancel/timeout, which discards that file.
- Axis picking works on the tessellated mesh: cylinder and circle fits are exact for the mesh nodes (which lie on
  the true surface), so accuracy is ~1e-6 mm on clean faces, but coarse meshes give few points on small radii and
  the fit may be rejected. Only cylindrical faces (not cones, tori, freeform) give an axis by *cylinder*; a half
  cylinder exported as two faces works (each face is fitted), but a face whose boundary mixes arcs and lines is not a
  circle for *circle edge*. Two-point picks are only as exact as the clicked surface points.
- Without WebGL (hardware acceleration off and no software fallback) the 3-D view is unavailable; everything else
  still works.
- Density detection is heuristic (exporter-specific); parts without density use the default.
- Optimiser is local (Nelder–Mead with deterministic multi-start), not a global guarantee; check bounds.
- Exported STEP covers the three parametric tool types (planar + cylindrical faces), not fillets/chamfers.
- No interference check between tools and parts; bodies are treated as rigid at nominal geometry.
- The "remove" tool assumes the removed volume is fully inside material of its density.

## License

App code: MIT (`LICENSE`). Third-party: see `THIRD_PARTY.md` (occt-import-js/OCCT LGPL-2.1, three.js MIT).
