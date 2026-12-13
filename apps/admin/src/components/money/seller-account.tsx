'use client';

import { useCallback, useEffect, useState } from 'react';
import { errorMessage, formatLyd, Language, SellerMoney } from '@wasly/shared';
import { api, makeL } from '@/lib/text';
import { toDirhams, whenTripoli } from '@/lib/money';
import { InlineAction } from './inline-action';
import { Statement } from './statement';

/** One seller's balance, withdrawal and statement; a desk payout and corrections. */
export function SellerAccount({ lang, sellerId, canAdjust }: { lang: Language; sellerId: string; canAdjust: boolean }) {
  const L = makeL(lang);
  const [m, setM] = useState<SellerMoney | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await api<SellerMoney>(`/admin/money/sellers/${sellerId}`);
    if (r.ok) setM(r.data);
    else setError(errorMessage(lang, r.error));
  }, [lang, sellerId]);
  useEffect(() => {
    load();
  }, [load]);
  if (error) return <p className="error">{error}</p>;
  if (!m) return <p className="muted">{L('جارٍ التحميل…', 'Loading…')}</p>;

  const total = m.cash + m.bank;
  // Below the smallest withdrawal only the super admin may pay, and says so on purpose.
  const below = total < m.payoutMinimum;
  const belowField = canAdjust && below ? [{ name: 'below', label: L('أقل من أصغر سحب', 'Below the smallest withdrawal'), initial: 'no', options: [['no', L('لا', 'No')], ['yes', L('ادفع الآن على أي حال', 'Pay now anyway')]] as [string, string][] }] : [];
  const pay = (channel: 'cash') => async (v: Record<string, string>) => {
    const amount = toDirhams(v.amount);
    if (!amount || amount <= 0) return 'bad_amount';
    const r = await api<SellerMoney>('/admin/money/payouts', { method: 'POST', body: JSON.stringify({ sellerId, channel, amount, ref: v.ref || undefined, requestId: v.requestId, belowMinimum: v.below === 'yes' || undefined }) });
    if (!r.ok) return r.error;
    setM(r.data);
    return null;
  };

  return (
    <section className="card">
      <div className="money-tiles">
        <div className="tile">
          <h3>{L('نقدًا', 'Cash side')}</h3>
          <p className="big" dir="ltr">{formatLyd(m.cash)} <small>LYD</small></p>
          <p className="hint">{L('من طلبات الدفع عند الاستلام', 'From cash-on-delivery orders')}</p>
        </div>
        <div className="tile">
          <h3>{L('تحويل', 'Bank side')}</h3>
          <p className="big" dir="ltr">{formatLyd(m.bank)} <small>LYD</small></p>
          <p className="hint">{L('من طلبات التحويل المصرفي', 'From bank-transfer orders')}</p>
        </div>
        <div className="tile">
          <h3>{L('طلب السحب', 'Withdrawal')}</h3>
          {m.withdrawal ? (
            <p>
              <b dir="ltr">{formatLyd(m.withdrawal.amount)}</b> · {m.withdrawal.status === 'ready' ? L('جاهز في المكتب', 'ready at the office') : L('جديد', 'new')}
              <br />
              <span className="hint">{whenTripoli(lang, m.withdrawal.requestedAt)}</span>
            </p>
          ) : (
            <p className="muted">{L('لا طلب الآن.', 'None right now.')}</p>
          )}
        </div>
      </div>
      <p className="hint">
        {L('يسحب التاجر رصيده من التطبيق ويستلمه نقدًا. طلبات السحب في صفحة المال. «ادفع نقدًا» هنا للتصحيحات والأرصدة القديمة.', 'Sellers withdraw from the app and collect in cash; requests are on the Money page. “Pay cash” here is for corrections and old balances.')}{' '}
        {L('أقل مبلغ', 'Smallest')} {formatLyd(m.payoutMinimum)} · {L('حد يومي', 'daily limit')} {m.dailyLimit > 0 ? formatLyd(m.dailyLimit) : L('بلا حد', 'none')}
      </p>
      <div className="actions">
        {total > 0 && (
          <>
            <InlineAction
              lang={lang}
              label={L('ادفع نقدًا', 'Pay cash')}
              confirmLabel={L('دُفع', 'Paid')}
              fields={[
                { name: 'amount', label: L('المبلغ (د.ل)', 'Amount (LYD)'), initial: formatLyd(Math.max(0, m.available)), ltr: true, required: true },
                { name: 'ref', label: L('رقم الإيصال', 'Receipt no.'), ltr: true },
                ...belowField,
              ]}
              run={pay('cash')}
            />
          </>
        )}
        {canAdjust && (
          <InlineAction
            lang={lang}
            tone="ghost"
            label={L('تصحيح', 'Adjust')}
            confirmLabel={L('سجّل التصحيح', 'Record')}
            fields={[
              { name: 'side', label: L('الجانب', 'Side'), initial: 'cash', options: [['cash', L('نقدًا', 'Cash')], ['bank', L('تحويل', 'Bank')]] },
              { name: 'amount', label: L('المبلغ لصالح التاجر (د.ل، سالب ضده)', "In the seller’s favour (LYD; negative against)"), ltr: true, required: true },
              { name: 'note', label: L('السبب', 'Reason'), required: true },
            ]}
            run={async (v) => {
              const amount = toDirhams(v.amount);
              if (!amount) return 'bad_amount';
              const account = v.side === 'bank' ? 'seller_bank' : 'seller_cash';
              const r = await api('/admin/money/adjust', { method: 'POST', body: JSON.stringify({ account, partyId: sellerId, amount, note: v.note }) });
              if (!r.ok) return r.error;
              await load();
              return null;
            }}
          />
        )}
      </div>
      <h3 className="sub">{L('كشف الحساب', 'Statement')}</h3>
      <p className="hint">{L('الموجب لصالح التاجر.', "Positive is in the seller’s favour.")}</p>
      <Statement lang={lang} lines={m.lines} showChannel />
    </section>
  );
}
