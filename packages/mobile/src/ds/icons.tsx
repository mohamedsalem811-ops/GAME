import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { I18nManager, Platform } from 'react-native';
import { svgA11y, webIsRtl } from './svg-a11y';

/**
 * Line icons on a 24 grid, drawn for Wasly. Each one is decorative unless the
 * caller gives it a label; buttons carry their own words.
 */
const ICONS = {
  plus: <Path d="M12 5v14M5 12h14" />,
  check: <Path d="M5 12.5l4.5 4.5L19 7" />,
  close: <Path d="M6 6l12 12M18 6L6 18" />,
  phone: <Path d="M5 4h3.5l2 5-2.4 1.6a11 11 0 0 0 5.3 5.3L15 13.5l5 2V19a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />,
  pin: (
    <>
      <Path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z" />
      <Circle cx="12" cy="9" r="2.5" />
    </>
  ),
  paste: (
    <>
      <Rect x="8" y="3" width="8" height="4" rx="1" />
      <Path d="M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M8 12h8M8 16h5" />
    </>
  ),
  cash: (
    <>
      <Rect x="2.5" y="6" width="19" height="12" rx="2" />
      <Circle cx="12" cy="12" r="2.8" />
      <Path d="M6 9.5v5M18 9.5v5" />
    </>
  ),
  clock: (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M12 7v5l3.5 2" />
    </>
  ),
  alert: <Path d="M12 3.5l9.5 16.5h-19zM12 10v4.5M12 17.2v.3" />,
  forward: <Path d="M9 5.5l6.5 6.5L9 18.5" />,
  play: <Path d="M8 5v14l11-7z" />,
  pause: <Path d="M8.5 5.5v13M15.5 5.5v13" />,
  back: <Path d="M15 5.5L8.5 12l6.5 6.5" />,
  repeat: <Path d="M4 11a8 8 0 0 1 14-5.3M19 3.5v4.5h-4.5M20 13a8 8 0 0 1-14 5.3M5 20.5V16h4.5" />,
  qr: (
    <>
      <Rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1" />
      <Rect x="14" y="3.5" width="6.5" height="6.5" rx="1" />
      <Rect x="3.5" y="14" width="6.5" height="6.5" rx="1" />
      <Path d="M14 14h2.5v2.5H14zM18 18h2.5v2.5H18zM14 20.5h2M20.5 14v2" />
    </>
  ),
  camera: (
    <>
      <Path d="M3.5 8.5h3.5l2-3h6l2 3h3.5v11h-17z" />
      <Circle cx="12" cy="13.5" r="3.5" />
    </>
  ),
  mic: (
    <>
      <Rect x="9" y="3" width="6" height="11" rx="3" />
      <Path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    </>
  ),
  share: (
    <>
      <Circle cx="18" cy="5.5" r="2.5" />
      <Circle cx="6" cy="12" r="2.5" />
      <Circle cx="18" cy="18.5" r="2.5" />
      <Path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1" />
    </>
  ),
  chat: <Path d="M4 5h16v11H10l-6 4z" />,
  store: <Path d="M3.5 9.5L5.5 4h13l2 5.5M4.5 9.5V20h15V9.5M3.5 9.5h17M9.5 20v-5.5h5V20" />,
  scooter: (
    <>
      <Circle cx="6" cy="17" r="2.8" />
      <Circle cx="18" cy="17" r="2.8" />
      <Path d="M6 17h6.5l3-7.5H19M15.5 9.5L14 5.5h-2.5M9 13h4" />
    </>
  ),
  car: (
    <>
      <Path d="M3.5 16.5v-4l2-5h13l2 5v4z" />
      <Circle cx="7.5" cy="17" r="2" />
      <Circle cx="16.5" cy="17" r="2" />
    </>
  ),
  van: (
    <>
      <Path d="M2.5 16.5V6.5h12.5l3.5 4.5 3 1.5v4z" />
      <Path d="M15 6.5v5h3.5M8.5 6.5v5" />
      <Circle cx="7" cy="17" r="2" />
      <Circle cx="17" cy="17" r="2" />
    </>
  ),
  truck: (
    <>
      <Path d="M2.5 16.5V5h11v11.5zM13.5 9h4.5l3 3.5v4h-7.5" />
      <Circle cx="6.5" cy="17.5" r="2" />
      <Circle cx="17.5" cy="17.5" r="2" />
    </>
  ),
  navigate: <Path d="M3.5 11L20.5 3.5 13 20.5l-2-7.5z" />,
  parcel: <Path d="M3.5 7.5L12 3.5l8.5 4v9L12 20.5l-8.5-4zM3.5 7.5L12 11.5l8.5-4M12 11.5v9" />,
  star: <Path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 17l-5.2 2.7 1-5.9-4.3-4.1 5.9-.8z" />,
  user: (
    <>
      <Circle cx="12" cy="8" r="4" />
      <Path d="M4 20.5a8 8 0 0 1 16 0" />
    </>
  ),
  search: (
    <>
      <Circle cx="11" cy="11" r="6.5" />
      <Path d="M16 16l4.5 4.5" />
    </>
  ),
  bell: <Path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5h4" />,
  moon: <Path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z" />,
  sun: (
    <>
      <Circle cx="12" cy="12" r="4" />
      <Path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </>
  ),
  globe: (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M3 12h18M12 3c2.5 2.6 3.5 5.6 3.5 9s-1 6.4-3.5 9c-2.5-2.6-3.5-5.6-3.5-9s1-6.4 3.5-9z" />
    </>
  ),
  home: <Path d="M3.5 11L12 4l8.5 7M5.5 9.5V20h13V9.5" />,
  list: <Path d="M8.5 6.5h12M8.5 12h12M8.5 17.5h12M4 6.5h.5M4 12h.5M4 17.5h.5" />,
  wallet: (
    <>
      <Path d="M4 6.5h14.5a2 2 0 0 1 2 2v9.5a2 2 0 0 1-2 2H5.5A2 2 0 0 1 3.5 18V6a2 2 0 0 1 2-2H16" />
      <Path d="M16 13.5h.5" />
    </>
  ),
  undo: <Path d="M9 7.5L4.5 12 9 16.5M4.5 12H15a5 5 0 0 1 0 10h-2" />,
  help: (
    <>
      <Circle cx="12" cy="12" r="8.5" />
      <Path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7M12 16.8v.3" />
    </>
  ),
  door: <Path d="M6 20.5V4.5h10v16M3.5 20.5h17M13 12.5v.5" />,
  image: (
    <>
      <Rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <Circle cx="9" cy="10" r="1.5" />
      <Path d="M4 17.5l5-4.5 4 3.5 2.5-2 5 4" />
    </>
  ),
} as const;

export type IconName = keyof typeof ICONS;

/** Icons that point along the reading direction flip in Arabic. */
const DIRECTIONAL: IconName[] = ['forward', 'back', 'navigate', 'scooter', 'car', 'van', 'truck', 'undo'];

export function Icon({
  name,
  size = 24,
  color,
  strokeWidth = 2,
  label,
  rtl,
}: {
  name: IconName;
  size?: number;
  color: string;
  strokeWidth?: number;
  label?: string;
  /** Override the layout direction (web reads it from the language). */
  rtl?: boolean;
}) {
  const flip = DIRECTIONAL.includes(name) && (rtl ?? (Platform.OS === 'web' ? webIsRtl() : I18nManager.isRTL));
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={flip ? { transform: [{ scaleX: -1 }] } : undefined}
      {...svgA11y(label)}
    >
      {ICONS[name]}
    </Svg>
  );
}
