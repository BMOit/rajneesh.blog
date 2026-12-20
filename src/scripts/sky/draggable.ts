export interface DragCoords {
	x: number;
	y: number;
}

export interface SmoothDragTarget<TContext = unknown> {
	readonly key: string;
	readonly element: HTMLElement;
	readonly context: TContext;
	canDrag?: () => boolean;
	getPosition: () => DragCoords;
	setPosition: (x: number, y: number) => void;
	clampPosition: (rawX: number, rawY: number) => DragCoords;
	onDragStart?: (element: HTMLElement, context: TContext) => void;
	onDragCommit?: (coords: DragCoords, context: TContext) => void;
	onKeyboardStep?: (dx: number, dy: number, context: TContext) => void;
	onFrameUpdate?: () => void;
}

interface ActivePointerSession<TContext> {
	target: SmoothDragTarget<TContext>;
	pointerId: number;
	offsetX: number;
	offsetY: number;
	startX: number;
	startY: number;
	targetPos: DragCoords;
	moved: boolean;
}

/**
 * Shared pointer-event drag + smooth-easing engine used by both the sky elements
 * (clouds, celestial orb, stars) and the homepage scrapbook collage items.
 */
export class SmoothDragController<TContext = unknown> {
	private targets = new Map<string, SmoothDragTarget<TContext>>();
	private active: ActivePointerSession<TContext> | null = null;
	private settling = new Map<string, DragCoords>();
	private reducedMotion = false;

	constructor(reducedMotion = false) {
		this.reducedMotion = reducedMotion;
	}

	setReducedMotion(reducedMotion: boolean): void {
		this.reducedMotion = reducedMotion;
	}

	isDraggingKey(key: string): boolean {
		return this.active?.target.key === key;
	}

	hasActiveOrSettling(): boolean {
		return this.active !== null || this.settling.size > 0;
	}

	clearPending(): void {
		if (this.active) {
			this.active.target.element.classList.remove('is-dragging');
			this.active = null;
		}
		this.settling.clear();
		document.body.classList.remove('sky-dragging');
	}

	register(target: SmoothDragTarget<TContext>): () => void {
		this.targets.set(target.key, target);
		const el = target.element;

		const onPointerDown = (event: PointerEvent) => {
			if (event.button !== 0) return;
			if (target.canDrag && !target.canDrag()) return;

			const domTarget = event.target as HTMLElement | null;
			const interactiveChild = domTarget?.closest('button, a, input, select, textarea, [data-no-drag]');
			if (interactiveChild && interactiveChild !== el) return;

			event.preventDefault();
			const current = target.getPosition();

			this.active = {
				target,
				pointerId: event.pointerId,
				offsetX: event.clientX - current.x,
				offsetY: event.clientY - current.y,
				startX: event.clientX,
				startY: event.clientY,
				targetPos: { x: current.x, y: current.y },
				moved: false,
			};

			try {
				el.setPointerCapture(event.pointerId);
			} catch {
				// Ignore capture errors on synthetic test pointers
			}

			el.classList.add('is-dragging');
			document.body.classList.add('sky-dragging');
			target.onDragStart?.(el, target.context);
			target.onFrameUpdate?.();
		};

		const onPointerMove = (event: PointerEvent) => {
			if (!this.active || this.active.target.key !== target.key) return;
			if (event.pointerId !== this.active.pointerId) return;

			const dx = event.clientX - this.active.startX;
			const dy = event.clientY - this.active.startY;
			if (!this.active.moved && dx * dx + dy * dy >= 9) {
				this.active.moved = true;
			}

			const rawX = event.clientX - this.active.offsetX;
			const rawY = event.clientY - this.active.offsetY;
			this.active.targetPos = target.clampPosition(rawX, rawY);
			target.onFrameUpdate?.();
		};

		const finishSession = (pointerId?: number) => {
			if (!this.active || this.active.target.key !== target.key) return;
			if (pointerId !== undefined && pointerId !== this.active.pointerId) return;

			const session = this.active;
			this.active = null;
			el.classList.remove('is-dragging');
			document.body.classList.remove('sky-dragging');

			if (session.moved) {
				target.onDragCommit?.(session.targetPos, target.context);
				this.settling.set(target.key, { ...session.targetPos });
			}
			target.onFrameUpdate?.();
		};

		const onPointerUp = (event: PointerEvent) => finishSession(event.pointerId);
		const onPointerCancel = (event: PointerEvent) => finishSession(event.pointerId);
		const onLostCapture = () => finishSession();

		const onKeyDown = (event: KeyboardEvent) => {
			if (target.canDrag && !target.canDrag()) return;
			const step = event.shiftKey ? 42 : 16;
			let dx = 0;
			let dy = 0;
			if (event.key === 'ArrowLeft') dx = -step;
			else if (event.key === 'ArrowRight') dx = step;
			else if (event.key === 'ArrowUp') dy = -step;
			else if (event.key === 'ArrowDown') dy = step;
			else return;

			event.preventDefault();
			target.onKeyboardStep?.(dx, dy, target.context);
			target.onFrameUpdate?.();
		};

		el.addEventListener('pointerdown', onPointerDown);
		el.addEventListener('pointermove', onPointerMove);
		el.addEventListener('pointerup', onPointerUp);
		el.addEventListener('pointercancel', onPointerCancel);
		el.addEventListener('lostpointercapture', onLostCapture);
		el.addEventListener('keydown', onKeyDown);

		return () => {
			if (this.active?.target.key === target.key) {
				this.active = null;
				document.body.classList.remove('sky-dragging');
			}
			this.settling.delete(target.key);
			this.targets.delete(target.key);
			el.classList.remove('is-dragging');
			el.removeEventListener('pointerdown', onPointerDown);
			el.removeEventListener('pointermove', onPointerMove);
			el.removeEventListener('pointerup', onPointerUp);
			el.removeEventListener('pointercancel', onPointerCancel);
			el.removeEventListener('lostpointercapture', onLostCapture);
			el.removeEventListener('keydown', onKeyDown);
		};
	}

	/**
	 * Advance smooth easing for active drag and post-release settle.
	 * Returns true if any registered item's coordinates updated this frame.
	 */
	step(dt: number, epsilon = 0.25): boolean {
		let changed = false;

		if (this.active && this.active.moved) {
			const session = this.active;
			const cur = session.target.getPosition();
			const ease = this.reducedMotion ? 1 : Math.min(1, dt * 22);
			const nextX = cur.x + (session.targetPos.x - cur.x) * ease;
			const nextY = cur.y + (session.targetPos.y - cur.y) * ease;
			session.target.setPosition(nextX, nextY);
			changed = true;
		}

		if (this.settling.size > 0) {
			for (const [key, dest] of this.settling.entries()) {
				const target = this.targets.get(key);
				if (!target) {
					this.settling.delete(key);
					continue;
				}
				const cur = target.getPosition();
				const dx = dest.x - cur.x;
				const dy = dest.y - cur.y;
				if (this.reducedMotion || (Math.abs(dx) <= epsilon && Math.abs(dy) <= epsilon)) {
					target.setPosition(dest.x, dest.y);
					this.settling.delete(key);
				} else {
					const ease = Math.min(1, dt * 16);
					target.setPosition(cur.x + dx * ease, cur.y + dy * ease);
				}
				changed = true;
			}
		}

		return changed;
	}
}
