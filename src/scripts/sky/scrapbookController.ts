import { SmoothDragController } from './draggable';

interface CardEntry {
	id: string;
	element: HTMLElement;
	innerCard: HTMLElement | null;
	nx: number;
	ny: number;
	rotationRad: number;
	halfW: number;
	halfH: number;
}

function clamp(v: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, v));
}

function parseNumber(val: string | undefined, fallback: number): number {
	if (!val) return fallback;
	const n = Number.parseFloat(val);
	return Number.isFinite(n) ? n : fallback;
}

/**
 * Interactive scrapbook board controller.
 * Reuses SmoothDragController so photos and videos share the exact same
 * smooth pointer-capture, easing, touch safety, and keyboard interaction feel as sky clouds.
 */
export class ScrapbookController {
	private board: HTMLElement;
	private liveRegion: HTMLElement | null;
	private dragController: SmoothDragController<CardEntry>;
	private entries: CardEntry[] = [];
	private unregisterFns: Array<() => void> = [];

	private boardWidth = 1;
	private boardHeight = 1;
	private boardLeft = 0;
	private boardTop = 0;
	private topZ = 10;

	private rafId = 0;
	private lastTimestamp = 0;
	private liveClearTimer = 0;
	private destroyed = false;

	private resizeObserver: ResizeObserver | null = null;
	private motionQuery: MediaQueryList;
	private abortController = new AbortController();

	private constructor(board: HTMLElement) {
		this.board = board;
		this.liveRegion = board.parentElement?.querySelector<HTMLElement>('[data-scrapbook-live]') ?? null;
		this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
		this.dragController = new SmoothDragController<CardEntry>(this.motionQuery.matches);

		this.initCards();
		this.initVideos();
		this.bindEvents();
		this.measureBoard();
		this.syncAllPositions();
	}

	static mount(board: HTMLElement): ScrapbookController {
		return new ScrapbookController(board);
	}

	private initCards(): void {
		const nodes = this.board.querySelectorAll<HTMLElement>('[data-scrapbook-item]');
		const usedIds = new Set<string>();
		nodes.forEach((element, idx) => {
			const rawId = element.dataset.scrapbookId || `scrapbook-item-${idx}`;
			let id = rawId;
			let suffix = 2;
			while (usedIds.has(id)) {
				id = `${rawId}-${suffix++}`;
			}
			usedIds.add(id);
			element.dataset.scrapbookId = id;
			const nx = clamp(parseNumber(element.dataset.x, 50) / 100, 0.08, 0.92);
			const ny = clamp(parseNumber(element.dataset.y, 50) / 100, 0.1, 0.9);
			const rotDeg = parseNumber(element.dataset.rotation, 0);
			const initialZ = Math.round(parseNumber(element.dataset.z, idx + 1));
			this.topZ = Math.max(this.topZ, initialZ);
			element.style.zIndex = String(initialZ);
			element.style.left = '0px';
			element.style.top = '0px';

			const entry: CardEntry = {
				id,
				element,
				innerCard: element.querySelector<HTMLElement>('.scrapbook-card'),
				nx,
				ny,
				rotationRad: (rotDeg * Math.PI) / 180,
				halfW: 70,
				halfH: 90,
			};
			this.entries.push(entry);

			element.addEventListener('focusin', () => this.bringToFront(entry), {
				signal: this.abortController.signal,
			});

			const unregister = this.dragController.register({
				key: id,
				element,
				context: entry,
				getPosition: () => {
					this.refreshBoardOrigin();
					return {
						x: this.boardLeft + entry.nx * this.boardWidth,
						y: this.boardTop + entry.ny * this.boardHeight,
					};
				},
				setPosition: (clientX, clientY) => {
					const clamped = this.clampToBoard(entry, clientX - this.boardLeft, clientY - this.boardTop);
					entry.nx = clamped.nx;
					entry.ny = clamped.ny;
					this.positionCard(entry);
				},
				clampPosition: (rawClientX, rawClientY) => {
					const clamped = this.clampToBoard(entry, rawClientX - this.boardLeft, rawClientY - this.boardTop);
					return {
						x: this.boardLeft + clamped.nx * this.boardWidth,
						y: this.boardTop + clamped.ny * this.boardHeight,
					};
				},
				onDragStart: () => {
					this.refreshBoardOrigin();
					this.bringToFront(entry);
				},
				onDragCommit: ({ x, y }) => {
					const clamped = this.clampToBoard(entry, x - this.boardLeft, y - this.boardTop);
					entry.nx = clamped.nx;
					entry.ny = clamped.ny;
					this.announce(`${entry.element.dataset.label || 'Media item'} moved`);
				},
				onKeyboardStep: (dx, dy) => {
					this.bringToFront(entry);
					const px = entry.nx * this.boardWidth + dx;
					const py = entry.ny * this.boardHeight + dy;
					const clamped = this.clampToBoard(entry, px, py);
					entry.nx = clamped.nx;
					entry.ny = clamped.ny;
					this.positionCard(entry);
					this.announce(`${entry.element.dataset.label || 'Media item'} moved`);
				},
				onFrameUpdate: () => {
					this.ensureLoopRunning();
				},
			});
			this.unregisterFns.push(unregister);
		});
	}

	private initVideos(): void {
		const videos = this.board.querySelectorAll<HTMLVideoElement>('video[data-scrapbook-video]');
		for (const video of videos) {
			const toggleBtn = video.closest('[data-scrapbook-item]')?.querySelector<HTMLButtonElement>('[data-scrapbook-video-toggle]');
			this.syncVideoMotion(video, toggleBtn ?? null);

			toggleBtn?.addEventListener(
				'click',
				(event) => {
					event.stopPropagation();
					if (video.paused) {
						void video.play().catch(() => {});
					} else {
						video.pause();
					}
					this.updateVideoToggleLabel(video, toggleBtn);
				},
				{ signal: this.abortController.signal }
			);

			video.addEventListener('play', () => this.updateVideoToggleLabel(video, toggleBtn ?? null), {
				signal: this.abortController.signal,
			});
			video.addEventListener('pause', () => this.updateVideoToggleLabel(video, toggleBtn ?? null), {
				signal: this.abortController.signal,
			});
		}

		// Feature-detect native <video loading="lazy"> and fall back gracefully with IntersectionObserver
		if (videos.length > 0 && !Object.hasOwn(HTMLMediaElement.prototype, 'loading')) {
			const observer = new IntersectionObserver(
				(items, obs) => {
					for (const item of items) {
						if (!item.isIntersecting) continue;
						const video = item.target as HTMLVideoElement;
						if (video.dataset.poster) {
							video.poster = video.dataset.poster;
							delete video.dataset.poster;
						}
						video.preload = video.dataset.preload || 'metadata';
						video.load();
						obs.unobserve(video);
					}
				},
				{ rootMargin: '200px 0px' }
			);

			for (const video of videos) {
				if (video.hasAttribute('poster')) {
					video.dataset.poster = video.getAttribute('poster') || '';
					video.removeAttribute('poster');
				}
				video.dataset.preload = video.preload || 'metadata';
				video.preload = 'none';
				observer.observe(video);
			}
		}
	}

	private syncVideoMotion(video: HTMLVideoElement, toggleBtn: HTMLButtonElement | null): void {
		if (this.motionQuery.matches) {
			video.removeAttribute('autoplay');
			video.pause();
		}
		this.updateVideoToggleLabel(video, toggleBtn);
	}

	private updateVideoToggleLabel(video: HTMLVideoElement, btn: HTMLButtonElement | null): void {
		if (!btn) return;
		const isPaused = video.paused;
		btn.textContent = isPaused ? 'Play' : 'Pause';
		btn.setAttribute('aria-label', isPaused ? 'Play video' : 'Pause video');
	}

	private bindEvents(): void {
		window.addEventListener('resize', this.onResize, { passive: true });
		window.addEventListener('scroll', this.refreshBoardOrigin, { passive: true });
		this.motionQuery.addEventListener('change', this.onMotionChange);

		if (typeof ResizeObserver !== 'undefined') {
			this.resizeObserver = new ResizeObserver(() => this.onResize());
			this.resizeObserver.observe(this.board);
		}
	}

	private refreshBoardOrigin = (): void => {
		const rect = this.board.getBoundingClientRect();
		this.boardLeft = rect.left;
		this.boardTop = rect.top;
	};

	private onResize = (): void => {
		this.measureBoard();
		for (const entry of this.entries) {
			const clamped = this.clampToBoard(entry, entry.nx * this.boardWidth, entry.ny * this.boardHeight);
			entry.nx = clamped.nx;
			entry.ny = clamped.ny;
		}
		this.syncAllPositions();
	};

	private onMotionChange = (): void => {
		this.dragController.setReducedMotion(this.motionQuery.matches);
		const videos = this.board.querySelectorAll<HTMLVideoElement>('video[data-scrapbook-video]');
		for (const video of videos) {
			const toggleBtn = video.closest('[data-scrapbook-item]')?.querySelector<HTMLButtonElement>('[data-scrapbook-video-toggle]');
			this.syncVideoMotion(video, toggleBtn ?? null);
		}
	};

	private measureBoard(): void {
		const rect = this.board.getBoundingClientRect();
		this.boardWidth = Math.max(1, rect.width);
		this.boardHeight = Math.max(1, rect.height);
		this.boardLeft = rect.left;
		this.boardTop = rect.top;

		for (const entry of this.entries) {
			const box = entry.innerCard ?? entry.element;
			const w = box.offsetWidth || 160;
			const h = box.offsetHeight || 200;
			const cos = Math.abs(Math.cos(entry.rotationRad));
			const sin = Math.abs(Math.sin(entry.rotationRad));
			entry.halfW = (w * cos + h * sin) * 0.5;
			entry.halfH = (w * sin + h * cos) * 0.5;
		}
	}

	private clampToBoard(entry: CardEntry, localX: number, localY: number): { nx: number; ny: number } {
		const pad = 10;
		const minX = Math.min(this.boardWidth * 0.5, entry.halfW + pad);
		const maxX = Math.max(minX, this.boardWidth - entry.halfW - pad);
		const minY = Math.min(this.boardHeight * 0.5, entry.halfH + pad);
		const maxY = Math.max(minY, this.boardHeight - entry.halfH - pad);

		const x = clamp(localX, minX, maxX);
		const y = clamp(localY, minY, maxY);
		return {
			nx: x / this.boardWidth,
			ny: y / this.boardHeight,
		};
	}

	private bringToFront(entry: CardEntry): void {
		this.topZ += 1;
		entry.element.style.zIndex = String(this.topZ);
	}

	private positionCard(entry: CardEntry): void {
		const px = entry.nx * this.boardWidth;
		const py = entry.ny * this.boardHeight;
		entry.element.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -50%)`;
	}

	private syncAllPositions(): void {
		for (const entry of this.entries) {
			this.positionCard(entry);
		}
	}

	private ensureLoopRunning(): void {
		if (this.rafId || this.destroyed) return;
		this.lastTimestamp = performance.now();
		const tick = (now: number) => {
			if (this.destroyed) return;
			const rawDt = (now - this.lastTimestamp) / 1000;
			this.lastTimestamp = now;
			const dt = Math.min(rawDt, 0.05);

			const updated = this.dragController.step(dt, 0.3);
			if (updated && this.dragController.hasActiveOrSettling()) {
				this.rafId = window.requestAnimationFrame(tick);
			} else {
				this.rafId = 0;
			}
		};
		this.rafId = window.requestAnimationFrame(tick);
	}

	private announce(msg: string): void {
		if (!this.liveRegion) return;
		this.liveRegion.textContent = msg;
		if (this.liveClearTimer) window.clearTimeout(this.liveClearTimer);
		this.liveClearTimer = window.setTimeout(() => {
			if (this.liveRegion) this.liveRegion.textContent = '';
		}, 1200);
	}

	destroy(): void {
		if (this.destroyed) return;
		this.destroyed = true;
		if (this.rafId) window.cancelAnimationFrame(this.rafId);
		if (this.liveClearTimer) window.clearTimeout(this.liveClearTimer);
		this.abortController.abort();
		this.resizeObserver?.disconnect();
		for (const unregister of this.unregisterFns) unregister();
		this.unregisterFns = [];
		this.dragController.clearPending();
		window.removeEventListener('resize', this.onResize);
		window.removeEventListener('scroll', this.refreshBoardOrigin);
		this.motionQuery.removeEventListener('change', this.onMotionChange);
	}
}
