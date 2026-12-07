import { BRAND_COLORS as C, MARK_PATHS as M } from '@wasly/shared';

/** The Waw Wheel: volt on dark backgrounds, ink on light ones. */
export function Mark({ size = 32, onDark }: { size?: number; onDark?: boolean }) {
  const wheel = onDark ? C.volt : C.ink;
  return (
    <svg width={size} height={size} viewBox={M.viewBox} aria-hidden="true">
      <circle {...M.tyre} fill="none" stroke={wheel} strokeWidth={M.width} />
      <path d={M.road} fill="none" stroke={wheel} strokeWidth={M.width} strokeLinecap="round" />
      <circle {...M.hub} fill={onDark ? C.white : C.olive} />
      <path d={M.speed} stroke={onDark ? C.volt : C.olive} strokeWidth={M.speedWidth} strokeLinecap="round" />
    </svg>
  );
}
