import { ContractForm } from '@/components/contract-form';
import { DispatchForm } from '@/components/dispatch-form';
import { FinanceForm } from '@/components/finance-form';
import { LegalForm } from '@/components/legal-form';
import { OfficeForm } from '@/components/office-form';
import { PrivacyForm } from '@/components/privacy-form';
import { SettingsForm } from '@/components/settings-form';
import { WebsiteForm } from '@/components/website-form';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { formatLyd, type FinanceSettings, type PricingSettings } from '@wasly/shared';
import '../studio.css';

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
      <SettingsForm lang={lang} canEdit={canEdit} />
      <FinanceForm lang={lang} canEdit={canEdit} />
      <DispatchForm lang={lang} canEdit={canEdit} />
      <OfficeForm lang={lang} canEdit={canEdit} />
      <WebsiteForm lang={lang} canEdit={canEdit} />
      <ContractForm lang={lang} canEdit={canEdit} />
      <LegalForm lang={lang} canEdit={canEdit} />
      <PrivacyForm lang={lang} canEdit={canEdit} />
    </div>
  );
}
