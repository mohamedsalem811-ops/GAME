'use client';

import { useCallback, useEffect, useState } from 'react';
import { errorMessage, formatLyd, Language, SellerMoney, WEEKDAYS } from '@wasly/shared';
import { api, makeL } from '@/lib/text';
import { toDirhams, whenTripoli } from '@/lib/money';
import { InlineAction } from './inline-action';
import { Statement } from './statement';

/** One seller's balances, bank account and statement; payouts and corrections. */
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
  // Below the smallest payout only the super admin may pay, and says so on purpose.
  const below = total < m.payoutMinimum;
  const belowField = canAdjust && below ? [{ name: 'below', label: L('أقل من أصغر دفعة', 'Below the smallest payout'), initial: 'no', options: [['no', L('لا، انتظر يوم الدفع', 'No, wait')], ['yes', L('ادفع الآن على أي حال', 'Pay now anyway')]] as [string, string][] }] : [];
  const pay = (channel: 'cash' | 'bank') => async (v: Record<string, string>) => {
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
          <h3>{L('الحساب البنكي', 'Bank account')}</h3>
          {m.account ? (
            <p>{m.account.bankName} · {m.account.accountName}<br /><b dir="ltr">{m.account.accountNumber}</b></p>
          ) : (
            <p className="muted">{L('لم يضفه التاجر بعد. يضيفه من التطبيق.', "The seller hasn't added one yet. They add it in the app.")}</p>
          )}
        </div>
      </div>
      <p className="hint">
        {L('الدفعة القادمة', 'Next payout')} {whenTripoli(lang, m.nextPayout, false)} · {L('أيام الدفع', 'payout days')} {m.payoutDays.map((d) => L(...WEEKDAYS[d])).join(L('، ', ', '))} ·{' '}
        {L('أقل مبلغ', 'smallest payout')} {formatLyd(m.payoutMinimum)}
      </p>
      <div className="actions">
        {total > 0 && (
          <>
            <InlineAction
              lang={lang}
              label={L('ادفع نقدًا', 'Pay cash')}
              confirmLabel={L('دُفع', 'Paid')}
              fields={[
                { name: 'amount', label: L('المبلغ (د.ل)', 'Amount (LYD)'), initial: formatLyd(Math.max(0, Math.min(m.cash, total))), ltr: true, required: true },
                { name: 'ref', label: L('رقم الإيصال', 'Receipt no.'), ltr: true },
                ...belowField,
              ]}
              run={pay('cash')}
            />
            <InlineAction
              lang={lang}
              label={L('حوّل للبنك', 'Bank transfer')}
              disabled={!m.account}
              confirmLabel={L('حُوّل', 'Sent')}
              fields={[
                { name: 'amount', label: L('المبلغ (د.ل)', 'Amount (LYD)'), initial: formatLyd(Math.max(0, Math.min(m.bank, total))), ltr: true, required: true },
                { name: 'ref', label: L('مرجع التحويل', 'Transfer reference'), ltr: true },
                ...belowField,
              ]}
              run={pay('bank')}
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
              { name: 'amount', label: L('المبلغ لصالح التاجر (د.ل، سالب ضده)', "In the seller's favour (LYD; negative against)"), ltr: true, required: true },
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
      <p className="hint">{L('الموجب لصالح التاجر.', "Positive is in the seller's favour.")}</p>
      <Statement lang={lang} lines={m.lines} showChannel />
    </section>
  );
}
