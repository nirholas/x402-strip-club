#!/usr/bin/env node
// Fast repository checks that need no browser, network or database:
//
//   1. every JS module parses (node --check)
//   2. shared/ stays isomorphic: no node: imports, no DOM globals
//   3. relative links in Markdown files point at files that exist
//   4. package.json version has a CHANGELOG entry
//
//   npm run check

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = new Set(['node_modules', 'dist', 'dist-static', '_site', '.git', 'coverage', 'test-results', 'three']);
const problems = [];

function walk(dir, out = []) {
	for (const name of readdirSync(dir)) {
		if (SKIP.has(name)) continue;
		const p = join(dir, name);
		const st = statSync(p, { throwIfNoEntry: false });
		if (!st) continue;
		if (st.isDirectory()) walk(p, out);
		else out.push(p);
	}
	return out;
}

const files = walk(ROOT);
const rel = (p) => relative(ROOT, p).split('\\').join('/');

// 1. Syntax.
const modules = files.filter((f) => /\.(m?js)$/.test(f) && !rel(f).startsWith('public/'));
for (const f of modules) {
	const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
	if (r.status !== 0) problems.push(`${rel(f)}: syntax error\n${(r.stderr || '').trim().split('\n').slice(0, 4).join('\n')}`);
}

// 2. Isomorphic shared/.
for (const f of files.filter((f) => rel(f).startsWith('shared/') && f.endsWith('.js'))) {
	const src = readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
	if (/from\s+['"]node:|require\(/.test(src)) problems.push(`${rel(f)}: shared/ must not import Node modules`);
	if (/\b(window|document|localStorage|navigator)\./.test(src)) problems.push(`${rel(f)}: shared/ must not touch DOM globals`);
}

// 3. Markdown links.
for (const f of files.filter((f) => f.endsWith('.md') && !rel(f).startsWith('public/three'))) {
	const src = readFileSync(f, 'utf8').replace(/```[\s\S]*?```/g, '');
	for (const m of src.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
		const href = m[1];
		if (/^(?:[a-z]+:|#|\/\/)/i.test(href)) continue;
		const target = resolve(dirname(f), decodeURIComponent(href.split('#')[0]));
		if (!existsSync(target)) problems.push(`${rel(f)}: broken link ${href}`);
	}
}

// 4. Changelog.
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const changelog = existsSync(join(ROOT, 'CHANGELOG.md')) ? readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8') : '';
if (!changelog.includes(`## ${pkg.version}`) && !changelog.includes(`## [${pkg.version}]`)) {
	problems.push(`CHANGELOG.md has no entry for ${pkg.version}`);
}

if (problems.length) {
	console.error(problems.map((p) => '✗ ' + p).join('\n'));
	console.error(`\n${problems.length} problem(s)`);
	process.exit(1);
}
console.log(`✓ ${modules.length} modules parse, shared/ is isomorphic, Markdown links resolve, CHANGELOG has ${pkg.version}`);
