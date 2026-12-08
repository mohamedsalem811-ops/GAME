import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DriverPerformance, DriverView } from '@wasly/shared';
import { DriverRegistration } from '@/components/drivers/driver-registration';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { makeL } from '@/lib/text';
import { DriverPerformanceView } from '@/components/people/driver-performance';
import { MONEY_ROLES } from '@/lib/money';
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
      <DriverRegistration lang={lang} initial={driver} canEdit={me.role === 'super_admin' || me.role === 'admin'} />
      {perf && <DriverPerformanceView lang={lang} driverId={id} p={perf} canSeeMoney={MONEY_ROLES.includes(me.role)} />}
    </div>
  );
}
