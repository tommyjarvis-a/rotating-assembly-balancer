// 0.2.0-alpha.9: viewer toolbar over the 3-D view, with the same visualization controls (and labels) as the 3D PDF
// Extractor's simple mode: Display ▾ (Shaded with edges, Face groups, Smooth, Wireframe, Transparent; Background:
// Default, Black, White, Black to white gradient; Floor grid), View ▾ (Iso, Top, Front, Right; Projection: Perspective,
// Orthographic), Fit, Reset, More ▾ (Explode, Orbit: Free / Turntable, Lines: Hidden, Mesh, Flat). PRC wires are not
// offered (a STEP import has none). Choices are remembered in localStorage (view prefs only).
export const DISPLAY = [['shaded-edges', 'Shaded with edges'], ['brep-faces', 'Face groups'], ['shaded', 'Smooth'], ['wireframe', 'Wireframe'], ['xray', 'Transparent']];
export const BACKGROUND = [['default', 'Default'], ['black', 'Black'], ['white', 'White'], ['gradient', 'Black to white gradient']];
export const VIEWS = [['iso', 'Iso', 'Iso'], ['top', 'Top', 'Top (XY)'], ['front', 'Front', 'Front (XZ)'], ['right', 'Right', 'Right (YZ)']];
export const PROJ = [['perspective', 'Perspective'], ['orthographic', 'Orthographic']];
export const ORBIT = [['free', 'Free', 'tumble any axis', 'Free arcball: tumble past 180° about any axis'], ['turntable', 'Turntable', 'Z stays up', 'Turntable: Z stays up']];
export const LINES = [['hidden', 'Hidden', 'dimmed hidden edges', 'Show edges hidden behind geometry, dimmed'], ['mesh', 'Mesh', 'triangle overlay', 'Overlay the triangle mesh'], ['flat', 'Flat', 'faceted shading', 'Flat (faceted) shading instead of smooth normals']];
const KEY = 'rab.viewprefs.v1';
export function createViewbar(host, view) {
  const esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  let prefs = {}; try { prefs = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { prefs = {}; }
  const st = { display: DISPLAY.some(d => d[0] === prefs.display) ? prefs.display : 'shaded', background: BACKGROUND.some(b => b[0] === prefs.background) ? prefs.background : 'default',
    grid: prefs.grid === true, projection: prefs.projection === 'orthographic' ? 'orthographic' : 'perspective', orbit: prefs.orbit === 'free' ? 'free' : 'turntable', explode: 0,
    lines: { hidden: prefs.lines?.hidden === true, mesh: prefs.lines?.mesh === true, flat: prefs.lines?.flat === true } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ display: st.display, background: st.background, grid: st.grid, projection: st.projection, orbit: st.orbit, lines: st.lines })); } catch { } };
  const item = (attrs, label, on, ext = '', title = '') => `<button type="button" class="vb-mi" role="${attrs.role}" ${Object.entries(attrs).filter(([k]) => k !== 'role').map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')} aria-checked="${on}" title="${esc(title)}"><span class="vb-ck">${on ? '✓' : ''}</span>${esc(label)}${ext ? ` <small>${esc(ext)}</small>` : ''}</button>`;
  const bar = document.createElement('div'); bar.className = 'vb-pill'; bar.id = 'viewbar'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Viewer');
  host.appendChild(bar);
  let open = null, mode = 'rotate'; // 0.2.0-alpha.11: Rotate / Select (not remembered; each page starts in Rotate)
  function render() {
    const dl = DISPLAY.find(d => d[0] === st.display)[1];
    bar.innerHTML = `<span class="vb-seg" role="radiogroup" aria-label="Mouse mode"><button type="button" class="vb-m${mode === 'rotate' ? ' on' : ''}" data-mode="rotate" role="radio" aria-checked="${mode === 'rotate'}" title="Rotate: drag to turn the view; click a body to select it">Rotate</button><button type="button" class="vb-m${mode === 'select' ? ' on' : ''}" data-mode="select" role="radio" aria-checked="${mode === 'select'}" title="Select: drag a box to select every visible body it touches; click selects one; Shift adds, Ctrl/⌘ removes">Select</button></span>`
      + `<button type="button" class="vb-b" data-menu="display" aria-expanded="${open === 'display'}"><span class="vb-k">Display</span> <span class="vb-v" id="vbdisp">${esc(dl)}</span> <span class="vb-c">▼</span></button>`
      + `<button type="button" class="vb-b" data-menu="view" aria-expanded="${open === 'view'}">View <span class="vb-c">▼</span></button>`
      + `<button type="button" class="vb-b" data-act="fit" title="Reset zoom &amp; pan">Fit</button><button type="button" class="vb-b" data-act="reset" title="Reset orientation, zoom and pan">Reset</button>`
      + `<button type="button" class="vb-b" data-menu="more" aria-expanded="${open === 'more'}">More <span class="vb-c">▼</span></button>`
      + (open === 'display' ? `<div class="vb-pop" id="vbmenu-display" role="menu" aria-label="Display mode">${DISPLAY.map(([k, l]) => item({ role: 'menuitemradio', display: k }, l, st.display === k)).join('')}<hr><div class="vb-h">Background</div>${BACKGROUND.map(([k, l]) => item({ role: 'menuitemradio', bg: k }, l, st.background === k)).join('')}<hr>${item({ role: 'menuitemcheckbox', grid: 1 }, 'Floor grid', st.grid)}</div>` : '')
      + (open === 'view' ? `<div class="vb-pop" id="vbmenu-view" role="menu" aria-label="Camera view">${VIEWS.map(([k, l, t]) => `<button type="button" class="vb-mi" role="menuitem" data-preset="${k}" title="${t}"><span class="vb-ck"></span>${l}</button>`).join('')}<hr><div class="vb-h">Projection</div>${PROJ.map(([k, l]) => item({ role: 'menuitemradio', proj: k }, l, st.projection === k)).join('')}</div>` : '')
      + (open === 'more' ? `<div class="vb-pop" id="vbmenu-more" role="dialog" aria-label="More view options"><div class="vb-h">Explode</div><div class="vb-range"><input type="range" min="0" max="100" value="${st.explode}" id="vbexplode" aria-label="Explode bodies"> <output id="vbexplodeout">${st.explode}%</output></div><hr><div class="vb-h">Orbit</div>${ORBIT.map(([k, l, x, t]) => item({ role: 'menuitemradio', orbit: k }, l, st.orbit === k, x, t)).join('')}<hr><div class="vb-h">Lines</div>${LINES.map(([k, l, x, t]) => item({ role: 'menuitemcheckbox', line: k }, l, st.lines[k], x, t)).join('')}</div>` : '');
  }
  function apply() { view.setDisplay(st.display); view.setBackground(st.background); view.setGrid(st.grid); view.setProjection(st.projection); view.setOrbit(st.orbit); for (const k in st.lines) view.setLine(k, st.lines[k]); }
  bar.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; e.stopPropagation(); const d = b.dataset;
    if (d.mode) { mode = d.mode === 'select' ? 'select' : 'rotate'; view.setMode?.(mode); open = null; return render(); }
    if (d.menu) { open = open === d.menu ? null : d.menu; return render(); }
    if (d.act === 'fit') { view.fit(); open = null; return render(); }
    if (d.act === 'reset') { view.preset('reset'); open = null; return render(); }
    if (d.display) { st.display = d.display; view.setDisplay(st.display); open = null; }
    if (d.bg) { st.background = d.bg; view.setBackground(st.background); }
    if (d.grid) { st.grid = !st.grid; view.setGrid(st.grid); }
    if (d.preset) { view.preset(d.preset); open = null; }
    if (d.proj) { st.projection = d.proj; view.setProjection(st.projection); }
    if (d.orbit) { st.orbit = d.orbit; view.setOrbit(st.orbit); }
    if (d.line) { st.lines[d.line] = !st.lines[d.line]; view.setLine(d.line, st.lines[d.line]); }
    save(); render();
  });
  bar.addEventListener('input', e => { if (e.target.id === 'vbexplode') { st.explode = +e.target.value || 0; view.setExplode(st.explode); bar.querySelector('#vbexplodeout').textContent = st.explode + '%'; } });
  bar.addEventListener('pointerdown', e => e.stopPropagation()); // menus do not start an orbit / pick
  document.addEventListener('click', e => { if (open && !bar.contains(e.target)) { open = null; render(); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && open) { e.stopPropagation(); open = null; render(); } }, true);
  render(); apply();
  return { mode: () => mode, state: () => JSON.parse(JSON.stringify(st)), close: () => { open = null; render(); }, isOpen: () => open };
}
