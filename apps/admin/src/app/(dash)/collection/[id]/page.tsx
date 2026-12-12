import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { CollectionStatement, formatLibyanPhone, formatLyd, KIND_LABEL, LedgerKind } from '@wasly/shared';
import { CollectionActions } from '@/components/collection-actions';
import { PrintButton } from '@/components/print-button';
import { COLLECTION_STATUS_LABEL } from '@/lib/collection';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { makeL, VEHICLE_LABEL } from '@/lib/text';
import { COMPANY_AR } from '@/lib/company';
import '../../studio.css';

const NOTICE_AR: Record<number, string> = { 1: 'التنبيه الأول', 2: 'التنبيه الثاني', 3: 'التنبيه الأخير' };

/**
 * One unpaid-cash case as a statement for the lawyer: who the driver is, the contract they signed,
 * every amount they took and paid in since they last owed nothing, the orders with their photos,
 * and the three notices with the times they were sent. Printed in Arabic.
 */
export default async function CollectionCasePage({ params }: { params: Promise<{ id: string }> }) {
  const me = (await currentUser())!;
  if (!['super_admin', 'admin', 'finance'].includes(me.role)) redirect('/');
  const { id } = await params;
  const { lang } = await getT();
  const L = makeL(lang);
  const res = await backendFetch(`/admin/collection/${id}`);
  if (res.status === 404 || res.status === 400) notFound();
  if (!res.ok) return <p className="error">{L('تعذّر تحميل القضية.', 'Could not load the case.')}</p>;
  const s = (await res.json()) as CollectionStatement;
  const c = s.case;
  const at = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ar-LY-u-nu-latn', { timeZone: 'Africa/Tripoli', dateStyle: 'medium', timeStyle: 'short' }) : '—');
  const lyd = (n: number) => `${formatLyd(n)} د.ل`;
  const [ar, en, tone] = COLLECTION_STATUS_LABEL[c.status];
  const vehicle = s.driver.vehicle?.split(' · ') ?? [];
  const vehicleAr = vehicle.length ? [VEHICLE_LABEL[vehicle[0]]?.[0] ?? vehicle[0], ...vehicle.slice(1)].join(' · ') : '—';

  return (
    <div className="studio">
      <p className="no-print">
        <Link href="/collection">{L('→ كل القضايا', '← All cases')}</Link>
        {' · '}
        <span className={`status ${tone}`}>{L(ar, en)}</span>
      </p>

      <CollectionActions lang={lang} id={c.id} status={c.status} superAdmin={me.role === 'super_admin'} />

      <article className="card statement-print" dir="rtl" lang="ar">
        <header className="statement-head">
          <div>
            <h1>كشف أمانة تحصيل غير مسددة</h1>
            <p className="muted">
              {COMPANY_AR} · وصّلي · القضية رقم <bdi>#{c.number}</bdi> · حالتها: {ar}
            </p>
          </div>
          <p className="muted small">أُعدّ في {at(s.generatedAt)}</p>
        </header>

        <section>
          <h2>1. السائق</h2>
          <dl className="statement-dl">
            <dt>الاسم</dt>
            <dd>{s.driver.name ?? '—'}</dd>
            <dt>الهاتف</dt>
            <dd><bdi dir="ltr">{formatLibyanPhone(s.driver.phone)}</bdi></dd>
            <dt>الرقم الوطني</dt>
            <dd><bdi dir="ltr">{s.driver.nationalId ?? '—'}</bdi></dd>
            <dt>رقم رخصة القيادة</dt>
            <dd><bdi dir="ltr">{s.driver.licenceNumber ?? '—'}</bdi></dd>
            <dt>المركبة واللوحة</dt>
            <dd>{vehicleAr} · <bdi dir="ltr">{s.driver.plate ?? '—'}</bdi></dd>
            <dt>تاريخ التسجيل</dt>
            <dd>{at(s.driver.registeredAt)}</dd>
          </dl>
        </section>

        <section>
          <h2>2. العقد الموقّع</h2>
          {s.contract ? (
            <dl className="statement-dl">
              <dt>نسخة العقد</dt>
              <dd>{s.contract.version}</dd>
              <dt>تاريخ التوقيع</dt>
              <dd>{at(s.contract.signedAt)}</dd>
              <dt>وقّع بحضور</dt>
              <dd><bdi>{s.contract.witnessedBy ?? '—'}</bdi></dd>
              <dt>التوقيع</dt>
              <dd><img src={s.contract.signatureUrl} alt="توقيع السائق" className="signature-img" /></dd>
            </dl>
          ) : (
            <p className="error">لا يوجد عقد موقّع.</p>
          )}
          <p className="small muted">
            المبالغ التي يحصّلها السائق أمانة في يده لصالح الشركة وأصحاب البضائع، ويلتزم بتسليمها في موعدها (البند 5.1)، ويُرسل له ثلاثة تنبيهات قبل اتخاذ الإجراءات القانونية (البند 6). نص العقد كاملًا مرفق
            <span className="no-print"> (<Link href={`/drivers/${s.case.driverId}/contract`}>اعرضه واطبعه</Link>)</span>.
          </p>
        </section>

        <section>
          <h2>3. ملخص المبلغ</h2>
          <dl className="statement-dl">
            <dt>بداية المبلغ غير المسدد</dt>
            <dd>{at(c.owedSince)}</dd>
            <dt>فاتت مهلة التسليم في</dt>
            <dd>{at(c.openedAt)}</dd>
            <dt>ما حصّله لصالح الشركة</dt>
            <dd>{lyd(s.totals.taken)}</dd>
            <dt>ما سلّمه أو خُصم له</dt>
            <dd>{lyd(s.totals.paid)}</dd>
            <dt>المتبقي عليه الآن</dt>
            <dd><b>{lyd(s.totals.owed)}</b></dd>
          </dl>
          <p className="small muted">لا تُحتسب أي فوائد.</p>
        </section>

        <section>
          <h2>4. التنبيهات المرسلة</h2>
          {s.notices.length === 0 ? (
            <p className="muted">لم يُرسل أي تنبيه بعد.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>التنبيه</th>
                  <th>أُرسل في</th>
                  <th className="num">المبلغ وقتها</th>
                  <th>الرسالة النصية</th>
                </tr>
              </thead>
              <tbody>
                {s.notices.map((n) => (
                  <tr key={n.number}>
                    <td>{NOTICE_AR[n.number]}</td>
                    <td>{at(n.sentAt)}{n.deadline && <div className="small muted">المهلة حتى {at(n.deadline)}</div>}</td>
                    <td className="num">{lyd(n.amount)}</td>
                    <td className="small">{n.text}<div className="muted">{n.smsSent ? 'أُرسلت رسالة نصية، وظهر في التطبيق.' : 'ظهر في التطبيق؛ لم تُرسل الرسالة النصية.'}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {c.planNote && <p>خطة سداد سُجّلت في {at(c.planAt)}: {c.planNote}</p>}
          {c.readyAt && <p>انتهت مهلة التنبيه الأخير وأُوقف الحساب في {at(c.readyAt)}.</p>}
          {c.lawyerAt && <p>سُلّمت للمحامي في {at(c.lawyerAt)}: {c.lawyerNote}</p>}
          {c.settledAt && <p>سُويت في {at(c.settledAt)}: {c.settledNote === 'paid' ? 'سُدد المبلغ كاملًا.' : c.settledNote}</p>}
        </section>

        <section>
          <h2>5. حركة الحساب</h2>
          <table>
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>البيان</th>
                <th>الطلب</th>
                <th>الإيصال</th>
                <th className="num">عليه</th>
                <th className="num">له</th>
              </tr>
            </thead>
            <tbody>
              {s.lines.map((l, i) => (
                <tr key={i}>
                  <td className="small">{at(l.at)}</td>
                  <td>{KIND_LABEL[l.kind as LedgerKind]?.[0] ?? l.kind}{l.note && <div className="small muted">{l.note}</div>}</td>
                  <td><bdi>{l.orderCode ?? '—'}</bdi></td>
                  <td><bdi dir="ltr">{l.ref ?? '—'}</bdi></td>
                  <td className="num">{l.amount > 0 ? lyd(l.amount) : ''}</td>
                  <td className="num">{l.amount < 0 ? lyd(-l.amount) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section>
          <h2>6. الطلبات وصورها</h2>
          {s.orders.length === 0 ? (
            <p className="muted">لا توجد طلبات مرتبطة.</p>
          ) : (
            s.orders.map((o) => (
              <div key={o.id} className="statement-order">
                <p>
                  <b><bdi>{o.code}</bdi></b> · سُلّم في {at(o.deliveredAt)} · إلى {o.recipientName}
                  {o.area ? ` (${o.area})` : ''} · حصّل {lyd(o.collected)}
                  <span className="no-print"> · <Link href={`/orders/${o.id}`}>الطلب</Link></span>
                </p>
                {o.photos.length > 0 && (
                  <div className="statement-photos">
                    {o.photos.map((p, i) => (
                      <figure key={i}>
                        <img src={p.url} alt={p.kind === 'pickup' ? 'صورة الاستلام' : 'صورة التسليم'} />
                        <figcaption className="small muted">{p.kind === 'pickup' ? 'الاستلام' : 'التسليم'}</figcaption>
                      </figure>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </section>

        <footer className="small muted statement-foot">
          البيانات مستخرجة من سجلات تطبيق وصّلي: أوقات كل خطوة، والصور الملتقطة بالكاميرا، والمبالغ والإيصالات. توقيع المسؤول: ____________________
        </footer>
      </article>

      <div className="actions no-print"><PrintButton label={L('اطبع الكشف', 'Print the statement')} /></div>
    </div>
  );
}
