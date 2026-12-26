const NOTE_TEXT = 'I made this on my ipad';
const TYPE_INTERVAL_MS = 38;
const CARET_LINGER_MS = 550;

let noteEl: HTMLDivElement | null = null;
let srEl: HTMLSpanElement | null = null;
let charsEl: HTMLSpanElement | null = null;
let caretEl: HTMLSpanElement | null = null;
let activeTarget: HTMLElement | null = null;
let typeTimerId: number | null = null;
let caretTimerId: number | null = null;
let globalListenersAttached = false;

function clamp(val: number, min: number, max: number): number {
	if (min > max) return val;
	return Math.min(max, Math.max(min, val));
}

function clearTimers(): void {
	if (typeTimerId !== null) {
		window.clearTimeout(typeTimerId);
		typeTimerId = null;
	}
	if (caretTimerId !== null) {
		window.clearTimeout(caretTimerId);
		caretTimerId = null;
	}
}

function ensureNoteElements(): HTMLDivElement {
	if (noteEl) return noteEl;

	const el = document.createElement('div');
	el.className = 'doodle-note';
	el.setAttribute('role', 'status');

	const sr = document.createElement('span');
	sr.className = 'sr-only';

	const body = document.createElement('span');
	body.className = 'doodle-note__body';
	body.setAttribute('aria-hidden', 'true');

	const sizer = document.createElement('span');
	sizer.className = 'doodle-note__sizer';
	sizer.textContent = NOTE_TEXT;

	const typed = document.createElement('span');
	typed.className = 'doodle-note__typed';

	const chars = document.createElement('span');
	chars.className = 'doodle-note__chars';

	const caret = document.createElement('span');
	caret.className = 'doodle-note__caret';

	typed.append(chars, caret);
	body.append(sizer, typed);

	const arrow = document.createElement('span');
	arrow.className = 'doodle-note__arrow';
	arrow.setAttribute('aria-hidden', 'true');

	el.append(sr, body, arrow);
	document.body.appendChild(el);

	noteEl = el;
	srEl = sr;
	charsEl = chars;
	caretEl = caret;
	return el;
}

/** Positions the visible message bubble centered directly above the active illustration. */
export function positionIllustrationNote(): void {
	if (!noteEl || !activeTarget || !activeTarget.isConnected) return;

	const rect = activeTarget.getBoundingClientRect();
	const bubbleW = noteEl.offsetWidth;
	const bubbleH = noteEl.offsetHeight;
	const viewportW = document.documentElement.clientWidth;
	const scrollX = window.scrollX || document.documentElement.scrollLeft || 0;
	const scrollY = window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;

	const targetCenterX = rect.left + rect.width / 2;
	const clampedViewportLeft = clamp(
		targetCenterX - bubbleW / 2,
		8,
		Math.max(8, viewportW - bubbleW - 8)
	);
	const arrowX = clamp(targetCenterX - clampedViewportLeft, 14, Math.max(14, bubbleW - 14));
	const docLeft = clampedViewportLeft + scrollX;
	const docTop = Math.max(8, rect.top + scrollY - bubbleH - 10);

	noteEl.style.setProperty('--note-arrow-x', `${arrowX.toFixed(1)}px`);
	noteEl.style.left = `${docLeft.toFixed(1)}px`;
	noteEl.style.top = `${docTop.toFixed(1)}px`;
}

/** Hides the active illustration message bubble and clears any running typing timer. */
export function hideIllustrationNote(): void {
	clearTimers();
	activeTarget = null;
	if (!noteEl) return;
	noteEl.classList.remove('is-visible');
	if (srEl) srEl.textContent = '';
	if (charsEl) charsEl.textContent = '';
}

/** Syncs bubble position when its anchor moves, or dismisses if another doodle starts dragging. */
export function syncNoteForDraggedDoodle(el: HTMLElement): void {
	if (!activeTarget) return;
	if (activeTarget === el) {
		positionIllustrationNote();
	} else {
		hideIllustrationNote();
	}
}

function startTyping(): void {
	if (!charsEl || !caretEl) return;
	const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	caretEl.classList.remove('is-done');

	if (reducedMotion) {
		charsEl.textContent = NOTE_TEXT;
		caretEl.classList.add('is-done');
		return;
	}

	let idx = 0;
	charsEl.textContent = '';

	const tick = () => {
		if (!charsEl || !caretEl || !activeTarget) return;
		idx += 1;
		charsEl.textContent = NOTE_TEXT.slice(0, idx);
		if (idx < NOTE_TEXT.length) {
			typeTimerId = window.setTimeout(tick, TYPE_INTERVAL_MS);
		} else {
			typeTimerId = null;
			caretTimerId = window.setTimeout(() => {
				caretEl?.classList.add('is-done');
				caretTimerId = null;
			}, CARET_LINGER_MS);
		}
	};

	typeTimerId = window.setTimeout(tick, 40);
}

/** Toggles or opens the typed iPad message bubble above the clicked illustration. */
export function toggleIllustrationNote(target: HTMLElement): void {
	if (activeTarget === target) {
		hideIllustrationNote();
		return;
	}

	clearTimers();
	const el = ensureNoteElements();
	activeTarget = target;

	if (srEl) srEl.textContent = NOTE_TEXT;
	if (charsEl) charsEl.textContent = '';

	el.classList.remove('is-visible');
	void el.offsetWidth;
	el.classList.add('is-visible');
	positionIllustrationNote();

	startTyping();
}

/** Binds global outside-dismiss/resize listeners and non-draggable illustration click handlers. */
export function initIllustrationNotes(): void {
	const nameDoodles = document.querySelectorAll<HTMLElement>('.name-art-doodle');
	for (const el of nameDoodles) {
		if (el.dataset.noteInit === '1') continue;
		el.dataset.noteInit = '1';
		el.addEventListener('click', (e) => {
			e.stopPropagation();
			toggleIllustrationNote(el);
		});
	}

	if (globalListenersAttached) return;
	globalListenersAttached = true;

	document.addEventListener('pointerdown', (e) => {
		if (!activeTarget) return;
		const hit = e.target;
		if (hit instanceof Element && hit.closest('.scattered-doodle, .name-art-doodle, .doodle-note')) {
			return;
		}
		hideIllustrationNote();
	});

	document.addEventListener('keydown', (e) => {
		if (e.key === 'Escape' && activeTarget) {
			hideIllustrationNote();
		}
	});

	window.addEventListener('resize', () => {
		if (activeTarget) positionIllustrationNote();
	});
}
