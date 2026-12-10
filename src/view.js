import { Scene, PerspectiveCamera, OrthographicCamera, WebGLRenderer, HemisphereLight, DirectionalLight, Group, Mesh, MeshStandardMaterial, BufferGeometry, BufferAttribute, SphereGeometry,
  CylinderGeometry, ConeGeometry, MeshBasicMaterial, Line, LineBasicMaterial, ArrowHelper, Vector2, Vector3, Box3, Shape, Path, ExtrudeGeometry, Color, Raycaster,
  Sprite, SpriteMaterial, CanvasTexture, OrbitControls, TrackballControls, EdgesGeometry, LineSegments, WireframeGeometry, GridHelper, InstancedMesh, BoxGeometry, Matrix4,
  GreaterDepth } from '../vendor/three/three.lite.min.js';
import { loops } from './tools.js';
import { ROLES } from './roles.js';
// Thin Three.js layer: bodies (pickable, multi-select), correction tools, CoM marker, assembly-CG marker
// and model-space origin (constant screen size). Origin, CG and the origin-to-CG line live in an overlay
// scene rendered after a depth clear so they draw through the (transparent) bodies. Spin axis, imbalance
// arrows, and a world-axes triad in a lower-left inset (scissor pass).
const TRIAD = 110, CLICK_PX = 5; // inset size (CSS px); pointer travel that still counts as a click, not an orbit
export function createView(el) {
  const scene = new Scene(); scene.background = new Color(0xeef0f3);
  const BG = { default: 0xeef0f3, black: 0x000000, white: 0xffffff };
  const pcam = new PerspectiveCamera(40, 1, 0.1, 1e6); pcam.up.set(0, 0, 1); pcam.position.set(200, -260, 180);
  const ocam = new OrthographicCamera(-1, 1, 1, -1, 0.1, 1e6); ocam.up.set(0, 0, 1);
  let cam = pcam; // 0.2.0-alpha.9: Perspective or Orthographic (View ▾ Projection)
  const ren = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: false }); el.appendChild(ren.domElement);
  // 0.2.0-alpha.9: orbit Turntable (OrbitControls: Z stays up) or Free (TrackballControls: tumble about any axis)
  let ctl = new OrbitControls(cam, ren.domElement), orbitMode = 'turntable';
  scene.add(new HemisphereLight(0xffffff, 0x8899aa, 2.2)); const sun = new DirectionalLight(0xffffff, 1.6); sun.position.set(1, -1, 2); scene.add(sun);
  const bodies = new Group(), tools = new Group(), marks = new Group(), picks = new Group(), cgGrp = new Group(), originGrp = new Group(), cgLine = new Group();
  const pinGrp = new Group(), outGrp = new Group(), bandGrp = new Group(), rotGrp = new Group(), voxGrp = new Group(), gridGrp = new Group();
  const snapGrp = new Group(), faceHi = new Group(), refGrp = new Group(); // 0.2.0-alpha.10: snap marker / hovered edge, hovered face, CG reference
  const overlay = new Scene(); scene.add(bodies, tools, marks, picks, pinGrp, outGrp, bandGrp, rotGrp, voxGrp, gridGrp, faceHi); overlay.add(cgGrp, originGrp, cgLine, snapGrp, refGrp);
  const triad = makeTriad(), tcam = new OrthographicCamera(-1.45, 1.45, 1.45, -1.45, 0.1, 10);
  let mq;
  const resize = () => { // also on devicePixelRatio changes (browser zoom, moving to another screen) so both passes stay crisp
    ren.setPixelRatio(Math.min(devicePixelRatio, 2)); const w = el.clientWidth, h = el.clientHeight; ren.setSize(w, h); pcam.aspect = w / h; pcam.updateProjectionMatrix(); orthoFrustum(); ctl.handleResize?.();
    mq?.removeEventListener('change', resize); mq = matchMedia(`(resolution: ${devicePixelRatio}dppx)`); mq.addEventListener('change', resize);
  };
  // orthographic frustum: the same view height at the target as the perspective camera
  function orthoFrustum() {
    const w = el.clientWidth || 1, h = el.clientHeight || 1, d = cam.position.distanceTo(ctl.target), hh = d * Math.tan(pcam.fov * Math.PI / 360);
    ocam.left = -hh * w / h; ocam.right = hh * w / h; ocam.top = hh; ocam.bottom = -hh; ocam.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(el); resize();
  const cgLabel = document.createElement('div'); cgLabel.id = 'cgmark'; cgLabel.hidden = true; el.appendChild(cgLabel);
  const originLabel = document.createElement('div'); originLabel.id = 'originmark'; originLabel.textContent = 'Origin 0,0,0'; el.appendChild(originLabel);
  const originRoot = makeOriginAxes(); originGrp.add(originRoot);
  let cgRoot = null;
  const pxScale = pos => { const h = el.clientHeight || 1; if (cam.isOrthographicCamera) return (cam.top - cam.bottom) / cam.zoom / h; const d = cam.position.distanceTo(pos); return d * Math.tan(cam.fov * Math.PI / 360) * 2 / h; };
  const placeLabel = (label, pos, hide = false) => {
    const v = pos.clone().project(cam), r = el.getBoundingClientRect(), on = v.z >= -1 && v.z <= 1 && Math.abs(v.x) <= 1.2 && Math.abs(v.y) <= 1.2;
    label.style.left = (v.x + 1) / 2 * r.width + 'px'; label.style.top = (1 - v.y) / 2 * r.height + 'px';
    label.hidden = hide || !on;
  };
  const snapLabel = document.createElement('div'); snapLabel.id = 'snaptip'; snapLabel.hidden = true; el.appendChild(snapLabel);
  const refLabel = document.createElement('div'); refLabel.id = 'refmark'; refLabel.hidden = true; refLabel.textContent = 'CG ref'; el.appendChild(refLabel);
  let snapRoot = null, refRoot = null;
  const syncMarks = () => {
    originRoot.scale.setScalar(pxScale(originRoot.position));
    placeLabel(originLabel, originRoot.position);
    if (snapRoot) { snapRoot.scale.setScalar(pxScale(snapRoot.position)); placeLabel(snapLabel, snapRoot.position); } else snapLabel.hidden = true;
    if (refRoot) { refRoot.scale.setScalar(pxScale(refRoot.position)); placeLabel(refLabel, refRoot.position); } else refLabel.hidden = true;
    if (!cgRoot) { cgLabel.hidden = true; return; }
    cgRoot.scale.setScalar(pxScale(cgRoot.position));
    placeLabel(cgLabel, cgRoot.position);
  };
  const frame = () => {
    ctl.update(); syncMarks(); const w = el.clientWidth, h = el.clientHeight;
    if (opt.lines.hidden) syncHidden();
    ren.setViewport(0, 0, w, h); ren.render(scene, cam);
    // M3: overlay pass after a depth clear so CG / origin / dashed line are not painted over by transparent bodies
    ren.autoClear = false; ren.clearDepth(); ren.render(overlay, cam);
    tcam.position.copy(cam.position).sub(ctl.target).setLength(4); tcam.up.copy(cam.up); tcam.lookAt(0, 0, 0);
    ren.clearDepth(); ren.setScissorTest(true); ren.setScissor(0, 0, TRIAD, TRIAD); ren.setViewport(0, 0, TRIAD, TRIAD);
    ren.render(triad, tcam); ren.setScissorTest(false); ren.autoClear = true;
  };
  ren.setAnimationLoop(frame);
  const clear = g => { for (const c of [...g.children]) { g.remove(c); c.traverse(o => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) m.dispose?.(); }); c.userData.edges?.dispose(); } };
  // click (not drag) on the canvas → onClick(hit | null, event)
  const ray = new Raycaster(); let down = null, onClick = () => { }, sel = new Set();
  // 0.2.0-alpha.10: a ray that lands exactly on the seam between two separately meshed B-rep faces can slip through it;
  // when nothing is hit, the pixels 1 px away are tried (so hovering right on an edge still finds the body)
  const pick = (x, y) => pick1(x, y) || [[1, 0], [-1, 0], [0, 1], [0, -1]].reduce((h, [dx, dy]) => h || pick1(x + dx, y + dy), null);
  const pick1 = (x, y) => {
    const r = ren.domElement.getBoundingClientRect(); ray.setFromCamera(new Vector2((x - r.left) / r.width * 2 - 1, -(y - r.top) / r.height * 2 + 1), cam);
    // 0.2.0: the see-through Boundary ghost does not block picks on the bodies inside it
    const hits = ray.intersectObjects(bodies.children.filter(m => m.visible), false), h = hits.find(x => !GHOST.has(roles[bodies.children.indexOf(x.object)])) || hits[0];
    // 0.2.0-alpha.10: off = the body's explode offset (model point = point − off); px = model units per screen pixel there
    return h ? { body: bodies.children.indexOf(h.object), tri: h.faceIndex, point: h.point.toArray(), off: h.object.position.toArray(), px: pxScale(h.point) } : null;
  };
  // 0.2.0-alpha.10: hover callback (point / face picking shows what a click would select); one pick per animation frame
  let onHover = null, hoverAt = null, hoverRaf = 0;
  ren.domElement.addEventListener('pointermove', e => {
    if (!onHover || (e.buttons & 1)) return; hoverAt = e;
    if (!hoverRaf) hoverRaf = requestAnimationFrame(() => { hoverRaf = 0; const ev = hoverAt; if (onHover && ev) onHover(pick(ev.clientX, ev.clientY), ev); });
  });
  ren.domElement.addEventListener('pointerleave', () => { if (onHover) onHover(null, null); });
  // 0.2.0-alpha.11: Rotate / Select mode. In Select a left drag draws a box and selects every visible body it touches
  // (onBoxSelect(list, event)); the camera still pans (right button) and zooms (wheel). A click picks one body as before.
  let mode = 'rotate', onBox = null; const boxEl = document.createElement('div'); boxEl.className = 'selbox'; boxEl.hidden = true; el.appendChild(boxEl);
  // the left button is the box in Select (no rotate, and no Shift / Ctrl + drag pan either); right-drag pans, wheel zooms
  const applyMode = () => {
    const sel = mode === 'select'; if ('enableRotate' in ctl) ctl.enableRotate = !sel; if ('noRotate' in ctl) ctl.noRotate = sel;
    if (ctl.mouseButtons) { ctl.userData ??= {}; if (!('left' in ctl.userData)) ctl.userData.left = ctl.mouseButtons.LEFT; ctl.mouseButtons.LEFT = sel ? -1 : ctl.userData.left; }
    el.classList.toggle('selmode', sel); };
  const boxRect = (a, e) => { const r = ren.domElement.getBoundingClientRect(); return { x0: Math.min(a[0], e.clientX) - r.left, y0: Math.min(a[1], e.clientY) - r.top, x1: Math.max(a[0], e.clientX) - r.left, y1: Math.max(a[1], e.clientY) - r.top }; };
  ren.domElement.addEventListener('pointerdown', e => { down = e.button === 0 ? [e.clientX, e.clientY] : null; });
  ren.domElement.addEventListener('pointermove', e => {
    if (!down || mode !== 'select' || !(e.buttons & 1) || Math.hypot(e.clientX - down[0], e.clientY - down[1]) <= CLICK_PX) return;
    const b = boxRect(down, e); boxEl.hidden = false; boxEl.style.left = b.x0 + 'px'; boxEl.style.top = b.y0 + 'px'; boxEl.style.width = (b.x1 - b.x0) + 'px'; boxEl.style.height = (b.y1 - b.y0) + 'px';
  });
  ren.domElement.addEventListener('pointerup', e => {
    if (!down || e.button !== 0) return; const moved = Math.hypot(e.clientX - down[0], e.clientY - down[1]), a = down; down = null; boxEl.hidden = true;
    if (moved <= CLICK_PX) return onClick(pick(e.clientX, e.clientY), e);
    if (mode === 'select') { const b = boxRect(a, e); onBox?.(boxHits(b.x0, b.y0, b.x1, b.y1), e); }
  });
  // every visible body with a vertex inside the box or a triangle that crosses it (screen px, canvas-relative)
  function boxHits(x0, y0, x1, y1) {
    const W = el.clientWidth, H = el.clientHeight, out = []; cam.updateMatrixWorld(); const PV = new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const segHit = (ax, ay, bx, by) => { // segment vs rectangle (Liang–Barsky)
      let t0 = 0, t1 = 1; const dx = bx - ax, dy = by - ay;
      for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) { if (p === 0) { if (q < 0) return false; } else { const t = q / p; if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; } } }
      return true; };
    const inTri = (px, py, ax, ay, bx, by, cx, cy) => { const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by), d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy), d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay); return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)); };
    bodies.children.forEach((m, i) => {
      if (!m.visible) return; m.updateMatrixWorld(); const M = new Matrix4().multiplyMatrices(PV, m.matrixWorld).elements, P = m.geometry.attributes.position.array, n = P.length / 3;
      const sx = new Float32Array(n), sy = new Float32Array(n), ok = new Uint8Array(n);
      for (let k = 0; k < n; k++) {
        const x = P[3 * k], y = P[3 * k + 1], z = P[3 * k + 2], w = M[3] * x + M[7] * y + M[11] * z + M[15]; if (w <= 1e-9) continue;
        const X = (M[0] * x + M[4] * y + M[8] * z + M[12]) / w, Y = (M[1] * x + M[5] * y + M[9] * z + M[13]) / w, Z = (M[2] * x + M[6] * y + M[10] * z + M[14]) / w; if (Z < -1 || Z > 1) continue;
        sx[k] = (X + 1) / 2 * W; sy[k] = (1 - Y) / 2 * H; ok[k] = 1;
        if (sx[k] >= x0 && sx[k] <= x1 && sy[k] >= y0 && sy[k] <= y1) { out.push(i); return; }
      }
      const I = m.geometry.index.array;
      for (let t = 0; t < I.length; t += 3) {
        const a = I[t], b = I[t + 1], c = I[t + 2]; if (!ok[a] || !ok[b] || !ok[c]) continue;
        if (Math.max(sx[a], sx[b], sx[c]) < x0 || Math.min(sx[a], sx[b], sx[c]) > x1 || Math.max(sy[a], sy[b], sy[c]) < y0 || Math.min(sy[a], sy[b], sy[c]) > y1) continue;
        if (segHit(sx[a], sy[a], sx[b], sy[b]) || segHit(sx[b], sy[b], sx[c], sy[c]) || segHit(sx[c], sy[c], sx[a], sy[a]) || inTri(x0, y0, sx[a], sy[a], sx[b], sy[b], sx[c], sy[c])) { out.push(i); return; }
      }
    });
    return out;
  }
  // 0.2.0 roles: hub tinted blue-green, boundary a see-through ghost, existing counterweight orange, ignore faded
  let roles = [];
  // 0.2.0-alpha.11: each role has its own colour (src/roles.js), the same as the name-line tint in the parts list;
  // clearance spaces stay see-through ghosts, Ignore stays faded; gen: an older generated piece (magenta)
  const ROLE_LOOK = Object.fromEntries(ROLES.map(r => [r.id, { color: r.color, opacity: r.sec === 'space' ? 0.16 : r.id === 'ignore' ? 0.35 : r.id === 'orbit' ? 0.85 : 0.9 }]));
  ROLE_LOOK.gen = { color: 0xd6309a, opacity: 0.97 };
  const GHOST = new Set(['clrc', 'clra', 'clrb']); // gen: the generated counterweight (magenta)
  // 0.2.0-alpha.9 visualization options, as in the 3D PDF Extractor: display mode, background, floor grid, projection,
  // explode, orbit mode and line options (dimmed hidden edges, triangle-mesh overlay, flat shading). No PRC wires here.
  const opt = { display: 'shaded', background: 'default', grid: false, projection: 'perspective', explode: 0, orbit: 'turntable', lines: { hidden: false, mesh: false, flat: false } };
  const PALETTE = [0x5b8def, 0xe8902a, 0x3a8f8a, 0xd6309a, 0x7a2bd6, 0x2b9a46, 0xc9a227, 0xd0343c, 0x2a9ac9, 0x8a6d3b, 0x6b7fa8, 0xa83a6b];
  const paint = () => bodies.children.forEach((m, i) => {
    const on = sel.has(i), look = ROLE_LOOK[roles[i]], M = m.material, d = opt.display;
    M.color.setHex(look ? look.color : m.userData.color); M.depthWrite = !GHOST.has(roles[i]) && d !== 'xray';
    M.emissive.setHex(on ? 0x1f5fd6 : 0); M.emissiveIntensity = on ? 0.55 : 1;
    M.opacity = look ? (on ? Math.max(look.opacity, 0.35) : look.opacity) : on ? 1 : 0.85;
    if (d === 'xray') M.opacity = Math.min(M.opacity, on ? 0.45 : 0.22);
    M.visible = d !== 'wireframe' && d !== 'brep-faces';
    if (M.flatShading !== opt.lines.flat) { M.flatShading = opt.lines.flat; M.needsUpdate = true; }
    decorate(m, on);
  });
  // per-mesh decorations (built lazily, cached in userData): feature edges, hidden edges, triangle wireframe, face groups
  function edgesOf(m) { return m.userData.edges ??= new EdgesGeometry(m.geometry, 30); }
  function child(m, key, make) { let c = m.userData[key]; if (!c) { c = m.userData[key] = make(); c.userData.deco = true; m.add(c); } return c; }
  function decorate(m, on) {
    const d = opt.display, wantEdges = d === 'shaded-edges' || d === 'wireframe' || d === 'brep-faces';
    if (wantEdges || m.userData.edgeLines) { const L = child(m, 'edgeLines', () => new LineSegments(edgesOf(m), new LineBasicMaterial({ color: 0x1d2330, transparent: true }))); L.visible = wantEdges; L.material.color.setHex(d === 'wireframe' ? (on ? 0x1f5fd6 : 0x1d2330) : on ? 0x1f5fd6 : 0x2a3040); L.material.opacity = d === 'wireframe' ? 1 : 0.75; }
    if (opt.lines.hidden || m.userData.hidLines) { const H = child(m, 'hidLines', () => { const l = new LineSegments(edgesOf(m), new LineBasicMaterial({ color: 0x1d2330, transparent: true, opacity: 0.22, depthFunc: GreaterDepth, depthWrite: false })); l.renderOrder = 3; return l; }); H.visible = opt.lines.hidden; }
    if (opt.lines.mesh || m.userData.meshLines) { const W = child(m, 'meshLines', () => new LineSegments(new WireframeGeometry(m.geometry), new LineBasicMaterial({ color: 0x3355aa, transparent: true, opacity: 0.35 }))); W.visible = opt.lines.mesh; }
    if (d === 'brep-faces' || m.userData.faceMesh) { const F = child(m, 'faceMesh', () => faceMesh(m)); F.visible = d === 'brep-faces'; for (const fm of [].concat(F.material)) { fm.emissive?.setHex(on ? 0x1f5fd6 : 0); fm.emissiveIntensity = on ? 0.45 : 1; if (fm.flatShading !== opt.lines.flat) { fm.flatShading = opt.lines.flat; fm.needsUpdate = true; } } }
  }
  // Face groups: one colour per B-rep face (triangle ranges from the import), else per body
  function faceMesh(m) {
    const g = m.geometry, fr = m.userData.faces || [], mats = PALETTE.map(c => new MeshStandardMaterial({ color: c, metalness: 0.2, roughness: 0.6 }));
    const fg = g.clone(); fg.clearGroups();
    if (fr.length >= 2) for (let k = 0; k < fr.length; k += 2) fg.addGroup(fr[k] * 3, (fr[k + 1] - fr[k] + 1) * 3, (k / 2) % PALETTE.length);
    else fg.addGroup(0, g.index ? g.index.count : g.attributes.position.count, (m.userData.n || 0) % PALETTE.length);
    const f = new Mesh(fg, mats); f.raycast = () => { }; return f;
  }
  function paintRot() { rotGrp.children.forEach(m => { const M = m.material, d = opt.display; M.visible = d !== 'wireframe' && d !== 'brep-faces'; M.opacity = d === 'xray' ? 0.3 : 0.97; M.depthWrite = d !== 'xray'; if (M.flatShading !== opt.lines.flat) { M.flatShading = opt.lines.flat; M.needsUpdate = true; } decorate(m, false); }); }
  // hidden edges are drawn with depthFunc GreaterDepth (only where something is in front); nothing to do per frame
  function syncHidden() { }
  const meshOf = b => {
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(b.pos32 || (b.pos instanceof Float32Array ? b.pos : new Float32Array(b.pos)), 3));
    if (b.nrm) g.setAttribute('normal', new BufferAttribute(b.nrm instanceof Float32Array ? b.nrm : new Float32Array(b.nrm), 3)); else g.computeVertexNormals();
    g.setIndex(new BufferAttribute(b.idx instanceof Uint32Array ? b.idx : new Uint32Array(b.idx), 1));
    const m = new Mesh(g, new MeshStandardMaterial({ color: b.color || 0x9aa4b2, metalness: 0.3, roughness: 0.6, transparent: true, opacity: 0.85 }));
    m.userData.color = b.color || 0x9aa4b2; m.userData.faces = b.faces || []; m.visible = b.on; return m;
  };
  // explode: every body (and generated rotor piece) moves away from the model centre by k × its centre offset
  function applyExplode() {
    const k = opt.explode / 100, all = [...bodies.children, ...rotGrp.children]; if (!all.length) return;
    const bb = new Box3(); for (const m of all) { m.position.set(0, 0, 0); m.updateMatrixWorld(); bb.expandByObject(m); }
    const c = bb.getCenter(new Vector3());
    for (const m of all) { if (!k) continue; m.geometry.computeBoundingBox(); const mc = m.geometry.boundingBox.getCenter(new Vector3()); m.position.copy(mc.sub(c).multiplyScalar(k)); }
    voxGrp.position.set(0, 0, 0); voxGrp.visible = opt.voxels && !k; // the voxel preview is drawn only unexploded
  }
  function setBackground(key) {
    opt.background = key in BG || key === 'gradient' ? key : 'default';
    if (opt.background === 'gradient') {
      const c = document.createElement('canvas'); c.width = 2; c.height = 256; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
      gr.addColorStop(0, '#000000'); gr.addColorStop(1, '#ffffff'); g.fillStyle = gr; g.fillRect(0, 0, 2, 256);
      const t = new CanvasTexture(c); t.colorSpace = 'srgb'; scene.background?.dispose?.(); scene.background = t;
    } else { scene.background?.dispose?.(); scene.background = new Color(BG[opt.background]); }
  }
  function setGrid(on) {
    opt.grid = !!on; clear(gridGrp); if (!opt.grid) return;
    const all = [...bodies.children, ...rotGrp.children].filter(m => m.visible), bb = new Box3(); for (const m of all) bb.expandByObject(m);
    const sz = bb.isEmpty() ? 200 : Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y) * 1.6 || 200, step = 10 ** Math.floor(Math.log10(sz / 10));
    const n = Math.max(2, Math.round(sz / step)), dark = opt.background === 'black' || opt.background === 'gradient';
    const g = new GridHelper(n * step, n, dark ? 0x8a93a6 : 0x6b7385, dark ? 0x454b58 : 0xc3c8d2); g.rotation.x = Math.PI / 2; // floor = XY plane (Z up)
    const c = bb.isEmpty() ? new Vector3() : bb.getCenter(new Vector3()); g.position.set(c.x, c.y, bb.isEmpty() ? 0 : bb.min.z); g.name = 'floor-grid'; gridGrp.add(g);
  }
  function setControls(mode) {
    const t = ctl.target.clone(); ctl.dispose();
    orbitMode = mode === 'free' ? 'free' : 'turntable'; opt.orbit = orbitMode;
    if (orbitMode === 'free') { ctl = new TrackballControls(cam, ren.domElement); ctl.rotateSpeed = 3; ctl.zoomSpeed = 1.2; ctl.panSpeed = 0.8; ctl.staticMoving = true; }
    else { cam.up.set(0, 0, 1); ctl = new OrbitControls(cam, ren.domElement); }
    ctl.target.copy(t); ctl.update(); applyMode?.();
  }
  function setProjection(p) {
    const next = p === 'orthographic' ? ocam : pcam; if (next === cam) return; opt.projection = p === 'orthographic' ? 'orthographic' : 'perspective';
    next.position.copy(cam.position); next.up.copy(cam.up); next.near = cam.near; next.far = cam.far; next.quaternion.copy(cam.quaternion);
    cam = next; ctl.object = cam; if (cam === ocam) { ocam.zoom = 1; orthoFrustum(); } else cam.updateProjectionMatrix(); ctl.update();
  }
  let home = null; // camera at the last fit (Reset returns here)
  function preset(key) {
    const bb = new Box3().setFromObject(bodies.children.length ? bodies : tools); if (bb.isEmpty() && key !== 'reset') return;
    const c = bb.isEmpty() ? new Vector3() : bb.getCenter(new Vector3()), d = (bb.isEmpty() ? 100 : bb.getSize(new Vector3()).length()) * 1.5;
    const dir = { iso: [0.8, -1, 0.7], top: [0, -1e-4, 1], front: [0, -1, 0], right: [1, 0, 0] }[key]; // top: a hair off vertical (Z-up turntable)
    if (key === 'reset') { if (!home) return; ctl.target.copy(home.t); cam.position.copy(home.p); cam.up.set(0, 0, 1); }
    else { ctl.target.copy(c); cam.position.copy(c).add(new Vector3(...dir).normalize().multiplyScalar(d)); cam.up.set(0, 0, 1); }
    if (cam === ocam) { ocam.zoom = 1; orthoFrustum(); } cam.lookAt(ctl.target); ctl.update();
  }
  let size = 100;
  return {
    setBodies(list) {
      clear(bodies);
      list.forEach((b, n) => { const m = meshOf(b); m.userData.n = n; bodies.add(m); });
      sel = new Set(); paint(); if (opt.explode) applyExplode();
    },
    // 0.2.0-alpha.4 (L15): add / replace / remove one body (the generated piece) without rebuilding the others
    setBody(i, b) { const old = bodies.children[i]; if (old) { bodies.remove(old); old.geometry.dispose(); old.material.dispose(); } const m = meshOf(b); bodies.add(m); if (i < bodies.children.length - 1) { bodies.children.splice(bodies.children.indexOf(m), 1); bodies.children.splice(i, 0, m); } paint(); },
    removeBody(i) { const old = bodies.children[i]; if (!old) return; bodies.remove(old); old.geometry.dispose(); old.material.dispose(); sel = new Set([...sel].filter(j => j !== i).map(j => j > i ? j - 1 : j)); paint(); },
    fit() {
      const bb = new Box3().setFromObject(bodies.children.length ? bodies : tools); if (bb.isEmpty()) return;
      const c = bb.getCenter(new Vector3()); size = bb.getSize(new Vector3()).length() || 100;
      ctl.target.copy(c); cam.position.copy(c).add(new Vector3(0.8, -1, 0.7).multiplyScalar(size)); cam.up.set(0, 0, 1);
      for (const k of [pcam, ocam]) { k.near = size / 1000; k.far = size * 100; } if (cam === ocam) { ocam.zoom = 1; orthoFrustum(); } else cam.updateProjectionMatrix();
      cam.lookAt(c); ctl.update(); home = { t: c.clone(), p: cam.position.clone() }; if (opt.grid) setGrid(true);
    },
    // ---- 0.2.0-alpha.9 visualization options (src/viewbar.js) ----
    setDisplay(mode) { if (['shaded-edges', 'brep-faces', 'shaded', 'wireframe', 'xray'].includes(mode)) { opt.display = mode; paint(); paintRot(); } },
    setBackground(k) { setBackground(k); if (opt.grid) setGrid(true); },
    setGrid, preset, setProjection, setOrbit: setControls,
    setExplode(p) { opt.explode = Math.max(0, Math.min(100, +p || 0)); applyExplode(); },
    setLine(k, on) { if (k in opt.lines) { opt.lines[k] = !!on; paint(); paintRot(); } },
    options: () => JSON.parse(JSON.stringify({ ...opt, camera: cam.isOrthographicCamera ? 'orthographic' : 'perspective', controls: ctl instanceof TrackballControls ? 'trackball' : 'orbit' })),
    background: () => scene.background?.isColor ? '#' + scene.background.getHexString() : scene.background ? 'gradient' : null,
    decorations: () => bodies.children.map(m => ({ edges: !!m.userData.edgeLines?.visible, hidden: !!m.userData.hidLines?.visible, mesh: !!m.userData.meshLines?.visible, faces: !!m.userData.faceMesh?.visible, surface: m.material.visible, flat: m.material.flatShading, x: m.position.x, y: m.position.y, z: m.position.z })),
    cameraState: () => ({ p: cam.position.toArray().map(v => +v.toFixed(4)), t: ctl.target.toArray().map(v => +v.toFixed(4)), up: cam.up.toArray(), ortho: !!cam.isOrthographicCamera }),
    // ---- 0.2.0-alpha.9 rotor pieces (generated, own group; not in the body list) and their voxel preview ----
    setRotorPieces(list) {
      clear(rotGrp);
      for (const p of list || []) { const m = meshOf({ ...p, on: true }); m.userData.color = p.color; m.material.color.setHex(p.color); m.material.opacity = 0.97; m.name = 'rotor-piece'; m.userData.label = p.name; m.raycast = () => { }; rotGrp.add(m); }
      paintRot(); applyExplode(); if (opt.grid) setGrid(true);
    },
    setVoxels(sets) {
      clear(voxGrp);
      for (const v of sets || []) {
        const n = v.pts.length / 3; if (!n) continue;
        const im = new InstancedMesh(new BoxGeometry(v.cell, v.cell, v.cell), new MeshStandardMaterial({ color: v.color, transparent: true, opacity: 0.55, metalness: 0.1, roughness: 0.8 }), n), M4 = new Matrix4();
        for (let i = 0; i < n; i++) im.setMatrixAt(i, M4.makeTranslation(v.pts[3 * i], v.pts[3 * i + 1], v.pts[3 * i + 2]));
        im.instanceMatrix.needsUpdate = true; im.name = 'voxels'; im.raycast = () => { }; voxGrp.add(im);
      }
      applyExplode();
    },
    showVoxels(on) { opt.voxels = !!on; voxGrp.visible = opt.voxels && !opt.explode; },
    showRotorPieces(on) { rotGrp.visible = !!on; },
    rotorState: () => ({ pieces: rotGrp.children.length, piecesVisible: rotGrp.visible, voxelSets: voxGrp.children.length, voxels: voxGrp.children.reduce((a, m) => a + m.count, 0), voxelsVisible: voxGrp.visible }),
    setTools(list) {
      clear(tools);
      for (const t of list) {
        const ls = loops(t), sh = new Shape(); trace(sh, ls[0]);
        for (const h of ls.slice(1)) { const p = new Path(); trace(p, h); sh.holes.push(p); }
        const m = new Mesh(new ExtrudeGeometry(sh, { depth: t.h, bevelEnabled: false, curveSegments: 64 }),
          new MeshStandardMaterial({ color: t.sign < 0 ? 0xd0343c : t.role === 'swinglink' ? 0x2b9a66 : 0xe8902a, transparent: t.sign < 0, opacity: t.sign < 0 ? 0.55 : 1 }));
        m.rotation.order = 'ZYX'; m.rotation.set(t.rx * Math.PI / 180, t.ry * Math.PI / 180, t.rz * Math.PI / 180); m.position.set(t.x, t.y, t.z); tools.add(m);
      }
    },
    // r: imbalance result, fr: axis frame (origin = axis point), com: world CoM, span: body extent along w.
    setMarks(r, fr, com, span) {
      clear(marks);
      const s = size, Rt = v => new Vector3(fr.R[0] * v[0] + fr.R[3] * v[1] + fr.R[6] * v[2], fr.R[1] * v[0] + fr.R[4] * v[1] + fr.R[7] * v[2], fr.R[2] * v[0] + fr.R[5] * v[1] + fr.R[8] * v[2]);
      const at = z => Rt([0, 0, z]).add(new Vector3(...fr.o));
      const z0 = Math.min(span[0], 0) - s * 0.15, z1 = Math.max(span[1], 0) + s * 0.15;
      // spin axis through its point (0.2.0: drawn through the whole model): line + thin cylinder over the span
      // (+15 % of the model size each side), arrow head along +w, ringed marker at the axis point
      marks.add(new Line(new BufferGeometry().setFromPoints([at(z0), at(z1)]), new LineBasicMaterial({ color: 0x1d2330 })));
      const rod = new Mesh(new CylinderGeometry(s * 0.0025, s * 0.0025, z1 - z0, 10), new MeshBasicMaterial({ color: 0x1d6fd6, transparent: true, opacity: 0.9, depthTest: false }));
      rod.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), Rt([0, 0, 1]).normalize()); rod.position.copy(at((z0 + z1) / 2)); rod.renderOrder = 8; rod.name = 'axis-rod'; marks.add(rod);
      const head = new ArrowHelper(Rt([0, 0, 1]), at(z1 - s * 0.06), s * 0.08, 0x1d6fd6, s * 0.06, s * 0.03); head.traverse(o => { if (o.material) o.material.depthTest = false; o.renderOrder = 9; }); head.name = 'axis-arrow'; marks.add(head);
      const dot = new Mesh(new SphereGeometry(s * 0.01, 14, 10), new MeshBasicMaterial({ color: 0x1d6fd6, depthTest: false })); dot.position.copy(at(0)); dot.renderOrder = 9; dot.name = 'axis-point'; marks.add(dot);
      const ring = new Mesh(new SphereGeometry(s * 0.016, 14, 10), new MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.6 })); ring.position.copy(at(0)); ring.renderOrder = 8; marks.add(ring);
      if (!r || !r.m) return;
      const ball = new Mesh(new SphereGeometry(s * 0.012, 16, 12), new MeshBasicMaterial({ color: 0xd0343c, depthTest: false })); ball.position.set(...com); ball.renderOrder = 9; marks.add(ball);
      const arrow = (v, z, col, mag, ref) => { if (!(mag > ref)) return; const d = Rt([v[0], v[1], 0]).normalize(), a = new ArrowHelper(d, at(z), s * (0.12 + 0.18 * Math.min(1, Math.log10(1 + mag / ref) / 4)), col, s * 0.03, s * 0.015); a.traverse(o => { if (o.material) o.material.depthTest = false; o.renderOrder = 10; }); marks.add(a); };
      const tiny = 1e-6 * r.m * s, [a0, a1] = span;
      arrow(r.U, r.zc, 0xd0343c, r.Umag, tiny);
      const half = (a1 - a0) / 2 || s / 4; arrow(r.C, r.zc + half, 0x2a62c9, r.Cmag, tiny * half); arrow(r.C.map(v => -v), r.zc - half, 0x2a62c9, r.Cmag, tiny * half);
    },
    setRoles(list) { roles = list.slice(); paint(); },
    roles: () => roles.slice(),
    // drive pin: a line along the pin axis between world points a and b, plus a marker at a
    setPin(a, b) {
      clear(pinGrp); if (!a) return;
      const A = new Vector3(...a), B = new Vector3(...b), L = A.distanceTo(B) || 1;
      const ln = new Line(new BufferGeometry().setFromPoints([A, B]), new LineBasicMaterial({ color: 0x7a2bd6, depthTest: false })); ln.renderOrder = 12; pinGrp.add(ln);
      const rod = new Mesh(new CylinderGeometry(size * 0.002, size * 0.002, L, 8), new MeshBasicMaterial({ color: 0x7a2bd6, depthTest: false, transparent: true, opacity: 0.9 }));
      rod.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), B.clone().sub(A).normalize()); rod.position.copy(A).add(B).multiplyScalar(0.5); rod.renderOrder = 12; pinGrp.add(rod);
      const m = new Mesh(new SphereGeometry(size * 0.009, 12, 8), new MeshBasicMaterial({ color: 0x7a2bd6, depthTest: false })); m.position.set(...a); m.renderOrder = 12; pinGrp.add(m);
    },
    hasPin: () => pinGrp.children.length > 0,
    // generator axial band: two translucent discs (radius r, mm) square to the axis at w0 and w1, plus a faint slab between
    setBand(fr, w0, w1, r) {
      clear(bandGrp); if (fr == null || !(w1 > w0) || !(r > 0)) return;
      const ax = new Vector3(fr.R[6], fr.R[7], fr.R[8]), at = w => new Vector3(...fr.o).add(ax.clone().multiplyScalar(w)), q = new Vector3(0, 1, 0);
      const disc = (w, name) => { const m = new Mesh(new CylinderGeometry(r, r, Math.max((w1 - w0) * 0.004, size * 1e-4), 64, 1, true), new MeshBasicMaterial({ color: 0xd6309a, transparent: true, opacity: 0.18, depthWrite: false, side: 2 })); m.quaternion.setFromUnitVectors(q, ax); m.position.copy(at(w)); m.name = name; bandGrp.add(m);
        const cap = new Mesh(new CylinderGeometry(r, r, 1e-6, 64), new MeshBasicMaterial({ color: 0xd6309a, transparent: true, opacity: 0.12, depthWrite: false, side: 2 })); cap.quaternion.copy(m.quaternion); cap.position.copy(at(w)); bandGrp.add(cap); };
      disc(w0, 'band-0'); disc(w1, 'band-1');
      const slab = new Mesh(new CylinderGeometry(r, r, w1 - w0, 64, 1, true), new MeshBasicMaterial({ color: 0xd6309a, transparent: true, opacity: 0.07, depthWrite: false, side: 2 }));
      slab.quaternion.setFromUnitVectors(q, ax); slab.position.copy(at((w0 + w1) / 2)); slab.name = 'band-slab'; bandGrp.add(slab);
    },
    bandDrawn: () => ['band-0', 'band-1'].every(n => bandGrp.getObjectByName(n)),
    // check mode: small red markers at vertices found outside the boundary (flat xyz list, capped)
    setOutside(flat) {
      clear(outGrp); if (!flat || !flat.length) return;
      const n = Math.min(flat.length / 3, 20000), h = size * 0.003, P = new Float32Array(n * 18), I = new Uint32Array(n * 24);
      const off = [[h, 0, 0], [-h, 0, 0], [0, h, 0], [0, -h, 0], [0, 0, h], [0, 0, -h]], F = [0, 2, 4, 2, 1, 4, 1, 3, 4, 3, 0, 4, 2, 0, 5, 1, 2, 5, 3, 1, 5, 0, 3, 5];
      for (let i = 0; i < n; i++) { for (let k = 0; k < 6; k++) for (let c = 0; c < 3; c++) P[18 * i + 3 * k + c] = flat[3 * i + c] + off[k][c]; for (let k = 0; k < 24; k++) I[24 * i + k] = 6 * i + F[k]; }
      const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(P, 3)); g.setIndex(new BufferAttribute(I, 1));
      const m = new Mesh(g, new MeshBasicMaterial({ color: 0xff1030, depthTest: false })); m.renderOrder = 13; outGrp.add(m);
    },
    outsideCount: () => outGrp.children.length ? outGrp.children[0].geometry.attributes.position.count / 6 : 0,
    axisDrawn: () => ['axis-rod', 'axis-arrow', 'axis-point'].every(n => marks.getObjectByName(n)),
    setPicks(points) { clear(picks); for (const p of points) { const m = new Mesh(new SphereGeometry(size * 0.007, 12, 8), new MeshBasicMaterial({ color: 0x7a2bd6, depthTest: false })); m.position.set(...p); m.renderOrder = 11; picks.add(m); } },
    showBody(i, on) { if (bodies.children[i]) bodies.children[i].visible = on; },
    select(idx) { sel = new Set(Array.isArray(idx) ? idx : idx >= 0 ? [idx] : []); paint(); },
    setAssemblyCG(c, stale = false) {
      clear(cgGrp); clear(cgLine); cgRoot = null; cgLabel.hidden = true;
      if (!c) return;
      const g = new Group(), mat = (col) => new MeshBasicMaterial({ color: col, depthTest: false, depthWrite: false, transparent: true });
      const halo = new Mesh(new SphereGeometry(11, 20, 16), mat(0x1d2330)), ball = new Mesh(new SphereGeometry(8, 20, 16), mat(stale ? 0xb89a00 : 0xffcc00));
      halo.renderOrder = 20; ball.renderOrder = 21; g.add(halo, ball);
      const up = new Vector3(0, 1, 0);
      for (const d of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
        const m = new Mesh(new CylinderGeometry(1.6, 1.6, 28, 8), mat(stale ? 0xb89a00 : 0xffe066));
        m.quaternion.setFromUnitVectors(up, new Vector3(...d)); m.renderOrder = 22; g.add(m);
      }
      g.position.set(...c); cgGrp.add(g); cgRoot = g;
      cgLabel.textContent = stale ? 'CG (stale)' : 'CG'; cgLabel.classList.toggle('stale', !!stale);
      if (Math.hypot(...c) > 1e-9) cgLine.add(dashLine([0, 0, 0], c, stale ? 0xb89a00 : 0xc4a000));
      syncMarks();
    },
    hasAssemblyCG: () => !!cgRoot,
    hasOrigin: () => true,
    hasOriginToCG: () => cgLine.children.length > 0,
    // for tests: confirm the overlay pass and that marker materials will not be hidden by transparent bodies
    markerOverlay() {
      const mats = [];
      overlay.traverse(o => { const m = o.material; if (m) mats.push({ depthTest: !!m.depthTest, depthWrite: !!m.depthWrite, transparent: !!m.transparent, renderOrder: o.renderOrder }); });
      return { pass: 'overlay', count: mats.length, mats };
    },
    onClick(f) { onClick = f; },
    onBoxSelect(f) { onBox = f; },
    bodyLook: i => { const m = bodies.children[i]; return m ? { color: m.material.color.getHex(), opacity: m.material.opacity, visible: m.visible } : null; }, // test hook
    setMode(m) { mode = m === 'select' ? 'select' : 'rotate'; applyMode(); }, mode: () => mode,
    boxSelect: (x0, y0, x1, y1) => boxHits(x0, y0, x1, y1), // test hook (canvas px)
    // ---- 0.2.0-alpha.10: hover highlight while picking ----
    onHover(f) { onHover = f || null; if (!f) { hoverAt = null; } },
    // mark: { p: world point, kind: 'end' | 'arc' | 'mid' | 'surface', line: world polyline (flat xyz) | null, text } | null
    setSnapMark(mark) {
      clear(snapGrp); snapRoot = null; snapLabel.hidden = true; if (!mark) return;
      const col = { end: 0xff7a00, arc: 0x00a0c8, mid: 0x2aa84a, surface: 0x7a2bd6 }[mark.kind] ?? 0x7a2bd6, mat = () => new MeshBasicMaterial({ color: col, depthTest: false, depthWrite: false, transparent: true });
      if (mark.line?.length >= 6) {
        const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(Float32Array.from(mark.line), 3));
        const ln = new Line(g, new LineBasicMaterial({ color: col, depthTest: false, transparent: true })); ln.renderOrder = 30; ln.name = 'snap-edge'; snapGrp.add(ln);
        // WebGL draws lines 1 px wide: the edge is also drawn as thin rods (about 3 px across at the mark)
        const L = mark.line, r = 1.5 * pxScale(new Vector3(...mark.p)), up = new Vector3(0, 1, 0), rm = mat();
        for (let i = 0; i + 5 < L.length && i < 3 * 600; i += 3) {
          const a = new Vector3(L[i], L[i + 1], L[i + 2]), b = new Vector3(L[i + 3], L[i + 4], L[i + 5]), len = a.distanceTo(b); if (!(len > 0)) continue;
          const c = new Mesh(new CylinderGeometry(r, r, len, 6, 1, true), rm); c.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize()); c.position.copy(a).add(b).multiplyScalar(0.5); c.renderOrder = 30; snapGrp.add(c);
        }
      }
      const root = new Group(), halo = new Mesh(mark.kind === 'end' ? new BoxGeometry(13, 13, 13) : new SphereGeometry(7.5, 16, 12), new MeshBasicMaterial({ color: 0xffffff, depthTest: false, depthWrite: false, transparent: true, opacity: 0.9 }));
      const dot = new Mesh(mark.kind === 'end' ? new BoxGeometry(9, 9, 9) : mark.kind === 'mid' ? new ConeGeometry(6, 9, 3) : new SphereGeometry(5, 16, 12), mat());
      halo.renderOrder = 31; dot.renderOrder = 32; root.add(halo, dot); root.position.set(...mark.p); root.name = 'snap-mark'; snapGrp.add(root); snapRoot = root;
      snapLabel.textContent = mark.text || ''; snapLabel.className = 'snap-' + mark.kind; syncMarks();
    },
    // hovered B-rep face (face picks): triangles `tris` of body i drawn in a translucent highlight
    setFaceHighlight(i, tris) {
      clear(faceHi); const m = bodies.children[i]; if (!m || !tris?.length) return;
      const src = m.geometry.attributes.position.array, ix = m.geometry.index?.array, P = new Float32Array(tris.length * 9);
      tris.forEach((t, n) => { for (let k = 0; k < 3; k++) { const v = ix ? ix[3 * t + k] : 3 * t + k; for (let c = 0; c < 3; c++) P[9 * n + 3 * k + c] = src[3 * v + c]; } });
      const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(P, 3));
      const hm = new Mesh(g, new MeshBasicMaterial({ color: 0xff7a00, transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      hm.position.copy(m.position); hm.renderOrder = 6; hm.name = 'face-hover'; faceHi.add(hm);
    },
    snapState: () => ({ mark: !!snapRoot, kind: snapLabel.className.replace('snap-', ''), text: snapLabel.textContent, edge: !!snapGrp.getObjectByName('snap-edge'), face: faceHi.children.length > 0, p: snapRoot ? snapRoot.position.toArray() : null }),
    setCgRef(p) {
      clear(refGrp); refRoot = null; refLabel.hidden = true; if (!p) return;
      const g = new Group(), mat = new MeshBasicMaterial({ color: 0xc0168c, depthTest: false, depthWrite: false, transparent: true }), up = new Vector3(0, 1, 0);
      for (const d of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) { const m = new Mesh(new CylinderGeometry(1.2, 1.2, 22, 6), mat); m.quaternion.setFromUnitVectors(up, new Vector3(...d)); m.renderOrder = 23; g.add(m); }
      const b = new Mesh(new BoxGeometry(6, 6, 6), mat); b.renderOrder = 24; g.add(b); g.position.set(...p); g.name = 'cg-ref'; refGrp.add(g); refRoot = g; syncMarks();
    },
    hasCgRef: () => !!refRoot,
    // frame one body (same viewing direction); used by the screenshots / tests
    fitBody(i) {
      const m = bodies.children[i]; if (!m) return; const bb = new Box3().setFromObject(m), c = bb.getCenter(new Vector3()), d = bb.getSize(new Vector3()).length() || 1;
      const dir = cam.position.clone().sub(ctl.target).normalize(); ctl.target.copy(c); cam.position.copy(c).add(dir.multiplyScalar(d * 2.4)); if (cam === ocam) { ocam.zoom = 1; orthoFrustum(); } cam.lookAt(c); ctl.update();
    },
    // for tests (L15): stop / restart the render loop so a Long Tasks measurement sees the app's own main-thread work
    // and not software-GL frames (headless Chromium draws one frame in ~50 ms on SwiftShader)
    renderLoop(on) { ren.setAnimationLoop(on ? frame : null); },
    project(p) { const v = new Vector3(...p).project(cam), r = ren.domElement.getBoundingClientRect(); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; },
    pick, cursor(c) { ren.domElement.style.cursor = c; },
    // for tests: triad axis directions on screen (x right, y up)
    triadScreen() { return [0, 1, 2].map(k => { const v = new Vector3(+(k === 0), +(k === 1), +(k === 2)).applyMatrix4(tcam.matrixWorldInverse); return [+v.x.toFixed(3), +v.y.toFixed(3)]; }); },
    triadPx: TRIAD, highlighted: () => bodies.children.map((m, i) => sel.has(i)),
  };
}
// X/Y/Z arrows (red/green/blue) with canvas-texture sprite labels, unit length, in their own scene.
function makeTriad() {
  const s = new Scene(), up = new Vector3(0, 1, 0);
  s.add(new HemisphereLight(0xffffff, 0x667788, 3));
  [[0xd0343c, 'X'], [0x2b9a46, 'Y'], [0x2a62c9, 'Z']].forEach(([col, name], k) => {
    const d = new Vector3(+(k === 0), +(k === 1), +(k === 2)), mat = new MeshBasicMaterial({ color: col });
    const shaft = new Mesh(new CylinderGeometry(0.045, 0.045, 0.8, 10), mat), cone = new Mesh(new ConeGeometry(0.12, 0.3, 14), mat);
    for (const [m, at] of [[shaft, 0.4], [cone, 0.95]]) { m.quaternion.setFromUnitVectors(up, d); m.position.copy(d).multiplyScalar(at); s.add(m); }
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    g.font = 'bold 92px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 14; g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeText(name, 64, 70); g.fillStyle = '#' + col.toString(16).padStart(6, '0'); g.fillText(name, 64, 70);
    const tex = new CanvasTexture(c); tex.colorSpace = 'srgb'; tex.anisotropy = 4;
    const sp = new Sprite(new SpriteMaterial({ map: tex, depthTest: false })); sp.scale.setScalar(0.42); sp.position.copy(d).multiplyScalar(1.2); sp.renderOrder = 2; s.add(sp);
  });
  return s;
}
// Model-space origin at 0,0,0: small RGB arrows (same colours as the inset triad), sized in CSS pixels.
function makeOriginAxes() {
  const g = new Group(), up = new Vector3(0, 1, 0);
  const hub = new Mesh(new SphereGeometry(3, 12, 8), new MeshBasicMaterial({ color: 0x1d2330, depthTest: false, depthWrite: false, transparent: true }));
  hub.renderOrder = 15; g.add(hub);
  [[0xd0343c, [1, 0, 0]], [0x2b9a46, [0, 1, 0]], [0x2a62c9, [0, 0, 1]]].forEach(([col, dir]) => {
    const mat = new MeshBasicMaterial({ color: col, depthTest: false, depthWrite: false, transparent: true }), d = new Vector3(...dir);
    const shaft = new Mesh(new CylinderGeometry(1.2, 1.2, 20, 8), mat), cone = new Mesh(new ConeGeometry(3.2, 8, 10), mat);
    shaft.quaternion.setFromUnitVectors(up, d); shaft.position.copy(d).multiplyScalar(10);
    cone.quaternion.setFromUnitVectors(up, d); cone.position.copy(d).multiplyScalar(24);
    shaft.renderOrder = 16; cone.renderOrder = 16; g.add(shaft, cone);
  });
  return g;
}
// World-space dashed segment list (LineDashedMaterial is not in the tree-shaken bundle).
function dashLine(a, b, col) {
  const g = new Group(), len = Math.hypot(...b.map((v, i) => v - a[i]));
  if (!(len > 1e-9)) return g;
  const n = Math.max(8, Math.min(36, Math.round(len / 6))), dash = len / (n * 2), dir = b.map((v, i) => (v - a[i]) / len);
  const mat = new LineBasicMaterial({ color: col, depthTest: false, depthWrite: false, transparent: true });
  for (let i = 0; i < n; i++) {
    const t0 = i * 2 * dash, t1 = t0 + dash;
    const ln = new Line(new BufferGeometry().setFromPoints([new Vector3(...a.map((v, k) => v + dir[k] * t0)), new Vector3(...a.map((v, k) => v + dir[k] * t1))]), mat);
    ln.renderOrder = 14; g.add(ln);
  }
  return g;
}
function trace(p, segs) {
  p.moveTo(...segs[0].p);
  for (const s of segs) s.t === 'L' ? p.lineTo(...s.q) : p.absarc(0, 0, s.r, s.a0, s.a1, s.a1 < s.a0);
}
