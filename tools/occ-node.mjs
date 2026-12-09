// Node helper (tools and tests only): load the vendored opencascade.js (vendor/opencascade, LGPL-2.1) in Node.
// The build is an Emscripten ES module that detects Node and uses require / __dirname, which an ES module does not
// have; both are provided as globals before it loads. ~4 s to start.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const DIR = fileURLToPath(new URL('../vendor/opencascade/', import.meta.url));
let ocP = null;
export function loadOcc() {
  return ocP ??= (async () => {
    globalThis.require ??= createRequire(import.meta.url); globalThis.__dirname ??= DIR.replace(/\/$/, '');
    const init = (await import(new URL('../vendor/opencascade/opencascade.full.js', import.meta.url).href)).default;
    return new init({ wasmBinary: readFileSync(DIR + 'opencascade.full.wasm'), locateFile: p => DIR + p });
  })();
}
export const recon = createRequire(import.meta.url)('../vendor/recon/pipeline.js');
