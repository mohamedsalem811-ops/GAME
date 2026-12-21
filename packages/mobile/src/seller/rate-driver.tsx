import { useState } from 'react';
import { Pressable } from 'react-native';
import { errorMessage, SELLER_RATING_TAGS, SellerRatingTag } from '@wasly/shared';
import { Button, Card, Chip, Field, Icon, Row, Txt, useTheme } from '../ds';
import { useL } from '../i18n';
import { SellerOrder, useSellerApi } from './data';

type L = ReturnType<typeof useL>['L'];

export const ratingTagLabel = (t: SellerRatingTag, L: L) =>
  ({
    on_time: L('في الوقت', 'On time'),
    careful: L('حافظ على الطرد', 'Careful with the parcel'),
    polite: L('محترم', 'Polite'),
    late: L('تأخّر', 'Late'),
    careless: L('لم يحافظ على الطرد', 'Careless with the parcel'),
    rude: L('غير محترم', 'Rude'),
    hard_to_reach: L('صعب التواصل معه', 'Hard to reach'),
  })[t];

const GOOD: SellerRatingTag[] = ['on_time', 'careful', 'polite'];

/** After delivery (or the return): the seller rates the driver once. Only the office sees it. */
export function RateDriverCard({ o, onDone }: { o: SellerOrder; onDone: (next: SellerOrder) => void }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const api = useSellerApi();
  const [stars, setStars] = useState(0);
  const [tags, setTags] = useState<SellerRatingTag[]>([]);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (o.sellerRating) {
    return (
      <Card>
        <Row gap={4}>
          <Txt variant="label">{L('تقييمك للسائق', 'Your rating of the driver')}</Txt>
          {Array.from({ length: 5 }, (_, i) => (
            <Icon key={i} name="star" size={18} color={i < o.sellerRating!.stars ? colors.accent : colors.border} />
          ))}
        </Row>
        {o.sellerRating.tags.length ? <Txt tone="muted">{o.sellerRating.tags.map((t) => ratingTagLabel(t, L)).join('، ')}</Txt> : null}
      </Card>
    );
  }
  if (!o.canRateDriver) return null;

  // Good things for good stars, problems for low ones.
  const shown = stars >= 4 ? GOOD : stars > 0 ? SELLER_RATING_TAGS.filter((t) => !GOOD.includes(t) || stars === 3) : [];

  async function send() {
    setBusy(true);
    setError(null);
    try {
      onDone(await api.rateDriver(o.id, { stars, tags: tags.filter((t) => shown.includes(t)), comment: comment.trim() || undefined }));
    } catch (err) {
      setError(errorMessage(lang, (err as Error).message));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <Txt variant="heading">{L('كيف كان السائق؟', 'How was the driver?')}</Txt>
      <Txt tone="muted">{L('يراه المكتب فقط، ويساعدنا نختار أفضل السائقين لك.', 'Only the office sees it. It helps us send you the best drivers.')}</Txt>
      <Row gap={6} accessibilityRole="radiogroup">
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable key={n} onPress={() => setStars(n)} accessibilityRole="radio" accessibilityState={{ checked: stars === n }} accessibilityLabel={L(`${n} من 5`, `${n} of 5`)} hitSlop={6}>
            <Icon name="star" size={34} color={n <= stars ? colors.accent : colors.border} />
          </Pressable>
        ))}
      </Row>
      {shown.length ? (
        <Row style={{ flexWrap: 'wrap' }}>
          {shown.map((t) => (
            <Chip key={t} label={ratingTagLabel(t, L)} selected={tags.includes(t)} onPress={() => setTags((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t].slice(-4)))} />
          ))}
        </Row>
      ) : null}
      {stars > 0 && stars <= 3 ? <Field label={L('ماذا حدث؟ (اختياري)', 'What happened? (optional)')} value={comment} onChangeText={setComment} maxLength={300} multiline /> : null}
      {error ? <Txt tone="danger">{error}</Txt> : null}
      {stars > 0 ? <Button title={L('أرسل التقييم', 'Send rating')} onPress={send} busy={busy} /> : null}
    </Card>
  );
}
