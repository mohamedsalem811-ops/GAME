'use client';

import Link from 'next/link';
import { Language, StatementLine } from '@wasly/shared';
import { makeL } from '@/lib/text';
import { kindLabel, signed, whenTripoli } from '@/lib/money';

/** A party's lines, newest first; positive is in their favour. */
export function Statement({ lang, lines, showChannel }: { lang: Language; lines: StatementLine[]; showChannel?: boolean }) {
  const L = makeL(lang);
  if (!lines.length) return <p className="muted">{L('لا حركات بعد.', 'No entries yet.')}</p>;
  return (
    <table className="sim-table">
      <thead>
        <tr>
          <th>{L('الوقت', 'When')}</th>
          <th>{L('الحركة', 'Entry')}</th>
          <th>{L('الطلب', 'Order')}</th>
          {showChannel && <th>{L('الجانب', 'Side')}</th>}
          <th className="num">{L('المبلغ', 'Amount')}</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <tr key={l.id}>
            <td>{whenTripoli(lang, l.at)}</td>
            <td>
              {kindLabel(L, l.kind)}
              {l.ref && <span className="hint" dir="ltr"> · {l.ref}</span>}
              {l.note && <span className="hint"> · {l.note}</span>}
            </td>
            <td>{l.orderId ? <Link href={`/orders/${l.orderId}`} dir="ltr">{l.orderCode}</Link> : '—'}</td>
            {showChannel && <td>{l.channel === 'bank' ? L('تحويل', 'Bank') : L('نقدًا', 'Cash')}</td>}
            <td className="num" dir="ltr">{signed(l.amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
