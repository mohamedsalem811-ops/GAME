'use client';

import Link from 'next/link';
import { useState } from 'react';
import { errorMessage, formatLyd, INVITE_STATUS_LABEL, type InviteReport, type InviteRow, Language } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

const personPath = (role: string, id: string) => `/${role === 'driver' ? 'drivers' : 'sellers'}/${id}`;

/** Who invited whom, how far each got, and holding or cancelling a reward that has not been paid. */
export function InvitesTable({ lang, first, canAct }: { lang: Language; first: InviteReport; canAct: boolean }) {
  const L = makeL(lang);
  const [r, setR] = useState(first);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ id: string; to: 'hold' | 'cancel' } | null>(null);
  const [reason, setReason] = useState('');
  const date = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Tripoli' });
  const none = L('بدون اسم', 'No name');

  async function act(id: string, to: 'hold' | 'cancel' | 'release', why?: string) {
    setError(null);
    const res = await api<InviteReport>(`/admin/invites/${id}/${to}`, { method: 'POST', body: JSON.stringify(why ? { reason: why } : {}) });
    if (!res.ok) return setError(errorMessage(lang, res.error));
    setR(res.data);
    setAsking(null);
    setReason('');
  }

  const reward = (x: InviteRow) => {
    if (x.status === 'done') return `${formatLyd((x.paidInviter ?? 0) + (x.paidInvitee ?? 0))} ${L('د.ل دُفعت', 'LYD paid')}`;
    const both = x.rewardInviter + x.rewardInvitee;
    return both ? `${formatLyd(both)} ${L('د.ل', 'LYD')}` : L('بلا مكافأة', 'No reward');
  };

  return (
    <>
      <div className="money-tiles">
        {(
          [
            [L('انضموا بدعوة', 'Joined by invite'), String(r.totals.joined)],
            [L('أكملوا العدد', 'Reached the target'), String(r.totals.reached)],
            [L('دُفع مكافآت', 'Paid in rewards'), `${formatLyd(r.totals.paid)} ${L('د.ل', 'LYD')}`],
            [L('رصيد توصيل لم يُستعمل', 'Delivery credit not used yet'), `${formatLyd(r.totals.creditLeft)} ${L('د.ل', 'LYD')}`],
          ] as const
        ).map(([label, value]) => (
          <section key={label} className="card tile">
            <h2>{label}</h2>
            <p className="big">{value}</p>
          </section>
        ))}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {r.top.length > 0 && (
        <section className="card">
          <h2>{L('أكثر من يدعو', 'Top inviters')}</h2>
          <ul>
            {r.top.map((t) => (
              <li key={t.id}>
                <Link href={personPath(t.role, t.id)}>{t.name ?? none}</Link> · {L(`${t.joined} انضموا، ${t.reached} أكملوا`, `${t.joined} joined, ${t.reached} reached the target`)}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="card">
        <h2>{L('الدعوات', 'Invites')}</h2>
        {r.rows.length === 0 ? (
          <p className="muted">{L('لا دعوات بعد.', 'No invites yet.')}</p>
        ) : (
          <div className="table-scroll">
            <table className="sim-table">
              <thead>
                <tr>
                  <th>{L('المنضم الجديد', 'New person')}</th>
                  <th>{L('دعاه', 'Invited by')}</th>
                  <th>{L('منذ', 'Joined')}</th>
                  <th className="num">{L('التوصيلات', 'Deliveries')}</th>
                  <th>{L('المكافأة للاثنين', 'Reward, both sides')}</th>
                  <th>{L('الحالة', 'Status')}</th>
                  {canAct && <th />}
                </tr>
              </thead>
              <tbody>
                {r.rows.map((x) => (
                  <tr key={x.id}>
                    <td>
                      <Link href={personPath(x.kind, x.invitee.id)}>{x.invitee.name ?? none}</Link> <span className="muted small">{x.kind === 'driver' ? L('سائق', 'driver') : L('متجر', 'shop')}</span>
                    </td>
                    <td><Link href={personPath(x.inviter.role, x.inviter.id)}>{x.inviter.name ?? none}</Link></td>
                    <td>{date.format(new Date(x.joinedAt))}</td>
                    <td className="num">{x.done} / {x.needed}</td>
                    <td>{reward(x)}</td>
                    <td>
                      {L(...INVITE_STATUS_LABEL[x.status])}
                      {x.reason && (x.status === 'held' || x.status === 'cancelled') ? <span className="muted small"> · {x.reason}</span> : null}
                    </td>
                    {canAct && (
                      <td>
                        {asking?.id === x.id ? (
                          <form className="actions" onSubmit={(e) => { e.preventDefault(); void act(x.id, asking.to, reason.trim()); }}>
                            <input aria-label={L('السبب', 'Reason')} placeholder={L('السبب', 'Reason')} value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={200} required autoFocus />
                            <button type="submit" className={asking.to === 'cancel' ? 'danger' : undefined}>{asking.to === 'cancel' ? L('ألغِ المكافأة', 'Cancel reward') : L('أوقف مؤقتًا', 'Hold')}</button>
                            <button type="button" className="ghost" onClick={() => setAsking(null)}>{L('رجوع', 'Back')}</button>
                          </form>
                        ) : (
                          <div className="actions">
                            {x.status === 'open' && <button type="button" className="ghost" onClick={() => setAsking({ id: x.id, to: 'hold' })}>{L('إيقاف مؤقت…', 'Hold…')}</button>}
                            {x.status === 'held' && <button type="button" className="ghost" onClick={() => act(x.id, 'release')}>{L('استمرار', 'Release')}</button>}
                            {(x.status === 'open' || x.status === 'held') && <button type="button" className="ghost" onClick={() => setAsking({ id: x.id, to: 'cancel' })}>{L('إلغاء…', 'Cancel…')}</button>}
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
