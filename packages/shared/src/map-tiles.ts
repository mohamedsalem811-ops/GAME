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
  /** Google's map pictures (Map Tiles API): the web key, limited to our sites. The url then holds {session}. */
  googleKey?: string;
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
  if (env.GOOGLE_MAPS_WEB_KEY) {
    return {
      url: `https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session={session}&key=${env.GOOGLE_MAPS_WEB_KEY}`,
      attribution: `Map data ©${new Date().getFullYear()} Google`,
      maxZoom: 21,
      subdomains: '',
      googleKey: env.GOOGLE_MAPS_WEB_KEY,
    };
  }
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

/** The parts of Leaflet used here, so this file needs no Leaflet types. */
interface TileMaker {
  tileLayer(url: string, options: { maxZoom: number; attribution: string; subdomains: string }): { addTo(map: never): unknown };
}

const SESSION_STORE = 'wasly-google-tiles';

/** Google's tiles need a session (valid about two weeks): kept in the browser, made again when it runs out. */
async function googleSession(key: string): Promise<string> {
  try {
    const kept = JSON.parse(localStorage.getItem(SESSION_STORE) ?? 'null') as { key: string; session: string; until: number } | null;
    if (kept && kept.key === key.slice(-6) && kept.until > Date.now() + 3_600_000) return kept.session;
  } catch {
    // A broken saved copy: make a new session.
  }
  const res = await fetch(`https://tile.googleapis.com/v1/createSession?key=${key}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mapType: 'roadmap', language: 'ar', region: 'LY' }),
  });
  if (!res.ok) throw new Error(`Google tiles session: ${res.status}`);
  const body = (await res.json()) as { session: string; expiry: string };
  try {
    localStorage.setItem(SESSION_STORE, JSON.stringify({ key: key.slice(-6), session: body.session, until: Number(body.expiry) * 1000 }));
  } catch {
    // Private browsing: fine, a session is made per page.
  }
  return body.session;
}

/** Puts the map pictures on a Leaflet map: Google's when the web key is set, else the configured or free tiles. */
export function addMapTiles(L: TileMaker, map: unknown) {
  const tiles = readMapTiles();
  const add = (t: MapTiles) => L.tileLayer(t.url, { maxZoom: t.maxZoom, attribution: t.attribution, subdomains: t.subdomains }).addTo(map as never);
  if (!tiles.googleKey) return void add(tiles);
  googleSession(tiles.googleKey)
    .then((session) => add({ ...tiles, url: tiles.url.replace('{session}', session) }))
    .catch(() => add(DEFAULT_MAP_TILES));
}
