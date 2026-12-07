/**
 * The Wasly brand for every surface. The mark is "The Waw Wheel": the و that
 * opens وصّلي drawn as a wheel in motion. The loop is the tyre, the tail is the
 * road behind it, and speed lines push it right to left, the way Arabic reads.
 * The palette is "Hi-vis": the colour of a rider's safety vest on near-black
 * ink, used as a touch on mostly white screens. Same geometry as
 * design/brand/marks.mjs, on a 120 x 120 grid.
 */
export const BRAND_COLORS = {
  /** Buttons, highlights, the app tile. Never text on a light background. */
  volt: '#CCF23D',
  voltSoft: '#F1F8D2',
  /** Text, dark tiles, night mode. */
  ink: '#12160F',
  /** Links and brand text on light backgrounds (6.9:1 on paper). */
  olive: '#3E5C0A',
  paper: '#F4F3EE',
  white: '#FFFFFF',
  slate: '#596052',
  mist: '#E4E6DE',
} as const;

export const MARK_PATHS = {
  viewBox: '0 0 120 120',
  tyre: { cx: 56, cy: 42, r: 22 },
  road: 'M78 46 C80 80 58 100 16 100',
  hub: { cx: 56, cy: 42, r: 6 },
  speed: 'M92 24 H106 M96 42 H110 M92 60 H104',
  width: 12,
  speedWidth: 6,
} as const;
