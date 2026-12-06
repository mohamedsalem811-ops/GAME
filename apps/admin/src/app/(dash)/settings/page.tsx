import { SettingsForm } from '@/components/settings-form';
import { getT } from '@/lib/i18n';
import { currentUser } from '@/lib/session';
import '../studio.css';

export default async function SettingsPage() {
  const { lang } = await getT();
  const me = (await currentUser())!;
  return <SettingsForm lang={lang} canEdit={me.role === 'super_admin'} />;
}
