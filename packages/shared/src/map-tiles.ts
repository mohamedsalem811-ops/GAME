/**
 * Where the dashboard and recipient pages get their map pictures. Set on the server with
 * MAP_TILE_URL and MAP_TILE_ATTRIBUTION (a provider such as MapTiler or Stadia, with Arabic labels);
 * until then CARTO's free tiles, which suit testing. OpenStreetMap's own servers don't allow use by apps like ours.
 */
export interface MapTiles {
  url: string;
  attribution: string;
  maxZoom: number;
  subdomains: string;
}

export const DEFAULT_MAP_TILES: MapTiles = {
  url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
  attribution: '© OpenStreetMap contributors © CARTO',
  maxZoom: 19,
  subdomains: 'abcd',
};

export const MAP_TILES_META = 'wasly-map-tiles';

/** On the server: the tiles chosen in the environment, or the default. */
export function mapTilesFromEnv(env: Record<string, string | undefined>): MapTiles {
  if (!env.MAP_TILE_URL) return DEFAULT_MAP_TILES;
  return {
    url: env.MAP_TILE_URL,
    attribution: env.MAP_TILE_ATTRIBUTION || '© OpenStreetMap contributors',
    maxZoom: Number(env.MAP_TILE_MAX_ZOOM) || 19,
    subdomains: env.MAP_TILE_SUBDOMAINS || 'abc',
  };
}

/** In the browser: the tiles the page was served with (a meta tag in the page head). */
export function readMapTiles(): MapTiles {
  const raw = typeof document === 'undefined' ? null : document.querySelector(`meta[name="${MAP_TILES_META}"]`)?.getAttribute('content');
  if (!raw) return DEFAULT_MAP_TILES;
  try {
    return { ...DEFAULT_MAP_TILES, ...(JSON.parse(raw) as Partial<MapTiles>) };
  } catch {
    return DEFAULT_MAP_TILES;
  }
}
