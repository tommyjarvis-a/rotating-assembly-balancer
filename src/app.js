import { KGM3, add, scale, derive, eig3, zero, assemblyCG } from './mass.js';
import { uniqueNames, bodyBBox, bodyRef, matchBodies, restoreSession, exportAssemblyCG, cgKey as sessionKey, holdStale } from './bodies.js';
import { frame, imbalance, twoPlane, axisNames } from './imbalance.js';
import { makeTool, toolMoments, valid, eulerZYX, PARAMS, COMMON_PARAMS } from './tools.js';
import { fitCylinder, fitLoop, faceOf, makeAxis, canon } from './fit.js';
import { optimize } from './optimize.js';
import { toStep } from './step-export.js';
import { createView } from './view.js';
import { ROLES, roleOf, setRole, roleIndex, inResiduals, normalizeRoles, SINGLE, REGION } from './roles.js';
import { createViewbar } from './viewbar.js';
import { createRotor, restoreRotor, exportRotor } from './rotor-ui.js';
import { validGroup } from './session-schema.js';
import { MATERIALS, CUSTOM, materialId, materialName, applyMaterial, addedMaterial, gcc, validRho } from './materials.js';
import { momentUnc, momentUncParts, verdictU, movePin, staticOf, pinFromAxis, pinTyped, pinPoint, orbitU, isoReadout, checkBalance, vec, basis, bodyMoments, sumMoments, correctionTarget } from './statics.js';
import { faceTris, fitCylinderTris, fitPlane } from './fit.js';
import { BALANCE_DEFAULT, exportBalance, restoreBalance } from './balance-session.js';
import { cleanTool } from './session-schema.js';
import { autoBand, faceBand, typedBand } from './band.js';
import { defaultCell } from './generator.js';
import { containTol } from './contain.js';
import { meshMoments } from './mass.js';
import { safeName } from './mesh-export.js';
import { GEN_SESSION_MAX, packGenerated, unpackGenerated, genDefaultTol } from './gen-session.js';
import { createUI, sortOrder, bodyInfoHtml } from './ui.js';
import { validName, idName, manualOrder, blockOrder, moveItems, massToG, knownDensity, knownText, cleanKnown, cleanCgRef, relativeTo, cleanList, snapshot, snapDiffers, applySnapshot, createHistory } from './parts.js';
import { brepEdges, snapAt, SNAP_LABEL, SNAP_DEFAULT } from './snap.js';

const VERSION = '0.2.0-alpha.10', $ = s => document.querySelector(s);
// Without WebGL (blocked, no GPU and no software fallback) everything but the 3-D view still works.
let view; try { view = createView($('#view')); } catch (e) {
  view = new Proxy({}, { get: () => () => null }); queueMicrotask(() => card('err', `<b>3-D view unavailable</b>: WebGL could not start (${esc(e.message)}). Mass properties, balancing and export still work; enable hardware acceleration in the browser settings for the view.`));
}
const st = { bodies: [], tools: [], last: null, undo: null, sel: -1, sels: [], axis: { p: [0, 0, 0], d: [0, 0, 1], src: 'Z' }, pick: null, cg: null, bal: BALANCE_DEFAULT(), check: null, gen: null, order: [], ui: { sort: null, file: null, snap: SNAP_DEFAULT() },
  man: [], cgRef: null, groupKnown: {}, removed: [], removedRefs: [] }; // 0.2.0-alpha.10: manual list order, CG reference, group known masses, removed parts
const hist = createHistory(); // 0.2.0-alpha.10: list / set-up undo history (src/parts.js)
const fmt = (v, d = 3) => Math.abs(v) >= 1e5 || (v && Math.abs(v) < 1e-3) ? v.toExponential(d - 1) : (+v.toFixed(d)).toString();
const status = s => $('#status').textContent = s;
let ui = null, rotor = null; // src/ui.js (0.2.0-alpha.8) and src/rotor-ui.js (0.2.0-alpha.9), created after the module's functions

// ---------- STEP import: one module worker per file (occt-import-js WASM, meshing, mass properties) ----------
const WASM_URL = new URL('../vendor/occt-import-js/occt-import-js.wasm', import.meta.url), TIMEOUT_S = +new URLSearchParams(location.search).get('timeout') || 180; // ?timeout=s for testing
let wasmP, job = null;
const compileWasm = () => wasmP ??= (WebAssembly.compileStreaming ? WebAssembly.compileStreaming(fetch(WASM_URL)) : fetch(WASM_URL).then(r => r.arrayBuffer()).then(b => WebAssembly.compile(b)))
  .catch(e => { wasmP = null; throw e; });
function card(kind, html) { const el = $('#cards'), d = document.createElement('div'); d.className = 'card ' + kind; d.innerHTML = html + ' <button class="x" title="Dismiss">✕</button>'; d.querySelector('.x').onclick = () => d.remove(); el.append(d); if (/\berr\b/.test(kind)) el.classList.remove('folded'); }
function runImport(f, buf) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./import-worker.js', import.meta.url), { type: 'module' }), t0 = performance.now();
    let stage = 'Starting', done = false;
    const finish = (fn, v) => { if (done) return; done = true; clearInterval(tick); w.terminate(); job = null; $('#job').hidden = true; fn(v); };
    const tick = setInterval(() => {
      const s = (performance.now() - t0) / 1000;
      $('#jobmsg').textContent = `${f.name}: ${stage}… ${s.toFixed(0)} s`;
      if (s > TIMEOUT_S) finish(reject, new Error(`timed out after ${TIMEOUT_S} s (${stage}). Try "fast" mass props, or export fewer/simpler bodies.`));
    }, 250);
    job = { cancel: () => finish(reject, Object.assign(new Error('cancelled'), { cancelled: true })) };
    $('#job').hidden = false; $('#jobmsg').textContent = `${f.name}: starting…`;
    w.onmessage = ({ data: d }) => {
      if (d.type === 'progress') stage = d.stage;
      else if (d.type === 'done') finish(resolve, d);
      else if (d.type === 'error') finish(reject, new Error(d.message));
    };
    w.onerror = e => { e.preventDefault?.(); finish(reject, new Error(e.message || 'import worker failed (out of memory?)')); };
    compileWasm().then(wasm => w.postMessage({ buf, name: f.name, mode: $('#quality').value, defRho: +$('#defrho').value, wasm }, [buf]),
      e => finish(reject, new Error('could not load OpenCascade WASM: ' + e.message)));
  });
}

// ---------- STL import (0.2.0-alpha.5): parsed in a worker; the body becomes a Counterweight (existing) ----------
function runStl(f, buf, unit) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./stl-worker.js', import.meta.url), { type: 'module' }), t0 = performance.now(); let stage = 'Starting', done = false;
    const finish = (fn, v) => { if (done) return; done = true; clearInterval(tick); w.terminate(); job = null; $('#job').hidden = true; fn(v); };
    const tick = setInterval(() => { const s = (performance.now() - t0) / 1000; $('#jobmsg').textContent = `${f.name}: ${stage}… ${s.toFixed(0)} s`; if (s > TIMEOUT_S) finish(reject, new Error(`timed out after ${TIMEOUT_S} s`)); }, 250);
    job = { cancel: () => finish(reject, Object.assign(new Error('cancelled'), { cancelled: true })) };
    $('#job').hidden = false; $('#jobmsg').textContent = `${f.name}: starting…`;
    w.onmessage = ({ data: d }) => { if (d.type === 'progress') stage = d.stage; else if (d.type === 'done') finish(resolve, d); else if (d.type === 'error') finish(reject, new Error(d.message)); };
    w.onerror = e => { e.preventDefault?.(); finish(reject, new Error(e.message || 'STL worker failed (out of memory?)')); };
    w.postMessage({ buf, unit }, [buf]);
  });
}
async function loadStl(f) {
  const unit = $('#stlunit').value, d = await runStl(f, await f.arrayBuffer(), unit);
  const hub = st.bodies.find(b => roleOf(b) === 'hub'), am = addedMaterial(st.bal.added, hub), rho = am?.rho ?? +$('#defrho').value;
  const b = { name: safeName(f.name.replace(/\.stl$/i, ''), 'STL body'), stepName: d.name || '(STL)', product: '', file: f.name, pos: d.pos, idx: d.idx, vol: d.vol, rho, sign: 1, on: true,
    src: am ? 'added material' : 'default', mat: materialId(rho), role: 'cw', faces: [], unc: null, mesh: { tris: d.tris, deflection: 0, coarsened: false, stl: unit } };
  const g = st.bodies.findIndex(x => x.generated), gb = g >= 0 ? st.bodies.splice(g, 1)[0] : null;
  uniqueNames([b], st.bodies); b.origName ??= b.name; st.bodies.push(b); if (gb) st.bodies.push(gb);
  if (d.open || d.nonManifold) card('warn', `${esc(f.name)}: the STL is not a closed solid (${esc(d.open)} open, ${esc(d.nonManifold)} non-manifold edges) — its volume and CG are not reliable.`);
  if (d.flipped) card('info quiet', `${esc(f.name)}: the STL was inside-out; its orientation was flipped.`);
  if (gb) card('warn', `${esc(f.name)}: imported as a Counterweight (existing) while <i>${esc(gb.name)}</i> is still present — both count in check mode; remove one.`);
  status(`${f.name}: STL · ${d.tris} triangles · ${unit} · Counterweight (existing) · ${am ? 'added material' : 'default'} ${rho} kg/m³`);
}

let busy = false;
async function loadFiles(files) {
  if (busy) return status('An import is already running — cancel it first');
  busy = true;
  let loadedSession = false;
  try {
    for (const f of files) {
      if (/\.json$/i.test(f.name)) { loadSession(JSON.parse(await f.text())); loadedSession = true; continue; }
      if (/\.stl$/i.test(f.name)) {
        try { await loadStl(f); } catch (e) { if (e.cancelled) { status(`${f.name}: import cancelled`); break; } card('err', `<b>Could not import ${esc(f.name)}</b>: ${esc(e.message)}`); status(`${f.name}: import failed`); }
        continue;
      }
      let r;
      try { r = await runImport(f, await f.arrayBuffer()); }
      catch (e) { if (e.cancelled) { status(`${f.name}: import cancelled`); break; } card('err', `<b>Could not import ${esc(f.name)}</b>: ${esc(e.message)}`); status(`${f.name}: import failed`); continue; }
      // 0.2.0-alpha.6: keep the File and solid index (fine hub re-mesh) and the import mass properties (Fast, fingerprint)
      r.bodies.forEach((b, i) => { b.role = ''; b.mat = materialId(b.rho); Object.assign(b, { uid: ++uidSeq, srcFile: f, solidIndex: i, fileCount: r.bodies.length, importVol: b.vol, importUnc: b.unc, importMesh: b.mesh }); });
      const g = st.bodies.findIndex(b => b.generated), gb = g >= 0 ? st.bodies.splice(g, 1)[0] : null; // the generated piece stays last
      uniqueNames(r.bodies, st.bodies); for (const b of r.bodies) b.origName ??= b.name; st.bodies.push(...r.bodies); if (gb) st.bodies.push(gb);
      for (const w of r.warn) card('warn', `${esc(f.name)}: ${esc(w)}`);
      for (const w of r.info) card('info quiet', `${esc(f.name)}: ${esc(w)}`);
      const nrem = r.bodies.filter(b => b.sign < 0).length, s = r.stats; st.ui.file = { name: f.name, n: r.bodies.length, tris: s.tris };
      status(`${f.name}: ${r.bodies.length} bodies · ${s.mode} · ${(s.tris / 1e3).toFixed(0)}k triangles · ${(s.ms / 1000).toFixed(1)} s` + (nrem ? ` (${nrem} REMOVE_ solid${nrem > 1 ? 's' : ''} counted as material removal, negative mass)` : ''));
    }
  } finally { busy = false; }
  // A session restore already set selection and CG; do not clear them (and do not re-fit, which would jump the camera).
  if (!loadedSession) { st.sel = -1; st.sels = []; }
  view.setBodies(st.bodies); view.setRoles(viewRoles()); if (!loadedSession) view.fit(); renderBodies(); renderAxis(); renderBalanceInputs(); update();
  if (loadedSession) { view.select(st.sels); renderCG(); }
  ui?.loaded(); // 0.2.0-alpha.8: file chip + Start Balance (the guide does not start by itself)
}

// ---------- state → numbers ----------
const bodyMom = b => scale(b.vol, b.sign * b.rho * KGM3), bmass = b => b.sign * b.vol.m * b.rho * KGM3;
const baseMom = () => st.bodies.filter(inResiduals).reduce((a, b) => add(a, bodyMom(b)), zero()); // 0.2.0: Boundary / Ignore bodies are not material
const toolsMom = () => st.tools.filter(valid).reduce((a, t) => add(a, toolMoments(t)), zero());
// Spin axis: one object { p: point, d: unit direction, src } set by the presets (X/Y/Z through the point,
// a body's principal axis through its CoM), typed point + direction, or 3-D picking. The u/v/w basis is
// derived from it deterministically (imbalance.js frame); axial positions are measured along w from p.
const PRESET = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
function principal(i) {
  const d = derive(bodyMom(st.bodies[i])), e = eig3(d.I), g = e.val;
  const k = [0, 1, 2].reduce((best, i) => { const s = Math.min(...[0, 1, 2].filter(j => j !== i).map(j => Math.abs(g[i] - g[j]))); return s > best[1] ? [i, s] : best; }, [0, -1])[0];
  return { p: d.c, d: canon(e.vec[k]) };
}
const axisFrame = () => frame(st.axis.p, st.axis.d);
const num = v => +(+v).toPrecision(10);
function setAxis(a, src, msg = '', fill = true) {
  st.axis = { p: a.p.map(num), d: a.d.map(num), src }; st.pick = null; view.setPicks([]); pickUI();
  // presets, picks and session restore fill the boxes; typed input must not (M2: rewriting the
  // direction on every field change normalises a partially-entered vector and the next component is applied to that).
  if (fill) { ['#ox', '#oy', '#oz'].forEach((s, k) => $(s).value = st.axis.p[k]); ['#dx', '#dy', '#dz'].forEach((s, k) => $(s).value = st.axis.d[k]); }
  $('#axis').value = [...$('#axis').options].some(o => o.value === src) ? src : 'C';
  axmsg(msg); update();
}
const cgrefmsg = (m, bad) => { const e = $('#cgrefmsg'); if (e) { e.textContent = m; e.className = 'hint' + (bad ? ' bad' : ''); } };
const axmsg = (m, bad) => { $('#axmsg').textContent = m; $('#axmsg').className = 'hint' + (bad ? ' bad' : ''); };
const readComp = el => { if (el.validity.badInput || !String(el.value).trim()) return NaN; const v = Number(el.value); return Number.isFinite(v) ? v : NaN; };
function typedAxis() {
  const a = makeAxis(['#ox', '#oy', '#oz'].map(s => readComp($(s))), ['#dx', '#dy', '#dz'].map(s => readComp($(s))));
  if (a.error) return axmsg(a.error, true); // keep the last valid axis; do not rewrite the boxes
  const src = Object.keys(PRESET).find(k => PRESET[k].every((v, i) => v === a.d[i])) || 'C';
  setAxis(a, src, src === 'C' ? 'custom axis' : '', false);
}
function span(fr) {
  let lo = 1 / 0, hi = -1 / 0;
  for (const b of st.bodies) if (inResiduals(b)) for (let i = 0; i < b.pos.length; i += 3) {
    const z = fr.R[6] * (b.pos[i] - fr.o[0]) + fr.R[7] * (b.pos[i + 1] - fr.o[1]) + fr.R[8] * (b.pos[i + 2] - fr.o[2]); if (z < lo) lo = z; if (z > hi) hi = z;
  }
  return lo <= hi ? [lo, hi] : [0, 50];
}

function update() {
  hubMeshSync();
  if (st.axis.src[0] === 'P' && st.bodies[+st.axis.src.slice(1)]) { const a = principal(+st.axis.src.slice(1)); st.axis.p = a.p; st.axis.d = a.d; }
  const fr = axisFrame(), base = baseMom(), tot = add(base, toolsMom()), r0 = imbalance(base, fr), r1 = imbalance(tot, fr), sp = span(fr);
  const an = axisNames(fr), vec = a => `(${a.map(v => fmt(v, 3)).join(', ')})`;
  const tp = r1.m ? twoPlane(r1, sp[0], sp[1]) : null, good = v => Math.abs(v) < 0.5 ? 'ok' : '';
  const row = (l, a, b, u, cls = '') => `<span>${l}</span><b class="${cls}">${a}</b><b class="${cls}">${b}</b><span>${u}</span>`;
  $('#resid').innerHTML = `<span></span><b>parts</b><b>+ tools</b><span></span>` +
    row(`Static U<sub>${an.n[0]}</sub>`, fmt(r0.U[0]), `<i class="${good(r1.U[0])}">${fmt(r1.U[0])}</i>`, 'g·mm', 'big') + row(`Static U<sub>${an.n[1]}</sub>`, fmt(r0.U[1]), `<i class="${good(r1.U[1])}">${fmt(r1.U[1])}</i>`, 'g·mm', 'big') +
    row('|U|', fmt(r0.Umag), fmt(r1.Umag), 'g·mm') + row('e = |U|/m', fmt(r0.e * 1000), fmt(r1.e * 1000), 'µm') +
    row(`Couple C<sub>${an.n[0]}</sub>`, fmt(r0.C[0]), fmt(r1.C[0]), 'g·mm²') + row(`Couple C<sub>${an.n[1]}</sub>`, fmt(r0.C[1]), fmt(r1.C[1]), 'g·mm²') + row('|C|', fmt(r0.Cmag), fmt(r1.Cmag), 'g·mm²') +
    row('Mass', fmt(r0.m), fmt(r1.m), 'g') +
    (tp ? row(`Plane A ${an.n[0] === 'u' ? 'w' : 'z'}=${fmt(sp[0], 1)}`, '', fmt(Math.hypot(...tp.U1)), 'g·mm') + row(`Plane B ${an.n[0] === 'u' ? 'w' : 'z'}=${fmt(sp[1], 1)}`, '', fmt(Math.hypot(...tp.U2)), 'g·mm') : '');
  if (an.n[0] === 'u') $('#resid').innerHTML += `<span class="note">u/v/w in world: u ${vec(an.u)} · v ${vec(an.v)} · w (axis) ${vec(an.w)}</span>`;
  // 0.2.0-alpha.8: short readout (headline numbers); every number above stays in #resid behind "all numbers"
  const rr = st.tools.some(valid) ? r1 : r0, tl = st.tools.some(valid) ? ' <small>+ tools</small>' : '';
  $('#residsum').innerHTML = `<div class="kv"><div class="k">Static |U|${tl}</div><div class="v" id="sumU">${fmt(rr.Umag)} <small>g·mm</small></div></div><div class="kv"><div class="k">Couple |C|${tl}</div><div class="v" id="sumC">${fmt(rr.Cmag)} <small>g·mm²</small></div></div><div class="kv"><div class="k">Mass${tl}</div><div class="v" id="sumM">${fmt(rr.m)} <small>g</small></div></div>`;
  $('#eline').textContent = `e = |U|/m = ${fmt(rr.e * 1000)} µm`;
  $('#axline').textContent = `through ${vec(st.axis.p)} · û ${vec(st.axis.d)}`;
  $('#residwhy').textContent = `Axis through ${vec(st.axis.p)} along û ${vec(st.axis.d)}. U = static, C = couple; "+ tools" adds the correction tools (${st.tools.filter(valid).length || 'none yet'}).`;
  view.setTools(st.tools.filter(valid));
  const com = tot.m ? tot.M1.map(v => v / tot.m) : [0, 0, 0];
  view.setMarks(r1, fr, com, sp);
  $('#dhat').textContent = `û (${st.axis.d.map(v => fmt(v, 5)).join(', ')})`;
  touchCG(); renderBalance(fr, sp); ui?.refresh(); rotor?.render();
  return { fr, base, r0, r1, sp };
}

// ---------- UI ----------
const srcText = b => `${b.sign < 0 ? 'removal (−m) · ' : ''}${esc(b.src)}${b.material ? ' · ' + esc(b.material) : ''} · V ${fmt(b.vol.m)} mm³${b.unc ? ` · ${b.unc.low ? '≥' : b.unc.rough ? '~' : ''}±${fmt(b.unc.dc * 1000, 2)} µm CoM` : ''}${b.mesh?.fine ? ' · fine rotor mesh' : b.mesh?.coarsened ? ' · coarsened mesh' : ''}`;
const viewRoles = () => st.bodies.map(b => b.generated && roleOf(b) === 'cw' ? 'gen' : roleOf(b));
const roleBadge = b => { const r = ROLES.find(x => x.id === roleOf(b)); return r?.short ? ` <span class="rb ${r.id}" title="${r.title}">${r.short}</span>` : ''; };
const roleSel = (b, i) => `<select data-role="${i}" title="Balance role">${ROLES.map(r => `<option value="${r.id}" ${roleOf(b) === r.id ? 'selected' : ''} title="${r.title}">${r.label}</option>`).join('')}</select>`;
const matSel = (b, i) => { const id = b.mat ?? materialId(b.rho); return `<select data-mat="${i}" title="Material preset (sets the density)">${MATERIALS.map(m => `<option value="${m.id}" ${id === m.id ? 'selected' : ''}>${m.name}</option>`).join('')}<option value="${CUSTOM}" ${id === CUSTOM ? 'selected' : ''}>Custom${id === CUSTOM ? ' ' + +gcc(b.rho).toPrecision(5) : ''}</option></select>`; };
// 0.2.0-alpha.8: compact 18 px rows (alpha.7: 54 px), sortable from the headers, role + material side by side; the
// details that were printed in the row (source, V, ± CoM, mesh, open edges, role badge) are behind the ⓘ popover. The
// source line stays in the row's DOM (hidden), so the content is unchanged.
const openTxt = b => b.unreliable ? `${b.open} open/non-manifold edges (${pct(b.frac)} of edges), volume closure error ${fmt(b.eps, 2)}: mesh not closed, mass properties unreliable` : b.open ? `${b.open} open/non-manifold edges (${pct(b.frac)} of edges) but the mesh closes (volume closure error ${fmt(b.eps, 2)} ≤ 1e-4): mass properties OK` : '';
// 0.2.0-alpha.9: bodies can be grouped (b.group); a group row selects its members, gives them all one role and shows /
// hides them together. Every body row keeps its own visibility checkbox (display only).
// 0.2.0-alpha.10: rows drag to reorder (not the generated piece); a double-click on a name renames it; member rows are indented
// under their group with a tree guide (gm-last: the last member)
const kmTag = k => k ? `<span class="kmtag" title="Known mass ${esc(knownText(k))}: the density is set from it">⚖ ${esc(knownText(k))}</span>` : '';
const rowHtml = (i, member, last) => { const b = st.bodies[i]; return `<tr data-row="${i}" class="${st.sels.includes(i) ? 'sel' : ''}${roleOf(b) ? ' role-' + roleOf(b) : ''}${member ? ' gm' : ''}${last ? ' gm-last' : ''}${b.generated ? ' gen' : ''}"${b.generated ? '' : ' draggable="true"'}><td><input type="checkbox" data-on="${i}" ${b.on ? 'checked' : ''} aria-label="Show ${esc(b.name)}"></td>
    <td title="${esc(b.name)}"><div class="nmc"><span class="n" title="${b.generated ? '' : 'Double-click to rename'}">${esc(b.name)}</span><button class="ib${b.unreliable ? ' warn' : ''}" data-info="${i}" aria-label="Details for ${esc(b.name)}" aria-expanded="false" title="${b.unreliable ? 'Mesh not closed — mass properties unreliable. ' : ''}Details: volume, density, CG, tolerance, mesh">i</button>${b.unreliable ? `<span class="wmark" title="${openTxt(b)}">⚠</span>` : ''}</div><div class="src" data-src="${i}">${srcText(b)}</div></td>
    <td class="rm"><div class="rmw">${roleSel(b, i)}${matSel(b, i)}</div></td><td><input type="number" step="any" data-rho="${i}" value="${esc(b.rho)}" aria-label="Density of ${esc(b.name)}, kg/m³"></td><td data-mass="${i}">${REGION.has(roleOf(b)) ? '<span class="hint" title="A region, not material">region</span>' : fmt(bmass(b)) + kmTag(b.known)}</td></tr>`; };
const groupMembers = g => st.bodies.map((b, i) => b.group === g ? i : -1).filter(i => i >= 0);
function groupRowHtml(g, mem) {
  const roles = new Set(mem.map(i => roleOf(st.bodies[i]))), one = roles.size === 1 ? [...roles][0] : null, on = mem.filter(i => st.bodies[i].on).length;
  const sel = mem.length && mem.every(i => st.sels.includes(i)), col = !!st.ui.collapsed?.[g], mass = mem.reduce((a, i) => a + (REGION.has(roleOf(st.bodies[i])) ? 0 : bmass(st.bodies[i])), 0);
  return `<tr class="grp${sel ? ' sel' : ''}" data-grp="${esc(g)}" draggable="true"><td><input type="checkbox" data-gon="${esc(g)}" ${on === mem.length ? 'checked' : ''} ${on > 0 && on < mem.length ? 'data-mixed="1"' : ''} aria-label="Show group ${esc(g)}"></td>
    <td title="Group ${esc(g)}: click to select the whole group"><div class="nmc"><button class="gt" data-gtog="${esc(g)}" aria-expanded="${!col}" aria-label="${col ? 'Expand' : 'Collapse'} group ${esc(g)}">${col ? '▸' : '▾'}</button><span class="n" title="Double-click to rename the group"><b>${esc(g)}</b></span> <small class="hint">${mem.length} bod${mem.length === 1 ? 'y' : 'ies'}</small></div></td>
    <td class="rm"><div class="rmw"><select data-grole="${esc(g)}" title="Role for every body in the group" aria-label="Role for group ${esc(g)}">${one == null ? '<option value="" selected disabled>(mixed)</option>' : ''}${ROLES.map(r => `<option value="${r.id}" ${one === r.id ? 'selected' : ''} title="${r.title}">${r.label}</option>`).join('')}</select></div></td><td></td><td>${fmt(mass)}${kmTag(st.groupKnown[g]?.known)}</td></tr>`;
}
function renderBodies() {
  // 0.2.0-alpha.10: the manual order (drag) is the base; a column sort orders by its key with ties in manual order.
  // st.order is the order the list shows (group members together), used by Shift-click ranges and drag.
  st.order = blockOrder(sortOrder(st.bodies, st.ui.sort, { bmass, roleOf, label: r => ROLES.find(x => x.id === r)?.label ?? '' }, manualOrder(st.bodies, st.man)), st.bodies);
  st.ui.collapsed ??= {};
  const seen = new Set(), out = [];
  for (const i of st.order) {
    const g = st.bodies[i].group;
    if (!g) { out.push(rowHtml(i, false)); continue; }
    if (seen.has(g)) continue; seen.add(g);
    const mem = st.order.filter(j => st.bodies[j].group === g);
    out.push(groupRowHtml(g, mem)); if (!st.ui.collapsed[g]) mem.forEach((j, n) => out.push(rowHtml(j, true, n === mem.length - 1)));
  }
  $('#bodies tbody').innerHTML = out.join('');
  document.querySelectorAll('#bodies input[data-mixed]').forEach(el => { el.indeterminate = true; });
  const gs = [...seen]; $('#grpto').innerHTML = `<option value="">Add to group…</option>${gs.map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join('')}`; $('#grpto').disabled = !gs.length; // 0.2.0-alpha.10
  renderKnownBar();
  view.setRoles(viewRoles()); renderNX(); ui?.bodies(); rotor?.render();
}
// visibility only: group checkboxes follow their members
function renderGroupVis() {
  document.querySelectorAll('#bodies input[data-gon]').forEach(el => { const m = groupMembers(el.dataset.gon), on = m.filter(i => st.bodies[i].on).length; el.checked = on === m.length; el.indeterminate = on > 0 && on < m.length; });
}
function setAllVisible(on) { st.bodies.forEach((b, i) => { b.on = on; view.showBody(i, on); }); renderBodies(); status(on ? 'All bodies shown' : 'All bodies hidden (the balance is not changed; use the Ignore role to leave a body out)'); }
function groupRole(g, role) {
  const mem = groupMembers(g); if (!mem.length || !ROLES.some(r => r.id === role)) return renderBodies();
  if (SINGLE.has(role) && mem.length > 1) { status(`${ROLES.find(r => r.id === role).label} is one body only — the group has ${mem.length}`); return renderBodies(); }
  for (const i of mem) setRole(st.bodies, i, role);
  if (Object.keys(st.groupKnown).length) applyKnown();
  status(`Group ${g}: ${mem.length} bod${mem.length === 1 ? 'y' : 'ies'} set to ${ROLES.find(r => r.id === role).label}`);
  st.check = null; view.setOutside(null); renderBodies(); renderBalanceInputs(); update();
}
function makeGroup() {
  const sel = st.sels.filter(i => st.bodies[i] && !st.bodies[i].generated); if (!sel.length) return status('Select the bodies to group first (Ctrl/⌘-click or Shift-click)');
  let name = $('#grpname').value.trim();
  if (!name) { let n = 1; while (st.bodies.some(b => b.group === `Group ${n}`)) n++; name = `Group ${n}`; }
  if (!validGroup(name)) return status('Group names: letters, digits, space and _ . - # ( ), up to 40 characters');
  edit(`group ${name}`, () => { for (const i of sel) st.bodies[i].group = name; applyKnown(); });
  $('#grpname').value = ''; renderBodies(); status(`Group ${name}: ${groupMembers(name).length} bodies`);
}
// 0.2.0-alpha.10: Ungroup dissolves every group the selection touches; Remove from group takes out only the selected bodies
function ungroup() {
  const gs = [...new Set(st.sels.map(i => st.bodies[i]?.group).filter(Boolean))]; if (!gs.length) return status('Select grouped bodies (or click a group row) to ungroup');
  let n = 0; edit(`ungroup ${gs.join(', ')}`, () => { for (const b of st.bodies) if (gs.includes(b.group)) { delete b.group; n++; } applyKnown(); });
  renderBodies(); status(`${gs.length === 1 ? 'Group ' + gs[0] : gs.length + ' groups'} ungrouped (${n} bod${n === 1 ? 'y' : 'ies'})`);
}
function leaveGroup() {
  const sel = st.sels.filter(i => st.bodies[i]?.group); if (!sel.length) return status('Select the grouped bodies to take out of their group');
  const gs = [...new Set(sel.map(i => st.bodies[i].group))];
  edit(`remove ${sel.length} from ${gs.join(', ')}`, () => { for (const i of sel) delete st.bodies[i].group; applyKnown(); });
  renderBodies(); status(`${sel.length} bod${sel.length === 1 ? 'y' : 'ies'} taken out of ${gs.join(', ')}; the rest of the group stays`);
}
function addToGroup(g) {
  const sel = st.sels.filter(i => st.bodies[i] && !st.bodies[i].generated && st.bodies[i].group !== g);
  if (!groupMembers(g).length) return status(`There is no group ${g}`);
  if (!sel.length) return status(`Select the bodies to add to ${g} first`);
  edit(`add ${sel.length} to ${g}`, () => { for (const i of sel) st.bodies[i].group = g; applyKnown(); });
  renderBodies(); status(`${sel.length} bod${sel.length === 1 ? 'y' : 'ies'} added to ${g} (${groupMembers(g).length} bodies)`);
}
function selectMany(list) { st.sels = list.slice(); st.sel = list.at(-1) ?? -1; queueMicrotask(renderKnownBar); view.select(st.sels); document.querySelectorAll('#bodies tr[data-row]').forEach(r => r.classList.toggle('sel', st.sels.includes(+r.dataset.row))); document.querySelectorAll('#bodies tr[data-grp]').forEach(r => { const m = groupMembers(r.dataset.grp); r.classList.toggle('sel', m.length > 0 && m.every(i => st.sels.includes(i))); }); touchCG(); ui?.selected(); }
// ---------- 0.2.0-alpha.10: list and set-up edits with Undo / Redo ----------
// edit(label, fn): run one list / set-up edit and record it (src/parts.js snapshots: membership, manual order, names,
// groups, densities from a known mass, group known masses, CG reference). The optimiser's own Undo is separate.
function edit(label, fn) { const a = snapshot(st), r = fn(), b = snapshot(st); if (snapDiffers(a, b)) hist.push({ label, a, b }); renderHist(); return r; }
function renderHist() {
  const h = hist.state(), u = $('#hundo'), r = $('#hredo'); if (!u) return;
  u.disabled = !h.undo; r.disabled = !h.redo;
  u.title = h.undo ? `Undo: ${h.undo} (Ctrl/⌘+Z)` : 'Undo a parts-list or set-up edit (nothing to undo)';
  r.title = h.redo ? `Redo: ${h.redo} (Ctrl/⌘+Shift+Z)` : 'Redo (nothing to redo)';
}
function undoRedo(dir) {
  const e = dir < 0 ? hist.undo() : hist.redo(); if (!e) return status(dir < 0 ? 'Nothing to undo' : 'Nothing to redo');
  rebind(() => applySnapshot(st, dir < 0 ? e.b : e.a, dir < 0 ? e.a : e.b));
  renderHist(); status(`${dir < 0 ? 'Undone' : 'Redone'}: ${e.label}`);
}
// Index references (selection, orbiting load, drive-pin body, principal-axis source, CG bodies) are held as body objects
// while `mut` changes the body list, then turned back into indices; a removed body drops out of them. The 3-D view is
// rebuilt only when the body list itself changed.
function rebind(mut) {
  const B0 = st.bodies.slice(), ob = i => B0[i] ?? null, L = st.bal.load;
  const sels = st.sels.map(ob), sel = ob(st.sel), load = L.kind === 'body' ? ob(L.body) : null, pin = st.pinBody != null ? ob(st.pinBody) : null;
  const axB = st.axis.src?.[0] === 'P' ? ob(+st.axis.src.slice(1)) : null;
  mut();
  const ix = o => o ? st.bodies.indexOf(o) : -1, changed = B0.length !== st.bodies.length || B0.some((b, i) => b !== st.bodies[i]);
  st.sels = sels.map(ix).filter(i => i >= 0); st.sel = ix(sel); if (st.sel < 0) st.sel = st.sels.at(-1) ?? -1;
  if (load) { const j = ix(load); st.bal.load = j >= 0 ? { ...L, body: j } : { kind: 'none', body: -1, mass: null }; }
  if (pin) { const j = ix(pin); st.pinBody = j >= 0 ? j : null; }
  if (axB) { const j = ix(axB); st.axis = { ...st.axis, src: j >= 0 ? 'P' + j : 'C' }; }
  if (changed) {
    st.removed = st.removed.filter(b => !st.bodies.includes(b)).concat(B0.filter(b => !st.bodies.includes(b) && !b.generated && !st.removed.includes(b)));
    st.check = null; view.setOutside(null); view.setBodies(st.bodies); st.bodies.forEach((b, i) => view.showBody(i, b.on !== false));
    renderAxis();
  }
  view.setRoles(viewRoles()); view.select(st.sels); view.setCgRef(st.cgRef?.p ?? null);
  renderBodies(); renderBalanceInputs(); renderCG(); touchCG(); renderKnownBar(); update();
}
// Remove parts: out of the list and the 3-D view (not hidden, not Ignore). Undo puts them back.
function removeParts() {
  const gone = st.sels.map(i => st.bodies[i]).filter(b => b && !b.generated);
  if (!gone.length) return status(st.sels.some(i => st.bodies[i]?.generated) ? 'The generated counterweight is removed with Remove in step 4 (Generate)' : 'Select the parts to remove first');
  const label = gone.length === 1 ? `remove ${gone[0].name}` : `remove ${gone.length} parts`;
  edit(label, () => rebind(() => { st.bodies = st.bodies.filter(b => !gone.includes(b)); applyKnown(); }));
  status(`${gone.length === 1 ? gone[0].name + ' removed' : gone.length + ' parts removed'} from the list and the view (Undo puts ${gone.length === 1 ? 'it' : 'them'} back)`);
}
// ---------- rename ----------
function renameBody(i, name) {
  const b = st.bodies[i]; if (!b || b.generated) return false; name = String(name ?? '').trim();
  if (name === b.name) return true;
  if (!validName(name)) { status('Names: 1–80 characters, no control characters'); return false; }
  if (st.bodies.some((x, k) => k !== i && x.name === name)) { status(`Another body is already called ${name}`); return false; }
  const old = b.name; edit(`rename ${old} → ${name}`, () => { b.name = name; }); renderBodies(); renderAxis(); update(); status(`Renamed ${old} to ${name}`); return true;
}
function renameGroup(g, name) {
  name = String(name ?? '').trim(); if (name === g) return true;
  if (!validGroup(name)) { status('Group names: letters, digits, space and _ . - # ( ), up to 40 characters'); return false; }
  if (groupMembers(name).length) { status(`There is already a group ${name} (use Add to group to merge)`); return false; }
  edit(`rename group ${g} → ${name}`, () => {
    for (const b of st.bodies) if (b.group === g) b.group = name;
    if (st.groupKnown[g]) { st.groupKnown = { ...st.groupKnown, [name]: st.groupKnown[g] }; delete st.groupKnown[g]; }
  });
  if (st.ui.collapsed?.[g]) { st.ui.collapsed[name] = true; delete st.ui.collapsed[g]; }
  renderBodies(); status(`Group ${g} renamed to ${name}`); return true;
}
// inline editor in place of the name (Enter or leaving the box saves, Esc cancels)
function startRename(target) {
  const tr = target.row != null ? document.querySelector(`#bodies tr[data-row="${target.row}"]`) : document.querySelector(`#bodies tr[data-grp="${CSS.escape(target.grp)}"]`);
  const span = tr?.querySelector('.n'); if (!span || (target.row != null && st.bodies[target.row]?.generated)) return;
  const cur = target.row != null ? st.bodies[target.row].name : target.grp, inp = document.createElement('input');
  inp.className = 'rn'; inp.value = cur; inp.maxLength = target.row != null ? 80 : 40; inp.setAttribute('aria-label', target.row != null ? `New name for ${cur}` : `New name for group ${cur}`);
  span.replaceWith(inp); inp.focus(); inp.select();
  let done = false; const finish = ok => { if (done) return; done = true; const v = inp.value; if (!ok || !(target.row != null ? renameBody(target.row, v) : renameGroup(target.grp, v))) renderBodies(); };
  inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
  inp.addEventListener('blur', () => finish(true)); inp.addEventListener('click', e => e.stopPropagation()); inp.addEventListener('dblclick', e => e.stopPropagation());
}
function renameSelected() {
  const g = wholeGroup(); if (g) return startRename({ grp: g });
  const sel = st.sels.filter(i => st.bodies[i]); if (sel.length !== 1) return status('Select one body or one whole group to rename (or double-click its name)');
  startRename({ row: sel[0] });
}
// the group whose members are exactly the selection (null otherwise)
function wholeGroup() {
  const s = st.sels.filter(i => st.bodies[i]); if (!s.length) return null; const g = st.bodies[s[0]].group;
  return g && s.every(i => st.bodies[i].group === g) && groupMembers(g).length === s.length ? g : null;
}
// ---------- drag to reorder ----------
// Dropping on a member row puts the dragged bodies in that group; on an ungrouped row takes them out of their group;
// on the middle of a group row adds them to it. A dragged group moves as a block. A column sort switches to manual.
function moveRows(items, tgt, where) {
  items = items.filter(i => st.bodies[i] && !st.bodies[i].generated); if (!items.length) return false;
  const block = tgt.block || null; // a dragged group name
  return edit(block ? `move group ${block}` : items.length === 1 ? `move ${st.bodies[items[0]].name}` : `move ${items.length} parts`, () => {
    st.ui.sort = null; let order = st.order.length === st.bodies.length ? st.order.slice() : manualOrder(st.bodies, st.man);
    let target, join; // join: group name, '' = leave the group, undefined = keep
    if (tgt.grp != null) {
      const mem = order.filter(j => st.bodies[j].group === tgt.grp); if (!mem.length) return false;
      if (where === 'into' || (where === 'after' && !st.ui.collapsed?.[tgt.grp])) { target = where === 'into' ? mem.at(-1) : mem[0]; where = where === 'into' ? 'after' : 'before'; join = tgt.grp; }
      else { target = where === 'after' ? mem.at(-1) : mem[0]; join = ''; }
    } else {
      target = tgt.row; const tg = st.bodies[target]?.group; join = tg || '';
      if (block && tg && tg !== block) { const mem = order.filter(j => st.bodies[j].group === tg); target = where === 'after' ? mem.at(-1) : mem[0]; }
    }
    if (block) join = undefined;
    order = moveItems(order, items, target, where === 'after' ? 'after' : 'before');
    if (join !== undefined) for (const i of items) { if (join) st.bodies[i].group = join; else delete st.bodies[i].group; }
    st.man = order.map(i => st.bodies[i]); applyKnown(); renderBodies(); update();
    return true;
  });
}
let rowDrag = null;
function dropZone(tr, y) {
  const r = tr.getBoundingClientRect(), f = (y - r.top) / (r.height || 1);
  if (tr.dataset.grp != null && !rowDrag?.block && f > 0.25 && f < 0.75) return 'into';
  return f < 0.5 ? 'before' : 'after';
}
function clearDropMarks() { document.querySelectorAll('#bodies tr.drop-before, #bodies tr.drop-after, #bodies tr.drop-into').forEach(r => r.classList.remove('drop-before', 'drop-after', 'drop-into')); }
// ---------- known mass (a part or a whole group; kg or lb) ----------
// A part's density = its known mass / its volume. A group's known mass is the whole group: members with their own known
// mass keep it, and the rest of the mass is spread over the other material members (not Boundary / clearance regions)
// as one average density = remaining mass / their net volume.
function setKnownRho(b, rho) { b.rho = +rho.toPrecision(10); b.src = 'known mass'; b.mat = materialId(b.rho); }
function applyKnown() {
  const notes = [];
  for (const b of st.bodies) if (b.known && !b.generated) { const r = knownDensity(massToG(b.known.value, b.known.unit), [b]); if (r.error) notes.push(`${b.name}: ${r.error}`); else setKnownRho(b, r.rho); }
  for (const g of Object.keys(st.groupKnown)) {
    const all = st.bodies.filter(b => b.group === g && !b.generated);
    if (!all.length) { const gk = { ...st.groupKnown }; delete gk[g]; st.groupKnown = gk; continue; }
    const mat = all.filter(b => !REGION.has(roleOf(b))), own = mat.filter(b => b.known), rest = mat.filter(b => !b.known);
    const M = massToG(st.groupKnown[g].known.value, st.groupKnown[g].known.unit) - own.reduce((a, b) => a + bmass(b), 0);
    const r = knownDensity(M, rest); if (r.error) notes.push(`group ${g}: ${r.error}`); else for (const b of rest) setKnownRho(b, r.rho);
  }
  return notes;
}
function knownTarget() {
  const g = wholeGroup(); if (g) return { grp: g, label: `group ${g} (${groupMembers(g).length} bodies)`, known: st.groupKnown[g]?.known ?? null };
  const s = st.sels.filter(i => st.bodies[i]); if (s.length !== 1 || st.bodies[s[0]].generated) return null;
  const b = st.bodies[s[0]]; return { row: s[0], label: b.name, known: b.known ?? null };
}
function renderKnownBar() {
  const el = $('#kmfor'); if (!el) return; const t = knownTarget();
  for (const id of ['#kmval', '#kmunit', '#kmset']) $(id).disabled = !t; $('#kmclear').disabled = !t?.known;
  el.innerHTML = t ? `Known mass of <b>${esc(t.label)}</b>` : 'Known mass <span class="hint">— select a part or a whole group</span>';
  if (t && document.activeElement !== $('#kmval')) { $('#kmval').value = t.known ? t.known.value : ''; if (t.known) $('#kmunit').value = t.known.unit; }
}
function setKnown(clear = false) {
  const t = knownTarget(); if (!t) return status('Select one part or one whole group to set its known mass');
  const k = clear ? null : cleanKnown({ value: +$('#kmval').value, unit: $('#kmunit').value });
  if (!clear && !k) return status('Known mass: enter a positive number (kg or lb)');
  let notes = [];
  if (t.grp) {
    if (!clear) { const mat = groupMembers(t.grp).map(i => st.bodies[i]).filter(b => !REGION.has(roleOf(b))); if (!mat.length) return status(`Group ${t.grp} has no material bodies (only regions)`); }
    edit(clear ? `clear known mass of ${t.grp}` : `known mass ${knownText(k)} for ${t.grp}`, () => {
      const gk = { ...st.groupKnown }; if (clear) delete gk[t.grp]; else gk[t.grp] = { known: k }; st.groupKnown = gk;
      if (clear) for (const i of groupMembers(t.grp)) { const b = st.bodies[i]; if (b.src === 'known mass' && !b.known) b.src = 'user'; }
      notes = applyKnown();
    });
  } else {
    const b = st.bodies[t.row];
    if (!clear && (b.sign < 0 || REGION.has(roleOf(b)))) return status(`${b.name} is ${b.sign < 0 ? 'a removal body' : 'a region'} — a known mass applies to material parts`);
    edit(clear ? `clear known mass of ${b.name}` : `known mass ${knownText(k)} for ${b.name}`, () => {
      if (clear) { delete b.known; if (b.src === 'known mass') b.src = 'user'; } else b.known = k; notes = applyKnown();
    });
  }
  renderBodies(); renderBalanceInputs(); touchCG(); renderKnownBar(); update();
  if (notes.length) card('warn', `Known mass: ${esc(notes.join('; '))}.`);
  const tb = t.grp ? groupMembers(t.grp).map(i => st.bodies[i]).filter(b => !REGION.has(roleOf(b))) : [st.bodies[t.row]], rb = (t.grp && tb.find(b => !b.known)) || tb[0];
  status(clear ? `Known mass cleared for ${t.label} (densities stay as they are until you change them)` : `Known mass ${knownText(k)} for ${t.label}: ${t.grp ? 'average density' : 'density'} ${fmt(rb.rho, 5)} kg/m³ · mass now ${fmt(tb.reduce((a, b) => a + bmass(b), 0))} g`);
}
// a typed density or material on a body whose density came from a known mass replaces that known mass
function dropKnownFor(b) {
  let n = '';
  if (b.known) { delete b.known; n = `known mass of ${b.name} cleared`; }
  if (b.group && st.groupKnown[b.group]) { const gk = { ...st.groupKnown }; delete gk[b.group]; st.groupKnown = gk; n = `known mass of group ${b.group} cleared`; }
  if (n) { status(n + ' (you typed a density)'); renderKnownBar(); }
}
// ---------- CG reference point ----------
function setCgRef(ref, msg) {
  edit(ref ? 'CG reference point' : 'CG reference: WCS origin', () => { st.cgRef = ref ? { p: ref.p.map(v => +(+v).toPrecision(12)), kind: ref.kind, label: ref.label } : null; });
  view.setCgRef(st.cgRef?.p ?? null); renderCG(); if (msg) status(msg);
}
// ---------- point snapping and hover highlight while picking ----------
const POINT_PICKS = new Set(['pt', 'pts', 'cgref']), FACE_PICKS = new Set(['band', 'cyl', 'loop', 'nrm', 'pin']);
const edgeCache = new WeakMap();
// B-rep edges are built on the first hover (about 1.4 s per million triangles). A body above 250k triangles is built after the
// pointer event returns (the surface point works meanwhile) so the page does not freeze under the pointer.
const edgeWait = new WeakSet();
const edgesOf = b => {
  let E = edgeCache.get(b); if (E) return E;
  if (b.idx.length / 3 > 250000 && !edgeWait.has(b)) { edgeWait.add(b); status(`Building edge snap data for ${b.name}…`); setTimeout(() => { edgeCache.set(b, brepEdges(b)); edgeWait.delete(b); status(`Edge snap data ready for ${b.name}`); if (lastHover) hover(lastHover); }, 30); return null; }
  if (edgeWait.has(b)) return null;
  E = brepEdges(b); edgeCache.set(b, E); return E;
};
const SNAP_PX = 12;
function snapHit(hit) {
  const b = hit && st.bodies[hit.body]; if (!b) return null;
  const off = hit.off || [0, 0, 0], p = hit.point.map((v, k) => v - off[k]), s = snapAt(edgesOf(b), p, SNAP_PX * (hit.px || 0), st.ui.snap);
  return s ? { ...s, body: hit.body, off } : null;
}
const snapText = s => `${SNAP_LABEL[s.kind]}${s.r ? ` · r ${fmt(s.r, 4)} mm` : s.kind !== 'surface' && s.len ? ` · edge ${fmt(s.len, 4)} mm` : ''} · ${st.bodies[s.body]?.name ?? ''}`;
let lastHover = null;
function hover(hit) {
  lastHover = hit; const pk = st.pick; if (!pk) return;
  if (POINT_PICKS.has(pk.mode)) {
    const s = snapHit(hit); const o = s?.off || [0, 0, 0];
    view.setSnapMark(s ? { p: s.p.map((v, k) => v + o[k]), kind: s.kind, line: s.line ? Float64Array.from(s.line, (v, n) => v + o[n % 3]) : null, text: snapText(s) } : null);
    return;
  }
  if (FACE_PICKS.has(pk.mode)) {
    const b = hit && st.bodies[hit.body]; if (!b || !b.faces?.length) return view.setFaceHighlight(-1);
    const f = faceOf(b.faces, hit.tri); if (!f) return view.setFaceHighlight(-1);
    const tris = []; for (let t = f[0]; t <= f[1]; t++) tris.push(t); view.setFaceHighlight(hit.body, tris);
  }
}
view.onHover(hover);

function renderAxis() {
  $('#axis').innerHTML = ['X', 'Y', 'Z'].map(a => `<option>${a}</option>`).join('') + st.bodies.map((b, i) => `<option value="P${i}">${esc(b.name)} principal axis</option>`).join('') + '<option value="C">custom (point + direction)</option>';
  $('#axis').value = [...$('#axis').options].some(o => o.value === st.axis.src) ? st.axis.src : 'C';
}
// ---------- selection (list ⇄ 3-D view) and axis picking ----------
function select(i, from, ev) {
  if (i < 0) { st.sel = -1; st.sels = []; }
  else if (ev && ev.shiftKey && st.sel >= 0) {
    const o = st.order.length === st.bodies.length ? st.order : st.bodies.map((_, k) => k), ia = o.indexOf(st.sel), ib = o.indexOf(i); // the list's display order (sorted)
    st.sels = o.slice(Math.min(ia, ib), Math.max(ia, ib) + 1); st.sel = i;
  } else if (ev && (ev.ctrlKey || ev.metaKey)) {
    const ix = st.sels.indexOf(i); if (ix >= 0) st.sels.splice(ix, 1); else st.sels.push(i);
    st.sel = st.sels.includes(i) ? i : (st.sels.at(-1) ?? -1);
  } else { st.sel = i; st.sels = [i]; }
  view.select(st.sels);
  document.querySelectorAll('#bodies tr[data-row]').forEach(r => r.classList.toggle('sel', st.sels.includes(+r.dataset.row)));
  if (i >= 0 && from === 'view') { document.querySelector(`#bodies tr[data-row="${i}"]`)?.scrollIntoView({ block: 'nearest' }); status(`Selected ${st.bodies[i].name}`); }
  touchCG(); ui?.selected(); renderKnownBar();
}
const PICK = { band: 'click a planar face square to the axis for the band start', cyl: 'click a cylindrical face', loop: 'click a face next to a circular edge (hole, boss, end face)', pts: 'click the first point', pt: 'click a spot on the model for the axis point', nrm: 'click a planar face for the axis direction', pin: 'click the drive pin\'s cylindrical face', cgref: 'click an edge end, arc or edge for the CG reference point' };
function pickUI() {
  document.querySelectorAll('[data-pick]').forEach(b => b.classList.toggle('on', b.dataset.pick === st.pick?.mode)); view.cursor(st.pick ? 'crosshair' : '');
  // 0.2.0-alpha.10: the snap filter shows while a point is being picked; hover marks clear when picking stops
  const pt = POINT_PICKS.has(st.pick?.mode); $('#snapbar').hidden = !pt; if (pt) $('#snapfor').textContent = st.pick.mode === 'cgref' ? 'CG reference' : 'axis point';
  view.setSnapMark(null); view.setFaceHighlight(-1); if (st.pick && lastHover) hover(lastHover);
}
function startPick(mode) { st.pick = st.pick?.mode === mode ? null : { mode, pts: [] }; view.setPicks([]); pickUI(); (mode === 'cgref' ? cgrefmsg : axmsg)(st.pick ? `Pick: ${PICK[mode]} (Esc cancels)` : ''); }
function onPick(hit) {
  const pk = st.pick, msgf = pk.mode === 'cgref' ? cgrefmsg : axmsg; if (!hit) return msgf(`Pick: nothing under the pointer — ${PICK[pk.mode]}`, true);
  const b = st.bodies[hit.body];
  // 0.2.0-alpha.10: point picks take the snapped point (end point, arc centre, mid point, or the surface point)
  let sp = null;
  if (POINT_PICKS.has(pk.mode)) { sp = snapHit(hit); if (!sp) return msgf('Pick: nothing to snap to here — move nearer an edge, or tick Surface point in the snap filter', true); }
  const spTxt = sp && `${SNAP_LABEL[sp.kind].toLowerCase()}${sp.r ? ` (r ${fmt(sp.r, 4)} mm)` : ''} of ${b.name}`;
  if (pk.mode === 'cgref') { st.pick = null; pickUI(); cgrefmsg(''); return setCgRef({ p: sp.p, kind: sp.kind, label: spTxt }, `CG reference: ${spTxt}`); }
  if (pk.mode === 'pts') {
    pk.pts.push(sp.p); view.setPicks(pk.pts);
    if (pk.pts.length < 2) return axmsg('Pick: click the second point');
    const a = makeAxis(pk.pts[0], pk.pts[1].map((v, k) => v - pk.pts[0][k]));
    if (a.error) { pk.pts = []; view.setPicks([]); return axmsg(a.error + ' — click the first point again', true); }
    a.d = canon(a.d); return setAxis(a, 'C', 'axis through 2 picked points');
  }
  if (pk.mode === 'pt') return setAxis({ p: sp.p, d: st.axis.d }, 'C', `axis point: ${spTxt}; direction kept`);
  if (pk.mode === 'band') {
    const ft = faceTris(b, hit.tri), r = fitPlane(b.pos, b.idx, ft.tris); st.pick = null; pickUI();
    if (r.error) return bandmsg(r.error, true);
    st.bal.band.face = { p: r.p, d: r.d }; st.bal.band.mode = 'face'; axmsg(''); bandmsg(`band face: planar face of ${b.name} (${ft.how})`); return update();
  }
  if (pk.mode === 'nrm' || pk.mode === 'pin' || pk.mode === 'cyl') {
    const ft = faceTris(b, hit.tri);
    if (pk.mode === 'nrm') { const r = fitPlane(b.pos, b.idx, ft.tris); if (r.error) return axmsg(r.error, true); return setAxis({ p: st.axis.p, d: canon(r.d) }, 'C', `normal of a planar face of ${b.name} (${ft.how}); point kept`); }
    const r = fitCylinderTris(b.pos, b.idx, ft.tris);
    if (pk.mode === 'pin') { st.pick = null; pickUI(); st.pinBody = hit.body; if (r.error) return pinmsg(r.error + ` (${ft.how})`, true); setPin({ src: 'pick', p: r.p, d: r.d, r: r.r }, `pin cylinder of ${b.name} (${ft.how}): r = ${fmt(r.r, 4)} mm, fit RMS ${fmt(100 * r.rms, 2)} % of r`); return; }
    if (r.error) return axmsg(r.error + (ft.how === 'mesh region' ? ' (no B-rep face ids; fitted a mesh region)' : ''), true);
    const t = hit.point.reduce((a, v, k) => a + (v - r.p[k]) * r.d[k], 0), p = r.p.map((v, k) => v + t * r.d[k]);
    return setAxis({ p, d: r.d }, 'C', `cylinder of ${b.name}: r = ${fmt(r.r, 4)} mm, fit RMS ${fmt(100 * r.rms, 2)} % of r${ft.how === 'mesh region' ? ' (mesh-region fit: no B-rep face ids)' : ''}`);
  }
  const f = faceOf(b.faces || [], hit.tri); if (!f) return axmsg('no B-rep face data for this body', true);
  const r = (pk.mode === 'cyl' ? fitCylinder : fitLoop)(b.pos, b.idx, f[0], f[1], hit.point);
  if (r.error) return axmsg(r.error, true);
  // cylinder: the axis point is the foot of the picked point on the fitted axis
  const t = pk.mode === 'cyl' ? hit.point.reduce((a, v, k) => a + (v - r.p[k]) * r.d[k], 0) : 0, p = r.p.map((v, k) => v + t * r.d[k]);
  setAxis({ p, d: r.d }, 'C', `${pk.mode === 'cyl' ? 'cylinder' : 'circular edge'} of ${b.name}: r = ${fmt(r.r, 4)} mm, fit RMS ${fmt(100 * r.rms, 2)} % of r`);
}
view.onClick((hit, e) => st.pick ? onPick(hit) : select(hit ? hit.body : -1, 'view', e));
document.addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (ui?.escape()) return; if (st.pick) { const m = st.pick.mode; st.pick = null; view.setPicks([]); pickUI(); (m === 'cgref' ? cgrefmsg : axmsg)('Pick cancelled'); } else select(-1); });
// 0.2.0-alpha.10: list / set-up shortcuts (not while typing in a box): Ctrl/⌘+Z undo, Ctrl/⌘+Shift+Z or Ctrl+Y redo,
// Ctrl/⌘+S save, Delete removes the selected parts, F2 renames, Alt+↑ / Alt+↓ move the selected rows
document.addEventListener('keydown', e => {
  const typing = e.target.closest?.('input, select, textarea, [contenteditable]'), mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (mod && k === 's') { e.preventDefault(); return saveSession(); }
  if (typing) return;
  if (mod && k === 'z') { e.preventDefault(); return undoRedo(e.shiftKey ? 1 : -1); }
  if (mod && k === 'y') { e.preventDefault(); return undoRedo(1); }
  if (!st.bodies.length || mod) return;
  if (e.key === 'Delete' && st.sels.length) { e.preventDefault(); return removeParts(); }
  if (e.key === 'F2') { e.preventDefault(); return renameSelected(); }
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && st.sels.length) {
    e.preventDefault(); const sel = new Set(st.sels), o = st.order, pos = o.map((i, n) => sel.has(i) ? n : -1).filter(n => n >= 0);
    const t = e.key === 'ArrowUp' ? o.slice(0, pos[0]).reverse().find(i => !sel.has(i)) : o.slice(pos.at(-1) + 1).find(i => !sel.has(i));
    if (t != null) moveRows(st.sels.slice(), { row: t }, e.key === 'ArrowUp' ? 'before' : 'after');
  }
});
// ---------- 0.2.0-alpha.10: parts list drag to reorder, double-click to rename ----------
{
  const tb = $('#bodies tbody');
  // rows are draggable; while a box or menu in a row is used the row is not (text selection in a number box keeps working)
  tb.addEventListener('pointerdown', e => { const tr = e.target.closest('tr[draggable]'); if (tr && e.target.closest('input, select, textarea')) { tr.draggable = false; const back = () => { tr.draggable = true; }; e.target.addEventListener('blur', back, { once: true }); setTimeout(() => { if (document.activeElement !== e.target) back(); }, 400); } });
  tb.addEventListener('dragstart', e => {
    const tr = e.target.closest?.('tr[data-row], tr[data-grp]'); if (!tr) return;
    if (tr.dataset.grp != null) rowDrag = { items: groupMembers(tr.dataset.grp), block: tr.dataset.grp };
    else { const i = +tr.dataset.row; rowDrag = { items: st.sels.includes(i) ? st.order.filter(j => st.sels.includes(j)) : [i], block: null }; }
    rowDrag.items = rowDrag.items.filter(i => !st.bodies[i]?.generated); if (!rowDrag.items.length) { rowDrag = null; e.preventDefault(); return; }
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'rab-rows'); tr.classList.add('dragging');
  });
  tb.addEventListener('dragover', e => {
    if (!rowDrag) return; const tr = e.target.closest('tr[data-row], tr[data-grp]'); e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move'; clearDropMarks();
    if (tr && !(tr.dataset.row != null && rowDrag.items.includes(+tr.dataset.row))) tr.classList.add('drop-' + dropZone(tr, e.clientY));
  });
  tb.addEventListener('drop', e => {
    if (!rowDrag) return; e.preventDefault(); e.stopPropagation(); const tr = e.target.closest('tr[data-row], tr[data-grp]'), d = rowDrag; rowDrag = null; clearDropMarks();
    if (!tr) return; const where = dropZone(tr, e.clientY), tgt = tr.dataset.grp != null ? { grp: tr.dataset.grp, block: d.block } : { row: +tr.dataset.row, block: d.block };
    if (tr.dataset.grp === d.block) return;
    if (moveRows(d.items, tgt, where)) status(`Moved ${d.block ? 'group ' + d.block : d.items.length === 1 ? st.bodies[d.items[0]]?.name : d.items.length + ' parts'}${where === 'into' ? ' into ' + tr.dataset.grp : ''} (manual order)`);
  });
  tb.addEventListener('dragend', () => { rowDrag = null; clearDropMarks(); tb.querySelectorAll('tr.dragging').forEach(r => r.classList.remove('dragging')); });
  tb.addEventListener('dblclick', e => {
    const n = e.target.closest('.n'); if (!n) return; const tr = n.closest('tr'); e.preventDefault();
    if (tr.dataset.grp != null) startRename({ grp: tr.dataset.grp }); else if (tr.dataset.row != null) startRename({ row: +tr.dataset.row });
  });
}
// header: Save, Undo, Redo (0.2.0-alpha.10)
function saveSession() { if (!st.bodies.length && !st.tools.length) return status('Nothing to save yet — import a STEP file first'); exportAs('json'); status('Session saved (balance-session.json: parts, order, names, groups, known masses, CG reference, balance set-up). Drop it back in to continue.'); }
$('#save').addEventListener('click', saveSession);
$('#hundo').addEventListener('click', () => undoRedo(-1));
$('#hredo').addEventListener('click', () => undoRedo(1));
$('#snapbar').addEventListener('change', e => { const k = e.target.dataset.snap; if (k) { st.ui.snap = { ...st.ui.snap, [k]: e.target.checked }; if (lastHover) hover(lastHover); } });
const LABEL = { h: 'h', x: 'x', y: 'y', z: 'z', rx: 'rx°', ry: 'ry°', rz: 'rz°', rho: 'ρ', r: 'r', ri: 'ri', ro: 'ro', a0: 'a0°', sweep: 'sw°', sc: 'scale' };
function renderTools() {
  $('#tools').innerHTML = st.tools.map((t, i) => `<div class="tool" data-i="${i}">
    <div class="row"><input data-k="name" value="${esc(t.name)}" size="10"> <b>${esc(t.kind)}</b>
      <select data-k="role"><option ${t.role === 'counterweight' ? 'selected' : ''}>counterweight</option><option ${t.role === 'swinglink' ? 'selected' : ''}>swinglink</option></select>
      <select data-k="sign"><option value="1" ${t.sign > 0 ? 'selected' : ''}>add</option><option value="-1" ${t.sign < 0 ? 'selected' : ''}>remove</option></select>
      <button data-del="${i}" title="Remove tool">✕</button>${valid(t) ? '' : ' <span class="bad">invalid</span>'}</div>
    <div class="grid">${[...PARAMS[t.kind], ...COMMON_PARAMS].map(k => `<label class="${t.free?.[k] ? 'f' : ''}"><span>${LABEL[k]}</span><input type="number" step="any" data-k="${k}" value="${+(+t[k]).toPrecision(8)}">
      <input type="checkbox" title="free for optimiser" data-free="${k}" ${t.free?.[k] ? 'checked' : ''}>${t.free?.[k] ? `<span class="free"><input type="number" step="any" data-lo="${k}" value="${esc(t.free[k][0])}"><input type="number" step="any" data-hi="${k}" value="${esc(t.free[k][1])}"></span>` : ''}</label>`).join('')}</div>
    ${t.kind === 'prism' ? `<textarea data-k="pts" title="x,y; x,y; … (mm, local)">${esc(t.pts.map(p => p.join(',')).join('; '))}</textarea>` : ''}
    <div class="src">mass ${valid(t) ? fmt(toolMoments(t).m) : '—'} g</div></div>`).join('');
}
const pct = f => (100 * f).toPrecision(2) + ' %';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const defBounds = (k, v) => /^(a0|rx|ry|rz)$/.test(k) ? [-180, 180] : k === 'sweep' ? [5, 360] : [Math.max(/^(x|y|z)$/.test(k) ? -1e9 : 0, +(v - Math.max(Math.abs(v), 10)).toFixed(3)), +(v + Math.max(Math.abs(v), 10)).toFixed(3)];

$('#panel').addEventListener('input', e => {
  const el = e.target, card = el.closest('.tool');
  if (el.dataset.rho) { const b = st.bodies[+el.dataset.rho]; dropKnownFor(b); b.rho = +el.value; b.src = 'user'; b.mat = materialId(b.rho); const ms = $(`[data-mat="${el.dataset.rho}"]`); if (ms) ms.outerHTML = matSel(b, +el.dataset.rho); $(`[data-mass="${el.dataset.rho}"]`).textContent = fmt(bmass(b)); $(`[data-src="${el.dataset.rho}"]`).innerHTML = srcText(b); if (roleOf(b) === 'hub') renderBalanceInputs(); renderNX(); return update(); }
  if (!card) return;
  const t = st.tools[+card.dataset.i], k = el.dataset.k;
  if (k === 'pts') { const p = el.value.split(';').map(s => s.split(',').map(Number)).filter(p => p.length === 2 && p.every(isFinite)); if (p.length >= 3) t.pts = p; }
  else if (k === 'name' || k === 'role') t[k] = el.value; else if (k) t[k] = +el.value;
  if (el.dataset.lo) t.free[el.dataset.lo][0] = +el.value; if (el.dataset.hi) t.free[el.dataset.hi][1] = +el.value;
  card.querySelector('.src').textContent = `mass ${valid(t) ? fmt(toolMoments(t).m) : '—'} g`; update();
});
$('#panel').addEventListener('change', e => {
  const el = e.target, card = el.closest('.tool');
  if (el.id === 'expfmt') { $('#exphubl').hidden = el.value !== 'step'; return; }
  if (el.id === 'stlunit' || el.id === 'exphub') return;
  // 0.2.0-alpha.9: visibility only (the balance is not changed); Ignore leaves a body out of the balance
  if (el.dataset.on) { const i = +el.dataset.on; st.bodies[i].on = el.checked; view.showBody(i, el.checked); return renderGroupVis(); }
  if (el.dataset.gon != null) { const g = el.dataset.gon; st.bodies.forEach((b, i) => { if (b.group === g) { b.on = el.checked; view.showBody(i, el.checked); } }); return renderBodies(); }
  if (el.dataset.grole != null) return groupRole(el.dataset.grole, el.value);
  if (el.id === 'grpto') { const g = el.value; el.value = ''; if (g) addToGroup(g); return; } // 0.2.0-alpha.10
  if (el.id === 'kmunit' || el.id === 'kmval') return;
  if (el.id === 'axis') { const v = el.value; if (PRESET[v]) setAxis({ p: st.axis.p, d: PRESET[v] }, v); else if (v[0] === 'P') setAxis(principal(+v.slice(1)), v); else axmsg('custom axis: type the point and direction, or pick it in the 3-D view'); return; }
  if (/^[od][xyz]$/.test(el.id)) return typedAxis();
  if (el.id === 'defrho') { st.bodies.forEach(b => { if (b.src === 'default') { b.rho = +el.value; b.mat = materialId(b.rho); } }); renderBodies(); return update(); }
  if (el.dataset.role != null) { const i = +el.dataset.role, cleared = setRole(st.bodies, i, el.value); if (Object.keys(st.groupKnown).length) applyKnown(); /* a member that became a region changes the group's average density */ if (cleared.length) status(`${ROLES.find(r => r.id === el.value).label} moved to ${st.bodies[i].name} (cleared from ${cleared.map(j => st.bodies[j].name).join(', ')})`); st.check = null; view.setOutside(null); renderBodies(); renderBalanceInputs(); return update(); }
  if (el.dataset.mat != null) { const i = +el.dataset.mat, b = st.bodies[i]; dropKnownFor(b); if (el.value === CUSTOM) { b.mat = CUSTOM; b.src = 'user'; status(`${b.name}: custom density — type it in ρ (kg/m³)`); } else applyMaterial(b, el.value); renderBodies(); renderBalanceInputs(); return update(); }
  if (el.id === 'added') { st.bal.added = el.value === CUSTOM ? { mode: CUSTOM, rho: validRho(+$('#addedrho').value) ? +$('#addedrho').value : null } : { mode: el.value, rho: null }; renderBalanceInputs(); return update(); }
  if (el.id === 'addedrho') { st.bal.added = { mode: CUSTOM, rho: validRho(+el.value) ? +el.value : null }; return update(); }
  if (el.id === 'pine' || el.id === 'pinang') {
    const cur = pinNow(); const e = $('#pine').value.trim() === '' ? cur?.e ?? NaN : +$('#pine').value, a = $('#pinang').value.trim() === '' ? cur?.ang ?? 0 : +$('#pinang').value; const t = pinTyped(e, a); if (t.error) return pinmsg(t.error, true);
    // M8: a picked pin stays geometry — moved to the typed e / angle about the spin axis (unchanged values keep the current e / angle)
    if (st.bal.pin?.src === 'pick') { const ue = Math.abs(e - cur.e) < 1e-9 * Math.max(1, cur.e) ? cur.e : e, ua = Math.abs(a - cur.ang) < 1e-9 ? cur.ang : a; setPin(movePin(st.bal.pin, st.axis, ue, ua), 'picked pin moved about the spin axis'); return; }
    setPin(t, 'typed pin e / angle'); return;
  }
  if (el.id === 'load') { const v = el.value; st.bal.load = v === 'none' ? { kind: 'none', body: -1, mass: null } : v === 'mass' ? { kind: 'mass', body: -1, mass: +$('#loadmass').value > 0 ? +$('#loadmass').value : null } : { kind: 'body', body: +v.slice(1), mass: null }; renderBalanceInputs(); return update(); }
  if (el.id === 'loadmass') { st.bal.load = { kind: 'mass', body: -1, mass: +el.value > 0 ? +el.value : null }; return update(); }
  if (el.id === 'hubmesh') { st.bal.hubMesh = el.value === 'fast' ? 'fast' : 'fine'; return update(); }
  if (el.id === 'rpm') { st.bal.rpm = +el.value > 0 ? +el.value : null; return update(); }
  if (el.id === 'bandmode') { st.bal.band.mode = el.value; return update(); }
  if (el.id === 'bandt') { st.bal.band.thick = el.value.trim() === '' ? null : +el.value; return update(); }
  if (el.id === 'band0' || el.id === 'band1') { st.bal.band[el.id === 'band0' ? 'start' : 'end'] = el.value.trim() === '' ? null : +el.value; return update(); }
  if (el.id === 'gencell' || el.id === 'gentol') { st.bal.gen[el.id === 'gencell' ? 'cell' : 'tol'] = +el.value > 0 ? +el.value : null; return update(); }
  if (el.id === 'tolv' || el.id === 'tolk') { st.bal.tol = { kind: $('#tolk').value, value: $('#tolv').value.trim() === '' ? null : +$('#tolv').value }; return update(); }
  if (card && el.dataset.free) { const t = st.tools[+card.dataset.i], k = el.dataset.free; t.free ??= {}; if (el.checked) t.free[k] = defBounds(k, t[k]); else delete t.free[k]; renderTools(); }
  if (card && (el.dataset.k === 'sign' || el.dataset.k === 'role')) { renderTools(); update(); }
});
$('#panel').addEventListener('focusout', e => { if (/^[od][xyz]$/.test(e.target.id)) typedAxis(); });
$('#panel').addEventListener('keydown', e => { if (e.key === 'Enter' && /^[od][xyz]$/.test(e.target.id)) typedAxis(); });
$('#panel').addEventListener('click', e => {
  const el = e.target, row = el.closest('#bodies tr[data-row]'), grow = el.closest('#bodies tr[data-grp]');
  if (el.closest('[data-gtog]')) { const g = el.closest('[data-gtog]').dataset.gtog; st.ui.collapsed ??= {}; st.ui.collapsed[g] = !st.ui.collapsed[g]; return renderBodies(); }
  if (grow && !el.closest('input') && !el.closest('select')) { const m = groupMembers(grow.dataset.grp); const add = e.ctrlKey || e.metaKey; selectMany(add ? [...new Set([...st.sels, ...m])] : m); return status(`Selected group ${grow.dataset.grp} (${m.length} bodies)`); }
  if (el.id === 'hideall') return setAllVisible(false);
  if (el.id === 'unhideall') return setAllVisible(true);
  if (el.id === 'grpmake') return makeGroup();
  if (el.id === 'grpundo') return ungroup();
  // 0.2.0-alpha.10
  if (el.id === 'grpout') return leaveGroup();
  if (el.id === 'rename') return renameSelected();
  if (el.id === 'rmpart') return removeParts();
  if (el.id === 'kmset') return setKnown(false);
  if (el.id === 'kmclear') return setKnown(true);
  if (el.id === 'cgrefclear') { if (st.pick?.mode === 'cgref') { st.pick = null; pickUI(); } cgrefmsg(''); return setCgRef(null, 'CG reference back to the WCS origin (0, 0, 0)'); }
  if (el.closest('input.rn')) return;
  if (row && !el.closest('input') && !el.closest('.ib')) {
    const i = +row.dataset.row, mod = e.ctrlKey || e.metaKey || e.shiftKey;
    if (e.detail > 1) return; // 0.2.0-alpha.10: the second click of a double-click (rename) keeps the selection
    if (!mod && i === st.sel && st.sels.length === 1) select(-1, 'list', e); else select(i, 'list', e);
  }
  if (el.dataset.pick) startPick(el.dataset.pick);
  if (el.dataset.add) {
    // new tools sit on the spin axis (local z = w) at an end of the span; a cylinder 30 mm off-axis along u
    const { fr, sp } = update(), z = st.tools.length % 2 ? sp[0] - 5 : sp[1], k = el.dataset.add === 'cylinder' ? 30 : 0, R = fr.R;
    const pos = [0, 1, 2].map(i => num(fr.o[i] + k * R[i] + z * R[6 + i])), ang = eulerZYX([R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]]);
    const t = makeTool(el.dataset.add, { x: pos[0], y: pos[1], z: pos[2], ...Object.fromEntries(Object.entries(ang).map(([a, v]) => [a, num(v)])) }), c = (v, w) => [num(v - w), num(v + w)];
    t.free = el.dataset.add === 'sector' ? { a0: [-180, 180], sweep: [5, 180], h: [0.2, 20] } : el.dataset.add === 'cylinder' ? { x: c(t.x, 60), y: c(t.y, 60) } : { rz: [-180, 180], h: [0.2, 20] };
    if (el.dataset.add === 'cylinder') t.r = 5;
    st.tools.push(t); renderTools(); update(); if (!st.bodies.length) view.fit();
  }
  if (el.dataset.del) { st.tools.splice(+el.dataset.del, 1); renderTools(); update(); }
  if (el.dataset.exp) exportAs(el.dataset.exp);
  if (el.id === 'undo' && st.undo) { st.tools = st.undo; st.undo = null; el.disabled = true; renderTools(); update(); $('#optout').textContent = 'Reverted.'; }
  if (el.id === 'run') runOpt();
  if (el.id === 'calcg') calcCG();
  if (el.id === 'cancel') job?.cancel();
  if (el.id === 'ccancel') cjob?.cancel();
  if (el.id === 'hcancel') hjob?.cancel();
  if (el.id === 'hubremesh') { const H = st.bodies[roleIndex(st.bodies).hub]; if (H) { H.fineState = ''; update(); } }
  if (el.id === 'contain') runContain();
  if (el.id === 'gen') runGen();
  if (el.id === 'gcancel') gjob?.cancel();
  if (el.id === 'genremove') removeGenerated();
  if (el.id === 'genexport') exportGen();
  if (el.id === 'xcancel') xjob?.cancel();
  if (el.id === 'copytable') copyNX();
  if (el.id === 'pinclear') { st.bal.pin = null; st.pinNote = ''; pinmsg(''); renderBalanceInputs(); update(); }
  if (el.id === 'ptcg') { const r = assemblyCG(st.bodies, st.sels); if (r.error) axmsg(r.error === 'none' ? 'select one or more bodies first, then snap the point to their CG' : 'net mass of the selection is not positive', true); else setAxis({ p: r.c, d: st.axis.d }, 'C', `axis point = CG of ${r.n} selected bod${r.n === 1 ? 'y' : 'ies'}; direction kept`); }
});

function runOpt() {
  const { fr, base, sp } = update();
  const free = st.tools.flatMap(t => Object.entries(t.free || {}).map(([key, [lo, hi]]) => ({ id: t.id, key, lo, hi, name: t.name, from: t[key] })));
  if (!free.length) return $('#optout').innerHTML = '<p class="bad">Free at least one tool value (tick its ☐).</p>';
  if (free.some(p => !(p.hi > p.lo))) return $('#optout').innerHTML = '<p class="bad">Each free value needs hi &gt; lo.</p>';
  const L = +$('#lref').value || Math.max(sp[1] - sp[0], 1), t0 = performance.now();
  const res = optimize(base, st.tools, free, fr, { L, w: +$('#wc').value, lam: +$('#lam').value });
  if (!res.after.r) return $('#optout').innerHTML = '<p class="bad">No valid solution inside the bounds.</p>';
  st.undo = st.tools; st.tools = res.tools; $('#undo').disabled = false;
  const dm = res.after.dm, b = res.before.r, a = res.after.r;
  st.last = { L, w: +$('#wc').value, lam: +$('#lam').value, evals: res.evals, ms: performance.now() - t0, params: res.params.map(({ name, key, lo, hi, from, value }) => ({ tool: name, param: key, lo, hi, from, value })),
    before: b && { U: b.U, C: b.C }, after: { U: a.U, C: a.C }, addedMass: dm };
  $('#optout').innerHTML = `<table><tr><th>Tool.param</th><th>from</th><th>→ suggested</th></tr>${st.last.params.map(p => `<tr><td>${esc(p.tool)}.${p.param}</td><td>${fmt(p.from)}</td><td><b>${fmt(p.value, 4)}</b></td></tr>`).join('')}</table>
    <p>|U| ${b ? fmt(b.Umag) : '—'} → <b>${fmt(a.Umag)}</b> g·mm · |C| ${b ? fmt(b.Cmag) : '—'} → <b>${fmt(a.Cmag)}</b> g·mm² · tools mass ${fmt(dm)} g · ${res.evals} evals, ${fmt(st.last.ms, 0)} ms</p>`;
  renderTools(); update();
}


// ---------- assembly CG (mass-weighted CoM of the current list/view selection) ----------
// Stale handling: the result and marker stay visible after a calculation; if the selection, a density,
// or the body set then changes, the readout and marker are marked stale until Calculate CG is clicked again.
// Loading a session never clears stale (H2); only a successful Calculate CG does. A restored CG is
// current only if the saved CG was not stale and every saved body matches exactly with the same body
// count (H3; a missing stale flag is treated as stale). Otherwise the numbers are kept but marked
// stale, or dropped, and a notice is shown.
const cgKey = () => sessionKey(st.sels, st.bodies);
function touchCG() {
  if (!st.cg || st.cg.error) return;
  const next = holdStale(st.cg, cgKey());
  if (next.stale !== !!st.cg.stale) { st.cg = next; renderCG(); }
}
function calcCG() {
  const r = assemblyCG(st.bodies, st.sels);
  st.cg = r.error ? r : { ...r, key: cgKey(), stale: false, dropped: false, notice: '' };
  renderCG();
}
// 0.2.0-alpha.10: the reference line under the readout (WCS origin, or a picked point with a way back to the origin)
function renderCgRef() {
  const el = $('#cgrefline'); if (!el) return; const R = st.cgRef;
  el.innerHTML = R ? `CG reference: <b>${esc(R.label || 'picked point')}</b> <span class="hint">at (${R.p.map(v => fmt(v)).join(', ')}) mm from the WCS origin</span>` : 'CG reference: <b>WCS origin (0, 0, 0)</b>';
  $('#cgrefclear').disabled = !R; view.setCgRef(R?.p ?? null);
}
function renderCG() {
  renderCgRef();
  const el = $('#cgout'), r = st.cg;
  if (r?.dropped) {
    el.className = 'hint stale'; el.innerHTML = `<span class="tag">stale</span> Saved assembly CG was not restored${r.notice ? ' (' + esc(r.notice) + ')' : ''}. Click Calculate CG to compute it for the current selection.`;
    view.setAssemblyCG(null); return;
  }
  if (!r || r.error === 'none') {
    el.className = 'hint'; el.textContent = r?.error === 'none' ? 'No bodies selected — select one or more in the list or the 3-D view, then Calculate CG.' : 'Select one or more bodies (Ctrl-click or Shift-click to add), then Calculate CG.';
    view.setAssemblyCG(null); return;
  }
  if (r.error) {
    el.className = 'hint bad'; el.textContent = r.error === 'negative' ? 'Net mass is negative — cannot compute a centre of gravity.' : 'Net mass is zero — cannot compute a centre of gravity.';
    view.setAssemblyCG(null); return;
  }
  el.className = 'cgout' + (r.stale ? ' stale' : '');
  const R = st.cgRef, c = relativeTo(r.c, R);
  el.innerHTML = `${r.stale ? '<span class="tag">stale</span> ' : ''}<b>Assembly CG</b> · <span id="cgn">${r.n}</span> bod${r.n === 1 ? 'y' : 'ies'} · <span id="cgm">${fmt(r.m)}</span> g
    <div class="xyz"><span>X</span><b id="cgx">${fmt(c[0])}</b><span>mm</span><span>Y</span><b id="cgy">${fmt(c[1])}</b><span>mm</span><span>Z</span><b id="cgz">${fmt(c[2])}</b><span>mm</span></div>
    <div class="src" id="cgref">${R ? `relative to the CG reference (${esc(R.label || 'picked point')}), along model X, Y, Z · from the WCS origin: ${r.c.map(v => fmt(v)).join(', ')} mm` : 'from WCS origin (0, 0, 0)'}${r.stale ? ' — selection, density or bodies changed; click Calculate CG to refresh' : ''}${r.notice ? ' — ' + esc(r.notice) : ''}</div>`;
  view.setAssemblyCG(r.c, r.stale);
}


// ---------- 0.2.0: hub static balance, drive pin, orbiting load, check mode ----------
const pinmsg = (m, bad) => { $('#pinmsg').textContent = m; $('#pinmsg').className = 'hint' + (bad ? ' bad' : ''); };
// The pin in the current axis frame: a picked pin keeps its world axis, so e / angle follow axis edits.
const pinNow = () => { const p = st.bal.pin; if (!p) return null; return p.src === 'pick' ? { ...pinFromAxis({ p: p.p, d: p.d, r: p.r }, st.axis), d: p.d } : p; };
function setPin(pin, msg) { st.pinNote = msg; st.bal.pin = pin; renderBalanceInputs(); update(); }
// M8: pin boxes and message are refreshed on every update, so a picked pin's e / angle follow axis changes
function renderPin() {
  const pin = pinNow(), act = document.activeElement?.id;
  if (act !== 'pine') $('#pine').value = pin ? +pin.e.toPrecision(8) : ''; if (act !== 'pinang') $('#pinang').value = pin ? +pin.ang.toPrecision(8) : '';
  if (!pin) { if ($('#pinmsg').className === 'hint') $('#pinmsg').textContent = ''; return; }
  pinmsg(`${st.pinNote || (pin.src === 'pick' ? 'picked pin' : 'typed pin')} → e ${fmt(pin.e, 4)} mm, ∠ ${fmt(pin.ang, 2)}°${pin.src === 'pick' ? ' (picked geometry; follows the spin axis)' : ''}${pin.warn ? ' — ⚠ ' + pin.warn : ''}`, !!pin.warn);
}
// M7: an orbiting-load body that became Hub or Boundary (or is gone) is cleared, so the maths matches the selector
const loadOK = L => L.kind !== 'body' || (st.bodies[L.body] && roleOf(st.bodies[L.body]) !== 'hub' && !REGION.has(roleOf(st.bodies[L.body])));
function checkLoad() { if (loadOK(st.bal.load)) return false; const b = st.bodies[st.bal.load.body]; st.bal.load = { kind: 'none', body: -1, mass: null }; status(`Orbiting load cleared${b ? ` (${b.name} is now ${ROLES.find(r => r.id === roleOf(b)).label})` : ''}`); return true; }
function renderBalanceInputs() {
  checkLoad();
  const hi = roleIndex(st.bodies), hub = st.bodies[hi.hub], a = st.bal.added;
  $('#added').innerHTML = `<option value="hub">Same as rotor${hub ? ' (' + esc(materialName(hub.mat ?? materialId(hub.rho), hub.rho)) + ')' : ''}</option>` + MATERIALS.map(m => `<option value="${m.id}">${m.name}</option>`).join('') + `<option value="${CUSTOM}">Custom…</option>`;
  $('#added').value = a.mode; $('#addedrho').hidden = a.mode !== CUSTOM; if (a.mode === CUSTOM && a.rho) $('#addedrho').value = a.rho;
  const am = addedMaterial(a, hub); $('#addedinfo').textContent = am ? `${fmt(gcc(am.rho), 4)} g/cc · added by the generator` : a.mode === 'hub' ? 'set a Rotor first' : 'type a density';
  const L = st.bal.load;
  $('#load').innerHTML = '<option value="none">none</option><option value="mass">typed mass (g)</option>' + st.bodies.map((b, i) => roleOf(b) === 'hub' || REGION.has(roleOf(b)) || b.generated ? '' : `<option value="b${i}">${esc(b.name)}${roleOf(b) ? ' [' + ROLES.find(r => r.id === roleOf(b)).label + ']' : ''}</option>`).join('');
  $('#load').value = L.kind === 'body' ? 'b' + L.body : L.kind; if (!$('#load').value) { $('#load').value = 'none'; }
  $('#loadmass').hidden = L.kind !== 'mass'; if (L.kind === 'mass' && L.mass) $('#loadmass').value = L.mass;
  $('#hubmesh').value = st.bal.hubMesh === 'fast' ? 'fast' : 'fine';
  if (st.bal.rpm) $('#rpm').value = st.bal.rpm; $('#tolk').value = st.bal.tol?.kind || 'gmm'; if (st.bal.tol?.value != null) $('#tolv').value = st.bal.tol.value;
}
const ang = a => { if (a == null) return '—'; const x = +(+a).toFixed(2); return (x >= 360 ? 0 : x).toFixed(2) + '°'; };
const isoTxt = iso => iso ? `G ${fmt(iso.G, 3)} mm/s (e ${fmt(iso.e * 1000, 3)} µm) · nearest G${iso.nearest} · meets ${iso.meets ? 'G' + iso.meets : '— (above G4000)'}` : '<span class="hint">enter RPM for the ISO 1940 grade</span>';
// ---------- 0.2.0-alpha.6: fine hub mesh (worker, progress, Cancel) ----------
// Fine (default): when a body becomes the Hub, its solid is re-meshed on its own (src/hub-mesh.js) and its vol / ±
// are replaced by the fine values (kept per body, so switching Fast ⇄ Fine is instant after the first run).
// Fast: the import values. The display / contact geometry is always the import mesh.
let hjob = null, uidSeq = 0;
const HUB_TIMEOUT_S = 900;
const hubmsg = (m, bad) => { $('#hubmeshmsg').textContent = m; $('#hubmeshmsg').className = 'hint' + (bad ? ' bad' : ''); };
const fineable = b => b && b.srcFile && Number.isInteger(b.solidIndex) && !b.generated && !b.unc?.exact && !b.mesh?.stl;
function useMass(b, fine) {
  const v = fine && b.fine ? b.fine : { vol: b.importVol, unc: b.importUnc, mesh: b.importMesh };
  if (v.vol && b.vol !== v.vol) { b.vol = v.vol; b.unc = v.unc; b.mesh = v.mesh; return true; }
  return false;
}
function hubMeshSync() {
  // 0.2.0-alpha.9: the fine re-mesh is for a one-body rotor; a rotor of several bodies uses their import meshes
  const hi = roleIndex(st.bodies), H = hi.hubs.length === 1 ? st.bodies[hi.hub] : null, fine = st.bal.hubMesh !== 'fast';
  if (hjob && (!fine || !H || H.uid !== hjob.uid)) hjob.cancel('superseded');
  let ch = false; for (const b of st.bodies) if (b.importVol) ch = useMass(b, fine && b === H) || ch;
  if (ch) queueMicrotask(renderBodies); // body table source / V / ± follow the hub mesh
  $('#hubremesh').hidden = !(fine && fineable(H) && !H.fine && !hjob && H.fineState);
  if (!H) return hubmsg(hi.hubs.length > 1 ? `rotor of ${hi.hubs.length} bodies: import meshes (the fine re-mesh is for a one-body rotor)` : '');
  if (!fine) return hubmsg(fineable(H) ? 'Fast: the rotor uses its import mesh' + (H.importMesh?.coarsened ? ` (coarsened ×${fmt(H.importMesh.scale, 3)})` : '') : '');
  if (H.fine) return hubmsg(`fine mesh: ${(H.fine.mesh.tris / 1e3).toFixed(0)}k triangles, deflection ${fmt(H.fine.mesh.deflection, 3)} mm, 2 passes + Richardson (${(H.fine.ms / 1000).toFixed(1)} s)`);
  if (!fineable(H)) return hubmsg(H.unc?.exact ? 'the rotor mesh is exact (planar faceted)' : H.mesh?.stl ? '' : 'fine re-mesh needs the rotor\'s STEP file in this page (import it again)');
  if (hjob) return;
  if (H.fineState) return hubmsg(H.fineState, true);
  if (!busy) setTimeout(() => runHubMesh(H.uid), 0);
}
function runHubMesh(uid) {
  const H = st.bodies.find(b => b.uid === uid); if (!H || hjob || busy || st.bal.hubMesh === 'fast' || roleOf(H) !== 'hub' || H.fine) return;
  const w = new Worker(new URL('./hub-worker.js', import.meta.url), { type: 'module' }), t0 = performance.now(); let stage = 'starting', done = false;
  const finish = () => { if (done) return; done = true; clearInterval(tick); w.terminate(); const q = hjob?.thenGen; hjob = null; $('#hjob').hidden = true; if (q) setTimeout(() => { if (gjob?.queued) { dropQueuedGen(); runGen(); } }, 0); }; // L25: a Cancel in the gap (gjob already dropped) must not start the run
  const fail = m => { const b = st.bodies.find(x => x.uid === uid); if (b) b.fineState = m; finish(); update(); };
  const tick = setInterval(() => { const s = (performance.now() - t0) / 1000; $('#hjobmsg').textContent = `${H.name}: ${stage}… ${s.toFixed(0)} s`; if (s > HUB_TIMEOUT_S) fail(`fine rotor mesh timed out after ${HUB_TIMEOUT_S} s — using the import mesh; choose Fast for this file`); }, 250);
  hjob = { uid, cancel: why => { if (why === 'superseded') { finish(); return; } fail('fine rotor mesh cancelled — using the import mesh (Re-mesh rotor finely to retry)'); } };
  $('#hjob').hidden = false; $('#hjobmsg').textContent = `${H.name}: fine re-mesh starting…`; hubmsg('');
  w.onmessage = ({ data: d }) => {
    if (d.type === 'progress') stage = d.stage;
    else if (d.type === 'error') fail('fine rotor mesh failed: ' + d.message + ' — using the import mesh');
    else if (d.type === 'done') { const b = st.bodies.find(x => x.uid === uid); if (b) { b.fine = { vol: d.vol, unc: d.unc, mesh: { ...b.importMesh, ...d.mesh }, ms: d.ms }; b.fineState = ''; } finish(); if (b && (b.known || st.groupKnown[b.group])) { applyKnown(); renderBodies(); } update(); } // 0.2.0-alpha.10: a known mass follows the fine volume
  };
  w.onerror = e => { e.preventDefault?.(); fail('fine rotor mesh worker failed (' + (e.message || 'out of memory?') + ') — using the import mesh; choose Fast for this file'); };
  const expect = { bbox: bodyBBox(H), count: H.fileCount, mesh: H.importMesh && { deflection: H.importMesh.deflection, angular: H.importMesh.angular } };
  Promise.all([H.srcFile.arrayBuffer(), compileWasm()]).then(([buf, wasm]) => { if (!done) w.postMessage({ buf, index: H.solidIndex, expect, wasm }, [buf]); }, e => fail('could not read the rotor file: ' + e.message));
}
// 0.2.0-alpha.9: several Rotor bodies form one rotor entity (combined moments; meshes joined for contact and the band).
function rotorEntity(hi) {
  if (hi.hubs.length <= 1) return st.bodies[hi.hub];
  const L = hi.hubs.map(i => st.bodies[i]), first = L[0], k = first.rho * KGM3 * first.sign;
  const mom = L.reduce((a, b) => add(a, bodyMoments(b)), zero()), n = L.reduce((a, b) => a + b.pos.length, 0), pos = new Float64Array(n), idx = new Uint32Array(L.reduce((a, b) => a + b.idx.length, 0));
  let o = 0, q = 0; for (const b of L) { pos.set(b.pos, o); for (let j = 0; j < b.idx.length; j++) idx[q + j] = b.idx[j] + o / 3; o += b.pos.length; q += b.idx.length; }
  const big = L.reduce((a, b) => Math.abs(bmass(b)) > Math.abs(bmass(a)) ? b : a);
  return { name: `Rotor (${L.length} bodies)`, entity: true, members: hi.hubs.slice(), pos, idx, rho: first.rho, mat: first.mat, sign: first.sign, vol: scale(mom, 1 / k), unc: big.unc, mesh: { ...(big.mesh || {}), deflection: Math.max(...L.map(b => b.mesh?.deflection || 0)) }, faces: [] };
}
function balanceState() {
  const hi = roleIndex(st.bodies), hub = rotorEntity(hi);
  if (!hub) return { hi };
  const ax = st.axis, hubMom = bodyMoments(hub), H = staticOf(hubMom, ax), pin = pinNow(), L = st.bal.load;
  const lb = L.kind === 'body' && loadOK(L) ? st.bodies[L.body] : null, lm = L.kind === 'mass' ? L.mass : lb ? bmass(lb) : null;
  const loadU = pin && lm > 0 ? orbitU(lm, pin) : [0, 0], base = [H.U[0] + loadU[0], H.U[1] + loadU[1]];
  const cws = hi.cw, cwMom = sumMoments(cws.map(i => bodyMoments(st.bodies[i]))), cwS = cws.length ? staticOf(cwMom, ax) : null;
  const M = hubMom.m + (cws.length ? cwMom.m : 0);
  const band = bandNow(hub, pin), target = correctionTarget({ parts: [hubMom], points: [loadU], axis: ax, planes: [{}], constraints: { axialBand: band.w || null } });
  // M10: input uncertainty (g·mm) of hub + load and of the counterweights, from each body's mass-property ±
  // 0.2.0-alpha.6: only the tessellation CG change perpendicular to the axis direction counts; the CAD floor is isotropic
  const uB = b => momentUnc(bmass(b), staticOf(bodyMoments(b), ax).mag, b.unc, ax.d), hubP = momentUncParts(bmass(hub), H.mag, hub.unc, ax.d);
  const uHub = hubP.total, uLoad = lb && pin ? Math.abs(lm) * pin.e * (lb.unc?.dV || 0) : 0, uCw = cws.reduce((a, i) => a + uB(st.bodies[i]), 0);
  const unc = { hub: uHub, hubMesh: hubP.mesh, hubFloor: hubP.floorSets ? hubP.floor : 0, hubFloorVal: hubP.floor, cad: hub.unc?.cad, fineRunning: !!hjob, load: uLoad, base: uHub + uLoad, cw: uCw, total: uHub + uLoad + uCw };
  const check = cws.length ? checkBalance({ base, cw: cwS.U, M, rpm: st.bal.rpm, tol: st.bal.tol, pinAng: pin ? pin.ang : null, unc: unc.total }) : null;
  return { hi, hub, H, pin, lm, lb, loadU, base: vec(base), target, band, cws, cwS, check, M, unc, isoBase: isoReadout(Math.hypot(...base), hubMom.m, st.bal.rpm) };
}
function renderBalance(fr, sp) {
  renderPin();
  const out = $('#statout'), chk = $('#checkout'), S = balanceState(), b = basis(st.axis);
  const pin = S.pin, sp2 = sp || [0, 50], z0 = Math.min(sp2[0], pin?.z ?? 0), z1 = Math.max(sp2[1], pin?.z ?? 0); view.setPin(pin ? pinPoint(pin, st.axis, z0) : null, pin ? pinPoint(pin, st.axis, z1) : null);
  renderGen(S, sp);
  if (!S.hub) { out.innerHTML = '<p class="hint">Set the <b>Rotor</b> role (one or more bodies) for the static readout (and one body to Boundary for the generator).</p>'; chk.innerHTML = ''; return; }
  // rotor-balance roles assigned: the row below is the older single-counterweight result (calculation unchanged)
  const older = ['shaft', 'swing', 'orbit', 'clrc', 'clra', 'clrb'].some(k => Array.isArray(S.hi[k]) ? S.hi[k].length : S.hi[k] >= 0);
  const row = (l, U, a, d = '') => `<tr><td>${l}</td><td><b>${U}</b></td><td>${a}</td><td class="hint">${d}</td></tr>`;
  const ref = `Angles: 0° = +u (world ${b.u.map(v => fmt(v, 4)).join(', ')}), 90° = +v (${b.v.map(v => fmt(v, 4)).join(', ')}), right-handed about the axis direction w (counter-clockwise seen from the +w end). An imbalance angle is the heavy spot; the counterweight goes at +180°.`;
  out.innerHTML = `<table><tr><th></th><th>|U| g·mm</th><th>∠</th><th></th></tr>
    ${row(/^rotor\b/i.test(S.hub.name) ? `<i>${esc(S.hub.name)}</i>` : `Rotor <i>${esc(S.hub.name)}</i>`, fmt(S.H.mag, 5), ang(S.H.ang), `m ${fmt(S.H.m, 5)} g · CG offset <b id="cgoff">${fmt(S.H.offset, 5)}</b> mm`)}
    ${row('Orbiting load', S.lm > 0 && S.pin ? fmt(Math.hypot(...S.loadU), 5) : '—', S.lm > 0 && S.pin ? ang(S.pin.ang) : '—', S.lm > 0 ? `${fmt(S.lm, 5)} g${S.lb ? ' (' + esc(S.lb.name) + ')' : ''} at e ${S.pin ? fmt(S.pin.e, 4) + ' mm' : '? (set the pin)'}` : 'none')}
    ${row('Rotor + load', fmt(S.base.mag, 5), ang(S.base.ang), 'imbalance to cancel')}
    ${row(older ? '<b>Needed counterweight</b> <i>(older single-counterweight result)</i>' : '<b>Needed counterweight</b>', fmt(S.target.planes[0].mag, 5), ang(S.target.planes[0].ang), older ? 'm·r of one piece that would cancel Rotor + load. The rotor-balance result (swinglink crescent and two rotor counterweights) is in <b>Rotor balance</b>.' : 'm·r of the added material')}
    </table><div class="iso">ISO 1940 (rotor + load, rotor mass ${fmt(S.H.m, 5)} g): ${isoTxt(S.isoBase)}</div>
    <div class="ref" id="angref">${ref}</div>${S.pin?.warn ? `<div class="flag">⚠ ${esc(S.pin.warn)}</div>` : ''}`;
  if (!S.check) { chk.innerHTML = S.hi.cw.length ? '' : '<p class="hint">Check mode: set existing counterweight bodies to <b>Counterweight (existing)</b>.</p>'; return; }
  const c = S.check, pct = c.pct == null ? '—' : (100 * c.pct).toFixed(2) + ' %';
  const ou = c.state ? `<span class="ou ${c.state}" id="ouflag">${c.state === 'over' ? 'OVER-balanced' : c.state === 'under' ? 'UNDER-balanced' : 'matched'} ×${fmt(c.ratio, 4)}</span>` : '—';
  const cOut = containFail(S.cws);
  const verdict = c.verdict == null ? (st.bal.tol?.kind === 'G' && st.bal.tol.value > 0 && !(st.bal.rpm > 0) ? '<span class="hint" id="needrpm">enter an RPM to grade against G' + esc(st.bal.tol.value) + '</span>' : '<span class="hint">set a tolerance (g·mm or G grade)</span>')
    : verdictHtml(cOut ? 'fail' : c.verdict, c.resid.mag, c.unc, c.limit, 'verdict', cOut, S.unc) + (st.bal.tol.kind === 'G' ? ` <span class="hint">(G${esc(st.bal.tol.value)} at ${esc(st.bal.rpm)} rpm, M ${fmt(S.M, 5)} g)</span>` : '');
  chk.innerHTML = `<h3 class="hint">Check mode — ${S.cws.length} existing counterweight bod${S.cws.length === 1 ? 'y' : 'ies'}</h3><table>
    ${row('Rotor + load', fmt(c.base.mag, 5), ang(c.base.ang))}
    ${row('Counterweight', fmt(c.cw.mag, 5), ang(c.cw.ang), `m ${fmt(S.cwS.m, 5)} g${c.cwRelPin != null ? ` · ${fmt(c.cwRelPin, 2)}° from the pin` : ''}`)}
    ${row('<b>Residual</b>', `<span id="resid0">${fmt(c.resid.mag, 5)}</span> <span id="residu">± ${fmt(c.unc, 3)}</span>`, ang(c.resid.ang), `corrected <b id="pctcorr">${pct}</b> · ± = input uncertainty (rotor ${hubUncTxt(S.unc)}, load ${fmt(S.unc.load, 3)}, counterweights ${fmt(S.unc.cw, 3)} g·mm)`)}
    </table>
    <div>Balance: ${ou} <span class="hint">(projection of the counterweight on −(rotor+load) ÷ |rotor+load|; &gt;1 over, &lt;1 under)</span></div>
    <div>Angle error ${c.angErr == null ? '—' : `<span class="${c.angFlag ? 'flag' : ''}" id="angerr">${fmt(c.angErr, 3)}°</span>`} · perpendicular ${c.perp == null ? '—' : fmt(100 * c.perp, 3) + ' % of |rotor+load|'}${c.angFlag ? ' <span class="flag">⚠ large angle (perpendicular) error</span>' : ''}</div>
    <div>ISO 1940 residual (rotor + counterweight, ${fmt(S.M, 5)} g): ${isoTxt(c.iso)}</div>
    <div>${verdict}</div><div id="containres">${renderContain()}</div>`;
}
// M10: one verdict rendering for check mode and the generator. v: 'pass' | 'fail' | 'unresolved'.
const hubUncTxt = u => `${fmt(u.hub, 3)}${u.hubFloor ? ` <span id="hubfloor">[mesh ± ${fmt(u.hubMesh, 2)}; set by the CAD-tolerance floor]</span>` : ''}${u.fineRunning ? ' <span class="hint">(fine rotor mesh running)</span>' : ''}`;
// 0.2.0-alpha.6: when the hub's ± is set by the CAD-tolerance floor, say so (a finer mesh cannot lower it)
const floorNote = u => u?.hubFloor ? ` The rotor's ± is set by the CAD-tolerance floor (the file declares a ${fmt(u.cad, 3)} mm modelling uncertainty → ${fmt(u.hubFloor, 3)} g·mm); the rotor mesh's own ± is ${fmt(u.hubMesh, 2)} g·mm, so a finer mesh cannot lower it — only a CAD file with a tighter modelling tolerance can.` : u?.fineRunning ? ' The fine rotor mesh is still running; the ± will drop when it finishes.' : u?.hubFloorVal > 0 && u.hubMesh > 0 ? ` The rotor's mesh ± (${fmt(u.hubMesh, 2)} g·mm) still adds to it on top of the CAD-tolerance floor (${fmt(u.hubFloorVal, 3)} g·mm): a finer rotor mesh (Rotor mesh: Fine) lowers the ± toward the floor.` : '';
function verdictHtml(v, R, U, limit, id, contain = '', u = null) {
  const ru = `residual ${fmt(R, 5)} ± ${fmt(U, 3)} g·mm`;
  // L22 (0.2.0-alpha.7): the advice depends on what blocks the verdict. U ≥ tol: only a smaller U (finer mesh / accurate
  // mass props, or — when the CAD floor sets it — a tighter-tolerance CAD file) or a looser tol helps. U < tol: the
  // uncertainty fits, the leftover |R| is just larger than tol − U, so reduce the leftover (a finer mesh would not help).
  if (v === 'unresolved') {
    const loose = `a looser tolerance (≥ ${fmt(R + U, 4)} g·mm)`, fix = U >= limit
      ? (u?.hubFloor ? `The uncertainty alone is not below the tolerance: use ${loose}.` : `The uncertainty alone is not below the tolerance: lower it (finer mesh, accurate mass props, a CAD file with a tighter modelling tolerance) or use ${loose}.`)
      : `The uncertainty fits inside the tolerance; the leftover ${fmt(R, 5)} g·mm is larger than tol − U = ${fmt(limit - U, 4)} g·mm. Reduce the leftover (regenerate, e.g. with smaller cells) or use ${loose}.`;
    return `<span class="verdict unres" id="${id}">CAN'T RESOLVE</span> Can't resolve: ${ru} exceeds tolerance resolution (tol ${fmt(limit, 4)} g·mm). ${fix}${U >= limit ? floorNote(u) : ''}`;
  }
  const why = contain ? ` — <span class="flag">${esc(contain)}</span>` : v === 'pass' ? ` (|R| + U ≤ ${fmt(limit, 4)})` : ` (|R| − U > ${fmt(limit, 4)})`;
  return `<span class="verdict ${v === 'pass' ? 'pass' : 'fail'}" id="${id}">${v === 'pass' ? 'PASS' : 'FAIL'}</span> ${ru}${why}`;
}
// M11: a current containment result with a body outside blocks PASS (check mode and the generated piece).
function containFail(idxs) {
  const c = st.check; if (!c || c.key !== checkKey()) return genContainFail(idxs);
  const bad = c.results.filter(r => idxs.includes(r.i) && !r.inside); return bad.length ? `containment: ${bad.map(r => r.name).join(', ')} outside the Boundary` : genContainFail(idxs);
}
// the generated piece's own (measured) containment also blocks a check-mode PASS
function genContainFail(idxs) {
  const gi = st.bodies.findIndex(b => b.generated); if (gi < 0 || !idxs.includes(gi) || !st.gen) return '';
  const v = st.gen.verify, c = v ? (v.pending ? null : v.contained) : st.gen.meta?.contained;
  return c === false ? `containment: ${st.bodies[gi].name} outside the Boundary` : '';
}
// containment (worker, Cancel)
let cjob = null;
const checkKey = () => { const hi = roleIndex(st.bodies); return [hi.boundary, ...hi.cw].map(i => i < 0 ? '-' : `${i}:${st.bodies[i].name}:${st.bodies[i].pos.length}`).join(','); };
function renderContain() {
  const c = st.check; if (!c) return '';
  if (c.key !== checkKey()) return '<span class="hint">containment result is stale (roles changed) — run Check containment again</span>';
  return c.results.map(r => `<div>${r.inside ? '<span class="verdict pass">inside</span>' : '<span class="verdict fail">outside</span>'} <b>${esc(r.name)}</b>: ${r.nOut} of ${r.n} vertices outside (${(100 * r.frac).toFixed(2)} %)${r.crossings ? ` · ${r.crossings} edges cross the boundary surface` : ''}${r.crossSkipped ? ' · edge-crossing check skipped (too large)' : ''}${r.hubOverlap?.nIn ? ` · <span class="flag">${r.hubOverlap.nIn} vertices inside the rotor</span>` : ''}</div>`).join('') + `<div class="hint">tolerance ${fmt(c.tol, 3)} mm (touching counts as inside); outside vertices are marked red in the view</div>`;
}
function runContain() {
  const hi = roleIndex(st.bodies), msg = (m, bad) => { $('#containmsg').textContent = m; $('#containmsg').className = 'hint' + (bad ? ' bad' : ''); };
  if (hi.boundary < 0) return msg('set one body as Boundary first', true);
  if (!hi.cw.length) return msg('set one or more bodies as Counterweight (existing) first', true);
  if (cjob) return msg('a check is already running', true);
  const B = st.bodies[hi.boundary], H = rotorEntity(hi), defl = [B, ...hi.cw.map(i => st.bodies[i])].map(b => b.mesh?.deflection || 0);
  const diag = Math.hypot(...[0, 1, 2].map(k => { let lo = 1 / 0, hi2 = -1 / 0; for (let i = k; i < B.pos.length; i += 3) { lo = Math.min(lo, B.pos[i]); hi2 = Math.max(hi2, B.pos[i]); } return hi2 - lo; }));
  const tol = containTol(diag, defl), key = checkKey();
  const w = new Worker(new URL('./check-worker.js', import.meta.url), { type: 'module' }), t0 = performance.now(); let stage = 'Starting', done = false;
  const finish = () => { if (done) return; done = true; clearInterval(tick); w.terminate(); cjob = null; $('#cjob').hidden = true; };
  const tick = setInterval(() => { $('#cjobmsg').textContent = `Containment: ${stage}… ${((performance.now() - t0) / 1000).toFixed(0)} s`; }, 250);
  cjob = { cancel: () => { finish(); msg('containment check cancelled'); } }; $('#cjob').hidden = false; msg('');
  w.onmessage = ({ data: d }) => {
    if (d.type === 'progress') stage = d.stage;
    else if (d.type === 'error') { finish(); msg('containment check failed: ' + d.message, true); }
    else if (d.type === 'done') {
      finish(); st.check = { key, tol, results: d.results, ms: performance.now() - t0 };
      const flat = []; for (const r of d.results) for (const x of r.outPts) flat.push(x);
      view.setOutside(flat); msg(`checked in ${((performance.now() - t0) / 1000).toFixed(1)} s`); update();
    }
  };
  w.onerror = e => { e.preventDefault?.(); finish(); msg('containment worker failed: ' + (e.message || 'out of memory?'), true); };
  const copy = b => ({ pos: Float64Array.from(b.pos), idx: Uint32Array.from(b.idx) });
  w.postMessage({ boundary: copy(B), hub: H ? copy(H) : null, bodies: hi.cw.map(i => ({ i, name: st.bodies[i].name, ...copy(st.bodies[i]) })), tol });
}
// ---------- 0.2.0-alpha.3: axial band + counterweight generator (worker, Cancel) ----------
const bandmsg = (m, bad) => { $('#bandmsg').textContent = m; $('#bandmsg').className = 'hint' + (bad ? ' bad' : ''); };
function bandNow(hub, pin) {
  const B = st.bal.band;
  if (B.mode === 'face') return faceBand(B.face, st.axis, B.thick);
  if (B.mode === 'typed') return typedBand(B.start, B.end);
  return hub ? autoBand(hub.pos, st.axis, axisFrame(), pin ? pin.ang : null) : { error: 'set a Rotor first' };
}
const bbDiag = b => { const lo = [1 / 0, 1 / 0, 1 / 0], hi = [-1 / 0, -1 / 0, -1 / 0]; for (let i = 0; i < b.pos.length; i++) { const k = i % 3; if (b.pos[i] < lo[k]) lo[k] = b.pos[i]; if (b.pos[i] > hi[k]) hi[k] = b.pos[i]; } return Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]); };
const radialMax = b => { const fr = axisFrame(), R = fr.R, o = fr.o; let r = 0; for (let i = 0; i < b.pos.length; i += 3) { const x = b.pos[i] - o[0], y = b.pos[i + 1] - o[1], z = b.pos[i + 2] - o[2]; r = Math.max(r, Math.hypot(R[0] * x + R[1] * y + R[2] * z, R[3] * x + R[4] * y + R[5] * z)); } return r; };
const genBody = () => st.bodies.find(b => b.generated) || null;
const r6 = v => +(+v).toPrecision(9);
// Everything the generated piece depends on; a different key marks the piece stale (regenerate).
function genKey(S = balanceState()) {
  const hi = S.hi, H = st.bodies[hi.hub], Bd = st.bodies[hi.boundary], am = addedMaterial(st.bal.added, H);
  if (!H || !Bd) return '';
  return JSON.stringify([hi.hubs.map(i => st.bodies[i].name), H.name, H.pos.length, H.rho, Bd.name, Bd.pos.length, st.axis.p.map(r6), st.axis.d.map(r6), S.band?.w?.map(r6), S.target?.planes[0].U.map(r6), am?.rho, st.bal.gen.cell, genTol(S).tol]);
}
function genTol(S) { return st.bal.gen.tol > 0 ? { tol: st.bal.gen.tol, how: 'typed' } : genDefaultTol(st.bal.tol, st.bal.rpm, S.H?.m, S.target?.planes[0].mag || 0); }
function renderGen(S, sp) {
  const hi = S.hi, Bd = st.bodies[hi.boundary], B = st.bal.band;
  $('#bandmode').value = B.mode; $('#bandface').hidden = B.mode !== 'face'; $('#bandtyped').hidden = B.mode !== 'typed';
  if (document.activeElement?.id !== 'bandt') $('#bandt').value = B.thick ?? ''; if (document.activeElement?.id !== 'band0') $('#band0').value = B.start ?? ''; if (document.activeElement?.id !== 'band1') $('#band1').value = B.end ?? '';
  if (document.activeElement?.id !== 'gencell') $('#gencell').value = st.bal.gen.cell ?? ''; if (document.activeElement?.id !== 'gentol') $('#gentol').value = st.bal.gen.tol ?? '';
  const band = S.band || bandNow(null, null);
  if (band.error) { bandmsg(band.error, B.mode !== 'auto' || !!S.hub); view.setBand(null); }
  else {
    bandmsg(`band w ${fmt(band.w[0], 5)} … ${fmt(band.w[1], 5)} mm (${fmt(band.w[1] - band.w[0], 5)} mm thick) · ${band.how}${band.warn ? ' — ⚠ ' + band.warn : ''}`, !!band.warn);
    const ref = Bd || S.hub; view.setBand(ref ? axisFrame() : null, band.w[0], band.w[1], ref ? radialMax(ref) * 1.03 : 0);
  }
  const T = S.target?.planes[0];
  $('#gendef').textContent = S.hub && Bd ? `default cell ${fmt(defaultCell(bbDiag(Bd)), 3)} mm · leftover tolerance ${fmt(genTol(S).tol, 4)} g·mm (${genTol(S).how})${T ? ` · needed ${fmt(T.mag, 5)} g·mm at ${ang(T.ang)}` : ''}${S.unc && genTol(S).tol < S.unc.base ? ` · ⚠ the tolerance is below the input uncertainty ± ${fmt(S.unc.base, 3)} g·mm (rotor + load): the verdict will be "can't resolve" — loosen it or use a finer mesh` : ''}` : 'set a Rotor and one Boundary to generate';
  const g = genBody(); $('#genremove').hidden = !g; $('#genexp').hidden = !g; $('#exphubl').hidden = $('#expfmt').value !== 'step';
  const el = $('#genout'); if (!g && !st.gen?.needsRegenerate) { el.innerHTML = ''; return; }
  if (!g) { el.innerHTML = `<p class="flag">⚠ ${esc(st.gen.note || 'regenerate the counterweight')}</p>`; return; }
  const r = st.gen?.meta || {}, v = st.gen?.verify || null, mom = bodyMoments(g), Sg = staticOf(mom, st.axis), pin = S.pin, d = derive(g.vol);
  // M10 / L13: leftover ± input uncertainty and the tolerance from the CURRENT inputs (never the stored summary)
  const left = S.target ? vec([S.base.U[0] + Sg.U[0], S.base.U[1] + Sg.U[1]]) : null, tol = genTol(S).tol, U = S.unc ? S.unc.base + momentUnc(mom.m, Sg.mag, g.unc) : 0;
  const rel = pin ? ((Sg.ang - pin.ang) % 360 + 360) % 360 : null, stale = st.gen?.key && st.gen.key !== genKey(S);
  // M11 / L14: containment and hub contact are part of the verdict; on a restored piece they are re-measured (verify)
  const ctn = v ? (v.pending ? null : v.contained) : r.contained ?? null, nOut = v && !v.pending ? v.nOut : r.outsideBoundary, nCross = v && !v.pending ? v.crossings : r.crossBoundary;
  const maxOut = v && !v.pending ? v.maxOut : r.maxOut, cTol = v && !v.pending ? v.tol : r.checkTol, hubN = v && !v.pending ? v.hubVertices : r.hubVertices, hubMin = v && !v.pending ? v.hubMin : r.hubGap;
  const touch = hubN > 0, why = ctn === false ? `outside the Boundary (${nOut} vertices outside, ${nCross ?? '?'} edges cross; max protrusion ${fmt(maxOut || 0, 3)} mm)` : !touch && ctn != null ? 'does not touch the rotor' : '';
  const vd = left ? verdictU(left.mag, U, tol) : null, verdictTxt = !left ? '' : ctn == null ? '<span class="hint" id="genverdict" data-v="pending">verifying containment…</span>' : verdictHtml(why ? 'fail' : vd, left.mag, U, tol, 'genverdict', why, S.unc);
  const cline = ctn == null ? '<span class="hint">containment: verifying…</span>' : ctn ? `<span class="verdict pass" id="gencontain">inside</span> the Boundary (Check-containment test, tol ${fmt(cTol, 3)} mm: ${esc(nOut)} vertices outside, ${esc(nCross ?? 0)} edges cross; measured max protrusion ${fmt(maxOut || 0, 3)} mm)`
    : `<span class="verdict fail" id="gencontain">outside</span> <span class="flag">the Boundary: ${esc(nOut)} vertices outside, ${esc(nCross ?? '?')} edges cross, measured max protrusion ${fmt(maxOut || 0, 3)} mm (tol ${fmt(cTol, 3)} mm) — marked red in the view</span>`;
  // L16: "touches" only for a gap at the numerical level (≤ 0.001 cell); otherwise the L14 rule says "seated within the
  // contact tolerance" and the measured gap is shown
  const cT = (v && !v.pending ? v.contactTol : r.contactTol) || 0, cellNow = r.cell || st.bal.gen.cell || 1;
  const hline = hubN == null ? '' : touch ? (hubMin <= 1e-3 * cellNow ? `<span id="genhub">touches the rotor</span> (${esc(hubN)} vertices within ${fmt(cT, 3)} mm of the rotor mesh; closest ${fmt(hubMin || 0, 3)} mm)` : `<span id="genhub">seated on the rotor within the contact tolerance</span>: measured gap ${fmt(hubMin || 0, 3)} mm ≤ ${fmt(cT, 3)} mm (rotor mesh deflection + margin, at most 0.1 cell; ${esc(hubN)} vertices within it) — not touching the rotor mesh exactly`) : `<span class="flag">does not touch the rotor: closest ${hubMin == null ? '> 2 cells' : fmt(hubMin, 3) + ' mm'}</span>`;
  el.innerHTML = `${stale ? '<p class="flag" id="genstale">⚠ inputs changed since generation (rotor, boundary, axis, band, load, material, cell or tolerance) — regenerate</p>' : ''}
    <table><tr><td>Piece <i>${esc(g.name)}</i></td><td>mass <b id="genmass">${fmt(mom.m, 5)}</b> g</td><td>volume ${fmt(d.m, 6)} mm³</td></tr>
    <tr><td>CG (world)</td><td colspan="2">${d.c.map(v => fmt(v, 5)).join(', ')} mm · offset ${fmt(Sg.offset, 5)} mm</td></tr>
    <tr><td>m·r</td><td>${fmt(Sg.mag, 5)} g·mm at ${ang(Sg.ang)}</td><td>${rel != null ? `<b id="genrel">${fmt(rel, 2)}°</b> from the pin` : 'no pin'}</td></tr>
    <tr><td>Leftover (rotor + load + piece)</td><td><span id="genleft">${left ? fmt(left.mag, 5) : '—'}</span> <span id="genleftu">± ${fmt(U, 3)}</span> g·mm${left ? ' at ' + ang(left.ang) : ''}</td><td>tol ${fmt(tol, 4)} g·mm</td></tr></table>
    <div>${verdictTxt}</div> ${r.goal === 'minimal' && !stale ? `<div class="hint" id="gengoal">The input uncertainty ± ${fmt(r.unc, 3)} g·mm is not below the tolerance ${fmt(r.tol, 4)} g·mm, so no piece can PASS; the generator minimised the leftover |R| instead (it stops at |R| + U ≤ tol when that is reachable).</div>` : ''}
    <div>${cline}</div>
    <div class="hint">± = input uncertainty: rotor ${S.unc ? hubUncTxt(S.unc) : fmt(0, 3)} + load ${fmt(S.unc?.load || 0, 3)} g·mm from the bodies' mass-property ± (the piece's own mesh is exact).</div>
    <div class="hint">${r.cells ? `${esc(r.cells)} cells of ${fmt(r.cell, 3)} × ${fmt(r.cell, 3)} × ${fmt(r.cellW, 3)} mm · ${esc(r.iterations)} mesh iteration${r.iterations === 1 ? '' : 's'} · ${esc(r.tris)} triangles · ${esc(r.components)} piece${r.components === 1 ? '' : 's'}${r.open ? `, ${esc(r.open)} open edges` : ', closed'} · ` : 'restored from the session (containment and rotor contact re-measured) · '}${hline}${r.cells ? ` · inside rotor ${esc(r.insideHub)}, outside band ${esc(r.outsideBand)} · ${esc(r.inset || 0)} vertices inset by ${fmt(r.margin || 0, 3)} mm, ${esc(r.split || 0)} edges split · ${fmt(r.ms / 1000, 3)} s` : ''}${r.notes?.length ? ' · ' + esc(r.notes.join('; ')) : ''}</div>
    <div class="hint">The piece is a Counterweight in check mode above and a row in the body table. Export it below (STL or faceted STEP, mm, model coordinates).</div>`;
}
let gjob = null;
const dropQueuedGen = () => { if (gjob?.queued) { gjob = null; $('#gjob').hidden = true; $('#gen').disabled = false; } };
// L14 contact, M11 margin and the Check-containment tolerance (same as runContain). Hub contact is judged within the
// hub mesh deflection plus 1.5 × the margin (where the hub meets the Boundary the contact vertices are inset by the
// margin), capped at a tenth of the cell — not the old fixed 0.5 mm.
const genTols = (H, Bd, cell) => { const margin = Math.max(Bd.mesh?.deflection || 0, 1e-3 * cell); return {
  contactTol: Math.max(1e-6 * bbDiag(Bd), 1e-3 * cell, Math.min((H.mesh?.deflection || 0) + 1.5 * margin, 0.1 * cell)),
  margin, checkTol: containTol(bbDiag(Bd), [Bd.mesh?.deflection || 0]) }; };
const xfer = b => ({ pos: b.pos.slice(), idx: b.idx.slice() }); // copies whose buffers are transferred (no structured clone)
function runGen() {
  const S = balanceState(), msg = (m, bad) => { $('#genmsg').textContent = m; $('#genmsg').className = 'hint' + (bad ? ' bad' : ''); };
  if (!S.hub) return msg('set the Rotor first', true);
  // L24 (0.2.0-alpha.7): a Generate queued behind the fine hub re-mesh shows the generator card, and its Cancel drops the
  // queued run (the re-mesh carries on). Cancelling the re-mesh or choosing Fast starts the queued run on the import mesh.
  if (hjob) {
    if (gjob && !gjob.queued) return msg('the generator is already running', true);
    hjob.thenGen = true; if (gjob) return;
    gjob = { queued: true, cancel: () => { if (hjob) hjob.thenGen = false; dropQueuedGen(); msg('generation cancelled (it was waiting for the fine rotor mesh, which carries on)'); } };
    $('#gjob').hidden = false; $('#gen').disabled = true; $('#gprog').value = 0; $('#gjobmsg').textContent = 'Generator: waiting for the fine rotor mesh…';
    return msg('waiting for the fine rotor mesh — the generator starts when it finishes (Cancel here drops this run; Cancel on the re-mesh or Rotor mesh: Fast starts it now on the import mesh)');
  }
  if (S.hi.boundary < 0) return msg('set one body as Boundary first', true);
  if (S.band.error) return msg('axial band: ' + S.band.error, true);
  const am = addedMaterial(st.bal.added, S.hub); if (!am) return msg('choose the added material (or type its density)', true);
  const T = S.target.planes[0]; if (!(T.mag > 0)) return msg('nothing to balance: rotor + load imbalance is zero', true);
  if (gjob) return msg('the generator is already running', true);
  const H = S.hub, Bd = st.bodies[S.hi.boundary], tol = genTol(S).tol, key = genKey(S), cell = st.bal.gen.cell || defaultCell(bbDiag(Bd));
  const w = new Worker(new URL('./gen-worker.js', import.meta.url), { type: 'module' }), t0 = performance.now(); let stage = 'Starting', frac = 0, done = false;
  const finish = () => { if (done) return; done = true; clearInterval(tick); w.terminate(); gjob = null; $('#gjob').hidden = true; $('#gen').disabled = false; };
  const tick = setInterval(() => { $('#gjobmsg').textContent = `Generator: ${stage}… ${((performance.now() - t0) / 1000).toFixed(0)} s`; $('#gprog').value = frac; }, 200);
  gjob = { cancel: () => { finish(); msg('generation cancelled'); } }; $('#gjob').hidden = false; $('#gen').disabled = true; msg('');
  w.onmessage = ({ data: d }) => {
    if (d.type === 'progress') { stage = d.stage; frac = d.frac; }
    else if (d.type === 'error') { finish(); msg('generator: ' + d.message, true); }
    else if (d.type === 'done') {
      finish(); const r = d.result, { pos, idx, vol, outPts, ...meta } = r; meta.tris = idx.length / 3; delete meta.frame;
      const g = st.bodies.findIndex(x => x.generated); if (g >= 0) { st.bodies.splice(g, 1); st.sels = st.sels.filter(j => j !== g); }
      const b = { name: uniqueGenName(), stepName: '(generated)', product: '', pos, idx, pos32: d.view.pos32, nrm: d.view.nrm, vol, rho: am.rho, sign: 1, on: true, src: 'generated', mat: materialId(am.rho), role: 'cw', generated: true, faces: [] };
      st.bodies.push(b); st.gen = { key, meta, needsRegenerate: false }; st.check = null;
      view.setOutside(meta.contained ? null : Array.from(outPts)); if (g >= 0) view.removeBody(g); view.setBody(st.bodies.length - 1, b); view.setRoles(viewRoles()); view.select(st.sels);
      // L15: the DOM refresh is yielded to the next frame so the worker's result attaches without a long task
      requestAnimationFrame(() => { renderBodies(); renderBalanceInputs(); update(); });
      msg(`generated in ${((performance.now() - t0) / 1000).toFixed(1)} s${r.capped ? ' — ⚠ the allowed region is too small for a full correction' : ''}${meta.contained ? '' : ' — ⚠ the piece is not inside the Boundary'}`, r.capped || !meta.contained);
    }
  };
  w.onerror = e => { e.preventDefault?.(); finish(); msg('generator worker failed: ' + (e.message || 'out of memory?'), true); };
  const bd = xfer(Bd), hb = xfer(H);
  w.postMessage({ boundary: bd, hub: hb, axis: { p: st.axis.p, d: st.axis.d }, band: S.band.w, target: T.U, rho: am.rho, cell, tol, unc: S.unc?.base || 0, ...genTols(H, Bd, cell) }, [bd.pos.buffer, bd.idx.buffer, hb.pos.buffer, hb.idx.buffer]);
}
// L13: a restored piece's containment and hub contact are re-measured in the worker (same functions), never trusted
function verifyGen() {
  const S = balanceState(), g = genBody(), Bd = st.bodies[S.hi?.boundary];
  if (!g || !S.hub || !Bd) { if (st.gen) st.gen.verify = { pending: false, contained: null }; return; }
  const cell = st.gen?.meta?.cell > 0 ? st.gen.meta.cell : defaultCell(bbDiag(Bd)), t = genTols(S.hub, Bd, cell), w = new Worker(new URL('./gen-worker.js', import.meta.url), { type: 'module' });
  st.gen.verify = { pending: true }; const me = st.gen;
  w.onmessage = ({ data: d }) => {
    if (d.type === 'progress') return; w.terminate(); if (st.gen !== me) return;
    if (d.type === 'verified') { me.verify = { pending: false, ...d.verify }; view.setOutside(d.verify.contained ? null : Array.from(d.verify.outPts)); }
    else me.verify = { pending: false, contained: null, error: d.message };
    update();
  };
  w.onerror = e => { e.preventDefault?.(); w.terminate(); if (st.gen === me) { me.verify = { pending: false, contained: null, error: 'worker failed' }; update(); } };
  const bd = xfer(Bd), hb = xfer(S.hub), pc = xfer(g);
  w.postMessage({ verify: { boundary: bd, hub: hb, pos: pc.pos, idx: pc.idx, tol: t.checkTol, contactTol: t.contactTol } }, [bd.pos.buffer, bd.idx.buffer, hb.pos.buffer, hb.idx.buffer, pc.pos.buffer, pc.idx.buffer]);
}
// ---------- export of the generated piece (0.2.0-alpha.5): worker, Cancel, blob-URL download ----------
let xjob = null;
function exportGen() {
  const g = genBody(), msg = (m, bad) => { $('#expmsg').textContent = m; $('#expmsg').className = 'hint' + (bad ? ' bad' : ''); };
  if (!g) return msg('generate a counterweight first', true); if (xjob) return msg('an export is already running', true);
  const kind = $('#expfmt').value, hub = kind === 'step' && $('#exphub').checked ? balanceState().hub : null, nm = safeName(g.name, 'counterweight');
  const bodies = [{ name: nm, pos: Float64Array.from(g.pos), idx: Uint32Array.from(g.idx), rho: g.rho }];
  if (hub) bodies.unshift({ name: safeName(hub.name, 'hub'), pos: Float64Array.from(hub.pos), idx: Uint32Array.from(hub.idx), rho: hub.rho });
  const file = kind === 'step' ? `${hub ? safeName(hub.name, 'hub') + '+' : ''}${nm}.stp` : `${nm}${kind === 'stla' ? '_ascii' : ''}.stl`;
  const w = new Worker(new URL('./export-worker.js', import.meta.url), { type: 'module' }), t0 = performance.now(); let frac = 0, done = false;
  const finish = () => { if (done) return; done = true; clearInterval(tick); w.terminate(); xjob = null; $('#xjob').hidden = true; $('#genexport').disabled = false; };
  const tick = setInterval(() => { $('#xjobmsg').textContent = `Exporting ${file}… ${((performance.now() - t0) / 1000).toFixed(0)} s`; $('#xprog').value = frac; }, 200);
  xjob = { cancel: () => { finish(); msg('export cancelled'); } }; $('#xjob').hidden = false; $('#genexport').disabled = true; msg('');
  w.onmessage = ({ data: d }) => {
    if (d.type === 'progress') frac = d.frac;
    else if (d.type === 'error') { finish(); msg('export: ' + d.message, true); }
    else if (d.type === 'done') {
      finish(); const size = typeof d.data === 'string' ? d.data.length : d.data.byteLength;
      save(file, d.data, kind === 'step' ? 'application/step' : 'model/stl'); st.lastExport = { file, size, kind };
      const ref = (d.report || []).filter(r => !r.solid);
      msg(`exported ${file} (${(size / 1024).toFixed(0)} kB${hub ? ', rotor + piece as separate bodies' : ''}${(d.report || []).filter(r => r.solid).length ? ', ' + d.report.filter(r => r.solid).map(r => r.name).join(' + ') + ' as closed solids' : ''}${d.skipped ? `, ${d.skipped} zero-area facets left out` : ''})${ref.map(r => ` — the rotor mesh could not be closed (${r.reason}), so it is written as a reference surface (${r.name}, an open shell), not a solid`).join('')}`, ref.length > 0);
    }
  };
  w.onerror = e => { e.preventDefault?.(); finish(); msg('export worker failed: ' + (e.message || 'out of memory?'), true); };
  w.postMessage({ kind, bodies, name: hub ? 'hub_and_counterweight' : nm, solidOnly: [nm] });
}
const uniqueGenName = () => { let n = 'Generated CW', k = 2; while (st.bodies.some(b => b.name === n)) n = `Generated CW ${k++}`; return n; };
function dropGenerated() { const i = st.bodies.findIndex(b => b.generated); if (i < 0) return false; st.bodies.splice(i, 1); st.sels = st.sels.filter(j => j !== i).map(j => j > i ? j - 1 : j); st.sel = st.sels.at(-1) ?? -1; st.gen = null; return true; }
function removeGenerated() { const i = st.bodies.findIndex(b => b.generated); if (i < 0) return; dropGenerated(); st.check = null; view.setOutside(null); view.removeBody(i); view.setRoles(viewRoles()); view.select(st.sels); renderBodies(); renderBalanceInputs(); update(); $('#genmsg').textContent = 'generated piece removed'; }
function genSession() { const g = genBody(); if (!g) return st.gen?.needsRegenerate ? { needsRegenerate: true, meta: st.gen.meta, note: st.gen.note } : null; return packGenerated(g, { ...(st.gen?.meta || {}), key: st.gen?.key || null }); }
// L12 / L13: staged (no state change); the piece's verdict, tolerance, containment and hub contact are recomputed
function stageGenerated(j) {
  const g = unpackGenerated(j), cards = []; if (!g) return { gen: null, body: null, cards };
  if (g.bad) cards.push(['warn', `Session: ${g.bad} invalid generated-piece field${g.bad > 1 ? 's' : ''} ignored.`]);
  if (g.needsRegenerate) { cards.push(['warn', `Session: ${esc(g.note)}.`]); return { gen: { needsRegenerate: true, meta: g.meta, note: g.note }, body: null, cards }; }
  const meta = { ...g.meta }; for (const k of ['tol', 'goal', 'unc', 'stopTol', 'contained', 'outsideBoundary', 'crossBoundary', 'insideHub', 'hubVertices', 'hubGap', 'contactTol', 'maxOut', 'dipBoundary', 'checkTol']) delete meta[k];
  const body = { name: g.name, stepName: '(generated)', product: '', pos: g.pos, idx: g.idx, vol: meshMoments(g.pos, g.idx), rho: g.rho, sign: 1, on: g.on, src: 'generated', mat: g.mat ?? materialId(g.rho), role: 'cw', generated: true, faces: [] };
  return { gen: { key: g.meta?.key || null, meta, needsRegenerate: false, verify: { pending: true } }, body, cards };
}
// ---------- per-body table for comparison with NX Measure Bodies ----------
// Volume to 0.001 mm³ (and ≥ 7 significant figures), mass g, density g/cc, CG from the model origin to 0.0001 mm.
const NXH = ['Body', 'STEP name', 'Role', 'Volume mm3', 'Mass g', 'Density g/cc', 'CG X mm', 'CG Y mm', 'CG Z mm', 'Volume ± mm3', 'CG ± mm', 'Mesh'];
const sig = (v, dec, p = 7) => { const a = v.toFixed(dec), b = v.toPrecision(p); return (b.replace(/^-/, '').replace('.', '').replace(/^0+/, '').length > a.replace(/^-/, '').replace('.', '').replace(/^0+/, '').length && !/e/.test(b)) ? b : a; };
const f4 = v => { const t = v.toFixed(4); return /^-0\.0+$/.test(t) ? t.slice(1) : t; }; // L10: no '-0.0000'
function nxRows() {
  return st.bodies.map(b => {
    const d = derive(b.vol), m = bmass(b), u = b.unc, low = u?.low ? '≥' : '';
    return [b.name, b.stepName ?? '', ROLES.find(r => r.id === roleOf(b)).label, sig(d.m, 3), sig(m, 4), (b.rho / 1000).toFixed(5), ...d.c.map(f4),
      u ? low + (u.dV * d.m).toPrecision(2) : '', u ? low + u.dc.toPrecision(2) : '', b.mesh ? `${b.mesh.tris} tris, defl ${b.mesh.deflection.toPrecision(2)} mm${b.mesh.coarsened ? ', coarsened' : ''}` : ''];
  });
}
function renderNX() {
  const t = $('#nxtable'); if (!t) return;
  t.innerHTML = `<tr>${NXH.map(h => `<th>${h}</th>`).join('')}</tr>` + nxRows().map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('');
}
export const nxTSV = () => [NXH, ...nxRows()].map(r => r.map(c => String(c).replace(/[\t\n\r]/g, ' ')).join('\t')).join('\n') + '\n';
async function copyNX() {
  const text = nxTSV(), msg = m => $('#copymsg').textContent = m;
  try { await navigator.clipboard.writeText(text); msg(`copied ${st.bodies.length} rows`); }
  catch { const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); msg(ok ? `copied ${st.bodies.length} rows` : 'copy blocked by the browser — select the table and copy'); }
}

// ---------- export / session ----------
function save(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); }
const resRows = (r, an) => [[`residual`, `U${an.n[0]} g.mm`, r.U[0]], ['residual', `U${an.n[1]} g.mm`, r.U[1]], ['residual', `C${an.n[0]} g.mm2`, r.C[0]], ['residual', `C${an.n[1]} g.mm2`, r.C[1]],
  ['axis', 'point (world mm)', st.axis.p.join(' ')], ['axis', 'direction (world)', st.axis.d.join(' ')], ['axis', 'source', st.axis.src], ...['u', 'v', 'w'].map(k => ['basis', `${k} (world)`, an[k].join(' ')])];
const axisJson = an => ({ point: st.axis.p, direction: st.axis.d, source: st.axis.src, basis: { u: an.u, v: an.v, w: an.w }, note: 'spin axis through point along direction (= w); u, v ⊥ w, right-handed; axial positions are measured along w from point' });
const resJson = (r, an) => ({ components: an.n, basis: { u: an.u, v: an.v, w: an.w }, U: r.U, C: r.C, mass: r.m,
  note: an.n[0] === 'u' ? 'U and C are components along u, v (world vectors in basis); w is the spin axis' : 'U and C are world x, y components (spin axis +Z)' });
function exportAs(kind) {
  const { fr, r1 } = update();
  if (kind === 'step') return st.tools.some(t => valid(t) && t.sign > 0) || st.tools.some(valid) ? save('counterweights.stp', toStep(st.tools), 'application/step') : status('No valid tools to export');
  const assemblyCGJson = exportAssemblyCG(st.cg, st.bodies, st.sels);
  // 0.2.0-alpha.10: c stays from the WCS origin; with a CG reference point the relative coordinates are added
  if (assemblyCGJson && st.cgRef) assemblyCGJson.relative = { reference: st.cgRef.p, label: st.cgRef.label, c: relativeTo(assemblyCGJson.c, st.cgRef), note: 'c minus the reference point, along model X, Y, Z (mm)' };
  const rel = assemblyCGJson?.relative, cgRows = assemblyCGJson ? [['assembly CG', 'X mm', assemblyCGJson.c[0]], ['assembly CG', 'Y mm', assemblyCGJson.c[1]], ['assembly CG', 'Z mm', assemblyCGJson.c[2]], ['assembly CG', 'mass g', assemblyCGJson.mass], ['assembly CG', 'bodies', (st.cg.names || []).join(';')], ['assembly CG', 'stale', !!assemblyCGJson.stale],
    ...(rel ? [['assembly CG', 'reference point (WCS mm)', rel.reference.join(' ')], ['assembly CG', 'X rel mm', rel.c[0]], ['assembly CG', 'Y rel mm', rel.c[1]], ['assembly CG', 'Z rel mm', rel.c[2]]] : [])] : [];
  if (kind === 'csv') return save('counterweights.csv', 'tool,kind,role,sign,removal,param,value\n' + st.tools.flatMap(t => [...PARAMS[t.kind], ...COMMON_PARAMS].map(k => [t.name, t.kind, t.role, t.sign, t.sign < 0, k, t[k]].join(','))).join('\n') +
    `\n\n${resRows(r1, axisNames(fr)).map(r => r.join(',')).join('\n')}${cgRows.length ? '\n' + cgRows.map(r => r.join(',')).join('\n') : ''}\n`, 'text/csv');
  save('balance-session.json', JSON.stringify({ app: 'rotating-assembly-balancer', version: VERSION, bodyVisibility: 'display', units: { length: 'mm', mass: 'g', density: 'kg/m3' },
    axis: axisJson(axisNames(fr)), bodies: st.bodies.filter(b => !b.generated).map((b, i) => ({ ...bodyRef(b, i), on: b.on, rho: b.rho, src: b.src, removal: b.sign < 0, mass: bmass(b), role: roleOf(b), mat: b.mat ?? materialId(b.rho), group: b.group || '', ...(b.known ? { known: b.known } : {}) })),
    list: listSession(), cgRef: st.cgRef,
    balance: exportBalance(st.bal, st.bodies), generated: genSession(), rotor: exportRotor(st.rot),
    tools: st.tools.map(t => ({ ...t, removal: t.sign < 0 })), residual: resJson(r1, axisNames(fr)), assemblyCG: assemblyCGJson, optimisation: st.last }, null, 1), 'application/json');
}
// 0.2.0-alpha.10: the manual list order (indices into bodies[]), group known masses and the removed parts (so a reload of
// the STEP plus this file removes them again)
function listSession() {
  const real = st.bodies.filter(b => !b.generated), order = manualOrder(st.bodies, st.man).map(i => real.indexOf(st.bodies[i])).filter(i => i >= 0);
  return { order, groups: st.groupKnown, removed: [...st.removed.filter(b => !st.bodies.includes(b)).map(b => bodyRef(b, -1)), ...st.removedRefs] };
}
function loadSession(j) {
  if (!j || typeof j !== 'object' || !Array.isArray(j.tools)) return status('JSON has no tools[]');
  // L12: build the complete new state first (on copies of the bodies), then commit it; any error leaves the
  // current state untouched (and a failing commit is rolled back).
  let S;
  try { S = stageSession(j); } catch (e) { card('err', `<b>Session not loaded</b>: ${esc(e.message)} — nothing was changed.`); return status('Session load failed (nothing changed)'); }
  const prev = { tools: st.tools, bodies: st.bodies, bal: st.bal, gen: st.gen, check: st.check, axis: st.axis, sels: st.sels, sel: st.sel, cg: st.cg, rot: st.rot, man: st.man, cgRef: st.cgRef, groupKnown: st.groupKnown, removed: st.removed, removedRefs: st.removedRefs };
  try { commitSession(S); }
  catch (e) {
    Object.assign(st, prev); view.setOutside(null); renderBalanceInputs(); renderBodies(); renderTools(); renderAxis(); update();
    card('err', `<b>Session not loaded</b>: ${esc(e.message)} — the previous state was restored.`); status('Session load failed (previous state restored)');
  }
}
function stageSession(j) {
  // H4: tools are rebuilt from schema-checked fields only (src/session-schema.js)
  let badTools = 0; const tools = j.tools.slice(0, 200).flatMap(t => { const { o, bad } = cleanTool(t); badTools += bad; return o ? [makeTool(o.kind, o)] : []; });
  let bodies = st.bodies.filter(b => !b.generated).map(b => ({ ...b }));
  // 0.2.0-alpha.10: parts removed in the saved session are removed again (matched like any saved body); unmatched ones are kept for the next save
  const { list, bad: badList } = cleanList(j.list), { ref: cgRef, bad: badRef } = cleanCgRef(j.cgRef);
  let removed = [], removedRefs = [];
  if (list.removed.length) { const m = matchBodies(list.removed, bodies); removed = m.map.filter(i => i >= 0).map(i => bodies[i]); removedRefs = list.removed.filter((_, k) => m.map[k] < 0); bodies = bodies.filter(b => !removed.includes(b)); }
  const out = restoreSession(j, bodies), rb = restoreBalance(j.balance, bodies);
  const man = list.order.map(si => bodies[out.densMatch.map[si]]).filter(Boolean), groupKnown = list.groups;
  for (const b of bodies) b.mat ??= materialId(b.rho);
  const gen = stageGenerated(j.generated), rot = restoreRotor(j.rotor);
  const ax = j.axis && typeof j.axis === 'object' ? j.axis : {}, a = makeAxis(ax.point || ax.origin || [0, 0, 0], ax.direction || (Array.isArray(ax.R) ? ax.R.slice(6, 9) : null) || [0, 0, 1]); // 0.1.x sessions: origin + R
  const src = typeof (ax.source ?? ax.choice) === 'string' ? (ax.source ?? ax.choice) : '';
  return { tools, badTools, bodies, out, rb, gen, rot, a, src, hasCG: !!out.cg, densStale: out.densMatch.stale && (Array.isArray(j.bodies) ? j.bodies.length : 0), man, groupKnown, removed, removedRefs, cgRef, badList: badList + badRef };
}
function commitSession(S) {
  st.tools = S.tools; st.bodies = S.bodies; if (S.gen.body) st.bodies.push(S.gen.body); st.gen = S.gen.gen;
  st.bal = S.rb.bal; st.check = null; view.setOutside(null); st.rot = S.rot.rot; rotor?.reset();
  st.man = S.man; st.groupKnown = S.groupKnown; st.removed = S.removed; st.removedRefs = S.removedRefs; st.cgRef = S.cgRef; hist.clear(); renderHist();
  const kn = applyKnown(); if (kn.length) card('warn', `Session: known mass — ${esc(kn.join('; '))}.`);
  if (S.badList) card('warn', `Session: ${S.badList} invalid list / CG-reference field${S.badList > 1 ? 's' : ''} ignored.`);
  if (S.removed.length) card('info quiet', `Session: ${S.removed.length} part${S.removed.length > 1 ? 's' : ''} removed in the saved session ${S.removed.length > 1 ? 'were' : 'was'} removed again (${esc(S.removed.map(b => b.name).join(', '))}).`);
  for (let i = 0; i < st.bodies.length; i++) { if (!st.bodies[i].group) delete st.bodies[i].group; view.showBody(i, st.bodies[i].on !== false); }
  if (S.rot.bad) card('warn', `Session: ${S.rot.bad} invalid rotor-balance field${S.rot.bad > 1 ? 's' : ''} ignored.`);
  if (S.badTools) card('warn', `Session: ${S.badTools} invalid tool field${S.badTools > 1 ? 's' : ''} ignored.`);
  const notes = [...(S.out.roleNotes || []), ...S.rb.notes]; if (notes.length) card('warn', `Session: ${esc(notes.join('; '))}.`);
  for (const [k, h] of S.gen.cards) card(k, h);
  renderBalanceInputs();
  if (S.densStale) card('warn', `Session: some body densities were not applied (${esc(S.out.densMatch.notice) || 'could not match them uniquely'}).`);
  renderBodies(); renderTools(); renderAxis();
  const src = S.src; if (!S.a.error) setAxis(S.a, PRESET[src] || (src[0] === 'P' && st.bodies[+src.slice(1)]) ? src : 'C'); else update();
  if (S.hasCG) {
    st.sels = S.out.sels; st.sel = st.sels.at(-1) ?? -1; view.select(st.sels);
    document.querySelectorAll('#bodies tr[data-row]').forEach(r => r.classList.toggle('sel', st.sels.includes(+r.dataset.row)));
    st.cg = S.out.cg;
    if (S.out.cg.dropped) card('warn', `Session: the saved assembly CG was not restored (${esc(S.out.cg.notice) || 'bodies changed or did not match uniquely'}). Click Calculate CG for the current selection.`);
    else if (S.out.cg.stale) card('warn', `Session: the saved assembly CG is stale${S.out.cg.notice ? ' (' + esc(S.out.cg.notice) + ')' : ''}. Click Calculate CG to refresh.`);
    renderCG();
  }
  status('Session loaded');
  if (st.gen && !st.gen.needsRegenerate && genBody()) verifyGen();
}

const drop = $('#drop');
['dragover', 'dragenter'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); if (!rowDrag) drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
// 0.2.0-alpha.10: a parts-list row drag is not a file drop
document.addEventListener('drop', e => { if (rowDrag || !e.dataTransfer?.files?.length) { rowDrag = null; clearDropMarks(); return; } loadFiles([...e.dataTransfer.files]).catch(err => status('Error: ' + err.message)); });
$('#file').addEventListener('change', e => { const files = [...e.target.files]; e.target.value = ''; loadFiles(files).catch(err => status('Error: ' + err.message)); }); // cleared so the same file can be added again
try { $('#view') && view.setDisplay && createViewbar($('#view'), view); } catch (e) { console.warn('viewer toolbar', e); }
rotor = createRotor({ st, $, esc, fmt, view, status, pinNow, save, changed: () => { } });
ui = createUI({ st, $, esc, fmt, bmass, roleOf, ROLES, derive, select, startPick, update, view, status, pct, openTxt, srcText, roleBadge, axisFrame, materialName, materialId, renderBodies, renderBalanceInputs, roleIndex, pinNow, setAxis, PRESET, runGen: () => $('#gen').click() });
renderAxis(); setAxis(st.axis, 'Z');
renderBalanceInputs(); renderNX();
window.rab = { safeName, st, view, nxTSV, balanceState, genKey, ui, rotor, parts: { moveRows, hist: () => hist.state(), edges: i => edgesOf(st.bodies[i]), snapHit } }; // rotor: 0.2.0-alpha.9 rotor balance // test hook (tools/ui-smoke.cjs)
