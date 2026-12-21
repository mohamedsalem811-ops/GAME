import type { Metadata } from 'next';
import { KIND_LABEL, formatLyd, type SellerDocView, type WithdrawalStatus } from '@wasly/shared';
import { ShopHeader } from '@/components/brand';
import { apiFetch } from '@/lib/api';
import { PrintButton } from './print-button';
import './doc.css';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'وصّلي — كشف حساب وإيصال', robots: { index: false } };

const DOC_TOKEN = /^[A-Za-z0-9_-]{20,40}$/;

const STATUS: Partial<Record<WithdrawalStatus, [string, string]>> = {
  requested: ['قيد المراجعة', 'Being checked'],
  ready: ['جاهز في المكتب', 'Ready at the office'],
  approved: ['موافق عليه', 'Approved'],
  in_batch: ['في دفعة اليوم', 'In today’s batch'],
  sent: ['أُرسل للمصرف', 'Sent to the bank'],
  paid: ['تم الدفع', 'Paid'],
  cancelled: ['أُلغي', 'Cancelled'],
  rejected: ['أُوقف', 'Stopped'],
  returned: ['رجع من المصرف', 'Came back from the bank'],
};

/** Tripoli date and time, Latin digits. */
const when = (at: string, withTime = true) =>
  new Date(at).toLocaleString('en-GB', { timeZone: 'Africa/Tripoli', day: '2-digit', month: '2-digit', year: 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) });

/** A shop's statement or a withdrawal receipt, opened from the app through a short-lived link. Print → Save as PDF. */
export default async function DocPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ lang?: string }> }) {
  const { id } = await params;
  const en = (await searchParams).lang === 'en';
  const L = (ar: string, e: string) => (en ? e : ar);
  const res = DOC_TOKEN.test(id) ? await apiFetch(`public/money/doc/${id}`).catch(() => null) : null;
  const v: SellerDocView | null = res?.ok ? await res.json() : null;

  return (
    <main dir={en ? 'ltr' : 'rtl'} lang={en ? 'en' : 'ar'} className="doc">
      <ShopHeader shop="وصّلي" initial="و" />
      {!v ? (
        <section className="card">
          <h1>{L('انتهت صلاحية الرابط', 'This link has ended')}</h1>
          <p className="muted">{L('افتحه من جديد من شاشة «رصيدي» في التطبيق.', 'Open it again from “My balance” in the app.')}</p>
        </section>
      ) : v.kind === 'receipt' ? (
        <section className="card">
          <h1>{L('إيصال سحب', 'Withdrawal receipt')}</h1>
          <dl className="doc-facts">
            <dt>{L('المتجر', 'Shop')}</dt>
            <dd>{v.shop}</dd>
            <dt>{L('المرجع', 'Reference')}</dt>
            <dd dir="ltr">{v.reference}</dd>
            <dt>{L('الطريقة', 'Method')}</dt>
            <dd>{v.channel === 'bank' ? L('تحويل مصرفي', 'Bank transfer') : L('نقدًا من المكتب', 'Cash at the office')}</dd>
            {v.channel === 'bank' && (
              <>
                <dt>{L('إلى حساب', 'To account')}</dt>
                <dd>
                  {v.holderName ?? '—'} · <bdi dir="ltr">•••• {v.account ?? '—'}</bdi>
                </dd>
              </>
            )}
            <dt>{L('المبلغ', 'Amount')}</dt>
            <dd className="doc-big" dir="ltr">{formatLyd(v.amount)} LYD</dd>
            {v.fee > 0 && (
              <>
                <dt>{L('رسوم التحويل', 'Transfer fee')}</dt>
                <dd dir="ltr">{formatLyd(v.fee)} LYD</dd>
              </>
            )}
            <dt>{L('الحالة', 'Status')}</dt>
            <dd>{STATUS[v.status] ? L(...STATUS[v.status]!) : v.status}</dd>
            <dt>{L('طُلب', 'Asked')}</dt>
            <dd dir="ltr">{when(v.requestedAt)}</dd>
            {v.sentAt && (
              <>
                <dt>{L('أُرسل للمصرف', 'Sent to the bank')}</dt>
                <dd dir="ltr">{when(v.sentAt)}</dd>
              </>
            )}
            {v.paidAt && (
              <>
                <dt>{L('تم الدفع', 'Paid')}</dt>
                <dd dir="ltr">{when(v.paidAt)}</dd>
              </>
            )}
          </dl>
          <div className="doc-actions no-print">
            <PrintButton label={L('اطبع أو احفظ PDF', 'Print or save as PDF')} />
          </div>
          <p className="muted doc-foot">{L('مجموعة سالفورد ليبيا — وصّلي، طرابلس.', 'Salford Libya Group — Wasly, Tripoli.')}</p>
        </section>
      ) : (
        <section className="card">
          <h1>{L('كشف حساب', 'Statement')} — {v.shop}</h1>
          <p className="muted" dir="ltr">
            {v.from} → {v.to}
          </p>
          <div className="doc-actions no-print">
            <PrintButton label={L('اطبع أو احفظ PDF', 'Print or save as PDF')} />
            <a className="btn btn-secondary" href={`/r/${id}/xlsx`} download>
              {L('نزّل Excel', 'Download Excel')}
            </a>
          </div>
          <table className="doc-table">
            <thead>
              <tr>
                <th>{L('التاريخ', 'Date')}</th>
                <th>{L('الحركة', 'Entry')}</th>
                <th>{L('الطلب', 'Order')}</th>
                <th>{L('المبلغ', 'Amount')}</th>
              </tr>
            </thead>
            <tbody>
              {v.lines.length === 0 ? (
                <tr>
                  <td colSpan={4} className="muted">{L('لا حركات في هذه المدة.', 'Nothing in this period.')}</td>
                </tr>
              ) : (
                v.lines.map((l) => (
                  <tr key={l.id}>
                    <td dir="ltr">{when(l.at)}</td>
                    <td>
                      {L(...KIND_LABEL[l.kind])}
                      {l.channel ? <span className="muted"> · {l.channel === 'bank' ? L('تحويل', 'bank') : L('نقد', 'cash')}</span> : null}
                    </td>
                    <td dir="ltr">{l.orderCode ?? ''}</td>
                    <td dir="ltr" className={l.amount < 0 ? 'neg' : undefined}>{formatLyd(l.amount)}</td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3}>{L('مجموع الوارد', 'Total in')}</td>
                <td dir="ltr">{formatLyd(v.totalIn)}</td>
              </tr>
              <tr>
                <td colSpan={3}>{L('مجموع الصادر', 'Total out')}</td>
                <td dir="ltr" className="neg">{formatLyd(-v.totalOut)}</td>
              </tr>
            </tfoot>
          </table>
          <p className="muted doc-foot">{L('المبالغ بالدينار الليبي. مجموعة سالفورد ليبيا — وصّلي، طرابلس.', 'Amounts in Libyan dinars. Salford Libya Group — Wasly, Tripoli.')}</p>
        </section>
      )}
    </main>
  );
}
