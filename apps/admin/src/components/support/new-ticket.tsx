'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { errorMessage, Language, StaffTicketDetail, SUPPORT_CATEGORIES, SUPPORT_CATEGORY_LABEL, SupportCategory } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

/** A phone call becomes a ticket, so it is followed up like any other. */
export function NewTicket({ lang }: { lang: Language }) {
  const L = makeL(lang);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [order, setOrder] = useState('');
  const [category, setCategory] = useState<SupportCategory>('order');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    let orderId: string | undefined;
    if (order.trim()) {
      // An order code (WS-1042) is looked up with the quick search.
      const found = await api<{ orders: { id: string; code: string }[] }>(`/admin/search?q=${encodeURIComponent(order.trim())}`);
      orderId = found.ok ? found.data.orders[0]?.id : undefined;
      if (!orderId) {
        setBusy(false);
        return setError(L('لم نجد هذا الطلب.', 'That order was not found.'));
      }
    }
    const res = await api<{ ticket: StaffTicketDetail }>('/admin/support', {
      method: 'POST',
      body: JSON.stringify({ phone: phone.trim() || undefined, orderId, category, text: text.trim() }),
    });
    setBusy(false);
    if (!res.ok) return setError(errorMessage(lang, res.error));
    router.push(`/support/${res.data.ticket.id}`);
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}>
        {L('سجّل اتصالًا', 'Log a call')}
      </button>
    );
  }
  return (
    <form className="card deal-form" onSubmit={submit} style={{ padding: 16 }}>
      <b>{L('اتصال جديد', 'New call')}</b>
      <label>
        {L('هاتف المتصل', "Caller's phone")}
        <input value={phone} onChange={(e) => setPhone(e.target.value)} dir="ltr" placeholder="09XXXXXXXX" />
      </label>
      <label>
        {L('رقم الطلب (اختياري)', 'Order code (optional)')}
        <input value={order} onChange={(e) => setOrder(e.target.value)} dir="ltr" placeholder="WS-1042" />
      </label>
      <label>
        {L('الموضوع', 'Topic')}
        <select value={category} onChange={(e) => setCategory(e.target.value as SupportCategory)}>
          {SUPPORT_CATEGORIES.map((c) => (
            <option key={c} value={c}>{L(...SUPPORT_CATEGORY_LABEL[c])}</option>
          ))}
        </select>
      </label>
      <label>
        {L('ملاحظة داخلية: ماذا قال؟', 'Internal note: what did they say?')}
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={1000} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" disabled={busy || text.trim().length < 3 || (!phone.trim() && !order.trim())}>
          {busy ? L('نحفظ…', 'Saving…') : L('افتح الطلب', 'Open ticket')}
        </button>
        <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>
          {L('إلغاء', 'Cancel')}
        </button>
      </div>
    </form>
  );
}
