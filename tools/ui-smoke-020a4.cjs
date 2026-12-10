// 0.2.0-alpha.4 fix-build UI smoke (Tester gate aa48991): M10 residual ± U and CAN'T RESOLVE (check mode), L12 invalid
// assembly CG / atomic restore, L15 long tasks (< 100 ms, Long Tasks observer).
// 0.2.0-alpha.11 removed the single-counterweight generator and Check containment; their checks are replaced:
// L15 during the Rotor balance Generate, M11 → the rotor-balance pieces fit their clearance spaces (no notes, full reach)
// and the containment controls are gone, L14 → the counterweights' inner diameter is the disc bore, L13 → a tampered
// older generated piece is not restored at all (note, nothing drawn). Fixtures: test/fixtures/scroll-hub.stp and
// test/fixtures/rotor-usecase.stp (made-up).
//   python3 -m http.server 8765 &   node tools/ui-smoke-020a4.cjs [url]      Env: BROWSERS=chromium  HEADED=1  PLAYWRIGHT=/path/to/playwright
const pw = require(process.env.PLAYWRIGHT || 'playwright'), path = require('path'), fs = require('fs'), os = require('os');
const VER = require('../version.json').version; // 0.2.0-alpha.11: the version under test comes from version.json
const url = process.argv[2] || 'http://localhost:8765/', FIX = path.join(__dirname, '../test/fixtures/scroll-hub.stp'), ROT = path.join(__dirname, '../test/fixtures/rotor-usecase.stp');
const MAP = { hub: ['Rotor core', 'Magnet 1', 'Magnet 2', 'Magnet 3', 'Magnet 4', 'Rivet 1', 'Rivet 2', 'Rivet 3', 'Rivet 4'], shaft: ['Driveshaft', 'Drive pin'], swing: ['Swinglink centre'], orbit: ['Orbiting scroll', 'Tip seal'], clrc: ['Crescent space'], clra: ['Rotor CW space A'], clrb: ['Rotor CW space B'] };
const LONG_MAX = +(process.env.LONG_MAX || 100);
(async () => {
  let fail = 0;
  for (const name of (process.env.BROWSERS || 'chromium').split(',')) {
    const b = await pw[name].launch({ headless: !process.env.HEADED }), ctx = await b.newContext({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
    await ctx.addInitScript(() => { window.__lt = []; try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lt.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true }); } catch (e) { window.__lt = null; } });
    const p = await ctx.newPage(), errs = [], res = [];
    // 0.2.0-alpha.8: these smokes drive the full control set, so open the folds (Hub static balance, Generate, Advanced, axis numbers, Pick in 3-D)
    await p.addInitScript(() => document.addEventListener('DOMContentLoaded', () => document.querySelectorAll('details.fold').forEach(d => { d.open = true; })));
    p.on('pageerror', e => errs.push(e.message));
    const check = (label, ok, info = '') => { res.push(`${ok ? 'ok ' : 'FAIL'} ${label}${info ? ' — ' + info : ''}`); if (!ok) fail++; };
    const idx = n => p.evaluate(n => rab.st.bodies.findIndex(b => b.name === n), n);
    const role = async (n, r) => p.selectOption(`select[data-role="${await idx(n)}"]`, r);
    const commit = async (sel, v) => { await p.fill(sel, String(v)); await p.press(sel, 'Enter'); await p.locator(sel).blur(); };
    const load = async files => { await p.evaluate(() => document.querySelector('#status').textContent = ''); await p.setInputFiles('#file', files); await p.waitForFunction(() => /bodies ·|Session loaded|failed|nothing changed/.test(document.querySelector('#status').textContent), null, { timeout: 240000 }); };
    const verdict = () => p.waitForFunction(() => { const v = document.querySelector('#genverdict'); return v && v.dataset.v !== 'pending'; }, null, { timeout: 60000 });
    // long tasks that started after the last mark (entries are delivered asynchronously, so earlier ones are filtered by start time)
    const lt = async () => p.evaluate(() => { const t0 = window.__ltMark ?? 0, a = window.__lt && window.__lt.filter(([s]) => s >= t0).map(([, d]) => d); window.__lt = []; window.__ltMark = performance.now(); return a ? { max: Math.max(0, ...a), n: a.length, sum: a.reduce((s, x) => s + x, 0) } : null; });
    const txt = s => p.evaluate(s => document.querySelector(s)?.textContent ?? null, s);
    try {
      await p.goto(url); await load(FIX);
      check('version (version.json, alpha.11: ' + VER + ') in the header', (await p.textContent('#ver')).trim() === VER);
      // ---- M10: check mode with an existing counterweight (alpha.11: was the generated piece) ----
      await role('hub', 'hub'); await role('boundary', 'ignore'); await role('scroll', 'ignore'); await role('pin', 'ignore'); await role('cw', 'cw');
      await commit('#pine', 6); await commit('#pinang', 90); await p.selectOption('#load', 'b' + await idx('scroll'));
      await p.waitForFunction(() => /^± \d/.test(document.querySelector('#residu')?.textContent || ''), null, { timeout: 60000 }).catch(() => {});
      const ru = await txt('#residu'); check('M10: check-mode residual shown with ± U', /^± \d/.test(ru || ''), `${await txt('#resid0')} ${ru}`);
      const R = +(await txt('#resid0')), U = +(ru || '± 0').slice(2);
      await p.selectOption('#tolk', 'gmm'); await commit('#tolv', R);
      const cv = await p.evaluate(() => { const v = document.querySelector('#verdict'); return { t: v?.textContent, cls: v?.className, all: document.querySelector('#checkout').textContent }; });
      check("M10: check mode, tol = |R| (within ± U) → CAN'T RESOLVE with residual ± U and a finer-mesh / looser-tolerance hint", U > 0 && /CAN.T RESOLVE/.test(cv.t) && /unres/.test(cv.cls) && /exceeds tolerance resolution/.test(cv.all) && /finer|looser/.test(cv.all), `R ${R} U ${U}: ${cv.t}`);
      await commit('#tolv', Math.max(1e-6, R - 3 * U - 1e-3)); check('M10: tol below |R| − U → FAIL', /FAIL/.test(await txt('#verdict')), await txt('#verdict'));
      await commit('#tolv', R + 3 * U + 1); check('M10: tol above |R| + U → PASS', /PASS/.test(await txt('#verdict')), await txt('#verdict'));
      // ---- M11 / L14 / L15 replacements: Rotor balance ----
      check('alpha.11: the single-counterweight generator and Check containment are gone (#gen, #genout, #contain)', !(await p.$('#gen')) && !(await p.$('#genout')) && !(await p.$('#contain')));
      const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-exp="json"]')]);
      const sess = JSON.parse(fs.readFileSync(await dl.path(), 'utf8')), tmp = n => path.join(os.tmpdir(), `rab-020a4-${n}.json`);
      await p.reload(); await load(ROT);
      for (const [r, ns] of Object.entries(MAP)) await p.evaluate(([r, ns]) => rab.parts.setRoles(ns.map(n => rab.st.bodies.findIndex(b => b.name === n)), r, r), [r, ns]);
      await p.evaluate(() => rab.view.renderLoop(false)); await lt();
      await p.evaluate(() => document.querySelector('#rotgen').scrollIntoView()); await p.click('#rotgen');
      await p.waitForFunction(() => !!rab.rotor.result()?.out, null, { timeout: 240000 }); await p.waitForTimeout(300);
      const L = await lt(); await p.evaluate(() => rab.view.renderLoop(true));
      check(`L15 (replacement): long tasks during the Rotor balance Generate < ${LONG_MAX} ms (worker; render loop paused)`, L && L.max < LONG_MAX, JSON.stringify(L));
      const ro = await p.evaluate(() => { const o = rab.rotor.result().out; return { notes: o.notes, reach: o.reach, k: Object.keys(o.pieces).filter(k => o.pieces[k]), rinA: o.pieces.a?.s.rin, rinB: o.pieces.b?.s.rin }; });
      check('M11 (replacement): every piece fits its clearance space (three pieces, no notes, full reach)', ro.k.length === 3 && !ro.notes.length && ro.reach === 1, JSON.stringify(ro));
      check('L14 (replacement): the counterweights sit on the disc bore (inner Ø 14 mm)', Math.abs(2 * ro.rinA - 14) < 1e-6 && Math.abs(2 * ro.rinB - 14) < 1e-6, JSON.stringify(ro));
      // ---- L13 replacement: a tampered older generated piece is not restored at all ----
      const bad = JSON.parse(JSON.stringify(sess)); bad.version = '0.2.0-alpha.10'; bad.generated = { name: 'Generated CW', mesh: { pos: 'AAAA', idx: 'AAAA' }, meta: { contained: true, outsideBoundary: 0, maxOut: 0 } };
      fs.writeFileSync(tmp('moved'), JSON.stringify(bad));
      await p.reload(); await load(FIX); await p.evaluate(() => rab.view.renderLoop(false)); await lt(); await load(tmp('moved')); await p.waitForTimeout(300); const L2 = await lt(); await p.evaluate(() => rab.view.renderLoop(true));
      const m2 = await p.evaluate(() => ({ gen: rab.st.bodies.some(b => b.generated), cards: document.querySelector('#cards').textContent, red: rab.view.outsideCount?.() ?? 0 }));
      check('L13 (replacement): a tampered older generated piece is not restored (note shown, nothing drawn)', !m2.gen && /generated piece from the older single-counterweight path is no longer used/.test(m2.cards) && !m2.red, JSON.stringify(m2).slice(0, 200));
      check(`L15: long tasks during session restore < ${LONG_MAX} ms`, L2 && L2.max < LONG_MAX, JSON.stringify(L2));
      // L12: the good session again, then one with an invalid assembly CG → note, nothing half-applied
      fs.writeFileSync(tmp('good'), JSON.stringify(sess)); await load(tmp('good'));
      check('good session restores (roles, check-mode PASS)', await p.evaluate(() => rab.st.bodies.find(b => b.name === 'cw').role === 'cw') && /PASS/.test(await txt('#verdict') || ''), await txt('#verdict'));
      const before = await p.evaluate(() => JSON.stringify({ r: rab.st.bodies.map(b => b.role || ''), n: rab.st.bodies.length }));
      const cg = JSON.parse(JSON.stringify(sess)); cg.assemblyCG = { c: ['x', null, {}], mass: -5, bodies: 'all' }; fs.writeFileSync(tmp('cg'), JSON.stringify(cg));
      await load(tmp('cg'));
      const after = await p.evaluate(() => JSON.stringify({ r: rab.st.bodies.map(b => b.role || ''), n: rab.st.bodies.length }));
      check('L12: invalid assembly CG rejected with a note, the rest restored consistently', /invalid assembly CG ignored/.test(await txt('#cards')) && after === before && /Session loaded/.test(await txt('#status')), after);
      await load(path.join(__dirname, '../test/fixtures/malicious-session.json'));
      check('L12: malicious fixture never leaves a half-applied state (loads cleanly or changes nothing)', /Session loaded|nothing changed|previous state restored/.test(await txt('#status')), await txt('#status'));
    } catch (e) { check('run', false, e.stack); }
    check('no page errors', !errs.length, errs.join(' | '));
    console.log(`--- ${name}\n` + res.join('\n'));
    await b.close();
  }
  console.log(fail ? `${fail} FAILED` : 'all passed'); process.exit(fail ? 1 : 0);
})();
