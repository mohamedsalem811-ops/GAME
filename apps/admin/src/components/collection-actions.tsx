'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CollectionStatus, errorMessage, Language } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

type Action = 'plan' | 'end-plan' | 'lawyer' | 'close';

/** What the office can do with a case: record or end a payment plan, send it to the lawyer, close it. */
export function CollectionActions({ lang, id, status, superAdmin }: { lang: Language; id: string; status: CollectionStatus; superAdmin: boolean }) {
  const L = makeL(lang);
  const router = useRouter();
  const [open, setOpen] = useState<Action | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(action: Action) {
    setBusy(true);
    setError(null);
    const res = await api(`/admin/collection/${id}/${action}`, { method: 'POST', body: action === 'end-plan' ? '{}' : JSON.stringify({ note }) });
    setBusy(false);
    if (!res.ok) return setError(errorMessage(lang, res.error));
    setOpen(null);
    setNote('');
    router.refresh();
  }

  const prompts: Record<Exclude<Action, 'end-plan'>, { title: string; hint: string; button: string }> = {
    plan: {
      title: L('سجّل خطة سداد', 'Record a payment plan'),
      hint: L('مثال: 20 د.ل كل خميس حتى السداد. تتوقف التنبيهات ما دامت الخطة قائمة، ويراها السائق في التطبيق.', 'For example: 20 LYD every Thursday until paid. Notices stop while the plan holds, and the driver sees it in the app.'),
      button: L('سجّل الخطة', 'Record plan'),
    },
    lawyer: {
      title: L('أرسل القضية للمحامي', 'Send the case to the lawyer'),
      hint: L('اطبع الكشف أدناه وسلّمه للمحامي، واكتب هنا لمن سُلّم ومتى.', 'Print the statement below and give it to the lawyer, and note here who received it and when.'),
      button: L('أُرسلت للمحامي', 'Sent to the lawyer'),
    },
    close: {
      title: L('أغلق القضية يدويًا', 'Close the case by hand'),
      hint: L('فقط إذا سُوّي المبلغ خارج التطبيق أو بحكم أو صلح. السداد الكامل في المكتب يغلقها تلقائيًا. اكتب السبب.', 'Only if the amount was settled outside the app, by a ruling or a settlement. Paying in full at the office closes it automatically. Write the reason.'),
      button: L('أغلق القضية', 'Close case'),
    },
  };

  if (status === 'settled') return null;
  return (
    <section className="card no-print">
      <h2>{L('الإجراءات', 'Actions')}</h2>
      <div className="actions">
        {(status === 'notices' || status === 'ready') && <button type="button" onClick={() => setOpen('plan')}>{prompts.plan.title}</button>}
        {status === 'plan' && (
          <button type="button" className="ghost" disabled={busy} onClick={() => window.confirm(L('لم يلتزم السائق بالخطة؟ تعود التنبيهات فورًا.', 'The driver did not keep to the plan? Notices start again at once.')) && void send('end-plan')}>
            {L('لم يلتزم بالخطة: أعد التنبيهات', 'Plan not kept: restart notices')}
          </button>
        )}
        {superAdmin && status === 'ready' && <button type="button" className="danger" onClick={() => setOpen('lawyer')}>{prompts.lawyer.title}</button>}
        {superAdmin && <button type="button" className="ghost" onClick={() => setOpen('close')}>{prompts.close.title}</button>}
      </div>
      {!superAdmin && status === 'ready' && <p className="muted small">{L('إرسال القضية للمحامي من صلاحية المدير العام فقط.', 'Only the super admin can send a case to the lawyer.')}</p>}
      {open && open !== 'end-plan' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send(open);
          }}
          style={{ marginBlockStart: 16 }}
        >
          <label>
            {prompts[open].title}
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} minLength={3} maxLength={1000} required />
            <span className="hint">{prompts[open].hint}</span>
          </label>
          <div className="actions">
            <button type="submit" disabled={busy}>{prompts[open].button}</button>
            <button type="button" className="ghost" onClick={() => setOpen(null)}>{L('تراجع', 'Cancel')}</button>
          </div>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
