import { formatLibyanPhone, ltrIsolate, MessageKey } from "@wasly/shared";
import { getT } from '@/lib/i18n';
import { currentUser } from '@/lib/session';

export default async function OverviewPage() {
  const { t } = await getT();
  const user = (await currentUser())!;
  return (
    <section className="card">
      <h1>{t('dash.overview.title')}</h1>
      <p>{t("home.loggedInAs", { phone: ltrIsolate(formatLibyanPhone(user.phone)) })}</p>
      <p>{t('home.role', { role: t(`role.${user.role}` as MessageKey) })}</p>
      <p className="muted">{t('dash.overview.body')}</p>
    </section>
  );
}
