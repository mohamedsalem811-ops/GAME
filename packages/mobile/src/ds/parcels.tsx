import Svg, { Path, Rect } from 'react-native-svg';
import { svgA11y } from './svg-a11y';

/** Parcel sizes as pictograms instead of words. Limits are checked by the API in step 3. */
export const PARCEL_SIZES = ['envelope', 'shoebox', 'suitcase', 'fridge', 'pallet'] as const;
export type ParcelSize = (typeof PARCEL_SIZES)[number];

export function ParcelIcon({
  size: kind,
  px = 48,
  color,
  fill,
}: {
  size: ParcelSize;
  px?: number;
  color: string;
  fill: string;
}) {
  const common = { stroke: color, strokeWidth: 2.4, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  return (
    <Svg width={px} height={px} viewBox="0 0 48 48" {...svgA11y()}>
      {kind === 'envelope' && (
        <>
          <Rect x="6" y="14" width="36" height="22" rx="3" fill={fill} {...common} />
          <Path d="M7 16l17 12 17-12" fill="none" {...common} />
        </>
      )}
      {kind === 'shoebox' && (
        <>
          <Rect x="7" y="21" width="34" height="17" rx="2" fill={fill} {...common} />
          <Rect x="5" y="15" width="38" height="7" rx="2" fill={fill} {...common} />
          <Path d="M20 29h8" fill="none" {...common} />
        </>
      )}
      {kind === 'suitcase' && (
        <>
          <Rect x="8" y="15" width="32" height="25" rx="4" fill={fill} {...common} />
          <Path d="M18 15v-5h12v5M16 15v25M32 15v25" fill="none" {...common} />
        </>
      )}
      {kind === 'fridge' && (
        <>
          <Rect x="13" y="4" width="22" height="40" rx="3" fill={fill} {...common} />
          <Path d="M13 18h22M18 9v5M18 23v8" fill="none" {...common} />
        </>
      )}
      {kind === 'pallet' && (
        <>
          <Rect x="7" y="12" width="15" height="13" rx="1.5" fill={fill} {...common} />
          <Rect x="26" y="12" width="15" height="13" rx="1.5" fill={fill} {...common} />
          <Rect x="7" y="25" width="34" height="10" rx="1.5" fill={fill} {...common} />
          <Path d="M4 39h40M4 44h40M8 39v5M24 39v5M40 39v5" fill="none" {...common} />
        </>
      )}
    </Svg>
  );
}
