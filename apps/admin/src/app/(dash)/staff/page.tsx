import { formatLibyanPhone, MessageKey, PublicUser } from '@wasly/shared';
import { AddStaffForm } from '@/components/add-staff-form';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';

export default async function StaffPage() {
  const { lang, t } = await getT();
  const me = (await currentUser())!;
  const res = await backendFetch('/admin/staff');
  const staff: PublicUser[] = res.ok ? await res.json() : [];

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <section className="card">
        <h1>{t('staff.title')}</h1>
        {res.ok ? (
          <table>
            <thead><tr><th>{t('staff.name')}</th><th>{t('staff.phone')}</th><th>{t('staff.role')}</th></tr></thead>
            <tbody>
              {staff.map((u) => (
                <tr key={u.id}>
                  <td>{u.name ?? '—'}</td>
                  <td className="ltr">{formatLibyanPhone(u.phone)}</td>
                  <td>{t(`role.${u.role}` as MessageKey)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">{t('error.not_allowed_in_app')}</p>
        )}
      </section>
      {me.role === 'super_admin' ? <AddStaffForm lang={lang} /> : <p className="muted">{t('staff.onlySuperAdmin')}</p>}
    </div>
  );
}
