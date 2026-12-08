'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { dealActive, errorMessage, formatLyd, Language, SellerDeal } from '@wasly/shared';
import { api, makeL } from '@/lib/text';
import { toDirhams } from '@/lib/money';

const dealText = (L: ReturnType<typeof makeL>, d: SellerDeal) =>
  d.kind === 'percent' ? L(`خصم ${d.value}٪`, `${d.value}% off`) : L(`خصم ${formatLyd(d.value)} د.ل`, `${formatLyd(d.value)} LYD off`);

export function DealBadge({ lang, deal }: { lang: Language; deal: SellerDeal | null }) {
  const L = makeL(lang);
  if (!deal) return <span className="muted">—</span>;
  return dealActive(deal) ? <span className="status moving">{dealText(L, deal)}</span> : <span className="status info">{L('انتهى', 'Ended')}</span>;
}

/** A discount on the delivery price for one seller, such as a launch offer, with an optional end date. */
export function DealForm({ lang, sellerId, deal, canEdit }: { lang: Language; sellerId: string; deal: SellerDeal | null; canEdit: boolean }) {
  const L = makeL(lang);
  const router = useRouter();
  const [kind, setKind] = useState<SellerDeal['kind']>(deal?.kind ?? 'percent');
  const [value, setValue] = useState(deal ? String(deal.kind === 'percent' ? deal.value : deal.value / 1000) : '');
  const [ends, setEnds] = useState(deal?.endsAt ? deal.endsAt.slice(0, 10) : '');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const active = dealActive(deal);
  const endDate = deal?.endsAt ? new Date(deal.endsAt).toLocaleDateString(lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Tripoli' }) : null;

  async function save(next: SellerDeal | null) {
    setBusy(true);
    setMessage(null);
    const res = await api(`/admin/sellers/${sellerId}/deal`, { method: 'PUT', body: JSON.stringify({ deal: next }) });
    setBusy(false);
    if (!res.ok) return setMessage({ ok: false, text: errorMessage(lang, res.error) });
    setMessage({ ok: true, text: next ? L('حُفظ. يسري على الطلبات الجديدة.', 'Saved. It applies to new orders.') : L('أُلغي السعر الخاص.', 'Special price removed.') });
    router.refresh();
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    let n: number | null;
    if (kind === 'percent') {
      n = Number(value);
      if (!Number.isFinite(n) || n <= 0 || n > 100) return setMessage({ ok: false, text: L('اكتب نسبة بين 1 و100.', 'Enter a percent from 1 to 100.') });
    } else {
      n = toDirhams(value);
      if (!n) return setMessage({ ok: false, text: L('اكتب مبلغًا صحيحًا.', 'Enter a valid amount.') });
    }
    // The deal ends at the end of the chosen day, Tripoli time.
    const endsAt = ends ? new Date(`${ends}T23:59:59+02:00`).toISOString() : null;
    save({ kind, value: n, endsAt });
  }

  return (
    <div>
      <p>
        {deal ? (
          <>
            <b>{dealText(L, deal)}</b> {L('على سعر التوصيل', 'on the delivery price')}
            {endDate ? ` · ${active ? L('حتى', 'until') : L('انتهى في', 'ended')} ${endDate}` : ` · ${L('بلا نهاية', 'no end date')}`}
          </>
        ) : (
          <span className="muted">{L('لا يوجد. يدفع الأسعار العادية.', 'None. Normal prices apply.')}</span>
        )}
      </p>
      {canEdit && (
        <form onSubmit={submit} className="deal-form">
          <div className="seg" role="radiogroup" aria-label={L('نوع الخصم', 'Discount type')}>
            <button type="button" className={kind === 'percent' ? 'on' : ''} aria-pressed={kind === 'percent'} onClick={() => setKind('percent')}>{L('نسبة', 'Percent')}</button>
            <button type="button" className={kind === 'amount' ? 'on' : ''} aria-pressed={kind === 'amount'} onClick={() => setKind('amount')}>{L('مبلغ', 'Amount')}</button>
          </div>
          <label>
            {kind === 'percent' ? L('الخصم', 'Discount') : L('الخصم لكل طلب', 'Off each order')}
            <span className="input-unit">
              <input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} required />
              <span>{kind === 'percent' ? '%' : L('د.ل', 'LYD')}</span>
            </span>
          </label>
          <label>
            {L('ينتهي في (اختياري)', 'Ends on (optional)')}
            <input type="date" value={ends} onChange={(e) => setEnds(e.target.value)} />
          </label>
          <div className="actions">
            <button type="submit" disabled={busy}>{L('حفظ', 'Save')}</button>
            {deal && <button type="button" className="btn-secondary" disabled={busy} onClick={() => save(null)}>{L('ألغِ السعر الخاص', 'Remove')}</button>}
          </div>
        </form>
      )}
      {message && <p className={message.ok ? 'muted' : 'error'} role="status">{message.text}</p>}
    </div>
  );
}
