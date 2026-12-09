// Builds test/fixtures/rotor-usecase.stp: a small, made-up scroll-pump rotating assembly for the 0.2.0-alpha.9 rotor
// use case (no customer geometry). Spin axis = world Z through the origin; orbit radius e = 5 mm along +X.
//   node tools/make-rotor-fixture.mjs
// Bodies (B-rep solids, mm): Driveshaft (with the drive-pin hole), Rotor core, Magnet 1-4 (Magnet 1, at +X, is
// shorter, so the rotor is out of balance toward −X, in the plane of the orbit), Rivet 1-4 (r 13 mm at 90°, 270°, 0°, 180°), Drive pin, Swinglink centre (the user-supplied central portion,
// axis at the orbit radius, pin hole), Orbiting scroll (base + wrap), Tip seal, and three clearance volumes: Crescent
// space (around the swinglink centre: stepped, a flat, a no-go notch, one through hole), Rotor CW space A (disc above the rotor, ID 14 OD 56 × 8 mm), Rotor CW space B
// (disc below the rotor, ID 14 OD 64 × 12 mm), each with four Ø3.2 mm rivet holes at r 13 mm.
import { writeFileSync } from 'node:fs';
import { loadOcc } from './occ-node.mjs';
const oc = await loadOcc();
const P = (x, y, z) => new oc.gp_Pnt_3(x, y, z), Z = new oc.gp_Dir_4(0, 0, 1), pr = () => new oc.Message_ProgressRange_1();
const cyl = (x, y, z0, z1, r) => new oc.BRepPrimAPI_MakeCylinder_3(new oc.gp_Ax2_3(P(x, y, z0), Z), r, z1 - z0).Shape();
const fuse = (a, b) => { const f = new oc.BRepAlgoAPI_Fuse_3(a, b, pr()); f.Build(pr()); const u = new oc.ShapeUpgrade_UnifySameDomain_2(f.Shape(), true, true, false); u.Build(); return u.Shape(); };
const cut = (a, b) => { const c = new oc.BRepAlgoAPI_Cut_3(a, b, pr()); c.Build(pr()); return c.Shape(); };
const ring = (x, y, z0, z1, r0, r1) => cut(cyl(x, y, z0, z1, r1), cyl(x, y, z0 - 1, z1 + 1, r0));
const rotZ = (s, deg) => { const t = new oc.gp_Trsf_1(); t.SetRotation_1(new oc.gp_Ax1_2(P(0, 0, 0), Z), deg * Math.PI / 180); return new oc.BRepBuilderAPI_Transform_2(s, t, true).Shape(); };
const box = (x0, y0, z0, dx, dy, dz) => new oc.BRepPrimAPI_MakeBox_3(P(x0, y0, z0), dx, dy, dz).Shape();
const E = 5; // orbit radius (mm), along +X
const RIV = [90, 270, 0, 180], RH = 1.6; // rivet angles (°) at r = 13 mm; rivet hole radius in the discs (rivet r 1.5)
const holes = (s, z0, z1) => RIV.reduce((a, d) => cut(a, cyl(13 * Math.cos(d * Math.PI / 180), 13 * Math.sin(d * Math.PI / 180), z0 - 1, z1 + 1, RH)), s);
const bodies = [
  ['Driveshaft', cut(cyl(0, 0, -45, 62, 6), cyl(3, 0, 52, 63, 2))],
  ['Rotor core', ring(0, 0, 0, 30, 6, 20)],
  ...[0, 90, 180, 270].map((a, i) => [`Magnet ${i + 1}`, rotZ(box(20, -4, 0, 6, 8, a === 0 ? 24 : 30), a)]),
  ...RIV.map((a, i) => [`Rivet ${i + 1}`, cyl(13 * Math.cos(a * Math.PI / 180), 13 * Math.sin(a * Math.PI / 180), 30, 33, 1.5)]),
  ['Drive pin', cyl(3, 0, 52, 76, 2)],
  ['Swinglink centre', cut(cyl(E, 0, 64, 76, 7), cyl(3, 0, 63, 77, 2))],
  ['Orbiting scroll', (() => { const f = new oc.BRepAlgoAPI_Fuse_3(cyl(E, 0, 80, 83, 28), ring(E, 0, 83, 95, 18, 19.5), pr()); f.Build(pr()); return f.Shape(); })()],
  ['Tip seal', ring(E, 0, 95, 96, 18.4, 19.1)],
  // crescent go/no-go zone, cylindrical in character but not a simple cylinder: stepped outer radius (26 mm low, 24 mm
  // high), a flat at −X (x ≥ E − 25), a no-go notch at +Y (a limit-feature pocket) and one Ø3 through hole at (E − 15, 0)
  ['Crescent space', cut(cut(cut(fuse(ring(E, 0, 64, 72, 7, 26), ring(E, 0, 72, 76, 7, 24)), box(E - 40, -40, 63, 15, 80, 14)), box(E - 4, 17, 63, 8, 12, 14)), cyl(E - 15, 0, 63, 77, 1.5))],
  // clearance discs: the bore is the no-go inner area, and a through hole at every rivet (the counterweight is riveted
  // through the rotor's holes); B is deliberately thicker and wider than A — the matched pair must still share OD, ID
  // and thickness. Rivets 3 and 4 sit at 0° and 180°, right where the counterweights want to go.
  ['Rotor CW space A', holes(ring(0, 0, 34, 42, 7, 28), 34, 42)],
  ['Rotor CW space B', holes(ring(0, 0, -14, -2, 7, 32), -14, -2)],
];
// Plain multi-solid STEP (no assembly structure), one named solid per body: the app maps solids 1:1 onto bodies.
const doc = new oc.TDocStd_Document(new oc.TCollection_ExtendedString_2('XmlOcaf', true)), hdoc = new oc.Handle_TDocStd_Document_2(doc);
const tool = oc.XCAFDoc_DocumentTool.ShapeTool(doc.Main()).get();
const comp = new oc.TopoDS_Compound(), bld = new oc.BRep_Builder(); bld.MakeCompound(comp);
for (const [, s] of bodies) bld.Add(comp, s);
tool.AddShape(comp, false, true);
oc.Interface_Static.SetCVal('write.step.schema', 'AP214IS'); oc.Interface_Static.SetCVal('write.step.unit', 'MM'); oc.Interface_Static.SetCVal('write.step.product.name', 'rotor-usecase');
const w = new oc.STEPCAFControl_Writer_1(); w.SetNameMode(true);
if (!w.Transfer_1(hdoc, oc.STEPControl_StepModelType.STEPControl_AsIs, null, pr())) throw new Error('STEP transfer failed');
w.Write('/fx.stp'); let text = new TextDecoder().decode(oc.FS.readFile('/fx.stp'));
// name the solids (MANIFOLD_SOLID_BREP('',…) in body order) so the parts list shows them
let k = 0; text = text.replace(/MANIFOLD_SOLID_BREP\('[^']*'/g, m => k < bodies.length ? `MANIFOLD_SOLID_BREP('${bodies[k++][0]}'` : m);
if (k !== bodies.length) throw new Error(`named ${k} of ${bodies.length} solids`);
text = text.replace(/FILE_NAME\('[^']*',\s*'[^']*'/, "FILE_NAME('rotor-usecase.stp','2026-12-08T00:00:00'");
const out = new URL('../test/fixtures/rotor-usecase.stp', import.meta.url);
writeFileSync(out, text); console.log('wrote', out.pathname, text.length, 'bytes,', bodies.length, 'solids');
