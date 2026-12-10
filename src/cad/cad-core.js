/* cad-core.js - smooth-solid STEP export for the rotor use case (0.2.0-alpha.9).
 * Classic script: loaded by src/cad/cad-worker.js with importScripts, and by the Node tests with require.
 * Uses the vendored reconstruction pipeline (vendor/recon, from pdf-3d-extractor, MIT) and opencascade.js
 * (vendor/opencascade, LGPL-2.1). Each generated piece is an annular sector whose mesh carries face ids and exact
 * corner normals, so the recon fitter rebuilds it as planes + cylinders and OCC sews it into a closed solid. The
 * swinglink central portion is read as an exact B-rep from the user's STEP (its solids only), or rebuilt by the same
 * pipeline from its mesh when no STEP is available, and fused with the crescent into one finished swinglink. */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports && typeof require === 'function';
  const Pipe = isNode ? require('../../vendor/recon/pipeline.js') : root.PDF3DCadPipeline;
  const pr = oc => new oc.Message_ProgressRange_1();

  function solidsOf(oc, shape) {
    const out = [], ex = new oc.TopExp_Explorer_2(shape, oc.TopAbs_ShapeEnum.TopAbs_SOLID, oc.TopAbs_ShapeEnum.TopAbs_SHAPE);
    for (; ex.More(); ex.Next()) out.push(oc.TopoDS.Solid_1(ex.Current()));
    ex.delete(); return out;
  }
  function countFaces(oc, shape) { let n = 0; const ex = new oc.TopExp_Explorer_2(shape, oc.TopAbs_ShapeEnum.TopAbs_FACE, oc.TopAbs_ShapeEnum.TopAbs_SHAPE); for (; ex.More(); ex.Next()) n++; ex.delete(); return n; }
  // Volume (mm³), centre of mass and ∫x z, ∫y z dV about the world origin (for the moment check), from the B-rep.
  function volumeProps(oc, shape) {
    const p = new oc.GProp_GProps_1(); oc.BRepGProp.VolumeProperties_1(shape, p, false, false, false);
    const V = p.Mass(), c = p.CentreOfMass(), I = p.MatrixOfInertia(), cg = [c.X(), c.Y(), c.Z()];
    // OCC's matrix of inertia (about the centre of mass) holds −∫(x−cx)(z−cz) dV off the diagonal.
    const xz = -I.Value(1, 3) + V * cg[0] * cg[2], yz = -I.Value(2, 3) + V * cg[1] * cg[2];
    p.delete(); return { vol: V, cg, xz, yz };
  }
  function check(oc, shape) {
    const an = new oc.BRepCheck_Analyzer(shape, true, false), valid = an.IsValid_2(); an.delete();
    return { valid, solids: solidsOf(oc, shape).length, faces: countFaces(oc, shape) };
  }
  // STEP text (latin1 string) -> shape (all roots), or null.
  function readStep(oc, text, tag) {
    const fn = '/rab_in_' + (tag || 'x') + '.stp', b = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) b[i] = text.charCodeAt(i) & 255;
    oc.FS.writeFile(fn, b);
    const r = new oc.STEPControl_Reader_1(); let shape = null;
    try { if (r.ReadFile(fn) === oc.IFSelect_ReturnStatus.IFSelect_RetDone) { r.TransferRoots(pr(oc)); shape = r.OneShape(); } }
    finally { r.delete(); try { oc.FS.unlink(fn); } catch (e) { } }
    return shape && !shape.IsNull() && solidsOf(oc, shape).length ? shape : null;
  }
  // Weld a triangle soup (per-face vertices) by position so the recon fitter sees one 2-manifold mesh.
  function weld(V, T, q) {
    const map = new Map(), P = [], remap = new Int32Array(V.length / 3), k = 1 / (q || 1e-5);
    for (let i = 0; i < V.length / 3; i++) { const key = Math.round(V[3 * i] * k) + ',' + Math.round(V[3 * i + 1] * k) + ',' + Math.round(V[3 * i + 2] * k);
      let j = map.get(key); if (j === undefined) { j = P.length / 3; map.set(key, j); P.push(V[3 * i], V[3 * i + 1], V[3 * i + 2]); } remap[i] = j; }
    return { V: Float64Array.from(P), T: Int32Array.from(T, v => remap[v]) };
  }
  // Fuse with a fuzzy value: the crescent's inner face is placed on the central portion's outer surface as measured
  // from its tessellation, a few µm from the exact B-rep surface; within FUZZY they are merged into one solid.
  const FUZZY = 0.005;
  function fuse(oc, a, b) {
    const L1 = new oc.TopTools_ListOfShape_1(), L2 = new oc.TopTools_ListOfShape_1(); L1.Append_1(a); L2.Append_1(b);
    const f = new oc.BRepAlgoAPI_Fuse_1(); f.SetArguments(L1); f.SetTools(L2); f.SetFuzzyValue(FUZZY); f.Build(pr(oc));
    if (!f.IsDone()) throw new Error('fuse failed');
    const u = new oc.ShapeUpgrade_UnifySameDomain_2(f.Shape(), true, true, false); u.Build(); return u.Shape();
  }
  // in: { pieces: [{ key, name, mesh: { V, T, F, NN, CN }, holes?: [{ p, d, r, h }] }], swing: { steps: [latin1 STEP text], meshes: [{ V, T, F }], name },
  //       joinTo: 'cres', product }. Returns { bytes, bodies: [{ name, status, check, props, byType? }], notes, faceTypes,
  //       counts: { manifoldSolid, faceted, advancedFace } }.
  function exportRotorStep(oc, input, opt) {
    opt = opt || {}; const post = opt.post || (() => { }), stop = opt.shouldStop || (() => false);
    const notes = [], built = {};
    for (const p of input.pieces) {
      if (stop()) return { cancelled: true };
      post({ stage: 'piece', name: p.name });
      const r = Pipe.runPart(oc, p.mesh, p.name, { shouldStop: stop });
      if (r.cancelled) return { cancelled: true };
      if (r.status !== 'solid') throw new Error(p.name + ': could not be rebuilt as a solid (' + (r.reason || r.status) + ')');
      let shape = r.shape;
      // carried through holes (rivet holes, holes of the clearance shape): cut as exact cylinders
      for (const h of p.holes || []) {
        const cyl = new oc.BRepPrimAPI_MakeCylinder_3(new oc.gp_Ax2_3(new oc.gp_Pnt_3(h.p[0], h.p[1], h.p[2]), new oc.gp_Dir_4(h.d[0], h.d[1], h.d[2])), h.r, h.h).Shape();
        const c = new oc.BRepAlgoAPI_Cut_3(shape, cyl, pr(oc)); c.Build(pr(oc)); if (!c.IsDone()) throw new Error(p.name + ': hole cut failed');
        const u = new oc.ShapeUpgrade_UnifySameDomain_2(c.Shape(), true, true, false); u.Build(); shape = u.Shape();
      }
      if ((p.holes || []).length && solidsOf(oc, shape).length !== 1) throw new Error(p.name + ': cutting the holes did not leave one solid');
      built[p.key] = { name: p.name, shape, byType: r.summary.byType, holes: (p.holes || []).length };
    }
    let swing = null, swingFrom = null;
    if (input.swing) {
      post({ stage: 'swinglink' });
      let parts = (input.swing.steps || []).map((t, i) => readStep(oc, t, 's' + i)).filter(Boolean);
      if (parts.length && parts.length === (input.swing.steps || []).length) swingFrom = 'exact B-rep from the STEP file';
      else {
        parts = [];
        for (const [i, m] of (input.swing.meshes || []).entries()) {
          const w = weld(m.V, m.T), r = Pipe.runPart(oc, { V: w.V, T: w.T, F: m.F }, 'swing' + i, { shouldStop: stop });
          if (r.cancelled) return { cancelled: true };
          if (r.status !== 'solid') { parts = null; break; } parts.push(r.shape);
        }
        if (parts && parts.length) swingFrom = 'rebuilt from the mesh (recon pipeline)';
        else { parts = null; notes.push('The swinglink central portion could not be rebuilt as a solid; the swinglink counterweight is exported on its own'); }
      }
      if (parts) { swing = parts[0]; for (let i = 1; i < parts.length; i++) swing = fuse(oc, swing, parts[i]); }
    }
    const bodies = [];
    const cres = built[input.joinTo || 'cres'];
    if (cres && swing) {
      post({ stage: 'fuse' });
      const f = fuse(oc, swing, cres.shape), n = solidsOf(oc, f).length;
      if (n !== 1) notes.push('The swinglink counterweight and the swinglink hub do not fuse into one solid (' + n + ' solids): they do not touch');
      bodies.push({ name: input.swing.name || 'Swinglink (finished)', shape: f, from: 'central portion ' + swingFrom + ' + swinglink counterweight (fused)' });
    } else if (cres) bodies.push({ name: cres.name, shape: cres.shape, from: 'swinglink counterweight only' });
    for (const k of Object.keys(built)) if (k !== (input.joinTo || 'cres')) bodies.push({ name: built[k].name, shape: built[k].shape, from: 'generated' });
    post({ stage: 'write' });
    const bytes = Pipe.writeFitted(oc, bodies.map(b => [b.shape, b.name]), input.product || 'rotor_balance');
    const text = new TextDecoder().decode(bytes);
    const counts = { manifoldSolid: (text.match(/MANIFOLD_SOLID_BREP\s*\(/g) || []).length, faceted: (text.match(/FACETED_BREP\s*\(/g) || []).length, advancedFace: (text.match(/ADVANCED_FACE\s*\(/g) || []).length };
    // read the written file back: every body must come back as a valid solid
    const back = readStep(oc, text, 'back'), backSolids = back ? solidsOf(oc, back).map(s => ({ ...check(oc, s), props: volumeProps(oc, s) })) : [];
    return { bytes, counts, faceTypes: Pipe.stepFaceTypes(text), notes, readBack: backSolids,
      bodies: bodies.map(b => ({ name: b.name, from: b.from, check: check(oc, b.shape), props: volumeProps(oc, b.shape) })) };
  }
  const api = { exportRotorStep, readStep, weld, volumeProps, check, solidsOf };
  if (isNode) module.exports = api; else root.RabCad = api;
})(typeof self !== 'undefined' ? self : this);
