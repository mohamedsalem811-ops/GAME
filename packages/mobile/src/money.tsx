import { View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import qrcode from 'qrcode-generator';
import { KIND_LABEL, StatementLine, toLyd } from '@wasly/shared';
import { Divider, Row, Txt, useTheme } from './ds';
import { space } from './ds/tokens';
import { useL } from './i18n';

/** Money with a sign and its currency: +12.5 د.ل / LYD −3 */
export function signedLyd(dirhams: number, lang: 'ar' | 'en') {
  const v = toLyd(Math.abs(dirhams)).toLocaleString('en', { maximumFractionDigits: 3 });
  const sign = dirhams > 0 ? '+' : dirhams < 0 ? '−' : '';
  return lang === 'ar' ? `${sign}${v} د.ل` : `${sign}LYD ${v}`;
}

export const dayTime = (at: string, lang: 'ar' | 'en', withTime = true) =>
  new Date(at).toLocaleString(lang === 'ar' ? 'ar-LY' : 'en-GB', {
    timeZone: 'Africa/Tripoli',
    weekday: withTime ? undefined : 'long',
    day: 'numeric',
    month: 'short',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });

/** A statement, newest first: positive is in the reader's favour. */
export function StatementList({ lines, showChannel }: { lines: StatementLine[]; showChannel?: boolean }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  if (!lines.length) return <Txt tone="muted">{L('لا حركات بعد.', 'Nothing here yet.')}</Txt>;
  return (
    <View>
      {lines.map((l, n) => (
        <View key={l.id}>
          {n > 0 ? <Divider /> : null}
          <Row style={{ paddingVertical: space.sm, alignItems: 'flex-start' }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Txt variant="bodyStrong">
                {L(...KIND_LABEL[l.kind])}
                {l.orderCode ? ` · ${l.orderCode}` : ''}
              </Txt>
              <Txt variant="small" tone="muted">
                {dayTime(l.at, lang)}
                {showChannel && l.channel ? ` · ${l.channel === 'bank' ? L('تحويل', 'bank') : L('نقدًا', 'cash')}` : ''}
                {l.ref ? ` · ${l.ref}` : ''}
              </Txt>
            </View>
            <Txt variant="bodyStrong" style={{ color: l.amount < 0 ? colors.danger : colors.text, writingDirection: 'ltr' }}>
              {signedLyd(l.amount, lang)}
            </Txt>
          </Row>
        </View>
      ))}
    </View>
  );
}

/** A QR code drawn with SVG, black on white so any scanner reads it in either theme. */
export function QrCode({ value, size = 220, label }: { value: string; size?: number; label: string }) {
  const qr = qrcode(0, 'M');
  qr.addData(value);
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 4;
  const cell = size / (n + quiet * 2);
  const cells: { x: number; y: number }[] = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) cells.push({ x: c, y: r });
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ backgroundColor: '#fff', borderRadius: 12, alignSelf: 'center' }}>
      <Svg width={size} height={size}>
        <Rect x={0} y={0} width={size} height={size} fill="#fff" />
        {cells.map(({ x, y }) => (
          <Rect key={`${x}-${y}`} x={(x + quiet) * cell} y={(y + quiet) * cell} width={cell + 0.3} height={cell + 0.3} fill="#000" />
        ))}
      </Svg>
    </View>
  );
}
