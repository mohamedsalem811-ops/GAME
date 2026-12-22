import { ContractForm } from '@/components/contract-form';
import { DispatchForm } from '@/components/dispatch-form';
import { WhatsappForm } from '@/components/whatsapp-form';
import { FeaturesForm } from '@/components/features-form';
import { FinanceForm } from '@/components/finance-form';
import { IncentivesForm } from '@/components/incentives-form';
import { InvitesForm } from '@/components/invites-form';
import { LegalForm } from '@/components/legal-form';
import { OfficeForm } from '@/components/office-form';
import { PrivacyForm } from '@/components/privacy-form';
import { SettingsForm } from '@/components/settings-form';
import { WebsiteForm } from '@/components/website-form';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { formatLyd, type FinanceSettings, type PricingSettings } from '@wasly/shared';
import '../studio.css';

/** The page is long: a row of links to each section. */
const SECTIONS = [
  { id: 'features', ar: 'الميزات الجديدة', en: 'New features' },
  { id: 'whatsapp', ar: 'واتساب', en: 'WhatsApp' },
  { id: 'fees', ar: 'الرسوم والحدود', en: 'Fees and limits' },
  { id: 'money', ar: 'المال والسحب', en: 'Money and withdrawals' },
  { id: 'bonuses', ar: 'مكافآت السائقين', en: 'Driver bonuses' },
  { id: 'invites', ar: 'مكافأة الدعوات', en: 'Invite rewards' },
  { id: 'dispatch', ar: 'إرسال الطلبات للسائقين', en: 'Sending orders to drivers' },
  { id: 'office', ar: 'مكتب التسجيل', en: 'Registration office' },
  { id: 'website', ar: 'الموقع', en: 'Website' },
  { id: 'contract', ar: 'عقد السائق', en: 'Driver contract' },
  { id: 'terms', ar: 'الشروط', en: 'Terms' },
  { id: 'privacy', ar: 'الخصوصية', en: 'Privacy' },
];

export default async function SettingsPage() {
  const { lang } = await getT();
  const me = (await currentUser())!;
  const canEdit = me.role === 'super_admin';
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const read = async <T,>(path: string) => backendFetch(path).then((r) => (r.ok ? (r.json() as Promise<T>) : null)).catch(() => null);
  const [pricing, finance] = await Promise.all([read<PricingSettings>('/admin/settings/pricing'), read<FinanceSettings>('/admin/settings/finance')]);
  // One cash order bigger than what a driver may hold puts any driver who takes it over the limit at once.
  const cashClash = pricing && finance && pricing.maxCodPerOrder > finance.driverCashLimit;
  return (
    <div className="studio">
      {cashClash && (
        <p className="setup-banner" role="status">
          {L(
            `أقصى مبلغ نقدي للطلب (${formatLyd(pricing.maxCodPerOrder)} د.ل) أكبر من أقصى نقد مع السائق (${formatLyd(finance.driverCashLimit)} د.ل): أي سائق يأخذ طلبًا كهذا يتوقف عن تلقي العروض حتى يسلّم النقد. اجعل الأول أقل من الثاني أو مساويًا له.`,
            `Most cash per order (${formatLyd(pricing.maxCodPerOrder)} LYD) is more than the most cash a driver holds (${formatLyd(finance.driverCashLimit)} LYD): any driver who takes such an order stops getting offers until they hand the cash in. Make the first no more than the second.`,
          )}
        </p>
      )}
      <nav className="jump-links" aria-label={L('أقسام الصفحة', 'On this page')}>
        {SECTIONS.map((x) => (
          <a key={x.id} href={`#${x.id}`}>{L(x.ar, x.en)}</a>
        ))}
      </nav>
      {(me.role === 'super_admin' || me.role === 'admin') && <div id="features" className="jump-target"><FeaturesForm lang={lang} canEdit={canEdit} /></div>}
      {(me.role === 'super_admin' || me.role === 'admin') && <div id="whatsapp" className="jump-target"><WhatsappForm lang={lang} canEdit={canEdit} /></div>}
      <div id="fees" className="jump-target"><SettingsForm lang={lang} canEdit={canEdit} /></div>
      <div id="money" className="jump-target"><FinanceForm lang={lang} canEdit={canEdit} /></div>
      <div id="bonuses" className="jump-target"><IncentivesForm lang={lang} canEdit={canEdit} /></div>
      {(me.role === 'super_admin' || me.role === 'admin') && <div id="invites" className="jump-target"><InvitesForm lang={lang} canEdit={canEdit} /></div>}
      <div id="dispatch" className="jump-target"><DispatchForm lang={lang} canEdit={canEdit} /></div>
      <div id="office" className="jump-target"><OfficeForm lang={lang} canEdit={canEdit} /></div>
      <div id="website" className="jump-target"><WebsiteForm lang={lang} canEdit={canEdit} /></div>
      <div id="contract" className="jump-target"><ContractForm lang={lang} canEdit={canEdit} /></div>
      <div id="terms" className="jump-target"><LegalForm lang={lang} canEdit={canEdit} /></div>
      <div id="privacy" className="jump-target"><PrivacyForm lang={lang} canEdit={canEdit} /></div>
    </div>
  );
}
