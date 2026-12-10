/* cad-worker.js - classic Web Worker for "Export STEP (smooth solids)" in the Rotor balance section (0.2.0-alpha.9).
 * Started on demand and terminated after every run (frees the WASM heap; Cancel = terminate).
 * Loads the reconstruction pipeline (vendor/recon, from pdf-3d-extractor, MIT) with importScripts and the vendored
 * opencascade.js (vendor/opencascade, LGPL-2.1) with dynamic import(); the ~50 MB kernel is fetched here with progress.
 * in : { pieces: [{ key, name, mesh: { V, T, F, NN, CN } }], swing: { name, steps: [latin1 STEP text], meshes: [{ V, T, F }] }, joinTo, product }
 * out: { type: 'progress', stage, frac } … { type: 'done', bytes: ArrayBuffer, counts, faceTypes, bodies, readBack, notes } | { type: 'error', message }
 */
'use strict';
importScripts('../../vendor/recon/fit-linalg.js', '../../vendor/recon/fit.js', '../../vendor/recon/occ-build.js', '../../vendor/recon/pipeline.js', 'cad-core.js');
const KERNEL_JS = new URL('../../vendor/opencascade/opencascade.full.js', self.location.href).href;
const KERNEL_WASM = new URL('../../vendor/opencascade/opencascade.full.wasm', self.location.href).href;
const KERNEL_RAW_BYTES = 50305130;
const post = m => self.postMessage(m);
async function fetchWasm() {
  const r = await fetch(KERNEL_WASM); if (!r.ok) throw new Error('CAD kernel download failed (HTTP ' + r.status + ')');
  const enc = r.headers.get('content-encoding'), cl = +r.headers.get('content-length') || 0, total = !enc && cl ? cl : KERNEL_RAW_BYTES;
  if (!r.body || !r.body.getReader) return new Uint8Array(await r.arrayBuffer());
  const rd = r.body.getReader(), parts = []; let got = 0, last = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length;
    const t = performance.now(); if (t - last > 150) { last = t; post({ type: 'progress', stage: 'Loading the CAD kernel ' + Math.round(100 * Math.min(1, got / total)) + ' %', frac: 0.5 * Math.min(1, got / total) }); } }
  const out = new Uint8Array(got); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
self.onmessage = async ({ data: m }) => {
  try {
    const wasmBinary = await fetchWasm();
    post({ type: 'progress', stage: 'Starting the CAD kernel', frac: 0.5 });
    const init = (await import(KERNEL_JS)).default;
    const oc = await new init({ wasmBinary: wasmBinary.buffer, locateFile: p => (p.endsWith('.wasm') ? KERNEL_WASM : p) });
    const stages = { piece: 0.6, swinglink: 0.8, fuse: 0.85, write: 0.9 };
    const r = self.RabCad.exportRotorStep(oc, m, { post: e => post({ type: 'progress', stage: e.stage === 'piece' ? 'Rebuilding ' + e.name + ' as a solid' : e.stage === 'swinglink' ? 'Reading the swinglink hub' : e.stage === 'fuse' ? 'Joining the swinglink counterweight to the swinglink hub' : 'Writing STEP', frac: stages[e.stage] || 0.6 }) });
    const buf = r.bytes.buffer.slice(r.bytes.byteOffset, r.bytes.byteOffset + r.bytes.byteLength);
    self.postMessage({ type: 'done', bytes: buf, counts: r.counts, faceTypes: r.faceTypes, bodies: r.bodies, readBack: r.readBack, notes: r.notes }, [buf]);
  } catch (e) { post({ type: 'error', message: String((e && e.message) || e) }); }
};
