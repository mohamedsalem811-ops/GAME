'use client';

import { useEffect, useRef } from 'react';
import type * as Leaflet from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { LatLng } from '@wasly/shared';

export interface MapZone {
  id: string;
  name: string;
  color: string;
  active: boolean;
  /** Outer ring as [lng, lat], closed or not. */
  ring: [number, number][];
}

interface Props {
  zones: MapZone[];
  selectedId: string | null;
  /** The ring being edited: its corners can be dragged, added and removed. */
  editRing: [number, number][] | null;
  onEditRing: (ring: [number, number][]) => void;
  onZoneClick: (id: string) => void;
  onMapClick: (p: LatLng) => void;
  pins: { pickup?: LatLng | null; drop?: LatLng | null };
  pinLabels: { pickup: string; drop: string };
  cursor?: 'crosshair' | 'default';
}

const TRIPOLI: [number, number] = [32.86, 13.19];
const open = (ring: [number, number][]) =>
  ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;

export function ZoneMap(props: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const L = useRef<typeof Leaflet | null>(null);
  const zoneLayer = useRef<Leaflet.LayerGroup | null>(null);
  const editLayer = useRef<Leaflet.LayerGroup | null>(null);
  const pinLayer = useRef<Leaflet.LayerGroup | null>(null);
  // Handlers change every render; the map keeps calling the latest ones.
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    let cancelled = false;
    import('leaflet').then((mod) => {
      if (cancelled || !el.current || map.current) return;
      const lf = (mod as unknown as { default: typeof Leaflet }).default ?? mod;
      L.current = lf;
      const m = lf.map(el.current, { zoomControl: true, attributionControl: true }).setView(TRIPOLI, 12);
      lf.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© OpenStreetMap',
      }).addTo(m);
      zoneLayer.current = lf.layerGroup().addTo(m);
      editLayer.current = lf.layerGroup().addTo(m);
      pinLayer.current = lf.layerGroup().addTo(m);
      m.on('click', (e: Leaflet.LeafletMouseEvent) => latest.current.onMapClick({ lat: e.latlng.lat, lng: e.latlng.lng }));
      map.current = m;
      draw();
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    draw();
  });

  function draw() {
    const lf = L.current;
    const m = map.current;
    if (!lf || !m || !zoneLayer.current || !editLayer.current || !pinLayer.current) return;
    const p = latest.current;
    m.getContainer().style.cursor = p.cursor === 'crosshair' ? 'crosshair' : '';

    zoneLayer.current.clearLayers();
    for (const z of p.zones) {
      if (p.editRing && z.id === p.selectedId) continue;
      const selected = z.id === p.selectedId;
      const poly = lf
        .polygon(
          open(z.ring).map(([lng, lat]) => [lat, lng] as [number, number]),
          {
            color: selected ? '#12160F' : z.color,
            weight: selected ? 3 : 1.5,
            fillColor: z.color,
            fillOpacity: z.active ? (selected ? 0.35 : 0.18) : 0.05,
            dashArray: z.active ? undefined : '4 4',
          },
        )
        .bindTooltip(z.name, { sticky: true, direction: 'top' });
      poly.on('click', (e: Leaflet.LeafletMouseEvent) => {
        lf.DomEvent.stopPropagation(e);
        if (latest.current.cursor === 'crosshair') latest.current.onMapClick({ lat: e.latlng.lat, lng: e.latlng.lng });
        else latest.current.onZoneClick(z.id);
      });
      poly.addTo(zoneLayer.current);
    }

    editLayer.current.clearLayers();
    if (p.editRing) {
      const ring = open(p.editRing);
      const latlngs = ring.map(([lng, lat]) => [lat, lng] as [number, number]);
      if (ring.length >= 2) lf.polygon(latlngs, { color: '#3E5C0A', weight: 2.5, fillOpacity: 0.2, interactive: false }).addTo(editLayer.current);
      const corner = lf.divIcon({ className: 'zm-corner', iconSize: [14, 14] });
      const mid = lf.divIcon({ className: 'zm-mid', iconSize: [10, 10] });
      ring.forEach(([lng, lat], i) => {
        const marker = lf.marker([lat, lng], { draggable: true, icon: corner, title: '⌥ / Alt + click: remove' });
        marker.on('dragend', () => {
          const ll = marker.getLatLng();
          const next = [...ring];
          next[i] = [round(ll.lng), round(ll.lat)];
          latest.current.onEditRing(next);
        });
        marker.on('click', (e: Leaflet.LeafletMouseEvent) => {
          lf.DomEvent.stopPropagation(e);
          if ((e.originalEvent.altKey || e.originalEvent.metaKey) && ring.length > 3) latest.current.onEditRing(ring.filter((_, j) => j !== i));
        });
        marker.addTo(editLayer.current!);
        if (ring.length >= 3) {
          const [lng2, lat2] = ring[(i + 1) % ring.length];
          const half = lf.marker([(lat + lat2) / 2, (lng + lng2) / 2], { icon: mid, title: '+' });
          half.on('click', (e: Leaflet.LeafletMouseEvent) => {
            lf.DomEvent.stopPropagation(e);
            const next = [...ring];
            next.splice(i + 1, 0, [round((lng + lng2) / 2), round((lat + lat2) / 2)]);
            latest.current.onEditRing(next);
          });
          half.addTo(editLayer.current!);
        }
      });
    }

    pinLayer.current.clearLayers();
    const pin = (pt: LatLng, label: string, tone: string) =>
      lf
        .marker([pt.lat, pt.lng], { icon: lf.divIcon({ className: `zm-pin ${tone}`, html: `<span>${label}</span>`, iconSize: [28, 28], iconAnchor: [14, 14] }) })
        .addTo(pinLayer.current!);
    if (p.pins.pickup) pin(p.pins.pickup, p.pinLabels.pickup, 'pickup');
    if (p.pins.drop) pin(p.pins.drop, p.pinLabels.drop, 'drop');
  }

  return <div ref={el} className="zone-map" role="application" aria-label="map" />;
}

const round = (n: number) => Math.round(n * 1e5) / 1e5;
