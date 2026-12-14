#!/usr/bin/env node
// Render the social / README images from an HTML card with headless Chromium:
//
//   docs/media/og.png       1200x630  Open Graph / Twitter card (site + README)
//   docs/media/banner.png   1280x640  README banner
//   docs/media/screenshot.png         optional, with --screenshot: the real 3D
//                                     scene from dist-static/ (needs WebGL via
//                                     SwiftShader; skipped when nothing renders)
//
//   PLAYWRIGHT_BROWSERS_PATH=/some/scratch/ms-playwright npx playwright install chromium
//   PLAYWRIGHT_BROWSERS_PATH=/some/scratch/ms-playwright node scripts/render-media.mjs [--screenshot]
//
// The cards are pure HTML/CSS/SVG with the system font stack: no network, no
// people, just neon, a stage and a spotlit pole. Output is palette-quantised
// with sharp so each PNG stays well under 200 KB.

import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'docs/media');
const MAX_BYTES = 200 * 1024;

const TITLE = 'x402 Strip Club';
const TAGLINE = 'Tip $0.001 in USDC. The dancer takes the stage.';
const CHIPS = ['x402', 'Solana', 'MCP'];

/** The card: a neon sign on the left, a spotlit stage and pole on the right. */
export function cardHtml({ width, height, compact = false }) {
	const titleSize = compact ? Math.round(height * 0.15) : Math.round(height * 0.14);
	const tagSize = Math.round(height * 0.046);
	const chipSize = Math.round(height * 0.036);
	const stageW = Math.round(width * 0.36);
	return `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${width}px;height:${height}px;overflow:hidden}
body{font-family:system-ui,-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;
	background:radial-gradient(ellipse 60% 80% at 78% 30%,#3a0a4d 0%,#160622 55%,#07030c 100%);color:#fff;position:relative}
.grid{position:absolute;inset:auto 0 0 0;height:42%;
	background:linear-gradient(transparent,#07030c 95%),
	repeating-linear-gradient(90deg,rgba(255,61,201,.16) 0 1px,transparent 1px 64px),
	repeating-linear-gradient(0deg,rgba(54,230,255,.12) 0 1px,transparent 1px 40px);
	transform:perspective(500px) rotateX(55deg);transform-origin:bottom}
.copy{position:absolute;left:${Math.round(width * 0.065)}px;top:50%;transform:translateY(-50%);width:${Math.round(width * 0.6)}px}
.kicker{font-size:${chipSize}px;letter-spacing:.32em;text-transform:uppercase;color:#36e6ff;
	text-shadow:0 0 12px rgba(54,230,255,.8);margin-bottom:${Math.round(height * 0.03)}px;font-weight:600}
h1{font-size:${titleSize}px;line-height:.98;font-weight:900;letter-spacing:-.02em;color:#ffe9fb;
	text-shadow:0 0 6px #ff3dc9,0 0 22px #ff3dc9,0 0 48px rgba(255,61,201,.75),0 0 90px rgba(255,61,201,.45)}
h1 span{display:block;color:#e9fdff;text-shadow:0 0 6px #36e6ff,0 0 22px #36e6ff,0 0 48px rgba(54,230,255,.7)}
p{margin-top:${Math.round(height * 0.05)}px;font-size:${tagSize}px;line-height:1.3;color:#f3dcff;font-weight:500;max-width:100%;text-wrap:balance}
.chips{display:flex;gap:${Math.round(chipSize * 0.6)}px;margin-top:${Math.round(height * 0.05)}px}
.chip{font-size:${chipSize}px;font-weight:700;padding:.35em .9em;border-radius:999px;border:2px solid #ff3dc9;color:#ffd6f4;
	box-shadow:0 0 14px rgba(255,61,201,.55),inset 0 0 10px rgba(255,61,201,.35);background:rgba(255,61,201,.08)}
.chip:nth-child(2){border-color:#36e6ff;color:#d8fbff;box-shadow:0 0 14px rgba(54,230,255,.55),inset 0 0 10px rgba(54,230,255,.35);background:rgba(54,230,255,.08)}
.chip:nth-child(3){border-color:#b47bff;color:#eadcff;box-shadow:0 0 14px rgba(180,123,255,.55),inset 0 0 10px rgba(180,123,255,.35);background:rgba(180,123,255,.08)}
svg.stage{position:absolute;right:${Math.round(width * 0.04)}px;bottom:0;width:${stageW}px;height:${height}px}
.price{position:absolute;right:${Math.round(width * 0.05)}px;top:${Math.round(height * 0.08)}px;font-size:${chipSize}px;font-weight:800;
	color:#0b0410;background:#36e6ff;padding:.3em .7em;border-radius:8px;box-shadow:0 0 22px rgba(54,230,255,.8);transform:rotate(4deg)}
.price b{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
</style></head><body>
<div class="grid"></div>
<svg class="stage" viewBox="0 0 400 ${Math.round(400 * height / stageW)}" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
	<defs>
		<linearGradient id="beam" x1="0" y1="0" x2="0" y2="1">
			<stop offset="0" stop-color="#ff7be0" stop-opacity=".75"/>
			<stop offset="1" stop-color="#ff3dc9" stop-opacity="0"/>
		</linearGradient>
		<linearGradient id="beam2" x1="0" y1="0" x2="0" y2="1">
			<stop offset="0" stop-color="#7ff2ff" stop-opacity=".5"/>
			<stop offset="1" stop-color="#36e6ff" stop-opacity="0"/>
		</linearGradient>
		<linearGradient id="chrome" x1="0" y1="0" x2="1" y2="0">
			<stop offset="0" stop-color="#6b5a7a"/><stop offset=".45" stop-color="#fff"/><stop offset="1" stop-color="#5b4a6a"/>
		</linearGradient>
		<radialGradient id="pool" cx=".5" cy=".5" r=".5">
			<stop offset="0" stop-color="#ff3dc9" stop-opacity=".7"/><stop offset="1" stop-color="#ff3dc9" stop-opacity="0"/>
		</radialGradient>
		<filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6"/></filter>
	</defs>
	<g transform="translate(0 ${Math.round(400 * height / stageW) - 548})">
		<polygon points="200,0 70,470 330,470" fill="url(#beam)"/>
		<polygon points="60,10 8,470 168,470" fill="url(#beam2)" opacity=".7"/>
		<polygon points="340,10 232,470 392,470" fill="url(#beam2)" opacity=".7"/>
		<ellipse cx="200" cy="470" rx="190" ry="40" fill="url(#pool)"/>
		<ellipse cx="200" cy="468" rx="150" ry="26" fill="#1a0826" stroke="#ff3dc9" stroke-width="4" filter="url(#glow)"/>
		<ellipse cx="200" cy="468" rx="150" ry="26" fill="#1a0826" stroke="#ff8fe6" stroke-width="2.5"/>
		<rect x="50" y="468" width="300" height="34" fill="#12061b"/>
		<ellipse cx="200" cy="502" rx="150" ry="26" fill="#12061b" stroke="#36e6ff" stroke-width="2" opacity=".9"/>
		<rect x="194" y="20" width="12" height="450" rx="6" fill="url(#chrome)"/>
		<rect x="192" y="20" width="16" height="450" rx="8" fill="none" stroke="#ff9ff0" stroke-width="1" opacity=".5" filter="url(#glow)"/>
		<ellipse cx="200" cy="18" rx="28" ry="8" fill="#2a1038" stroke="#ff3dc9" stroke-width="2"/>
		<circle cx="200" cy="10" r="10" fill="#fff" filter="url(#glow)"/>
		<circle cx="200" cy="10" r="5" fill="#fff"/>
	</g>
</svg>
${compact ? '' : `<div class="price">tip <b>$0.001</b></div>`}
<div class="copy">
	<div class="kicker">HTTP 402 · Payment Required</div>
	<h1>x402<span>Strip Club</span></h1>
	<p>${TAGLINE}</p>
	<div class="chips">${CHIPS.map((c) => `<div class="chip">${c}</div>`).join('')}</div>
</div>
</body></html>`;
}

async function compress(sharp, buf, file) {
	for (const colors of [256, 128, 64]) {
		const out = await sharp(buf).png({ palette: true, colors, effort: 10, compressionLevel: 9, dither: 0.6 }).toBuffer();
		if (out.length <= MAX_BYTES || colors === 64) {
			const { writeFileSync } = await import('node:fs');
			writeFileSync(file, out);
			return out.length;
		}
	}
}

function serveStatic(dir) {
	const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
		'.svg': 'image/svg+xml', '.png': 'image/png', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.hdr': 'application/octet-stream',
		'.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
	const server = createServer((req, res) => {
		let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
		let f = join(dir, p);
		if (!f.startsWith(dir)) { res.writeHead(403).end(); return; }
		if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
		if (!existsSync(f)) { res.writeHead(404).end('not found'); return; }
		res.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' });
		res.end(readFileSync(f));
	});
	return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

async function main() {
	const { chromium } = await import('playwright');
	const sharp = (await import('sharp')).default;
	mkdirSync(OUT, { recursive: true });
	const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
	try {
		const cards = [
			{ file: 'og.png', width: 1200, height: 630 },
			{ file: 'banner.png', width: 1280, height: 640 },
		];
		for (const c of cards) {
			const page = await browser.newPage({ viewport: { width: c.width, height: c.height } });
			await page.setContent(cardHtml(c), { waitUntil: 'load' });
			const buf = await page.screenshot({ type: 'png' });
			await page.close();
			const size = await compress(sharp, buf, join(OUT, c.file));
			console.log(`[media] ${c.file} ${c.width}x${c.height} ${(size / 1024).toFixed(1)} KB`);
		}

		if (process.argv.includes('--screenshot')) {
			const dir = resolve(ROOT, 'dist-static');
			if (!existsSync(join(dir, 'index.html'))) {
				console.warn('[media] dist-static/ not built; run `npm run build:static` first. Skipping screenshot.');
				return;
			}
			const server = await serveStatic(dir);
			const url = `http://127.0.0.1:${server.address().port}/${process.env.SCREENSHOT_QUERY ?? '?express'}`;
			const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
			const errors = [];
			page.on('pageerror', (e) => errors.push(e.message));
			await page.goto(url, { waitUntil: 'load' });
			const gl = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
			await page.waitForTimeout(Number(process.env.SCREENSHOT_WAIT_MS ?? 25000));
			const buf = await page.screenshot({ type: 'png' });
			server.close();
			if (!gl) {
				console.warn('[media] no WebGL2 in headless Chromium; skipping screenshot');
				return;
			}
			const raw = join(OUT, 'screenshot.png');
			const out = await sharp(buf).png({ palette: true, colors: 256, effort: 10, compressionLevel: 9, dither: 0.8 }).toBuffer();
			const { writeFileSync } = await import('node:fs');
			writeFileSync(raw, out);
			console.log(`[media] screenshot.png 1280x720 ${(out.length / 1024).toFixed(1)} KB${errors.length ? ` (page errors: ${errors.slice(0, 3).join(' | ')})` : ''}`);
		}
	} finally {
		await browser.close();
	}
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main().catch((err) => {
		console.error(err);
		process.exit(1);
	});
}
