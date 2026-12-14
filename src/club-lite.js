// The club without 3D: the fallback src/main.js loads when this browser cannot
// start WebGL (no GPU, a blocklisted driver, a locked-down or headless
// browser). Everything that is not a picture still works: the pole cards with
// their Tip buttons, the live tip feed, the leaderboard and the viewer count.
//
// It reuses the page's own markup (#club-poles, #club-tip-feed, #club-lb-rows)
// and the same API, so a tip paid here dances on every 3D screen in the room.

import { DANCES } from './club-dances.js';
import { apiUrl, dancerName, getConfig, priceLabel } from './config.js';
import { fromAtomics } from '../shared/money.js';
import { showViewerCount } from './club-presence.js';
import { DANCER_LOOKS } from './club-dancers.js';

const FEED_MAX = 20;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const seen = new Set();

function usd(atomics) {
	if (atomics == null) return '';
	try { return '$' + fromAtomics(String(atomics), getConfig().decimals); } catch { return ''; }
}

function setStatus(text, kind = 'info') {
	const el = document.getElementById('club-status');
	if (!el) return;
	el.textContent = text;
	el.dataset.kind = kind;
	el.hidden = false;
	clearTimeout(setStatus._t);
	setStatus._t = setTimeout(() => { el.hidden = true; }, 4000);
}

function setConnection(ok) {
	const dot = document.getElementById('club-conn-dot');
	const label = document.getElementById('club-conn-label');
	if (dot) dot.classList.toggle('is-offline', !ok);
	if (label) label.textContent = ok ? 'Connected' : 'Reconnecting…';
}

function stripThreeD(reason) {
	document.body.classList.add('club-lite');
	for (const id of [
		'club-door', 'club-door-canvas', 'club-loader', 'club-journey', 'club-agent-switch',
		'club-minimap', 'club-controls-hint', 'club-door-prompt', 'club-bouncer-bubble',
		'club-joystick', 'club-bubbles', 'club-entrance', 'club-tags', 'club-venue-credit',
		'club-picker', 'club-audio-toggle', 'club-spatial-toggle',
	]) {
		document.getElementById(id)?.remove();
	}
	document.querySelectorAll('.club-toggle, .club-hint').forEach((el) => el.remove());

	const stage = document.getElementById('club-stage');
	const canvas = document.getElementById('club-canvas');
	canvas?.remove();
	if (stage && !stage.querySelector('.club-lite-notice')) {
		const notice = document.createElement('section');
		notice.className = 'club-lite-notice';
		notice.setAttribute('aria-labelledby', 'club-lite-title');
		notice.innerHTML = `
			<h2 id="club-lite-title">${reason === 'forced' ? 'The 2D club' : '3D is off in this browser'}</h2>
			<p>${reason === 'forced'
				? 'You opened the club without its 3D stage.'
				: 'This browser could not start WebGL, so the stage is not drawn here.'} Everything else works:
			pick a dancer, pick a routine and tip. Your tip plays on every 3D screen in the room and shows up in the live feed.</p>
			<p class="club-lite-mode">${getConfig().payments === 'x402'
				? `Tips are ${esc(priceLabel('tip'))} USDC on Solana, paid with x402.`
				: 'Demo mode: tips are free and no real money moves.'}</p>`;
		stage.prepend(notice);
	}
}

function renderPoles(onTip) {
	const list = document.getElementById('club-poles');
	if (!list) return;
	list.replaceChildren();
	for (const { id } of getConfig().dancers) {
		const name = dancerName(id);
		const card = document.createElement('div');
		card.className = 'club-pole-card';
		card.setAttribute('role', 'listitem');
		card.dataset.poleId = id;
		card.innerHTML = `
			<div class="club-pole-head">
				<div>
					<span class="club-dancer-name">${esc(name)}</span>
					<span class="club-dancer-bio">${esc(DANCER_LOOKS.find((d) => d.id === id)?.bio || '')}</span>
				</div>
			</div>
			<label class="club-pole-style">
				Style
				<select class="club-pole-select" data-dancer="${id}" aria-label="Dance style for ${esc(name)}">
					${DANCES.map((d) => `<option value="${d.key}">${esc(d.label)}</option>`).join('')}
				</select>
			</label>
			<button type="button" class="club-tip-btn" data-dancer="${id}" aria-label="Tip ${esc(name)} ${esc(priceLabel('tip'))} USDC">Tip ${esc(priceLabel('tip'))}</button>`;
		list.appendChild(card);
	}
	list.addEventListener('click', (e) => {
		const btn = e.target.closest('.club-tip-btn');
		if (!btn || btn.disabled) return;
		const dancer = btn.dataset.dancer;
		const dance = list.querySelector(`.club-pole-select[data-dancer="${dancer}"]`)?.value || DANCES[0].key;
		onTip({ dancer, dance, button: btn });
	});
}

function renderTip(row, { live = false } = {}) {
	const feed = document.getElementById('club-tip-feed');
	if (!feed || !row) return;
	const id = row.ticket_id ?? row.ticketId;
	if (id) {
		if (seen.has(id)) return;
		seen.add(id);
	}
	feed.querySelector('.club-feed-empty')?.remove();
	feed.querySelector('.tws-es')?.remove();
	const who = row.payer ? `${row.payer.slice(0, 4)}…${row.payer.slice(-4)}` : 'someone';
	const time = (() => {
		const d = new Date(row.created_at ?? row.startsAt ?? Date.now());
		return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	})();
	const el = document.createElement('div');
	el.className = 'club-tip-row' + (live ? ' is-live' : '');
	el.innerHTML = `
		<span class="club-tip-time">${esc(time)}</span>
		<span class="club-tip-mid"><span class="club-tip-who">${esc(who)}</span> tipped ${esc(dancerName(row.dancer))} &rarr; ${esc(row.label ?? row.dance ?? 'dance')}</span>
		<span class="club-tip-amt">${esc(usd(row.amount_atomics ?? row.amountAtomics))}</span>`;
	feed.prepend(el);
	for (const extra of Array.from(feed.children).slice(FEED_MAX)) extra.remove();
}

async function loadTips() {
	try {
		const res = await fetch(apiUrl('/api/club/tips?limit=20'), { cache: 'no-store' });
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const { tips = [] } = await res.json();
		for (const t of tips.slice().reverse()) renderTip(t);
		const feed = document.getElementById('club-tip-feed');
		if (feed && !feed.children.length) feed.innerHTML = '<div class="club-feed-empty">No tips yet. Be the first to tip a dancer!</div>';
	} catch {
		const st = document.getElementById('club-feed-status');
		if (st) { st.hidden = false; st.textContent = "Couldn't load tip history"; st.dataset.kind = 'error'; }
	}
}

function subscribe() {
	if (typeof EventSource !== 'function') return;
	let delay = 1000;
	let lbRefreshTimer = 0;
	const open = () => {
		const es = new EventSource(apiUrl('/api/club/tips/stream'));
		es.addEventListener('hello', () => { delay = 1000; setConnection(true); });
		es.addEventListener('tip', (e) => {
			try { renderTip(JSON.parse(e.data), { live: true }); } catch {}
			// A burst of tips (agents tip in loops) refreshes the board once.
			clearTimeout(lbRefreshTimer);
			lbRefreshTimer = setTimeout(refreshLeaderboard, 1500);
		});
		es.addEventListener('presence', (e) => {
			try { showViewerCount(JSON.parse(e.data)?.count); } catch {}
		});
		es.onerror = () => {
			es.close();
			setConnection(false);
			setTimeout(open, delay);
			delay = Math.min(delay * 2, 30_000);
		};
	};
	open();
}

let lbWindow = 'day';
let lbSeq = 0;
async function refreshLeaderboard() {
	const rowsEl = document.getElementById('club-lb-rows');
	if (!rowsEl) return;
	const seq = ++lbSeq;
	const win = lbWindow;
	try {
		const res = await fetch(apiUrl(`/api/club/leaderboard?window=${encodeURIComponent(win)}`), { cache: 'no-store' });
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const { rows = [] } = await res.json();
		if (seq !== lbSeq) return;
		if (!rows.some((r) => BigInt(r.total_atomics || '0') > 0n)) {
			rowsEl.innerHTML = '<div class="club-lb-empty">No tips in this window yet. Tip a dancer and take the top spot.</div>';
			return;
		}
		rowsEl.innerHTML = rows.map((r, i) => `
			<div class="club-lb-row">
				<span class="club-lb-rank${i < 3 ? ` is-${['gold', 'silver', 'bronze'][i]}` : ''}" aria-label="Rank ${i + 1}">${i + 1}</span>
				<span class="club-lb-name">${esc(dancerName(r.dancer))}</span>
				<span class="club-lb-amt">${BigInt(r.total_atomics || '0') > 0n ? esc(usd(r.total_atomics)) : '—'}</span>
				<span class="club-lb-tips" aria-label="${Number(r.tip_count) || 0} tips">${Number(r.tip_count) || 0}×</span>
			</div>`).join('');
	} catch {
		if (seq === lbSeq) rowsEl.innerHTML = '<div class="club-lb-empty club-lb-error">The leaderboard is unavailable right now.</div>';
	}
}

function bindLeaderboardTabs() {
	const tabs = document.querySelectorAll('.club-lb-tab');
	for (const tab of tabs) {
		tab.addEventListener('click', () => {
			lbWindow = tab.dataset.window || 'day';
			for (const t of tabs) {
				const on = t === tab;
				t.classList.toggle('is-active', on);
				t.setAttribute('aria-selected', on ? 'true' : 'false');
			}
			refreshLeaderboard();
		});
	}
	document.getElementById('club-lb-details')?.setAttribute('open', '');
}

async function tip({ dancer, dance, button }) {
	if (button.getAttribute('aria-busy') === 'true') return;
	const label = button.textContent;
	// aria-busy rather than disabled: a disabled button drops keyboard focus,
	// and the checkout hands focus back to this button when it closes.
	button.setAttribute('aria-busy', 'true');
	button.textContent = 'Paying…';
	try {
		const style = DANCES.find((d) => d.key === dance)?.label || dance;
		const out = await window.X402.pay({
			endpoint: apiUrl(`/api/x402/dance-tip?dancer=${encodeURIComponent(dancer)}&dance=${encodeURIComponent(dance)}`),
			merchant: getConfig().name,
			action: `Tip ${dancerName(dancer)}: ${style}`,
			autoConnect: true,
			autoClose: true,
		});
		const t = out?.result;
		if (!t?.ok) throw new Error(t?.message || 'The tip did not settle');
		renderTip({
			ticket_id: t.ticketId, dancer: t.dancer, label: t.label, payer: t.payer,
			amount_atomics: t.amountAtomics, created_at: t.startsAt,
		}, { live: true });
		setStatus(`${dancerName(t.dancer)} is dancing ${t.label} for you.`, 'ok');
		refreshLeaderboard();
	} catch (err) {
		if (err?.code !== 'cancelled') setStatus(err?.message || 'Tip failed', 'error');
	} finally {
		button.removeAttribute('aria-busy');
		button.textContent = label;
	}
}

// On phones the panel is a bottom sheet. With no stage to look at, start it
// open so the Tip buttons are in reach, and keep the handle working.
function bindSheet() {
	const handle = document.getElementById('club-sheet-handle');
	const sheet = document.getElementById('club-right');
	if (!handle || !sheet) return;
	const set = (open) => {
		sheet.classList.toggle('is-expanded', open);
		handle.setAttribute('aria-expanded', open ? 'true' : 'false');
	};
	handle.addEventListener('click', () => set(!sheet.classList.contains('is-expanded')));
	if (window.matchMedia?.('(max-width: 800px)').matches) set(true);
}

/** @param {{ reason?: 'no-webgl' | 'forced' }} [opts] */
export function startLiteClub({ reason = 'no-webgl' } = {}) {
	stripThreeD(reason);
	bindSheet();
	renderPoles(tip);
	bindLeaderboardTabs();
	setConnection(true);
	loadTips();
	subscribe();
	refreshLeaderboard();
	setInterval(() => { if (!document.hidden) refreshLeaderboard(); }, 30_000);
}
