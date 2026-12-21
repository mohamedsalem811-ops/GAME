'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CHAT_POLL_MS,
  CLAIM_REASON_LABEL,
  CLAIM_STATUS_LABEL,
  ChatMessage,
  ChatView,
  errorMessage,
  formatLibyanPhone,
  formatLyd,
  Language,
  lyd,
  StaffTicketDetail,
  SUPPORT_CATEGORY_LABEL,
  TICKET_STATUS_STAFF_LABEL,
  toLyd,
} from '@wasly/shared';
import { api, makeL } from '@/lib/text';
import { CLAIM_CLASS, CLAIM_ROLES, OPENER_LABEL, REPLY_ROLES, STATUS_CLASS } from '@/lib/support';

type Data = { ticket: StaffTicketDetail; chat: ChatView };

/** One support request: the conversation, a reply box with internal notes, and the ticket's status and claim. */
export function SupportDesk({ lang, me, initial }: { lang: Language; me: { id: string; role: string }; initial: Data }) {
  const L = makeL(lang);
  const [ticket, setTicket] = useState(initial.ticket);
  const [messages, setMessages] = useState(initial.chat.messages);
  const [text, setText] = useState('');
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastAt = useRef(messages.at(-1)?.at);
  lastAt.current = messages.at(-1)?.at;
  const end = useRef<HTMLDivElement>(null);
  const canReply = REPLY_ROLES.includes(me.role) || me.role === 'finance';
  const canManage = REPLY_ROLES.includes(me.role);
  const t = ticket;

  const merge = useCallback((fresh: ChatMessage[]) => {
    setMessages((prev) => {
      const seen = new Set(prev.map((m) => m.id));
      const add = fresh.filter((m) => !seen.has(m.id));
      return add.length ? [...prev, ...add] : prev;
    });
  }, []);

  // New messages every few seconds; the ticket itself when something arrives.
  useEffect(() => {
    const timer = setInterval(async () => {
      const after = lastAt.current ? `?after=${encodeURIComponent(lastAt.current)}` : '';
      const res = await api<ChatView>(`/admin/support/${t.id}/messages${after}`);
      if (res.ok && res.data.messages.length) {
        merge(res.data.messages);
        const d = await api<Data>(`/admin/support/${t.id}`);
        if (d.ok) setTicket(d.data.ticket);
      }
    }, CHAT_POLL_MS);
    return () => clearInterval(timer);
  }, [t.id, merge]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [messages.length]);

  async function run<T>(path: string, method: string, body: object, after: (data: T) => void) {
    setBusy(true);
    setError(null);
    const res = await api<T>(path, { method, body: JSON.stringify(body) });
    setBusy(false);
    if (!res.ok) {
      setError(errorMessage(lang, res.error));
      return false;
    }
    after(res.data);
    return true;
  }

  const apply = (d: Data) => {
    setTicket(d.ticket);
    merge(d.chat.messages);
  };

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const ok = await run<ChatView & { whatsappSent?: boolean }>(`/admin/support/${t.id}/messages`, 'POST', { kind: 'text', text: text.trim(), internal }, (c) => {
      merge(c.messages);
      if (c.whatsappSent === false) setError(L('حُفظ الرد هنا، لكن واتساب لم يقبله. اتصل بالزبون.', 'The reply is kept here, but WhatsApp did not take it. Call the customer.'));
    });
    if (ok) {
      setText('');
      if (!internal) setTicket((x) => ({ ...x, status: x.status === 'resolved' ? 'resolved' : 'waiting', awaitingStaff: false, assignee: x.assignee ?? { id: me.id, name: L('أنت', 'You') } }));
    }
  }

  const when = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Tripoli' });
  const who = (m: ChatMessage) => (m.from === 'staff' ? (m.fromName ?? L('وصّلي', 'Wasly')) : `${m.fromName ?? L(...OPENER_LABEL[m.from])} · ${L(...OPENER_LABEL[m.from])}`);

  return (
    <div className="studio">
      <header className="studio-head">
        <div>
          <p className="muted small">
            <Link href="/support">{L('الدعم', 'Support')}</Link> / <bdi dir="ltr">{t.code}</bdi>
          </p>
          <h1>{t.subject}</h1>
          <div className="actions">
            {t.awaitingStaff ? (
              <span className="status problem">{L('ينتظر ردّنا', 'Needs reply')}</span>
            ) : (
              <span className={`status ${STATUS_CLASS[t.status]}`}>{L(...TICKET_STATUS_STAFF_LABEL[t.status])}</span>
            )}
            <span className="status info">{L(...SUPPORT_CATEGORY_LABEL[t.category])}</span>
          </div>
        </div>
      </header>

      <div className="support-grid">
        <section className="card support-chat">
          <ol className="support-thread" aria-live="polite">
            {messages.length === 0 && <li className="muted">{L('لا رسائل بعد.', 'No messages yet.')}</li>}
            {messages.map((m) => (
              <li key={m.id} className={`msg ${m.from === 'staff' ? 'msg-staff' : 'msg-them'}${m.internal ? ' msg-internal' : ''}`}>
                <div className="msg-head">
                  <b>{who(m)}</b>
                  {m.internal && <span className="tag">{L('ملاحظة داخلية', 'Internal note')}</span>}
                  <span className="muted small" dir="ltr">{when.format(new Date(m.at))}</span>
                </div>
                {m.text && <p>{m.text}</p>}
                {m.photo && (
                  <a href={m.photo.url} target="_blank" rel="noreferrer">
                    { }
                    <img src={m.photo.url} alt={L('صورة', 'Photo')} className="msg-photo" />
                  </a>
                )}
                {m.voice && <audio controls preload="metadata" src={m.voice.url} aria-label={L(`رسالة صوتية، ${Math.round(m.voice.seconds)} ثانية`, `Voice message, ${Math.round(m.voice.seconds)} seconds`)} />}
                {m.location && (
                  <a href={`https://www.google.com/maps/search/?api=1&query=${m.location.lat},${m.location.lng}`} target="_blank" rel="noreferrer">
                    {L('موقع', 'Location')}
                  </a>
                )}
              </li>
            ))}
            <div ref={end} />
          </ol>

          {canReply && (
            <form onSubmit={send} className="support-reply">
              {!t.opener.id && !internal && (
                <p className="muted small">
                  {t.whatsappUntil
                    ? L(`يصله ردّك على واتساب، حتى ${when.format(new Date(t.whatsappUntil))}.`, `Your reply reaches them on WhatsApp, until ${when.format(new Date(t.whatsappUntil))}.`)
                    : L('هذا الشخص بلا تطبيق: الرد يُحفظ هنا فقط. اتصل به على رقمه.', 'This person has no app: a reply is only kept here. Call them on their number.')}
                </p>
              )}
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={3}
                maxLength={1000}
                aria-label={internal ? L('ملاحظة داخلية', 'Internal note') : L('الرد', 'Reply')}
                placeholder={internal ? L('ملاحظة للفريق فقط، لا يراها العميل.', 'For the team only; the customer never sees it.') : L('اكتب ردّك…', 'Write your reply…')}
                className={internal ? 'note-input' : undefined}
              />
              <div className="actions" style={{ alignItems: 'center' }}>
                <label className="check">
                  <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
                  {L('ملاحظة داخلية', 'Internal note')}
                </label>
                <button type="submit" disabled={busy || text.trim().length === 0}>
                  {internal ? L('احفظ الملاحظة', 'Save note') : L('أرسل الرد', 'Send reply')}
                </button>
              </div>
            </form>
          )}
          {error && <p className="error" role="alert">{error}</p>}
        </section>

        <aside className="support-side">
          <section className="card">
            <h2>{L('العميل', 'Customer')}</h2>
            <p style={{ margin: 0 }}>
              <b>
                {t.opener.id && t.opener.role !== 'recipient' ? (
                  <Link href={t.opener.role === 'seller' ? `/sellers/${t.opener.id}` : `/drivers/${t.opener.id}`}>{t.opener.name ?? L('بدون اسم', 'No name')}</Link>
                ) : (
                  (t.opener.name ?? L(...OPENER_LABEL[t.opener.role]))
                )}
              </b>{' '}
              <span className="muted">· {L(...OPENER_LABEL[t.opener.role])}</span>
            </p>
            {t.opener.phone && (
              <a href={`tel:${t.opener.phone}`}>
                <bdi dir="ltr">{formatLibyanPhone(t.opener.phone)}</bdi>
              </a>
            )}
          </section>

          {t.orderInfo && (
            <section className="card">
              <h2>
                {L('الطلب', 'Order')} <Link href={`/orders/${t.orderInfo.id}`}><bdi dir="ltr">{t.orderInfo.code}</bdi></Link>
              </h2>
              <dl className="support-dl">
                <dt>{L('التاجر', 'Seller')}</dt>
                <dd>
                  <Link href={`/sellers/${t.orderInfo.seller.id}`}>{t.orderInfo.seller.name ?? '—'}</Link> · <bdi dir="ltr">{formatLibyanPhone(t.orderInfo.seller.phone)}</bdi>
                </dd>
                <dt>{L('السائق', 'Driver')}</dt>
                <dd>
                  {t.orderInfo.driver ? (
                    <>
                      <Link href={`/drivers/${t.orderInfo.driver.id}`}>{t.orderInfo.driver.name ?? '—'}</Link> · <bdi dir="ltr">{formatLibyanPhone(t.orderInfo.driver.phone)}</bdi>
                    </>
                  ) : (
                    '—'
                  )}
                </dd>
                <dt>{L('المستلم', 'Recipient')}</dt>
                <dd>
                  {t.orderInfo.recipient.name} · <bdi dir="ltr">{formatLibyanPhone(t.orderInfo.recipient.phone)}</bdi>
                </dd>
              </dl>
            </section>
          )}

          {canManage && (
            <section className="card">
              <h2>{L('المتابعة', 'Follow-up')}</h2>
              <p className="muted small" style={{ margin: 0 }}>
                {L('المسؤول:', 'Handled by:')} <b>{t.assignee ? <bdi>{t.assignee.name}</bdi> : L('لا أحد', 'Nobody')}</b>
              </p>
              <div className="actions">
                {t.assignee?.id !== me.id && (
                  <button type="button" className="btn-secondary" disabled={busy} onClick={() => run<Data>(`/admin/support/${t.id}`, 'PATCH', { assignedTo: me.id }, apply)}>
                    {L('خذه أنت', 'Take it')}
                  </button>
                )}
                {t.status !== 'resolved' ? (
                  <button type="button" disabled={busy} onClick={() => run<Data>(`/admin/support/${t.id}`, 'PATCH', { status: 'resolved' }, apply)}>
                    {L('أغلق: حُلّت', 'Resolve')}
                  </button>
                ) : (
                  <button type="button" className="btn-secondary" disabled={busy} onClick={() => run<Data>(`/admin/support/${t.id}`, 'PATCH', { status: 'open' }, apply)}>
                    {L('أعد فتحه', 'Reopen')}
                  </button>
                )}
              </div>
            </section>
          )}

          {t.claim && <ClaimPanel lang={lang} ticket={t} canDecide={CLAIM_ROLES.includes(me.role)} busy={busy} run={run} apply={apply} />}
        </aside>
      </div>
    </div>
  );
}

function ClaimPanel({
  lang,
  ticket,
  canDecide,
  busy,
  run,
  apply,
}: {
  lang: Language;
  ticket: StaffTicketDetail;
  canDecide: boolean;
  busy: boolean;
  run: <T>(path: string, method: string, body: object, after: (d: T) => void) => Promise<boolean>;
  apply: (d: Data) => void;
}) {
  const L = makeL(lang);
  const c = ticket.claim!;
  const [amount, setAmount] = useState(String(toLyd(c.amount)));
  const [payer, setPayer] = useState<'wasly' | 'driver'>('wasly');
  const [note, setNote] = useState('');
  const value = Number(amount);
  const decide = (decision: 'approve' | 'reject') =>
    run<Data>(
      `/admin/support/${ticket.id}/claim`,
      'POST',
      decision === 'approve' ? { decision, amount: lyd(value), payer, note: note.trim() } : { decision, note: note.trim() },
      apply,
    );

  return (
    <section className="card">
      <h2>{L('طلب تعويض', 'Compensation claim')}</h2>
      <dl className="support-dl">
        <dt>{L('السبب', 'Reason')}</dt>
        <dd>{L(...CLAIM_REASON_LABEL[c.reason])}</dd>
        <dt>{L('المطلوب', 'Asked for')}</dt>
        <dd>{formatLyd(c.amount)} {L('د.ل', 'LYD')}</dd>
        <dt>{L('الحالة', 'Status')}</dt>
        <dd>
          <span className={`status ${CLAIM_CLASS[c.status]}`}>{L(...CLAIM_STATUS_LABEL[c.status])}</span>
        </dd>
        {c.status === 'approved' && (
          <>
            <dt>{L('المقبول', 'Approved')}</dt>
            <dd>
              {formatLyd(c.approvedAmount ?? 0)} {L('د.ل', 'LYD')} · {c.payer === 'driver' ? L('على السائق', 'charged to the driver') : L('على وصّلي', 'paid by Wasly')}
            </dd>
          </>
        )}
        {c.note && (
          <>
            <dt>{L('ملاحظة القرار', 'Decision note')}</dt>
            <dd>{c.note}</dd>
          </>
        )}
      </dl>
      {c.status === 'pending' &&
        (canDecide ? (
          <div className="deal-form">
            <label>
              {L('المبلغ (د.ل)', 'Amount (LYD)')}
              <input type="number" min={0} step="0.5" value={amount} onChange={(e) => setAmount(e.target.value)} dir="ltr" />
            </label>
            <label>
              {L('من يدفع؟', 'Who pays?')}
              <select value={payer} onChange={(e) => setPayer(e.target.value as 'wasly' | 'driver')}>
                <option value="wasly">{L('وصّلي', 'Wasly')}</option>
                {ticket.orderInfo?.driver && <option value="driver">{L(`السائق (${ticket.orderInfo.driver.name ?? ''})`, `The driver (${ticket.orderInfo.driver.name ?? ''})`)}</option>}
              </select>
            </label>
            <label>
              {L('سبب القرار (يراه التاجر)', 'Reason for the decision (the seller sees it)')}
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
            </label>
            <p className="muted small" style={{ margin: 0 }}>
              {L('عند القبول يُضاف المبلغ إلى رصيد التاجر ويسحبه متى شاء.', 'When approved, the amount is added to the seller’s balance; they withdraw it whenever they like.')}
            </p>
            <div className="actions">
              <button type="button" disabled={busy || note.trim().length < 3 || !(value > 0)} onClick={() => decide('approve')}>
                {L('اقبل', 'Approve')}
              </button>
              <button type="button" className="btn-secondary" disabled={busy || note.trim().length < 3} onClick={() => decide('reject')}>
                {L('ارفض', 'Reject')}
              </button>
            </div>
          </div>
        ) : (
          <p className="muted small">{L('يقرّره فريق المال أو الإدارة.', 'Finance or an admin decides.')}</p>
        ))}
    </section>
  );
}
