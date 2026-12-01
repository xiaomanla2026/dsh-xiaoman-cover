/**
 * Scene: one illustration fills the playing page, with a few animated layers on top (lyrics on the window glass, dust in the light beam, shimmering sea, the record spinning on the window-sill turntable).
 * Which part of the illustration is glass and which is sea is described in assets/scene.json; coordinates are ratios of the whole image (0..1),
 * so swapping the illustration only means editing the json, not the code.
 */

export interface Rect { x: number; y: number; w: number; h: number }

export type Fx =
  | { type: 'glow'; x: number; y: number; r: number; color: string; strength: number }
  | { type: 'lighthouse'; x: number; y: number; len: number; period: number }
  | { type: 'rainfall'; rects: Rect[]; density?: number }
  | { type: 'birds'; rect: Rect; every: number };

export type Theme = 'day' | 'night';

export interface SceneSpec {
  theme?: Theme;
  /** Illustration file name (under assets) */
  image: string;
  /** Effect mask (R sway, G water, B glass, A steam); only with it does WebGL animation kick in */
  mask?: string;
  /** Blurred image for the frosted glass (rain theme) */
  fog?: string;
  /** Rain on the glass */
  rain?: boolean;
  /** Horizon line (ratio); waves get bigger further down */
  horizon?: number;
  /** Extra animated things */
  fx?: Fx[];
  /** Small blurred image used as the library page background (optional; falls back to blurring the large image) */
  blurred?: string;
  width: number;
  height: number;
  /** Which point to keep as much as possible when the frame doesn't fit (ratio coordinates) */
  focus: [number, number];
  /** Area (person and window glass) to keep wholly in frame when cropping; only fall back to focus alone when it doesn't fit */
  keep?: Rect;
  /** Lyrics are mirrored on this glass */
  glass: Rect;
  /** Sunbeam (dust floats inside it) */
  beam?: Rect & { angle: number };
  /** Sea surface (shimmer) */
  sea?: Rect;
  /** Record on the window-sill turntable: center, radius (ratio of image width), perspective squash (vertical scale) */
  turntable?: { cx: number; cy: number; r: number; squash: number };
  /** Which side the playback card goes on */
  card: 'left' | 'right';
}

export interface Placement {
  /** Scale and offset of the image inside the container (pixels) */
  scale: number;
  left: number;
  top: number;
}

/** Fills the container like object-fit: cover, but crops around the focus point */
export function place(spec: SceneSpec, cw: number, ch: number): Placement {
  const scale = Math.max(cw / spec.width, ch / spec.height);
  const w = spec.width * scale, h = spec.height * scale;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  let left = cw / 2 - spec.focus[0] * w;
  let top = ch / 2 - spec.focus[1] * h;
  const k = spec.keep;
  if (k) {
    // if keep fits, shift the whole rect into the frame; otherwise center it
    const kx = k.x * w, kw = k.w * w, ky = k.y * h, kh = k.h * h;
    left = kw <= cw ? clamp(left, cw - kx - kw, -kx) : cw / 2 - (kx + kw / 2);
    top = kh <= ch ? clamp(top, ch - ky - kh, -ky) : ch / 2 - (ky + kh / 2);
  }
  return { scale, left: clamp(left, cw - w, 0), top: clamp(top, ch - h, 0) };
}

/** Ratio rect on the image → pixel rect in the container */
export function toPx(r: Rect, spec: SceneSpec, p: Placement) {
  return {
    left: p.left + r.x * spec.width * p.scale,
    top: p.top + r.y * spec.height * p.scale,
    width: r.w * spec.width * p.scale,
    height: r.h * spec.height * p.scale,
  };
}

/** First position greater than t */
export function upper(xs: number[], t: number): number {
  let lo = 0, hi = xs.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (xs[m] <= t) lo = m + 1;
    else hi = m;
  }
  return lo;
}
