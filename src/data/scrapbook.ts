export type ScrapbookCardSize = 'sm' | 'md' | 'lg';

export interface ScrapbookItem {
	id?: string;
	kind: 'image' | 'video';
	src: string;
	alt: string;
	/** Optional poster image path for video cards */
	poster?: string;
	/** Intrinsic media dimensions used to reserve aspect ratio and prevent layout shift */
	width?: number;
	height?: number;
	/** Visual card scale inside the collage */
	size?: ScrapbookCardSize;
	/** Optional horizontal position inside the collage board (0..100%) */
	x?: number;
	/** Optional vertical position inside the collage board (0..100%) */
	y?: number;
	/** Individual tilt angle in degrees */
	rotation?: number;
	/** Initial foreground/background layering order */
	zIndex?: number;
	/** Optional short caption shown at the bottom edge of the card */
	caption?: string;
	/** Muted inline loop for videos (automatically paused if user prefers reduced motion) */
	autoplay?: boolean;
}

/**
 * Homepage scrapbook collage items.
 * Add your own photographs (e.g. "/img19.webp") or videos (kind: "video", src: "/clip.mp4")
 * to public/ and list them here — x, y, rotation, size, and zIndex are optional.
 */
export const SCRAPBOOK_ITEMS: ScrapbookItem[] = [
	{
		id: 'moment-dusk-sky',
		kind: 'image',
		src: '/img3.webp',
		alt: 'Evening sky with glowing dusk clouds above hills and pathways',
		width: 600,
		height: 800,
		size: 'lg',
		x: 22,
		y: 40,
		rotation: -4.5,
		zIndex: 2,
	},
	{
		id: 'moment-mountain-clouds',
		kind: 'image',
		src: '/img6.webp',
		alt: 'Dramatic mountain ridge under layered sunlit clouds',
		width: 600,
		height: 800,
		size: 'md',
		x: 50,
		y: 33,
		rotation: 3.2,
		zIndex: 3,
	},
	{
		id: 'moment-cat',
		kind: 'image',
		src: '/img10.webp',
		alt: 'Tabby cat sitting quietly beside a tree trunk',
		width: 600,
		height: 800,
		size: 'sm',
		x: 77,
		y: 28,
		rotation: 4.1,
		zIndex: 1,
	},
	{
		id: 'moment-butterfly',
		kind: 'image',
		src: '/img1.webp',
		alt: 'White butterfly resting on a wild daisy bloom',
		width: 600,
		height: 800,
		size: 'sm',
		x: 34,
		y: 70,
		rotation: 5.4,
		zIndex: 5,
	},
	{
		id: 'moment-stairs',
		kind: 'image',
		src: '/img12.webp',
		alt: 'Geometric concrete staircase viewed from above',
		width: 1425,
		height: 800,
		size: 'lg',
		x: 71,
		y: 67,
		rotation: -2.8,
		zIndex: 4,
	},
];
