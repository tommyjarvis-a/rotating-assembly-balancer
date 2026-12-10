// 0.2.0-alpha.10 UI smoke: parts-list organisation (tree indent, drag reorder incl. from a column sort, rename body and
// group, add to / remove from a group, remove part), known mass (group in kg, part in lb), Save in the header (session:
// order, names, groups, known masses, removed parts, CG reference) and its reload, an older session without the new
// fields, Undo / Redo for each kind of edit, the CG reference point (snap filter end point / arc centre / mid point,
// hover highlight, readout relative to the point, back to the WCS origin), the axis point pick with the same snap, the
// face hover highlight, the visible "Hub" wording, and the CSP. Fixture: test/fixtures/rotor-usecase.stp (made-up).
//   python3 -m http.server 8765 &   node tools/ui-smoke-alpha10.cjs [url]   Env: BROWSERS=chromium  HEADED=1  PLAYWRIGHT=/path/to/playwright  SHOTS=dir
const pw = require(process.env.PLAYWRIGHT || 'playwright'), path = require('path'), fs = require('fs'), os = require('os');
const VER = require('../version.json').version; // 0.2.0-alpha.11: the version under test comes from version.json
const url = process.argv[2] || 'http://localhost:8765/', FIX = path.join(__dirname, '../test/fixtures/rotor-usecase.stp'), SHOTS = process.env.SHOTS || '';
(async () => {
  let fail = 0;
  for (const name of (process.env.BROWSERS || 'chromium').split(',')) {
    const b = await pw[name].launch({ headless: !process.env.HEADED }), ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const p = await ctx.newPage(), errs = [], res = [];
    await p.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI)); });
    p.on('pageerror', e => errs.push(e.message));
    const check = (label, ok, info = '') => { res.push(`${ok ? 'ok ' : 'FAIL'} ${label}${info ? ' — ' + info : ''}`); if (!ok) fail++; };
    const shot = async (file, clip) => { if (!SHOTS || name !== 'chromium') return; const o = path.join(SHOTS, file); if (typeof clip === 'string') await p.locator(clip).screenshot({ path: o }); else await p.screenshot({ path: o, ...(clip ? { clip } : {}) }); };
    const vis = sel => p.evaluate(sel => { const e = document.querySelector(sel); return !!e && !e.hidden && !!e.offsetParent; }, sel);
    const panel = { x: 0, y: 38, width: 480, height: 640 };
    const idx = n => p.evaluate(n => rab.st.bodies.findIndex(b => b.name === n), n);
    const row = async n => `#bodies tr[data-row="${await idx(n)}"]`;
    const grp = g => `#bodies tr[data-grp="${g}"]`;
    const names = () => p.evaluate(() => rab.st.order.map(i => rab.st.bodies[i].name));
    const hist = () => p.evaluate(() => rab.parts.hist());
    const undo = () => p.click('#hundo'), redo = () => p.click('#hredo');
    const desel = async () => { await p.click('#bodies'); await p.keyboard.press('Escape'); };
    const load = async () => { await p.setInputFiles('#file', FIX); await p.waitForFunction(() => /bodies ·/.test(document.querySelector('#status').textContent), null, { timeout: 90000 }); await p.waitForTimeout(300); };
    // alpha.11 entries are two lines (about 80 px) and the list scrolls at 460 px: for a drag, show the whole list in a tall window
    // so that neither end has to scroll mid-drag, then put the window and list back
    const drag = async (from, to, y) => {
      await p.setViewportSize({ width: 1440, height: 2600 }); await p.evaluate(() => { const w = document.querySelector('.partswrap'); w.style.maxHeight = 'none'; w.style.height = 'auto'; }); await p.waitForTimeout(150);
      await p.locator(from).dragTo(p.locator(to), { sourcePosition: { x: 60, y: 9 }, targetPosition: { x: 60, y } }); await p.waitForTimeout(200);
      await p.evaluate(() => { const w = document.querySelector('.partswrap'); w.style.maxHeight = ''; w.style.height = ''; }); await p.setViewportSize({ width: 1440, height: 900 }); await p.waitForTimeout(100);
    };
    const rmPart = async n => { await p.click(`${await row(n)} .ib`); await p.click('.pop:not([hidden]) .imenu [data-act="delete"]'); await p.waitForTimeout(120); };
    const gmass = g => p.evaluate(g => rab.st.bodies.filter(b => b.group === g).reduce((a, b) => a + b.sign * b.vol.m * b.rho * 1e-6, 0), g);
    try {
      await p.goto(url);
      check('version (version.json, alpha.11: ' + VER + ') in the header', (await p.textContent('#ver')).trim() === VER);
      check('Save, Undo and Redo are in the header (Undo / Redo disabled at start)', await p.evaluate(() => { const s = document.querySelector('header #save'); return !!s && s.textContent.trim() === 'Save' && document.querySelector('header #hundo').disabled && document.querySelector('header #hredo').disabled; }));
      await load();
      check('fixture imported (17 bodies)', (await p.evaluate(() => rab.st.bodies.length)) === 17);
      check('list says manual order and drag to reorder', /manual order · drag rows to reorder/.test(await p.textContent('#sortcap')));
      // ---- group the rotor parts (as in alpha.9) ----
      const rotorParts = ['Rotor core', 'Magnet 1', 'Magnet 2', 'Magnet 3', 'Magnet 4', 'Rivet 1', 'Rivet 2', 'Rivet 3', 'Rivet 4'];
      await p.click(`${await row(rotorParts[0])} .n`);
      for (const n of rotorParts.slice(1)) await p.click(`${await row(n)} .n`, { modifiers: ['Control'] });
      await p.fill('#grpname', 'Rotor parts'); await p.click('#grpmake');
      const ind = await p.evaluate(() => { const td = document.querySelector('#bodies tr.gm td:nth-child(2)'), cs = getComputedStyle(td), g = getComputedStyle(td, '::before'); return { pad: parseFloat(cs.paddingLeft), guide: g.borderLeftStyle, last: document.querySelectorAll('#bodies tr.gm-last').length }; });
      check('grouped rows indented ≥ 28 px under a tree guide line (last member marked)', ind.pad >= 28 && ind.guide === 'solid' && ind.last === 1, JSON.stringify(ind));
      check('grouping is undoable', (await hist()).undo === 'group Rotor parts');
      await desel();
      await shot('01-parts-list-tree-indent.png', panel);
      // ---- drag to reorder ----
      const before = await names();
      await drag(await row('Tip seal'), await row('Driveshaft'), 2);
      let after = await names();
      check('drag a row: Tip seal moves to the top (manual order)', after[0] === 'Tip seal' && after.length === 17 && after.slice(1).join() === before.filter(n => n !== 'Tip seal').join(), after.slice(0, 3).join());
      await shot('02-drag-reorder-result.png', panel);
      await drag(await row('Drive pin'), grp('Rotor parts'), 40);
      check('drag onto the middle of the group row adds the body to the group', await p.evaluate(() => rab.st.bodies.find(b => b.name === 'Drive pin').group === 'Rotor parts'));
      await drag(await row('Drive pin'), await row('Swinglink centre'), 60);
      check('drag a member onto an ungrouped row takes it out; the group keeps 9', await p.evaluate(() => !rab.st.bodies.find(b => b.name === 'Drive pin').group && rab.st.bodies.filter(b => b.group === 'Rotor parts').length === 9));
      await p.click('#bodies [data-sort="mass"]'); await p.waitForTimeout(100);
      const sorted = await names();
      await drag(await row('Orbiting scroll'), await row(sorted[0]), 2);
      after = await names();
      check('with a column sort on, a drag switches to manual order (that order, plus the move)', (await p.evaluate(() => rab.st.ui.sort)) === null && after[0] === 'Orbiting scroll' && /manual order/.test(await p.textContent('#sortcap')), after.slice(0, 3).join());
      await undo(); check('Undo puts the sort-switch drag back', (await names())[0] !== 'Orbiting scroll');
      await undo(); await undo(); await undo();
      check('Undo ×4: back to the order after grouping', (await names()).join() === before.join(), (await names()).slice(0, 3).join());
      await redo(); check('Redo re-applies the first drag', (await names())[0] === 'Tip seal');
      await undo();
      await p.click(`${await row('Driveshaft')} .n`); await p.keyboard.press('Alt+ArrowDown'); await p.waitForTimeout(100);
      check('Alt+↓ moves the selected row down one place', (await names()).indexOf('Driveshaft') === before.indexOf('Driveshaft') + 1, (await names()).slice(0, 3).join());
      await undo();
      // ---- rename a body (double-click) and a group (button) ----
      await desel();
      await p.dblclick(`${await row('Swinglink centre')} .n`);
      check('double-click opens an inline name box', await p.locator('#bodies input.rn').count() === 1);
      await p.fill('#bodies input.rn', 'Swing link hub (renamed)'); await shot('03-rename-inline.png', panel); await p.keyboard.press('Enter');
      check('body renamed; its import name is kept as the identity', await p.evaluate(() => { const b = rab.st.bodies.find(x => x.name === 'Swing link hub (renamed)'); return !!b && b.origName === 'Swinglink centre'; }));
      await p.dblclick(`${await row('Orbiting scroll')} .n`); await p.fill('#bodies input.rn', 'Driveshaft'); await p.keyboard.press('Enter');
      check('a duplicate name is refused', (await idx('Orbiting scroll')) >= 0 && /already called/.test(await p.textContent('#status')));
      await p.dblclick(`${await row('Tip seal')} .n`); await p.fill('#bodies input.rn', 'nope'); await p.keyboard.press('Escape');
      check('Esc cancels a rename', (await idx('Tip seal')) >= 0 && (await idx('nope')) < 0);
      await p.click(`${grp('Rotor parts')} .ib`); await p.click('.pop:not([hidden]) .imenu [data-act="grename"]'); await p.waitForTimeout(80); await p.fill('#bodies input.rn', 'Rotor stack'); await p.keyboard.press('Enter');
      check('group renamed from its i menu (Rename; alpha.11 replacement for the Rename button; members follow)', await p.evaluate(() => rab.st.bodies.filter(b => b.group === 'Rotor stack').length === 9 && !rab.st.bodies.some(b => b.group === 'Rotor parts')));
      // ---- add to / remove from an existing group ----
      await p.click(`${await row('Drive pin')} .n`); await p.selectOption('#grpto', 'Rotor stack');
      check('Add to group adds the selected body; the group grows to 10', await p.evaluate(() => rab.st.bodies.filter(b => b.group === 'Rotor stack').length === 10 && rab.st.bodies.find(b => b.name === 'Drive pin').group === 'Rotor stack'));
      await shot('04-group-add-member.png', panel);
      await p.click(`${await row('Rivet 4')} .n`); await p.click('#grpout');
      check('Remove from group takes out only the selected body; the rest stays grouped', await p.evaluate(() => !rab.st.bodies.find(b => b.name === 'Rivet 4').group && rab.st.bodies.filter(b => b.group === 'Rotor stack').length === 9));
      await shot('05-group-remove-member.png', panel);
      await undo(); check('Undo Remove from group', await p.evaluate(() => rab.st.bodies.find(b => b.name === 'Rivet 4').group === 'Rotor stack'));
      await undo(); check('Undo Add to group', await p.evaluate(() => !rab.st.bodies.find(b => b.name === 'Drive pin').group));
      await undo(); check('Undo group rename', await p.evaluate(() => rab.st.bodies.filter(b => b.group === 'Rotor parts').length === 9));
      await redo(); check('Redo group rename', await p.evaluate(() => rab.st.bodies.filter(b => b.group === 'Rotor stack').length === 9));
      // ---- remove a part ----
      const uBefore = await p.textContent('#sumU');
      await p.click(`${await row('Tip seal')} .n`); await shot('06a-remove-part-selected.png', panel); await rmPart('Tip seal');
      check('Remove part: out of the list and the view (16 bodies, 16 meshes)', await p.evaluate(() => rab.st.bodies.length === 16 && !rab.st.bodies.some(b => b.name === 'Tip seal') && rab.view.highlighted().length === 16 && !document.querySelector('#bodies').textContent.includes('Tip seal')));
      check('removing a part changes the residuals (not the same as hiding)', (await p.textContent('#sumU')) !== uBefore);
      await shot('06b-remove-part-done.png', panel);
      await undo();
      check('Undo puts the removed part back (list, view, residuals)', await p.evaluate(() => rab.st.bodies.length === 17 && rab.st.bodies.some(b => b.name === 'Tip seal') && rab.view.highlighted().length === 17) && (await p.textContent('#sumU')) === uBefore);
      await redo(); check('Redo removes it again', (await p.evaluate(() => rab.st.bodies.length)) === 16);
      await p.click(`${await row('Rivet 1')} .n`); await p.keyboard.press('Delete');
      check('Delete key removes the selected part', (await p.evaluate(() => rab.st.bodies.length)) === 15);
      await undo(); await undo();
      check('Undo ×2: both parts back', (await p.evaluate(() => rab.st.bodies.length)) === 17);
      // ---- known mass ----
      await p.selectOption(`${grp('Rotor stack')} select[data-gmat]`, 'known-edit');
      check('group Material → Known mass… opens the kg / lb popup for the whole group (replaces the known-mass bar)', await p.evaluate(() => { const m = document.querySelector('#matpop'); return !m.hidden && /Known mass/.test(m.textContent); }));
      await p.fill('#mpval', '0.32'); await p.selectOption('#mpunit', 'kg'); await p.click('#mpok'); await p.waitForTimeout(80);
      const gm = await p.evaluate(() => { const m = rab.st.bodies.filter(b => b.group === 'Rotor stack'); return { mass: m.reduce((a, b) => a + b.sign * b.vol.m * b.rho * 1e-6, 0), rho: [...new Set(m.map(b => b.rho))], src: [...new Set(m.map(b => b.src))] }; });
      check('group known mass 0.32 kg → one average density on the members, group mass 320 g', Math.abs(gm.mass - 320) < 1e-6 && gm.rho.length === 1 && gm.src.join() === 'known mass', JSON.stringify(gm));
      check('group row shows the known mass', /0\.32 kg/.test(await p.textContent(grp('Rotor stack'))));
      await shot('07-known-mass-group.png', panel);
      await p.selectOption(`${await row('Driveshaft')} select[data-mat]`, 'known-edit'); await p.fill('#mpval', '0.25'); await p.selectOption('#mpunit', 'lb'); await p.click('#mpok'); await p.waitForTimeout(80);
      check('part known mass 0.25 lb = 113.398 g', await p.evaluate(() => { const b = rab.st.bodies.find(x => x.name === 'Driveshaft'); return Math.abs(b.sign * b.vol.m * b.rho * 1e-6 - 0.25 * 453.59237) < 1e-6 && b.src === 'known mass'; }));
      await undo(); check('Undo known mass (part): density back', await p.evaluate(() => rab.st.bodies.find(x => x.name === 'Driveshaft').rho === 7850));
      await redo();
      await p.click(`${await row('Rivet 2')} .n`); await p.click('#grpout');
      check('a member leaving the group: the known group mass is re-spread over the rest (still 320 g)', Math.abs(await gmass('Rotor stack') - 320) < 1e-6);
      await undo();
      // ---- CG reference point with snapping ----
      await p.click(`${grp('Rotor stack')} .n`); await p.click('#calcg');
      const cg0 = await p.evaluate(() => rab.st.cg.c);
      // only the Rotor core visible, seen from the top (hidden bodies are not picked)
      await p.uncheck('#visall'); await p.check(`${await row('Rotor core')} input[data-on]`);
      await p.evaluate(() => rab.view.preset('top')); await p.waitForTimeout(200);
      await p.click('[data-pick="cgref"]');
      check('snap filter shows while picking a point (end point, arc centre, mid point, surface point)', await p.evaluate(() => !document.querySelector('#snapbar').hidden && ['end', 'arc', 'mid', 'surface'].every(k => document.querySelector(`#snapbar [data-snap="${k}"]`)?.checked)));
      const target = await p.evaluate(() => {
        const i = rab.st.bodies.findIndex(b => b.name === 'Rotor core'), E = rab.parts.edges(i), out = [];
        for (const c of E.chains) if (c.circle) out.push({ c: c.circle.c, q: [c.xyz[0], c.xyz[1], c.xyz[2]], r: c.circle.r });
        out.sort((a, b) => b.q[2] - a.q[2] || b.r - a.r); return out;
      });
      let hovered = null;
      for (const t of target) {
        for (const f of [1.04, 0.96, 1.08, 0.92, 1.0]) {
          const q = t.q.map((v, k) => k === 2 ? v : t.c[k] + (v - t.c[k]) * f);
          const [x, y] = await p.evaluate(q => rab.view.project(q), q); await p.mouse.move(x, y); await p.waitForTimeout(120);
          const s = await p.evaluate(() => rab.view.snapState());
          if (s.mark && s.kind === 'arc' && Math.hypot(...s.p.map((v, k) => v - t.c[k])) < 1e-3) { hovered = { t, x, y, s }; break; }
        }
        if (hovered) break;
      }
      check('hover near a circular edge highlights the edge and marks its arc centre', !!hovered && hovered.s.edge && /Arc centre/.test(hovered.s.text), JSON.stringify(hovered?.s));
      await shot('08-snap-arc-centre-hover.png');
      if (hovered) {
        await p.uncheck('#snapbar [data-snap="arc"]'); await p.mouse.move(hovered.x + 1, hovered.y); await p.waitForTimeout(150);
        const s2 = await p.evaluate(() => rab.view.snapState());
        check('unticking Arc centre: the same spot no longer snaps to the centre', s2.kind !== 'arc', JSON.stringify(s2));
        await shot('09-snap-filter-no-arc.png');
        await p.check('#snapbar [data-snap="arc"]'); await p.mouse.move(hovered.x, hovered.y); await p.waitForTimeout(150);
        await p.mouse.click(hovered.x, hovered.y); await p.waitForTimeout(150);
        const ref = await p.evaluate(() => rab.st.cgRef);
        check('click sets the CG reference to the arc centre', !!ref && Math.hypot(...ref.p.map((v, k) => v - hovered.t.c[k])) < 1e-3 && ref.kind === 'arc', JSON.stringify(ref));
        const shown = await p.evaluate(() => ['#cgx', '#cgy', '#cgz'].map(s => +document.querySelector(s).textContent));
        check('CG readout is relative to the reference point and says so', shown.every((v, k) => Math.abs(v - (cg0[k] - ref.p[k])) < 2e-3 * Math.max(1, Math.abs(cg0[k] - ref.p[k]))) && /relative to the CG reference/.test(await p.textContent('#cgout')) && /CG reference: .*arc centre/.test(await p.textContent('#cgrefline')), JSON.stringify({ shown, cg0, ref: ref?.p }));
        check('the reference point is drawn in the view', await p.evaluate(() => rab.view.hasCgRef()));
        await shot('10-cg-relative-readout.png', panel);
        await undo(); check('Undo CG reference → WCS origin', (await p.evaluate(() => rab.st.cgRef)) === null && /WCS origin/.test(await p.textContent('#cgrefline')));
        await redo(); check('Redo CG reference', !!(await p.evaluate(() => rab.st.cgRef)));
      }
      const endT = await p.evaluate(() => { for (const n of ['Rotor CW space A', 'Crescent space', 'Magnet 1']) { const i = rab.st.bodies.findIndex(b => b.name === n), E = rab.parts.edges(i), c = E.chains.find(c => c.ends.length && !c.circle && c.len > 3); if (c) return { n, mid: c.mid, a: c.ends[0], b: c.ends[1] }; } return null; });
      check('straight B-rep edges have end and mid points', !!endT, JSON.stringify(endT));
      if (endT) {
        const se = await p.evaluate(({ n, a, b }) => { const i = rab.st.bodies.findIndex(x => x.name === n), q = a.map((v, k) => v + (b[k] - v) * 0.02); return rab.parts.snapHit({ body: i, point: q, off: [0, 0, 0], px: 0.2 }); }, endT);
        const sm = await p.evaluate(({ n, mid, a }) => { const i = rab.st.bodies.findIndex(x => x.name === n), q = mid.map((v, k) => v + (a[k] - v) * 0.01); return rab.parts.snapHit({ body: i, point: q, off: [0, 0, 0], px: 0.2 }); }, endT);
        check('near an edge end → End point; near the middle of a straight edge → Mid point', se?.kind === 'end' && sm?.kind === 'mid', `${se?.kind} ${sm?.kind}`);
      }
      if (!(await p.evaluate(() => rab.st.cgRef))) await p.evaluate(() => { rab.st.cgRef = { p: [1, 2, 3], kind: 'typed', label: 'test point' }; document.querySelector('#cgrefclear').disabled = false; });
      await p.click('#cgrefclear');
      check('Use WCS origin returns the readout to the absolute origin', (await p.evaluate(() => rab.st.cgRef)) === null && /from WCS origin \(0, 0, 0\)/.test(await p.textContent('#cgout')) && !(await p.evaluate(() => rab.view.hasCgRef())));
      // ---- axis point pick uses the same snap ----
      await p.click('#pickbtn'); await p.click('[data-pick="pt"]');
      check('axis point pick shows the snap filter', await p.evaluate(() => !document.querySelector('#snapbar').hidden && /axis point/.test(document.querySelector('#snapfor').textContent)));
      if (hovered) {
        await p.mouse.move(hovered.x, hovered.y); await p.waitForTimeout(150); await shot('11-axis-point-snap-hover.png');
        await p.mouse.click(hovered.x, hovered.y); await p.waitForTimeout(150);
        const ax = await p.evaluate(() => rab.st.axis);
        check('axis point snaps to the arc centre (direction kept)', Math.hypot(...ax.p.map((v, k) => v - hovered.t.c[k])) < 1e-3 && ax.d.join() === '0,0,1', JSON.stringify(ax));
      }
      await p.click('[data-pick="cyl"]'); if (hovered) { await p.mouse.move(hovered.x, hovered.y + 3); await p.waitForTimeout(150); }
      check('face picks highlight the B-rep face under the pointer', await p.evaluate(() => rab.view.snapState().face));
      await shot('12-face-hover-highlight.png');
      await p.keyboard.press('Escape'); await p.check('#visall');
      check('Esc stops picking and clears the hover marks', await p.evaluate(() => !rab.st.pick && !rab.view.snapState().mark && !rab.view.snapState().face && document.querySelector('#snapbar').hidden));
      // ---- Save ----
      await rmPart('Tip seal');
      await p.click(`${grp('Rotor stack')} .n`); await p.click('[data-pick="cgref"]');
      if (hovered) { await p.uncheck('#visall'); await p.check(`${await row('Rotor core')} input[data-on]`); await p.mouse.move(hovered.x, hovered.y); await p.waitForTimeout(150); await p.mouse.click(hovered.x, hovered.y); await p.waitForTimeout(150); await p.check('#visall'); }
      await drag(await row('Orbiting scroll'), await row('Driveshaft'), 2);
      const orderSaved = await names();
      await shot('13-header-save-undo-redo.png', { x: 0, y: 0, width: 760, height: 38 });
      check('Undo button names the edit it will undo', /Undo: move Orbiting scroll/.test(await p.getAttribute('#hundo', 'title')));
      const [sd] = await Promise.all([p.waitForEvent('download'), p.click('#save')]);
      const sess = JSON.parse(fs.readFileSync(await sd.path(), 'utf8'));
      const ren = sess.bodies.find(x => x.name === 'Swing link hub (renamed)');
      check('Save writes the session: version, renamed body with its import name, groups, known masses', sess.version === VER && ren?.orig === 'Swinglink centre' && sess.bodies.filter(x => x.group === 'Rotor stack').length === 9 && sess.list.groups['Rotor stack'].known.value === 0.32 && sess.bodies.find(x => x.name === 'Driveshaft').known.unit === 'lb', JSON.stringify(sess.list?.groups));
      check('Save writes the list order, the removed part and the CG reference', sess.list.order.length === 16 && sess.bodies[sess.list.order[0]].name === 'Orbiting scroll' && sess.list.removed.length === 1 && sess.list.removed[0].name === 'Tip seal' && (!hovered || sess.cgRef?.kind === 'arc'), JSON.stringify({ o: sess.list.order.slice(0, 3), r: sess.list.removed.map(x => x.name), c: sess.cgRef }));
      const sp = path.join(os.tmpdir(), 'rab-a10-session.json'); fs.writeFileSync(sp, JSON.stringify(sess));
      await p.reload(); await load();
      await p.setInputFiles('#file', sp); await p.waitForTimeout(1000);
      const st2 = await p.evaluate(() => ({ n: rab.st.bodies.length, order: rab.st.order.map(i => rab.st.bodies[i].name), ren: rab.st.bodies.find(b => b.name === 'Swing link hub (renamed)')?.origName, grp: rab.st.bodies.filter(b => b.group === 'Rotor stack').length, gk: rab.st.groupKnown['Rotor stack']?.known, ds: rab.st.bodies.find(b => b.name === 'Driveshaft')?.known, ref: rab.st.cgRef, tip: rab.st.bodies.some(b => b.name === 'Tip seal'), view: rab.view.highlighted().length }));
      check('reload: the session restores names, groups, known masses, order, removed part and CG reference', st2.n === 16 && st2.view === 16 && !st2.tip && st2.ren === 'Swinglink centre' && st2.grp === 9 && st2.gk?.value === 0.32 && st2.ds?.unit === 'lb' && st2.order.join() === orderSaved.join() && (!hovered || st2.ref?.kind === 'arc'), JSON.stringify(st2));
      check('reload: the group mass is the known mass', Math.abs(await gmass('Rotor stack') - 320) < 1e-6);
      check('a session load starts a fresh Undo history', !(await hist()).undo);
      const old = JSON.parse(JSON.stringify(sess)); delete old.list; delete old.cgRef; old.version = '0.2.0-alpha.9';
      for (const x of old.bodies) { if (x.orig) { x.name = x.orig; delete x.orig; } delete x.known; if (x.src === 'known mass') x.src = 'user'; }
      const op = path.join(os.tmpdir(), 'rab-a9-old-session.json'); fs.writeFileSync(op, JSON.stringify(old));
      await p.reload(); await load(); await p.setInputFiles('#file', op); await p.waitForTimeout(1000);
      check('an alpha.9-style session still loads (groups, densities; no list fields)', await p.evaluate(() => rab.st.bodies.length === 17 && rab.st.bodies.filter(b => b.group === 'Rotor stack').length === 9 && rab.st.cgRef === null && /Session loaded/.test(document.querySelector('#status').textContent)));
      const bad = JSON.parse(JSON.stringify(sess)); bad.bodies[0].orig = bad.bodies[0].name; bad.bodies[0].name = 'x\u0007y'; bad.bodies[1].known = { value: -3, unit: 'kg' }; bad.cgRef = { p: [1, 'a', 3] }; bad.list.groups['<b>'] = { known: { value: 1, unit: 'kg' } };
      const bp = path.join(os.tmpdir(), 'rab-a10-bad.json'); fs.writeFileSync(bp, JSON.stringify(bad));
      await p.reload(); await load(); await p.setInputFiles('#file', bp); await p.waitForTimeout(1000);
      check('schema: a bad name, known mass, CG reference and group key are ignored with a note', await p.evaluate(() => !rab.st.bodies.some(b => /\u0007/.test(b.name)) && rab.st.cgRef === null && !rab.st.groupKnown['<b>'] && /invalid/.test(document.querySelector('#cards').textContent)));
      // ---- walkthrough additions: guided setup, role labels, Rotor CW space labels, static balance readout ----
      await p.reload(); await load();
      const guideText = () => p.evaluate(() => document.querySelector('#guide').textContent.replace(/\s+/g, ' '));
      const gsel = async n => { const i = await idx(n); await p.click(`#bodies tr[data-row="${i}"] .n`); };
      const rolesNow = () => p.evaluate(() => rab.st.bodies.map(b => b.name + ':' + (b.role || '')).filter(x => !/:$/.test(x)).join());
      await p.click('#bodies tr[data-row="3"] .n'); // an unrelated body is selected when Start Balance is pressed
      await p.click('#startbal'); await p.click('#reqgo'); await p.waitForTimeout(100);
      // alpha.11: no choice of path any more (the single-counterweight guide was removed); replacement: it opens on step 1 of 6
      check('guide opens on step 1 of 6 (no choice of path) with nothing selected (no unrelated body)', await p.evaluate(() => rab.st.sel === -1 && !rab.st.sels.length && !document.querySelector('#bodies tr.sel, #bodies tr.selected')) && /step 1 of 6/.test(await guideText()) && !(await p.$('#gpath-rotor')) && !(await p.$('#gpath-single')) && await vis('#gskip'));
      await shot('14a-guide-step1.png', panel);
      check('rotor-balance guide step 1: Rotor group + Driveshaft group; "Set as rotor group" is primary, no "Add as counterweight"', /Which parts are the rotor group and the driveshaft group/.test(await guideText()) && await p.evaluate(() => document.querySelector('[data-g="rotor"]').classList.contains('primary') && !document.querySelector('[data-g="cw"]')));
      await gsel('Rotor core'); await p.click('[data-g="rotor"]'); await gsel('Drive pin'); await p.click('[data-g="role"][data-r="shaft"]');
      check('step 1 assigns Rotor group and Driveshaft group through the real role selects', /Rotor core:hub/.test(await rolesNow()) && /Drive pin:shaft/.test(await rolesNow()), await rolesNow());
      await shot('14b-guide-rotor-balance-step1.png', panel);
      await p.click('#gnext');
      check('step 2: Swinglink hub group and Orbiting scroll group are needed', /step 2 of 6/.test(await guideText()) && await p.isDisabled('#gnext') && /Add to swinglink hub group/.test(await guideText()));
      await gsel('Swinglink centre'); await p.click('[data-g="role"][data-r="swing"]'); await gsel('Orbiting scroll'); await p.click('[data-g="role"][data-r="orbit"]');
      check('step 2 assigns Swinglink hub group and Orbiting scroll group; Next enabled', /Swinglink centre:swing/.test(await rolesNow()) && /Orbiting scroll:orbit/.test(await rolesNow()) && !(await p.isDisabled('#gnext')));
      await p.click('#gnext');
      check('step 3: clearance spaces need exactly one body each (disabled with nothing selected)', /step 3 of 6/.test(await guideText()) && await p.isDisabled('[data-g="role"][data-r="clrc"]') && await p.isDisabled('#gnext'));
      await gsel('Rivet 1'); await p.click('[data-g="role"][data-r="clrc"]'); await gsel('Rivet 2'); await p.click('[data-g="role"][data-r="clra"]'); await gsel('Rivet 3'); await p.click('[data-g="role"][data-r="clrb"]');
      check('step 3 sets Swinglink counterweight space, Rotor CW space A and B (one body each)', /Rivet 1:clrc/.test(await rolesNow()) && /Rivet 2:clra/.test(await rolesNow()) && /Rivet 3:clrb/.test(await rolesNow()) && !(await p.isDisabled('#gnext')));
      await shot('14c-guide-rotor-cw-spaces.png', panel);
      await p.click('#gnext');
      const pinTxt = await guideText();
      check('step 4 drive pin: picked as a cylindrical face; the Drive pin body belongs in the Driveshaft group; no pin role', /step 4 of 6/.test(pinTxt) && /cylindrical face/.test(pinTxt) && /Drive pin body itself belongs in the Driveshaft group/.test(pinTxt) && /no separate drive-pin role/.test(pinTxt));
      await p.click('[data-g="pinnone"]'); await p.click('#gnext');
      check('step 5 spin axis', /step 5 of 6/.test(await guideText()) && /spin about/.test(await guideText()));
      await p.click('[data-g="ax"][data-m="preset"]'); await p.click('#gnext');
      const rs = await guideText();
      check('step 6: summary of the rotor-balance roles (new labels), no Boundary asked for, button opens Rotor balance', /step 6 of 6/.test(rs) && /Swinglink hub group/.test(rs) && /Rotor CW space A/.test(rs) && /Every body has a role/.test(rs) && !/Boundary/.test(await p.textContent('#guide .g-sum')) && /Open Rotor balance/.test(rs) && !(await p.isDisabled('#gnext')));
      await p.click('#gnext');
      check('"Open Rotor balance" ends the guide and opens the Rotor balance section', !(await vis('#guide')) && await p.evaluate(() => document.getElementById('rotorfold').open));
      // alpha.11 replacement for the single-counterweight path check: it is gone, and Skip from step 1 ends the guide
      await p.click('#startbal'); await p.click('#reqgo'); await p.waitForTimeout(100);
      check('no single-counterweight path: restarting opens step 1 of 6 again, with no Back', /step 1 of 6/.test(await guideText()) && !(await p.$('#gpath-single')) && !(await p.$('#gback')));
      await p.click('#gskip'); check('Skip guide works from step 1', !(await vis('#guide')));
      // role dropdown: every alpha.11 label present, in sections, and the chosen label shown in full in the closed select
      const lab = await p.evaluate(() => {
        const sel = document.querySelector('#bodies select[data-role]');
        return { opts: [...sel.options].map(o => o.textContent), groups: [...sel.querySelectorAll('optgroup')].map(g => g.label) };
      });
      const want = ['Rotor group', 'Driveshaft group', 'Swinglink hub group', 'Orbiting scroll group', 'Existing counterweight group', 'Swinglink counterweight space', 'Rotor CW space A', 'Rotor CW space B', 'Ignore'];
      check('role dropdown has the full alpha.11 labels in the Groups / Clearance spaces / Other sections', want.every(x => lab.opts.includes(x)) && lab.groups.join() === 'Groups,Clearance spaces,Other' && !lab.opts.includes('Part') && !lab.opts.includes('Boundary'), JSON.stringify(lab));
      const closed = await p.evaluate(() => {
        const names = rab.st.bodies.map(b => b.name), cv = document.createElement('canvas').getContext('2d');
        return ['Swinglink centre', 'Rivet 2', 'Rivet 3', 'Orbiting scroll'].map(n => { const s = document.querySelector(`select[data-role="${names.indexOf(n)}"]`), cs = getComputedStyle(s); cv.font = `${cs.fontSize} ${cs.fontFamily}`; const t = s.selectedOptions[0].textContent; return { n, t, need: cv.measureText(t).width, room: s.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) }; });
      });
      check('the closed role select shows Swinglink hub group / Rotor CW space A / B / Orbiting scroll group in full (no cut-off)', closed.every(c => c.need <= c.room + 0.5) && closed.map(c => c.t).join() === 'Swinglink hub group,Rotor CW space A,Rotor CW space B,Orbiting scroll group', JSON.stringify(closed));
      // Rotor static balance readout
      await p.evaluate(() => { document.getElementById('balancefold').open = true; });
      await p.check('#visall'); await p.waitForTimeout(200);
      const so = await p.evaluate(() => document.querySelector('#statout').innerText.replace(/\s+/g, ' '));
      check('static readout shows the rotor once (no "Rotor Rotor")', !/Rotor Rotor/i.test(so) && /Rotor core/.test(so), so.slice(0, 120));
      await p.evaluate(() => { const i = rab.st.bodies.findIndex(b => b.name === 'Rivet 4'), s = document.querySelector(`select[data-role="${i}"]`); s.value = 'hub'; s.dispatchEvent(new Event('change', { bubbles: true })); });
      await p.waitForTimeout(200);
      const so1 = await p.evaluate(() => document.querySelector('#statout').innerText.replace(/\s+/g, ' '));
      check('a several-body rotor group shows once with "(2 bodies)" (no doubled "Rotor")', /\(2 bodies\)/.test(so1) && !/Rotor Rotor|Rotor group Rotor/.test(so1), so1.slice(0, 120));
      // alpha.11: the Needed counterweight row was removed with the single-counterweight path; replacement: it is absent
      check('no "Needed counterweight" row in the static readout (removed in alpha.11)', !/Needed counterweight/.test(so) && !/older single-counterweight/.test(so));
      await shot('15-rotor-static-balance-readout.png', '#balancefold');
      await p.evaluate(() => { rab.st.bodies.forEach((b, i) => { const s = document.querySelector(`select[data-role="${i}"]`); if (['shaft', 'swing', 'orbit', 'clrc', 'clra', 'clrb'].includes(b.role)) { s.value = 'ignore'; s.dispatchEvent(new Event('change', { bubbles: true })); } }); });
      await p.waitForTimeout(200);
      const so2 = await p.evaluate(() => document.querySelector('#statout').innerText.replace(/\s+/g, ' '));
      check('without the other rotor-balance roles the readout still has no Needed counterweight and no doubled "Rotor"', !/Needed counterweight/.test(so2) && !/Rotor Rotor/.test(so2) && /Rotor/.test(so2), so2.slice(0, 160));
      check('no visible "Hub" left in the page text', await p.evaluate(() => !/\bHub\b/.test(document.body.innerText)));
      check('no page errors', !errs.length, errs.join(' | '));
      check('no CSP violations', !(await p.evaluate(() => window.__csp.length)), JSON.stringify(await p.evaluate(() => window.__csp)));
    } catch (e) { check('run', false, e.stack || e.message); }
    console.log(`--- ${name}\n` + res.join('\n'));
    await b.close();
  }
  console.log(fail ? `${fail} FAILED` : 'all passed'); process.exit(fail ? 1 : 0);
})();
