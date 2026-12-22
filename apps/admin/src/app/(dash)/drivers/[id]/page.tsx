import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DriverPerformance, DriverView } from '@wasly/shared';
import { DriverRegistration } from '@/components/drivers/driver-registration';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { makeL } from '@/lib/text';
import { DriverPerformanceView } from '@/components/people/driver-performance';
import { MONEY_ROLES } from '@/lib/money';
import { DeletionNotice } from '@/components/people/deletion-notice';
import { EnterInvite } from '@/components/people/enter-invite';
import { PauseNotice } from '@/components/drivers/pause-notice';
import '../../studio.css';

export default async function DriverPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { lang } = await getT();
  const L = makeL(lang);
  const me = (await currentUser())!;
  const res = await backendFetch(`/admin/drivers/${id}`);
  if (res.status === 404 || res.status === 400) notFound();
  if (!res.ok) {
    return <p className="error">{res.status === 403 ? L('المدير وحده يفتح ملف السائق.', 'Only an admin opens a driver file.') : L('تعذّر تحميل السائق.', 'Could not load the driver.')}</p>;
  }
  const driver = (await res.json()) as DriverView;
  const perf: DriverPerformance | null = driver.registeredAt ? await backendFetch(`/admin/drivers/${id}/performance`).then((r) => (r.ok ? r.json() : null), () => null) : null;
  return (
    <div className="studio">
      <p><Link href={`/drivers?status=${driver.status}`}>{L('→ السائقون', '← Drivers')}</Link></p>
      {(driver.deletionRequestedAt || driver.deletedAt) && <DeletionNotice lang={lang} userId={driver.id} requestedAt={driver.deletionRequestedAt} deletedAt={driver.deletedAt} canDelete={false} />}
      {me.role !== 'super_admin' && me.role !== 'admin' && (
        <p className="muted">{L('للاطلاع فقط. الرقم الوطني والرخصة وصور الأوراق يراها المدير وحده.', 'Read only. The ID and licence numbers and document photos are for admins only.')}</p>
      )}
      {driver.pausedUntil && <PauseNotice lang={lang} driverId={driver.id} until={driver.pausedUntil} canLift={['super_admin', 'admin', 'dispatcher'].includes(me.role)} />}
      <DriverRegistration lang={lang} initial={driver} canEdit={(me.role === 'super_admin' || me.role === 'admin') && !driver.deletedAt} />
      {(me.role === 'super_admin' || me.role === 'admin') && !driver.deletedAt && (
        <section className="card">
          <EnterInvite lang={lang} userId={driver.id} />
        </section>
      )}
      {perf && <DriverPerformanceView lang={lang} driverId={id} p={perf} canSeeMoney={MONEY_ROLES.includes(me.role)} />}
      {(me.role === 'super_admin' || me.role === 'admin') && !driver.deletedAt && driver.registeredAt && (
        <section className="card">
          <h2>{L('حذف الحساب', 'Delete account')}</h2>
          <p className="muted">{L('عند طلب السائق، أو عند انتهاء عمله. يُرفض ما دام معه طلب أو رصيد لم يُصفَّ.', 'When the driver asks, or when they stop working with us. Refused while they hold an order or an unsettled balance.')}</p>
          <DeletionNotice lang={lang} userId={driver.id} requestedAt={null} deletedAt={null} canDelete />
        </section>
      )}
    </div>
  );
}
