// UI language for the club page.
//
// English lives in src/i18n/en.js and, for the static markup, in index.html
// itself (crawlers and no-JS visitors read it; tests/client/i18n.test.js keeps
// the two equal). Other locales load on demand before the scene starts:
//
//   ?lang=ja            pick a language (remembered in localStorage)
//   navigator.languages otherwise, falling back to English
//
// Messages are plain strings with {name} placeholders. Strings rendered into
// the page with markup use a tiny template language instead of innerHTML:
// <b> <strong> <em> <kbd> <code> are created fresh, <a>...</a> reuses the
// element's own links in order (href kept), and {slot} reuses the element's
// own child marked data-price="slot" or data-slot="slot".

import EN from './i18n/en.js';

/** Supported locales and their names in their own language. */
export const LOCALES = Object.freeze({
	en: 'English',
	es: 'Español',
	'pt-BR': 'Português (Brasil)',
	ja: '日本語',
	ko: '한국어',
	'zh-CN': '简体中文',
});

const LOADERS = {
	es: () => import('./i18n/es.js'),
	'pt-BR': () => import('./i18n/pt-BR.js'),
	ja: () => import('./i18n/ja.js'),
	ko: () => import('./i18n/ko.js'),
	'zh-CN': () => import('./i18n/zh-CN.js'),
};

const STORAGE_KEY = 'club:lang';

let current = 'en';
let messages = EN;

/**
 * Best supported locale for a list of BCP 47 tags, most preferred first.
 * `pt-PT` and `pt` get pt-BR; `zh`, `zh-Hans` and `zh-SG` get zh-CN, while
 * Traditional Chinese (zh-TW, zh-HK, zh-Hant) falls through to the next tag.
 * @param {Array<string|null|undefined>} tags
 */
export function pickLocale(tags) {
	for (const raw of tags) {
		if (typeof raw !== 'string' || !raw.trim()) continue;
		const tag = raw.trim().replace(/_/g, '-').toLowerCase();
		const exact = Object.keys(LOCALES).find((l) => l.toLowerCase() === tag);
		if (exact) return exact;
		const [lang, ...rest] = tag.split('-');
		if (lang === 'zh') {
			if (rest.some((p) => p === 'hant' || p === 'tw' || p === 'hk' || p === 'mo')) continue;
			return 'zh-CN';
		}
		if (lang === 'pt') return 'pt-BR';
		if (Object.hasOwn(LOCALES, lang)) return lang;
	}
	return 'en';
}

/** The tags to try: the URL, the saved choice, then the browser's list. */
function requestedTags(win) {
	const tags = [];
	let fromUrl = null;
	try {
		fromUrl = new URL(win.location.href).searchParams.get('lang');
	} catch { /* no location */ }
	if (fromUrl) {
		tags.push(fromUrl);
		try {
			win.localStorage?.setItem(STORAGE_KEY, pickLocale([fromUrl]));
		} catch { /* storage disabled */ }
	}
	try {
		tags.push(win.localStorage?.getItem(STORAGE_KEY));
	} catch { /* storage disabled */ }
	const nav = win.navigator;
	if (nav) tags.push(...(nav.languages?.length ? nav.languages : [nav.language]));
	return tags;
}

/**
 * Pick the locale and load its messages. Call once, before anything renders
 * text. Never throws: a locale that fails to load leaves English in place.
 * @param {any} [win]
 * @param {{ tags?: string[] }} [opts] explicit tags instead of the browser's
 * @returns {Promise<string>} the active locale
 */
export async function loadLocale(win = globalThis.window, { tags } = {}) {
	const locale = pickLocale(tags || (win ? requestedTags(win) : []));
	messages = EN;
	current = 'en';
	if (locale !== 'en') {
		try {
			const mod = await LOADERS[locale]();
			messages = { ...EN, ...mod.default };
			current = locale;
		} catch { /* keep English */ }
	}
	try {
		if (win?.document?.documentElement) win.document.documentElement.lang = current;
	} catch { /* read-only document */ }
	return current;
}

/** Remember a choice and reload, so every module renders in it. */
export function switchLocale(locale, win = globalThis.window) {
	try {
		win.localStorage?.setItem(STORAGE_KEY, locale);
	} catch { /* storage disabled */ }
	try {
		const url = new URL(win.location.href);
		url.searchParams.set('lang', locale);
		win.location.assign(url.toString());
	} catch { /* no location */ }
}

export function getLocale() {
	return current;
}

/**
 * The message for `key` in the active locale (English when missing), with
 * {name} placeholders filled from `vars`. Placeholders without a value stay
 * as written, so renderTemplate can fill them with slots.
 * @param {string} key
 * @param {Record<string, unknown>} [vars]
 */
export function t(key, vars) {
	const msg = messages[key] ?? EN[key] ?? key;
	if (!vars) return msg;
	return msg.replace(/\{(\w+)\}/g, (m, name) => (Object.hasOwn(vars, name) ? String(vars[name]) : m));
}

/** Locale-aware formatting for counts shown in the UI. */
export function formatCount(n) {
	try {
		return new Intl.NumberFormat(current).format(n);
	} catch {
		return String(n);
	}
}

const TAGS = new Set(['b', 'strong', 'em', 'kbd', 'code']);
const TOKEN = /<(\/?)(b|strong|em|kbd|code|a)>|\{(\w+)\}/g;

/**
 * Replace `el`'s content with `template`, built from DOM nodes (no innerHTML).
 * Links and slots come from the element's current children, so their
 * attributes (href, data-price) survive translation. A {name} found in `vars`
 * becomes a text node: values are never parsed as markup.
 * @param {Element} el
 * @param {string} template a raw message (t(key) without vars)
 * @param {Record<string, unknown>} [vars]
 */
export function renderTemplate(el, template, vars = {}) {
	const doc = el.ownerDocument;
	const links = [...el.querySelectorAll('a')];
	const slots = new Map();
	for (const s of el.querySelectorAll('[data-price], [data-slot]')) {
		const name = s.getAttribute('data-slot') || s.getAttribute('data-price');
		if (!slots.has(name)) slots.set(name, s);
	}
	const root = doc.createDocumentFragment();
	const stack = [root];
	let linkIndex = 0;
	let last = 0;
	const text = (s) => {
		if (s) stack[stack.length - 1].appendChild(doc.createTextNode(s));
	};
	for (const m of template.matchAll(TOKEN)) {
		text(template.slice(last, m.index));
		last = m.index + m[0].length;
		const [, close, tag, slot] = m;
		if (slot && Object.hasOwn(vars, slot)) {
			text(String(vars[slot] ?? ''));
		} else if (slot) {
			const node = slots.get(slot);
			if (node) {
				slots.delete(slot);
				stack[stack.length - 1].appendChild(node);
			} else {
				text(m[0]);
			}
		} else if (close) {
			if (stack.length > 1) stack.pop();
		} else {
			const node = tag === 'a'
				? links[linkIndex++]?.cloneNode(false) || doc.createElement('span')
				: doc.createElement(TAGS.has(tag) ? tag : 'span');
			stack[stack.length - 1].appendChild(node);
			stack.push(node);
		}
	}
	text(template.slice(last));
	el.replaceChildren(root);
}

function translateElement(el) {
	const key = el.getAttribute('data-i18n');
	if (!Object.hasOwn(messages, key)) return;
	const msg = t(key);
	if (/[<{]/.test(msg)) renderTemplate(el, msg);
	else el.textContent = msg;
}

let observer = null;

/**
 * Translate the static markup: `data-i18n="key"` replaces the element's
 * content, `data-i18n-attrs="aria-label:key;title:key"` sets attributes.
 * Elements added later that carry data-i18n (the WebGL fallback panel from
 * src/webgl-support.js) are translated as they appear. Does nothing in
 * English, which the markup and the modules already hold.
 */
export function translatePage(root = globalThis.document) {
	if (current === 'en' || !root) return;
	if (!observer && typeof MutationObserver === 'function' && root.body) {
		observer = new MutationObserver((records) => {
			for (const r of records) {
				for (const node of r.addedNodes) {
					if (node.nodeType !== 1) continue;
					if (node.hasAttribute('data-i18n')) translateElement(node);
					for (const el of node.querySelectorAll('[data-i18n]')) translateElement(el);
				}
			}
		});
		observer.observe(root.body, { childList: true, subtree: true });
	}
	for (const el of root.querySelectorAll('[data-i18n]')) {
		translateElement(el);
	}
	for (const el of root.querySelectorAll('[data-i18n-attrs]')) {
		for (const pair of el.getAttribute('data-i18n-attrs').split(';')) {
			const [attr, key] = pair.split(':').map((s) => s.trim());
			if (attr && key && Object.hasOwn(messages, key)) el.setAttribute(attr, t(key));
		}
	}
}
