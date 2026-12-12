import { useState } from 'react';
import { Linking } from 'react-native';
import { errorMessage, TermsStatus } from '@wasly/shared';
import { Button, Card, Row, Toggle, Txt } from '../ds';
import { useL } from '../i18n';
import { TRACK_URL, useSellerApi } from './data';

/**
 * Shown instead of the order form until the seller has accepted the current terms: before the
 * first order, and again whenever the office raises the terms version.
 */
export function TermsGate({ status, onAccepted }: { status: TermsStatus; onAccepted: (s: TermsStatus) => void }) {
  const { L, lang } = useL();
  const sellerApi = useSellerApi();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = (page: string) => Linking.openURL(`${TRACK_URL}/${page}?lang=${lang}`).catch(() => undefined);
  const again = status.acceptedVersion !== null;

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      onAccepted(await sellerApi.acceptTerms(status.version));
    } catch (e) {
      setError(errorMessage(lang, (e as { code?: string }).code ?? 'network'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <Txt variant="bodyStrong">{again ? L('تغيّرت شروط الاستخدام', 'The terms of use have changed') : L('قبل طلبك الأول', 'Before your first order')}</Txt>
      <Txt tone="muted">
        {L(
          'اقرأ شروط الاستخدام وسياسة الخصوصية. فيها: أن وصّلي ناقل فقط وأنت المسؤول عن البضاعة، وحد التعويض ومهلة الشكوى 48 ساعة، وأن الرسوم المستحقة عليك تُدفع خلال 7 أيام.',
          'Read the terms of use and the privacy policy. They say, among other things: Wasly is only the carrier and you are responsible for the goods, the most we pay for a parcel and the 48-hour window for claims, and that fees you owe are due within 7 days.',
        )}
      </Txt>
      <Row>
        <Button variant="ghost" title={L('شروط الاستخدام', 'Terms of use')} onPress={() => open('terms')} />
        <Button variant="ghost" title={L('سياسة الخصوصية', 'Privacy policy')} onPress={() => open('privacy')} />
      </Row>
      <Toggle label={L('قرأت الشروط وسياسة الخصوصية وأوافق عليهما', 'I have read the terms and the privacy policy and I accept them')} value={agreed} onChange={setAgreed} />
      <Button title={L('أوافق', 'I accept')} busy={busy} disabled={!agreed} onPress={accept} />
      {error ? <Txt tone="danger">{error}</Txt> : null}
    </Card>
  );
}
