// 0.2.0-alpha.3 UI smoke, rewritten for 0.2.0-alpha.11. alpha.3 tested the single-counterweight generator (axial band,
// worker with Cancel, PASS readout, check mode + containment, session with the generated mesh, stale flag, Remove).
// alpha.11 removed that path; each check is replaced by the matching Rotor balance check: Generate locked until every
// body has a role (was: needs a Rotor and a Boundary), the pieces' axial position comes from their clearance spaces (was:
// the band), Cancel, three pieces with ≈ 0 leftover (was: PASS), pieces drawn, every piece inside its clearance space
// (was: containment), the session keeps the roles and a new Generate gives the same pieces (was: the stored mesh), an
// input change marks the result stale and Generate refreshes it (was: stale + Remove), and an older session's generated
// piece is not restored. Fixtures: test/fixtures/rotor-usecase.stp and scroll-hub.stp (made-up).
//   python3 -m http.server 8765 &   node tools/ui-smoke-021.cjs [url]      Env: BROWSERS=chromium  HEADED=1  PLAYWRIGHT=/path/to/playwright
const pw = require(process.env.PLAYWRIGHT || 'playwright'), path = require('path'), fs = require('fs'), os = require('os');
const VER = require('../version.json').version;
const url = process.argv[2] || 'http://localhost:8765/', ROT = path.join(__dirname, '../test/fixtures/rotor-usecase.stp'), FIX = path.join(__dirname, '../test/fixtures/scroll-hub.stp');
const LOAD_MS = +process.env.LOAD_MS || 240000;
const MAP = { hub: ['Rotor core', 'Magnet 1', 'Magnet 2', 'Magnet 3', 'Magnet 4', 'Rivet 1', 'Rivet 2', 'Rivet 3', 'Rivet 4'], shaft: ['Driveshaft', 'Drive pin'], swing: ['Swinglink centre'], orbit: ['Orbiting scroll', 'Tip seal'], clrc: ['Crescent space'], clra: ['Rotor CW space A'], clrb: ['Rotor CW space B'] };
(async () => {
  let fail = 0;
  for (const name of (process.env.BROWSERS || 'chromium').split(',')) {
    const b = await pw[name].launch({ headless: !process.env.HEADED }), ctx = await b.newContext({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
    const p = await ctx.newPage(), errs = [], res = [];
    await p.addInitScript(() => document.addEventListener('DOMContentLoaded', () => document.querySelectorAll('details.fold').forEach(d => { d.open = true; })));
    p.on('pageerror', e => errs.push(e.message));
    const check = (label, ok, info = '') => { res.push(`${ok ? 'ok ' : 'FAIL'} ${label}${info && !ok ? ' — ' + info : ''}`); if (!ok) fail++; };
    const load = async files => { await p.evaluate(() => { document.querySelector('#status').textContent = ''; }); await p.setInputFiles('#file', files); await p.waitForFunction(() => /bodies ·|Session|session|failed|nothing changed/.test(document.querySelector('#status').textContent), null, { timeout: LOAD_MS }); };
    const setRoles = async () => { for (const [r, ns] of Object.entries(MAP)) await p.evaluate(([r, ns]) => rab.parts.setRoles(ns.map(n => rab.st.bodies.findIndex(b => b.name === n)), r, r), [r, ns]); };
    const gen = async () => { await p.evaluate(() => document.querySelector('#rotgen').scrollIntoView()); await p.click('#rotgen'); await p.waitForFunction(() => !!rab.rotor.result()?.out && document.querySelector('#rotgen') && !document.querySelector('#rotgen').disabled, null, { timeout: LOAD_MS }); await p.waitForTimeout(200); };
    const R = () => p.evaluate(() => { const r = rab.rotor.result()?.out; if (!r) return null; const P = {}; for (const k of ['cres', 'a', 'b']) { const q = r.pieces[k]; P[k] = q && { mass: q.mass, z0: q.s.z0, z1: q.s.z1 }; } return { P, left: r.leftover, before: r.before, notes: r.notes, reach: r.reach }; });
    try {
      await p.goto(url); await load(ROT);
      check('version (version.json: ' + VER + ') in the header', (await p.textContent('#ver')).trim() === VER);
      check('alpha.11: no single-counterweight generator (#gen, #gendef, #bandmode, #genremove)', !(await p.$('#gen')) && !(await p.$('#gendef')) && !(await p.$('#bandmode')) && !(await p.$('#genremove')));
      check('replacement: Rotor balance asks for every role first (Generate locked)', await p.isDisabled('#rotgen') && /a role for every body \(17 without one\)/.test(await p.textContent('#rotorsec')));
      await setRoles();
      check('… unlocked when every body has a role', !(await p.isDisabled('#rotgen')));
      // ---- Cancel ----
      await p.evaluate(() => { document.querySelector('#rotgen').click(); document.querySelector('#rcancel')?.click(); });
      await p.waitForTimeout(300);
      check('Cancel stops the Rotor balance Generate (no result)', !(await R()) && !(await p.isDisabled('#rotgen')));
      // ---- generate ----
      const t0 = Date.now(); await gen(); const secs = (Date.now() - t0) / 1000, g = await R();
      check('three pieces generated', !!(g.P.cres && g.P.a && g.P.b), JSON.stringify(g.P));
      check('leftover static |U| and couple |C| ≈ 0 (was: PASS)', g.left.mag < 1e-6 * g.before.mag && g.left.cmag < 1e-6 * g.before.cmag, JSON.stringify(g.left));
      const bb = await p.evaluate(() => Object.fromEntries(['Rotor CW space A', 'Rotor CW space B', 'Crescent space'].map(n => [n, (b => { const P = b.pos, lo = [1 / 0, 1 / 0, 1 / 0], hi = [-1 / 0, -1 / 0, -1 / 0]; for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i + k]); hi[k] = Math.max(hi[k], P[i + k]); } return [...lo, ...hi]; })(rab.st.bodies.find(b => b.name === n))])));
      const inZ = (q, bx) => q.z0 >= bx[2] - 1e-6 && q.z1 <= bx[5] + 1e-6;
      check('axial position from the clearance spaces (was: the band): each piece within its space in z', inZ(g.P.a, bb['Rotor CW space A']) && inZ(g.P.b, bb['Rotor CW space B']) && inZ(g.P.cres, bb['Crescent space']), JSON.stringify({ g: g.P, bb }));
      check('every piece fits its clearance space (was: containment): no notes, full reach', !g.notes.length && g.reach === 1, JSON.stringify(g.notes));
      check('pieces drawn in the view', (await p.evaluate(() => rab.view.rotorState())).pieces === 3);
      check('readout names the Swinglink counterweight and Rotor counterweights A / B', /Swinglink counterweight/.test(await p.textContent('#rotout')) && /counterweight A/i.test(await p.textContent('#rotout')));
      check(`generation time ${secs.toFixed(1)} s (< 120 s)`, secs < 120);
      // ---- session ----
      const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#save')]);
      const sess = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
      check('session stores the roles, no generated mesh', !sess.generated && sess.bodies.filter(b => b.role).length === 17);
      const f1 = path.join(os.tmpdir(), `rab-021-session-${name}.json`); fs.writeFileSync(f1, JSON.stringify(sess));
      await p.reload(); await load(ROT); await load(f1); await p.waitForTimeout(500);
      await gen(); const g2 = await R();
      check('after the session restore Generate gives the same pieces (was: the stored mesh came back)', ['cres', 'a', 'b'].every(k => Math.abs(g2.P[k].mass - g.P[k].mass) < 1e-9), JSON.stringify(g2.P));
      // ---- stale + refresh ----
      await p.evaluate(() => rab.parts.applyMat({ rows: [rab.st.bodies.findIndex(b => b.name === 'Orbiting scroll')] }, 'wha180'));
      await p.waitForTimeout(200);
      check('changing an input marks the result stale', await p.evaluate(() => { const e = document.querySelector('#rotstale'); return !!e && !e.hidden; }));
      await gen(); const g3 = await R();
      check('Generate refreshes it (was: Remove generated): not stale, new swinglink counterweight mass', await p.evaluate(() => { const e = document.querySelector('#rotstale'); return !e || e.hidden; }) && Math.abs(g3.P.cres.mass - g.P.cres.mass) > 1e-6, `${g3.P.cres.mass} vs ${g.P.cres.mass}`);
      // ---- older session with a generated piece ----
      await p.reload(); await load(FIX);
      const old = { version: '0.2.0-alpha.10', tools: [], bodies: await p.evaluate(() => rab.st.bodies.map((b, i) => ({ name: b.name, index: i, role: b.name === 'boundary' ? 'boundary' : b.name === 'hub' ? 'hub' : '' }))), generated: { name: 'Generated CW', mesh: { pos: 'AAAA', idx: 'AAAA' } } };
      const f2 = path.join(os.tmpdir(), `rab-021-old-${name}.json`); fs.writeFileSync(f2, JSON.stringify(old)); await load(f2); await p.waitForTimeout(500);
      check('an older session with a generated piece opens without it (note); Boundary body blank', await p.evaluate(() => !rab.st.bodies.some(b => b.generated) && rab.st.bodies.find(b => b.name === 'boundary').role === '' && /no longer used/.test(document.querySelector('#cards').textContent)), await p.evaluate(() => document.querySelector('#status').textContent + ' | ' + document.querySelector('#cards').textContent.slice(0, 300)));
    } catch (e) { check('run', false, e.stack); }
    check('no page errors', !errs.length, errs.join(' | '));
    console.log(`--- ${name}\n` + res.join('\n'));
    await b.close();
  }
  console.log(fail ? `${fail} FAILED` : 'all passed'); process.exit(fail ? 1 : 0);
})();
