// 0.2.0-alpha.8 UI cleanup and guided setup: file chip, Start Balance + requirements popup, 5-step guide (rotor and
// counterweights, drive pin, spin axis, boundary, generate), sortable compact parts list, body / residual info popovers
// and the folds. The guide only drives the existing controls (role selects, pick buttons, pin boxes, axis presets,
// Generate) — every control stays available, and "Skip guide — use all controls" is on every step.
const STEPS = ['Rotor & weights', 'Drive pin', 'Spin axis', 'Boundary', 'Generate'];
const NEXT = ['', 'Next: drive pin →', 'Next: spin axis →', 'Next: boundary →', 'Next: generate →'];
const SORT_DEFAULT_DIR = { name: 1, role: 1, rho: -1, mass: -1 };
const SORT_LABEL = { name: 'body name', role: 'role', rho: 'density', mass: 'mass' };

// Display order of the parts list. sort = { key: 'name' | 'role' | 'rho' | 'mass', dir: 1 | -1 } or null (file order).
// Ties keep the file order; a Boundary ("region", no mass) sorts after every mass.
export function sortOrder(bodies, sort, { bmass, roleOf, label }) {
  const idx = bodies.map((_, i) => i); if (!sort || !SORT_DEFAULT_DIR[sort.key]) return idx;
  const coll = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }), d = sort.dir < 0 ? -1 : 1;
  const val = b => sort.key === 'rho' ? b.rho : sort.key === 'mass' ? (roleOf(b) === 'boundary' ? null : bmass(b)) : sort.key === 'role' ? label(roleOf(b)) : b.name;
  return idx.sort((i, j) => {
    const a = val(bodies[i]), b = val(bodies[j]);
    if (a == null || b == null || Number.isNaN(a) || Number.isNaN(b)) return (a == null || Number.isNaN(a)) - (b == null || Number.isNaN(b)) || i - j;
    const c = typeof a === 'string' ? coll.compare(a, b) : a - b; return c ? d * c : i - j;
  });
}

// Body details popover (what used to be printed in the row, plus the tolerance explanation).
export function bodyInfoHtml(b, c) {
  const { esc, fmt, bmass, roleOf, ROLES, derive, pct } = c, d = derive(b.vol), u = b.unc, m = b.mesh, role = roleOf(b);
  const rl = ROLES.find(r => r.id === role), low = u?.low ? '≥' : u?.rough ? '~' : '';
  const dl = rows => rows.filter(Boolean).map(([k, v, cls]) => k === 'SEC' ? `<div class="sec">${v}</div>` : `<dt>${k}</dt><dd${cls ? ` class="${cls}"` : ''}>${v}</dd>`).join('');
  const src = { default: 'default', user: 'set by you', file: 'from the STEP file', generated: 'generated piece', added: 'added material' }[b.src] ?? esc(b.src);
  const why = !u ? 'no tessellation estimate for this body' : u.exact ? 'exact: planar-faceted solid, one exact pass' : u.cad
    ? `File declares ${fmt(u.cad, 3)} mm modelling uncertainty, so ± is floored at ${fmt(u.cadDV, 3)} of volume and ${fmt(u.cadDc * 1000, 3)} µm CG; "≥" marks a floored or coarsened body whose estimate may be low.`
    : u.rough ? 'rough estimate from a coarser probe mesh ("~")' : u.low ? 'tessellation ± from two meshes; "≥" marks a coarsened body whose estimate may be low' : 'tessellation ± from two meshes (Richardson extrapolation)';
  const meshTxt = !m ? '—' : m.stl ? `STL · ${m.tris.toLocaleString('en-US')} triangles` : `${m.fine ? 'fine rotor mesh' : m.coarsened ? `coarsened ×${fmt(m.scale, 4)}` : 'import mesh'} · ${m.tris.toLocaleString('en-US')} triangles`;
  const check = b.unreliable || b.open ? c.openTxt(b) : 'closed mesh (no open edges)';
  return `<h4>${esc(b.name)} <small>details</small>${rl?.short ? ` <span class="rb ${rl.id}" title="${rl.title}">${rl.short}</span>` : ''}<button class="x" data-popclose title="Close">×</button></h4><dl>${dl([
    ['Volume', `${fmt(d.m)} mm³${u ? ` <span class="hint">(± ${low}${fmt(Math.abs(u.dV * d.m), 4)} mm³)</span>` : ''}`],
    ['Density source', `${src}${b.material ? ' · ' + esc(b.material) : ''} · ${esc(c.materialName(b.mat ?? c.materialId(b.rho), b.rho))} (${esc(b.rho)} kg/m³)`],
    ['Mass', role === 'boundary' ? 'region (a Boundary is not material)' : `${fmt(bmass(b))} g${b.sign < 0 ? ' (removal, −m)' : ''}`],
    ['CG (model origin)', d.c.map(v => fmt(v)).join(', ') + ' mm'],
    ['SEC', 'Tolerance'],
    ['CoM uncertainty', u ? `<b>${low}±${fmt(u.dc * 1000, 4)} µm</b>` : '—'],
    ['Why', esc(why), 'why'],
    ['SEC', 'Mesh'],
    ['Mesh', esc(meshTxt)],
    m && !m.stl ? ['Deflection', `${fmt(m.deflection, 3)} mm${m.passes ? ` · ${m.passes}-pass` : ''}`] : null,
    ['Mesh check', esc(check), b.unreliable ? 'why bad' : 'why'],
    ['SEC', 'Row'],
    ['Source line', `<span class="why">${c.srcText(b)}</span>`],
  ])}</dl>`;
}

export function createUI(c) {
  const { st, $, esc, fmt } = c, g = { active: false, step: 1, cwNone: false, pinNone: false, axisMode: null, last: '' };
  let pop = null; // { el, anchor, pinned, kind }
  // ---------- folds (details) opened by buttons ----------
  const setFold = (id, open) => { const d = $('#' + id); if (!d) return; d.open = open ?? !d.open; document.querySelectorAll(`[data-fold="${id}"]`).forEach(b => b.setAttribute('aria-expanded', String(d.open))); };
  document.querySelectorAll('details.fold').forEach(d => d.addEventListener('toggle', () => document.querySelectorAll(`[data-fold="${d.id}"]`).forEach(b => b.setAttribute('aria-expanded', String(d.open)))));
  // ---------- popovers ----------
  function place(el, anchor) {
    el.hidden = false; const r = anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, vw = innerWidth, vh = innerHeight;
    let x = Math.max(8, Math.min(r.left - 24, vw - w - 8)), y = r.bottom + 8; if (y + h > vh - 8) y = Math.max(8, r.top - h - 8);
    el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.setProperty('--cx', Math.max(8, Math.min(w - 18, r.left + r.width / 2 - x - 5)) + 'px');
  }
  function openPop(kind, anchor, pinned) {
    if (pop && pop.anchor === anchor) { if (pinned) pop.pinned = true; return; }
    closePop(); const el = kind === 'resid' ? $('#residpop') : $('#bodypop');
    if (kind === 'body') el.innerHTML = bodyInfoHtml(c.st.bodies[+anchor.dataset.info], c);
    pop = { el, anchor, pinned, kind }; anchor.classList.add('open'); anchor.setAttribute('aria-expanded', 'true'); place(el, anchor);
  }
  function closePop() { if (!pop) return false; pop.el.hidden = true; pop.anchor.classList.remove('open'); pop.anchor.setAttribute('aria-expanded', 'false'); pop = null; return true; }
  let hoverT = 0;
  const hoverIn = (kind, a) => { clearTimeout(hoverT); if (!pop || pop.anchor !== a) { if (pop?.pinned) return; openPop(kind, a, false); } };
  const hoverOut = () => { clearTimeout(hoverT); hoverT = setTimeout(() => { if (pop && !pop.pinned && !pop.el.matches(':hover') && !pop.anchor.matches(':hover')) closePop(); }, 180); };
  document.addEventListener('mouseover', e => { const a = e.target.closest?.('.ib[data-info]'); if (a) return hoverIn('body', a); if (e.target.closest?.('#allnum')) return hoverIn('resid', $('#allnum')); if (pop && (e.target.closest?.('.pop') === pop.el)) clearTimeout(hoverT); });
  document.addEventListener('mouseout', e => { if (e.target.closest?.('.ib[data-info], #allnum, .pop')) hoverOut(); });
  document.addEventListener('focusin', e => { const a = e.target.closest?.('.ib[data-info]'); if (a) openPop('body', a, false); else if (e.target.id === 'allnum') openPop('resid', e.target, false); });
  window.addEventListener('resize', () => pop && place(pop.el, pop.anchor));
  $('#panel').addEventListener('scroll', () => pop && (document.contains(pop.anchor) ? place(pop.el, pop.anchor) : closePop()), { passive: true });
  // ---------- clicks ----------
  document.addEventListener('click', e => {
    const el = e.target, ib = el.closest('.ib[data-info]');
    if (ib) { e.stopPropagation(); if (pop?.anchor === ib && pop.pinned) closePop(); else { if (pop?.anchor !== ib) closePop(); openPop('body', ib, true); } return; }
    if (el.closest('#allnum')) { const a = $('#allnum'); if (pop?.anchor === a && pop.pinned) closePop(); else { if (pop?.anchor !== a) closePop(); openPop('resid', a, true); } return; }
    if (el.closest('[data-popclose]')) return closePop();
    if (pop && !el.closest('.pop')) closePop();
    const fb = el.closest('[data-fold]'); if (fb) return setFold(fb.dataset.fold);
    const th = el.closest('#bodies th[data-sort]'); if (th) { const k = th.dataset.sort, s = st.ui.sort; st.ui.sort = s?.key === k ? { key: k, dir: -s.dir } : { key: k, dir: SORT_DEFAULT_DIR[k] }; return c.renderBodies(); }
    if (el.id === 'fcreplace') return $('#file').click();
    if (el.id === 'fcnotes') { $('#cards').classList.toggle('folded'); return notes(); }
    if (el.id === 'startbal') return openReq();
    if (el.id === 'reqcancel' || el.id === 'reqmodal') return closeReq();
    if (el.id === 'reqgo') { closeReq(true); return startGuide(); }
    const ga = el.closest('[data-g]'); if (ga && !ga.disabled) guideAction(ga.dataset.g, ga);
  });
  $('#guide').addEventListener('change', e => {
    const t = e.target; if (t.id === 'gadded' || t.id === 'gband') { const m = $(t.id === 'gadded' ? '#added' : '#bandmode'); m.value = t.value; m.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  // ---------- file chip, notes, Start Balance ----------
  function notes() {
    const cs = [...$('#cards').children], n = cs.length, err = cs.some(x => x.classList.contains('err')), b = $('#fcnotes');
    b.hidden = !n; b.textContent = `${n} import note${n === 1 ? '' : 's'}`; b.classList.toggle('err', err); b.setAttribute('aria-expanded', String(!$('#cards').classList.contains('folded')));
  }
  new MutationObserver(notes).observe($('#cards'), { childList: true });
  function loaded() {
    const real = st.bodies.filter(b => !b.generated); if (!real.length) return;
    if (!document.body.classList.contains('loaded')) { document.body.classList.add('loaded'); $('#cards').classList.add('folded'); const o = $('#impopts'); $('#advimport').append(o); $('#advimport').hidden = false; }
    const f = st.ui.file, tris = real.reduce((a, b) => a + (b.mesh?.tris || b.idx.length / 3), 0);
    $('#fcname').textContent = f?.name || 'session'; $('#fcmeta').textContent = `${real.length} bod${real.length === 1 ? 'y' : 'ies'} · ${(tris / 1e3).toFixed(0)}k triangles`;
    $('#filechip').hidden = false; $('#partsh').hidden = false; $('#partsbar').hidden = false; notes(); chrome();
  }
  function chrome() {
    const real = st.bodies.some(b => !b.generated);
    $('#startbal').hidden = !real || g.active; $('#guide').hidden = !g.active; renderPill();
    $('#partscnt').textContent = g.active ? '· click to select' : `· ${st.bodies.length}`;
    const s = st.ui.sort; $('#sortcap').innerHTML = g.active ? '' : s ? `sorted by <b>${SORT_LABEL[s.key]}</b> ${s.dir > 0 ? '↑' : '↓'} · click a header to sort` : 'click a header to sort';
    document.querySelectorAll('#bodies th[data-sort]').forEach(th => { const on = s?.key === th.dataset.sort; th.classList.toggle('sorted', on); th.classList.toggle('asc', on && s.dir > 0); th.classList.toggle('desc', on && s.dir < 0); th.setAttribute('aria-sort', on ? (s.dir > 0 ? 'ascending' : 'descending') : 'none'); });
  }
  let lastFocus = null;
  function openReq() { lastFocus = document.activeElement; closePop(); $('#reqmodal').hidden = false; $('#reqgo').focus(); }
  function closeReq(go) { $('#reqmodal').hidden = true; if (!go) (lastFocus && document.contains(lastFocus) ? lastFocus : $('#startbal')).focus(); }
  $('#reqmodal').addEventListener('keydown', e => { if (e.key === 'Tab') { const f = [$('#reqcancel'), $('#reqgo')], i = f.indexOf(document.activeElement); e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + 2) % 2].focus(); } });
  // ---------- guide ----------
  const roleOf = c.roleOf, B = () => st.bodies, ix = () => c.roleIndex(B());
  const setRole = (i, r) => { const s = $(`select[data-role="${i}"]`); if (!s) return; s.value = r; s.dispatchEvent(new Event('change', { bubbles: true })); };
  const nm = i => esc(B()[i]?.name ?? '');
  const massTxt = i => roleOf(B()[i]) === 'boundary' ? 'region' : `${fmt(c.bmass(B()[i]))} g`;
  const selOne = () => st.sels.length === 1 ? st.sel : -1;
  function startGuide() { Object.assign(g, { active: true, step: 1, cwNone: false, pinNone: false, axisMode: null, last: '' }); closePop(); render(); chrome(); $('#guide').scrollIntoView({ block: 'nearest' }); $('#guide').querySelector('.g-q')?.focus?.(); }
  function endGuide(skip) {
    g.active = false; if (st.pick) c.startPick(st.pick.mode); // cancels a pick in progress
    if (skip) ['balancefold', 'generatefold', 'rotorfold', 'advanced'].forEach(id => setFold(id, true));
    $('#guide').innerHTML = ''; g.last = ''; chrome(); $('#startbal').focus();
  }
  function go(n) { g.step = Math.max(1, Math.min(5, n)); if (st.pick) c.startPick(st.pick.mode); render(); $('#guide').querySelector('.g-q')?.focus(); }
  function guideAction(a, el) {
    const s1 = selOne();
    if (a === 'skip') return endGuide(true);
    if (a === 'back') return go(g.step - 1);
    if (a === 'next') return go(g.step + 1);
    if (a === 'unrole') { setRole(+el.dataset.i, ''); return render(); }
    // 0.2.0-alpha.9: the Rotor can be several bodies; "Set as rotor" makes the selection the rotor (replacing the previous one)
    if (a === 'rotor' && st.sels.length) { const sel = st.sels.slice(); B().forEach((b, i) => { if (roleOf(b) === 'hub' && !sel.includes(i)) setRole(i, ''); }); for (const i of sel) if (roleOf(B()[i]) !== 'hub') setRole(i, 'hub'); return render(); }
    if (a === 'cw') { for (const i of st.sels) if (roleOf(B()[i]) !== 'hub' && roleOf(B()[i]) !== 'boundary') setRole(i, 'cw'); g.cwNone = false; return render(); }
    if (a === 'cwnone') { g.cwNone = !g.cwNone; if (g.cwNone) B().forEach((b, i) => { if (roleOf(b) === 'cw' && !b.generated) setRole(i, ''); }); return render(); }
    if (a === 'pinpick') { g.pinNone = false; c.startPick('pin'); return render(); }
    if (a === 'pinnone') { g.pinNone = true; if (st.bal.pin) $('#pinclear').click(); st.pinBody = null; return render(); }
    if (a === 'pinclear') { $('#pinclear').click(); st.pinBody = null; return render(); }
    if (a === 'pincg' && s1 >= 0) return pinFromCG(s1);
    if (a === 'ax') return axisPick(el.dataset.m);
    if (a === 'axtype') { setFold('axnums', true); $('#axnums').scrollIntoView({ block: 'center' }); return $('#ox').focus(); }
    if (a === 'bnd' && s1 >= 0) { setRole(s1, 'boundary'); return render(); }
    if (a === 'more') { setFold('balancefold', true); setFold('generatefold', true); return $('#generatefold').scrollIntoView({ block: 'start' }); }
    if (a === 'gen') { endGuide(false); setFold('generatefold', true); c.runGen(); $('#generatefold').scrollIntoView({ block: 'nearest' }); }
  }
  function pinFromCG(i) {
    const d = c.derive(B()[i].vol).c, fr = c.axisFrame(), R = fr.R, q = [0, 1, 2].map(k => d[k] - fr.o[k]);
    const x = q[0] * R[0] + q[1] * R[1] + q[2] * R[2], y = q[0] * R[3] + q[1] * R[4] + q[2] * R[5], e = Math.hypot(x, y), ang = ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
    if (st.bal.pin) $('#pinclear').click();
    $('#pine').value = +e.toPrecision(8); $('#pinang').value = +ang.toPrecision(8); $('#pinang').dispatchEvent(new Event('change', { bubbles: true }));
    st.pinBody = i; g.pinNone = false; render();
  }
  function axisPick(m) {
    g.axisMode = m;
    if (m === 'preset') { if (!c.PRESET[st.axis.src]) c.setAxis({ p: [0, 0, 0], d: [0, 0, 1] }, 'Z', 'spin axis: Z through the origin'); else c.update(); return render(); }
    if (st.pick?.mode !== m) c.startPick(m); render();
  }
  const chipX = (cls, txt, i, act = 'unrole', title = 'Remove') => `<span class="chip ${cls}">${txt}<button class="x" data-g="${act}"${i != null ? ` data-i="${i}"` : ''} title="${title}" aria-label="${title}">×</button></span>`;
  const vec = a => `(${a.map(v => fmt(v, 3)).join(', ')})`;
  function stepHtml() {
    const r = ix(), s1 = selOne(), sel = s1 >= 0 ? B()[s1] : null, n = g.step;
    const cws = B().map((b, i) => roleOf(b) === 'cw' && !b.generated ? i : -1).filter(i => i >= 0);
    if (n === 1) return { q: 'Which parts are the rotor and the counterweights?', sub: 'Click a part in the list or in the 3-D view, then say what it is.', ok: r.hub >= 0, body: `
      <div class="g-slot"><span class="lab">Rotor</span>${r.hubs.length ? r.hubs.map(i => chipX('hub', `${nm(i)} · ${massTxt(i)}`, i)).join('') : '<span class="chip empty">none yet</span>'}</div>
      <div class="g-slot"><span class="lab">Counterweights</span>${cws.map(i => chipX('cw', `${nm(i)} · ${massTxt(i)}`, i)).join('')}${g.cwNone && !cws.length ? '<span class="chip ok">none</span>' : '<span class="chip empty">add more below</span>'}</div>
      <div class="g-slot"><button class="lnk" data-g="cwnone">${g.cwNone ? 'there are some after all' : 'there are none'}</button></div>
      <div class="g-act"><span class="lab">Selected:</span> <b>${sel ? esc(sel.name) : st.sels.length > 1 ? `${st.sels.length} parts` : '—'}</b> <button data-g="rotor" ${!st.sels.length ? 'disabled' : ''}>Set as rotor</button><button data-g="cw" class="primary" ${!st.sels.length ? 'disabled' : ''}>Add as counterweight</button></div>
      ${r.hub < 0 ? '<p class="g-warn">Pick the rotor (the part or parts to balance) to continue.</p>' : ''}` };
    if (n === 2) {
      const pin = c.pinNow(), pb = st.pinBody != null && B()[st.pinBody] ? st.pinBody : -1, picking = st.pick?.mode === 'pin';
      return { q: 'Which part is the drive pin?', sub: 'Click the pin’s round surface in the 3-D view, or pick its row. No pin on this assembly? Skip the step.', ok: !!pin || g.pinNone, body: `
      <div class="g-slot"><span class="lab">Drive pin</span>${pin ? chipX('pin', pb >= 0 ? `${nm(pb)} · ${massTxt(pb)}` : pin.src === 'pick' ? 'picked pin' : 'typed pin', null, 'pinclear', 'Remove the pin') : g.pinNone ? '<span class="chip ok">no drive pin</span>' : '<span class="chip empty">none yet</span>'}</div>
      <div class="g-slot"><span class="lab">Pin position</span>${pin ? `orbit radius e = ${fmt(pin.e, 4)} mm · angle = ${fmt(pin.ang, 2)}°` : '<span class="hint">—</span>'}</div>
      <div class="g-act"><button data-g="pinpick" class="${picking ? 'on' : 'primary'}">${picking ? 'Picking… click the pin surface' : 'Pick pin surface in 3-D'}</button><button data-g="pinnone" class="${g.pinNone ? 'on' : ''}">This assembly has no drive pin</button></div>
      ${sel ? `<div class="g-act"><span class="lab">Selected:</span> <b>${esc(sel.name)}</b> <button data-g="pincg" title="Use the selected part's CG (about the spin axis) as the pin position">Use its centre as the pin</button></div>` : ''}
      <div class="hint" id="gpinmsg">${esc($('#pinmsg').textContent)}</div>` };
    }
    if (n === 3) {
      const pre = c.PRESET[st.axis.src], m = g.axisMode && !pre ? g.axisMode : pre ? 'preset' : null, picking = st.pick?.mode;
      const origin = st.axis.p.every(v => v === 0), sug = pre && st.axis.src === 'Z' && origin;
      const opt = (k, t, d, extra = '') => `<button class="g-opt${m === k || picking === k ? ' on' : ''}" data-g="ax" data-m="${k}" role="radio" aria-checked="${m === k}"><span class="rd"></span><span><span class="t">${t}</span>${extra}<span class="d">${d}</span></span></button>`;
      return { q: 'Which line does the assembly spin about?', sub: `Pick one.${pre ? ` The ${st.axis.src} axis${origin ? ' through the origin' : ''} is already set.` : ` Current: custom axis through ${vec(st.axis.p)}, û ${vec(st.axis.d)}.`}`, ok: true, body: `
      <div role="radiogroup" aria-label="Spin axis">${opt('preset', pre ? `${st.axis.src} axis through ${origin ? 'the origin' : vec(st.axis.p)}` : 'Z axis through the origin', `direction ${vec(pre ? st.axis.d : [0, 0, 1])} · through ${vec(pre ? st.axis.p : [0, 0, 0])}`, sug ? ' <span class="chip ok">suggested</span>' : '')}
      ${opt('cyl', 'Axis of a round surface', picking === 'cyl' ? 'picking — click a cylinder in the 3-D view (Esc cancels)' : m === 'cyl' ? `set: through ${vec(st.axis.p)}, û ${vec(st.axis.d)}` : 'click a cylinder in the 3-D view')}
      ${opt('loop', 'Centre of a circular edge', picking === 'loop' ? 'picking — click next to a hole, boss or end face edge' : m === 'loop' ? `set: through ${vec(st.axis.p)}, û ${vec(st.axis.d)}` : 'click a hole, boss or end face')}
      ${opt('pts', 'Two points', picking === 'pts' ? 'picking — click two points on the model' : m === 'pts' ? `set: through ${vec(st.axis.p)}, û ${vec(st.axis.d)}` : 'click two points on the model')}</div>
      <div class="hint" id="gaxmsg">${esc($('#axmsg').textContent)}</div>`, extraFoot: '<button class="lnk" data-g="axtype">Type the numbers…</button>' };
    }
    if (n === 4) return { q: 'Which part must the counterweight stay inside?', sub: 'The new counterweight is kept within this part’s volume. The rotor is left out of it.', ok: r.boundary >= 0, body: `
      <div class="g-slot"><span class="lab">Boundary (one)</span>${r.boundary >= 0 ? chipX('bnd', `${nm(r.boundary)} · region`, r.boundary) : '<span class="chip empty">none yet</span>'}</div>
      <div class="g-act"><span class="lab">Selected:</span> <b>${sel ? esc(sel.name) : '—'}</b> <button data-g="bnd" class="primary" ${s1 < 0 || r.hubs.includes(s1) ? 'disabled' : ''}>Set as boundary</button></div>
      ${s1 >= 0 && r.hubs.includes(s1) ? '<p class="g-warn">The rotor cannot be its own boundary.</p>' : ''}${r.boundary < 0 ? '<p class="g-warn">Pick the boundary to continue.</p>' : ''}` };
    const pin = c.pinNow(), pb = st.pinBody != null && B()[st.pinBody] ? st.pinBody : -1, pre = c.PRESET[st.axis.src];
    const row = (k, v, ok) => `<tr><td>${k}</td><td>${v}</td><td class="${ok ? '' : 'miss'}">${ok ? '✓' : 'missing'}</td></tr>`;
    const ad = $('#added'), bm = $('#bandmode');
    return { q: 'Ready to generate the counterweight', sub: 'Check your choices, then generate.', ok: r.hub >= 0 && r.boundary >= 0, body: `
      <table class="g-sum">${row('Rotor', r.hub >= 0 ? nm(r.hub) : '—', r.hub >= 0)}${row('Counterweights', cws.length ? cws.map(nm).join(', ') : 'none', true)}${row('Drive pin', pin ? (pb >= 0 ? nm(pb) : pin.src === 'pick' ? 'picked pin' : 'typed pin') + ` (e ${fmt(pin.e, 3)} mm)` : 'none', true)}${row('Spin axis', pre ? `${st.axis.src} through ${st.axis.p.every(v => v === 0) ? 'the origin' : vec(st.axis.p)}` : `through ${vec(st.axis.p)}, û ${vec(st.axis.d)}`, true)}${row('Boundary', r.boundary >= 0 ? nm(r.boundary) : '—', r.boundary >= 0)}</table>
      <div class="g-slot"><label class="lab" for="gadded">Added material</label><select id="gadded">${ad.innerHTML}</select></div>
      <div class="g-slot"><label class="lab" for="gband">Axial band</label><select id="gband">${bm.innerHTML}</select></div>
      <button class="g-more" data-g="more"><b>▸ More options</b> <span class="w">cell size · leftover tolerance · RPM · orbiting load · rotor mesh</span></button>`, vals: { gadded: ad.value, gband: bm.value } };
  }
  function render() {
    if (!g.active) return;
    const n = g.step, h = stepHtml();
    const bars = STEPS.map((t, i) => `<div class="g-step ${i + 1 < n ? 'done' : i + 1 === n ? 'cur' : ''}"><div class="bar"></div>${i + 1 < n ? '✓ ' + t : `${i + 1} · ${t}`}</div>`).join('');
    const next = n < 5 ? `<button class="primary lg" data-g="next" id="gnext" ${h.ok ? '' : 'disabled'}>${NEXT[n]}</button>` : `<button class="primary lg" data-g="gen" id="ggen" ${h.ok ? '' : 'disabled'}>Generate counterweight</button>`;
    const html = `<div class="g-top"><span>Guided setup · step ${n} of 5</span><button class="skip" data-g="skip" id="gskip">Skip guide — use all controls ✕</button></div>
      <div class="g-steps" aria-hidden="true">${bars}</div><h3 class="g-q" tabindex="-1">${h.q}</h3><p class="g-sub">${h.sub}</p>${h.body}
      <div class="g-foot">${n > 1 ? '<button data-g="back" id="gback">← Back</button>' : ''}<span class="grow"></span>${h.extraFoot || ''}${next}</div>`;
    if (html !== g.last) { const f = document.activeElement?.closest?.('#guide') ? document.activeElement.dataset.g || document.activeElement.id : null; $('#guide').innerHTML = html; g.last = html; if (f) ($('#guide').querySelector(`[data-g="${f}"]`) || $('#' + f))?.focus?.(); }
    if (h.vals) for (const [id, v] of Object.entries(h.vals)) { const e = $('#' + id); if (e && e.value !== v) e.value = v; }
    renderPill();
  }
  function renderPill() {
    let el = $('#guidepill'); if (!el) { el = document.createElement('div'); el.id = 'guidepill'; el.className = 'pill'; el.hidden = true; $('#view').append(el); }
    const pk = st.pick?.mode, t = !g.active ? '' : pk === 'pin' ? 'Click the pin’s round surface' : pk ? 'Pick in the 3-D view (Esc cancels)' : ['', 'Click a part here <b>or</b> in the list', 'Click the pin’s round surface <b>or</b> its row', 'The <b>blue arrow</b> is the spin axis', 'Click a part here <b>or</b> in the list', ''][g.step];
    el.innerHTML = t; el.hidden = !t;
  }
  return {
    loaded, guide: g, render, chrome,
    bodies() { chrome(); render(); if (pop?.kind === 'body') { const a = document.querySelector(`.ib[data-info="${pop.anchor.dataset.info}"]`); const pinned = pop.pinned; closePop(); if (a && pinned) openPop('body', a, true); } },
    selected() { render(); },
    refresh() { render(); },
    escape() { if (!$('#reqmodal').hidden) { closeReq(); return true; } return closePop(); },
  };
}
