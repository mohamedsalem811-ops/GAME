// The Wasly mark, "The Shadda Route": the shadda of وصّلي drawn as a delivery
// route that leaves the shop, weaves through the streets and ends in a drop pin.
// One source of truth for every SVG and PNG made by render.mjs.

export const colors = {
  teal: '#0F766E',
  night: '#0B2F2C',
  saffron: '#F59E0B',
  white: '#FFFFFF',
};

/** The mark on a 120 x 120 grid. `route` and `pin` are fills; `hole` is the pin's eye colour, or 'cut'. */
export function markPaths({ route, pin, hole }) {
  return [
    `<path d="M16 74 C16 52 34 52 38 68 C42 84 58 84 62 66 C66 48 80 50 84 64" fill="none" stroke="${route}" stroke-width="11" stroke-linecap="round"/>`,
    `<circle cx="16" cy="80" r="8" fill="${route}"/>`,
    // hole 'cut' punches the pin's eye out (for one-colour icons).
    `<path d="M96 84 C88 72 80 64 80 47 A16 16 0 1 1 112 47 C112 64 104 72 96 84 Z${hole === 'cut' ? ' M90 47 A6 6 0 1 0 102 47 A6 6 0 1 0 90 47 Z' : ''}" fill="${pin}" fill-rule="evenodd"/>`,
    hole && hole !== 'cut' ? `<circle cx="96" cy="47" r="6" fill="${hole}"/>` : '',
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

export const themes = {
  seller: { background: colors.teal, route: colors.white, pin: colors.saffron, hole: colors.teal },
  driver: { background: colors.saffron, route: colors.night, pin: colors.white, hole: colors.saffron },
};
