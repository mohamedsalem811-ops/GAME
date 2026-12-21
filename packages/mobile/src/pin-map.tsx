import { useEffect, useMemo, useRef } from 'react';
import { Platform, View } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import MapView, { Marker, Polygon, PROVIDER_GOOGLE } from 'react-native-maps';
import { useTheme } from './ds';
import { radii } from './ds/tokens';

export interface MapPin {
  lat: number;
  lng: number;
  kind: 'pickup' | 'drop' | 'driver';
  label: string;
}

/**
 * The Google map is only in the app builds made with the map keys (1.3.0 and later).
 * Inside Expo Go there is no key of ours, so the screens show what they showed before.
 */
export const inAppMap = Platform.OS !== 'web' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

/** A small map with the order's stops (and the driver), framed to fit them all. */
export function PinMap({ pins, showsMe = false, height = 180 }: { pins: MapPin[]; showsMe?: boolean; height?: number }) {
  const { colors } = useTheme();
  const ref = useRef<MapView>(null);
  const shown = pins.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  const key = shown.map((p) => `${p.kind}:${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join('|');

  const region = useMemo(() => {
    const lats = shown.map((p) => p.lat);
    const lngs = shown.map((p) => p.lng);
    const latMid = (Math.min(...lats) + Math.max(...lats)) / 2;
    const lngMid = (Math.min(...lngs) + Math.max(...lngs)) / 2;
    return {
      latitude: latMid,
      longitude: lngMid,
      latitudeDelta: Math.max(0.01, (Math.max(...lats) - Math.min(...lats)) * 1.6),
      longitudeDelta: Math.max(0.01, (Math.max(...lngs) - Math.min(...lngs)) * 1.6),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Re-frame only when a stop is added or removed, not on every driver move.
  const stops = shown.filter((p) => p.kind !== 'driver').length;
  useEffect(() => {
    if (shown.length > 1) {
      ref.current?.fitToCoordinates(
        shown.map((p) => ({ latitude: p.lat, longitude: p.lng })),
        { edgePadding: { top: 40, right: 40, bottom: 40, left: 40 }, animated: true },
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stops]);

  if (!inAppMap || shown.length === 0) return null;
  const color = { pickup: colors.brand, drop: colors.danger, driver: colors.info } as const;
  return (
    <View style={{ height, borderRadius: radii.lg, overflow: 'hidden', borderWidth: 1, borderColor: colors.border }}>
      <MapView
        ref={ref}
        provider={PROVIDER_GOOGLE}
        style={{ flex: 1 }}
        initialRegion={region}
        showsUserLocation={showsMe}
        showsMyLocationButton={false}
        toolbarEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        accessibilityLabel={shown.map((p) => p.label).join('، ')}
      >
        {shown.map((p) => (
          <Marker key={p.kind} coordinate={{ latitude: p.lat, longitude: p.lng }} title={p.label} pinColor={color[p.kind]} tracksViewChanges={false} />
        ))}
      </MapView>
    </View>
  );
}

/** A zone's outline ([lng, lat] pairs, as drawn in the dashboard) with its fill. */
export interface ZoneShade {
  id: string;
  ring: number[][];
  fill: string;
  stroke: string;
}

/** The service zones, shaded, framed to fit the ones given in `focus` (all when empty). */
export function ZoneMap({ zones, focus = [], height = 260, label }: { zones: ZoneShade[]; focus?: string[]; height?: number; label: string }) {
  const { colors } = useTheme();
  if (!inAppMap || !zones.length) return null;
  const framed = zones.filter((z) => focus.includes(z.id));
  const pts = (framed.length ? framed : zones).flatMap((z) => z.ring);
  const lngs = pts.map((p) => p[0]);
  const lats = pts.map((p) => p[1]);
  const [w, e, s, n] = [Math.min(...lngs), Math.max(...lngs), Math.min(...lats), Math.max(...lats)];
  return (
    <View style={{ height, borderRadius: radii.lg, overflow: 'hidden', borderWidth: 1, borderColor: colors.border }}>
      <MapView
        provider={PROVIDER_GOOGLE}
        style={{ flex: 1 }}
        initialRegion={{ latitude: (s + n) / 2, longitude: (w + e) / 2, latitudeDelta: Math.max(0.05, (n - s) * 1.3), longitudeDelta: Math.max(0.05, (e - w) * 1.3) }}
        showsUserLocation
        showsMyLocationButton={false}
        toolbarEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        accessibilityLabel={label}
      >
        {zones.map((z) => (
          <Polygon key={z.id} coordinates={z.ring.map(([longitude, latitude]) => ({ latitude, longitude }))} fillColor={z.fill} strokeColor={z.stroke} strokeWidth={1} />
        ))}
      </MapView>
    </View>
  );
}

/**
 * Move the map under a fixed pin to choose a spot exactly. The pin is the map's centre,
 * so it works with one finger and never hides under the finger.
 */
export function PinPicker({ start, onChange, height = 260, label }: { start: { lat: number; lng: number }; onChange: (p: { lat: number; lng: number }) => void; height?: number; label: string }) {
  const { colors } = useTheme();
  if (!inAppMap) return null;
  return (
    <View style={{ height, borderRadius: radii.lg, overflow: 'hidden', borderWidth: 1, borderColor: colors.border }}>
      <MapView
        provider={PROVIDER_GOOGLE}
        style={{ flex: 1 }}
        initialRegion={{ latitude: start.lat, longitude: start.lng, latitudeDelta: 0.004, longitudeDelta: 0.004 }}
        onRegionChangeComplete={(r) => onChange({ lat: r.latitude, lng: r.longitude })}
        showsUserLocation
        toolbarEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        accessibilityLabel={label}
      />
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' }}>
        {/* The pin's tip sits on the centre. */}
        <View style={{ alignItems: 'center', marginBottom: 34 }}>
          <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: colors.danger, borderWidth: 3, borderColor: '#FFFFFF' }} />
          <View style={{ width: 3, height: 12, backgroundColor: colors.danger }} />
        </View>
      </View>
    </View>
  );
}
