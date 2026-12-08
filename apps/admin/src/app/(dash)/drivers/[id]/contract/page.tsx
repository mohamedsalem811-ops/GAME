import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DriverView, SignedContractView } from '@wasly/shared';
import { PrintButton } from '@/components/print-button';
import { getT } from '@/lib/i18n';
import { backendFetch } from '@/lib/session';
import { makeL } from '@/lib/text';
import '../../../studio.css';

/** The contract exactly as the driver signed it, ready to print for the paper file. */
export default async function SignedContractPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { lang } = await getT();
  const L = makeL(lang);
  const [dr, cr] = await Promise.all([backendFetch(`/admin/drivers/${id}`), backendFetch(`/admin/drivers/${id}/contract`)]);
  if (dr.status === 404 || dr.status === 400) notFound();
  if (!dr.ok) return <p className="error">{L('تعذّر تحميل السائق.', 'Could not load the driver.')}</p>;
  const driver = (await dr.json()) as DriverView;
  const back = <p className="no-print"><Link href={`/drivers/${id}`}>{L('→ ملف السائق', '← Driver file')}</Link></p>;
  if (cr.status === 404) {
    return <div className="studio">{back}<p className="muted">{L('لم يوقّع السائق العقد بعد.', 'The driver has not signed the contract yet.')}</p></div>;
  }
  if (!cr.ok) return <div className="studio">{back}<p className="error">{L('تعذّر تحميل العقد.', 'Could not load the contract.')}</p></div>;
  const c = (await cr.json()) as SignedContractView;
  const signedAt = new Date(c.signedAt).toLocaleString('ar-LY', { timeZone: 'Africa/Tripoli', dateStyle: 'long', timeStyle: 'short' });
  return (
    <div className="studio">
      {back}
      <article className="card contract-print" dir="rtl" lang="ar">
        <div className="contract-text printed">{c.textAr}</div>
        <dl className="contract-parties">
          <dt>السائق</dt>
          <dd>{driver.name ?? '—'} · <span dir="ltr">{driver.phone}</span>{driver.nationalId ? ` · الرقم الوطني ${driver.nationalId}` : ''}</dd>
          <dt>التوقيع</dt>
          <dd><img src={c.signatureUrl} alt="توقيع السائق" className="signature-img" /></dd>
          <dt>تاريخ التوقيع</dt>
          <dd>{signedAt}</dd>
          <dt>نسخة العقد</dt>
          <dd>{c.version}</dd>
          <dt>وقّع بحضور</dt>
          <dd><bdi>{c.witnessedBy ?? '—'}</bdi></dd>
        </dl>
      </article>
      <div className="actions no-print"><PrintButton label={L('اطبع', 'Print')} /></div>
    </div>
  );
}
