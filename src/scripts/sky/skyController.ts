import { Canvas2DSkyRenderer } from './canvasFallback';
import { computeCloudSize, createInitialSkyState, evaluateSkyPalette } from './palette';
import type { CloudState, SkyPalette, SkyRenderer, SkySceneState, StarState } from './types';
import { WebGLSkyRenderer } from './webglRenderer';

type DragItem =
	| { kind: 'sun'; handle: HTMLButtonElement }
	| { kind: 'moon'; handle: HTMLButtonElement }
	| { kind: 'cloud'; cloud: CloudState; handle: HTMLButtonElement }
	| { kind: 'star'; star: StarState; handle: HTMLButtonElement };

interface ActiveDrag {
	item: DragItem;
	pointerId: number;
	offsetX: number;
	offsetY: number;
	targetNx: number;
	targetNy: number;
	moved: boolean;
	startX: number;
	startY: number;
}

interface ResetTweenEntry {
	getPos: () => { nx: number; ny: number };
	setPos: (nx: number, ny: number) => void;
	fromNx: number;
	fromNy: number;
	toNx: number;
	toNy: number;
}

function clamp(v: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, v));
}

function easeOutCubic(t: number): number {
	const inv = 1 - clamp(t, 0, 1);
	return 1 - inv * inv * inv;
}

export class SkyController {
	private root: HTMLElement;
	private canvas: HTMLCanvasElement;
	private handlesLayer: HTMLElement;
	private resetBtn: HTMLButtonElement | null;
	private pauseBtn: HTMLButtonElement | null;
	private liveRegion: HTMLElement | null;
	private scrollCue: HTMLElement | null;

	private renderer: SkyRenderer | null = null;
	private state: SkySceneState;
	private palette: SkyPalette;

	private width = 1;
	private height = 1;
	private dpr = 1;

	private sunHandle!: HTMLButtonElement;
	private moonHandle!: HTMLButtonElement;
	private cloudHandles = new Map<string, HTMLButtonElement>();
	private starHandles = new Map<string, HTMLButtonElement>();

	private activeDrag: ActiveDrag | null = null;
	private settlingItems = new Map<string, { targetNx: number; targetNy: number }>();
	private resetTween: { progress: number; duration: number; entries: ResetTweenEntry[] } | null = null;

	private rafId = 0;
	private lastTimestamp = 0;
	private needsRender = true;
	private destroyed = false;
	private lastTone: 'light' | 'dark' | null = null;
	private lastSunVisible: boolean | null = null;
	private lastMoonVisible: boolean | null = null;
	private lastStarsVisible: boolean | null = null;
	private liveClearTimer = 0;

	private motionQuery: MediaQueryList;

	private constructor(root: HTMLElement) {
		this.root = root;
		const canvas = root.querySelector<HTMLCanvasElement>('[data-sky-canvas]');
		const handlesLayer = root.querySelector<HTMLElement>('[data-sky-handles]');
		if (!canvas || !handlesLayer) {
			throw new Error('SkyBackground missing required canvas or handles element');
		}

		this.canvas = canvas;
		this.handlesLayer = handlesLayer;
		this.resetBtn = root.querySelector<HTMLButtonElement>('[data-sky-reset]');
		this.pauseBtn = root.querySelector<HTMLButtonElement>('[data-sky-pause]');
		this.liveRegion = root.querySelector<HTMLElement>('[data-sky-live]');
		this.scrollCue = document.querySelector<HTMLElement>('[data-sky-scroll-cue]');

		this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
		this.state = createInitialSkyState(this.motionQuery.matches);
		this.state.targetScroll = this.readScrollProgress();
		this.state.scrollProgress = this.state.targetScroll;
		this.palette = evaluateSkyPalette(this.state.scrollProgress);

		this.initRenderer();
		this.buildHandles();
		this.bindEvents();
		this.handleResize();
		this.syncUiState();
		this.startLoop();
	}

	static mount(root: HTMLElement): SkyController {
		return new SkyController(root);
	}

	private initRenderer(): void {
		const webgl = WebGLSkyRenderer.tryCreate(this.canvas);
		if (webgl) {
			this.renderer = webgl;
		} else {
			this.renderer = Canvas2DSkyRenderer.tryCreate(this.canvas);
		}
	}

	private readScrollProgress(): number {
		const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
		return clamp(window.scrollY / maxScroll, 0, 1);
	}

	private buildHandles(): void {
		const frag = document.createDocumentFragment();

		// Sun handle
		this.sunHandle = this.createHandle('sky-handle sky-handle--sun', 'Sun. Drag or use arrow keys to move.', 2);
		this.wireHandleEvents(this.sunHandle, () => ({ kind: 'sun', handle: this.sunHandle }));
		frag.appendChild(this.sunHandle);

		// Moon handle
		this.moonHandle = this.createHandle('sky-handle sky-handle--moon', 'Moon. Drag or use arrow keys to move.', 2);
		this.wireHandleEvents(this.moonHandle, () => ({ kind: 'moon', handle: this.moonHandle }));
		frag.appendChild(this.moonHandle);

		// Cloud handles (far depth behind sun/moon, mid/near in front)
		for (const cloud of this.state.clouds) {
			const z = cloud.depth === 0 ? 1 : 3;
			const handle = this.createHandle('sky-handle sky-handle--cloud', 'Cloud. Drag or use arrow keys to move.', z);
			this.wireHandleEvents(handle, () => ({ kind: 'cloud', cloud, handle }));
			this.cloudHandles.set(cloud.id, handle);
			frag.appendChild(handle);
		}

		// Star handles (pointer-draggable when visible at dusk/night; excluded from Tab loop so page nav stays clean)
		for (const star of this.state.stars) {
			const handle = this.createHandle('sky-handle sky-handle--star', 'Star. Drag to rearrange.', 1);
			handle.tabIndex = -1;
			this.wireHandleEvents(handle, () => ({ kind: 'star', star, handle }));
			this.starHandles.set(star.id, handle);
			frag.appendChild(handle);
		}

		this.handlesLayer.appendChild(frag);
	}

	private createHandle(className: string, ariaLabel: string, zIndex: number): HTMLButtonElement {
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className = className;
		btn.setAttribute('aria-label', ariaLabel);
		btn.style.zIndex = String(zIndex);
		return btn;
	}

	private wireHandleEvents(handle: HTMLButtonElement, getItem: () => DragItem): void {
		handle.addEventListener('pointerdown', (event) => {
			if (event.button !== 0 || this.resetTween) return;
			const item = getItem();
			if (!this.isItemInteractive(item)) return;

			event.preventDefault();
			const { nx, ny } = this.getItemNormalizedPos(item);
			const centerX = nx * this.width;
			const centerY = ny * this.height;

			this.activeDrag = {
				item,
				pointerId: event.pointerId,
				offsetX: event.clientX - centerX,
				offsetY: event.clientY - centerY,
				targetNx: nx,
				targetNy: ny,
				moved: false,
				startX: event.clientX,
				startY: event.clientY,
			};

			try {
				handle.setPointerCapture(event.pointerId);
			} catch {
				// Ignore capture errors on synthetic test pointers
			}

			handle.classList.add('is-dragging');
			document.body.classList.add('sky-dragging');
		});

		handle.addEventListener('pointermove', (event) => {
			if (!this.activeDrag || this.activeDrag.item.handle !== handle) return;
			if (event.pointerId !== this.activeDrag.pointerId) return;

			const dx = event.clientX - this.activeDrag.startX;
			const dy = event.clientY - this.activeDrag.startY;
			if (!this.activeDrag.moved && dx * dx + dy * dy >= 9) {
				this.activeDrag.moved = true;
			}

			const rawX = event.clientX - this.activeDrag.offsetX;
			const rawY = event.clientY - this.activeDrag.offsetY;
			const clamped = this.clampPxToBounds(this.activeDrag.item, rawX, rawY);
			this.activeDrag.targetNx = clamped.nx;
			this.activeDrag.targetNy = clamped.ny;
			this.needsRender = true;
		});

		const endDrag = (event: PointerEvent) => {
			if (!this.activeDrag || this.activeDrag.item.handle !== handle) return;
			if (event.pointerId !== this.activeDrag.pointerId) return;

			const drag = this.activeDrag;
			this.activeDrag = null;
			handle.classList.remove('is-dragging');
			document.body.classList.remove('sky-dragging');

			if (drag.moved) {
				this.commitItemInteraction(drag.item, drag.targetNx, drag.targetNy);
				const key = this.getItemKey(drag.item);
				this.settlingItems.set(key, { targetNx: drag.targetNx, targetNy: drag.targetNy });
				this.announceMoved(drag.item);
			}
			this.needsRender = true;
		};

		handle.addEventListener('pointerup', endDrag);
		handle.addEventListener('pointercancel', endDrag);
		handle.addEventListener('lostpointercapture', () => {
			if (!this.activeDrag || this.activeDrag.item.handle !== handle) return;
			const drag = this.activeDrag;
			this.activeDrag = null;
			handle.classList.remove('is-dragging');
			document.body.classList.remove('sky-dragging');
			if (drag.moved) {
				this.commitItemInteraction(drag.item, drag.targetNx, drag.targetNy);
				this.settlingItems.set(this.getItemKey(drag.item), {
					targetNx: drag.targetNx,
					targetNy: drag.targetNy,
				});
			}
			this.needsRender = true;
		});

		// Accessible keyboard repositioning
		handle.addEventListener('keydown', (event) => {
			const step = event.shiftKey ? 42 : 16;
			let dx = 0;
			let dy = 0;
			if (event.key === 'ArrowLeft') dx = -step;
			else if (event.key === 'ArrowRight') dx = step;
			else if (event.key === 'ArrowUp') dy = -step;
			else if (event.key === 'ArrowDown') dy = step;
			else return;

			const item = getItem();
			if (!this.isItemInteractive(item)) return;

			event.preventDefault();
			const current = this.getItemNormalizedPos(item);
			const clamped = this.clampPxToBounds(item, current.nx * this.width + dx, current.ny * this.height + dy);
			this.setItemNormalizedPos(item, clamped.nx, clamped.ny);
			this.commitItemInteraction(item, clamped.nx, clamped.ny);
			this.positionHandle(item, clamped.nx, clamped.ny);
			this.announceMoved(item);
			this.needsRender = true;
		});
	}

	private isItemInteractive(item: DragItem): boolean {
		switch (item.kind) {
			case 'sun':
				return this.palette.sunAlpha >= 0.08;
			case 'moon':
				return this.palette.moonAlpha >= 0.08;
			case 'star':
				return this.palette.starAlpha >= 0.14;
			case 'cloud':
				return true;
		}
	}

	private getItemKey(item: DragItem): string {
		switch (item.kind) {
			case 'sun':
				return 'sun';
			case 'moon':
				return 'moon';
			case 'cloud':
				return item.cloud.id;
			case 'star':
				return item.star.id;
		}
	}

	private getItemNormalizedPos(item: DragItem): { nx: number; ny: number } {
		switch (item.kind) {
			case 'sun':
				return { nx: this.state.sun.nx, ny: this.state.sun.ny };
			case 'moon':
				return { nx: this.state.moon.nx, ny: this.state.moon.ny };
			case 'cloud':
				return { nx: item.cloud.nx, ny: item.cloud.ny };
			case 'star':
				return { nx: item.star.nx, ny: item.star.ny };
		}
	}

	private setItemNormalizedPos(item: DragItem, nx: number, ny: number): void {
		switch (item.kind) {
			case 'sun':
				this.state.sun.nx = nx;
				this.state.sun.ny = ny;
				break;
			case 'moon':
				this.state.moon.nx = nx;
				this.state.moon.ny = ny;
				break;
			case 'cloud':
				item.cloud.nx = nx;
				item.cloud.ny = ny;
				break;
			case 'star':
				item.star.nx = nx;
				item.star.ny = ny;
				break;
		}
	}

	private commitItemInteraction(item: DragItem, nx: number, ny: number): void {
		switch (item.kind) {
			case 'sun':
				this.state.sun.dragged = true;
				this.state.sun.nx = nx;
				this.state.sun.ny = ny;
				break;
			case 'moon':
				this.state.moon.dragged = true;
				this.state.moon.nx = nx;
				this.state.moon.ny = ny;
				break;
			case 'cloud':
				item.cloud.pinned = true;
				item.cloud.nx = nx;
				item.cloud.ny = ny;
				break;
			case 'star':
				item.star.dragged = true;
				item.star.nx = nx;
				item.star.ny = ny;
				break;
		}
		if (!this.state.hasCustomArrangement) {
			this.state.hasCustomArrangement = true;
			this.syncControlsUi();
		}
	}

	private clampPxToBounds(item: DragItem, px: number, py: number): { nx: number; ny: number } {
		let padX = 28;
		let padY = 28;
		if (item.kind === 'sun') {
			padX = this.state.sun.radiusPx * 0.7;
			padY = this.state.sun.radiusPx * 0.7;
		} else if (item.kind === 'moon') {
			padX = this.state.moon.radiusPx * 0.7;
			padY = this.state.moon.radiusPx * 0.7;
		} else if (item.kind === 'cloud') {
			const { width: cw, height: ch } = computeCloudSize(item.cloud, this.width);
			padX = Math.min(cw * 0.2, 48);
			padY = Math.min(ch * 0.35, 36);
		} else if (item.kind === 'star') {
			padX = 16;
			padY = 16;
		}

		const x = clamp(px, padX, Math.max(padX, this.width - padX));
		const y = clamp(py, padY, Math.max(padY, this.height - padY));
		return {
			nx: x / Math.max(1, this.width),
			ny: y / Math.max(1, this.height),
		};
	}

	private announceMoved(item: DragItem): void {
		if (!this.liveRegion) return;
		const label =
			item.kind === 'sun'
				? 'Sun moved'
				: item.kind === 'moon'
					? 'Moon moved'
					: item.kind === 'cloud'
						? 'Cloud moved'
						: 'Star moved';
		this.setLiveText(label);
	}

	private setLiveText(msg: string): void {
		if (!this.liveRegion) return;
		this.liveRegion.textContent = msg;
		if (this.liveClearTimer) window.clearTimeout(this.liveClearTimer);
		this.liveClearTimer = window.setTimeout(() => {
			if (this.liveRegion) this.liveRegion.textContent = '';
		}, 1200);
	}

	private bindEvents(): void {
		window.addEventListener('scroll', this.onScroll, { passive: true });
		window.addEventListener('resize', this.handleResize, { passive: true });
		document.addEventListener('visibilitychange', this.onVisibilityChange);
		this.canvas.addEventListener('webglcontextlost', this.onContextLost);
		this.motionQuery.addEventListener('change', this.onMotionChange);

		this.resetBtn?.addEventListener('click', this.onResetClick);
		this.pauseBtn?.addEventListener('click', this.onPauseClick);
	}

	private onScroll = (): void => {
		this.state.targetScroll = this.readScrollProgress();
		this.needsRender = true;
	};

	private onVisibilityChange = (): void => {
		if (!document.hidden) {
			this.lastTimestamp = performance.now();
			this.needsRender = true;
		}
	};

	private onContextLost = (event: Event): void => {
		event.preventDefault();
		this.renderer?.destroy();
		this.renderer = Canvas2DSkyRenderer.tryCreate(this.canvas);
		this.renderer?.resize(this.width, this.height, this.dpr);
		this.needsRender = true;
	};

	private onMotionChange = (): void => {
		this.state.reducedMotion = this.motionQuery.matches;
		this.syncControlsUi();
		this.needsRender = true;
	};

	private onPauseClick = (): void => {
		this.state.paused = !this.state.paused;
		this.lastTimestamp = performance.now();
		this.syncControlsUi();
		this.setLiveText(this.state.paused ? 'Sky motion paused' : 'Sky motion resumed');
		this.needsRender = true;
	};

	private onResetClick = (): void => {
		this.activeDrag = null;
		this.settlingItems.clear();
		document.body.classList.remove('sky-dragging');

		const entries: ResetTweenEntry[] = [
			{
				getPos: () => ({ nx: this.state.sun.nx, ny: this.state.sun.ny }),
				setPos: (nx, ny) => {
					this.state.sun.nx = nx;
					this.state.sun.ny = ny;
				},
				fromNx: this.state.sun.nx,
				fromNy: this.state.sun.ny,
				toNx: this.state.sun.defaultNx,
				toNy: this.state.sun.defaultNy,
			},
			{
				getPos: () => ({ nx: this.state.moon.nx, ny: this.state.moon.ny }),
				setPos: (nx, ny) => {
					this.state.moon.nx = nx;
					this.state.moon.ny = ny;
				},
				fromNx: this.state.moon.nx,
				fromNy: this.state.moon.ny,
				toNx: this.state.moon.defaultNx,
				toNy: this.state.moon.defaultNy,
			},
		];

		for (const cloud of this.state.clouds) {
			if (!cloud.pinned) continue;
			entries.push({
				getPos: () => ({ nx: cloud.nx, ny: cloud.ny }),
				setPos: (nx, ny) => {
					cloud.nx = nx;
					cloud.ny = ny;
				},
				fromNx: cloud.nx,
				fromNy: cloud.ny,
				toNx: cloud.defaultNx,
				toNy: cloud.defaultNy,
			});
		}

		for (const star of this.state.stars) {
			if (!star.dragged) continue;
			entries.push({
				getPos: () => ({ nx: star.nx, ny: star.ny }),
				setPos: (nx, ny) => {
					star.nx = nx;
					star.ny = ny;
				},
				fromNx: star.nx,
				fromNy: star.ny,
				toNx: star.defaultNx,
				toNy: star.defaultNy,
			});
		}

		if (this.state.reducedMotion) {
			for (const entry of entries) entry.setPos(entry.toNx, entry.toNy);
			this.finishReset();
		} else {
			this.resetTween = { progress: 0, duration: 0.65, entries };
		}

		this.setLiveText('Sky restored to original arrangement');
		this.needsRender = true;
	};

	private finishReset(): void {
		this.resetTween = null;
		this.state.sun.dragged = false;
		this.state.moon.dragged = false;
		for (const cloud of this.state.clouds) cloud.pinned = false;
		for (const star of this.state.stars) star.dragged = false;
		this.state.hasCustomArrangement = false;
		this.syncControlsUi();
		this.syncAllHandlePositions();
	}

	private handleResize = (): void => {
		this.width = Math.max(1, window.innerWidth);
		this.height = Math.max(1, window.innerHeight);
		// Cap DPR at 1.5 for crisp atmospheric edges without 3x GPU fillrate spikes
		this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);

		this.canvas.width = Math.max(1, Math.round(this.width * this.dpr));
		this.canvas.height = Math.max(1, Math.round(this.height * this.dpr));
		this.renderer?.resize(this.width, this.height, this.dpr);

		// Keep all manually placed items inside viewport bounds after resize
		const sunC = this.clampPxToBounds({ kind: 'sun', handle: this.sunHandle }, this.state.sun.nx * this.width, this.state.sun.ny * this.height);
		this.state.sun.nx = sunC.nx;
		this.state.sun.ny = sunC.ny;

		const moonC = this.clampPxToBounds({ kind: 'moon', handle: this.moonHandle }, this.state.moon.nx * this.width, this.state.moon.ny * this.height);
		this.state.moon.nx = moonC.nx;
		this.state.moon.ny = moonC.ny;

		for (const cloud of this.state.clouds) {
			if (cloud.pinned) {
				const handle = this.cloudHandles.get(cloud.id);
				if (handle) {
					const cc = this.clampPxToBounds({ kind: 'cloud', cloud, handle }, cloud.nx * this.width, cloud.ny * this.height);
					cloud.nx = cc.nx;
					cloud.ny = cc.ny;
				}
			}
		}

		for (const star of this.state.stars) {
			if (star.dragged) {
				const handle = this.starHandles.get(star.id);
				if (handle) {
					const sc = this.clampPxToBounds({ kind: 'star', star, handle }, star.nx * this.width, star.ny * this.height);
					star.nx = sc.nx;
					star.ny = sc.ny;
				}
			}
		}

		this.syncHandleSizes();
		this.syncAllHandlePositions();
		this.state.targetScroll = this.readScrollProgress();
		this.needsRender = true;
	};

	private syncHandleSizes(): void {
		const sunSize = Math.round(this.state.sun.radiusPx * 2.15);
		this.sunHandle.style.width = `${sunSize}px`;
		this.sunHandle.style.height = `${sunSize}px`;

		const moonSize = Math.round(this.state.moon.radiusPx * 2.15);
		this.moonHandle.style.width = `${moonSize}px`;
		this.moonHandle.style.height = `${moonSize}px`;

		for (const cloud of this.state.clouds) {
			const handle = this.cloudHandles.get(cloud.id);
			if (!handle) continue;
			const { width: cw, height: ch } = computeCloudSize(cloud, this.width);
			// Core handle sits strictly inside the cloud body so outer wisps never steal Sun/Moon clicks
			handle.style.width = `${Math.round(cw * 0.56)}px`;
			handle.style.height = `${Math.round(ch * 0.44)}px`;
		}
	}

	private positionHandle(item: DragItem, nx: number, ny: number): void {
		const x = nx * this.width;
		const y = ny * this.height;
		item.handle.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
	}

	private syncAllHandlePositions(): void {
		this.positionHandle({ kind: 'sun', handle: this.sunHandle }, this.state.sun.nx, this.state.sun.ny);
		this.positionHandle({ kind: 'moon', handle: this.moonHandle }, this.state.moon.nx, this.state.moon.ny);
		for (const cloud of this.state.clouds) {
			const handle = this.cloudHandles.get(cloud.id);
			if (handle) this.positionHandle({ kind: 'cloud', cloud, handle }, cloud.nx, cloud.ny);
		}
		for (const star of this.state.stars) {
			const handle = this.starHandles.get(star.id);
			if (handle) this.positionHandle({ kind: 'star', star, handle }, star.nx, star.ny);
		}
	}

	private syncUiState(): void {
		this.syncToneAndVisibility();
		this.syncControlsUi();
	}

	private syncToneAndVisibility(): void {
		const tone = this.palette.footerIsDark ? 'dark' : 'light';
		if (tone !== this.lastTone) {
			this.lastTone = tone;
			document.body.dataset.skyTone = tone;
		}

		const sunVis = this.palette.sunAlpha >= 0.08;
		if (sunVis !== this.lastSunVisible) {
			this.lastSunVisible = sunVis;
			this.sunHandle.classList.toggle('is-active', sunVis);
			this.sunHandle.tabIndex = sunVis ? 0 : -1;
			this.sunHandle.setAttribute('aria-hidden', sunVis ? 'false' : 'true');
		}

		const moonVis = this.palette.moonAlpha >= 0.08;
		if (moonVis !== this.lastMoonVisible) {
			this.lastMoonVisible = moonVis;
			this.moonHandle.classList.toggle('is-active', moonVis);
			this.moonHandle.tabIndex = moonVis ? 0 : -1;
			this.moonHandle.setAttribute('aria-hidden', moonVis ? 'false' : 'true');
		}

		const starsVis = this.palette.starAlpha >= 0.14;
		if (starsVis !== this.lastStarsVisible) {
			this.lastStarsVisible = starsVis;
			this.handlesLayer.classList.toggle('stars-active', starsVis);
			for (const star of this.state.stars) {
				const handle = this.starHandles.get(star.id);
				handle?.setAttribute('aria-hidden', starsVis ? 'false' : 'true');
			}
		}

		if (this.scrollCue) {
			const cueOpacity = clamp(1 - this.state.scrollProgress / 0.1, 0, 1);
			this.scrollCue.style.opacity = cueOpacity.toFixed(3);
		}
	}

	private syncControlsUi(): void {
		if (this.resetBtn) {
			this.resetBtn.disabled = !this.state.hasCustomArrangement && !this.resetTween;
			this.resetBtn.classList.toggle('is-dirty', this.state.hasCustomArrangement);
		}
		if (this.pauseBtn) {
			const motionPaused = this.state.paused || this.state.reducedMotion;
			this.pauseBtn.textContent = motionPaused ? 'Play' : 'Pause';
			this.pauseBtn.setAttribute('aria-label', motionPaused ? 'Resume sky animation' : 'Pause sky animation');
			this.pauseBtn.disabled = this.state.reducedMotion;
		}
	}

	private startLoop(): void {
		this.lastTimestamp = performance.now();
		const tick = (now: number) => {
			if (this.destroyed) return;
			this.rafId = window.requestAnimationFrame(tick);

			if (document.hidden) return;
			const rawDt = (now - this.lastTimestamp) / 1000;
			this.lastTimestamp = now;
			const dt = Math.min(rawDt, 0.05);

			const changed = this.step(dt);
			if (changed || this.needsRender) {
				this.renderer?.render(this.state, this.palette, this.width, this.height);
				this.needsRender = false;
			}
		};
		this.rafId = window.requestAnimationFrame(tick);
	}

	private step(dt: number): boolean {
		let changed = false;

		// 1. Smooth scroll interpolation
		const scrollDiff = this.state.targetScroll - this.state.scrollProgress;
		if (Math.abs(scrollDiff) > 0.00025) {
			if (this.state.reducedMotion) {
				this.state.scrollProgress = this.state.targetScroll;
			} else {
				this.state.scrollProgress += scrollDiff * Math.min(1, dt * 9.5);
			}
			this.palette = evaluateSkyPalette(this.state.scrollProgress);
			this.syncToneAndVisibility();
			changed = true;
		} else if (this.state.scrollProgress !== this.state.targetScroll) {
			this.state.scrollProgress = this.state.targetScroll;
			this.palette = evaluateSkyPalette(this.state.scrollProgress);
			this.syncToneAndVisibility();
			changed = true;
		}

		// 2. Ambient cloud drift & subtle organic morphing
		const animateAmbient = !this.state.paused && !this.state.reducedMotion && !this.resetTween;
		if (animateAmbient) {
			this.state.animTime += dt;
			for (const cloud of this.state.clouds) {
				const isDraggingThis =
					this.activeDrag?.item.kind === 'cloud' && this.activeDrag.item.cloud.id === cloud.id;
				if (!cloud.pinned && !isDraggingThis) {
					const { width: cw } = computeCloudSize(cloud, this.width);
					const marginNorm = (cw * 0.65) / Math.max(1, this.width);
					cloud.nx += (cloud.speedPxPerSec * dt) / Math.max(1, this.width);
					if (cloud.nx > 1 + marginNorm) {
						cloud.nx = -marginNorm;
					}
					const handle = this.cloudHandles.get(cloud.id);
					if (handle) {
						this.positionHandle({ kind: 'cloud', cloud, handle }, cloud.nx, cloud.ny);
					}
				}
			}
			changed = true;
		}

		// 3. Active pointer drag smoothing
		if (this.activeDrag && this.activeDrag.moved) {
			const drag = this.activeDrag;
			const cur = this.getItemNormalizedPos(drag.item);
			const ease = this.state.reducedMotion ? 1 : Math.min(1, dt * 22);
			const nextNx = cur.nx + (drag.targetNx - cur.nx) * ease;
			const nextNy = cur.ny + (drag.targetNy - cur.ny) * ease;
			this.setItemNormalizedPos(drag.item, nextNx, nextNy);
			this.positionHandle(drag.item, nextNx, nextNy);
			changed = true;
		}

		// 4. Gentle post-release settle easing
		if (this.settlingItems.size > 0) {
			for (const [key, target] of this.settlingItems.entries()) {
				const item = this.findItemByKey(key);
				if (!item) {
					this.settlingItems.delete(key);
					continue;
				}
				const cur = this.getItemNormalizedPos(item);
				const dx = target.targetNx - cur.nx;
				const dy = target.targetNy - cur.ny;
				if (Math.abs(dx) < 0.0005 && Math.abs(dy) < 0.0005) {
					this.setItemNormalizedPos(item, target.targetNx, target.targetNy);
					this.positionHandle(item, target.targetNx, target.targetNy);
					this.settlingItems.delete(key);
				} else {
					const ease = Math.min(1, dt * 16);
					const nextNx = cur.nx + dx * ease;
					const nextNy = cur.ny + dy * ease;
					this.setItemNormalizedPos(item, nextNx, nextNy);
					this.positionHandle(item, nextNx, nextNy);
				}
				changed = true;
			}
		}

		// 5. Smooth Reset tween
		if (this.resetTween) {
			this.resetTween.progress += dt / this.resetTween.duration;
			const eased = easeOutCubic(this.resetTween.progress);
			for (const entry of this.resetTween.entries) {
				entry.setPos(
					entry.fromNx + (entry.toNx - entry.fromNx) * eased,
					entry.fromNy + (entry.toNy - entry.fromNy) * eased
				);
			}
			this.syncAllHandlePositions();
			if (this.resetTween.progress >= 1) {
				for (const entry of this.resetTween.entries) {
					entry.setPos(entry.toNx, entry.toNy);
				}
				this.finishReset();
			}
			changed = true;
		}

		return changed;
	}

	private findItemByKey(key: string): DragItem | null {
		if (key === 'sun') return { kind: 'sun', handle: this.sunHandle };
		if (key === 'moon') return { kind: 'moon', handle: this.moonHandle };
		for (const cloud of this.state.clouds) {
			if (cloud.id === key) {
				const handle = this.cloudHandles.get(cloud.id);
				return handle ? { kind: 'cloud', cloud, handle } : null;
			}
		}
		for (const star of this.state.stars) {
			if (star.id === key) {
				const handle = this.starHandles.get(star.id);
				return handle ? { kind: 'star', star, handle } : null;
			}
		}
		return null;
	}

	destroy(): void {
		if (this.destroyed) return;
		this.destroyed = true;
		if (this.rafId) window.cancelAnimationFrame(this.rafId);
		if (this.liveClearTimer) window.clearTimeout(this.liveClearTimer);

		window.removeEventListener('scroll', this.onScroll);
		window.removeEventListener('resize', this.handleResize);
		document.removeEventListener('visibilitychange', this.onVisibilityChange);
		this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
		this.motionQuery.removeEventListener('change', this.onMotionChange);

		this.resetBtn?.removeEventListener('click', this.onResetClick);
		this.pauseBtn?.removeEventListener('click', this.onPauseClick);

		document.body.classList.remove('sky-dragging');
		this.renderer?.destroy();
		this.renderer = null;
	}
}
