// Check a translation against src/i18n/en.js: same keys, same {placeholders},
// same markup tags (<b> <kbd> <code> <strong> <em> <a>), nothing empty.
//
//   node scripts/i18n-check.mjs es pt-BR ja ko zh-CN
//
// tests/client/i18n.test.js runs the same check for every locale.

import { fileURLToPath } from 'node:url';

const tokens = (s, re) => [...s.matchAll(re)].map((m) => m[0]).sort();
const PLACEHOLDER = /\{\w+\}/g;
const TAG = /<\/?(?:b|strong|em|kbd|code|a)>/g;

/** @returns {string[]} problems, empty when the locale is complete */
export function checkLocale(en, tr) {
	const problems = [];
	for (const key of Object.keys(en)) {
		if (!Object.hasOwn(tr, key)) { problems.push(`missing: ${key}`); continue; }
		const value = tr[key];
		if (typeof value !== 'string' || !value.trim()) { problems.push(`empty: ${key}`); continue; }
		if (tokens(en[key], PLACEHOLDER).join() !== tokens(value, PLACEHOLDER).join()) problems.push(`placeholders differ: ${key}`);
		if (tokens(en[key], TAG).join() !== tokens(value, TAG).join()) problems.push(`tags differ: ${key}`);
	}
	for (const key of Object.keys(tr)) if (!Object.hasOwn(en, key)) problems.push(`not in en.js: ${key}`);
	return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const en = (await import('../src/i18n/en.js')).default;
	let failed = false;
	for (const locale of process.argv.slice(2)) {
		const tr = (await import(`../src/i18n/${locale}.js`)).default;
		const problems = checkLocale(en, tr);
		console.log(`${locale}: ${Object.keys(tr).length}/${Object.keys(en).length} keys, ${problems.length} problems`);
		for (const p of problems) console.log(`  ${p}`);
		failed ||= problems.length > 0;
	}
	process.exit(failed ? 1 : 0);
}
