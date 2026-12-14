// Docs must match the code. These checks read the source instead of
// duplicating lists, so adding an env var, a route or an MCP tool without
// documenting it fails here.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { buildLlmsFull } from '../../server/discovery.mjs';
import { TOOL_NAMES } from '../../server/mcp/tools.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');

/** Environment variables the server reads in server/config.mjs. */
function configEnvVars() {
	const src = read('server/config.mjs');
	const names = new Set();
	for (const m of src.matchAll(/env\.([A-Z][A-Z0-9_]+)/g)) names.add(m[1]);
	for (const m of src.matchAll(/price\('([A-Z][A-Z0-9_]+)'/g)) names.add(m[1]);
	return [...names].sort();
}

/** Route paths registered in server/app.mjs's ROUTES table. */
function appRoutes() {
	const src = read('server/app.mjs');
	const start = src.indexOf('const ROUTES = {');
	expect(start, 'ROUTES table not found in server/app.mjs').toBeGreaterThan(-1);
	const table = src.slice(start);
	return [...new Set([...table.matchAll(/^\t\t'(\/[^']+)': \{/gm)].map((m) => m[1]))].sort();
}

describe('docs match the code', () => {
	it('finds what it checks (guards against the parsers silently matching nothing)', () => {
		expect(configEnvVars()).toEqual(expect.arrayContaining(['CLUB_PAYMENTS', 'CLUB_PAY_TO', 'CLUB_TIP_PRICE', 'DATABASE_URL']));
		expect(appRoutes()).toEqual(expect.arrayContaining(['/api/health', '/api/club/config']));
		expect(TOOL_NAMES).toContain('tip_dancer');
	});

	it('every server env var is in docs/configuration.md and .env.example', () => {
		const docs = read('docs/configuration.md');
		const example = read('.env.example');
		const missingDocs = configEnvVars().filter((name) => !docs.includes(name));
		const missingExample = configEnvVars().filter((name) => !example.includes(name));
		expect(missingDocs, 'add these to docs/configuration.md').toEqual([]);
		expect(missingExample, 'add these to .env.example').toEqual([]);
	});

	it('every API route is in docs/api.md', () => {
		const docs = read('docs/api.md');
		const missing = appRoutes().filter((path) => !docs.includes(path));
		expect(missing, 'document these routes in docs/api.md').toEqual([]);
	});

	it('every MCP tool is in docs/mcp.md and the README', () => {
		const mcp = read('docs/mcp.md');
		const readme = read('README.md');
		expect(TOOL_NAMES.filter((t) => !mcp.includes(`\`${t}\``)), 'docs/mcp.md').toEqual([]);
		expect(TOOL_NAMES.filter((t) => !readme.includes(`\`${t}\``)), 'README.md').toEqual([]);
	});

	it('llms-full.txt is up to date (run `npm run build:llms`)', () => {
		expect(read('llms-full.txt') === buildLlmsFull(), 'llms-full.txt is stale: run npm run build:llms').toBe(true);
	});

	it('package.json, server.json and the plugin manifests agree on name and version', () => {
		const pkg = JSON.parse(read('package.json'));
		const server = JSON.parse(read('server.json'));
		const plugin = JSON.parse(read('.claude-plugin/plugin.json'));
		const gemini = JSON.parse(read('gemini-extension.json'));
		expect(server.name).toBe(pkg.mcpName);
		expect(server.version).toBe(pkg.version);
		expect(server.packages[0].identifier).toBe(pkg.name);
		expect(server.packages[0].version).toBe(pkg.version);
		expect(plugin.version).toBe(pkg.version);
		expect(gemini.version).toBe(pkg.version);
	});

	it('translated READMEs link to each other and back to English', () => {
		const langs = ['zh-CN', 'ja', 'ko', 'es', 'pt-BR'];
		for (const lang of langs) {
			const text = read(`README.${lang}.md`);
			expect(text, `README.${lang}.md`).toContain('(README.md)');
			for (const other of langs.filter((l) => l !== lang)) expect(text, `README.${lang}.md → ${other}`).toContain(`(README.${other}.md)`);
		}
		for (const lang of langs) expect(read('README.md')).toContain(`(README.${lang}.md)`);
	});
});
