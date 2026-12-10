// 0.2.0-alpha.5 UI smoke, rewritten for 0.2.0-alpha.11. alpha.5 exported the single-counterweight generator's piece
// (STL / faceted STEP) and re-imported it; alpha.11 removed that generator, so the export checks move to the Rotor
// balance export (blob-URL STEP download under the CSP, product names with the new wording — no "crescent" — solids that
// re-import with the generated masses), re-imported bodies start with no role (Generate locks again), and the STL import
// path is kept with a generated tetrahedron (binary + ASCII, units, broken / hostile STL guards).
// Fixtures: test/fixtures/rotor-usecase.stp (made-up) + STL files written to a temp dir (nothing goes into the repo).
//   python3 -m http.server 8765 &   node tools/ui-smoke-024.cjs [url]      Env: BROWSERS=chromium  HEADED=1  PLAYWRIGHT=/path/to/playwright
const pw = require(process.env.PLAYWRIGHT || 'playwright'), path = require('path'), fs = require('fs'), os = require('os');
const VER = require('../version.json').version;
const url = process.argv[2] || 'http://localhost:8765/', ROT = path.join(__dirname, '../test/fixtures/rotor-usecase.stp');
const LOAD_MS = +process.env.LOAD_MS || 240000;
const MAP = { hub: ['Rotor core', 'Magnet 1', 'Magnet 2', 'Magnet 3', 'Magnet 4', 'Rivet 1', 'Rivet 2', 'Rivet 3', 'Rivet 4'], shaft: ['Driveshaft', 'Drive pin'], swing: ['Swinglink centre'], orbit: ['Orbiting scroll', 'Tip seal'], clrc: ['Crescent space'], clra: ['Rotor CW space A'], clrb: ['Rotor CW space B'] };
// a 10 mm right tetrahedron (volume 1000/6 mm³), binary and ASCII STL
const TET = [[[0, 0, 0], [0, 10, 0], [10, 0, 0]], [[0, 0, 0], [10, 0, 0], [0, 0, 10]], [[0, 0, 0], [0, 0, 10], [0, 10, 0]], [[10, 0, 0], [0, 10, 0], [0, 0, 10]]];
const binSTL = tris => { const b = Buffer.alloc(84 + 50 * tris.length); b.write('tet', 0); b.writeUInt32LE(tris.length, 80); tris.forEach((t, i) => { const o = 84 + 50 * i; t.forEach((v, j) => v.forEach((x, k) => b.writeFloatLE(x, o + 12 + 12 * j + 4 * k))); }); return b; };
const ascSTL = (tris, nm = 'tet') => `solid ${nm}\n` + tris.map(t => `facet normal 0 0 0\nouter loop\n${t.map(v => `vertex ${v.join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n') + `\nendsolid ${nm}\n`;
(async () => {
  let fail = 0; const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rab024-'));
  for (const name of (process.env.BROWSERS || 'chromium').split(',')) {
    const b = await pw[name].launch({ headless: !process.env.HEADED }), ctx = await b.newContext({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
    const p = await ctx.newPage(), errs = [], res = [];
    await p.addInitScript(() => document.addEventListener('DOMContentLoaded', () => document.querySelectorAll('details.fold').forEach(d => { d.open = true; })));
    p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI)); });
    const check = (label, ok, info = '') => { res.push(`${ok ? 'ok ' : 'FAIL'} ${label}${info && !ok ? ' — ' + info : ''}`); if (!ok) fail++; };
    const status = () => p.textContent('#status');
    const load = async (files, re = /bodies ·|STL ·|failed/) => { await p.evaluate(() => document.querySelector('#status').textContent = ''); await p.setInputFiles('#file', files); await p.waitForFunction(re => new RegExp(re).test(document.querySelector('#status').textContent), re.source, { timeout: LOAD_MS }); };
    const bodyOf = n => p.evaluate(n => { const b = rab.st.bodies.find(b => b.name === n); if (!b) return null; return { name: b.name, role: b.role, V: b.vol.m, rho: b.rho }; }, n);
    try {
      await p.goto(url); await load(ROT);
      check('version (version.json: ' + VER + ') in the header', (await p.textContent('#ver')).trim() === VER);
      check('alpha.11: the generated-piece export (#genexport, #expfmt, #aboutstep) is gone; replacement: Rotor balance has Export STEP', !(await p.$('#genexport')) && !(await p.$('#aboutstep')) && !!(await p.$('#rotexport')));
      check('file input accepts .stl; STL units default mm', /\.stl/.test(await p.getAttribute('#file', 'accept')) && await p.inputValue('#stlunit') === 'mm');
      for (const [r, ns] of Object.entries(MAP)) await p.evaluate(([r, ns]) => rab.parts.setRoles(ns.map(n => rab.st.bodies.findIndex(b => b.name === n)), r, r), [r, ns]);
      check('no export before a result exists', await p.isDisabled('#rotexport'));
      await p.evaluate(() => document.querySelector('#rotgen').scrollIntoView()); await p.click('#rotgen');
      await p.waitForFunction(() => !!rab.rotor.result()?.out, null, { timeout: LOAD_MS });
      const pieces = await p.evaluate(() => { const o = rab.rotor.result().out; return Object.fromEntries(['cres', 'a', 'b'].map(k => [k, o.pieces[k] && { mass: o.pieces[k].mass, rho: o.pieces[k].rho }])); });
      await p.waitForFunction(() => !document.querySelector('#rotexport').disabled, null, { timeout: 30000 });
      const [dl] = await Promise.all([p.waitForEvent('download', { timeout: LOAD_MS }), p.click('#rotexport')]);
      const f = path.join(tmp, dl.suggestedFilename()); await dl.saveAs(f); const stx = fs.readFileSync(f, 'latin1');
      check('Rotor balance STEP: blob-URL download named rotor-balance.stp', dl.url().startsWith('blob:') && dl.suggestedFilename() === 'rotor-balance.stp', dl.suggestedFilename() + ' ' + dl.url().slice(0, 5));
      const prods = [...stx.matchAll(/[=\s]PRODUCT\('([^']*)'/g)].map(m => m[1]);
      check('STEP products use the new wording (Swinglink counterweight / Rotor counterweight A, B) and never "crescent"', !/crescent/i.test(stx) && prods.some(n => /Rotor counterweight A/.test(n)) && prods.some(n => /Rotor counterweight B/.test(n)) && prods.some(n => /Swinglink/.test(n)), prods.join(' | '));
      check('exported pieces are closed solids (MANIFOLD_SOLID_BREP, no OPEN_SHELL)', /MANIFOLD_SOLID_BREP/.test(stx) && !/OPEN_SHELL/.test(stx));
      // ---- re-import the exported STEP ----
      await load(f, /bodies ·|failed|added/);
      const ra = await bodyOf('Rotor counterweight A'), rb = await bodyOf('Rotor counterweight B');
      const rhoA = pieces.a.rho || ra?.rho, rhoB = pieces.b.rho || rb?.rho;
      check('re-imported counterweights A / B have the generated masses (volume × density, 0.2 %)', ra && rb && Math.abs(ra.V * rhoA * 1e-6 / pieces.a.mass - 1) < 2e-3 && Math.abs(rb.V * rhoB * 1e-6 / pieces.b.mass - 1) < 2e-3, JSON.stringify({ ra, rb, pieces }));
      check('re-imported bodies start with no role, so Generate is locked again', ra?.role === '' && rb?.role === '' && await p.isDisabled('#rotgen'), JSON.stringify([ra?.role, rb?.role]));
      // ---- STL import (kept) ----
      const sb = path.join(tmp, 'tet.stl'), sa = path.join(tmp, 'tet_ascii.stl'); fs.writeFileSync(sb, binSTL(TET)); fs.writeFileSync(sa, ascSTL(TET, 'tet_ascii'));
      await load(sb, /STL ·|failed/); let r = await bodyOf('tet');
      check('binary STL import in a worker: volume 166.667 mm³, no role', r && Math.abs(r.V - 1000 / 6) < 1e-6 && r.role === '', `${await status()} · ${JSON.stringify(r)}`);
      await p.selectOption('#stlunit', 'cm'); await load(sa, /STL ·|failed/); r = await bodyOf('tet_ascii'); await p.selectOption('#stlunit', 'mm');
      check('ASCII STL in cm: volume × 1000', r && Math.abs(r.V - 1e6 / 6) < 1e-3, JSON.stringify(r));
      const bad = path.join(tmp, 'broken.stl'); fs.writeFileSync(bad, binSTL(TET).subarray(0, 84 + 50 * 3 + 7));
      await load(bad, /failed/); check('broken STL rejected with a message (escaped card)', /binary size does not match/.test(await p.textContent('#cards')));
      const xs = path.join(tmp, '<img src=x onerror=window.__xss=1>.stl'); fs.writeFileSync(xs, 'solid <img src=x onerror=window.__xss=1>\n facet normal 0 0 1\n outer loop\n vertex 0 0 0\n vertex 1 0 0\n vertex 0 1 0\n endloop\n endfacet\nendsolid\n');
      await load(xs, /STL ·|failed/);
      check('hostile STL name / header shown as text; open STL warned', !(await p.evaluate(() => window.__xss)) && (await p.locator('#panel img').count()) === 0 && /not a closed solid/.test(await p.textContent('#cards')));
      check('no CSP violations (workers, blob downloads)', (await p.evaluate(() => window.__csp)).length === 0, JSON.stringify(await p.evaluate(() => window.__csp)));
      check('no page errors', errs.length === 0, errs.join(' | '));
    } catch (e) { check('run', false, e.stack); }
    console.log(`\n${name}:`); res.forEach(r => console.log('  ' + r)); await b.close();
  }
  if (!process.env.KEEP) fs.rmSync(tmp, { recursive: true, force: true }); else console.log('kept', tmp);
  console.log(fail ? `${fail} FAILED` : 'all passed'); process.exit(fail ? 1 : 0);
})();
