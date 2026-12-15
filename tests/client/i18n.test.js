import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import EN from '../../src/i18n/en.js';
import { getLocale, loadLocale, LOCALES, pickLocale, renderTemplate, t } from '../../src/i18n.js';
import { DANCES } from '../../src/club-dances.js';
import { DANCER_LOOKS } from '../../src/club-dancers.js';
import { TRACK_LABELS } from '../../src/club-audio.js';
import { DRUNK_EXCHANGES, EXCHANGES, queueLineKey, REACTIONS, SOLO } from '../../src/club-queue.js';
import { CLUB_VARIANTS } from '../../src/club-variant.js';
import { ERROR_MESSAGES } from '../../src/pay/core.js';
import { pageMessages } from '../../scripts/i18n-page.mjs';
import { checkLocale } from '../../scripts/i18n-check.mjs';

const ROOT = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8');

function sourceFiles(dir) {
	const out = [];
	for (const name of readdirSync(dir)) {
		const p = join(dir, name);
		if (statSync(p).isDirectory()) out.push(...sourceFiles(p));
		else if (p.endsWith('.js')) out.push(p);
	}
	return out;
}

afterEach(() => loadLocale(undefined, { tags: ['en'] }));

describe('src/i18n/en.js and index.html', () => {
	const { text, attrs } = pageMessages(read('index.html'));

	it('every data-i18n element shows exactly its English message', () => {
		expect(text.size).toBeGreaterThan(40);
		for (const [key, values] of text) {
			for (const v of values) expect(EN[key], `index.html data-i18n="${key}"`).toBe(v);
		}
	});

	it('every data-i18n-attrs attribute holds exactly its English message', () => {
		expect(attrs.size).toBeGreaterThan(15);
		for (const [key, values] of attrs) {
			for (const v of values) expect(EN[key], `index.html data-i18n-attrs ${key}`).toBe(v);
		}
	});
});

describe('message keys used by the code exist in en.js', () => {
	it('every literal t(\'key\') in src/', () => {
		const missing = [];
		for (const file of sourceFiles(new URL('src', ROOT).pathname)) {
			for (const m of readFileSync(file, 'utf8').matchAll(/\bt\(\s*'([\w.$-]+)'/g)) {
				if (!Object.hasOwn(EN, m[1])) missing.push(`${file}: ${m[1]}`);
			}
		}
		expect(missing).toEqual([]);
	});

	it('keys built at runtime', () => {
		const keys = [
			...DANCES.map((d) => `dance.${d.key}`),
			...DANCER_LOOKS.map((d) => `dancer.bio.${d.id}`),
			...Object.keys(TRACK_LABELS).map((k) => `audio.track.${k}`),
			...Object.keys(ERROR_MESSAGES).map((k) => `pay.error.${k}`),
			...['connect', 'prepare', 'sign', 'settle'].map((k) => `pay.step.${k}`),
			...['popular', 'newest', 'name'].map((k) => `apk.sort.${k}`),
			...Object.values(CLUB_VARIANTS).flatMap((v) => [v.labelKey, ...v.sequence.map((s) => s.labelKey)]),
		];
		for (const k of keys) expect(Object.hasOwn(EN, k), k).toBe(true);
	});

	it('the English for runtime keys matches the module it translates', () => {
		for (const d of DANCES) expect(EN[`dance.${d.key}`]).toBe(d.label);
		for (const d of DANCER_LOOKS) expect(EN[`dancer.bio.${d.id}`]).toBe(d.bio);
		for (const [k, v] of Object.entries(TRACK_LABELS)) expect(EN[`audio.track.${k}`]).toBe(v);
	});

	it('every line of the queue chatter has its key, with the same English', () => {
		const speakers = new Set(['a', 'b', 'sober', 'drunk', 'head', 'second']);
		const lines = [];
		const walk = (v) => {
			if (typeof v === 'string') { if (!speakers.has(v)) lines.push(v); }
			else if (Array.isArray(v)) v.forEach(walk);
			else if (v && typeof v === 'object') Object.values(v).forEach(walk);
		};
		[EXCHANGES, DRUNK_EXCHANGES, SOLO, REACTIONS].forEach(walk);
		expect(lines.length).toBeGreaterThan(40);
		for (const line of lines) expect(EN[queueLineKey(line)], line).toBe(line);
	});
});

describe('translations', () => {
	for (const locale of Object.keys(LOCALES).filter((l) => l !== 'en')) {
		it(`${locale} has every key, placeholder and tag of en.js`, async () => {
			const tr = (await import(`../../src/i18n/${locale}.js`)).default;
			expect(checkLocale(EN, tr)).toEqual([]);
		});
	}
});

describe('pickLocale', () => {
	it.each([
		[['ja-JP', 'en'], 'ja'],
		[['pt-PT'], 'pt-BR'],
		[['pt'], 'pt-BR'],
		[['zh'], 'zh-CN'],
		[['zh-Hans-CN'], 'zh-CN'],
		[['zh-TW', 'ko'], 'ko'],
		[['zh-Hant', 'fr'], 'en'],
		[['es-MX'], 'es'],
		[['ES'], 'es'],
		[['de-DE', 'fr'], 'en'],
		[[null, undefined, '', 'ko-KR'], 'ko'],
		[[], 'en'],
	])('%j → %s', (tags, want) => {
		expect(pickLocale(tags)).toBe(want);
	});
});

describe('t() and loadLocale()', () => {
	it('fills placeholders and leaves unknown ones for slots', () => {
		expect(t('tip.button', { price: '$0.001' })).toBe('Tip $0.001');
		expect(t('feed.row', { dancer: 'Nyx' })).toBe('{who} tipped Nyx → {dance}');
		expect(t('no.such.key')).toBe('no.such.key');
	});

	it('loads a locale and falls back to English for a key it lacks', async () => {
		expect(await loadLocale(undefined, { tags: ['es'] })).toBe('es');
		expect(getLocale()).toBe('es');
		const es = (await import('../../src/i18n/es.js')).default;
		expect(t('page.lb.heading')).toBe(es['page.lb.heading']);
		expect(await loadLocale(undefined, { tags: ['de'] })).toBe('en');
		expect(t('page.lb.heading')).toBe('Leaderboard');
	});

	it('reads ?lang= before the browser languages and remembers it', async () => {
		const stored = new Map();
		const win = {
			location: { href: 'https://club.test/?lang=ko' },
			localStorage: { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) },
			navigator: { languages: ['ja-JP'] },
			document: { documentElement: { lang: 'en' } },
		};
		expect(await loadLocale(win)).toBe('ko');
		expect(stored.get('club:lang')).toBe('ko');
		expect(win.document.documentElement.lang).toBe('ko');
		win.location.href = 'https://club.test/';
		expect(await loadLocale(win)).toBe('ko');
	});
});

// A DOM just big enough for renderTemplate.
class Node_ {
	constructor(doc, type, name = '', value = '') {
		Object.assign(this, { ownerDocument: doc, nodeType: type, nodeName: name, value, childNodes: [], attrs: {}, parentNode: null });
	}
	appendChild(n) {
		if (n.nodeType === 11) { for (const c of [...n.childNodes]) this.appendChild(c); return n; }
		n.parentNode?.removeChild(n);
		n.parentNode = this;
		this.childNodes.push(n);
		return n;
	}
	removeChild(n) { this.childNodes = this.childNodes.filter((c) => c !== n); n.parentNode = null; }
	replaceChildren(...nodes) { for (const c of [...this.childNodes]) this.removeChild(c); for (const n of nodes) this.appendChild(n); }
	getAttribute(k) { return this.attrs[k] ?? null; }
	setAttribute(k, v) { this.attrs[k] = String(v); }
	cloneNode() { const c = new Node_(this.ownerDocument, this.nodeType, this.nodeName, this.value); c.attrs = { ...this.attrs }; return c; }
	descendants() { return this.childNodes.flatMap((c) => [c, ...c.descendants()]); }
	querySelectorAll(sel) {
		return this.descendants().filter((n) => n.nodeType === 1 && sel.split(',').some((s) => {
			s = s.trim();
			if (s === 'a') return n.nodeName === 'a';
			const m = /^\[([\w-]+)\]$/.exec(s);
			return m ? Object.hasOwn(n.attrs, m[1]) : false;
		}));
	}
	get html() {
		if (this.nodeType === 3) return this.value.replace(/&/g, '&amp;').replace(/</g, '&lt;');
		const inner = this.childNodes.map((c) => c.html).join('');
		if (this.nodeType !== 1) return inner;
		const attrs = Object.entries(this.attrs).map(([k, v]) => ` ${k}="${v}"`).join('');
		return `<${this.nodeName}${attrs}>${inner}</${this.nodeName}>`;
	}
}
function fakeDocument() {
	const doc = {};
	doc.createElement = (name) => new Node_(doc, 1, name);
	doc.createTextNode = (v) => new Node_(doc, 3, '#text', v);
	doc.createDocumentFragment = () => new Node_(doc, 11);
	return doc;
}

describe('renderTemplate', () => {
	function el(build) {
		const doc = fakeDocument();
		const root = doc.createElement('p');
		build?.(doc, root);
		return root;
	}

	it('builds the allowed tags and keeps links and price slots from the element', () => {
		const p = el((doc, root) => {
			const a = doc.createElement('a');
			a.setAttribute('href', 'llms.txt');
			a.appendChild(doc.createTextNode('llms.txt'));
			const price = doc.createElement('span');
			price.setAttribute('data-price', 'tip');
			price.appendChild(doc.createTextNode('$0.001'));
			root.appendChild(a);
			root.appendChild(price);
		});
		renderTemplate(p, 'Lee <a>la guía</a>: <b>{tip} USDC</b> <kbd>E</kbd>');
		expect(p.html).toBe('<p>Lee <a href="llms.txt">la guía</a>: <b><span data-price="tip">$0.001</span> USDC</b> <kbd>E</kbd></p>');
	});

	it('inserts vars as text, never as markup', () => {
		const p = el();
		renderTemplate(p, '{who} tipped {dancer}', { who: '<img src=x onerror=alert(1)>', dancer: '<b>Nyx</b>' });
		expect(p.html).toBe('<p>&lt;img src=x onerror=alert(1)>&lt;b>Nyx&lt;/b></p>');
		expect(p.descendants().filter((n) => n.nodeType === 1)).toEqual([]);
	});

	it('leaves tags outside the allow-list and unknown slots as text', () => {
		const p = el();
		renderTemplate(p, '<script>x</script> <img> {nope}');
		expect(p.descendants().every((n) => n.nodeType === 3)).toBe(true);
		expect(p.childNodes.map((n) => n.value).join('')).toBe('<script>x</script> <img> {nope}');
	});

	it('a translated sentence can put the slots in any order', () => {
		const p = el((doc, root) => {
			const who = doc.createElement('span');
			who.setAttribute('data-slot', 'who');
			who.appendChild(doc.createTextNode('Ab12…cd34'));
			root.appendChild(who);
		});
		renderTemplate(p, '{dancer}に{who}がチップ', { dancer: 'Nyx' });
		expect(p.html).toBe('<p>Nyxに<span data-slot="who">Ab12…cd34</span>がチップ</p>');
	});
});
