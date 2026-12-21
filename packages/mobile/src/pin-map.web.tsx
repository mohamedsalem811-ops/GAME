export interface MapPin {
  lat: number;
  lng: number;
  kind: 'pickup' | 'drop' | 'driver';
  label: string;
}
export const inAppMap = false;
/** No in-app map on the web preview. */
export function PinMap(_: { pins: MapPin[]; showsMe?: boolean; height?: number }) {
  return null;
}
export function PinPicker(_: { start: { lat: number; lng: number }; onChange: (p: { lat: number; lng: number }) => void; height?: number; label: string }) {
  return null;
}
