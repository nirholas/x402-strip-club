// Read the English UI text out of index.html's data-i18n markup, in the
// template form src/i18n.js renders: <b>/<kbd>/<code>/<strong>/<em> kept
// without attributes, links as <a>...</a>, and children marked data-price="x"
// or data-slot="x" as {x}. Whitespace is collapsed.
//
//   node scripts/i18n-page.mjs        prints every key and its English text
//
// tests/client/i18n.test.js uses it to keep src/i18n/en.js equal to the page.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };

function decode(s) {
	return s.replace(/&(#?\w+);/g, (m, name) => ENTITIES[name] ?? m);
}

/** Inner HTML of the element whose open tag starts at `start`. */
function innerOf(html, start, tag) {
	const openEnd = html.indexOf('>', start) + 1;
	const re = new RegExp(`<(/?)${tag}(?=[\\s>])[^>]*>`, 'gi');
	re.lastIndex = openEnd;
	let depth = 1;
	for (let m; (m = re.exec(html));) {
		depth += m[1] ? -1 : 1;
		if (depth === 0) return html.slice(openEnd, m.index);
	}
	throw new Error(`unclosed <${tag}> at ${start}`);
}

/** Turn an element's inner HTML into the template form. */
export function toTemplate(inner) {
	let s = inner.replace(/<!--[\s\S]*?-->/g, '');
	// Slots: a span carrying data-price / data-slot becomes {name}.
	s = s.replace(/<span\b[^>]*\bdata-(?:price|slot)="([\w-]+)"[^>]*>[\s\S]*?<\/span>/g, '{$1}');
	s = s.replace(/<(\/?)(b|strong|em|kbd|code|a)\b[^>]*>/g, '<$1$2>');
	if (/<(?!\/?(?:b|strong|em|kbd|code|a)>)/.test(s)) throw new Error(`unsupported markup in: ${s.trim()}`);
	return decode(s).replace(/\s+/g, ' ').trim();
}

/**
 * @param {string} html
 * @returns {{ text: Map<string, string[]>, attrs: Map<string, string[]> }}
 *   every data-i18n key with the template of each element using it, and every
 *   data-i18n-attrs key with the attribute values it replaces
 */
export function pageMessages(html) {
	const text = new Map();
	const attrs = new Map();
	const add = (map, k, v) => map.set(k, [...(map.get(k) || []), v]);
	const openTag = /<([a-z][\w-]*)\b([^>]*)>/gi;
	for (let m; (m = openTag.exec(html));) {
		const [, tag, attrText] = m;
		const key = /\bdata-i18n="([^"]+)"/.exec(attrText)?.[1];
		if (key) add(text, key, toTemplate(innerOf(html, m.index, tag)));
		const pairs = /\bdata-i18n-attrs="([^"]+)"/.exec(attrText)?.[1];
		if (pairs) {
			for (const pair of pairs.split(';')) {
				const [attr, k] = pair.split(':').map((x) => x.trim());
				const value = new RegExp(`\\b${attr}="([^"]*)"`).exec(attrText)?.[1];
				if (value === undefined) throw new Error(`${k}: <${tag}> has no ${attr} attribute`);
				add(attrs, k, decode(value));
			}
		}
	}
	return { text, attrs };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
	const { text, attrs } = pageMessages(html);
	const all = new Map();
	for (const [k, v] of [...text, ...attrs]) all.set(k, [...(all.get(k) || []), ...v]);
	for (const [k, v] of [...all].sort(([a], [b]) => a.localeCompare(b))) {
		const uniq = [...new Set(v)];
		process.stdout.write(`\t'${k}': ${JSON.stringify(uniq[0])},${uniq.length > 1 ? ` // CONFLICT: ${JSON.stringify(uniq.slice(1))}` : ''}\n`);
	}
}
