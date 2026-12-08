import { useState } from 'react';
import { Linking } from 'react-native';
import { errorMessage } from '@wasly/shared';
import { Button, Card, Row, Section, StatusBadge, Txt } from './ds';
import { useAuth } from './auth';
import { useL } from './i18n';
import { TRACK_URL } from './seller/data';

/**
 * Privacy links and the "delete my account" request, shared by both apps.
 * The request opens a support ticket; the office settles any money and open
 * orders, then erases the account from the dashboard.
 */
export function AccountPrivacy() {
  const { L, lang } = useL();
  const { request } = useAuth();
  const [step, setStep] = useState<'idle' | 'confirm' | 'sent'>('idle');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = (page: string) => Linking.openURL(`${TRACK_URL}/${page}?lang=${lang}`).catch(() => undefined);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      await request('/me/delete-request', { method: 'POST', body: '{}' });
      setStep('sent');
    } catch (e) {
      setError((e as { code?: string }).code ?? 'network');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title={L('الخصوصية والحساب', 'Privacy and account')}>
      <Row style={{ flexWrap: 'wrap' }}>
        <Button variant="ghost" title={L('سياسة الخصوصية', 'Privacy policy')} onPress={() => open('privacy')} />
        <Button variant="ghost" title={L('الشروط', 'Terms')} onPress={() => open('terms')} />
      </Row>
      {step === 'sent' ? (
        <Card>
          <StatusBadge tone="done" label={L('وصلنا طلبك', 'Request received')} />
          <Txt>
            {L(
              'سنتواصل معك عبر «المساعدة» لتسوية أي مبالغ أو طلبات مفتوحة، ثم نحذف حسابك.',
              'We’ll contact you in Help to settle any money or open orders, then delete your account.',
            )}
          </Txt>
        </Card>
      ) : step === 'confirm' ? (
        <Card>
          <Txt variant="bodyStrong">{L('متأكد أنك تريد حذف حسابك؟', 'Are you sure you want to delete your account?')}</Txt>
          <Txt variant="small" tone="muted">
            {L(
              'نحذف اسمك ورقمك وبياناتك. نحتفظ فقط بسجلات المال والطلبات التي يفرضها القانون، دون ربطها بك.',
              'We erase your name, number and details. We keep only the money and order records the law requires, no longer linked to you.',
            )}
          </Txt>
          {error ? <Txt tone="danger">{errorMessage(lang, error)}</Txt> : null}
          <Button variant="danger" title={L('نعم، احذف حسابي', 'Yes, delete my account')} onPress={send} busy={busy} />
          <Button variant="ghost" title={L('تراجع', 'Go back')} onPress={() => (setStep('idle'), setError(null))} />
        </Card>
      ) : (
        <Button variant="ghost" title={L('احذف حسابي', 'Delete my account')} onPress={() => setStep('confirm')} />
      )}
    </Section>
  );
}
