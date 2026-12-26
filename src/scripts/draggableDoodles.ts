import {
	initIllustrationNotes,
	positionIllustrationNote,
	syncNoteForDraggedDoodle,
	toggleIllustrationNote,
} from './illustrationNotes';

interface DragOffset {
	dx: number;
	dy: number;
}

const offsets = new WeakMap<HTMLElement, DragOffset>();
let resizeListenerBound = false;

function getScrollTop(): number {
	return window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
}

function getDocumentHeight(): number {
	const mainBottom = document.querySelector('main')?.getBoundingClientRect().bottom;
	const scrollTop = getScrollTop();
	return Math.max(
		document.documentElement.scrollHeight,
		document.body.scrollHeight,
		mainBottom !== undefined ? mainBottom + scrollTop + 24 : 0
	);
}

function applyOffset(el: HTMLElement, dx: number, dy: number): void {
	el.style.setProperty('--doodle-dx', `${dx.toFixed(1)}px`);
	el.style.setProperty('--doodle-dy', `${dy.toFixed(1)}px`);
}

function clamp(val: number, min: number, max: number): number {
	if (min > max) return val;
	return Math.min(max, Math.max(min, val));
}

export function initDraggableDoodles(): void {
	initIllustrationNotes();
	const doodles = Array.from(document.querySelectorAll<HTMLElement>('.scattered-doodle'));
	if (doodles.length === 0) return;

	let topZIndex = 25;

	for (const el of doodles) {
		if (el.dataset.dragInit === '1') continue;
		el.dataset.dragInit = '1';
		if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
		offsets.set(el, { dx: 0, dy: 0 });

		let activePointerId: number | null = null;
		let startClientX = 0;
		let startClientY = 0;
		let baseDx = 0;
		let baseDy = 0;
		let minDx = 0;
		let maxDx = 0;
		let minDy = 0;
		let maxDy = 0;

		el.addEventListener('dragstart', (e) => e.preventDefault());

		el.addEventListener('pointerdown', (e) => {
			if (e.pointerType === 'mouse' && e.button !== 0) return;
			if (activePointerId !== null) return;

			e.preventDefault();
			activePointerId = e.pointerId;
			el.setPointerCapture(e.pointerId);
			el.classList.add('is-dragging');
			el.style.zIndex = String(++topZIndex);

			const state = offsets.get(el) ?? { dx: 0, dy: 0 };
			baseDx = state.dx;
			baseDy = state.dy;
			startClientX = e.clientX;
			startClientY = e.clientY;

			const rect = el.getBoundingClientRect();
			const viewportW = document.documentElement.clientWidth;
			const scrollTop = getScrollTop();
			const docHeight = getDocumentHeight();

			minDx = baseDx + (6 - rect.left);
			maxDx = baseDx + (viewportW - 6 - rect.right);
			minDy = baseDy + (8 - (rect.top + scrollTop));
			maxDy = baseDy + (docHeight - 8 - (rect.bottom + scrollTop));
		});

		el.addEventListener('pointermove', (e) => {
			if (e.pointerId !== activePointerId) return;

			const deltaX = e.clientX - startClientX;
			const deltaY = e.clientY - startClientY;
			const nextDx = clamp(baseDx + deltaX, minDx, maxDx);
			const nextDy = clamp(baseDy + deltaY, minDy, maxDy);
			offsets.set(el, { dx: nextDx, dy: nextDy });
			applyOffset(el, nextDx, nextDy);
			if (Math.hypot(deltaX, deltaY) >= 6) {
				syncNoteForDraggedDoodle(el);
			}
		});

		const finishDrag = (e: PointerEvent) => {
			if (e.pointerId !== activePointerId) return;
			activePointerId = null;
			el.classList.remove('is-dragging');
			if (el.hasPointerCapture(e.pointerId)) {
				el.releasePointerCapture(e.pointerId);
			}
			if (e.type === 'pointerup' && Math.hypot(e.clientX - startClientX, e.clientY - startClientY) < 6) {
				toggleIllustrationNote(el);
			}
		};

		el.addEventListener('keydown', (e) => {
			if (e.key === 'Enter' || e.key === ' ') {
				e.preventDefault();
				toggleIllustrationNote(el);
			}
		});

		el.addEventListener('pointerup', finishDrag);
		el.addEventListener('pointercancel', finishDrag);
	}

	if (resizeListenerBound) return;
	resizeListenerBound = true;
	window.addEventListener('resize', () => {
		const viewportW = document.documentElement.clientWidth;
		for (const el of document.querySelectorAll<HTMLElement>('.scattered-doodle')) {
			const state = offsets.get(el);
			if (!state || (state.dx === 0 && state.dy === 0)) continue;
			const rect = el.getBoundingClientRect();
			let nextDx = state.dx;
			if (rect.left < 6) nextDx += 6 - rect.left;
			else if (rect.right > viewportW - 6) nextDx -= rect.right - (viewportW - 6);
			if (nextDx !== state.dx) {
				state.dx = nextDx;
				applyOffset(el, state.dx, state.dy);
			}
		}
		positionIllustrationNote();
	});
}
