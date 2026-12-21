'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  BankAccountView,
  errorMessage,
  formatIban,
  formatLibyanPhone,
  formatLyd,
  Language,
  PayoutBatchView,
  StatementLineView,
  StatementMapping,
  StatementUploadResult,
  WithdrawalStatus,
  WithdrawalView,
} from '@wasly/shared';
import { api, makeL } from '@/lib/text';
import { whenTripoli } from '@/lib/money';
import { InlineAction } from './inline-action';

type L = (ar: string, en: string) => string;

export function payoutStatusText(L: L, s: WithdrawalStatus) {
  const t: Record<WithdrawalStatus, [string, string]> = {
    requested: ['طُلب', 'Asked'],
    ready: ['جاهز', 'Ready'],
    paid: ['وصل', 'Paid'],
    cancelled: ['أُلغي', 'Cancelled'],
    approved: ['موافق عليه', 'Approved'],
    in_batch: ['في دفعة', 'In a batch'],
    sent: ['أُرسل للبنك', 'Sent to the bank'],
    rejected: ['مرفوض', 'Rejected'],
    returned: ['رجع من البنك', 'Came back'],
  };
  return L(...t[s]);
}
const STATUS_TONE: Partial<Record<WithdrawalStatus, string>> = {
  requested: 'waiting',
  approved: 'moving',
  in_batch: 'moving',
  sent: 'moving',
  paid: 'done',
  rejected: 'problem',
  returned: 'problem',
  cancelled: 'info',
};
const flagText = (L: L, f: string) => (f === 'new_shop' ? L('متجر جديد', 'New shop') : f === 'unusual_amount' ? L('مبلغ غير معتاد', 'Unusual amount') : f);

/** A short message at the top that fades. */
function useToast() {
  const [toast, setToast] = useState<string | null>(null);
  const show = (t: string) => {
    setToast(t);
    setTimeout(() => setToast(null), 3000);
  };
  return [toast, show] as const;
}

/* ---------------- Payouts queue ---------------- */

type QueueRow = WithdrawalView & { sellerId: string; name: string | null; phone: string; shop: string | null; holderName: string | null; preparedBy: string | null; approvedBy: string | null };

const QUEUE_TABS: [string, string, string][] = [
  ['requested,approved', 'تنتظر', 'Waiting'],
  ['in_batch,sent', 'في الطريق', 'On the way'],
  ['paid', 'وصلت', 'Paid'],
  ['rejected,returned', 'مرفوضة وراجعة', 'Rejected and returned'],
];

/** Bank payouts: one person prepares, another approves; big ones also need the super admin. */
export function PayoutQueue({ lang, meId, canAct }: { lang: Language; meId: string; canAct: boolean }) {
  const L = makeL(lang);
  const [tab, setTab] = useState(QUEUE_TABS[0][0]);
  const [rows, setRows] = useState<QueueRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, show] = useToast();

  const load = useCallback(async () => {
    const r = await api<QueueRow[]>(`/admin/money/bank-payouts?status=${tab}`);
    if (r.ok) setRows(r.data);
    else setError(r.error);
  }, [tab]);
  useEffect(() => {
    setRows(null);
    load();
  }, [load]);

  const post = async (path: string, body: object, ok: string) => {
    const r = await api(path, { method: 'POST', body: JSON.stringify(body) });
    if (!r.ok) return r.error;
    show(ok);
    await load();
    return null;
  };
  const step = async (id: string, what: 'prepare' | 'approve', ok: string) => {
    const err = await post(`/admin/money/bank-payouts/${id}/${what}`, {}, ok);
    if (err) show(errorMessage(lang, err));
  };

  return (
    <>
      <header className="studio-head">
        <div>
          <h1>{L('التحويلات البنكية', 'Bank payouts')}</h1>
          <p className="muted">
            {L(
              'موظف يجهّز التحويل ويتأكد من الحساب، وموظف آخر يوافق. المبالغ الكبيرة تحتاج موافقة المدير العام أيضًا. الموافق عليه يدخل دفعة اليوم.',
              'One person prepares the payout and checks the account; another approves it. Big amounts also need the super admin. Approved payouts go in today’s batch.',
            )}
          </p>
        </div>
        <div className="actions">
          <Link className="button" href="/money/batches">{L('الدفعات', 'Batches')}</Link>
          <Link className="button ghost" href="/money/statements">{L('كشف البنك', 'Bank statement')}</Link>
        </div>
      </header>
      {toast && <p className="toast" role="status">{toast}</p>}
      <div className="payout-tabs" role="tablist">
        {QUEUE_TABS.map(([v, ar, en]) => (
          <button key={v} type="button" role="tab" aria-selected={tab === v} className={tab === v ? '' : 'ghost'} onClick={() => setTab(v)}>
            {L(ar, en)}
          </button>
        ))}
      </div>
      <section className="card">
        {error ? (
          <p className="error">{errorMessage(lang, error)}</p>
        ) : !rows ? (
          <p className="muted">{L('جارٍ التحميل…', 'Loading…')}</p>
        ) : rows.length === 0 ? (
          <p className="muted">{L('لا شيء هنا.', 'Nothing here.')}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{L('التاجر', 'Shop')}</th>
                <th>{L('الحساب', 'Account')}</th>
                <th>{L('المبلغ', 'Amount')}</th>
                <th>{L('طُلب', 'Asked')}</th>
                <th>{L('الحالة', 'Status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((w) => {
                const preparedByMe = w.preparedBy === meId || w.approvedBy === meId;
                return (
                  <tr key={w.id}>
                    <td>
                      <Link href={`/money/sellers/${w.sellerId}`}>{w.shop ?? w.name ?? '—'}</Link> · <bdi dir="ltr">{formatLibyanPhone(w.phone)}</bdi>
                      {(w.flags ?? []).map((f) => (
                        <span key={f} className="status waiting" style={{ marginInlineStart: 6 }}>⚑ {flagText(L, f)}</span>
                      ))}
                    </td>
                    <td>
                      {w.holderName ?? '—'} · <bdi dir="ltr">•••• {w.account ?? '—'}</bdi>
                    </td>
                    <td dir="ltr" className="num">
                      {formatLyd(w.amount)}
                      {!!w.fee && <small className="muted"> (+{formatLyd(w.fee)} {L('رسوم', 'fee')})</small>}
                    </td>
                    <td>{whenTripoli(lang, w.requestedAt)}</td>
                    <td>
                      <span className={`status ${STATUS_TONE[w.status] ?? 'info'}`}>{payoutStatusText(L, w.status)}</span>
                      {w.status === 'requested' && w.preparedAt && <span className="status info" style={{ marginInlineStart: 6 }}>{w.approvedAt ? L('وافق موظف', 'One approval') : L('مُجهّز', 'Prepared')}</span>}
                      {w.needsSecond && <span className="status waiting" style={{ marginInlineStart: 6 }}>{L('يحتاج المدير العام', 'Needs super admin')}</span>}
                      {w.note && <div className="hint">{w.note}</div>}
                    </td>
                    <td>
                      {canAct && (w.status === 'requested' || w.status === 'approved') && (
                        <div className="actions">
                          {w.status === 'requested' && !w.preparedAt && (
                            <button type="button" onClick={() => step(w.id, 'prepare', L('جُهّز. يوافق عليه موظف آخر.', 'Prepared. Someone else approves it.'))}>
                              {L('جهّز', 'Prepare')}
                            </button>
                          )}
                          {w.status === 'requested' && w.preparedAt && (
                            <button
                              type="button"
                              disabled={preparedByMe}
                              title={preparedByMe ? L('يوافق عليه شخص آخر غير من جهّزه أو وافق قبلك.', 'Someone other than who prepared or already approved it must approve.') : undefined}
                              onClick={() => step(w.id, 'approve', L('وافقت. يدخل دفعة اليوم.', 'Approved. It goes in today’s batch.'))}
                            >
                              {L('وافق', 'Approve')}
                            </button>
                          )}
                          <InlineAction
                            lang={lang}
                            tone="danger"
                            label={L('ارفض', 'Reject')}
                            confirmLabel={L('ارفض وأرجع المبلغ', 'Reject and refund')}
                            fields={[{ name: 'note', label: L('السبب (يصل للتاجر)', 'Reason (the shop sees it)'), required: true }]}
                            run={(v) => post(`/admin/money/bank-payouts/${w.id}/reject`, { note: v.note }, L('رُفض وأُرجع المبلغ لرصيده.', 'Rejected; the money is back in their balance.'))}
                          />
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}

/* ---------------- Batches ---------------- */

type BatchRow = { id: string; number: number; status: 'closed' | 'sent'; count: number; total: number; closedAt: string; sentAt: string | null; bankRef: string | null };

export function BatchList({ lang, canAct }: { lang: Language; canAct: boolean }) {
  const L = makeL(lang);
  const [rows, setRows] = useState<BatchRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, show] = useToast();
  const load = useCallback(async () => {
    const r = await api<BatchRow[]>('/admin/money/batches');
    if (r.ok) setRows(r.data);
    else setError(r.error);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const closeNow = async () => {
    const r = await api<PayoutBatchView>('/admin/money/batches/close', { method: 'POST', body: '{}' });
    if (!r.ok) show(r.error === 'nothing_to_withdraw' ? L('لا تحويلات موافق عليها الآن.', 'No approved payouts right now.') : errorMessage(lang, r.error));
    else {
      show(L(`أُغلقت الدفعة ${r.data.number}`, `Batch ${r.data.number} closed`));
      await load();
    }
  };

  return (
    <>
      <header className="studio-head">
        <div>
          <h1>{L('دفعات التحويل', 'Payout batches')}</h1>
          <p className="muted">
            {L(
              'كل يوم بعد الموعد المحدد في الإعدادات تُغلق الدفعة وحدها بالتحويلات الموافق عليها. نزّل ملف البنك، ارفعه في موقع البنك، ثم سجّل مرجع البنك هنا.',
              'Each day after the cut-off set in Settings the batch closes by itself with the approved payouts. Download the bank file, upload it on the bank’s site, then record the bank’s reference here.',
            )}
          </p>
        </div>
        <div className="actions">
          {canAct && <button type="button" onClick={closeNow}>{L('أغلق دفعة الآن', 'Close a batch now')}</button>}
          <Link className="button ghost" href="/money/payouts">{L('التحويلات', 'Payouts')}</Link>
        </div>
      </header>
      {toast && <p className="toast" role="status">{toast}</p>}
      <section className="card">
        {error ? (
          <p className="error">{errorMessage(lang, error)}</p>
        ) : !rows ? (
          <p className="muted">{L('جارٍ التحميل…', 'Loading…')}</p>
        ) : rows.length === 0 ? (
          <p className="muted">{L('لا دفعات بعد.', 'No batches yet.')}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>{L('التحويلات', 'Payouts')}</th>
                <th>{L('المجموع', 'Total')}</th>
                <th>{L('أُغلقت', 'Closed')}</th>
                <th>{L('الحالة', 'Status')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id}>
                  <td><Link href={`/money/batches/${b.id}`}>{b.number}</Link></td>
                  <td className="num">{b.count}</td>
                  <td dir="ltr" className="num">{formatLyd(b.total)}</td>
                  <td>{whenTripoli(lang, b.closedAt)}</td>
                  <td>
                    <span className={`status ${b.status === 'sent' ? 'done' : 'waiting'}`}>
                      {b.status === 'sent' ? L('أُرسلت', 'Sent') : L('تنتظر الإرسال', 'To send')}
                    </span>
                    {b.bankRef && <bdi dir="ltr" className="muted"> {b.bankRef}</bdi>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}

export function BatchDetail({ lang, id, canAct }: { lang: Language; id: string; canAct: boolean }) {
  const L = makeL(lang);
  const [b, setB] = useState<PayoutBatchView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, show] = useToast();
  const load = useCallback(async () => {
    const r = await api<PayoutBatchView>(`/admin/money/batches/${id}`);
    if (r.ok) setB(r.data);
    else setError(r.error);
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  if (error) return <p className="error">{errorMessage(lang, error)}</p>;
  if (!b) return <p className="muted">{L('جارٍ التحميل…', 'Loading…')}</p>;

  return (
    <>
      <header className="studio-head">
        <div>
          <h1>{L(`الدفعة ${b.number}`, `Batch ${b.number}`)}</h1>
          <p className="muted">
            {b.count} {L('تحويل', 'payouts')} · <bdi dir="ltr">{formatLyd(b.total)} LYD</bdi> · {L('أُغلقت', 'closed')} {whenTripoli(lang, b.closedAt)}
          </p>
        </div>
        <div className="actions">
          <span className={`status ${b.status === 'sent' ? 'done' : 'waiting'}`}>
            {b.status === 'sent' ? L('أُرسلت للبنك', 'Sent to the bank') : L('تنتظر الإرسال', 'To send')}
          </span>
        </div>
      </header>
      {toast && <p className="toast" role="status">{toast}</p>}

      {b.status === 'closed' && (
        <section className="card">
          <h2>{L('أرسلها للبنك', 'Send it to the bank')}</h2>
          <p className="hint">
            {L('رصيد البنك في الدفاتر', 'Bank balance in the books')} <bdi dir="ltr">{formatLyd(b.bankBalance)}</bdi> · {L('نقد الخزينة', 'Desk cash')}{' '}
            <bdi dir="ltr">{formatLyd(b.deskCash)}</bdi>
          </p>
          {b.depositFirst > 0 && (
            <p className="setup-banner" role="alert">
              {L(
                `رصيد البنك لا يكفي. أودِع ${formatLyd(b.depositFirst)} د.ل من الخزينة في البنك أولًا.`,
                `The bank balance is short. Deposit ${formatLyd(b.depositFirst)} LYD from the desk into the bank first.`,
              )}
            </p>
          )}
          {canAct && (
            <div className="actions">
              <a className="button" href={`/api/backend/admin/money/batches/${b.id}/file`} download>
                {L('نزّل ملف البنك', 'Download the bank file')}
              </a>
              <InlineAction
                lang={lang}
                label={L('أُرسلت للبنك', 'Sent to the bank')}
                confirmLabel={L('سجّل', 'Record')}
                fields={[
                  { name: 'bankRef', label: L('مرجع البنك', 'Bank reference'), required: true, ltr: true },
                  { name: 'note', label: L('ملاحظة', 'Note') },
                ]}
                run={async (v) => {
                  const r = await api(`/admin/money/batches/${b.id}/sent`, { method: 'POST', body: JSON.stringify({ bankRef: v.bankRef, note: v.note || undefined }) });
                  if (!r.ok) return r.error;
                  show(L('سُجّلت. تُطابق مع كشف البنك.', 'Recorded. It will match against the bank statement.'));
                  await load();
                  return null;
                }}
              />
            </div>
          )}
        </section>
      )}
      {b.status === 'sent' && (
        <p className="hint">
          {L('أُرسلت', 'Sent')} {b.sentAt && whenTripoli(lang, b.sentAt)} · {L('مرجع البنك', 'bank reference')} <bdi dir="ltr">{b.bankRef}</bdi>
          {b.note && ` · ${b.note}`}
        </p>
      )}

      <section className="card">
        <table>
          <thead>
            <tr>
              <th>{L('التاجر', 'Shop')}</th>
              <th>{L('صاحب الحساب', 'Account holder')}</th>
              <th>IBAN</th>
              <th>{L('المبلغ', 'Amount')}</th>
              <th>{L('المرجع', 'Reference')}</th>
              <th>{L('الحالة', 'Status')}</th>
            </tr>
          </thead>
          <tbody>
            {b.payouts.map((p) => (
              <tr key={p.id}>
                <td><Link href={`/money/sellers/${p.sellerId}`}>{p.shop ?? '—'}</Link></td>
                <td>{p.holderName ?? '—'}</td>
                <td><bdi dir="ltr">{p.iban ? formatIban(p.iban) : '—'}</bdi></td>
                <td dir="ltr" className="num">{formatLyd(p.amount)}</td>
                <td><bdi dir="ltr">{p.reference}</bdi></td>
                <td><span className={`status ${STATUS_TONE[p.status] ?? 'info'}`}>{payoutStatusText(L, p.status)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

/* ---------------- Bank statements ---------------- */

type Preview = { rows: string[][]; mappings: StatementMapping[] };
type StatementRow = { id: string; fileName: string; bank: string; uploadedAt: string; lines: number; repeated: number };

const MAP_FIELDS: [keyof StatementMapping, string, string, boolean][] = [
  ['date', 'التاريخ', 'Date', true],
  ['description', 'الوصف', 'Description', true],
  ['reference', 'المرجع', 'Reference', false],
  ['amount', 'المبلغ (بإشارة)', 'Amount (signed)', false],
  ['credit', 'دائن (وارد)', 'Credit (in)', false],
  ['debit', 'مدين (صادر)', 'Debit (out)', false],
];

/** Upload the bank's statement: pick its columns once, then payouts and transfers match by themselves. */
export function StatementsDesk({ lang, canAct }: { lang: Language; canAct: boolean }) {
  const L = makeL(lang);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [map, setMap] = useState<Partial<Record<keyof StatementMapping, string | number>>>({ headerRow: 1 });
  const [kept, setKept] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<StatementUploadResult | null>(null);
  const [lines, setLines] = useState<StatementLineView[] | null>(null);
  const [list, setList] = useState<StatementRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [toast, show] = useToast();

  const load = useCallback(async () => {
    const [l, s] = await Promise.all([api<StatementLineView[]>('/admin/money/statements/lines'), api<StatementRow[]>('/admin/money/statements')]);
    if (l.ok) setLines(l.data);
    else setError(l.error);
    if (s.ok) setList(s.data);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const pick = async (f: File | null) => {
    setFile(f);
    setPreview(null);
    setResult(null);
    if (!f) return;
    const fd = new FormData();
    fd.append('file', f);
    setBusy(true);
    const r = await api<Preview>('/admin/money/statements/preview', { method: 'POST', body: fd });
    setBusy(false);
    if (!r.ok) return show(errorMessage(lang, r.error));
    setPreview(r.data);
    if (r.data.mappings.length) setKept(r.data.mappings[r.data.mappings.length - 1].name);
  };

  const headerRow = Number(map.headerRow ?? 1);
  const headers = preview?.rows[headerRow - 1]?.filter((h) => h.trim()) ?? [];

  const upload = async () => {
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    if (kept) fd.append('bank', kept);
    else {
      const m = Object.fromEntries(Object.entries(map).filter(([, v]) => v !== '' && v !== undefined));
      fd.append('mapping', JSON.stringify(m));
    }
    setBusy(true);
    const r = await api<StatementUploadResult>('/admin/money/statements', { method: 'POST', body: fd });
    setBusy(false);
    if (!r.ok) return show(errorMessage(lang, r.error));
    setResult(r.data);
    setFile(null);
    setPreview(null);
    await load();
  };

  const act = async (id: string, body: object) => {
    const r = await api(`/admin/money/statements/lines/${id}`, { method: 'POST', body: JSON.stringify(body) });
    if (!r.ok) return r.error;
    show(L('سُوّي السطر.', 'Line settled.'));
    await load();
    return null;
  };

  return (
    <>
      <header className="studio-head">
        <div>
          <h1>{L('كشف البنك', 'Bank statement')}</h1>
          <p className="muted">
            {L(
              'ارفع كشف الحساب (Excel أو CSV). التحويلات المرسلة وتحويلات المستلمين تُطابق وحدها بالمرجع والمبلغ. ما لا يُطابق يظهر تحت لتسويه.',
              'Upload the account statement (Excel or CSV). Payouts sent and recipients’ transfers match by themselves by reference and amount. What doesn’t match shows below to settle.',
            )}
          </p>
        </div>
        <div className="actions">
          <Link className="button ghost" href="/money/batches">{L('الدفعات', 'Batches')}</Link>
        </div>
      </header>
      {toast && <p className="toast" role="status">{toast}</p>}

      {canAct && (
        <section className="card">
          <h2>{L('ارفع كشفًا', 'Upload a statement')}</h2>
          <input type="file" accept=".xlsx,.csv,text/csv" disabled={busy} onChange={(e) => pick(e.target.files?.[0] ?? null)} />
          {preview && (
            <>
              <div className="statement-preview" style={{ overflowX: 'auto', marginBlock: 12 }}>
                <table>
                  <tbody>
                    {preview.rows.map((r, i) => (
                      <tr key={i} className={i === headerRow - 1 ? 'selected' : undefined}>
                        <td className="muted">{i + 1}</td>
                        {r.map((c, j) => <td key={j} dir="auto">{c}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {preview.mappings.length > 0 && (
                <label>
                  <span>{L('أعمدة محفوظة', 'Saved columns')}</span>
                  <select value={kept} onChange={(e) => setKept(e.target.value)}>
                    {preview.mappings.map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}
                    <option value="">{L('أعمدة جديدة…', 'New columns…')}</option>
                  </select>
                </label>
              )}
              {!kept && (
                <div className="settings-grid">
                  <label>
                    <span>{L('اسم البنك (لحفظ الأعمدة)', 'Bank name (to keep the columns)')}</span>
                    <input value={String(map.name ?? '')} onChange={(e) => setMap({ ...map, name: e.target.value })} />
                  </label>
                  <label>
                    <span>{L('صف أسماء الأعمدة', 'Row with the column names')}</span>
                    <input type="number" min={1} max={30} value={headerRow} onChange={(e) => setMap({ ...map, headerRow: Number(e.target.value) || 1 })} />
                  </label>
                  {MAP_FIELDS.map(([k, ar, en, req]) => (
                    <label key={k}>
                      <span>{L(ar, en)}{req ? ' *' : ''}</span>
                      <select value={String(map[k] ?? '')} onChange={(e) => setMap({ ...map, [k]: e.target.value || undefined })}>
                        <option value="">—</option>
                        {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                      </select>
                    </label>
                  ))}
                  <p className="hint">{L('اختر عمود مبلغ واحد بإشارة، أو عمودي دائن ومدين.', 'Pick one signed amount column, or the credit and debit columns.')}</p>
                </div>
              )}
              <div className="actions">
                <button type="button" disabled={busy} onClick={upload}>{L('ارفع وطابق', 'Upload and match')}</button>
              </div>
            </>
          )}
          {result && (
            <p className="hint" role="status">
              {L(
                `${result.lines} سطر (${result.repeated} مكرر من قبل) · ${result.payouts} تحويل وصل · ${result.transfers} تحويل مستلم · ${result.unmatched} بلا مطابقة`,
                `${result.lines} lines (${result.repeated} already counted) · ${result.payouts} payouts paid · ${result.transfers} recipient transfers · ${result.unmatched} unmatched`,
              )}
            </p>
          )}
        </section>
      )}

      <section className="card">
        <h2>{L('أسطر بلا مطابقة', 'Unmatched lines')}</h2>
        {error ? (
          <p className="error">{errorMessage(lang, error)}</p>
        ) : !lines ? (
          <p className="muted">{L('جارٍ التحميل…', 'Loading…')}</p>
        ) : lines.length === 0 ? (
          <p className="muted">{L('كل شيء مطابق.', 'Everything matches.')}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{L('التاريخ', 'Date')}</th>
                <th>{L('الوصف', 'Description')}</th>
                <th>{L('المبلغ', 'Amount')}</th>
                <th>{L('لماذا', 'Why')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id}>
                  <td>{l.date}</td>
                  <td dir="auto">
                    {l.description}
                    {l.reference && <bdi dir="ltr" className="muted"> · {l.reference}</bdi>}
                  </td>
                  <td dir="ltr" className={`num ${l.amount < 0 ? 'error' : ''}`}>{formatLyd(l.amount)}</td>
                  <td className="hint">{whyText(L, l.why)}</td>
                  <td>
                    {canAct && (
                      <div className="actions">
                        {l.amount > 0 && (
                          <InlineAction
                            lang={lang}
                            label={L('تحويل مستلم', 'Recipient transfer')}
                            confirmLabel={L('طابق', 'Match')}
                            fields={[{ name: 'orderCode', label: L('رقم الطلب', 'Order code'), placeholder: 'WS1234', required: true, ltr: true }]}
                            run={(v) => act(l.id, { action: 'transfer', orderCode: v.orderCode })}
                          />
                        )}
                        {l.amount > 0 && (
                          <InlineAction
                            lang={lang}
                            tone="ghost"
                            label={L('تحويل راجع', 'Returned payout')}
                            confirmLabel={L('سجّل الرجوع', 'Record return')}
                            fields={[{ name: 'payoutRef', label: L('مرجع التحويل', 'Payout reference'), placeholder: 'WP1A2B3C4D', required: true, ltr: true }]}
                            run={(v) => act(l.id, { action: 'returned', payoutRef: v.payoutRef })}
                          />
                        )}
                        <InlineAction
                          lang={lang}
                          tone="ghost"
                          label={L('شيء آخر', 'Something else')}
                          confirmLabel={L('سجّل', 'Record')}
                          fields={[{ name: 'note', label: L('ما هو؟ (رسوم بنك، إيداع…)', 'What is it? (bank charge, deposit…)'), required: true }]}
                          run={(v) => act(l.id, { action: 'other', note: v.note })}
                        />
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {list.length > 0 && (
        <section className="card">
          <h2>{L('الكشوف المرفوعة', 'Uploaded statements')}</h2>
          <table>
            <tbody>
              {list.map((s) => (
                <tr key={s.id}>
                  <td>{s.fileName}</td>
                  <td>{s.bank}</td>
                  <td>{whenTripoli(lang, s.uploadedAt)}</td>
                  <td className="num">{s.lines} {L('سطر', 'lines')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}

function whyText(L: L, why: string | null) {
  if (!why) return '';
  const known: Record<string, [string, string]> = {
    looks_returned: ['يبدو تحويلًا راجعًا', 'Looks like a returned payout'],
    no_reference: ['لا مرجع معروف', 'No known reference'],
    amount_differs: ['المبلغ لا يطابق', 'The amount differs'],
  };
  return known[why] ? L(...known[why]) : why;
}

/* ---------------- A shop's bank accounts ---------------- */

const ACCOUNT_STATUS: Record<BankAccountView['status'], [string, string, string]> = {
  name_check: ['يُتحقق من الاسم', 'Checking the name', 'waiting'],
  on_hold: ['موقوف', 'On hold', 'problem'],
  verified: ['موثّق', 'Verified', 'done'],
  rejected: ['مرفوض', 'Rejected', 'problem'],
};

export function SellerBankAccounts({ lang, sellerId, canAct }: { lang: Language; sellerId: string; canAct: boolean }) {
  const L = makeL(lang);
  const [rows, setRows] = useState<BankAccountView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, show] = useToast();
  const load = useCallback(async () => {
    const r = await api<BankAccountView[]>(`/admin/money/sellers/${sellerId}/bank-accounts`);
    if (r.ok) setRows(r.data);
    else setError(r.error);
  }, [sellerId]);
  useEffect(() => {
    load();
  }, [load]);

  const review = async (id: string, status: 'verified' | 'on_hold' | 'rejected', note?: string) => {
    const r = await api(`/admin/money/bank-accounts/${id}/review`, { method: 'POST', body: JSON.stringify({ status, note: note || undefined }) });
    if (!r.ok) return r.error;
    show(L('حُفظ.', 'Saved.'));
    await load();
    return null;
  };

  const current = rows?.find((a) => !a.replacedAt);
  return (
    <section className="card" id="bank">
      <h2>{L('الحساب البنكي', 'Bank account')}</h2>
      {toast && <p className="toast" role="status">{toast}</p>}
      {error ? (
        <p className="error">{errorMessage(lang, error)}</p>
      ) : !rows ? (
        <p className="muted">{L('جارٍ التحميل…', 'Loading…')}</p>
      ) : (
        <>
          {!current ? (
            <p className="muted">{L('لم يضف حسابًا بعد.', 'No account yet.')}</p>
          ) : (
            <div>
              <p>
                <strong>{current.holderName}</strong> · <bdi dir="ltr">{formatIban(current.iban)}</bdi> · {current.bankName ?? L(`بنك ${current.bankCode}`, `Bank ${current.bankCode}`)}
              </p>
              <p>
                <span className={`status ${ACCOUNT_STATUS[current.status][2]}`}>{L(ACCOUNT_STATUS[current.status][0], ACCOUNT_STATUS[current.status][1])}</span>{' '}
                {current.usable ? (
                  <span className="status done">{L('التحويل إليه متاح', 'Payouts can go to it')}</span>
                ) : new Date(current.holdUntil) > new Date() ? (
                  <span className="hint">{L('لا تحويل قبل', 'No payout before')} {whenTripoli(lang, current.holdUntil)}</span>
                ) : null}
                {current.note && <span className="hint"> · {current.note}</span>}
              </p>
              {canAct && (
                <div className="actions">
                  {current.status !== 'verified' && (
                    <InlineAction
                      lang={lang}
                      label={L('وثّق', 'Verify')}
                      confirmLabel={L('الاسم يطابق صاحب المتجر', 'Name matches the shop owner')}
                      fields={[{ name: 'note', label: L('ملاحظة', 'Note') }]}
                      run={(v) => review(current.id, 'verified', v.note)}
                    />
                  )}
                  {current.status !== 'on_hold' && (
                    <InlineAction
                      lang={lang}
                      tone="ghost"
                      label={L('أوقف', 'Put on hold')}
                      confirmLabel={L('أوقف', 'Hold')}
                      fields={[{ name: 'note', label: L('السبب', 'Reason'), required: true }]}
                      run={(v) => review(current.id, 'on_hold', v.note)}
                    />
                  )}
                  {current.status !== 'rejected' && (
                    <InlineAction
                      lang={lang}
                      tone="danger"
                      label={L('ارفض', 'Reject')}
                      confirmLabel={L('ارفض', 'Reject')}
                      fields={[{ name: 'note', label: L('السبب (يصل للتاجر)', 'Reason (the shop sees it)'), required: true }]}
                      run={(v) => review(current.id, 'rejected', v.note)}
                    />
                  )}
                </div>
              )}
            </div>
          )}
          {canAct && (
            <div className="actions" style={{ marginBlockStart: 8 }}>
              <InlineAction
                lang={lang}
                tone="ghost"
                label={current ? L('غيّر الحساب للتاجر', 'Change it for the shop') : L('أضف حسابًا للتاجر', 'Add one for the shop')}
                confirmLabel={L('احفظ', 'Save')}
                fields={[
                  { name: 'iban', label: 'IBAN', placeholder: 'LY83 0020 4800 0020 1001 2036 1', required: true, ltr: true },
                  { name: 'holderName', label: L('اسم صاحب الحساب', 'Account holder’s name'), required: true },
                ]}
                run={async (v) => {
                  const r = await api(`/admin/money/sellers/${sellerId}/bank-account`, { method: 'PUT', body: JSON.stringify({ iban: v.iban, holderName: v.holderName }) });
                  if (!r.ok) return r.error;
                  show(L('حُفظ. تصل التاجر رسالة، ولا تحويل قبل انتهاء مدة الانتظار.', 'Saved. The shop gets a text; no payout until the waiting time ends.'));
                  await load();
                  return null;
                }}
              />
            </div>
          )}
          {rows.length > 1 && (
            <>
              <h3 className="sub">{L('حسابات سابقة', 'Earlier accounts')}</h3>
              <table>
                <tbody>
                  {rows.filter((a) => a.replacedAt).map((a) => (
                    <tr key={a.id}>
                      <td>{a.holderName}</td>
                      <td><bdi dir="ltr">{formatIban(a.iban)}</bdi></td>
                      <td>{L(ACCOUNT_STATUS[a.status][0], ACCOUNT_STATUS[a.status][1])}</td>
                      <td>{whenTripoli(lang, a.createdAt)} → {a.replacedAt && whenTripoli(lang, a.replacedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </>
      )}
    </section>
  );
}
