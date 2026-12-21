import { useEffect } from 'react';
import { View } from 'react-native';
import { DEMAND_REFRESH_MINUTES, type DemandView } from '@wasly/shared';
import { useAuth } from '../auth';
import { Card, Row, Txt, useTheme } from '../ds';
import { useL } from '../i18n';
import { ZoneMap } from '../pin-map';
import { useLoad } from '../seller/data';

/** Stronger colour = more orders likely. The names and numbers under the map say the same in words. */
const FILL = ['rgba(62,92,10,0.04)', 'rgba(62,92,10,0.20)', 'rgba(62,92,10,0.42)', 'rgba(62,92,10,0.68)'];

/** Where the next hour's orders are likely to come from: numbers per zone only. */
export function DemandCard() {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const { request } = useAuth();
  const { data, reload } = useLoad(() => request<DemandView>('/driver/demand'));
  useEffect(() => {
    const t = setInterval(() => reload(true), DEMAND_REFRESH_MINUTES * 60_000);
    return () => clearInterval(t);
  }, [reload]);
  if (!data) return null;
  const busy = data.zones.filter((z) => z.level > 0).slice(0, 3);
  const words = ['', L('هادئة', 'Quiet'), L('متوسطة', 'Steady'), L('مزدحمة', 'Busy')];
  return (
    <Card>
      <Txt variant="heading">{L('أين الطلبات في الساعة القادمة؟', 'Where will orders be in the next hour?')}</Txt>
      {busy.length ? (
        <>
          <ZoneMap
            zones={data.zones.map((z) => ({ id: z.id, ring: z.polygon.coordinates[0], fill: FILL[z.level], stroke: 'rgba(62,92,10,0.45)' }))}
            focus={busy.map((z) => z.id)}
            label={L('خريطة المناطق: الأغمق أكثر طلبات', 'Map of zones: darker means more orders')}
          />
          {busy.map((z) => (
            <Row key={z.id} style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">{lang === 'ar' ? z.nameAr : z.nameEn}</Txt>
                <Txt variant="small" tone="muted">
                  {z.waiting ? L(`${z.waiting} ينتظر سائقًا الآن`, `${z.waiting} waiting for a driver now`) : L('حسب الأسابيع الماضية', 'From the past weeks')}
                </Txt>
              </View>
              <Txt variant="label" style={{ color: colors.brand }}>{words[z.level]}</Txt>
            </Row>
          ))}
        </>
      ) : (
        <Txt tone="muted">{L('لا منطقة مزدحمة متوقعة الآن.', 'No zone is expected to be busy right now.')}</Txt>
      )}
      <Txt variant="small" tone="muted">{L('توقع من نفس اليوم والساعة في آخر أربعة أسابيع، وليس وعدًا بطلبات.', 'A forecast from the same day and hour over four weeks, not a promise of orders.')}</Txt>
    </Card>
  );
}
