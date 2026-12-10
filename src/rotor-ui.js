// 0.2.0-alpha.9: "Rotor balance" section — the scroll-pump rotor use case.
// What moves together: the Rotor (one or more bodies), the Driveshaft and existing counterweights spin on the pump axis;
// the Swinglink central portion rides on the drive pin and carries the Orbiting unit (scroll, tip seal and parts that
// ride with them). Part ('') bodies are stationary. Parts not in the file can be typed as a mass that rides with the
// orbiting unit or the swinglink, or ignored.
// Generated: (1) a crescent on the swinglink, centred on the swinglink's outer surface and touching it, that cancels the
// static imbalance of the orbiting unit + swinglink central portion; (2) two rotor counterweights at opposite ends of the
// rotor (clearances A and B) that cancel what is left of the whole rotating set — static and couple (two-plane), kept
// 180° apart in general (their masses may differ). Each piece stays inside its own clearance volume and outside every
// other body. The voxel result is a preview only; the pieces are smooth annular sectors (planes + cylinders), exported
// as exact solids (src/cad). No press angle is reported.
import { KGM3 } from './mass.js';
import { roleOf, roleIndex, REGION, roleLabel } from './roles.js';
import { MATERIALS, CUSTOM, preset, materialName, materialId, validRho, gcc } from './materials.js';
import { staticOf, bodyMoments, sumMoments, orbitU } from './statics.js';
import { frame } from './imbalance.js';
import { momZ, momAdd, pieceCadMesh, pieceCadHoles } from './rotor.js';
import { latin1, solidTable, subsetStep } from './step-meta.js';

export const ROT_DEFAULT = () => ({ orbitPos: 'model', extras: [], mats: { cres: { mode: 'follow', rho: null }, a: { mode: 'follow', rho: null }, b: { mode: 'follow', rho: null } }, voxels: false });
export const PIECES = [['cres', 'Swinglink counterweight', 0x2b9a66], ['a', 'Rotor counterweight A', 0xe8902a], ['b', 'Rotor counterweight B', 0xd6309a]];
const EXTRA_WITH = [['orbit', 'Orbiting scroll group'], ['swing', 'Swinglink hub group'], ['ignore', 'Ignore']];
const NAME_RE = /^[\p{L}\p{N} _.\-#()]{1,40}$/u;
// session field 'rotor' → settings (schema-checked; anything invalid is dropped and counted)
export function restoreRotor(j) {
  const r = ROT_DEFAULT(); let bad = 0; if (j == null) return { rot: r, bad };
  if (typeof j !== 'object' || Array.isArray(j)) return { rot: r, bad: 1 };
  if ('orbitPos' in j) { if (j.orbitPos === 'model' || j.orbitPos === 'pin') r.orbitPos = j.orbitPos; else bad++; }
  if ('voxels' in j) { if (typeof j.voxels === 'boolean') r.voxels = j.voxels; else bad++; }
  if ('extras' in j) {
    if (!Array.isArray(j.extras)) bad++;
    else for (const x of j.extras.slice(0, 50)) {
      if (x && typeof x === 'object' && typeof x.name === 'string' && NAME_RE.test(x.name) && typeof x.mass === 'number' && Number.isFinite(x.mass) && x.mass >= 0 && x.mass < 1e7 && EXTRA_WITH.some(w => w[0] === x.with)) r.extras.push({ name: x.name, mass: x.mass, with: x.with });
      else bad++;
    }
  }
  if ('mats' in j) {
    if (!j.mats || typeof j.mats !== 'object') bad++;
    else for (const k of ['cres', 'a', 'b']) if (k in j.mats) {
      const m = j.mats[k];
      if (m && (m.mode === 'follow' || preset(m.mode))) r.mats[k] = { mode: m.mode, rho: null };
      else if (m && m.mode === CUSTOM && typeof m.rho === 'number' && validRho(m.rho)) r.mats[k] = { mode: CUSTOM, rho: m.rho };
      else bad++;
    }
  }
  return { rot: r, bad };
}
export const exportRotor = r => ({ orbitPos: r.orbitPos, voxels: !!r.voxels, extras: r.extras.map(x => ({ ...x })), mats: JSON.parse(JSON.stringify(r.mats)) });

export function createRotor(ctx) {
  const { st, $, esc, fmt, view, status } = ctx;
  st.rot ??= ROT_DEFAULT();
  let res = null, rjob = null, xjob = null; // res: last solve { key, out }
  const B = () => st.bodies, hi = () => roleIndex(B());
  const list = k => k === 'hub' ? hi().hubs : hi()[k] || [];
  const momOf = idx => idx.length ? momZ(staticOf(sumMoments(idx.map(i => bodyMoments(B()[i]))), st.axis)) : { m: 0, U: [0, 0], Mz: [0, 0], Z: 0 };
  // material of a piece: follow (crescent → swinglink, counterweights → rotor), a preset, or a typed density
  function matOf(k) {
    const m = st.rot.mats[k], src = k === 'cres' ? B()[list('swing')[0]] : B()[list('hub')[0]];
    if (m.mode === 'follow') return src ? { rho: src.rho, name: `${materialName(src.mat ?? materialId(src.rho), src.rho)} (same as the ${k === 'cres' ? 'swinglink hub' : 'rotor'})` } : null;
    if (m.mode === CUSTOM) return validRho(m.rho) ? { rho: m.rho, name: `Custom ${+gcc(m.rho).toPrecision(6)}` } : null;
    const p = preset(m.mode); return p ? { rho: p.rho, name: p.name } : null;
  }
  // frame coordinates of a world point list → bbox centre (u, v) and max radius about it
  function swingGeom(idx) {
    const fr = frame(st.axis.p, st.axis.d), R = fr.R, o = fr.o; let lo = [1 / 0, 1 / 0], hi2 = [-1 / 0, -1 / 0]; const pts = [];
    for (const i of idx) { const P = B()[i].pos; for (let j = 0; j < P.length; j += 3) { const x = P[j] - o[0], y = P[j + 1] - o[1], z = P[j + 2] - o[2], u = R[0] * x + R[1] * y + R[2] * z, v = R[3] * x + R[4] * y + R[5] * z; pts.push(u, v); lo = [Math.min(lo[0], u), Math.min(lo[1], v)]; hi2 = [Math.max(hi2[0], u), Math.max(hi2[1], v)]; } }
    const c = [(lo[0] + hi2[0]) / 2, (lo[1] + hi2[1]) / 2]; let r = 0; for (let j = 0; j < pts.length; j += 2) r = Math.max(r, Math.hypot(pts[j] - c[0], pts[j + 1] - c[1]));
    return { c, r };
  }
  // The inputs of the solve: group moments (axis frame), with the typed extra masses and the orbit-position option.
  function inputs() {
    const r = hi(), notes = [], pin = ctx.pinNow();
    const mom = { rotor: momOf(r.hubs), shaft: momOf(r.shaft), cw: momOf(r.cw), swing: momOf(r.swing), orbit: momOf(r.orbit) };
    const at = (g, mass) => { const t = mom[g]; if (!(t.m > 0)) return null; const s = mass / t.m; return { m: mass, U: [t.U[0] * s, t.U[1] * s], Mz: [t.Mz[0] * s, t.Mz[1] * s], Z: t.Z * s }; };
    const extra = { orbit: [], swing: [] };
    for (const x of st.rot.extras) if (x.with !== 'ignore' && x.mass > 0) { const e = at(x.with, x.mass); if (e) extra[x.with].push(e); else notes.push(`${x.name}: no ${roleLabel(x.with)} body to ride with — ignored`); }
    mom.orbit = momAdd(mom.orbit, ...extra.orbit); mom.swing = momAdd(mom.swing, ...extra.swing);
    if (st.rot.orbitPos === 'pin') {
      if (!pin) notes.push('Orbit position "from the drive pin" needs a drive pin (Rotor static balance ▸ drive pin) — the modelled position is used');
      else { const o = mom.orbit, zc = o.m ? o.Z / o.m : 0, U = orbitU(o.m, pin); mom.orbit = { m: o.m, U, Mz: [U[0] * zc, U[1] * zc], Z: o.Z }; }
    }
    return { mom, notes };
  }
  // 0.2.0-alpha.11: Generate stays locked until every body has a role
  const missing = () => { const r = hi(), m = []; if (r.blank.length) m.push(`a role for every body (${r.blank.length} without one)`); if (!r.hubs.length) m.push(roleLabel('hub')); if (!r.swing.length) m.push(roleLabel('swing')); if (!r.orbit.length) m.push(roleLabel('orbit')); if (r.clrc < 0 && r.clra < 0 && r.clrb < 0) m.push(`a clearance space (${roleLabel('clrc')}, ${roleLabel('clra')}, ${roleLabel('clrb')})`); return m; };
  function key() {
    const r = hi(), ids = k => list(k).map(i => [B()[i].name, B()[i].rho, B()[i].pos.length]);
    return JSON.stringify([st.axis.p, st.axis.d, ['hub', 'shaft', 'cw', 'swing', 'orbit'].map(ids), [r.clrc, r.clra, r.clrb].map(i => i >= 0 ? [B()[i].name, B()[i].pos.length] : null), st.rot.extras, st.rot.orbitPos, st.rot.orbitPos === 'pin' ? ctx.pinNow() : null, PIECES.map(([k]) => matOf(k)?.rho ?? null)]);
  }
  const g3 = v => fmt(v, 5);
  function render() {
    const sec = $('#rotorsec'); if (!sec) return;
    const r = hi(), nm = i => esc(B()[i].name), names = a => a.length ? a.map(nm).join(', ') : '<span class="hint">none</span>', one = i => i >= 0 ? nm(i) : '<span class="hint">none</span>';
    const mass = idx => idx.reduce((a, i) => a + B()[i].sign * B()[i].vol.m * B()[i].rho * KGM3, 0);
    $('#rotroles').innerHTML = `<table class="rot-roles"><tr><th>Rotating with the shaft</th><td>${roleLabel('hub')}: ${names(r.hubs)}${r.hubs.length > 1 ? ` <small>(${r.hubs.length} bodies, one rotor, ${g3(mass(r.hubs))} g)</small>` : ''}<br>${roleLabel('shaft')}: ${names(r.shaft)}${r.cw.length ? `<br>${roleLabel('cw')}: ${names(r.cw)}` : ''}</td></tr>
      <tr><th>On the drive pin</th><td>${roleLabel('swing')}: ${names(r.swing)}<br>${roleLabel('orbit')}: ${names(r.orbit)}</td></tr>
      <tr><th>Clearance spaces</th><td>${roleLabel('clrc')}: ${one(r.clrc)} · ${roleLabel('clra')}: ${one(r.clra)} · ${roleLabel('clrb')}: ${one(r.clrb)}</td></tr></table>`;
    const miss = missing(); $('#rotmiss').innerHTML = miss.length ? `Set ${miss.map(esc).join(', ')} in the parts list (Role dropdown) to generate.` : '';
    $('#rotorbit').value = st.rot.orbitPos;
    $('#rotextra tbody').innerHTML = st.rot.extras.map((x, i) => `<tr><td><input data-xn="${i}" value="${esc(x.name)}" maxlength="40" aria-label="Name of extra mass ${i + 1}"></td><td><input type="number" step="any" min="0" data-xm="${i}" value="${esc(x.mass)}" aria-label="Mass of ${esc(x.name)}, g"></td><td><select data-xw="${i}" aria-label="${esc(x.name)} rides with">${EXTRA_WITH.map(([k, l]) => `<option value="${k}" ${x.with === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td><td><button data-xdel="${i}" title="Remove" aria-label="Remove ${esc(x.name)}">✕</button></td></tr>`).join('') || '<tr><td colspan="4" class="hint">none — add parts that are not in the file (e.g. a bearing) as a mass</td></tr>';
    $('#rotmats').innerHTML = PIECES.map(([k, l]) => { const m = st.rot.mats[k], am = matOf(k); return `<div class="row"><span class="rm-l">${l}</span> <select data-rmat="${k}" aria-label="Material of the ${l}"><option value="follow">Same as ${k === 'cres' ? 'swinglink hub' : 'rotor'}</option>${MATERIALS.map(p => `<option value="${p.id}">${p.name}</option>`).join('')}<option value="${CUSTOM}">Custom density…</option></select> <input type="number" step="any" min="0" data-rrho="${k}" placeholder="kg/m³" ${m.mode === CUSTOM ? '' : 'hidden'} value="${m.mode === CUSTOM && m.rho ? esc(m.rho) : ''}" aria-label="Density of the ${l}, kg/m³"> <span class="hint">${am ? `${esc(am.name)} · ${fmt(gcc(am.rho), 5)} g/cc` : m.mode === 'follow' ? `set the ${roleLabel(k === 'cres' ? 'swing' : 'hub')} first` : 'type a density'}</span></div>`; }).join('');
    for (const [k] of PIECES) { const s = sec.querySelector(`[data-rmat="${k}"]`); if (s) s.value = st.rot.mats[k].mode; }
    $('#rotgen').disabled = !!rjob || miss.length > 0;
    $('#rotvox').checked = !!st.rot.voxels;
    renderResult();
  }
  function renderResult() {
    const el = $('#rotout'); if (!res) { el.innerHTML = ''; $('#rotexport').disabled = true; $('#rotvoxl').hidden = true; return; }
    const stale = res.key !== key(), o = res.out, rows = PIECES.map(([k, l]) => { const p = o.pieces[k]; return p ? `<tr data-piece="${k}"><td>${l}</td><td><b>${g3(p.mass)}</b></td><td>${g3(p.vol)}</td><td>${g3(Math.hypot(...p.U))}</td><td>${fmt(p.s.z1 - p.s.z0, 4)} mm thick · r ${fmt(p.s.rin, 4)}…${fmt(p.s.rout, 4)} mm${p.s.holes?.length ? ` · <span data-holes="${p.s.holes.length}">${p.s.holes.length} hole${p.s.holes.length > 1 ? 's' : ''} Ø${p.s.holes.map(h => fmt(2 * h.r, 3)).join('/')}</span>` : ''}</td><td>${esc(p.matName || '')}</td></tr>` : `<tr><td>${l}</td><td colspan="5" class="hint">not generated</td></tr>`; }).join('');
    const sep = o.targets.sep, b0 = o.before, a0 = o.leftover;
    el.innerHTML = `${stale ? '<p class="flag" id="rotstale">⚠ The inputs changed — Generate again (export is off until then).</p>' : ''}
      <table class="rot-res"><tr><th>Piece</th><th>Mass g</th><th>Volume mm³</th><th>m·r g·mm</th><th>Size</th><th>Material</th></tr>${rows}</table>
      <table class="rot-res" id="rotresid"><tr><th></th><th>Static |U| g·mm</th><th>Couple |C| g·mm²</th></tr>
        <tr><td>Rotating set before</td><td>${g3(b0.mag)}</td><td>${g3(b0.cmag)}</td></tr>
        <tr><td>After the swinglink counterweight</td><td>${g3(o.afterCrescent.mag)}</td><td>${g3(o.afterCrescent.cmag)}</td></tr>
        <tr><td><b>Leftover</b> (all three pieces)</td><td><b id="rotleftU">${fmt(a0.mag, 3)}</b></td><td><b id="rotleftC">${fmt(a0.cmag, 3)}</b></td></tr></table>
      <p class="hint">Static and couple are both corrected (two planes: counterweights A and B).${sep != null ? ` Counterweights A and B are <b id="rotsep">${fmt(sep, 4)}°</b> apart${Math.abs(sep - 180) < 0.5 ? ' (opposite)' : ''}; their masses differ as needed.` : ''} Counterweights A and B share inner diameter (the clearance disc's bore), outer diameter and thickness. A through hole in a clearance body that a piece covers is cut into the piece and its missing material counted. Shapes: smooth annular sectors (planes + cylinders); the voxel preview shows the free space each piece was fitted in.</p>
      ${o.notes.length ? `<ul class="rot-notes">${o.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}${res.inNotes.length ? `<ul class="rot-notes">${res.inNotes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}`;
    $('#rotexport').disabled = stale || !!xjob || !Object.values(o.pieces).some(Boolean);
    $('#rotvoxl').hidden = false;
  }
  function showPieces() {
    if (!res) { view.setRotorPieces([]); view.setVoxels([]); return; }
    const ps = PIECES.filter(([k]) => res.out.pieces[k]).map(([k, l, c]) => ({ name: l, color: c, pos: res.out.pieces[k].view.pos, idx: res.out.pieces[k].view.idx }));
    view.setRotorPieces(ps);
    view.setVoxels(PIECES.filter(([k]) => res.out.pieces[k]).map(([k, , c]) => ({ color: c, pts: res.out.pieces[k].voxels.pts, cell: res.out.pieces[k].voxels.cell })));
    view.showVoxels(!!st.rot.voxels);
  }
  const msg = (m, bad) => { $('#rotmsg').textContent = m; $('#rotmsg').className = 'hint' + (bad ? ' bad' : ''); };
  function generate() {
    if (rjob) return msg('a solve is already running', true);
    const miss = missing(); if (miss.length) return msg(`set ${miss.join(', ')} first`, true);
    for (const [k, l] of PIECES) if (!matOf(k)) return msg(`choose the material of the ${l} (or type its density)`, true);
    const r = hi(), { mom, notes } = inputs(), sg = swingGeom(r.swing), fr = frame(st.axis.p, st.axis.d), k0 = key();
    const copy = b => ({ pos: Float64Array.from(b.pos), idx: Uint32Array.from(b.idx) });
    const clear = {}; for (const [k, i] of [['cres', r.clrc], ['a', r.clra], ['b', r.clrb]]) if (i >= 0) clear[k] = { ...copy(B()[i]), faces: Int32Array.from(B()[i].faces || []), defl: B()[i].mesh?.deflection || 0 };
    const excl = B().filter(b => !REGION.has(roleOf(b)) && !b.generated).map(copy);
    const rho = Object.fromEntries(PIECES.map(([k]) => [k, matOf(k).rho])), names = Object.fromEntries(PIECES.map(([k]) => [k, matOf(k).name]));
    const w = new Worker(new URL('./rotor-worker.js', import.meta.url), { type: 'module' }), t0 = performance.now(); let stage = 'starting', done = false;
    const finish = () => { if (done) return; done = true; clearInterval(tick); w.terminate(); rjob = null; $('#rjob').hidden = true; render(); };
    const tick = setInterval(() => { $('#rjobmsg').textContent = `Rotor balance: ${stage}… ${((performance.now() - t0) / 1000).toFixed(0)} s`; }, 250);
    rjob = { cancel: () => { finish(); msg('rotor balance cancelled'); } }; $('#rjob').hidden = false; msg(''); render();
    w.onmessage = ({ data: d }) => {
      if (d.type === 'progress') stage = d.stage;
      else if (d.type === 'error') { finish(); msg('rotor balance failed: ' + d.message, true); }
      else if (d.type === 'done') {
        for (const [k] of PIECES) if (d.out.pieces[k]) d.out.pieces[k].matName = names[k];
        res = { key: k0, out: d.out, inNotes: notes, ms: performance.now() - t0 }; finish(); showPieces();
        msg(`generated in ${((performance.now() - t0) / 1000).toFixed(1)} s`); status('Rotor balance: pieces generated'); ctx.changed?.();
      }
    };
    w.onerror = e => { e.preventDefault?.(); finish(); msg('rotor balance worker failed: ' + (e.message || 'out of memory?'), true); };
    w.postMessage({ fr, mom, swingC: sg.c, swingR: sg.r, rho, clear, excl });
  }
  // ---- STEP export (smooth solids): finished swinglink (crescent joined to the central portion) + counterweights A, B
  const xmsg = (m, bad) => { $('#rotexpmsg').innerHTML = m; $('#rotexpmsg').className = 'hint' + (bad ? ' bad' : ''); };
  async function swingInput() {
    const idx = hi().swing, steps = [], meshes = [];
    for (const i of idx) {
      const b = B()[i]; meshes.push({ V: Float64Array.from(b.pos), T: Int32Array.from(b.idx), F: faceIds(b) });
      if (!b.srcFile || !Number.isInteger(b.solidIndex) || b.mesh?.stl) continue;
      try { const text = latin1(new Uint8Array(await b.srcFile.arrayBuffer())), t = solidTable(text);
        if (!t.assembly && t.solids.length > b.solidIndex && (!b.fileCount || t.solids.length === b.fileCount)) steps.push(subsetStep(text, t, [t.solids[b.solidIndex].id])); } catch { /* falls back to the mesh */ }
    }
    return { name: 'Swinglink (finished)', steps: steps.length === idx.length ? steps : [], meshes };
  }
  function faceIds(b) { const nt = b.idx.length / 3, F = new Int32Array(nt).fill(-1), f = b.faces || []; for (let k = 0; k < f.length; k += 2) for (let t = f[k]; t <= f[k + 1] && t < nt; t++) F[t] = k / 2; return F.some(v => v < 0) ? null : F; }
  async function exportStep() {
    if (!res || res.key !== key()) return xmsg('generate first', true); if (xjob) return xmsg('an export is already running', true);
    const fr = frame(st.axis.p, st.axis.d), o = res.out;
    const pieces = PIECES.filter(([k]) => o.pieces[k]).map(([k, l]) => ({ key: k, name: l, mesh: pieceCadMesh(o.pieces[k].s, fr), holes: pieceCadHoles(o.pieces[k].s, fr) }));
    const swing = o.pieces.cres ? await swingInput() : null;
    const w = new Worker(new URL('./cad/cad-worker.js', import.meta.url)), t0 = performance.now(); let stage = 'starting', frac = 0, done = false;
    const finish = () => { if (done) return; done = true; clearInterval(tick); w.terminate(); xjob = null; $('#rxjob').hidden = true; renderResult(); };
    const tick = setInterval(() => { $('#rxjobmsg').textContent = `STEP export: ${stage}… ${((performance.now() - t0) / 1000).toFixed(0)} s`; $('#rxprog').value = frac; }, 200);
    xjob = { cancel: () => { finish(); xmsg('export cancelled'); } }; $('#rxjob').hidden = false; xmsg(''); renderResult();
    w.onmessage = ({ data: d }) => {
      if (d.type === 'progress') { stage = d.stage; frac = d.frac; }
      else if (d.type === 'error') { finish(); xmsg('export: ' + esc(d.message), true); }
      else if (d.type === 'done') {
        finish(); const file = 'rotor-balance.stp'; ctx.save(file, new Uint8Array(d.bytes), 'application/step');
        st.lastRotorExport = { file, size: d.bytes.byteLength, counts: d.counts, faceTypes: d.faceTypes, bodies: d.bodies, readBack: d.readBack, notes: d.notes };
        const ft = Object.entries(d.faceTypes).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(', ');
        xmsg(`exported ${esc(file)} (${(d.bytes.byteLength / 1024).toFixed(0)} kB): <b id="rotsolids">${d.counts.manifoldSolid} solids</b> (${d.bodies.map(b => esc(b.name)).join(', ')}), ${d.counts.faceted} faceted, faces ${esc(ft)}; read back: ${d.readBack.filter(s => s.valid).length} valid solid${d.readBack.length === 1 ? '' : 's'}${d.notes.length ? ' — ⚠ ' + d.notes.map(esc).join('; ') : ''}`, d.notes.length > 0);
      }
    };
    w.onerror = e => { e.preventDefault?.(); finish(); xmsg('export worker failed: ' + esc(e.message || 'out of memory?'), true); };
    w.postMessage({ pieces, swing, joinTo: 'cres', product: 'rotor_balance' });
  }
  // ---- events (delegated on the section)
  const sec = $('#rotorsec');
  sec.addEventListener('change', e => {
    const el = e.target, d = el.dataset;
    if (el.id === 'rotorbit') st.rot.orbitPos = el.value === 'pin' ? 'pin' : 'model';
    else if (el.id === 'rotvox') { st.rot.voxels = el.checked; view.showVoxels(el.checked); return; }
    else if (d.xn != null) { const v = el.value.trim(); if (NAME_RE.test(v)) st.rot.extras[+d.xn].name = v; else { el.value = st.rot.extras[+d.xn].name; return msg('names: letters, digits, space and _ . - # ( ), up to 40', true); } }
    else if (d.xm != null) { const v = +el.value; st.rot.extras[+d.xm].mass = Number.isFinite(v) && v >= 0 ? v : 0; }
    else if (d.xw != null) st.rot.extras[+d.xw].with = el.value;
    else if (d.rmat) st.rot.mats[d.rmat] = el.value === CUSTOM ? { mode: CUSTOM, rho: null } : { mode: el.value, rho: null };
    else if (d.rrho) { const v = +el.value; st.rot.mats[d.rrho] = { mode: CUSTOM, rho: validRho(v) ? v : null }; }
    else return;
    render();
  });
  sec.addEventListener('click', e => {
    const el = e.target.closest('button'); if (!el) return;
    if (el.id === 'rotaddx') { let n = 1; while (st.rot.extras.some(x => x.name === `Extra mass ${n}`)) n++; st.rot.extras.push({ name: `Extra mass ${n}`, mass: 0, with: 'orbit' }); render(); }
    if (el.dataset.xdel != null) { st.rot.extras.splice(+el.dataset.xdel, 1); render(); }
    if (el.id === 'rotgen') generate();
    if (el.id === 'rcancel') rjob?.cancel();
    if (el.id === 'rotexport') exportStep();
    if (el.id === 'rxcancel') xjob?.cancel();
  });
  return { render, generate, exportStep, result: () => res, key, inputs, matOf, reset() { res = null; showPieces(); render(); }, busy: () => !!rjob || !!xjob };
}
