'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { errorMessage, formatLibyanPhone, Language, LEAD_STATUS_LABEL, LEAD_STATUSES, type LeadStatus, type LeadView } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

export function LeadsTable({ lang, rows }: { lang: Language; rows: LeadView[] }) {
  const L = makeL(lang);
  const router = useRouter();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const date = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Tripoli' });

  async function set(l: LeadView, status: LeadStatus) {
    setError(null);
    const r = await api(`/admin/leads/${l.id}`, { method: 'PATCH', body: JSON.stringify({ status, note: (notes[l.id] ?? l.note ?? '').trim() || undefined }) });
    if (!r.ok) setError(errorMessage(lang, r.error));
    else router.refresh();
  }

  if (rows.length === 0) return <p className="muted">{L('لا شيء هنا.', 'Nothing here.')}</p>;
  return (
    <section className="card" style={{ padding: 0, overflow: 'auto' }}>
      {error && <p className="error" style={{ padding: 12 }}>{error}</p>}
      <table>
        <thead>
          <tr>
            <th>{L('متى', 'When')}</th>
            <th>{L('النوع', 'Type')}</th>
            <th>{L('الاسم', 'Name')}</th>
            <th>{L('الهاتف', 'Phone')}</th>
            <th>{L('المتجر أو المركبة', 'Shop or vehicle')}</th>
            <th>{L('ملاحظة', 'Note')}</th>
            <th>{L('الحالة', 'Status')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((l) => (
            <tr key={l.id}>
              <td>{date.format(new Date(l.createdAt))}</td>
              <td>{l.kind === 'seller' ? L('تاجر', 'Seller') : L('سائق', 'Driver')}</td>
              <td>{l.name}</td>
              <td><a href={`tel:${l.phone}`} dir="ltr">{formatLibyanPhone(l.phone)}</a></td>
              <td>
                {l.extra || '—'}
                {l.invitedBy && <div className="muted small">{L('دعاه', 'Invited by')} {l.invitedBy.name ?? l.invitedBy.code}</div>}
              </td>
              <td>
                <input
                  aria-label={L('ملاحظة', 'Note')}
                  value={notes[l.id] ?? l.note ?? ''}
                  onChange={(e) => setNotes({ ...notes, [l.id]: e.target.value })}
                  style={{ minWidth: 160 }}
                />
              </td>
              <td>
                <select aria-label={L('الحالة', 'Status')} value={l.status} onChange={(e) => set(l, e.target.value as LeadStatus)}>
                  {LEAD_STATUSES.map((s) => (
                    <option key={s} value={s}>{L(...LEAD_STATUS_LABEL[s])}</option>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
