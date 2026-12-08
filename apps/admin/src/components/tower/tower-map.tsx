'use client';

import { readMapTiles, type TowerDriver, type TowerOrder } from '@wasly/shared';
import { useEffect, useRef } from 'react';
import type * as Leaflet from 'leaflet';
import 'leaflet/dist/leaflet.css';

const TRIPOLI: [number, number] = [32.86, 13.19];

export const DRIVER_COLOR = { free: '#0f766e', busy: '#d97706', blocked: '#dc2626', offline: '#94a3b8' } as const;
export function driverTone(d: TowerDriver): keyof typeof DRIVER_COLOR {
  if (d.blocked) return 'blocked';
  if (d.orderId) return 'busy';
  return d.online ? 'free' : 'offline';
}

interface Props {
  orders: TowerOrder[];
  drivers: TowerDriver[];
  selectedId: string | null;
  flagged: Set<string>;
  onSelect: (orderId: string) => void;
  labels: { pickup: string; drop: string };
}

/** Live map: drivers as dots, orders waiting for a driver as rings, the chosen order's route. */
export function TowerMap(props: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const lf = useRef<typeof Leaflet | null>(null);
  const layer = useRef<Leaflet.LayerGroup | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const lastSelected = useRef<string | null>(null);

  function draw() {
    const L = lf.current;
    const group = layer.current;
    if (!L || !group || !map.current) return;
    const { orders, drivers, selectedId, flagged, onSelect, labels } = latest.current;
    group.clearLayers();
    const selected = orders.find((o) => o.id === selectedId) ?? null;

    for (const o of orders) {
      if (o.id === selectedId) continue;
      const at = o.stage === 'to_drop' && o.drop.lat != null && o.drop.lng != null ? { lat: o.drop.lat, lng: o.drop.lng } : o.pickup;
      L.circleMarker([at.lat, at.lng], {
        radius: 7,
        color: flagged.has(o.id) ? '#dc2626' : '#071f1d',
        weight: 3,
        fillColor: '#ffffff',
        fillOpacity: 1,
      })
        .bindTooltip(o.code)
        .on('click', () => onSelect(o.id))
        .addTo(group);
    }

    for (const d of drivers) {
      if (d.lat == null || d.lng == null) continue;
      const tone = driverTone(d);
      L.circleMarker([d.lat, d.lng], { radius: 8, color: '#ffffff', weight: 2, fillColor: DRIVER_COLOR[tone], fillOpacity: 1 })
        .bindTooltip(d.name ?? d.phone)
        .on('click', () => d.orderId && onSelect(d.orderId))
        .addTo(group);
    }

    if (selected) {
      const pts: [number, number][] = [[selected.pickup.lat, selected.pickup.lng]];
      L.marker([selected.pickup.lat, selected.pickup.lng], { icon: pin(L, 'A', '#0f766e') }).bindTooltip(labels.pickup).addTo(group);
      if (selected.drop.lat != null && selected.drop.lng != null) {
        pts.push([selected.drop.lat, selected.drop.lng]);
        L.marker([selected.drop.lat, selected.drop.lng], { icon: pin(L, 'B', '#071f1d') }).bindTooltip(labels.drop).addTo(group);
        L.polyline(pts, { color: '#0f766e', weight: 3, dashArray: '6 6' }).addTo(group);
      }
      const d = drivers.find((x) => x.id === selected.driverId);
      if (d?.lat != null && d.lng != null) pts.push([d.lat, d.lng]);
      if (!selected.driverId) {
        // Still looking for a driver: show the nearest free ones too.
        const p = selected.pickup;
        drivers
          .filter((x) => x.online && !x.orderId && !x.blocked && x.lat != null && x.lng != null)
          .map((x) => ({ at: [x.lat!, x.lng!] as [number, number], dist: (x.lat! - p.lat) ** 2 + (x.lng! - p.lng) ** 2 }))
          .sort((a, b) => a.dist - b.dist)
          .slice(0, 3)
          .forEach((x) => pts.push(x.at));
      }
      if (lastSelected.current !== selected.id) {
        lastSelected.current = selected.id;
        map.current.fitBounds(L.latLngBounds(pts), { padding: [60, 60], maxZoom: 15 });
      }
    } else {
      lastSelected.current = null;
    }
  }

  useEffect(() => {
    let cancelled = false;
    import('leaflet').then((mod) => {
      if (cancelled || !el.current || map.current) return;
      const L = (mod as unknown as { default: typeof Leaflet }).default ?? mod;
      lf.current = L;
      const m = L.map(el.current).setView(TRIPOLI, 12);
      const tiles = readMapTiles();
      L.tileLayer(tiles.url, { maxZoom: tiles.maxZoom, attribution: tiles.attribution, subdomains: tiles.subdomains }).addTo(m);
      layer.current = L.layerGroup().addTo(m);
      map.current = m;
      draw();
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
     
  }, []);

  useEffect(draw);

  return <div ref={el} className="tower-map" />;
}

function pin(L: typeof Leaflet, text: string, color: string) {
  return L.divIcon({
    className: 'tower-pin',
    html: `<span style="background:${color}">${text}</span>`,
    iconSize: [28, 28],
    iconAnchor: [14, 28],
  });
}
