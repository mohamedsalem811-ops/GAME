'use client';

import { useCallback, useEffect, useState } from 'react';
import { LedgerAccount, LedgerKind, Language } from '@wasly/shared';
import { api, makeL } from '@/lib/text';
import { kindLabel, signed, whenTripoli } from '@/lib/money';
import { InlineAction } from './inline-action';

type OrderLedger = {
  lines: { kind: LedgerKind; account: LedgerAccount; partyId: string | null; amount: number; ref: string | null; at: string }[];
  transfer: { confirmedAt: string | null; ref: string | null; refundedAt: string | null } | null;
};

const ACCOUNT: Record<LedgerAccount, [string, string]> = {
  driver: ['السائق', 'Driver'],
  seller_cash: ['التاجر (نقدًا)', 'Seller (cash)'],
  seller_bank: ['التاجر (تحويل)', 'Seller (bank)'],
  revenue: ['إيراد وصّلي', 'Wasly revenue'],
  cash_desk: ['الخزينة', 'Cash desk'],
  bank: ['البنك', 'Bank'],
  transfers: ['تحويلات قبل التسليم', 'Transfers held'],
  seller_credit: ['رصيد التوصيل', 'Delivery credit'],
  payouts_pending: ['سحوبات في الطريق', 'Payouts on the way'],
};

/**
 * Who got what from one order, as the books record it, and the bank transfer
 * state with its confirm and refund buttons. Amounts are from the party's side:
 * positive is in their favour (for the desk and bank: money in).
 */
export function OrderMoney({ lang, orderId, status, canAct }: { lang: Language; orderId: string; status: string; canAct: boolean }) {
  const L = makeL(lang);
  const [m, setM] = useState<OrderLedger | null>(null);
  const load = useCallback(async () => {
    const r = await api<OrderLedger>(`/admin/orders/${orderId}/money`);
    if (r.ok) setM(r.data);
  }, [orderId]);
  useEffect(() => {
    load();
  }, [load]);
  if (!m) return null;
  // Held money counts up in the ledger, owed money down; turn each to its holder's side.
  const side = (a: LedgerAccount, n: number) => (a === 'cash_desk' || a === 'bank' ? n : -n);
  const act = (path: string) => async (v: Record<string, string>) => {
    const r = await api(`/admin/orders/${orderId}/transfer/${path}`, { method: 'POST', body: JSON.stringify({ ref: v.ref }) });
    if (!r.ok) return r.error;
    await load();
    return null;
  };
  const t = m.transfer;
  return (
    <section className="card">
      <h2>{L('القيود المالية', 'Ledger')}</h2>
      {t && (
        <p>
          {L('التحويل المصرفي', 'Bank transfer')}:{' '}
          {t.refundedAt ? (
            <span className="status info">{L('أُرجع', 'Refunded')}</span>
          ) : t.confirmedAt ? (
            <span className="status done">{L('وصل', 'Arrived')} · <bdi dir="ltr">{t.ref}</bdi> · {whenTripoli(lang, t.confirmedAt)}</span>
          ) : (
            <span className="status waiting">{L('لم يصل بعد', 'Not arrived yet')}</span>
          )}
        </p>
      )}
      {t && canAct && !t.confirmedAt && !['cancelled', 'returned', 'awaiting_location'].includes(status) && (
        <InlineAction
          lang={lang}
          label={L('وصل التحويل', 'Money arrived')}
          confirmLabel={L('تأكيد', 'Confirm')}
          fields={[{ name: 'ref', label: L('مرجع البنك', 'Bank reference'), required: true, ltr: true }]}
          run={act('confirm')}
        />
      )}
      {t && canAct && t.confirmedAt && !t.refundedAt && ['cancelled', 'returned', 'failed'].includes(status) && (
        <InlineAction
          lang={lang}
          tone="ghost"
          label={L('أُرجع المبلغ للمستلم', 'Money sent back')}
          confirmLabel={L('تأكيد', 'Confirm')}
          fields={[{ name: 'ref', label: L('مرجع البنك', 'Bank reference'), required: true, ltr: true }]}
          run={act('refund')}
        />
      )}
      {m.lines.length === 0 ? (
        <p className="muted">{L('لا قيود بعد. تُسجّل عند التسليم أو الإلغاء أو الإرجاع.', 'No entries yet. They are made at delivery, cancellation or return.')}</p>
      ) : (
        <table className="sim-table">
          <tbody>
            {m.lines.map((l, n) => (
              <tr key={n}>
                <td>{kindLabel(L, l.kind)}</td>
                <td>{L(...ACCOUNT[l.account])}</td>
                <td className="num" dir="ltr">{signed(side(l.account, l.amount))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
