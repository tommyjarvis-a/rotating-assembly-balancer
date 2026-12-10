// 0.2.0-alpha.11 UI smoke: the relabelled roles (headed sections, one colour per role in the list and the 3-D view,
// hover hints), blank roles locking Generate, the removed single-counterweight path (Boundary, Part role, Generate
// counterweight, Check containment, Needed counterweight, Hide all / Unhide all, density box, known-mass bar) with
// replacement checks, the two-line parts list (! / ✓ status, Role + Material dropdowns, Custom… and Known mass… popups,
// mass estimate), the "i" menu (Rename, red trash-can Remove), the master visibility checkbox, the filled group buttons,
// the resizable list height (remembered), 3-D Rotate / Select with box select, role / material for a whole selection,
// the "How this works" help (text from src/help-text.js) and role hints, no visible "crescent" (CAD body names aside),
// L-a10-1 (swap rename survives a reload), L-a10-2 (material edits are in Undo), older sessions (Part / Boundary / a
// generated piece), the rotor balance result and the CSP. Fixture: test/fixtures/rotor-usecase.stp (made-up).
//   python3 -m http.server 8765 &   node tools/ui-smoke-alpha11.cjs [url]
//   Env: BROWSERS=chromium,firefox,webkit  HEADED=1  PLAYWRIGHT=/path/to/playwright  SHOTS=dir  LOAD_MS (default 240000)
const pw = require(process.env.PLAYWRIGHT || 'playwright'), path = require('path'), fs = require('fs'), os = require('os');
const url = process.argv[2] || 'http://localhost:8765/', FIX = path.join(__dirname, '../test/fixtures/rotor-usecase.stp'), SHOTS = process.env.SHOTS || '';
const LOAD_MS = +process.env.LOAD_MS || 240000;
const MAP = { hub: ['Rotor core', 'Magnet 1', 'Magnet 2', 'Magnet 3', 'Magnet 4', 'Rivet 1', 'Rivet 2', 'Rivet 3', 'Rivet 4'], shaft: ['Driveshaft', 'Drive pin'], swing: ['Swinglink centre'], orbit: ['Orbiting scroll', 'Tip seal'], clrc: ['Crescent space'], clra: ['Rotor CW space A'], clrb: ['Rotor CW space B'] };
const LABELS = ['Rotor group', 'Driveshaft group', 'Swinglink hub group', 'Orbiting scroll group', 'Existing counterweight group', 'Swinglink counterweight space', 'Rotor CW space A', 'Rotor CW space B', 'Ignore'];
const TINT = { hub: 'rgb(226, 235, 251)', clrc: 'rgb(220, 241, 231)', clra: 'rgb(252, 236, 217)' }, COLOR = { hub: 0x2f6fdb, shaft: 0x7a4fd0, swing: 0xc9940a, orbit: 0x0e8fb0, clrc: 0x2b9a66, clra: 0xe8902a, clrb: 0xd6309a, ignore: 0x8a93a3 };
(async () => {
  let fail = 0;
  for (const name of (process.env.BROWSERS || 'chromium').split(',')) {
    const b = await pw[name].launch({ headless: !process.env.HEADED }), ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const p = await ctx.newPage(), errs = [], res = [];
    await p.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI)); });
    p.on('pageerror', e => errs.push(e.message));
    const check = (label, ok, info = '') => { res.push(`${ok ? 'ok ' : 'FAIL'} ${label}${info && !ok ? ' — ' + info : ''}`); if (!ok) fail++; };
    const shot = async (file, clip, opt = {}) => { if (!SHOTS || (name !== 'chromium' && !opt.any && !/no-clipping/.test(file))) return; const o = path.join(SHOTS, name === 'chromium' ? file : file.replace(/\.png$/, `-${name}.png`)); if (typeof clip === 'string') await p.locator(clip).screenshot({ path: o }); else await p.screenshot({ path: o, clip }); };
    // a shot of the area around some elements (a popup and the row it belongs to)
    const shotAround = async (file, sels, pad = 12) => { if (!SHOTS) return; const r = await p.evaluate(sels => { const bs = sels.map(s => document.querySelector(s)?.getBoundingClientRect()).filter(b => b && b.width); return { x0: Math.min(...bs.map(b => b.left)), y0: Math.min(...bs.map(b => b.top)), x1: Math.max(...bs.map(b => b.right)), y1: Math.max(...bs.map(b => b.bottom)) }; }, sels); const x = Math.max(0, r.x0 - pad), y = Math.max(0, r.y0 - pad); await shot(file, { x, y, width: Math.min(1440 - x, r.x1 - r.x0 + 2 * pad), height: Math.min(900 - y, r.y1 - r.y0 + 2 * pad) }); };
    const vis = sel => p.evaluate(sel => { const e = document.querySelector(sel); if (!e || e.hidden) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; }, sel);
    const panel = { x: 0, y: 30, width: 480, height: 610 };
    const idx = n => p.evaluate(n => rab.st.bodies.findIndex(b => b.name === n), n);
    const row = async n => `#bodies tr[data-row="${await idx(n)}"]`;
    const hist = () => p.evaluate(() => rab.parts.hist());
    const load = async () => { await p.setInputFiles('#file', FIX); await p.waitForFunction(() => /bodies ·/.test(document.querySelector('#status').textContent), null, { timeout: LOAD_MS }); await p.waitForTimeout(300); };
    const desel = async () => { await p.keyboard.press('Escape'); await p.evaluate(() => rab.parts.selectMany([])); };
    const status = async n => p.getAttribute(`${await row(n)} .st`, 'data-status');
    const setRole = async (n, r) => { await p.selectOption(`${await row(n)} select[data-role]`, r); await p.waitForTimeout(30); };
    const setMat = async (n, v) => { await p.selectOption(`${await row(n)} select[data-mat]`, v); await p.waitForTimeout(30); };
    // every text a user can see (text, option labels, titles, placeholders, aria labels), minus CAD body names
    const visibleText = () => p.evaluate(() => {
      const parts = [document.body.innerText, document.title];
      for (const e of document.querySelectorAll('*')) for (const a of ['title', 'placeholder', 'aria-label', 'label']) if (e.getAttribute(a)) parts.push(e.getAttribute(a));
      for (const o of document.querySelectorAll('option, optgroup')) parts.push(o.textContent, o.label || '');
      let t = parts.join('\n'); const names = [...new Set([...rab.st.bodies.flatMap(b => [b.name, b.origName, b.stepName]), ...(rab.st.removed || []).map(r => r.name)].filter(Boolean))].sort((a, b) => b.length - a.length);
      for (const n of names) t = t.split(n).join('⟨body⟩'); return t; });
    const noCrescent = async where => { const t = await visibleText(), m = t.match(/.{0,40}crescent.{0,40}/i); check(`no visible "crescent" (${where}; CAD body names excluded)`, !m, m?.[0]); };
    try {
      await p.goto(url);
      check('version 0.2.0-alpha.11 in the header', (await p.textContent('#ver')).trim() === '0.2.0-alpha.11');
      // ---- removed features, each with its replacement ----
      check('Boundary / guide choice / Generate counterweight / Check containment / Needed counterweight are gone', await p.evaluate(() => !document.querySelector('#generatefold, #gpath-single, #gpath-rotor, #cjob, #contain, #gen, #genexport') && !/Check containment|Needed counterweight|Generate counterweight|Boundary/i.test(document.body.innerText)));
      check('replacement: Rotor balance (#rotgen) is the only generator', await p.evaluate(() => !!document.querySelector('#rotgen')));
      check('Hide all / Unhide all buttons gone; replacement: one master visibility checkbox in the list header', await p.evaluate(() => !document.querySelector('#hideall, #unhideall') && !!document.querySelector('#bodies thead input#visall[type=checkbox]')));
      check('known-mass bar and density box gone; replacement: Material dropdown with Custom… and Known mass…', await p.evaluate(() => !document.querySelector('#kmrow, #kmval, #kmset, #bodies input[type=number]')));
      check('group buttons are filled buttons with icons', await p.evaluate(() => ['#grpmake', '#grpundo', '#grpout'].every(s => { const e = document.querySelector(s); return e && e.classList.contains('fbtn') && !!e.querySelector('svg') && getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)'; })));
      // ---- help ----
      const H = await p.evaluate(async () => { const m = await import('./src/help-text.js'); const li = [...document.querySelectorAll('#howbody ol.howsteps li')].map(x => x.textContent); const hints = [...document.querySelectorAll('#howbody .howroles li')].map(x => x.textContent.trim()); return { title: document.querySelector('#howtitle').textContent === m.HOW_TITLE, steps: li.join('\n') === m.HOW_STEPS.join('\n') && li.length === m.HOW_STEPS.length, hints: hints.join('\n') === m.ROLE_HINT_ROWS.map(([l, , t]) => l + ': ' + t).join('\n'), n: li.length, step3: li[2] }; });
      check('"How this works": title, 6 steps and role hints come word for word from src/help-text.js', H.title && H.steps && H.hints && H.n === 6, JSON.stringify(H));
      check('step 3 carries the A / B note', /A and B are only names; what matters is that they sit at different heights along the shaft/.test(H.step3 || ''), H.step3);
      await p.evaluate(() => { document.querySelector('#howto').open = true; });
      await shot('help-how-this-works-panel.png', { x: 0, y: 30, width: 480, height: 640 });
      await p.evaluate(() => { document.querySelector('#howto').open = false; });
      await load();
      check('fixture imported (17 bodies, 17 two-line entries)', await p.evaluate(() => rab.st.bodies.length === 17 && document.querySelectorAll('#bodies tr.ent .nl + .ml').length === 17));
      check('new bodies start with no role ("Role…"), all marked !', await p.evaluate(() => rab.st.bodies.every(b => !b.role) && [...document.querySelectorAll('#bodies select[data-role]')].every(s => s.value === '' && /Role…/.test(s.selectedOptions[0].textContent)) && [...document.querySelectorAll('#bodies .st')].every(s => s.dataset.status === 'need' && s.textContent === '!')));
      check('! explains what is missing', /Needs: a role, a material or known mass/.test(await p.getAttribute(`${await row('Driveshaft')} .st`, 'title')));
      check('Generate is locked while bodies have no role', await p.isDisabled('#rotgen') && /a role for every body \(17 without one\)/.test(await p.textContent('#rotorsec')));
      await noCrescent('after import');
      // ---- role dropdown ----
      const dd = await p.evaluate(() => { const s = document.querySelector('#bodies select[data-role]'); return { secs: [...s.querySelectorAll('optgroup')].map(g => g.label), labels: [...s.querySelectorAll('optgroup option')].map(o => o.textContent), titles: Object.fromEntries([...s.querySelectorAll('optgroup option')].map(o => [o.value, o.title])), part: [...s.options].some(o => /^(Part|Boundary)$/i.test(o.textContent)) }; });
      check('role dropdown has headed sections Groups / Clearance spaces / Other', dd.secs.join('|') === 'Groups|Clearance spaces|Other', dd.secs.join('|'));
      check('role labels relabelled (no Part, no Boundary)', dd.labels.join('|') === LABELS.join('|') && !dd.part, dd.labels.join('|'));
      check('group roles say they take one or more bodies; spaces one body; each has its hint', ['hub', 'shaft', 'swing', 'orbit', 'cw'].every(k => /Takes one or more bodies\./.test(dd.titles[k])) && ['clrc', 'clra', 'clrb'].every(k => /One body\./.test(dd.titles[k])) && /Rotor group: /.test(dd.titles.hub) && /A and B are only names/.test(dd.titles.clra), JSON.stringify(dd.titles).slice(0, 300));
      // ---- assign roles ----
      for (const [r, ns] of Object.entries(MAP)) for (const n of ns) if (r !== 'hub' || n === 'Rotor core') await setRole(n, r);
      // the rest of the rotor: select several and set the role on one of them -> applies to the whole selection
      await desel(); await p.click(`${await row('Magnet 1')} .n`);
      for (const n of MAP.hub.slice(2)) await p.click(`${await row(n)} .n`, { modifiers: ['Control'] });
      await setRole('Magnet 1', 'hub');
      check('a role set on a selected entry applies to the whole selection (8 bodies)', await p.evaluate(() => rab.st.bodies.filter(b => b.role === 'hub').length === 9));
      check('Generate unlocks when every body has a role', !(await p.isDisabled('#rotgen')) || !/a role for every body/.test(await p.textContent('#rotorsec')));
      check('clearance spaces and Ignore are complete on the role alone (✓); a group role still needs a material (!)', await status('Crescent space') === 'ok' && await status('Rotor CW space A') === 'ok' && await status('Rotor core') === 'need');
      check('space rows show "No mass" (disabled material)', await p.evaluate(() => { const s = document.querySelector(`#bodies tr.role-clrc select[data-mat]`); return s.disabled && /No mass/.test(s.textContent); }));
      const look = await p.evaluate(([T]) => { const r = k => document.querySelector(`#bodies tr.role-${k} .nl`); return Object.fromEntries(Object.keys(T).map(k => [k, getComputedStyle(r(k)).backgroundColor])); }, [TINT]);
      check('name line tinted in the role colour', Object.entries(TINT).every(([k, v]) => k === 'ignore' || look[k] === v), JSON.stringify(look));
      const c3 = await p.evaluate(([M, C]) => Object.fromEntries(Object.entries(M).map(([r, ns]) => [r, rab.view.bodyLook(rab.st.bodies.findIndex(b => b.name === ns[0])).color === C[r]])), [MAP, COLOR]);
      check('3-D bodies use the role colours', Object.values(c3).every(Boolean), JSON.stringify(c3));
      await desel();
      await shot('roles-list-tint-and-3d-colours.png', { x: 0, y: 30, width: 1440, height: 640 });
      await noCrescent('roles set');
      // ---- material: preset, Custom…, Known mass… ----
      await setMat('Rotor core', 'steel');
      check('material preset completes a body: ✓', await status('Rotor core') === 'ok');
      await p.selectOption(`${await row('Driveshaft')} select[data-mat]`, 'custom-edit');
      check('Custom… opens the density popup', await vis('#matpop') && /Custom density/.test(await p.textContent('#matpop')));
      await p.fill('#mpval', '7.75'); await p.selectOption('#mpunit', 'gcc');
      await shotAround('material-custom-density-popup.png', ['#matpop', `${await row('Driveshaft')}`, '#bodies thead']);
      if (process.env.DBG) console.log(await p.evaluate(() => ({ h: document.querySelector('#matpop').hidden, st: document.querySelector('#status').textContent, ae: document.activeElement?.id, pop: document.querySelector('#matpop').getBoundingClientRect().toJSON() })));
      await p.click('#mpok'); await p.waitForTimeout(80);
      check('Custom density in g/cc sets 7750 kg/m³ and shows "Custom 7.75"', await p.evaluate(() => rab.st.bodies.find(b => b.name === 'Driveshaft').rho === 7750) && /Custom 7\.75/.test(await p.evaluate(n => document.querySelector(`#bodies tr[data-row="${n}"] select[data-mat]`).selectedOptions[0].textContent, await idx('Driveshaft'))) && await status('Driveshaft') === 'ok');
      await desel(); await p.evaluate(() => { document.querySelector('#partswrap').scrollTop = 0; });
      check('rows show both ! and ✓', await p.evaluate(() => document.querySelectorAll('#bodies .st.need').length > 0 && document.querySelectorAll('#bodies .st.ok').length > 0));
      await shotAround('parts-rows-need-and-done.png', ['#partswrap', '#partsbar']);
      if (name !== 'chromium') await shotAround('parts-rows-no-clipping.png', ['#partswrap', '#partsbar']);
      await p.selectOption(`${await row('Swinglink centre')} select[data-mat]`, 'known-edit');
      check('Known mass… opens the kg / lb popup', await vis('#matpop') && /Known mass/.test(await p.textContent('#matpop')) && (await p.$$eval('#mpunit option', o => o.map(x => x.value))).join() === 'kg,lb');
      await p.fill('#mpval', '0.05');
      await shotAround('material-known-mass-popup.png', ['#matpop', `${await row('Swinglink centre')}`]);
      await p.click('#mpok'); await p.waitForTimeout(80);
      const sw = await p.evaluate(() => { const b = rab.st.bodies.find(b => b.name === 'Swinglink centre'); return { m: b.sign * b.vol.m * b.rho * 1e-6, k: b.known }; });
      check('Known mass 0.05 kg sets the mass to 50 g and shows ⚖ in the corner', Math.abs(sw.m - 50) < 1e-6 && sw.k?.value === 0.05 && /⚖/.test(await p.textContent(`${await row('Swinglink centre')} .ms`)) && await status('Swinglink centre') === 'ok', JSON.stringify(sw));
      check('the mass estimate sits small in the corner', await p.evaluate(() => { const e = document.querySelector('#bodies .ms'); return parseFloat(getComputedStyle(e).fontSize) <= 11 && getComputedStyle(e).textAlign === 'right'; }));
      // L-a10-2: a density typed after a known mass is its own Undo step
      const sid = await idx('Swinglink centre');
      await p.selectOption(`#bodies tr[data-row="${sid}"] select[data-mat]`, 'custom-edit'); await p.fill('#mpval', '8000'); await p.click('#mpok'); await p.waitForTimeout(80);
      check('L-a10-2: material edits are in the history (Undo names the density change)', /Swinglink centre/.test((await hist()).undo || '') && /density|material|Custom/i.test((await hist()).undo || ''), (await hist()).undo);
      await p.click('#hundo'); await p.waitForTimeout(80);
      const u1 = await p.evaluate(i => ({ rho: rab.st.bodies[i].rho, k: rab.st.bodies[i].known }), sid);
      check('L-a10-2: Undo after a later density brings back the known mass (does not jump past the density)', u1.k?.value === 0.05, JSON.stringify(u1));
      await p.click('#hredo'); await p.waitForTimeout(80);
      check('L-a10-2: Redo restores the typed density 8000', await p.evaluate(i => rab.st.bodies[i].rho === 8000 && !rab.st.bodies[i].known, sid));
      // ---- groups ----
      await desel(); await p.click(`${await row('Rotor core')} .n`); for (const n of MAP.hub.slice(1)) await p.click(`${await row(n)} .n`, { modifiers: ['Control'] });
      if (process.env.DBG) console.log(await p.evaluate(() => ({ sels: rab.st.sels, dis: document.querySelector('#grpmake').disabled, st: document.querySelector('#status').textContent })));
      await p.fill('#grpname', 'Rotor stack'); await p.click('#grpmake'); await p.waitForTimeout(80);
      check('Group selected makes a group of 9', await p.evaluate(() => rab.st.bodies.filter(b => b.group === 'Rotor stack').length === 9));
      check('a group is incomplete (!) until all its members are', await p.getAttribute('#bodies tr[data-grp="Rotor stack"] .st', 'data-status') === 'need');
      await p.selectOption('#bodies select[data-gmat="Rotor stack"]', 'wha176'); await p.waitForTimeout(80);
      check('group material sets every member; group ✓', await p.getAttribute('#bodies tr[data-grp="Rotor stack"] .st', 'data-status') === 'ok' && await p.evaluate(() => rab.st.bodies.filter(b => b.group === 'Rotor stack').every(b => b.rho === 17600)));
      await p.click(`${await row('Magnet 2')} .n`);
      await shot('group-buttons-filled-with-icons.png', { x: 0, y: 140, width: 480, height: 120 });
      // ---- rows with both ! and ✓ ----
      const clip = await p.evaluate(() => [...document.querySelectorAll('#bodies select.rsel, #bodies select.msel')].slice(0, 12).map(s => { const r = s.getBoundingClientRect(), cs = getComputedStyle(s); return { h: r.height, lh: parseFloat(cs.lineHeight) || 0, fs: parseFloat(cs.fontSize) }; }));
      check('dropdowns tall enough for their text (no clipping: height ≥ font size + 8 px)', clip.every(c => c.h >= c.fs + 8), JSON.stringify(clip[0]));
      // ---- i menu ----
      await p.click(`${await row('Tip seal')} .ib`); await p.waitForTimeout(100);
      const im = await p.evaluate(() => { const t = document.querySelector('.pop:not([hidden]) .imenu .trash'), r = document.querySelector('.pop:not([hidden]) .imenu [data-act="rename"]'); return { t: !!t, r: !!r, c: t && getComputedStyle(t).color, svg: !!t?.querySelector('svg') }; });
      check('i menu has Rename and a red trash can', im.t && im.r && im.svg && /rgb\((19\d|2\d\d), (2\d|3\d|4\d), (2\d|3\d|4\d)\)/.test(im.c), JSON.stringify(im));
      await p.hover('.pop:not([hidden]) .imenu .trash');
      await shotAround('i-menu-rename-and-red-trash.png', ['.pop:not([hidden])', `${await row('Tip seal')}`]);
      await p.click('.pop:not([hidden]) .imenu .trash'); await p.waitForTimeout(100);
      check('trash can removes the part; Undo brings it back', await p.evaluate(() => rab.st.bodies.length === 16));
      await p.click('#hundo'); await p.waitForTimeout(150);
      check('… Undo restores it', await p.evaluate(() => rab.st.bodies.length === 17 && rab.st.bodies.some(b => b.name === 'Tip seal')));
      await p.click(`${await row('Tip seal')} .ib`); await p.click('.pop:not([hidden]) .imenu [data-act="rename"]'); await p.waitForTimeout(80);
      await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.type('Tip seal (renamed)'); await p.keyboard.press('Enter'); await p.waitForTimeout(80);
      check('Rename from the i menu', await p.evaluate(() => rab.st.bodies.some(b => b.name === 'Tip seal (renamed)')));
      // ---- master visibility checkbox ----
      await p.uncheck('#visall'); await p.waitForTimeout(80);
      check('master checkbox hides every body', await p.evaluate(() => rab.st.bodies.every(b => !b.on) && rab.view.bodyLook(0).visible === false));
      await p.check(`${await row('Driveshaft')} input[data-on]`);
      check('master checkbox is mixed when some are shown', await p.evaluate(() => document.querySelector('#visall').indeterminate));
      await p.evaluate(() => { document.querySelector('#partswrap').scrollTop = 0; });
      await shotAround('master-visibility-checkbox-mixed.png', ['#bodies thead', '#bodies tbody tr:nth-child(2)'], 6);
      await p.check('#visall'); await p.waitForTimeout(80);
      check('master checkbox shows every body again', await p.evaluate(() => rab.st.bodies.every(b => b.on) && !document.querySelector('#visall').indeterminate));
      // ---- resize ----
      const h0 = await p.evaluate(() => document.querySelector('#partswrap').getBoundingClientRect().height), g = await p.locator('#partsgrip').boundingBox();
      await p.mouse.move(g.x + g.width / 2, g.y + g.height / 2); await p.mouse.down(); await p.mouse.move(g.x + g.width / 2, g.y + 60, { steps: 4 }); await p.mouse.move(g.x + g.width / 2, g.y - 140, { steps: 6 });
      await shot('parts-list-resize-handle-dragging.png', { x: 0, y: 30, width: 480, height: 640 });
      await p.mouse.up(); await p.waitForTimeout(80);
      const h1 = await p.evaluate(() => document.querySelector('#partswrap').getBoundingClientRect().height);
      check('drag the handle: the list gets shorter', Math.abs(h1 - (h0 - 140)) < 10, `${h0} → ${h1}`);
      // ---- 3-D Select mode ----
      await p.click('[data-mode="select"]');
      check('Rotate / Select toggle: Select on', await p.evaluate(() => rab.view.mode() === 'select' && document.querySelector('[data-mode="select"]').classList.contains('on')));
      const cv = await p.locator('#view canvas').first().boundingBox();
      const az = await p.evaluate(() => rab.view.state?.()?.camera?.azimuth);
      const bx0 = cv.x + cv.width * 0.40, by0 = cv.y + cv.height * 0.30, bx1 = cv.x + cv.width * 0.62, by1 = cv.y + cv.height * 0.55;
      await desel(); await p.mouse.move(bx0, by0); await p.mouse.down(); await p.mouse.move((bx0 + bx1) / 2, (by0 + by1) / 2, { steps: 4 }); await p.mouse.move(bx1, by1, { steps: 6 });
      check('box drawn while dragging', await vis('.selbox'));
      await shot('3d-box-select-in-progress.png', { x: 0, y: 30, width: 1440, height: 640 });
      await p.mouse.up(); await p.waitForTimeout(150);
      const want = await p.evaluate(([a, b2, c, d]) => rab.view.boxSelect(a, b2, c, d).sort((x, y) => x - y), [bx0 - cv.x, by0 - cv.y, bx1 - cv.x, by1 - cv.y]);
      const got = await p.evaluate(() => rab.st.sels.slice().sort((x, y) => x - y));
      check('box select picks every visible body the box touches; list shows them selected', got.length > 1 && got.join() === want.join() && await p.evaluate(s => s.every(i => document.querySelector(`#bodies tr[data-row="${i}"]`)?.classList.contains('sel') || rab.st.bodies[i].group), got), `${got} vs ${want}`);
      check('Select mode does not rotate the view', JSON.stringify(az) === JSON.stringify(await p.evaluate(() => rab.view.state?.()?.camera?.azimuth)));
      await shot('3d-box-select-result.png', { x: 0, y: 30, width: 1440, height: 640 });
      const nb = got.length;
      if (process.env.DBG) await p.evaluate(() => { window.__ev = []; const c = document.querySelector('#view canvas'); for (const t of ['pointerdown', 'pointerup']) c.addEventListener(t, e => window.__ev.push(t + ':' + e.ctrlKey + ':' + e.button), true); });
      await p.keyboard.down('Control'); await p.mouse.move(bx0, by0); await p.mouse.down(); await p.mouse.move(bx1, by1, { steps: 6 }); await p.mouse.up(); await p.keyboard.up('Control'); await p.waitForTimeout(100);
      if (process.env.DBG) console.log(await p.evaluate(() => ({ ev: window.__ev, st: document.querySelector('#status').textContent })));
      check('Ctrl + box removes', await p.evaluate(() => rab.st.sels.length === 0), String(await p.evaluate(() => rab.st.sels.length)));
      await p.keyboard.down('Shift'); await p.mouse.move(bx0, by0); await p.mouse.down(); await p.mouse.move(bx1, by1, { steps: 6 }); await p.mouse.up(); await p.keyboard.up('Shift'); await p.waitForTimeout(100);
      check('Shift + box adds', await p.evaluate(() => rab.st.sels.length) === nb);
      // click picks one body
      const hit = await p.evaluate(() => { const c = document.querySelector('#view canvas').getBoundingClientRect(); for (let y = 0.2; y < 0.8; y += 0.05) for (let x = 0.3; x < 0.7; x += 0.04) { const l = rab.view.boxSelect(c.width * x - 1, c.height * y - 1, c.width * x + 1, c.height * y + 1); if (l.length) return { x: c.left + c.width * x, y: c.top + c.height * y }; } return null; });
      if (hit) { await p.mouse.click(hit.x, hit.y); await p.waitForTimeout(100); check('click in Select mode selects one body', await p.evaluate(() => rab.st.sels.length === 1)); }
      // role and material for the whole selection from the list
      await desel(); await p.click(`${await row('Tip seal (renamed)')} .n`); await p.click(`${await row('Orbiting scroll')} .n`, { modifiers: ['Control'] });
      await setMat('Orbiting scroll', 'steel');
      check('material set on one selected entry applies to the selection', await p.evaluate(() => ['Tip seal (renamed)', 'Orbiting scroll'].every(n => rab.st.bodies.find(b => b.name === n).mat === 'steel')));
      await p.click('[data-mode="rotate"]');
      check('Rotate on again', await p.evaluate(() => rab.view.mode() === 'rotate'));
      // ---- role hints and the dropdown screenshot (rendered as a list, because native menus do not show in screenshots) ----
      await desel();
      // a native dropdown menu does not appear in screenshots, so the same select is shown open as a list box for the shot
      await p.evaluate(() => { document.querySelector('#partswrap').scrollTop = 0; const s = document.querySelector('#bodies tr.ent select[data-role]'); s.size = 13; s.classList.add('shotopen'); s.style.height = 'auto'; s.style.maxHeight = 'none'; s.style.overflow = 'hidden'; s.style.backgroundImage = 'none'; s.style.padding = '2px 4px'; s.style.position = 'relative'; s.style.zIndex = '9'; });
      await shotAround('role-dropdown-sections-and-labels.png', ['#bodies tr.ent select.shotopen', '#bodies thead'], 8);
      await p.evaluate(() => { const s = document.querySelector('#bodies select.shotopen'); s.size = 0; s.removeAttribute('style'); s.classList.remove('shotopen'); });
      await p.evaluate(() => { document.querySelector('#howto').open = true; document.querySelector('#howto').scrollIntoView(); });
      await shot('help-role-hints-with-swatches.png', '#howto');
      await p.evaluate(() => { document.querySelector('#howto').open = false; });
      check('role hints list has a colour swatch per role', await p.evaluate(() => document.querySelectorAll('#howbody .howroles li .sw').length >= 9));
      // ---- guide + rotor balance result ----
      await p.click('#startbal'); await p.click('#reqgo'); await p.waitForTimeout(150);
      check('guide starts on the rotor flow (no choice, no Boundary)', /step 1 of 6/.test(await p.textContent('#guide')) && !/Boundary|single counterweight/i.test(await p.textContent('#guide')));
      await noCrescent('guide open');
      for (let k = 0; k < 6 && await vis('#gnext') && !(await p.isDisabled('#gnext')); k++) { await p.click('#gnext'); await p.waitForTimeout(80); await noCrescent('guide step ' + (k + 2)); }
      if (await vis('#gskip')) await p.click('#gskip');
      await p.evaluate(() => document.querySelector('#rotgen').scrollIntoView());
      if (!(await p.isDisabled('#rotgen'))) {
        await p.click('#rotgen'); await p.waitForFunction(() => !!rab.rotor.result(), null, { timeout: LOAD_MS });
        const o = await p.evaluate(() => { const o = rab.rotor.result().out; return { k: Object.keys(o.pieces).filter(k => o.pieces[k]), sep: o.targets.sep }; });
        check('rotor balance generates the three pieces', o.k.length === 3, JSON.stringify(o));
        check('readout names the "Swinglink counterweight"', /Swinglink counterweight/.test(await p.textContent('#rotorsec')));
        await noCrescent('rotor result');
      } else check('rotor balance generate available after the roles', false, await p.textContent('#rotorsec'));
      // ---- L-a10-1 swap rename + session save / reload ----
      await p.evaluate(() => { const a = rab.st.bodies.find(b => b.name === 'Magnet 1'), c = rab.st.bodies.find(b => b.name === 'Magnet 2'); a.name = 'tmp-swap'; c.name = 'Magnet 1'; a.name = 'Magnet 2'; });
      const [sd] = await Promise.all([p.waitForEvent('download'), p.click('#save')]);
      const sess = JSON.parse(fs.readFileSync(await sd.path(), 'utf8'));
      check('Save writes version 0.2.0-alpha.11 and no generated piece', sess.version === '0.2.0-alpha.11' && !sess.generated);
      const sp = path.join(os.tmpdir(), `rab-a11-session-${name}.json`); fs.writeFileSync(sp, JSON.stringify(sess));
      await p.reload(); await load(); await p.setInputFiles('#file', sp); await p.waitForTimeout(1200);
      const sw2 = await p.evaluate(() => ({ m1: rab.st.bodies.find(b => b.name === 'Magnet 1')?.origName, m2: rab.st.bodies.find(b => b.name === 'Magnet 2')?.origName, roles: rab.st.bodies.filter(b => b.role).length }));
      check('L-a10-1: a swap-style rename survives the reload', sw2.m1 === 'Magnet 2' && sw2.m2 === 'Magnet 1', JSON.stringify(sw2));
      check('reload restores all 17 roles', sw2.roles === 17, JSON.stringify(sw2));
      const h2 = await p.evaluate(() => document.querySelector('#partswrap').getBoundingClientRect().height);
      check('the list height is remembered after a reload', Math.abs(h2 - h1) < 6, `${h1} → ${h2}`);
      // ---- older sessions: Part (blank) / Boundary / unticked Part / generated piece ----
      const old = JSON.parse(JSON.stringify(sess)); old.version = '0.2.0-alpha.10'; delete old.bodyVisibility;
      const ob = n => old.bodies.find(x => (x.orig || x.name) === n);
      ob('Crescent space').role = 'boundary'; ob('Rotor CW space B').role = ''; ob('Tip seal').role = ''; ob('Tip seal').on = false;
      old.generated = { name: 'Generated_CW', mesh: 'x' };
      const op = path.join(os.tmpdir(), `rab-a10-old-${name}.json`); fs.writeFileSync(op, JSON.stringify(old));
      await p.reload(); await load(); await p.setInputFiles('#file', op); await p.waitForTimeout(1200);
      const os2 = await p.evaluate(() => { const f = n => rab.st.bodies.find(b => (b.origName || b.name) === n); return { cres: f('Crescent space')?.role, b: f('Rotor CW space B')?.role, tip: f('Tip seal')?.role, gen: rab.st.bodies.some(b => b.generated), cards: document.querySelector('#cards').textContent }; });
      check('an alpha.10 session opens: Boundary and Part bodies come up blank, an unticked Part becomes Ignore', os2.cres === '' && os2.b === '' && os2.tip === 'ignore', JSON.stringify(os2).slice(0, 300));
      check('… with a note about the Boundary role and the bodies with no role', /Boundary role is no longer used/.test(os2.cards) && /no role/i.test(os2.cards), os2.cards.slice(0, 300));
      check('… blank roles lock Generate again', await p.isDisabled('#rotgen'));
      await noCrescent('older session');
      const csp = await p.evaluate(() => window.__csp);
      check('no CSP violations', !csp.length, csp.join('; '));
      check('no page errors', !errs.length, errs.join(' | '));
    } catch (e) { check('run completed', false, e.message.split('\n')[0]); }
    console.log(`\n== ${name} ==\n` + res.join('\n'));
    await b.close();
  }
  console.log(fail ? `\n${fail} FAILED` : '\nall passed');
  process.exit(fail ? 1 : 0);
})();
