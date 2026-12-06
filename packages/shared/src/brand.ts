/**
 * The Wasly brand for every surface. The mark is "The Shadda Route": the
 * shadda of وصّلي drawn as a delivery route that ends in a drop pin, on a
 * 120 x 120 grid. Same geometry as design/brand/marks.mjs.
 */
export const BRAND_COLORS = {
  teal: '#0F766E',
  tealDeep: '#115E59',
  night: '#0B2F2C',
  saffron: '#F59E0B',
  paper: '#F5F6F4',
  ink: '#14211F',
  slate: '#4A5A57',
  mist: '#DCE3E1',
} as const;

export const MARK_PATHS = {
  viewBox: '0 0 120 120',
  route: 'M16 74 C16 52 34 52 38 68 C42 84 58 84 62 66 C66 48 80 50 84 64',
  routeStart: { cx: 16, cy: 80, r: 8 },
  pin: 'M96 84 C88 72 80 64 80 47 A16 16 0 1 1 112 47 C112 64 104 72 96 84 Z',
  pinEye: { cx: 96, cy: 47, r: 6 },
  routeWidth: 11,
} as const;
