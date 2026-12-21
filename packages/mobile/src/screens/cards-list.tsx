import { useState } from 'react';
import { Image, RefreshControl, Share } from 'react-native';
import { cardPath, cardTitle, errorMessage, type CardView, type MyCards, type ShopMonth } from '@wasly/shared';
import { useAuth } from '../auth';
import { Button, Card, Screen, Toggle, TopBar, Txt, useTheme } from '../ds';
import { radii } from '../ds/tokens';
import { useL } from '../i18n';
import { TRACK_URL, useLoad } from '../seller/data';

/** Shares the picture itself. Only in builds with the sharing module; without it the card's link is shared. */
type SharePicture = (url: string, title: string) => Promise<void>;

/** The cards a shop or a driver has earned, newest first, each with its share buttons. */
export function CardsList({ driver = false, sharePicture }: { driver?: boolean; sharePicture?: SharePicture }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const { request } = useAuth();
  const mine = useLoad(() => request<MyCards>('/me/cards'));
  const [error, setError] = useState<string | null>(null);
  const cards = mine.data?.cards ?? [];

  async function setFullName(fullName: boolean) {
    setError(null);
    try {
      mine.setData(await request<MyCards>('/driver/cards/name', { method: 'PUT', body: JSON.stringify({ fullName }) }));
    } catch (e) {
      setError((e as { code?: string }).code ?? 'network');
    }
  }

  return (
    <Screen refreshControl={<RefreshControl refreshing={mine.loading && !!mine.data} onRefresh={mine.reload} tintColor={colors.brand} />}>
      <TopBar title={driver ? L('بطاقات إنجازاتي', 'My milestone cards') : L('بطاقاتي', 'My cards')} home="/home" />
      {mine.error && !mine.data ? <Txt tone="danger">{errorMessage(lang, mine.error)}</Txt> : null}
      {error ? <Txt tone="danger" accessibilityLiveRegion="polite">{errorMessage(lang, error)}</Txt> : null}
      {mine.data && !cards.length ? (
        <Card>
          <Txt>
            {driver
              ? L('بطاقتك الأولى تصلك مع أول توصيلة.', 'Your first card comes with your first delivery.')
              : L('بطاقة شهرك تصلك هنا في أول كل شهر، وبطاقة خاصة عند 100 و500 و1,000 توصيلة.', 'Your month’s card arrives here on the 1st, and a special one at 100, 500 and 1,000 deliveries.')}
          </Txt>
        </Card>
      ) : null}
      {driver && cards.length ? (
        <Card>
          <Toggle
            label={L('اسمي الكامل على البطاقة', 'My full name on the card')}
            detail={L('بدونه يظهر اسمك الأول فقط.', 'Without it, only your first name shows.')}
            value={mine.data?.fullName ?? false}
            onChange={setFullName}
          />
        </Card>
      ) : null}
      {cards.map((c) => (
        <OneCard key={c.token} c={c} version={mine.data?.fullName ? 'f' : 's'} sharePicture={sharePicture} />
      ))}
    </Screen>
  );
}

function OneCard({ c, version, sharePicture }: { c: CardView; version: string; sharePicture?: SharePicture }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const title = cardTitle(c, lang);
  const link = `${TRACK_URL}${cardPath(c)}`;
  // The name choice is in the address, so the phone never shows the old picture.
  const picture = (size: string) => `${link}/card?size=${size}&n=${version}`;
  return (
    <Card>
      <Txt variant="heading">{title}</Txt>
      <Image source={{ uri: picture('post') }} accessibilityLabel={title} style={{ width: '100%', aspectRatio: 1, borderRadius: radii.lg, backgroundColor: colors.surfaceMuted }} />
      {c.month ? <Change m={c.month} /> : null}
      {sharePicture ? (
        <>
          <Button variant="accent" icon="share" title={L('شاركها للحالة', 'Share for Status')} onPress={() => sharePicture(picture('story'), title).catch(() => undefined)} />
          <Button variant="secondary" icon="image" title={L('شاركها منشورًا', 'Share as a post')} onPress={() => sharePicture(picture('post'), title).catch(() => undefined)} />
        </>
      ) : (
        <Button variant="accent" icon="share" title={L('شاركها', 'Share it')} onPress={() => Share.share({ message: `${title}\n${link}` }).catch(() => undefined)} />
      )}
    </Card>
  );
}

function Change({ m }: { m: ShopMonth }) {
  const { L } = useL();
  if (m.change === null) return null;
  const text =
    m.change === 0
      ? L('نفس عدد الشهر الذي قبله.', 'The same as the month before.')
      : m.change > 0
        ? L(`أكثر من الشهر الذي قبله بنسبة ${m.change}%.`, `${m.change}% more than the month before.`)
        : L(`أقل من الشهر الذي قبله بنسبة ${-m.change}%. هذا يظهر لك فقط، لا على البطاقة.`, `${-m.change}% fewer than the month before. Only you see this; it isn’t on the card.`);
  return <Txt variant="small" tone="muted">{text}</Txt>;
}
