import { ContractForm } from '@/components/contract-form';
import { DispatchForm } from '@/components/dispatch-form';
import { FinanceForm } from '@/components/finance-form';
import { OfficeForm } from '@/components/office-form';
import { SettingsForm } from '@/components/settings-form';
import { getT } from '@/lib/i18n';
import { currentUser } from '@/lib/session';
import '../studio.css';

export default async function SettingsPage() {
  const { lang } = await getT();
  const me = (await currentUser())!;
  const canEdit = me.role === 'super_admin';
  return (
    <div className="studio">
      <SettingsForm lang={lang} canEdit={canEdit} />
      <FinanceForm lang={lang} canEdit={canEdit} />
      <DispatchForm lang={lang} canEdit={canEdit} />
      <OfficeForm lang={lang} canEdit={canEdit} />
      <ContractForm lang={lang} canEdit={canEdit} />
    </div>
  );
}
