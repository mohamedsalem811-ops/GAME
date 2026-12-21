import { formatLibyanPhone, MessageKey, PublicUser } from '@wasly/shared';
import { AddStaffForm } from '@/components/add-staff-form';
import { StaffStatusButton } from '@/components/staff-status';
import { TempPasswordButton } from '@/components/temp-password';
import { getT } from '@/lib/i18n';
import { redirect } from 'next/navigation';
import { backendFetch, currentUser } from '@/lib/session';
import { MANAGE_ROLES } from '@/lib/people';
import { makeL } from '@/lib/text';
import '../studio.css';

export default async function StaffPage() {
  const { lang, t } = await getT();
  const L = makeL(lang);
  const me = (await currentUser())!;
  if (!MANAGE_ROLES.includes(me.role)) redirect('/');
  const res = await backendFetch('/admin/staff');
  const staff: PublicUser[] = res.ok ? await res.json() : [];
  const isSuper = me.role === 'super_admin';

  return (
    <div className="studio">
      <header className="studio-head">
        <div>
          <h1>{t('staff.title')}</h1>
          <p className="muted">
            {isSuper
              ? L('أضف موظفًا أو غيّر دوره برقم هاتفه، ثم أعطه كلمة مرور مؤقتة يغيّرها عند أول دخول. الإيقاف يخرجه من كل الأجهزة فورًا.', 'Add someone or change their role by phone number, then give them a temporary password they change at first sign-in. Stopping an account signs it out everywhere at once.')
              : t('staff.onlySuperAdmin')}
          </p>
        </div>
      </header>
      <section className="card" style={{ padding: 0, overflow: 'auto' }}>
        {res.ok ? (
          <table>
            <thead>
              <tr>
                <th>{t('staff.name')}</th>
                <th>{t('staff.phone')}</th>
                <th>{t('staff.role')}</th>
                <th>{L('الحالة', 'Status')}</th>
                <th>{L('الدخول', 'Sign-in')}</th>
                {isSuper && <th />}
              </tr>
            </thead>
            <tbody>
              {staff.map((u) => (
                <tr key={u.id} className={u.status === 'suspended' ? 'faded' : ''}>
                  <td>{u.name ?? '—'}{u.id === me.id && <span className="hint"> · {L('أنت', 'you')}</span>}</td>
                  <td><bdi dir="ltr">{formatLibyanPhone(u.phone)}</bdi></td>
                  <td>{t(`role.${u.role}` as MessageKey)}</td>
                  <td>{u.status === 'suspended' ? <span className="status problem">{L('موقوف', 'Stopped')}</span> : <span className="status done">{L('يعمل', 'Active')}</span>}</td>
                  <td>{!u.hasPassword ? <span className="status problem">{L('بلا كلمة مرور', 'No password yet')}</span> : u.mustChangePassword ? <span className="status">{L('مؤقتة، لم يغيّرها', 'Temporary, not changed yet')}</span> : <span className="status done">{L('كلمة مرور', 'Password')}</span>}</td>
                  {isSuper && (
                    <td className="actions">
                      {u.id !== me.id && u.role !== 'super_admin' && u.status !== 'suspended' && <TempPasswordButton lang={lang} id={u.id} />}{' '}
                      {u.id !== me.id && <StaffStatusButton lang={lang} id={u.id} suspended={u.status === 'suspended'} />}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted" style={{ padding: 20 }}>{t('error.not_allowed_in_app')}</p>
        )}
      </section>
      {isSuper && <AddStaffForm lang={lang} />}
    </div>
  );
}
