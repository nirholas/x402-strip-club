// Copy the Draco and Basis (KTX2) decoder binaries that ship with three.js into
// public/three/, where src/loaders/gltf.js loads them from. Runs on
// `npm install` (postinstall). The output is gitignored: it is regenerated from
// the installed three.js version, so the decoders always match the loader.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const libs = resolve(root, 'node_modules/three/examples/jsm/libs');

if (!existsSync(libs)) {
	console.warn('[decoders] three.js is not installed yet; skipping');
	process.exit(0);
}

for (const name of ['draco', 'basis']) {
	const from = resolve(libs, name);
	const to = resolve(root, 'public/three', name);
	mkdirSync(to, { recursive: true });
	cpSync(from, to, { recursive: true });
}
console.log('[decoders] copied draco + basis into public/three/');
