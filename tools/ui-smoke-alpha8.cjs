// 0.2.0-alpha.8 UI smoke: compact parts list (18 px rows, role + material side by side, header sort, ⓘ popover),
// spin axis / residual summary + "all numbers" popover, Start Balance (no auto-start), requirements popup
// (Continue / Cancel), the 5-step guide in order, "Skip guide — use all controls" on every step, boundary "region".
// Fixture: test/fixtures/scroll-hub.stp (bodies hub, boundary, scroll, pin).
//   python3 -m http.server 8765 &   node tools/ui-smoke-alpha8.cjs [url]      Env: BROWSERS=chromium  HEADED=1  PLAYWRIGHT=/path/to/playwright
const pw = require(process.env.PLAYWRIGHT || 'playwright'), path = require('path');
const url = process.argv[2] || 'http://localhost:8765/', FIX = path.join(__dirname, '../test/fixtures/scroll-hub.stp');
(async () => {
  let fail = 0;
  for (const name of (process.env.BROWSERS || 'chromium').split(',')) {
    const b = await pw[name].launch({ headless: !process.env.HEADED }), ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await ctx.newPage(), errs = [], res = [];
    await p.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI)); });
    p.on('pageerror', e => errs.push(e.message));
    const check = (label, ok, info = '') => { res.push(`${ok ? 'ok ' : 'FAIL'} ${label}${info ? ' — ' + info : ''}`); if (!ok) fail++; };
    const idx = n => p.evaluate(n => rab.st.bodies.findIndex(b => b.name === n), n);
    const load2 = async () => { await p.setInputFiles('#file', FIX); await p.waitForFunction(() => /bodies ·/.test(document.querySelector('#status').textContent), null, { timeout: 60000 }); await p.waitForTimeout(300); };
    const vis = sel => p.evaluate(s => { const e = document.querySelector(s); if (!e || e.hidden) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; }, sel);
    const names = () => p.evaluate(() => [...document.querySelectorAll('#bodies tr[data-row] .n')].map(e => e.textContent));
    const roles = () => p.evaluate(() => rab.st.bodies.map(b => b.role || ''));
    const pick = async n => { await p.click(`#bodies tr[data-row="${await idx(n)}"] .n`); };
    const gstep = () => p.evaluate(() => (document.querySelector('#guide .g-top span')?.textContent.match(/step (\d) of 5/) || [])[1] | 0);
    const gq = () => p.evaluate(() => document.querySelector('#guide .g-q')?.textContent || '');
    try {
      await p.goto(url);
      check('version 0.2.0-alpha.10 in the header', (await p.textContent('#ver')).trim() === '0.2.0-alpha.10');
      check('no Start Balance before import', !(await vis('#startbal')));
      await p.setInputFiles('#file', FIX);
      await p.waitForFunction(() => /bodies ·/.test(document.querySelector('#status').textContent), null, { timeout: 60000 });
      await p.waitForTimeout(300);
      // ---- post-import ----
      check('large Start Balance button after import', await vis('#startbal') && (await p.textContent('#startbal')).trim() === 'Start Balance' && (await p.evaluate(() => document.querySelector('#startbal').getBoundingClientRect().height)) >= 48);
      check('guide does not start by itself', !(await vis('#guide')) && !(await p.evaluate(() => document.querySelector('#guide').textContent.trim())));
      check('no reminder text beside the button', await p.evaluate(() => { const s = document.querySelector('#startbal'), n = s.nextElementSibling; return !n || n.id === 'guide' || n.hidden || !/set|remember|first/i.test(n.textContent); }));
      check('file chip names the file', /scroll-hub\.stp/.test(await p.textContent('#fcname')));
      check('file chip button is labelled "add bodies"', await vis('#fcreplace') && (await p.textContent('#fcreplace')).trim() === 'add bodies');
      {
        const before = await p.evaluate(() => rab.st.bodies.map(b => b.name));
        const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#fcreplace')]);
        await fc.setFiles(FIX);
        await p.waitForFunction(n => rab.st.bodies.length >= 2 * n, before.length, { timeout: 60000 });
        const after = await p.evaluate(() => rab.st.bodies.map(b => b.name));
        check('"add bodies" adds a second copy and renames only the added solids ("name #1")',
          after.length === 2 * before.length && JSON.stringify(after.slice(0, before.length)) === JSON.stringify(before) &&
          JSON.stringify(after.slice(before.length)) === JSON.stringify(before.map(n => n + ' #1')), JSON.stringify(before) + ' -> ' + JSON.stringify(after));
        await p.reload(); await load2();
      }
      check('drop zone hidden after import', !(await vis('#drop')));
      // ---- compact list ----
      const geo = await p.evaluate(() => { const r = document.querySelector('#bodies tbody tr'), rm = r.querySelector('.rmw'), [a, m] = rm.querySelectorAll('select'); return { h: r.getBoundingClientRect().height, dy: Math.abs(a.getBoundingClientRect().top - m.getBoundingClientRect().top), dx: m.getBoundingClientRect().left - a.getBoundingClientRect().right, cols: document.querySelectorAll('#bodies thead th').length }; });
      // alpha.10: Role is stacked above Material (full role labels), so a row is two lines (about 38 px) instead of one (18 px)
      check('rows compact (≤ 42 px: Role above Material, alpha.10)', geo.h <= 42 && geo.h >= 14, JSON.stringify(geo));
      check('role above material, both full width (alpha.10; was side by side)', geo.dy >= 10 && geo.dy < 24, JSON.stringify(geo));
      check('row details line not printed in the row', await p.evaluate(() => [...document.querySelectorAll('#bodies .src')].every(e => getComputedStyle(e).display === 'none')));
      const file = await names();
      await p.click('#bodies th[data-sort="name"]');
      let n = await names();
      check('sort by body name (A→Z)', JSON.stringify(n) === JSON.stringify([...file].sort((a, b) => a.localeCompare(b))), n.join());
      check('sort caption names the column', /sorted by\s*body name\s*↑/.test(await p.textContent('#sortcap')) && await p.getAttribute('#bodies th[data-sort="name"]', 'aria-sort') === 'ascending');
      await p.click('#bodies th[data-sort="name"]'); n = await names();
      check('second click reverses (Z→A)', JSON.stringify(n) === JSON.stringify([...file].sort((a, b) => b.localeCompare(a))), n.join());
      await p.click('#bodies th[data-sort="mass"]');
      const ms = await p.evaluate(() => rab.st.order.map(i => { const b = rab.st.bodies[i]; return b.vol.m * b.rho * 1e-6; }));
      check('sort by mass (heaviest first)', ms.every((v, i) => !i || ms[i - 1] >= v - 1e-12), ms.map(v => v.toFixed(3)).join());
      await p.click('#bodies th[data-sort="rho"]');
      const rh = await p.evaluate(() => rab.st.order.map(i => rab.st.bodies[i].rho));
      check('sort by density (highest first)', rh.every((v, i) => !i || rh[i - 1] >= v), rh.join());
      await p.click('#bodies th[data-sort="role"]');
      check('sort by role', /sorted by\s*role/.test(await p.textContent('#sortcap')));
      // ---- ⓘ popover ----
      const hi = await idx('hub');
      await p.hover(`button[data-info="${hi}"]`); await p.waitForTimeout(150);
      const pop = await p.evaluate(() => document.querySelector('#bodypop').textContent);
      check('ⓘ opens on hover with the details', await vis('#bodypop') && /hub/.test(pop) && /Volume/.test(pop) && /CoM uncertainty/.test(pop) && /Source line|Mesh/.test(pop), pop.slice(0, 120));
      await p.mouse.move(5, 890); await p.waitForTimeout(450);
      check('hover popover closes when the pointer leaves', !(await vis('#bodypop')));
      await p.click(`button[data-info="${hi}"]`); await p.mouse.move(5, 890); await p.waitForTimeout(450);
      check('click pins the popover', await vis('#bodypop'));
      await p.keyboard.press('Escape'); await p.waitForTimeout(50);
      check('Esc closes the popover', !(await vis('#bodypop')));
      check('ⓘ click does not change the selection', await p.evaluate(() => rab.st.sels.length) === 0);
      // ---- spin axis / residuals ----
      check('spin axis stays short (one line)', await p.evaluate(() => document.querySelector('#axline').getBoundingClientRect().height < 40) && !(await p.evaluate(() => document.querySelector('#axnums').open)), await p.textContent('#axline'));
      check('residual summary card', await vis('#residsum') && /g·mm/.test(await p.textContent('#residsum')));
      await p.click('#allnum'); await p.waitForTimeout(50);
      check('"all numbers" popover with the full residual table', await vis('#residpop') && (await p.textContent('#residpop #resid')).length > 20);
      await p.click('#residpop [data-popclose]'); await p.waitForTimeout(50);
      check('× closes it', !(await vis('#residpop')));
      // ---- requirements popup ----
      const r0 = await roles();
      await p.click('#startbal');
      const req = await p.evaluate(() => document.querySelector('#reqmodal').textContent);
      check('Start Balance opens the requirements popup', await vis('#reqmodal') && /Set the masses first/.test(req) && /Densities or masses/.test(req) && /Spin axis/i.test(req) && /hub|rotor/i.test(req) && /Boundary/i.test(req) && /drive pin/i.test(req), req.replace(/\s+/g, ' ').slice(0, 200));
      check('guide not started while the popup is open', !(await vis('#guide')));
      await p.click('#reqcancel');
      check('Cancel closes it and leaves the model as is', !(await vis('#reqmodal')) && !(await vis('#guide')) && JSON.stringify(await roles()) === JSON.stringify(r0) && (await p.textContent('#startbal')).trim() === 'Start Balance');
      await p.click('#startbal'); await p.keyboard.press('Escape');
      check('Esc closes the popup too', !(await vis('#reqmodal')) && !(await vis('#guide')));
      // ---- guide ----
      await p.click('#startbal'); await p.click('#reqgo'); await p.waitForTimeout(50);
      check('Continue opens the guide on the choice of path (alpha.10)', await vis('#guide') && /Rotor balance/.test(await p.textContent('#gpath-rotor')) && /Single counterweight/.test(await p.textContent('#gpath-single')) && !(await vis('#startbal')));
      await p.click('#gpath-single'); await p.waitForTimeout(50);
      check('the single-counterweight path starts the guide at step 1', await vis('#guide') && await gstep() === 1 && /rotor and the counterweights/.test(await gq()) && !(await vis('#startbal')));
      check('step 1: Skip guide link', /Skip guide — use all controls/.test(await p.textContent('#gskip')));
      check('step 1: Next disabled until a rotor is chosen', await p.isDisabled('#gnext'));
      await pick('hub'); await p.click('[data-g="rotor"]');
      await pick('scroll'); await p.click('[data-g="cw"]');
      const rr = await p.evaluate(() => rab.st.bodies.map(b => b.name + ':' + (b.role || '')).join());
      check('step 1 sets hub and counterweight through the real role selects', /hub:hub/.test(rr) && /scroll:cw/.test(rr) && await p.evaluate(() => document.querySelector(`select[data-role="${rab.st.bodies.findIndex(b => b.name === 'hub')}"]`).value) === 'hub', rr);
      check('step 1 chips', /hub/.test(await p.textContent('#guide .chip.hub')) && /scroll/.test(await p.textContent('#guide .chip.cw')));
      await p.click('#gnext');
      check('step 2 = drive pin', await gstep() === 2 && /drive pin/.test(await gq()) && await vis('#gskip') && await p.isDisabled('#gnext'));
      await pick('pin'); await p.click('[data-g="pincg"]'); await p.waitForTimeout(50);
      const pin = await p.evaluate(() => rab.balanceState().pin || rab.st.bal.pin || null);
      check('step 2: "use its centre" sets a typed drive pin', !!pin && !(await p.isDisabled('#gnext')) && /pin/.test(await p.textContent('#guide .chip.pin')), JSON.stringify(pin)?.slice(0, 120));
      await p.click('#gback'); check('Back returns to step 1', await gstep() === 1); await p.click('#gnext');
      await p.click('#gnext');
      check('step 3 = spin axis, Z through origin suggested', await gstep() === 3 && /spin about/.test(await gq()) && await vis('#gskip') && /suggested/.test(await p.textContent('#guide')));
      await p.click('[data-g="ax"][data-m="preset"]');
      await p.click('#gnext');
      check('step 4 = boundary', await gstep() === 4 && /stay inside/.test(await gq()) && await vis('#gskip') && await p.isDisabled('#gnext'));
      await pick('hub');
      check('step 4: the rotor cannot be its own boundary', await p.isDisabled('[data-g="bnd"]'));
      await pick('boundary'); await p.click('[data-g="bnd"]');
      const bi = await idx('boundary');
      check('boundary shows "region" (chip and list)', /region/.test(await p.textContent('#guide .chip.bnd')) && /region/.test(await p.textContent(`#bodies tr[data-row="${bi}"]`)));
      await p.click('#gnext');
      const sum = await p.textContent('#guide .g-sum');
      check('step 5 = generate, summary of choices', await gstep() === 5 && /Ready to generate/.test(await gq()) && await vis('#gskip') && /hub/.test(sum) && /scroll/.test(sum) && /boundary/.test(sum) && !(await p.isDisabled('#ggen')), sum.replace(/\s+/g, ' '));
      check('step 5 mirrors Added material and Axial band', await p.evaluate(() => document.querySelector('#gadded').value === document.querySelector('#added').value && document.querySelector('#gband').value === document.querySelector('#bandmode').value));
      check('step order: rotor & counterweights, drive pin, spin axis, boundary, generate', /Rotor & weights.*Drive pin.*Spin axis.*Boundary.*Generate/s.test(await p.evaluate(() => [...document.querySelectorAll('#guide .g-step')].map(e => e.textContent).join('|'))));
      await p.click('#ggen');
      check('Generate ends the guide; button is still "Start Balance"', !(await vis('#guide')) && await vis('#startbal') && (await p.textContent('#startbal')).trim() === 'Start Balance');
      await p.waitForFunction(() => rab.st.bodies.some(b => b.generated) || /failed|error/i.test(document.querySelector('#genmsg').textContent), null, { timeout: 180000 });
      check('guide Generate runs the real generator', await p.evaluate(() => rab.st.bodies.some(b => b.generated)), await p.textContent('#genmsg'));
      // ---- Skip on every step ----
      const sk = [];
      for (let s = 1; s <= 5; s++) {
        await p.evaluate(() => document.querySelectorAll('details.fold').forEach(d => { d.open = false; }));
        await p.click('#startbal'); await p.click('#reqgo'); await p.click('#gpath-single');
        for (let k = 1; k < s; k++) await p.click('#gnext');
        const at = await gstep(); await p.click('#gskip');
        sk.push(at === s && !(await vis('#guide')) && (await p.textContent('#startbal')).trim() === 'Start Balance' && await p.evaluate(() => ['balancefold', 'generatefold', 'advanced'].every(id => document.getElementById(id).open)));
      }
      check('Skip guide on every step ends the guide, opens all controls, button stays "Start Balance"', sk.every(Boolean), sk.join());
      const gone = await p.evaluate(ids => ids.split(' ').filter(i => !document.getElementById(i)), 'about aboutstep added addedinfo addedrho axis axmsg balance band0 band1 bandface bandmode bandmsg bandt bandtyped bodies calcg cancel cards ccancel cgout checkout cjob cjobmsg contain containmsg copymsg copytable defrho dhat drop dx dy dz expfmt exphub exphubl expmsg file gcancel gen gencell gendef generate genexp genexport genmsg genout genremove gentol gjob gjobmsg gprog hcancel hjob hjobmsg hubmesh hubmeshmsg hubremesh job jobmsg lam load loadmass lref nxtable optout ox oy oz panel pinang pinclear pine pinmsg ptcg quality resid rpm run statout status stlunit tolk tolv tools undo ver view wc xcancel xjob xjobmsg xprog');
      check('every alpha.7 control id still present (nothing removed)', gone.length === 0, gone.join());
      check('no CSP violations', (await p.evaluate(() => window.__csp)).length === 0, (await p.evaluate(() => window.__csp)).join());
      check('no page errors', errs.length === 0, errs.join(' | '));
    } catch (e) { check('run', false, e.message.split('\n')[0]); }
    console.log(`\n${name}:\n  ` + res.join('\n  '));
    await b.close();
  }
  console.log(fail ? `\n${fail} FAILED` : '\nall passed'); process.exit(fail ? 1 : 0);
})();
