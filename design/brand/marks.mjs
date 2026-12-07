// The Wasly mark, "The Waw Wheel": the و that opens وصّلي drawn as a wheel in
// motion. The loop is the tyre, the tail is the road behind it, and speed lines
// push it right to left, the way Arabic reads. Palette "Hi-vis": volt on ink.
// One source of truth for every SVG and PNG made by render.mjs.

export const colors = {
  volt: '#CCF23D',
  ink: '#12160F',
  olive: '#3E5C0A',
  white: '#FFFFFF',
};

/** The mark on a 120 x 120 grid. `wheel` paints the tyre and road, `hub` the centre dot, `speed` the speed lines. */
export function markPaths({ wheel, hub, speed }) {
  return [
    `<circle cx="56" cy="42" r="22" fill="none" stroke="${wheel}" stroke-width="12"/>`,
    `<path d="M78 46 C80 80 58 100 16 100" fill="none" stroke="${wheel}" stroke-width="12" stroke-linecap="round"/>`,
    `<circle cx="56" cy="42" r="6" fill="${hub}"/>`,
    `<path d="M92 24 H106 M96 42 H110 M92 60 H104" stroke="${speed}" stroke-width="6" stroke-linecap="round"/>`,
  ].join('');
}

/**
 * A square SVG with the mark centred. `scale` is how much of the side the
 * mark's 120-unit grid fills (1 = edge to edge).
 */
export function markSvg({ size = 120, background, scale = 1, ...paint }) {
  const s = (size * scale) / 120;
  const offset = (size - 120 * s) / 2;
  const bg = background ? `<rect width="${size}" height="${size}" fill="${background}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">${bg}<g transform="translate(${offset} ${offset}) scale(${s})">${markPaths(paint)}</g></svg>`;
}

// Sellers get the volt wheel on an ink tile; drivers the reverse, so the two apps never mix up on a phone.
export const themes = {
  seller: { background: colors.ink, wheel: colors.volt, hub: colors.white, speed: colors.volt },
  driver: { background: colors.volt, wheel: colors.ink, hub: colors.white, speed: colors.ink },
};
