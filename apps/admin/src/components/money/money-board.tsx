'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { formatLibyanPhone, formatLyd, Language, WEEKDAYS } from '@wasly/shared';
import { api, makeL } from '@/lib/text';
import { MoneyOverview, toDirhams, whenTripoli } from '@/lib/money';
import { InlineAction } from './inline-action';

/** The finance page: what Wasly holds and owes, transfers to check, sellers to pay, and whether the books balance. */
export function MoneyBoard({ lang }: { lang: Language }) {
  const L = makeL(lang);
  const [m, setM] = useState<MoneyOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await api<MoneyOverview>('/admin/money');
    if (r.ok) setM(r.data);
    else setError(r.error);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const done = async (text: string) => {
    setToast(text);
    setTimeout(() => setToast(null), 3000);
    await load();
  };
  const call = async (path: string, body: object, ok: string) => {
    const r = await api(path, { method: 'POST', body: JSON.stringify(body) });
    if (!r.ok) return r.error;
    await done(ok);
    return null;
  };

  if (error) return <p className="error">{error}</p>;
  if (!m) return <p className="muted">{L('جارٍ التحميل…', 'Loading…')}</p>;

  const a = m.accounts;
  const tiles: [string, string, number][] = [
    [L('في الخزينة', 'Cash desk'), L('نقد سلّمه السائقون للمكتب', 'Cash drivers handed in'), a.cashDesk],
    [L('في البنك', 'Bank'), L('تحويلات المستلمين وإيداعات المكتب', 'Recipient transfers and office deposits'), a.bank],
    [L('مع السائقين', 'With drivers'), L('نقد جمعوه ولم يسلّموه بعد', "Cash they collected and haven't handed in"), a.driversHold],
    [L('للتجار', 'Owed to sellers'), L('ينتظر يوم الدفع', 'Waiting for payout day'), a.owedToSellers],
    [L('تحويلات قبل التسليم', 'Transfers held'), L('وصلت، والطرد لم يُسلَّم بعد', 'Arrived; parcel not yet delivered'), a.transfersHeld],
    [L('إيراد وصّلي', 'Wasly revenue'), L('بعد حصص السائقين', "After drivers' shares"), a.revenue],
  ];
  const days = m.settings.payoutDays.map((d) => L(...WEEKDAYS[d])).join(L('، ', ', '));
  const toConfirm = m.transfers.filter((t) => t.action === 'confirm');
  const toRefund = m.transfers.filter((t) => t.action === 'refund');

  return (
    <>
      <header className="studio-head">
        <div>
          <h1>{L('المال', 'Money')}</h1>
          <p className="muted">
            {L('الدفع للتجار أيام', 'Sellers are paid on')} {days} · {L('الدفعة القادمة', 'next payout')} {whenTripoli(lang, m.nextPayout, false)}
          </p>
        </div>
        <div className="actions">
          <Link className="button" href="/money/desk">{L('خزينة النقد', 'Cash desk')}</Link>
          <span className={`status ${m.checks.ok ? 'done' : 'problem'}`} role="status">
            {m.checks.ok ? L('الحسابات متوازنة', 'Books balance') : L('الحسابات غير متوازنة', 'Books do not balance')}
          </span>
        </div>
      </header>

      {!m.checks.ok && (
        <p className="setup-banner" role="alert">
          {L('فرق في الحسابات:', 'Difference in the books:')} {formatLyd(m.checks.total)} ·{' '}
          {m.checks.unbalanced.length > 0 && L(`${m.checks.unbalanced.length} حركة غير متوازنة · `, `${m.checks.unbalanced.length} unbalanced entries · `)}
          {m.checks.driverMismatch.length > 0 && L(`${m.checks.driverMismatch.length} سائق رصيده لا يطابق · `, `${m.checks.driverMismatch.length} drivers whose total doesn't match · `)}
          {m.checks.unposted.length > 0 && L(`${m.checks.unposted.length} طلب مسلّم بلا قيد`, `${m.checks.unposted.length} delivered orders not posted`)}
        </p>
      )}

      <div className="money-tiles">
        {tiles.map(([title, hint, n]) => (
          <section className="card tile" key={title}>
            <h2>{title}</h2>
            <p className="big" dir="ltr">{formatLyd(n)} <small>LYD</small></p>
            <p className="hint">{hint}</p>
          </section>
        ))}
      </div>

      <section className="card">
        <h2>{L('تحويلات تنتظر التأكيد', 'Transfers to confirm')}</h2>
        <p className="hint">
          {L('تحقق من كشف البنك: المبلغ ورقم الطلب كمرجع. بعد التأكيد يُسمح للسائق بالتسليم.', 'Check the bank statement for the amount with the order code as reference. Once confirmed, the driver can hand over.')}
        </p>
        {toConfirm.length === 0 ? (
          <p className="muted">{L('لا شيء الآن.', 'Nothing right now.')}</p>
        ) : (
          <table>
            <thead><tr><th>{L('الطلب', 'Order')}</th><th>{L('التاجر', 'Shop')}</th><th>{L('المستلم', 'Recipient')}</th><th>{L('المبلغ', 'Amount')}</th><th /></tr></thead>
            <tbody>
              {toConfirm.map((t) => (
                <tr key={t.id}>
                  <td><Link href={`/orders/${t.id}`} dir="ltr">{t.code}</Link></td>
                  <td>{t.shop ?? '—'}</td>
                  <td>{t.recipientName} · <bdi dir="ltr">{formatLibyanPhone(t.recipientPhone)}</bdi></td>
                  <td dir="ltr" className="num">{formatLyd(t.amount)}</td>
                  <td>
                    <InlineAction
                      lang={lang}
                      label={L('وصل التحويل', 'Money arrived')}
                      confirmLabel={L('تأكيد', 'Confirm')}
                      fields={[{ name: 'ref', label: L('مرجع البنك', 'Bank reference'), required: true, ltr: true }]}
                      run={(v) => call(`/admin/orders/${t.id}/transfer/confirm`, { ref: v.ref }, L(`تأكد تحويل ${t.code}`, `Transfer for ${t.code} confirmed`))}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {toRefund.length > 0 && (
          <>
            <h3 className="sub">{L('تحويلات تُرجع للمستلم', 'Transfers to give back')}</h3>
            <p className="hint">{L('الطلب أُلغي أو رجع للتاجر بعد وصول المال.', 'The order was cancelled or returned after the money arrived.')}</p>
            <table>
              <tbody>
                {toRefund.map((t) => (
                  <tr key={t.id}>
                    <td><Link href={`/orders/${t.id}`} dir="ltr">{t.code}</Link></td>
                    <td>{t.recipientName} · <bdi dir="ltr">{formatLibyanPhone(t.recipientPhone)}</bdi></td>
                    <td dir="ltr" className="num">{formatLyd(t.amount)}</td>
                    <td>
                      <InlineAction
                        lang={lang}
                        tone="ghost"
                        label={L('أُرجع المبلغ', 'Money sent back')}
                        confirmLabel={L('تأكيد', 'Confirm')}
                        fields={[{ name: 'ref', label: L('مرجع البنك', 'Bank reference'), required: true, ltr: true }]}
                        run={(v) => call(`/admin/orders/${t.id}/transfer/refund`, { ref: v.ref }, L('سُجّل الإرجاع', 'Refund recorded'))}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>

      <section className="card">
        <h2>{L('نقد مع السائقين', 'Cash with drivers')}</h2>
        <p className="hint">
          {L('الحد', 'Limit')} {formatLyd(m.settings.driverCashLimit)} {L('د.ل', 'LYD')} · {L('المهلة', 'time to hand in')} {m.settings.settlementHours} {L('ساعة', 'hours')}.{' '}
          {L('السالب: وصّلي تدين للسائق بحصته.', "Negative: Wasly owes the driver their share.")}
        </p>
        {m.drivers.length === 0 ? (
          <p className="muted">{L('لا أحد.', 'No one.')}</p>
        ) : (
          <table>
            <thead><tr><th>{L('السائق', 'Driver')}</th><th>{L('المبلغ', 'Amount')}</th><th>{L('قبل', 'Due by')}</th><th /></tr></thead>
            <tbody>
              {m.drivers.map((d) => (
                <tr key={d.id}>
                  <td>{d.name ?? '—'} · <bdi dir="ltr">{formatLibyanPhone(d.phone)}</bdi></td>
                  <td dir="ltr" className="num">{formatLyd(d.owed)}</td>
                  <td>
                    {d.dueBy ? whenTripoli(lang, d.dueBy) : '—'}{' '}
                    {d.blocked && <span className="status problem">{d.blocked === 'limit' ? L('تجاوز الحد', 'Over the limit') : L('تأخر', 'Late')}</span>}
                  </td>
                  <td><Link href={`/money/desk?driver=${d.id}`}>{d.owed > 0 ? L('استلم النقد', 'Take cash') : L('ادفع له', 'Pay driver')}</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h2>{L('الدفع للتجار', 'Seller payouts')}</h2>
        <p className="hint">
          {L(
            'نقدًا من المكتب لما حُصّل نقدًا، وتحويلًا لما وصل بالتحويل. إذا كان على التاجر رسوم في جانب تُخصم من الآخر.',
            'Cash from the office for what was collected in cash; a transfer for what arrived by transfer. Fees owed on one side come off the other.',
          )}{' '}
          {L('أقل مبلغ', 'Smallest payout')} {formatLyd(m.settings.payoutMinimum)} {L('د.ل', 'LYD')}.
        </p>
        {m.sellers.length === 0 ? (
          <p className="muted">{L('لا أرصدة.', 'No balances.')}</p>
        ) : (
          <table>
            <thead><tr><th>{L('التاجر', 'Seller')}</th><th>{L('نقدًا', 'Cash')}</th><th>{L('تحويل', 'Bank')}</th><th /></tr></thead>
            <tbody>
              {m.sellers.map((s) => (
                <tr key={s.id} className={s.due ? '' : 'faded'}>
                  <td>
                    <Link href={`/money/sellers/${s.id}`}>{s.shop ?? s.name ?? '—'}</Link> · <bdi dir="ltr">{formatLibyanPhone(s.phone)}</bdi>
                    {!s.due && <span className="hint"> · {L('أقل من الحد', 'below minimum')}</span>}
                  </td>
                  <td dir="ltr" className="num">{formatLyd(s.cash)}</td>
                  <td dir="ltr" className="num">{formatLyd(s.bank)}</td>
                  <td className="actions">
                    {s.payable.cash > 0 && s.due && (
                      <InlineAction
                        lang={lang}
                        label={L(`ادفع ${formatLyd(s.payable.cash)} نقدًا`, `Pay ${formatLyd(s.payable.cash)} cash`)}
                        confirmLabel={L('دُفع', 'Paid')}
                        fields={[
                          { name: 'amount', label: L('المبلغ', 'Amount'), initial: formatLyd(s.payable.cash), ltr: true, required: true },
                          { name: 'ref', label: L('رقم الإيصال', 'Receipt no.'), ltr: true },
                        ]}
                        run={(v) => {
                          const amount = toDirhams(v.amount);
                          if (!amount || amount <= 0) return Promise.resolve('bad_amount');
                          return call('/admin/money/payouts', { sellerId: s.id, channel: 'cash', amount, ref: v.ref || undefined, requestId: v.requestId }, L('سُجّلت الدفعة', 'Payout recorded'));
                        }}
                      />
                    )}
                    {s.payable.bank > 0 && s.due && (
                      <InlineAction
                        lang={lang}
                        tone={s.hasAccount ? undefined : 'ghost'}
                        label={s.hasAccount ? L(`حوّل ${formatLyd(s.payable.bank)}`, `Transfer ${formatLyd(s.payable.bank)}`) : L('لا حساب بنكي', 'No bank account')}
                        disabled={!s.hasAccount}
                        confirmLabel={L('حُوّل', 'Sent')}
                        fields={[
                          { name: 'amount', label: L('المبلغ', 'Amount'), initial: formatLyd(s.payable.bank), ltr: true, required: true },
                          { name: 'ref', label: L('مرجع التحويل', 'Transfer reference'), ltr: true },
                        ]}
                        run={(v) => {
                          const amount = toDirhams(v.amount);
                          if (!amount || amount <= 0) return Promise.resolve('bad_amount');
                          return call('/admin/money/payouts', { sellerId: s.id, channel: 'bank', amount, ref: v.ref || undefined, requestId: v.requestId }, L('سُجّل التحويل', 'Transfer recorded'));
                        }}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h2>{L('إيداع نقد الخزينة في البنك', 'Deposit desk cash in the bank')}</h2>
        <InlineAction
          lang={lang}
          label={L('سجّل إيداعًا', 'Record a deposit')}
          confirmLabel={L('سجّل', 'Record')}
          fields={[
            { name: 'amount', label: L('المبلغ (د.ل)', 'Amount (LYD)'), ltr: true, required: true },
            { name: 'ref', label: L('رقم الإيداع', 'Deposit slip no.'), ltr: true },
          ]}
          run={(v) => {
            const amount = toDirhams(v.amount);
            if (!amount || amount <= 0) return Promise.resolve('bad_amount');
            return call('/admin/money/deposit', { amount, ref: v.ref || undefined }, L('سُجّل الإيداع', 'Deposit recorded'));
          }}
        />
      </section>
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}
