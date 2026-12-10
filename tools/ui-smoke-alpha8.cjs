// 0.2.0-alpha.8 UI smoke: compact parts list (18 px rows, role + material side by side, header sort, ⓘ popover),
// spin axis / residual summary + "all numbers" popover, Start Balance (no auto-start), requirements popup
// (Continue / Cancel), the guide in order, "Skip guide — use all controls" on every step. Updated for 0.2.0-alpha.11:
// two-line entries, no density sort, the rotor-balance guide only, the single-counterweight controls removed (checked).
// Fixture: test/fixtures/scroll-hub.stp (bodies hub, boundary, scroll, pin).
//   python3 -m http.server 8765 &   node tools/ui-smoke-alpha8.cjs [url]      Env: BROWSERS=chromium  HEADED=1  PLAYWRIGHT=/path/to/playwright
const pw = require(process.env.PLAYWRIGHT || 'playwright'), path = require('path');
const VER = require('../version.json').version; // 0.2.0-alpha.11: the version under test comes from version.json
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
      check('version (version.json, alpha.11: ' + VER + ') in the header', (await p.textContent('#ver')).trim() === VER);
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
      // ---- parts list (alpha.11: two-line entries — name line, then Role and Material side by side) ----
      const geo = await p.evaluate(() => { const r = document.querySelector('#bodies tbody tr.ent'), [a, m] = r.querySelectorAll('.ml select'); return { h: r.getBoundingClientRect().height, dy: Math.abs(a.getBoundingClientRect().top - m.getBoundingClientRect().top), dx: m.getBoundingClientRect().left - a.getBoundingClientRect().right, nl: !!r.querySelector('.nl .n') }; });
      check('entries compact (≤ 84 px: name line + Role / Material line + mass; alpha.11 look style A)', geo.h <= 84 && geo.h >= 40 && geo.nl, JSON.stringify(geo));
      check('role and material side by side on the second line (alpha.11; alpha.10 stacked them)', geo.dy < 2 && geo.dx >= 0 && geo.dx < 16, JSON.stringify(geo));
      check('row details line not printed in the row', await p.evaluate(() => [...document.querySelectorAll('#bodies .src')].every(e => getComputedStyle(e).display === 'none')));
      const file = await names();
      await p.click('#bodies [data-sort="name"]');
      let n = await names();
      check('sort by body name (A→Z)', JSON.stringify(n) === JSON.stringify([...file].sort((a, b) => a.localeCompare(b))), n.join());
      check('sort caption names the column, the sort button is marked', /sorted by\s*body name\s*↑/.test(await p.textContent('#sortcap')) && await p.evaluate(() => document.querySelector('#bodies [data-sort="name"]').classList.contains('asc')));
      await p.click('#bodies [data-sort="name"]'); n = await names();
      check('second click reverses (Z→A)', JSON.stringify(n) === JSON.stringify([...file].sort((a, b) => b.localeCompare(a))), n.join());
      await p.click('#bodies [data-sort="mass"]');
      const ms = await p.evaluate(() => rab.st.order.map(i => { const b = rab.st.bodies[i]; return b.vol.m * b.rho * 1e-6; }));
      check('sort by mass (heaviest first)', ms.every((v, i) => !i || ms[i - 1] >= v - 1e-12), ms.map(v => v.toFixed(3)).join());
      check('alpha.11: no density column / sort (the density box is gone); replacement: the density shows in the Material dropdown', !(await p.$('#bodies [data-sort="rho"]')) && await p.evaluate(() => /Material…|Steel|Custom/.test(document.querySelector('#bodies select[data-mat]').selectedOptions[0].textContent)));
      await p.click('#bodies [data-sort="role"]');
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
      check('Start Balance opens the requirements popup (alpha.11 wording: every body needs a role; no Boundary)', await vis('#reqmodal') && /Give every body a role and a material first/.test(req) && /A role for every body/.test(req) && /known mass/i.test(req) && /Spin axis/i.test(req) && /drive pin/i.test(req) && !/Boundary/i.test(req), req.replace(/\s+/g, ' ').slice(0, 300));
      check('guide not started while the popup is open', !(await vis('#guide')));
      await p.click('#reqcancel');
      check('Cancel closes it and leaves the model as is', !(await vis('#reqmodal')) && !(await vis('#guide')) && JSON.stringify(await roles()) === JSON.stringify(r0) && (await p.textContent('#startbal')).trim() === 'Start Balance');
      await p.click('#startbal'); await p.keyboard.press('Escape');
      check('Esc closes the popup too', !(await vis('#reqmodal')) && !(await vis('#guide')));
      // ---- guide (alpha.11: the rotor-balance guide only; the 5-step single-counterweight guide was removed) ----
      const gstep6 = () => p.evaluate(() => (document.querySelector('#guide .g-top span')?.textContent.match(/step (\d) of 6/) || [])[1] | 0);
      await p.click('#startbal'); await p.click('#reqgo'); await p.waitForTimeout(50);
      check('Continue opens the guide at step 1 of 6 (no choice of path, no single-counterweight guide)', await vis('#guide') && await gstep6() === 1 && !(await p.$('#gpath-single')) && !(await p.$('#gpath-rotor')) && !(await vis('#startbal')));
      check('step 1: Skip guide link, no Back', /Skip guide — use all controls/.test(await p.textContent('#gskip')) && !(await p.$('#gback')));
      check('step 1: Next disabled until a rotor is chosen', await p.isDisabled('#gnext'));
      await pick('hub'); await p.click('[data-g="rotor"]');
      const rr = await p.evaluate(() => rab.st.bodies.map(b => b.name + ':' + (b.role || '')).join());
      check('step 1 sets the Rotor group through the real role selects', /hub:hub/.test(rr) && await p.evaluate(() => document.querySelector(`select[data-role="${rab.st.bodies.findIndex(b => b.name === 'hub')}"]`).value) === 'hub', rr);
      check('step 1 chip', /hub/.test(await p.textContent('#guide .chip.hub')));
      await p.click('#gnext');
      check('step 2 = swinglink hub & orbiting scroll', await gstep6() === 2 && /swinglink/i.test(await gq()) && await vis('#gskip'));
      await p.click('#gback'); check('Back returns to step 1', await gstep6() === 1); await p.click('#gnext');
      check('step order: rotor & driveshaft, swinglink & orbit, clearance spaces, drive pin, spin axis, rotor balance', /Rotor & driveshaft.*Swinglink & orbit.*Clearance spaces.*Drive pin.*Spin axis.*Rotor balance/s.test(await p.evaluate(() => [...document.querySelectorAll('#guide .g-step')].map(e => e.textContent).join('|'))), await p.evaluate(() => [...document.querySelectorAll('#guide .g-step')].map(e => e.textContent).join('|')));
      await p.click('#gskip');
      // ---- Skip on every step ----
      const sk = [];
      for (let s = 1; s <= 2; s++) {
        await p.evaluate(() => document.querySelectorAll('details.fold').forEach(d => { d.open = false; }));
        await p.click('#startbal'); await p.click('#reqgo');
        for (let k = 1; k < s; k++) await p.click('#gnext');
        const at = await gstep6(); await p.click('#gskip');
        sk.push(at === s && !(await vis('#guide')) && (await p.textContent('#startbal')).trim() === 'Start Balance' && await p.evaluate(() => ['balancefold', 'rotorfold', 'advanced'].every(id => document.getElementById(id)?.open)));
      }
      check('Skip guide ends the guide and opens all controls (Rotor balance instead of Generate), button stays "Start Balance"', sk.every(Boolean), sk.join());
      const REMOVED = 'aboutstep added addedinfo addedrho band0 band1 bandface bandmode bandmsg bandt bandtyped ccancel cjob cjobmsg contain containmsg expfmt exphub exphubl expmsg gcancel gen gencell gendef generate generatefold genexp genexport genmsg genout genremove gentol gjob gjobmsg gprog xcancel xjob xjobmsg xprog'.split(' ');
      const gone = await p.evaluate(ids => ids.split(' ').filter(i => !document.getElementById(i)), 'about axis axmsg balance bodies calcg cancel cards cgout checkout copymsg copytable defrho dhat drop dx dy dz file hcancel hjob hjobmsg hubmesh hubmeshmsg hubremesh job jobmsg lam load loadmass lref nxtable optout ox oy oz panel pinang pinclear pine pinmsg ptcg quality resid rpm run statout status stlunit tolk tolv tools undo ver view wc rotgen rotexport');
      check('every alpha.7 control id outside the removed single-counterweight path is still present', gone.length === 0, gone.join());
      const still = await p.evaluate(ids => ids.filter(i => document.getElementById(i)), REMOVED);
      check('alpha.11: the single-counterweight controls (added material, band, Generate, containment, generated export) are gone', still.length === 0, still.join());
      check('no CSP violations', (await p.evaluate(() => window.__csp)).length === 0, (await p.evaluate(() => window.__csp)).join());
      check('no page errors', errs.length === 0, errs.join(' | '));
    } catch (e) { check('run', false, e.message.split('\n')[0]); }
    console.log(`\n${name}:\n  ` + res.join('\n  '));
    await b.close();
  }
  console.log(fail ? `\n${fail} FAILED` : '\nall passed'); process.exit(fail ? 1 : 0);
})();
