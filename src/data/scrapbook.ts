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
 * Add your own photographs (e.g. "/img31.webp") or videos (kind: "video", src: "/clip.mp4")
 * to public/ and list them here — x, y, rotation, size, and zIndex are optional.
 */
export const SCRAPBOOK_ITEMS: ScrapbookItem[] = [
	// Wave 1 — upper sunlit sky
	{
		id: 'moment-day-moon',
		kind: 'image',
		src: '/img19.webp',
		alt: 'Daytime moon rising above pine trees and sunlit balconies',
		width: 3024,
		height: 4032,
		size: 'lg',
		x: 19,
		y: 13,
		rotation: -4.2,
		zIndex: 2,
	},
	{
		id: 'moment-tea-road',
		kind: 'image',
		src: '/img23.webp',
		alt: 'Quiet paved road winding through hillside tea gardens under clear blue sky',
		width: 3024,
		height: 4032,
		size: 'md',
		x: 49,
		y: 11,
		rotation: 2.8,
		zIndex: 3,
	},
	{
		id: 'moment-anxie-tea',
		kind: 'image',
		src: '/img24.webp',
		alt: 'Playful Anxie-Tea wooden sign hanging on a tall textured tree trunk',
		width: 6048,
		height: 8064,
		size: 'sm',
		x: 78,
		y: 16,
		rotation: 4.9,
		zIndex: 1,
	},

	// Wave 2 — mid-upper golden hour sky
	{
		id: 'moment-cloud-silhouettes',
		kind: 'image',
		src: '/img25.webp',
		alt: 'Silhouetted figures walking across a hilltop beneath dappled clouds',
		width: 3024,
		height: 4032,
		size: 'lg',
		x: 28,
		y: 37,
		rotation: 3.4,
		zIndex: 5,
	},
	{
		id: 'moment-snow-peaks',
		kind: 'image',
		src: '/img22.webp',
		alt: 'Snow-capped mountain peaks framed through concrete pillars and rooftops',
		width: 3024,
		height: 4032,
		size: 'md',
		x: 61,
		y: 34,
		rotation: -3.6,
		zIndex: 4,
	},
	{
		id: 'moment-market-arcade',
		kind: 'image',
		src: '/img26.webp',
		alt: 'Sunlight streaming down a covered hillside market walkway',
		width: 3024,
		height: 4032,
		size: 'sm',
		x: 84,
		y: 42,
		rotation: -2.1,
		zIndex: 6,
	},

	// Wave 3 — center sunset glow
	{
		id: 'moment-hillside-donkey',
		kind: 'image',
		src: '/img21.webp',
		alt: 'Small dark donkey standing on a dry grassy mountain slope beside a white stone marker',
		width: 3024,
		height: 4032,
		size: 'sm',
		x: 15,
		y: 60,
		rotation: -5.1,
		zIndex: 7,
	},
	{
		id: 'moment-chair-cat',
		kind: 'image',
		src: '/img30.webp',
		alt: 'Tabby-and-white cat curled thoughtfully on a minimalist gray chair',
		width: 3130,
		height: 2347,
		size: 'lg',
		x: 45,
		y: 61,
		rotation: -2.4,
		zIndex: 9,
	},
	{
		id: 'moment-tree-canopy',
		kind: 'image',
		src: '/img28.webp',
		alt: 'Upward view through sunlit autumn tree branches into a crisp blue sky',
		width: 6048,
		height: 8064,
		size: 'md',
		x: 76,
		y: 64,
		rotation: 4.4,
		zIndex: 8,
	},

	// Wave 4 — lower dusk horizon
	{
		id: 'moment-terrace-sunset',
		kind: 'image',
		src: '/img20.webp',
		alt: 'Warm orange sunset glow along the horizon behind stone benches and silhouetted trees',
		width: 6048,
		height: 8064,
		size: 'lg',
		x: 24,
		y: 84,
		rotation: 3.1,
		zIndex: 10,
	},
	{
		id: 'moment-grass-mountains',
		kind: 'image',
		src: '/img29.webp',
		alt: 'Tall meadow grass swaying in front of snow-dusted Himalayan peaks',
		width: 3024,
		height: 4032,
		size: 'sm',
		x: 54,
		y: 82,
		rotation: -3.9,
		zIndex: 11,
	},
	{
		id: 'moment-garage-sunset',
		kind: 'image',
		src: '/img27.webp',
		alt: 'Parked car framed inside a concrete deck against a glowing golden sunset',
		width: 3024,
		height: 4032,
		size: 'md',
		x: 80,
		y: 86,
		rotation: 2.2,
		zIndex: 12,
	},
];
