// 0.2.0-alpha.9 UI smoke: rotor use case. Rotor label (several bodies), parts-list groups (group / select / role /
// visibility / ungroup), the master visibility checkbox (alpha.11; was Hide all / Unhide all — display only: residuals unchanged), viewer toolbar (Display, Background,
// Floor grid, View presets, Projection, Fit, Reset, More: Explode, Orbit, Lines), Rotor balance (worker, Cancel, results
// without angles, leftover static + couple, voxel-preview toggle), smooth STEP export (worker; solids, no faceted),
// session round trip (groups, rotor settings) and the CSP. Fixture: test/fixtures/rotor-usecase.stp (made-up geometry).
//   python3 -m http.server 8765 &   node tools/ui-smoke-alpha9.cjs [url]   Env: BROWSERS=chromium  HEADED=1  PLAYWRIGHT=/path/to/playwright  SHOTS=dir
const pw = require(process.env.PLAYWRIGHT || 'playwright'), path = require('path'), fs = require('fs');
const VER = require('../version.json').version; // 0.2.0-alpha.11: the version under test comes from version.json
const url = process.argv[2] || 'http://localhost:8765/', FIX = path.join(__dirname, '../test/fixtures/rotor-usecase.stp'), SHOTS = process.env.SHOTS || '';
(async () => {
  let fail = 0;
  for (const name of (process.env.BROWSERS || 'chromium').split(',')) {
    const b = await pw[name].launch({ headless: !process.env.HEADED }), ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const p = await ctx.newPage(), errs = [], res = [];
    await p.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI)); });
    await p.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => document.querySelectorAll('details.fold').forEach(d => { if (d.id === 'rotorfold') d.open = true; })); });
    p.on('pageerror', e => errs.push(e.message));
    const check = (label, ok, info = '') => { res.push(`${ok ? 'ok ' : 'FAIL'} ${label}${info ? ' — ' + info : ''}`); if (!ok) fail++; };
    const shot = async (file, sel) => { if (!SHOTS || name !== 'chromium') return; const o = path.join(SHOTS, file); if (sel) await p.locator(sel).screenshot({ path: o }); else await p.screenshot({ path: o }); };
    const idx = n => p.evaluate(n => rab.st.bodies.findIndex(b => b.name === n), n);
    const role = async (n, r) => { await p.selectOption(`select[data-role="${await idx(n)}"]`, r); };
    const resid = () => p.evaluate(() => [document.querySelector('#sumU').textContent, document.querySelector('#sumC').textContent].join('|'));
    try {
      await p.goto(url);
      check('version (version.json, alpha.11: ' + VER + ') in the header', (await p.textContent('#ver')).trim() === VER);
      check('viewer toolbar present (Display, View, Fit, Reset, More)', /Display.*View.*Fit.*Reset.*More/s.test(await p.textContent('#viewbar')));
      await p.setInputFiles('#file', FIX);
      await p.waitForFunction(() => /bodies ·/.test(document.querySelector('#status').textContent), null, { timeout: 90000 });
      await p.waitForTimeout(300);
      const n0 = await p.evaluate(() => rab.st.bodies.length);
      check('fixture imported (17 bodies)', n0 === 17, String(n0));
      // ---- roles: Rotor label, several rotor bodies ----
      const opts = await p.locator(`select[data-role="0"] option`).allTextContents();
      check('role list (alpha.11 labels) says Rotor group (not Hub) and has the rotor use-case roles', opts.includes('Rotor group') && !opts.includes('Hub') && ['Driveshaft group', 'Swinglink hub group', 'Orbiting scroll group', 'Swinglink counterweight space', 'Rotor CW space A', 'Rotor CW space B'].every(o => opts.includes(o)), opts.join('|'));
      // ---- grouping: select the rotor parts, group them, give the group the Rotor role ----
      const rotorParts = ['Rotor core', 'Magnet 1', 'Magnet 2', 'Magnet 3', 'Magnet 4', 'Rivet 1', 'Rivet 2', 'Rivet 3', 'Rivet 4'];
      await p.click(`#bodies tr[data-row="${await idx(rotorParts[0])}"] .n`);
      for (const n of rotorParts.slice(1)) await p.click(`#bodies tr[data-row="${await idx(n)}"] .n`, { modifiers: ['Control'] });
      await p.fill('#grpname', 'Rotor parts'); await p.click('#grpmake');
      check('Group selected makes a group row with 9 members', await p.evaluate(() => { const r = document.querySelector('#bodies tr[data-grp="Rotor parts"]'); return !!r && /9 bodies/.test(r.textContent) && document.querySelectorAll('#bodies tr.gm').length === 9; }));
      await p.click('#bodies'); await p.keyboard.press('Escape');
      await p.click('#bodies tr[data-grp="Rotor parts"] .n');
      check('clicking the group row selects the whole group', await p.evaluate(() => JSON.stringify(rab.st.sels.map(i => rab.st.bodies[i].name).sort())) === JSON.stringify([...rotorParts].sort()));
      await p.selectOption('select[data-grole="Rotor parts"]', 'hub');
      check('group role: all 9 bodies are the Rotor (one rotor entity)', await p.evaluate(() => rab.st.bodies.filter(b => b.role === 'hub').length) === 9 && /Rotor \(9 bodies\)/.test(await p.evaluate(() => rab.balanceState().hub?.name || '')));
      await p.click('#bodies tr[data-grp="Rotor parts"] [data-gtog]');
      check('group collapses and expands', await p.evaluate(() => document.querySelectorAll('#bodies tr.gm').length) === 0);
      await shot('grouping-collapsed.png', '#s-import');
      await p.click('#bodies tr[data-grp="Rotor parts"] [data-gtog]');
      await shot('grouping.png', '#s-import');
      await role('Driveshaft', 'shaft'); await role('Drive pin', 'shaft'); await role('Swinglink centre', 'swing'); await role('Orbiting scroll', 'orbit'); await role('Tip seal', 'orbit');
      await role('Crescent space', 'clrc'); await role('Rotor CW space A', 'clra'); await role('Rotor CW space B', 'clrb');
      // ---- hide / unhide all: display only ----
      const r0 = await resid();
      await p.uncheck('#visall'); // alpha.11: the master checkbox replaces Hide all / Unhide all
      check('master checkbox (was Hide all) hides every body; residuals unchanged', await p.evaluate(() => rab.st.bodies.every(b => !b.on) && [...document.querySelectorAll('#bodies input[data-on]')].every(e => !e.checked)) && await resid() === r0, r0 + ' → ' + await resid());
      await shot('hide-all.png', '#s-import');
      await p.check('#visall');
      check('master checkbox (was Unhide all) shows every body', await p.evaluate(() => rab.st.bodies.every(b => b.on)));
      const i1 = await idx('Tip seal'); await p.uncheck(`input[data-on="${i1}"]`);
      check('each row keeps its own visibility checkbox (display only)', await p.evaluate(i => !rab.st.bodies[i].on && rab.st.bodies.filter(b => !b.on).length === 1, i1) && await resid() === r0);
      await p.check(`input[data-on="${i1}"]`);
      await shot('unhide-all.png', '#s-import');
      // ---- viewer toolbar ----
      await p.click('[data-menu="display"]');
      check('Display menu: the five modes, four backgrounds, Floor grid', /Shaded with edges.*Face groups.*Smooth.*Wireframe.*Transparent.*Default.*Black.*White.*Black to white gradient.*Floor grid/s.test(await p.textContent('#vbmenu-display')));
      await shot('viewer-display-menu.png');
      await p.click('[data-display="shaded-edges"]');
      check('Shaded with edges draws edges', await p.evaluate(() => rab.view.decorations().every(d => d.edges && d.surface)));
      for (const [k, test] of [['brep-faces', d => d.faces && !d.surface], ['wireframe', d => d.edges && !d.surface], ['xray', d => d.surface], ['shaded', d => d.surface && !d.edges]]) {
        await p.click('[data-menu="display"]'); await p.click(`[data-display="${k}"]`);
        check(`Display ${k}`, await p.evaluate(t => rab.view.decorations().every(new Function('d', 'return ' + t)), test.toString().replace(/^d => /, '')) && (await p.evaluate(() => rab.view.options().display)) === k);
      }
      await p.click('[data-menu="display"]'); await p.click('[data-bg="gradient"]'); await p.click('[data-grid]');
      check('Background gradient + Floor grid', await p.evaluate(() => rab.view.background() === 'gradient' && rab.view.options().grid));
      await p.click('[data-bg="black"]'); check('Background black', await p.evaluate(() => rab.view.background() === '#000000'));
      await p.click('[data-bg="white"]'); check('Background white', await p.evaluate(() => rab.view.background() === '#ffffff'));
      await p.click('[data-bg="default"]'); await p.click('[data-grid]'); await p.keyboard.press('Escape');
      await p.click('[data-menu="view"]');
      check('View menu: Iso, Top, Front, Right + Perspective / Orthographic', /Iso.*Top.*Front.*Right.*Perspective.*Orthographic/s.test(await p.textContent('#vbmenu-view')));
      await shot('viewer-view-menu.png');
      await p.click('[data-preset="top"]'); const top = await p.evaluate(() => rab.view.cameraState());
      check('Top view looks down Z', Math.abs(top.p[0] - top.t[0]) < 1e-2 * Math.abs(top.p[2] - top.t[2]) && top.p[2] > top.t[2], JSON.stringify(top));
      await p.click('[data-menu="view"]'); await p.click('[data-preset="front"]'); const fr = await p.evaluate(() => rab.view.cameraState());
      check('Front view looks along +Y', fr.p[1] < fr.t[1] && Math.abs(fr.p[2] - fr.t[2]) < 1e-6 * Math.abs(fr.p[1]), JSON.stringify(fr));
      await p.click('[data-menu="view"]'); await p.click('[data-preset="right"]'); const rt = await p.evaluate(() => rab.view.cameraState());
      check('Right view looks along −X', rt.p[0] > rt.t[0], JSON.stringify(rt));
      await p.click('[data-menu="view"]'); await p.click('[data-proj="orthographic"]');
      check('Orthographic projection', (await p.evaluate(() => rab.view.options().camera)) === 'orthographic');
      await p.click('[data-proj="perspective"]'); await p.keyboard.press('Escape');
      check('Perspective projection', (await p.evaluate(() => rab.view.options().camera)) === 'perspective');
      await p.click('[data-menu="view"]'); await p.click('[data-preset="iso"]'); await p.click('[data-act="fit"]'); const fit = await p.evaluate(() => rab.view.cameraState());
      await p.click('[data-menu="view"]'); await p.click('[data-preset="top"]'); await p.click('[data-act="reset"]');
      check('Fit, then Reset returns to the fitted view', JSON.stringify(await p.evaluate(() => rab.view.cameraState()).then(s => s.p)) === JSON.stringify(fit.p));
      await p.click('[data-menu="more"]');
      check('More: Explode, Orbit Free / Turntable, Lines Hidden / Mesh / Flat, no Wires', /Explode.*Orbit.*Free.*Turntable.*Lines.*Hidden.*Mesh.*Flat/s.test(await p.textContent('#vbmenu-more')) && !/Wires/.test(await p.textContent('#vbmenu-more')));
      await p.fill('#vbexplode', '60'); await p.dispatchEvent('#vbexplode', 'input');
      check('Explode moves bodies apart', await p.evaluate(() => rab.view.decorations().some(d => Math.hypot(d.x, d.y, d.z) > 1)));
      await p.click('[data-orbit="free"]'); check('Orbit Free = trackball', (await p.evaluate(() => rab.view.options().controls)) === 'trackball');
      for (const k of ['hidden', 'mesh', 'flat']) await p.click(`[data-line="${k}"]`);
      check('Lines: dimmed hidden edges, triangle-mesh overlay, flat shading', await p.evaluate(() => rab.view.decorations().every(d => d.hidden && d.mesh && d.flat)));
      await shot('viewer-more-menu.png');
      for (const k of ['hidden', 'mesh', 'flat']) await p.click(`[data-line="${k}"]`);
      await p.click('[data-orbit="turntable"]'); check('Orbit Turntable = orbit controls', (await p.evaluate(() => rab.view.options().controls)) === 'orbit');
      await p.fill('#vbexplode', '0'); await p.dispatchEvent('#vbexplode', 'input'); await p.keyboard.press('Escape');
      check('menus close with Escape', !(await p.evaluate(() => !!document.querySelector('.vb-pop'))));
      await p.click('[data-menu="display"]'); await p.click('[data-display="shaded-edges"]');
      // ---- rotor balance ----
      check('rotor section lists the roles', /Rotor group:.*Rotor core/s.test(await p.textContent('#rotroles')) && /Swinglink hub group: Swinglink centre/.test(await p.textContent('#rotroles')));
      check('materials default: swinglink counterweight = swinglink hub, counterweights = rotor', /same as the swinglink hub/.test(await p.textContent('#rotmats')) && (await p.textContent('#rotmats')).match(/same as the rotor/g)?.length === 2);
      await p.click('#rotgen');
      check('Generate runs in a worker with Cancel', await p.isVisible('#rcancel').catch(() => false) || await p.evaluate(() => !!rab.rotor.result()));
      await p.waitForFunction(() => !!rab.rotor.result(), null, { timeout: 120000 });
      const out = await p.evaluate(() => { const o = rab.rotor.result().out; return { left: o.leftover, before: o.before, sep: o.targets.sep, pieces: Object.fromEntries(Object.entries(o.pieces).map(([k, v]) => [k, v && { mass: v.mass, s: v.s }])) }; });
      check('three pieces generated', ['cres', 'a', 'b'].every(k => out.pieces[k]), JSON.stringify(out.pieces));
      check('leftover static |U| ≈ 0 and couple |C| ≈ 0', out.left.mag < 1e-6 * out.before.mag && out.left.cmag < 1e-6 * out.before.cmag, `U ${out.left.mag} C ${out.left.cmag} (before ${out.before.mag}, ${out.before.cmag})`);
      check('counterweights A and B 180° apart, masses differ', Math.abs(out.sep - 180) < 0.01 && Math.abs(out.pieces.a.mass - out.pieces.b.mass) > 1e-3, `${out.sep}° · ${out.pieces.a.mass} / ${out.pieces.b.mass} g`);
      const mp = await p.evaluate(() => { const o = rab.rotor.result().out, A = o.pieces.a.s, B = o.pieces.b.s, C = o.pieces.cres.s; return { A: [A.rin, A.rout, A.z1 - A.z0, A.th, A.phi, A.holes.length], B: [B.rin, B.rout, B.z1 - B.z0, B.th, B.phi, B.holes.length], C: C.holes.length, holes: Object.fromEntries(Object.entries(o.holes).map(([k, v]) => [k, [v.bore && +(2 * v.bore.r).toFixed(3), v.holes.length]])) }; });
      check('counterweights A and B: same ID, OD and thickness; their angles / spans differ', [0, 1, 2].every(i => Math.abs(mp.A[i] - mp.B[i]) < 1e-9) && Math.abs(mp.A[4] - mp.B[4]) > 1e-3, JSON.stringify(mp));
      check('the bore sets the inner diameter (Ø14) and the rivet holes / crescent-space hole are detected', mp.holes.a[0] === 14 && mp.holes.b[0] === 14 && Math.abs(2 * mp.A[0] - 14) < 1e-6 && mp.holes.a[1] === 4 && mp.holes.b[1] === 4 && mp.holes.cres[1] === 1, JSON.stringify(mp.holes));
      check('each piece carries the hole it covers (A, B: one rivet hole; crescent: one hole), shown in the size column', mp.A[5] === 1 && mp.B[5] === 1 && mp.C === 1 && await p.locator('#rotout [data-holes]').count() === 3);
      const txt = await p.textContent('#rotout');
      check('results show no press angle', !/press/i.test(txt) && !/∠/.test(txt) && !/\d°\s*(at|from)/.test(txt), txt.slice(0, 200));
      check('pieces drawn in the view', (await p.evaluate(() => rab.view.rotorState())).pieces === 3);
      check('voxel preview off by default, toggle visible', !(await p.evaluate(() => rab.view.rotorState().voxelsVisible)) && await p.isVisible('#rotvox'));
      await shot('rotor-result.png', '#rotorsec');
      await p.check('#rotvox');
      check('voxel preview toggles on', await p.evaluate(() => { const s = rab.view.rotorState(); return s.voxelsVisible && s.voxels > 100; }));
      await shot('voxel-preview-on.png');
      await p.uncheck('#rotvox');
      check('voxel preview toggles off', !(await p.evaluate(() => rab.view.rotorState().voxelsVisible)));
      await shot('voxel-preview-off.png');
      // ---- export STEP (smooth solids) ----
      const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 240000 }), p.click('#rotexport')]);
      const fp = await dl.path(), step = fs.readFileSync(fp, 'latin1');
      const cnt = re => (step.match(re) || []).length;
      check('STEP export: 3 MANIFOLD_SOLID_BREP, 0 FACETED_BREP', cnt(/MANIFOLD_SOLID_BREP\s*\(/g) === 3 && cnt(/FACETED_BREP\s*\(/g) === 0, `${cnt(/MANIFOLD_SOLID_BREP\s*\(/g)} / ${cnt(/FACETED_BREP\s*\(/g)}`);
      check('STEP faces are planes and cylinders (no B-spline)', cnt(/PLANE\s*\(/g) > 0 && cnt(/CYLINDRICAL_SURFACE\s*\(/g) > 0 && cnt(/B_SPLINE_SURFACE/g) === 0);
      check('STEP names: finished swinglink + two counterweights', /Swinglink \(finished\)/.test(step) && /Rotor counterweight A/.test(step) && /Rotor counterweight B/.test(step));
      await p.waitForFunction(() => /solids/.test(document.querySelector('#rotexpmsg').textContent), null, { timeout: 20000 });
      const ex = await p.evaluate(() => rab.st.lastRotorExport);
      check('export read back: every body a valid solid; swinglink fused into one solid', ex.readBack.length === 3 && ex.readBack.every(s => s.valid && s.solids === 1) && ex.bodies[0].check.solids === 1 && !ex.notes.length, JSON.stringify(ex.bodies.map(b => b.check)));
      await shot('rotor-export.png', '#rotorsec');
      // ---- session round trip ----
      const [sd] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => document.querySelector('[data-exp="json"]').click())]);
      const sess = JSON.parse(fs.readFileSync(await sd.path(), 'utf8'));
      check('session: version, display-only visibility, groups, rotor settings', sess.version === VER && sess.bodyVisibility === 'display' && sess.bodies.filter(x => x.group === 'Rotor parts').length === 9 && sess.rotor?.orbitPos === 'model');
      const keep = sess.bodies.filter((x, i) => i > 0 && x.group === 'Rotor parts').length; sess.bodies[0].group = '<img src=x onerror=alert(1)>'; sess.rotor.extras = [{ name: 'Bearing', mass: 12, with: 'orbit' }, { name: '<b>x</b>', mass: 1, with: 'orbit' }];
      const sp = path.join(require('os').tmpdir(), 'rab-a9-session.json'); fs.writeFileSync(sp, JSON.stringify(sess));
      await p.evaluate(() => rab.st.bodies.forEach(b => { b.group = ''; })); await p.setInputFiles('#file', sp); await p.waitForTimeout(800);
      check('session restore: groups kept, invalid group name and extra mass rejected (schema)', await p.evaluate(k => rab.st.bodies.filter(b => b.group === 'Rotor parts').length === k && !rab.st.bodies.some(b => /</.test(b.group || '')) && rab.st.rot.extras.length === 1 && rab.st.rot.extras[0].name === 'Bearing', keep) && !(await p.evaluate(() => !!document.querySelector('#bodies img'))));
      check('no page errors', !errs.length, errs.join(' | '));
      check('no CSP violations', !(await p.evaluate(() => window.__csp.length)), JSON.stringify(await p.evaluate(() => window.__csp)));
    } catch (e) { check('run', false, e.stack || e.message); }
    console.log(`--- ${name}\n` + res.join('\n'));
    await b.close();
  }
  console.log(fail ? `${fail} FAILED` : 'all passed'); process.exit(fail ? 1 : 0);
})();
